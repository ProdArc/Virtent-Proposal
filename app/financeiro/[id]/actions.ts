"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import {
  applyOpenBillingChanges,
  deleteBilling,
  deleteBillingComprovante,
  deleteBillingNfe,
  deleteFinancialClient,
  deleteSetupComprovante,
  deleteSetupNfe,
  generateNextBilling,
  getBillingById,
  getFinancialClient,
  listBillingsForClient,
  parseBillingMethodsForm,
  parseDecimalInput,
  setBillingPaid,
  setClientCanceled,
  setSetupPaid,
  updateBillingMeta,
  updateBillingMonthlyValue,
  updateBillingPixLink,
  updateBillingRevenue,
  updateFinancialClient,
  updateOpenBillingsDueDay,
  updateSetupPixLink,
  uploadBillingComprovante,
  uploadBillingNfe,
  uploadSetupComprovante,
  uploadSetupNfe,
} from "@/lib/financial";
import { getChargeProvider } from "@/lib/charges";
import { tryCompleteClient } from "@/lib/company-fill";
import { followCharges } from "@/lib/charges/follow";
import { isLive } from "@/lib/charges/labels";
import { listMessages, sendChargeMessage } from "@/lib/charges/messages";
import { listUnfinishedCharges } from "@/lib/charges/store";
import { sendBillingEmail, sendSetupEmail } from "@/lib/email";
import { parseIntegerInput } from "@/lib/billing-methods";
import { localToday } from "@/lib/dates";
import { parseAddress } from "@/lib/address";
import { outdatedBillings, type OpenBillingChange } from "@/lib/open-billings";

async function assertAuthorized(): Promise<string | null> {
  return requireSession();
}

export interface FormActionState {
  error?: string;
  ok?: boolean;
  /** Nada foi salvo ainda: falta dizer se estas cobranças em aberto também mudam. */
  outdated?: Pick<OpenBillingChange, "id" | "dueDate" | "from" | "to">[];
}

export async function updateClientAction(
  _prevState: FormActionState,
  formData: FormData
): Promise<FormActionState> {
  const authError = await assertAuthorized();
  if (authError) return { error: authError };

  const id = String(formData.get("id") || "");
  const name = String(formData.get("name") || "").trim();
  const cnpj = String(formData.get("cnpj") || "").trim();
  const email = String(formData.get("email") || "").trim();
  const segment = String(formData.get("segment") || "").trim();
  const setupValueRaw = String(formData.get("setupValue") || "").trim();
  const setupDueDate = String(formData.get("setupDueDate") || "").trim();
  const dueDayRaw = String(formData.get("dueDay") || "").trim();
  const firstBillingDate = String(formData.get("firstBillingDate") || "").trim();
  const applyDueDayToOpenBillings = formData.get("applyDueDayToOpenBillings") === "on";

  if (!id || !name || !setupValueRaw || !dueDayRaw || !firstBillingDate) {
    return { error: "Preencha todos os campos obrigatórios." };
  }

  const setupValue = parseDecimalInput(setupValueRaw);
  const dueDay = Number(dueDayRaw);

  if (setupValue === null) {
    return { error: "Valores inválidos. Use números, ex: 2200 ou 2200,00." };
  }

  const methods = parseBillingMethodsForm(formData);
  if ("error" in methods) return { error: methods.error };

  const address = parseAddress((field) => formData.get(`address.${field}`));
  if ("error" in address) return { error: address.error };
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) {
    return { error: "Dia de vencimento precisa ser um número entre 1 e 28." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstBillingDate)) {
    return { error: "Primeiro vencimento da mensalidade inválido." };
  }

  try {
    const [client, billings] = await Promise.all([getFinancialClient(id), listBillingsForClient(id)]);
    if (!client) return { error: "Cliente não encontrado." };
    const outdated = outdatedBillings(billings, client, methods.data, localToday());
    const answer = formData.get("applyValueToOpenBillings");
    if (outdated.length > 0 && answer !== "yes" && answer !== "no") {
      return { outdated: outdated.map(({ id, dueDate, from, to }) => ({ id, dueDate, from, to })) };
    }

    const updateBoletos = await followCharges({ clientId: id });
    await updateFinancialClient(id, {
      name,
      cnpj: cnpj || null,
      email: email || null,
      setupValue,
      setupDueDate: setupDueDate || null,
      dueDay,
      firstBillingDate,
      segment: segment || null,
      ...methods.data,
      legalName: String(formData.get("legalName") || "").trim() || null,
      address: address.data,
    });
    await tryCompleteClient(await getFinancialClient(id));
    if (answer === "yes") await applyOpenBillingChanges(outdated);
    if (applyDueDayToOpenBillings) {
      await updateOpenBillingsDueDay(id, dueDay);
    }
    updateBoletos();
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Erro ao atualizar cliente." };
  }

  revalidatePath(`/financeiro/${id}`);
  revalidatePath("/financeiro");
  return { ok: true };
}

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/** Registra o recebimento de uma cobrança ou, sem `billingId`, da implantação. */
export async function registerPaymentAction(formData: FormData): Promise<{ error?: string }> {
  const authError = await assertAuthorized();
  if (authError) return { error: authError };

  const clientId = String(formData.get("clientId") || "");
  const billingId = String(formData.get("billingId") || "");
  const date = String(formData.get("date") || "");
  const today = localToday();

  if (!clientId) return { error: "Cliente inválido." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    return { error: "Informe a data em que o dinheiro caiu." };
  }
  if (date > today) return { error: "A data não pode ser no futuro. Confira o dia." };

  const paidAt = date === today ? new Date().toISOString() : new Date(`${date}T12:00:00-03:00`).toISOString();

  try {
    if (billingId) {
      const billing = await getBillingById(billingId);
      if (!billing || billing.client_id !== clientId) return { error: "Cobrança não encontrada. Atualize a página." };
      if (billing.paid) return { error: "Esta cobrança já estava registrada como paga. Atualize a página." };
      const updateBoleto = await followCharges({ billingId });
      await setBillingPaid(billingId, true, paidAt);
      updateBoleto();
    } else {
      const client = await getFinancialClient(clientId);
      if (!client) return { error: "Cliente não encontrado. Atualize a página." };
      if (client.setup_paid) return { error: "A implantação já estava registrada como paga. Atualize a página." };
      await setSetupPaid(clientId, true, paidAt);
    }
  } catch (err) {
    return { error: errorMessage(err, "Não foi possível registrar. Tente de novo.") };
  }

  revalidatePath("/financeiro", "layout");
  return {};
}

export async function deleteClientAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  if (!id) throw new Error("Cliente inválido.");

  const cancelBoletos = await followCharges({ clientId: id });
  await deleteFinancialClient(id);
  cancelBoletos();
  redirect("/financeiro");
}

/** Diferente de excluir: mantém o cliente e o histórico, só para a geração de cobrança nova. */
export async function setClientCanceledAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  const canceled = String(formData.get("canceled") || "") === "true";
  if (!id) throw new Error("Cliente inválido.");

  await setClientCanceled(id, canceled);
  revalidatePath(`/financeiro/${id}`);
  revalidatePath("/financeiro");
}

export async function toggleSetupPaidAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  const paid = String(formData.get("paid") || "") === "true";
  if (!id) throw new Error("Cliente inválido.");

  await setSetupPaid(id, paid);
  revalidatePath(`/financeiro/${id}`);
}

export async function updateBillingRevenueAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const revenueRaw = String(formData.get("revenueAmount") || "").trim();
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  const revenueAmount = parseDecimalInput(revenueRaw) ?? 0;
  const updateBoleto = await followCharges({ billingId });
  await updateBillingRevenue(billingId, revenueAmount);
  updateBoleto();
  revalidatePath(`/financeiro/${clientId}`);
}

export async function updateBillingMetaAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  const dispatches = parseIntegerInput(String(formData.get("metaDispatches") || "")) ?? 0;
  const metaCost = parseDecimalInput(String(formData.get("metaCost") || "")) ?? 0;
  const updateBoleto = await followCharges({ billingId });
  await updateBillingMeta(billingId, dispatches, metaCost);
  updateBoleto();
  revalidatePath(`/financeiro/${clientId}`);
}

export async function updateBillingMonthlyValueAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const monthlyValueRaw = String(formData.get("monthlyValue") || "").trim();
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  const monthlyValue = parseDecimalInput(monthlyValueRaw);
  if (monthlyValue === null) throw new Error("Valor inválido.");

  const updateBoleto = await followCharges({ billingId });
  await updateBillingMonthlyValue(billingId, monthlyValue);
  updateBoleto();
  revalidatePath(`/financeiro/${clientId}`);
}

export async function toggleBillingPaidAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const paid = String(formData.get("paid") || "") === "true";
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  const updateBoleto = await followCharges({ billingId });
  await setBillingPaid(billingId, paid);
  updateBoleto();
  revalidatePath(`/financeiro/${clientId}`);
}

export async function deleteBillingAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  const cancelBoleto = await followCharges({ billingId });
  await deleteBilling(billingId);
  cancelBoleto();
  revalidatePath(`/financeiro/${clientId}`);
}

/** Além da geração automática (ensureCurrentBilling), deixa forçar o próximo ciclo na mão. */
export async function generateNextBillingAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  if (!clientId) throw new Error("Cliente inválido.");

  await generateNextBilling(clientId);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function uploadNfeAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const file = formData.get("file");
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");
  if (!(file instanceof File) || file.size === 0) throw new Error("Selecione um arquivo de NFe.");

  await uploadBillingNfe(billingId, clientId, file);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function deleteNfeAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const path = String(formData.get("path") || "");
  if (!billingId || !clientId || !path) throw new Error("NFe inválida.");

  await deleteBillingNfe(billingId, path);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function uploadBillingComprovanteAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const file = formData.get("file");
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");
  if (!(file instanceof File) || file.size === 0) throw new Error("Selecione um arquivo de comprovante.");

  await uploadBillingComprovante(billingId, clientId, file);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function deleteBillingComprovanteAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const path = String(formData.get("path") || "");
  if (!billingId || !clientId || !path) throw new Error("Comprovante inválido.");

  await deleteBillingComprovante(billingId, path);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function uploadSetupComprovanteAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  const file = formData.get("file");
  if (!clientId) throw new Error("Cliente inválido.");
  if (!(file instanceof File) || file.size === 0) throw new Error("Selecione um arquivo de comprovante.");

  await uploadSetupComprovante(clientId, file);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function deleteSetupComprovanteAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  const path = String(formData.get("path") || "");
  if (!clientId || !path) throw new Error("Comprovante inválido.");

  await deleteSetupComprovante(clientId, path);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function uploadSetupNfeAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  const file = formData.get("file");
  if (!clientId) throw new Error("Cliente inválido.");
  if (!(file instanceof File) || file.size === 0) throw new Error("Selecione um arquivo de NFe.");

  await uploadSetupNfe(clientId, file);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function deleteSetupNfeAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  const path = String(formData.get("path") || "");
  if (!clientId || !path) throw new Error("NFe inválida.");

  await deleteSetupNfe(clientId, path);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function updateSetupPixLinkAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const clientId = String(formData.get("clientId") || "");
  const pixLink = String(formData.get("pixLink") || "").trim();
  if (!clientId) throw new Error("Cliente inválido.");

  await updateSetupPixLink(clientId, pixLink || null);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function updateBillingPixLinkAction(formData: FormData): Promise<void> {
  const authError = await assertAuthorized();
  if (authError) throw new Error(authError);

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  const pixLink = String(formData.get("pixLink") || "").trim();
  if (!billingId || !clientId) throw new Error("Cobrança inválida.");

  await updateBillingPixLink(billingId, pixLink || null);
  revalidatePath(`/financeiro/${clientId}`);
}

export async function sendSetupEmailAction(formData: FormData): Promise<{ error?: string }> {
  const authError = await assertAuthorized();
  if (authError) return { error: authError };

  const clientId = String(formData.get("clientId") || "");
  if (!clientId) return { error: "Cliente inválido." };

  const client = await getFinancialClient(clientId);
  if (!client) return { error: "Cliente não encontrado." };

  try {
    await sendSetupEmail(client);
  } catch (err) {
    return { error: errorMessage(err, "Não foi possível enviar o e-mail.") };
  }
  revalidatePath(`/financeiro/${clientId}`);
  return {};
}

export async function sendBillingEmailAction(formData: FormData): Promise<{ error?: string }> {
  const authError = await assertAuthorized();
  if (authError) return { error: authError };

  const billingId = String(formData.get("billingId") || "");
  const clientId = String(formData.get("clientId") || "");
  if (!billingId || !clientId) return { error: "Cobrança inválida." };

  const client = await getFinancialClient(clientId);
  if (!client) return { error: "Cliente não encontrado." };
  const billing = await getBillingById(billingId);
  if (!billing) return { error: "Cobrança não encontrada." };

  try {
    const charge = billing.paid ? undefined : (await listUnfinishedCharges({ billingId })).find(isLive);
    if (charge) {
      const provider = getChargeProvider();
      if (!provider.live) return { error: "Este boleto é do ambiente de testes do banco e não pode ir para o cliente." };
      const replaces = (await listMessages([charge.id])).some((m) => m.sent_at && m.boleto_id !== charge.provider_id);
      const sent = await sendChargeMessage({ provider, client, billing, charge, kind: "boleto", replaces, resend: true });
      if (!sent) return { error: "Este e-mail está sendo enviado agora. Atualize a página em instantes." };
    } else {
      await sendBillingEmail(client, billing);
    }
  } catch (err) {
    return { error: errorMessage(err, "Não foi possível enviar o e-mail.") };
  }
  revalidatePath(`/financeiro/${clientId}`);
  return {};
}
