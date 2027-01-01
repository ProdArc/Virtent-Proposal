"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { billingKindOf } from "@/lib/billing-methods";
import { messageOf } from "@/lib/charges/reconcile";
import { getBillingById, getFinancialClient } from "@/lib/financial";
import { missingValueWarning } from "@/lib/financeiro-status";
import { getInvoiceProvider } from "@/lib/invoices";
import { cancelInvoice, isAttached, issueInvoice, refreshInvoice } from "@/lib/invoices/issue";
import { currentInvoice, getInvoice, isLocked, type InvoiceRow } from "@/lib/invoices/store";
import type { InvoiceProvider } from "@/lib/invoices/types";

export type InvoiceActionResult = { message: string } | { error: string };

const WAIT_MS = 30_000;
const POLL_MS = 3_000;
const OFF = { error: "A nota fiscal está desligada." };
/** O governo recusa motivo curto demais. */
const MIN_REASON = 15;

/** Espera a resposta do governo sem prender a pessoa por muito tempo. */
async function waitForAnswer(provider: InvoiceProvider, invoice: InvoiceRow): Promise<InvoiceRow> {
  const stop = Date.now() + WAIT_MS;
  let current = await refreshInvoice(provider, invoice);
  while (current.status === "processing" && Date.now() < stop) {
    await new Promise((done) => setTimeout(done, POLL_MS));
    current = await refreshInvoice(provider, current);
  }
  return current;
}

function describe(invoice: InvoiceRow): InvoiceActionResult {
  if (invoice.status === "authorized") {
    return invoice.problem ? { error: `A nota saiu, mas ${invoice.problem}.` } : { message: `Nota fiscal nº ${invoice.number} autorizada` };
  }
  if (invoice.status === "canceled") return { message: "Esta nota está cancelada" };
  if (invoice.status === "processing") return { message: "Nota enviada. O governo ainda não respondeu" };
  return { error: `A nota não saiu: ${invoice.problem}.` };
}

async function run(clientId: string, work: (provider: InvoiceProvider) => Promise<InvoiceActionResult>): Promise<InvoiceActionResult> {
  const authError = await requireSession();
  if (authError) return { error: authError };
  try {
    const provider = getInvoiceProvider();
    return provider ? await work(provider) : OFF;
  } catch (error) {
    return { error: `Não deu certo: ${messageOf(error)}.` };
  } finally {
    revalidatePath(`/financeiro/${clientId}`);
  }
}

export async function issueInvoiceAction(data: FormData): Promise<InvoiceActionResult> {
  const clientId = String(data.get("clientId") || "");
  const billingId = String(data.get("billingId") || "");
  return run(clientId, async (provider) => {
    const [client, billing] = await Promise.all([getFinancialClient(clientId), getBillingById(billingId)]);
    if (!client || !billing || billing.client_id !== client.id) return { error: "Cobrança não encontrada." };
    if (billingKindOf(billing) === "meta") return { error: "O repasse Meta não tem nota fiscal por aqui." };
    const missing = missingValueWarning(billing);
    if (missing) return { error: missing };

    const existing = await currentInvoice(client, billing, provider.live);
    if (provider.live && billing.nfe_path && !(existing && isAttached(existing, billing))) {
      return { error: "Esta cobrança já tem uma NFe anexada." };
    }
    const issued = await issueInvoice({ provider, client, billing, reissue: true });
    // null: outra pessoa ou a rotina chegou primeiro, e vale a nota que já existe.
    const invoice = issued ?? (await currentInvoice(client, billing, provider.live));
    if (!invoice || isLocked(invoice)) return { error: "Esta nota está sendo enviada agora. Atualize a página em instantes." };
    return describe(invoice.status === "rejected" ? invoice : await waitForAnswer(provider, invoice));
  });
}

async function findInvoice(data: FormData, clientId: string): Promise<InvoiceRow | null> {
  const invoice = await getInvoice(String(data.get("invoiceId") || ""));
  return invoice?.client_id === clientId ? invoice : null;
}

export async function refreshInvoiceAction(data: FormData): Promise<InvoiceActionResult> {
  const clientId = String(data.get("clientId") || "");
  return run(clientId, async (provider) => {
    const invoice = await findInvoice(data, clientId);
    if (!invoice) return { error: "Nota não encontrada." };
    if (isLocked(invoice)) return { error: "Esta nota está sendo enviada agora. Atualize a página em instantes." };
    return describe(await refreshInvoice(provider, invoice));
  });
}

export async function cancelInvoiceAction(data: FormData): Promise<InvoiceActionResult> {
  const clientId = String(data.get("clientId") || "");
  const reason = String(data.get("reason") || "").trim();
  return run(clientId, async (provider) => {
    if (reason.length < MIN_REASON) return { error: `Explique o motivo com pelo menos ${MIN_REASON} letras.` };
    const invoice = await findInvoice(data, clientId);
    if (invoice?.status !== "authorized") return { error: "Só dá para cancelar uma nota autorizada." };
    await cancelInvoice(provider, invoice, reason.slice(0, 255));
    return { message: `Nota fiscal nº ${invoice.number} cancelada` };
  });
}
