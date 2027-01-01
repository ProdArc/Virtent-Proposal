"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireSession } from "@/lib/auth";
import { getChargeProvider } from "@/lib/charges";
import { chargesEnabled, runDailyRoutine } from "@/lib/charges/daily";
import { messageOf } from "@/lib/charges/reconcile";
import { clearChargeProblem, payerOf } from "@/lib/charges/store";
import { findPayerProblems } from "@/lib/charges/validation";
import { getFinancialClient, setBankChargeEnabled } from "@/lib/financial";

export type BankActionResult = { message: string; problems?: string[] } | { error: string };

const OFF = { error: "Os boletos estão desligados." };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function clearChargeProblemAction(formData: FormData): Promise<void> {
  const authError = await requireSession();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  if (!id) throw new Error("Boleto inválido.");
  await clearChargeProblem(id);
  revalidatePath("/financeiro", "layout");
}

export async function setBankChargeEnabledAction(formData: FormData): Promise<void> {
  const authError = await requireSession();
  if (authError) throw new Error(authError);

  const id = String(formData.get("id") || "");
  const enabled = String(formData.get("enabled") || "") === "true";
  const client = id ? await getFinancialClient(id) : null;
  if (!client) throw new Error("Cliente inválido.");
  if (enabled && (client.canceled_at || findPayerProblems(payerOf(client)).length > 0)) {
    throw new Error("Cadastro incompleto.");
  }
  await setBankChargeEnabled(id, enabled);
  revalidatePath("/financeiro", "layout");
}

/** Diz ao banco para onde mandar os avisos de pagamento. Serve também de teste da conexão. */
export async function connectBankAction(): Promise<BankActionResult> {
  const authError = await requireSession();
  if (authError) return { error: authError };
  if (!chargesEnabled()) return OFF;

  const secret = process.env.COBRANCA_WEBHOOK_SECRET;
  if (!secret) return { error: "Falta a variável COBRANCA_WEBHOOK_SECRET na Vercel." };
  const host = (await headers()).get("host") ?? "";
  if (!host || host.startsWith("localhost")) return { error: "Só funciona no site publicado: o banco precisa alcançar o endereço." };
  try {
    const url = new URL("/api/cobrancas/webhook", `https://${host}`);
    url.searchParams.set("token", secret);
    await getChargeProvider().setNoticeUrl(url.href);
    return { message: "Conectado. O banco vai avisar os pagamentos." };
  } catch (error) {
    return { error: `Não conectou: ${messageOf(error)}` };
  }
}

export async function runChargesAction(): Promise<BankActionResult> {
  const authError = await requireSession();
  if (authError) return { error: authError };
  if (!chargesEnabled()) return OFF;

  try {
    const report = await runDailyRoutine();
    revalidatePath("/financeiro", "layout");
    const parts = [
      report.issued.length && count(report.issued.length, "boleto emitido", "boletos emitidos"),
      report.confirmed.length && count(report.confirmed.length, "boleto pronto no banco", "boletos prontos no banco"),
      report.paid.length && count(report.paid.length, "pagamento baixado", "pagamentos baixados"),
      report.invoiced && count(report.invoiced, "nota fiscal emitida", "notas fiscais emitidas"),
      report.sent && count(report.sent, "e-mail enviado", "e-mails enviados"),
      report.remaining && count(report.remaining, "item ficou", "itens ficaram") + " para depois",
    ].filter(Boolean);
    return {
      message: parts.length ? `${parts.join(", ")}.` : "Nada novo para emitir, baixar ou enviar.",
      problems: report.problems.map(({ reference, text }) => `${reference}: ${text}`),
    };
  } catch (error) {
    return { error: `A rotina parou: ${messageOf(error)}` };
  }
}
