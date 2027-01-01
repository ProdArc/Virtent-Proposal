import "server-only";
import { chargesEnabled, runDailyRoutine } from "./daily";
import { messageOf } from "./reconcile";

export type RunResult = { message: string; problems?: string[] } | { error: string };

export const CHARGES_OFF = { error: "Os boletos estão desligados." };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Roda a rotina a pedido de uma pessoa e conta o que aconteceu. */
export async function runChargesNow(): Promise<RunResult> {
  if (!chargesEnabled()) return CHARGES_OFF;
  try {
    const report = await runDailyRoutine();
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
