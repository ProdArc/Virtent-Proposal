import "server-only";
import { getInvoiceProvider } from "../invoices";
import { lacksCompanyData, tryCompleteClient } from "../company-fill";
import type { InvoiceProvider } from "../invoices/types";
import { sendAlert } from "./alerts";
import { getChargeProvider } from "./index";
import { messageOf } from "./reconcile";
import { listChargeClients } from "./store";
import { runDailyCharges, type RoutineReport } from "./routine";

// Para de começar cobrança nova um minuto antes do limite da Vercel (300 s).
const WORK_MS = 240_000;
const COMPANY_MS = 45_000;
const CONFIRM_WAIT_MS = 40_000;

/** Sem isto ligado, nada é emitido nem enviado, venha o pedido do agendador ou da tela. */
export const chargesEnabled = () => process.env.BOLETOS_ATIVOS === "sim";

/** Há um horário diário. A rota do agendador recusa tudo sem o CRON_SECRET, então sem ele só a tela executa a rotina. */
export const dailyScheduleActive = () => Boolean(process.env.CRON_SECRET);

/** Sem razão social a nota não sai: busca o que falta antes de emitir. */
async function completeClients(): Promise<void> {
  const stop = Date.now() + COMPANY_MS;
  for (const client of (await listChargeClients()).filter(lacksCompanyData)) {
    if (Date.now() >= stop) return;
    await tryCompleteClient(client);
  }
}

/** Uma execução completa da rotina, com o alerta por e-mail do que precisar de alguém. */
export async function runDailyRoutine(): Promise<RoutineReport> {
  const source = { reference: "Rotina diária", clientId: null };
  try {
    let invoices: InvoiceProvider | null = null;
    let invoicesProblem = "";
    try {
      invoices = getInvoiceProvider();
    } catch (error) {
      // Nota mal configurada não pode segurar os boletos.
      invoicesProblem = messageOf(error);
    }
    const deadline = Date.now() + WORK_MS;
    const provider = getChargeProvider();
    await completeClients();
    const report = await runDailyCharges({ provider, invoices, deadline, confirmWaitMs: CONFIRM_WAIT_MS });
    if (invoicesProblem) report.problems.push({ reference: "Notas fiscais", clientId: null, text: invoicesProblem });
    const late = { ...source, text: `${report.remaining} itens ficaram para amanhã por falta de tempo` };
    await sendAlert(report.remaining > 0 ? [...report.problems, late] : report.problems);
    return report;
  } catch (error) {
    await sendAlert([{ ...source, text: `parou antes do fim: ${messageOf(error)}` }]);
    throw error;
  }
}
