import "server-only";
import { BILLING_KIND_LABEL, billingKindOf } from "../billing-methods";
import { localToday, shiftDay } from "../dates";
import { calcBillingTotal, ensureCurrentBilling, type FinancialBillingRow, type FinancialClientRow } from "../financial";
import { issueDueInvoices } from "../invoices/routine";
import type { InvoiceProvider } from "../invoices/types";
import { sendDueMessages } from "./messages";
import { messageOf, tryReconcile, type Context, type Problem } from "./reconcile";
import {
  claimCharge,
  listBillingsDue,
  listBillingsWithBoleto,
  listChargeClients,
  listUnfinishedCharges,
  payerOf,
  setChargeTarget,
  settleCharge,
  type BankChargeRow,
  type Claim,
} from "./store";
import {
  ChargeUncertainError,
  ChargeValidationError,
  DEAD_STATUSES,
  DEFAULT_TERMS,
  type ChargeProvider,
  type ChargeTerms,
} from "./types";

export const ISSUE_DAYS_AHEAD = 10;

const CONFIRM_POLL_MS = 4_000;

export interface RoutineReport {
  /** Emitidas agora, ou achadas no banco depois de uma tentativa interrompida. */
  issued: string[];
  /** Com boleto e Pix já confirmados pelo banco. */
  confirmed: string[];
  /** Pagamentos que a conferência achou e baixou: o aviso do banco não tinha chegado. */
  paid: string[];
  /** Notas fiscais autorizadas agora. */
  invoiced: number;
  /** E-mails enviados aos clientes: boletos e lembretes. */
  sent: number;
  problems: Problem[];
  /** Não deu tempo nesta execução; ficam para a próxima. */
  remaining: number;
}

interface Options {
  provider: ChargeProvider;
  /** Sem ele, a NFe continua sendo anexada à mão. */
  invoices?: InvoiceProvider | null;
  terms?: ChargeTerms;
  today?: string;
  /** Depois deste horário (ms) não começa cobrança nova. */
  deadline?: number;
  /** Quanto esperar o banco registrar os boletos recém-emitidos, para a nota e o e-mail saírem na mesma execução. */
  confirmWaitMs?: number;
}

const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

/** Motivo para não emitir ainda por causa do valor, que nesses casos é lançado à mão todo mês. */
export function amountProblem(billing: FinancialBillingRow, amountCents: number): string | null {
  if (billingKindOf(billing) === "meta") return amountCents > 0 ? null : "falta lançar os números do repasse Meta";
  if (Number(billing.commission_pct) > 0 && !(Number(billing.revenue_amount) > 0)) {
    return "falta informar a arrecadação do mês";
  }
  return null;
}

/** Já cobrada pelo jeito antigo: emitir agora faria o cliente receber duas cobranças. */
const chargedByHand = (billing: FinancialBillingRow) => Boolean(billing.email_sent_at || billing.pix_link);

async function issueOne(
  provider: ChargeProvider,
  terms: ChargeTerms,
  client: FinancialClientRow,
  billing: FinancialBillingRow,
  amountCents: number,
  { charge, mayExist }: Claim
): Promise<{ problem?: string }> {
  // Enquanto for true, qualquer falha deixa a cobrança "incerta", nunca liberada para emitir de novo.
  let maybeIssued = mayExist;
  try {
    if (mayExist) {
      const found = await provider.findByReference(charge.reference, charge.due_date);
      const alive = found.filter((c) => !DEAD_STATUSES.has(c.status));
      if (alive.length > 1) throw new ChargeUncertainError(charge.reference, "há mais de uma no banco com esse número.");
      if (alive.length === 1) {
        await settleCharge(charge.id, {
          status: "processing",
          provider_id: alive[0].id,
          amount_cents: alive[0].amountCents,
          issued_at: new Date().toISOString(),
        });
        return {};
      }
      maybeIssued = false;
    }

    const missing = amountProblem(billing, amountCents);
    if (missing) throw new ChargeValidationError([missing]);

    // Grava o valor e o vencimento antes de emitir: se cair no meio, é por eles que a cobrança será procurada.
    if (charge.amount_cents !== amountCents || charge.due_date !== billing.due_date) {
      await setChargeTarget(charge.id, amountCents, billing.due_date);
    }

    const month = monthLabel.format(new Date(`${billing.due_date}T00:00:00Z`));
    const id = await provider.issue({
      reference: charge.reference,
      amountCents,
      dueDate: billing.due_date,
      payer: payerOf(client),
      terms,
      message: [`${BILLING_KIND_LABEL[billingKindOf(billing)]} de ${month}`],
    });
    maybeIssued = true;
    await settleCharge(charge.id, { status: "processing", provider_id: id, issued_at: new Date().toISOString() });
    return {};
  } catch (error) {
    const uncertain = maybeIssued || error instanceof ChargeUncertainError;
    const problem = error instanceof ChargeValidationError ? error.problems.join("; ") : messageOf(error);
    await settleCharge(charge.id, {
      status: uncertain ? "uncertain" : error instanceof ChargeValidationError ? "blocked" : "error",
      problem,
    });
    return { problem };
  }
}

/** Avisa 30 dias antes de o acesso ao banco vencer, a cada 5 dias, e todo dia na última semana. */
function credentialsProblem(expiresOn: string | null, today: string): Problem[] {
  if (!expiresOn) return [];
  const days = Math.round((Date.parse(expiresOn) - Date.parse(today)) / 86_400_000);
  if (days > 30 || (days > 7 && days % 5 !== 0)) return [];
  const when = expiresOn.split("-").reverse().join("/");
  const text = days < 0 ? `venceu em ${when}: nenhum boleto é emitido nem conferido` : `vence em ${when}: gere outro no Inter antes disso`;
  return [{ reference: "Certificado do banco", clientId: null, text }];
}

/**
 * Compara cada boleto em andamento com o banco: dá baixa no que foi pago (mesmo
 * que o aviso tenha se perdido), cancela o que não vale mais e guarda o que mudou.
 */
async function checkCharges(
  context: Required<Context>,
  charges: BankChargeRow[],
  deadline: number,
  report: RoutineReport
): Promise<string[]> {
  const verified: string[] = [];
  for (const charge of charges) {
    if (Date.now() >= deadline) {
      report.remaining++;
      continue;
    }
    const { change, problem, checked } = await tryReconcile(charge, context);
    if (checked) verified.push(charge.id);
    if (change === "paid") report.paid.push(charge.reference);
    if (change === "ready" && !problem) report.confirmed.push(charge.reference);
    // O que já estava apontado não volta a alertar todo dia.
    if (problem && problem !== charge.problem) {
      report.problems.push({ reference: charge.reference, clientId: charge.client_id, text: problem });
    }
  }
  return verified;
}

/**
 * Confere os boletos em andamento, emite o que vence nos próximos dias e ainda
 * não tem boleto, tira a nota fiscal e manda os e-mails do dia. Pode rodar
 * quantas vezes for, inclusive duas ao mesmo tempo: quem já tem boleto é
 * pulado, e o que um dia perdido deixar para trás entra no dia seguinte.
 */
export async function runDailyCharges({
  provider,
  invoices = null,
  terms = DEFAULT_TERMS,
  today = localToday(),
  deadline = Infinity,
  confirmWaitMs = 0,
}: Options): Promise<RoutineReport> {
  const report: RoutineReport = { issued: [], confirmed: [], paid: [], invoiced: 0, sent: 0, problems: [], remaining: 0 };
  const context = { provider, terms, today };
  // Antes de emitir: um boleto trocado por mudança de valor já sai de novo nesta execução.
  const verified = await checkCharges(context, await listUnfinishedCharges(), deadline, report);

  const clients = new Map((await listChargeClients()).map((client) => [client.id, client]));

  for (const client of clients.values()) {
    try {
      await ensureCurrentBilling(client);
    } catch (error) {
      report.problems.push({ reference: client.name, clientId: client.id, text: messageOf(error) });
    }
  }

  const billings = await listBillingsDue([...clients.keys()], today, shiftDay(today, ISSUE_DAYS_AHEAD));
  const withBoleto = await listBillingsWithBoleto(billings.filter(chargedByHand).map((b) => b.id));
  for (const billing of billings) {
    const client = clients.get(billing.client_id);
    // O e-mail já enviado pode ser do próprio boleto, que mudou de valor e precisa sair de novo.
    if (!client || (chargedByHand(billing) && !withBoleto.has(billing.id))) continue;
    if (Date.now() >= deadline) {
      report.remaining++;
      continue;
    }
    // Erro em um cliente nunca interrompe os outros.
    try {
      const amountCents = Math.round(calcBillingTotal(billing).total_value * 100);
      const claim = await claimCharge(client, billing, amountCents);
      if (!claim) continue;
      const { problem } = await issueOne(provider, terms, client, billing, amountCents, claim);
      if (problem) report.problems.push({ reference: claim.charge.reference, clientId: client.id, text: problem });
      else report.issued.push(claim.charge.reference);
    } catch (error) {
      report.problems.push({ reference: client.name, clientId: client.id, text: messageOf(error) });
    }
  }

  // A emissão é confirmada depois: se o boleto já estiver pronto, não espera até amanhã.
  const fresh = new Set(report.issued);
  const stop = Math.min(deadline, Date.now() + confirmWaitMs);
  let justIssued = fresh.size ? (await listUnfinishedCharges()).filter((c) => fresh.has(c.reference)) : [];
  while (justIssued.length > 0) {
    verified.push(...(await checkCharges(context, justIssued, deadline, report)));
    if (Date.now() + CONFIRM_POLL_MS >= stop) break;
    justIssued = (await listUnfinishedCharges()).filter((c) => fresh.has(c.reference) && c.status === "processing");
    if (justIssued.length > 0) await new Promise((done) => setTimeout(done, CONFIRM_POLL_MS));
  }

  // Nota de verdade só para boleto de verdade. Nota de teste só sai pelo botão da ficha.
  if (invoices?.live && provider.live) {
    const checked = new Set(verified);
    const charges = (await listUnfinishedCharges()).filter(
      (c) => (c.status === "open" || c.status === "overdue") && c.boleto_line && checked.has(c.id)
    );
    try {
      await issueDueInvoices({ provider: invoices, charges, clients, deadline, report });
    } catch (error) {
      report.problems.push({ reference: "Notas fiscais", clientId: null, text: messageOf(error) });
    }
  }

  await sendDueMessages({ provider, today, deadline, clients, verified: new Set(verified), report });
  report.problems.push(...credentialsProblem(provider.credentialsExpireOn, today));
  return report;
}
