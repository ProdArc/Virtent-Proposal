import "server-only";
import { listMovements, type CashMovementRow } from "./cash";
import { listRecentCharges, type BankChargeRow } from "./charges/store";
import { dayOf, localToday, shiftDay } from "./dates";
import { clientStatus, dueText, missingToSend, paymentLabel } from "./financeiro-status";
import { listAllBillings, listFinancialClients, type FinancialBillingRow, type FinancialClientRow } from "./financial";
import { invoicesEnabled } from "./invoices";
import { listInvoicesWithProblem, type InvoiceRow } from "./invoices/store";
import { listPayables, type PayableRow } from "./payables";
import { daysUntil } from "./urgency";

/**
 * As notificações não são gravadas: saem dos próprios dados a cada leitura.
 * Assim uma pendência some sozinha quando é resolvida, e nada fica desatualizado.
 */

export const SEEN_COOKIE = "fin_notif_seen";

/** Antecedência para avisar que a cobrança ainda não foi enviada, igual à do alerta por e-mail. */
const SEND_WINDOW_DAYS = 5;
const PAYABLE_WINDOW_DAYS = 3;
const RECEIVED_WINDOW_DAYS = 30;
/** Quem abre pela primeira vez não recebe um mês de novidades de uma vez. */
const FIRST_VISIT_DAYS = 3;

export type NotificationKind = "boleto" | "invoice" | "overdue" | "to_send" | "payable" | "received";

export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  text: string;
  amount: number;
  href: string;
  /** Quando passou a valer: é o que decide se é novidade. */
  at: string;
  /** Dia que aparece na tela, para os recebimentos. */
  day: string;
  urgent: boolean;
}

export interface NotificationData {
  clients: FinancialClientRow[];
  billings: FinancialBillingRow[];
  payables: PayableRow[];
  movements: CashMovementRow[];
  charges: BankChargeRow[];
  invoices: InvoiceRow[];
}

const startOf = (day: string) => `${day}T00:00:00-03:00`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const joinAnd = (items: string[]) => new Intl.ListFormat("pt-BR").format(items);

function receivedItems({ billings, movements, charges }: NotificationData, today: string): Notification[] {
  const since = startOf(shiftDay(today, -RECEIVED_WINDOW_DAYS));
  const reversed = new Set(movements.map((m) => m.reverses_id).filter(Boolean));
  const billingById = new Map(billings.map((b) => [b.id, b]));
  const chargeByBilling = new Map(charges.filter((c) => c.settled_at).map((c) => [c.billing_id, c]));

  return movements
    .filter(
      (m) =>
        m.direction === "in" &&
        m.kind !== "opening" &&
        !m.reverses_id &&
        !reversed.has(m.id) &&
        Date.parse(m.created_at) >= Date.parse(since)
    )
    .map((m) => {
      const billing = m.source_type === "billing" && m.source_id ? billingById.get(m.source_id) : undefined;
      const charge = billing && chargeByBilling.get(billing.id);
      const what = billing ? paymentLabel(billing) : m.source_type === "client_setup" ? "Implantação" : m.description;
      const via = charge ? ` · ${charge.received_via === "pix" ? "Pix do boleto" : "boleto"}, baixa automática` : "";
      return {
        id: `received-${m.id}`,
        kind: "received" as const,
        title: m.counterpart ?? "Entrada no Caixa",
        text: what + via,
        amount: Number(m.amount),
        href: billing
          ? `/financeiro/${billing.client_id}?ref=${billing.due_date.slice(0, 7)}`
          : m.source_type === "client_setup"
            ? `/financeiro/${m.source_id}`
            : "/financeiro/caixa/extrato",
        at: m.created_at,
        day: dayOf(m.occurred_at),
        urgent: false,
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || Date.parse(b.at) - Date.parse(a.at));
}

export function buildNotifications(data: NotificationData, today: string): Notification[] {
  const { clients, billings, payables, charges, invoices } = data;
  const list: Notification[] = [];
  const names = new Map(clients.map((c) => [c.id, c.name]));

  for (const charge of charges) {
    if (!charge.problem) continue;
    list.push({
      id: `boleto-${charge.id}`,
      kind: "boleto",
      title: (charge.client_id && names.get(charge.client_id)) || "Cliente excluído",
      text: capitalize(charge.problem),
      amount: charge.amount_cents / 100,
      href: "/financeiro/config/boletos",
      at: charge.updated_at,
      day: dayOf(charge.updated_at),
      urgent: false,
    });
  }

  for (const invoice of invoices) {
    const month = billings.find((b) => b.id === invoice.billing_id)?.due_date.slice(0, 7);
    list.push({
      id: `invoice-${invoice.id}`,
      kind: "invoice",
      title: (invoice.client_id && names.get(invoice.client_id)) || "Cliente excluído",
      text: capitalize(invoice.problem ?? ""),
      amount: invoice.amount_cents / 100,
      href: invoice.client_id ? `/financeiro/${invoice.client_id}${month ? `?ref=${month}` : ""}` : "/financeiro",
      at: invoice.updated_at,
      day: dayOf(invoice.updated_at),
      urgent: false,
    });
  }

  const owed: Notification[] = [];
  const toSend: Notification[] = [];
  for (const client of clients) {
    // Mesmo critério da tela A receber: inativo fica de fora.
    if (client.canceled_at) continue;
    const { openItems } = clientStatus(client, billings.filter((b) => b.client_id === client.id), today);
    for (const item of openItems) {
      // Repasse Meta ainda sem os disparos preenchidos: não há o que cobrar.
      if (item.value <= 0) continue;
      const key = item.billing?.id ?? `setup-${client.id}`;
      const base = {
        title: client.name,
        amount: item.value,
        href: item.billing ? `/financeiro/${client.id}?ref=${item.dueDate.slice(0, 7)}` : `/financeiro/${client.id}`,
      };
      const what = item.billing ? paymentLabel(item.billing) : "Implantação";
      if (item.daysUntilDue < 0) {
        const day = shiftDay(item.dueDate, 1);
        owed.push({
          ...base, id: `overdue-${key}`, kind: "overdue", text: `${what} · ${dueText(item.daysUntilDue)}`,
          // Só vira atraso no dia seguinte ao vencimento.
          at: startOf(day), day: item.dueDate, urgent: true,
        });
      } else if (item.daysUntilDue <= SEND_WINDOW_DAYS && !item.sentAt) {
        const missing = missingToSend(client, item);
        const state = missing.length ? `${missing.length > 1 ? "faltam" : "falta"} ${joinAnd(missing)}` : "pronta para enviar";
        toSend.push({
          ...base, id: `to_send-${key}`, kind: "to_send", text: `${what} · ${dueText(item.daysUntilDue).toLowerCase()}, ${state}`,
          at: startOf(shiftDay(item.dueDate, -SEND_WINDOW_DAYS)), day: item.dueDate, urgent: false,
        });
      }
    }
  }
  const byDay = (a: Notification, b: Notification) => a.day.localeCompare(b.day);
  list.push(...owed.sort(byDay), ...toSend.sort(byDay));

  const bills = payables
    .filter((p) => p.status === "pending" && daysUntil(p.due_date, today) <= PAYABLE_WINDOW_DAYS)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  for (const payable of bills) {
    const days = daysUntil(payable.due_date, today);
    list.push({
      id: `payable-${payable.id}-${payable.due_date}`,
      kind: "payable",
      title: payable.title,
      text: dueText(days),
      amount: Number(payable.amount) - Number(payable.paid_amount),
      href: "/financeiro/pagar",
      // Avisa ao se aproximar e de novo quando vence.
      at: startOf(shiftDay(payable.due_date, days < 0 ? 1 : -PAYABLE_WINDOW_DAYS)),
      day: payable.due_date,
      urgent: days < 0,
    });
  }

  return [...list, ...receivedItems(data, today)];
}

/** Boleto e nota para conferir contam até alguém resolver: a rotina os regrava todo dia, e o horário não diz se é novo. */
export const isUnread = (item: Notification, seenAt: string) =>
  item.kind === "boleto" || item.kind === "invoice" || Date.parse(item.at) > Date.parse(seenAt);

/** Última visita guardada no navegador. Valor ausente ou inválido vale como primeira visita. */
export function parseSeen(value: string | undefined, today = localToday()): string {
  return value && !Number.isNaN(Date.parse(value)) ? value : startOf(shiftDay(today, -FIRST_VISIT_DAYS));
}

export async function loadNotifications(today = localToday()): Promise<Notification[]> {
  const [clients, billings, payables, movements, charges, invoices] = await Promise.all([
    listFinancialClients(),
    listAllBillings(),
    listPayables(),
    listMovements(),
    listRecentCharges(shiftDay(today, -RECEIVED_WINDOW_DAYS)),
    invoicesEnabled() ? listInvoicesWithProblem() : [],
  ]);
  return buildNotifications({ clients, billings, payables, movements, charges, invoices }, today);
}
