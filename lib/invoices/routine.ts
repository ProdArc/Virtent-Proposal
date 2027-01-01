import "server-only";
import { messageOf } from "../charges/reconcile";
import type { RoutineReport } from "../charges/routine";
import type { BankChargeRow } from "../charges/store";
import { calcBillingTotal, getBillingById, type FinancialClientRow } from "../financial";
import { isAttached, issueInvoice, refreshInvoice } from "./issue";
import { currentInvoice, isLocked, listUnfinishedInvoices, type InvoiceRow } from "./store";
import type { InvoiceProvider } from "./types";

/** O governo costuma responder em segundos. O que passar disso entra na próxima execução. */
const WAIT_MS = 60_000;
const POLL_MS = 4_000;

interface Input {
  provider: InvoiceProvider;
  /** Boletos prontos e conferidos nesta execução. */
  charges: BankChargeRow[];
  clients: Map<string, FinancialClientRow>;
  deadline: number;
  report: RoutineReport;
  pollMs?: number;
}

/**
 * Emite a nota de cada mensalidade que já tem boleto e ainda está sem NFe,
 * espera a autorização e anexa o PDF, para o e-mail do dia já sair completo.
 */
export async function issueDueInvoices({ provider, charges, clients, deadline, report, pollMs = POLL_MS }: Input): Promise<void> {
  const waiting = new Map<string, InvoiceRow>();
  /** O que já estava apontado não volta a alertar todo dia. */
  const known = new Map<string, string | null>();
  const flag = (reference: string, clientId: string | null, text: string) =>
    report.problems.push({ reference, clientId, text: `nota fiscal: ${text}` });

  /** Guarda o que ainda está em andamento e aponta o que mudou para pior. */
  const track = (invoice: InvoiceRow) => {
    if (invoice.status === "processing" || invoice.status === "sending") waiting.set(invoice.id, invoice);
    else {
      if (waiting.delete(invoice.id) && invoice.status === "authorized") report.invoiced++;
      if (invoice.problem && invoice.problem !== known.get(invoice.id)) flag(invoice.reference, invoice.client_id, invoice.problem);
      known.set(invoice.id, invoice.problem);
    }
  };

  // As que ficaram sem resposta da última vez, mesmo que a cobrança já tenha sido paga.
  for (const invoice of await listUnfinishedInvoices(true)) {
    known.set(invoice.id, invoice.problem);
    if (!isLocked(invoice)) waiting.set(invoice.id, invoice);
  }

  for (const charge of charges) {
    const client = charge.client_id ? clients.get(charge.client_id) : undefined;
    if (!client || !charge.billing_id || charge.kind !== "monthly") continue;
    if (Date.now() >= deadline) {
      report.remaining++;
      continue;
    }
    try {
      const billing = await getBillingById(charge.billing_id);
      if (!billing || billing.paid) continue;
      const invoice = await currentInvoice(client, billing, true);
      // NFe anexada à mão: alguém já emitiu.
      if (billing.nfe_path && !(invoice && isAttached(invoice, billing))) continue;
      if (invoice) known.set(invoice.id, invoice.problem);

      if (invoice?.status === "authorized") track(await refreshInvoice(provider, invoice));
      // Cancelar foi decisão de uma pessoa: emitir outra também é.
      if (invoice && invoice.status !== "sending" && invoice.status !== "rejected") continue;
      // Com o valor mudando, o boleto ainda vai ser trocado: a nota espera por ele.
      if (Math.round(calcBillingTotal(billing).total_value * 100) !== charge.amount_cents) continue;
      const issued = await issueInvoice({ provider, client, billing });
      if (!issued) continue;
      waiting.set(issued.id, issued);
      track(issued);
    } catch (error) {
      flag(charge.reference, client.id, messageOf(error));
    }
  }

  const stop = Math.min(deadline, Date.now() + WAIT_MS);
  while (waiting.size > 0) {
    for (const invoice of [...waiting.values()]) {
      try {
        track(await refreshInvoice(provider, invoice));
      } catch (error) {
        // Sem resposta do emissor: continua em andamento e entra na próxima execução.
        waiting.delete(invoice.id);
        flag(invoice.reference, invoice.client_id, messageOf(error));
      }
    }
    if (waiting.size === 0 || Date.now() + pollMs >= stop) break;
    await new Promise((done) => setTimeout(done, pollMs));
  }
}
