import "server-only";
import { billingKindOf, type BillingKind } from "../billing-methods";
import { dayOf, localToday, shiftDay, shiftMonth } from "../dates";
import { lacksCompanyData } from "../company-fill";
import { chargeEmailBlockedReason, type ChargeMessageKind } from "../email";
import {
  calcBillingTotal,
  listAllBillings,
  listFinancialClients,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "../financial";
import { amountMismatch, findInvoiceProblems, isAttached } from "../invoices/issue";
import { invoiceFor, listInvoicesSince, type InvoiceRow } from "../invoices/store";
import { daysUntil } from "../urgency";
import { isLive } from "./labels";
import { listMessages, messageDue, WARN_DAYS_BEFORE, type ChargeMessageRow } from "./messages";
import { amountProblem, ISSUE_DAYS_AHEAD } from "./routine";
import { chargeReference, listChargesSince, payerOf, type BankChargeRow } from "./store";
import { DEFAULT_TERMS } from "./types";
import { findChargeProblems, findPayerProblems, joinProblems } from "./validation";

/**
 * O mapa do que a rotina vai fazer e do que ela já fez. Nada é gravado: as
 * datas saem das mesmas regras da rotina, e o resultado, do que ela deixou.
 */

export type StepKey = "boleto" | "invoice" | "email" | "payment";

export type StepState =
  | "done"
  | "running"
  | "scheduled"
  /** Depende de outra etapa. */
  | "waiting"
  /** Ainda não deu errado, mas vai dar se ninguém completar o que falta. */
  | "blocked"
  | "failed"
  /** O cliente não pagou: não é falha da esteira. */
  | "late"
  /** Fica por conta de uma pessoa. */
  | "manual"
  | "none";

export interface Step {
  key: StepKey;
  state: StepState;
  text: string;
  /** Dia em que aconteceu ou vai acontecer. */
  day: string | null;
  reason: string | null;
}

export interface Reminder {
  kind: ChargeMessageKind;
  state: "done" | "scheduled" | "failed";
  day: string;
  reason: string | null;
}

export interface ScheduleItem {
  id: string;
  clientId: string;
  clientName: string;
  /** false: as datas são só uma previsão de quando sairia se o cliente fosse ligado. */
  enabled: boolean;
  /** O cadastro já permite ligar o automático. */
  canEnable: boolean;
  kind: BillingKind;
  dueDate: string;
  amountCents: number;
  steps: Step[];
  reminders: Reminder[];
}

export type EventType = "boleto" | "invoice" | "email" | "reminder" | "due";
export interface ScheduleEvent {
  day: string;
  type: EventType;
  state: StepState;
}

export interface ScheduleData {
  clients: FinancialClientRow[];
  billings: FinancialBillingRow[];
  charges: BankChargeRow[];
  /** Só as de verdade, da mais antiga para a mais nova. */
  invoices: InvoiceRow[];
  messages: ChargeMessageRow[];
}

interface Options {
  today: string;
  /** A rotina emite nota de verdade. */
  autoInvoices: boolean;
}

const shortDay = (day: string) => `${day.slice(8)}/${day.slice(5, 7)}`;
const later = (a: string, b: string) => (a > b ? a : b);

/** O que a pessoa precisa saber de um cliente, já separado do resto dos dados. */
interface Case extends Options {
  client: FinancialClientRow;
  billing: FinancialBillingRow;
  charge: BankChargeRow | null;
  invoice: InvoiceRow | null;
  /** Só as do boleto que está valendo. */
  messages: ChargeMessageRow[];
  amountCents: number;
}

const plannedText = (c: Case, day: string) =>
  c.client.bank_charge_enabled
    ? day <= c.today ? "Pronto para sair" : `Sai em ${shortDay(day)}`
    : day <= c.today ? "Sairia agora" : `Sairia em ${shortDay(day)}`;

const blockedText = (c: Case, day: string) => (day <= c.today ? "Falta completar" : `Vai travar em ${shortDay(day)}`);

function step(key: StepKey, state: StepState, text: string, day: string | null = null, reason: string | null = null): Step {
  return { key, state, text, day, reason };
}

function boletoStep(c: Case): Step {
  const { billing, charge, client, today, amountCents } = c;
  const make = step.bind(null, "boleto");
  const issuedOn = charge?.issued_at ? dayOf(charge.issued_at) : null;
  const issued = issuedOn ? `Emitido em ${shortDay(issuedOn)}` : "Emitido";

  if (charge?.status === "paid" || charge?.status === "marked_paid") return make("done", issued, issuedOn);
  if (billing.paid) return charge?.issued_at ? make("done", issued, issuedOn) : make("none", "Sem boleto");
  if (charge?.problem) return make("failed", "Deu errado", dayOf(charge.updated_at), charge.problem);
  switch (charge?.status) {
    case "open":
    case "overdue":
      return make("done", issued, issuedOn);
    case "processing":
      return make("running", "Em registro no banco", issuedOn);
    case "issuing":
    case "uncertain":
      return make("running", "Em emissão");
    case "canceled":
      return make("manual", "Cancelado no banco");
    case "expired":
      return make("manual", "Expirou sem pagamento");
  }

  // Mesma regra da rotina: quem já foi cobrado do jeito antigo não recebe boleto.
  if (!charge && (billing.email_sent_at || billing.pix_link)) return make("manual", "Cobrado à mão");
  if (billing.due_date < today) {
    return client.bank_charge_enabled
      ? make("blocked", "Venceu sem boleto", null, "a rotina não emite depois do vencimento: cobre este mês à mão")
      : make("manual", "Cobrança à mão");
  }

  const day = later(shiftDay(billing.due_date, -ISSUE_DAYS_AHEAD), today);
  const kind = billingKindOf(billing);
  const missing = amountProblem(billing, amountCents);
  const problems = missing
    ? [missing]
    : findChargeProblems(
        {
          reference: chargeReference(client.client_number, kind, billing.due_date.slice(0, 7)),
          amountCents,
          dueDate: billing.due_date,
          payer: payerOf(client),
          terms: DEFAULT_TERMS,
          message: [],
        },
        today
      );
  return problems.length > 0
    ? make("blocked", blockedText(c, day), day, joinProblems(problems))
    : make("scheduled", plannedText(c, day), day);
}

function invoiceStep(c: Case, boleto: Step): Step {
  const { billing, client, invoice, today } = c;
  const make = step.bind(null, "invoice");
  const ours = invoice !== null && isAttached(invoice, billing);
  const day = invoice ? dayOf(invoice.issued_at ?? invoice.updated_at) : null;

  if (invoice?.status === "authorized") {
    const problem = amountMismatch(invoice, billing) ?? invoice.problem;
    if (problem) return make("failed", "Precisa conferir", dayOf(invoice.updated_at), problem);
    return ours ? make("done", `Nº ${invoice.number}`, day) : make("running", "Autorizada, falta anexar", day);
  }
  if (billing.nfe_path && !ours) return make("done", "Anexada à mão");
  if (invoice?.problem) return make("failed", "Deu errado", dayOf(invoice.updated_at), invoice.problem);
  if (invoice?.status === "canceled") return make("manual", "Cancelada");
  if (invoice && invoice.status !== "rejected") return make("running", "Aguardando o governo", day);

  if (billing.paid) return make("none", "Sem nota");
  if (billingKindOf(billing) === "meta" || !c.autoInvoices || boleto.state === "manual") return make("manual", "Anexe à mão");

  // A nota sai na mesma execução do boleto.
  const planned = boleto.state === "done" ? today : boleto.day && later(boleto.day, today);
  const problems = findInvoiceProblems(client);
  if (problems.length > 0) return make("blocked", planned ? blockedText(c, planned) : "Falta completar", planned, joinProblems(problems));
  if (boleto.state !== "done" && boleto.state !== "scheduled") return make("waiting", "Espera o boleto", planned);
  return make("scheduled", plannedText(c, planned ?? today), planned);
}

function emailStep(c: Case, boleto: Step, invoice: Step): Step {
  const { billing, client, charge, messages, today } = c;
  const make = step.bind(null, "email");

  const message = messages.find((m) => m.kind === "boleto");
  if (message?.sent_at) return make("done", `Enviado em ${shortDay(dayOf(message.sent_at))}`, dayOf(message.sent_at));
  if (billing.email_sent_at && !(charge && isLive(charge))) {
    const day = dayOf(billing.email_sent_at);
    return make("done", `Enviado à mão em ${shortDay(day)}`, day);
  }
  if (billing.paid) return make("none", "Não precisou");
  if (message?.status === "failed") return make("failed", "Não foi enviado", today, message.problem);
  if (message) return make("running", "Enviando", today);
  if (boleto.state === "manual") return make("manual", "Envie à mão");

  const ready = boleto.state === "done";
  const planned = ready ? today : boleto.day && later(boleto.day, today);
  // A rotina só alerta perto do vencimento: antes disso ainda dá tempo.
  const urgent = ready && client.bank_charge_enabled && daysUntil(billing.due_date, today) <= WARN_DAYS_BEFORE;
  const noAddress = chargeEmailBlockedReason(client, { ...billing, nfe_path: "anexada" });
  if (noAddress) {
    return urgent
      ? make("failed", "Não foi enviado", planned, noAddress)
      : make("blocked", planned ? blockedText(c, planned) : "Falta completar", planned, noAddress);
  }
  if (boleto.state !== "done" && boleto.state !== "scheduled") return make("waiting", "Espera o boleto", planned);
  if (invoice.state === "manual" && urgent) {
    return make("failed", "Não foi enviado", planned, "falta anexar a NFe desta cobrança");
  }
  if (invoice.state !== "done" && invoice.state !== "scheduled") return make("waiting", "Espera a nota fiscal", planned);
  return make("scheduled", plannedText(c, planned ?? today), planned);
}

function paymentStep({ billing, charge, today }: Case): Step {
  const make = step.bind(null, "payment");
  const due = billing.due_date;
  const received = charge?.status === "paid" || charge?.status === "marked_paid";
  if (received && charge.problem) return make("failed", "Precisa conferir", dayOf(charge.updated_at), charge.problem);
  if (billing.paid) {
    const day = billing.paid_at ? dayOf(billing.paid_at) : null;
    return make("done", day ? `Pago em ${shortDay(day)}` : "Pago", day);
  }
  if (received) return make("running", "Dando baixa", due);
  const days = daysUntil(due, today);
  if (days < 0) return make("late", `Atrasado há ${-days} ${days === -1 ? "dia" : "dias"}`, due);
  return make("scheduled", days === 0 ? "Vence hoje" : `Vence em ${shortDay(due)}`, due);
}

/** Lembretes já enviados e os que ainda saem, se o cliente não pagar antes. */
function remindersOf({ billing, messages, charge, today }: Case, boleto: Step, email: Step): Reminder[] {
  const list: Reminder[] = messages
    .filter((m) => m.kind !== "boleto" && (m.sent_at || m.status === "failed"))
    .map((m) =>
      m.sent_at
        ? { kind: m.kind, state: "done", day: dayOf(m.sent_at), reason: null }
        : { kind: m.kind, state: "failed", day: today, reason: m.problem }
    );
  const firstEmail = email.day && later(email.day, today);
  const byHand = boleto.state === "manual" || (email.state === "done" && !(charge && isLive(charge)));
  if (billing.paid || byHand || !firstEmail) return list;

  const sent = messages.filter((m) => m.sent_at).map((m) => ({ kind: m.kind, day: dayOf(m.sent_at!) }));
  if (!sent.some((m) => m.kind === "boleto")) sent.push({ kind: "boleto", day: firstEmail });
  // Percorre os dias com a própria regra da rotina, para o mapa nunca divergir dela.
  const last = shiftDay(billing.due_date, 13);
  for (let day = today; day <= last; day = shiftDay(day, 1)) {
    const kind = messageDue(billing.due_date, sent, day);
    if (!kind) continue;
    sent.push({ kind, day });
    if (!list.some((r) => r.kind === kind)) list.push({ kind, state: "scheduled", day, reason: null });
  }
  return list.sort((a, b) => a.day.localeCompare(b.day));
}

export function buildSchedule(data: ScheduleData, options: Options): ScheduleItem[] {
  const clients = new Map(data.clients.map((c) => [c.id, c]));
  const charges = new Map(data.charges.filter((c) => c.billing_id).map((c) => [c.billing_id, c]));

  return data.billings.flatMap((billing): ScheduleItem[] => {
    const client = clients.get(billing.client_id);
    if (!client) return [];
    const charge = charges.get(billing.id) ?? null;
    const kind = billingKindOf(billing);
    const own = data.invoices.filter((i) => i.client_id === client.id);
    const invoice = kind === "monthly" ? invoiceFor(own, client, billing) : null;
    // Cliente inativo só aparece se ficou algo por resolver.
    if (client.canceled_at && !charge?.problem && !invoice?.problem) return [];

    const amountCents = Math.round(calcBillingTotal(billing).total_value * 100);
    const messages = charge ? data.messages.filter((m) => m.charge_id === charge.id && m.boleto_id === charge.provider_id) : [];
    const c: Case = { ...options, client, billing, charge, invoice, messages, amountCents };
    const boleto = boletoStep(c);
    const nota = invoiceStep(c, boleto);
    const email = emailStep(c, boleto, nota);
    return [
      {
        id: billing.id,
        clientId: client.id,
        clientName: client.name,
        enabled: client.bank_charge_enabled,
        canEnable: !client.canceled_at && findPayerProblems(payerOf(client)).length === 0,
        kind,
        dueDate: billing.due_date,
        amountCents,
        steps: [boleto, nota, email, paymentStep(c)],
        reminders: remindersOf(c, boleto, email),
      },
    ];
  });
}

export const hasFailed = (item: ScheduleItem) => [...item.steps, ...item.reminders].some((s) => s.state === "failed");
export const willBlock = (item: ScheduleItem) => item.steps.some((s) => s.state === "blocked");

/** O que sairia se a emissão rodasse agora, só dos clientes ligados, e quem pararia no caminho. */
export function readyNow(items: ScheduleItem[], today: string) {
  const ready = { boleto: 0, invoice: 0, email: 0, reminder: 0 };
  const clients = new Set<string>();
  const stuck = new Map<string, string>();
  for (const item of items.filter((i) => i.enabled)) {
    for (const { key, state, day, reason } of item.steps) {
      if (key === "payment" || !day || day > today) continue;
      if (state === "scheduled") {
        ready[key]++;
        clients.add(item.clientName);
      } else if (state === "blocked" && reason && !stuck.has(item.clientName)) stuck.set(item.clientName, reason);
    }
    for (const { state, day } of item.reminders) {
      if (state !== "scheduled" || day > today) continue;
      ready.reminder++;
      clients.add(item.clientName);
    }
  }
  return { ...ready, clients: [...clients], stuck: [...stuck].map(([name, reason]) => ({ name, reason })) };
}

/** O que entra no calendário. Vencimento é sempre no dia do vencimento, mesmo que o pagamento tenha sido em outro. */
export function eventsOf(item: ScheduleItem): ScheduleEvent[] {
  const events: ScheduleEvent[] = [];
  for (const { key, state, day } of item.steps) {
    if (key === "payment") events.push({ day: item.dueDate, type: "due", state });
    else if (day && state !== "manual" && state !== "none") events.push({ day, type: key, state });
  }
  for (const { day, state } of item.reminders) events.push({ day, type: "reminder", state });
  return events;
}

export interface Schedule {
  items: ScheduleItem[];
  /** Clientes ativos sem razão social ou endereço, que a Receita pode completar. */
  incomplete: { id: string; name: string; cnpj: string }[];
  /** Boletos com pendência cuja cobrança foi excluída: não têm esteira. */
  orphans: number;
  hasBefore: boolean;
  hasAfter: boolean;
}

/** Tudo que aparece no mês pedido, mais o que deu errado em qualquer época. */
export async function loadSchedule(month: string, autoInvoices: boolean, today = localToday()): Promise<Schedule> {
  // Dois meses de folga: emissão e lembretes caem em mês diferente do vencimento.
  const first = month < today.slice(0, 7) ? month : today.slice(0, 7);
  const since = `${shiftMonth(first, -2)}-01`;
  const [clients, billings, charges, invoices] = await Promise.all([
    listFinancialClients(),
    listAllBillings(),
    listChargesSince(since),
    listInvoicesSince(since),
  ]);
  const messages = await listMessages(charges.map((c) => c.id));
  const flagged = new Set([...charges, ...invoices].filter((row) => row.problem).map((row) => row.billing_id));
  const relevant = billings.filter((b) => b.due_date >= since || flagged.has(b.id));
  return {
    items: buildSchedule({ clients, billings: relevant, charges, invoices, messages }, { today, autoInvoices }),
    incomplete: clients.filter(lacksCompanyData).map((c) => ({ id: c.id, name: c.name, cnpj: c.cnpj ?? "" })),
    orphans: charges.filter((c) => c.problem && !c.billing_id).length,
    hasBefore: billings.some((b) => b.due_date < `${month}-01`),
    hasAfter: billings.some((b) => b.due_date >= `${shiftMonth(month, 1)}-01`),
  };
}
