import type { FinancialBillingRow, FinancialClientRow } from "@/lib/financial";
import { calcBillingTotal } from "@/lib/financial";
import { billingKindOf } from "@/lib/billing-methods";
import { daysUntil, URGENT_WINDOW_DAYS } from "@/lib/urgency";

export { daysUntil, todayIso } from "@/lib/urgency";
export type { Tone } from "@/lib/urgency";

/**
 * Regras de status e prazo do contas a receber. Fica fora dos componentes de
 * propósito: é a parte que precisa estar certa (dinheiro), e assim dá pra
 * conferir sem renderizar tela.
 */

// ── Uma cobrança ───────────────────────────────────────────────────────

/** `overdue` é só o que já venceu; `pending` vence em até 7 dias. */
export type BillingState = "paid" | "overdue" | "pending" | "future";

export function billingState(b: FinancialBillingRow, today: string): BillingState {
  if (b.paid) return "paid";
  const days = daysUntil(b.due_date, today);
  if (days < 0) return "overdue";
  return days <= URGENT_WINDOW_DAYS ? "pending" : "future";
}

export const STATE_LABEL: Record<BillingState, string> = {
  paid: "Paga",
  overdue: "Vencida",
  pending: "Vence em até 7 dias",
  future: "A vencer",
};

/** Mês com mensalidade + repasse Meta: vale o estado que mais pede ação. */
export function worstState(billings: FinancialBillingRow[], today: string): BillingState {
  const states = billings.map((b) => billingState(b, today));
  return (["overdue", "pending", "future", "paid"] as const).find((s) => states.includes(s)) ?? "paid";
}

const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });

/** "Mensalidade de dezembro de 2026" */
export function paymentLabel(b: FinancialBillingRow): string {
  const what = billingKindOf(b) === "meta" ? "Repasse Meta" : "Mensalidade";
  return `${what} de ${monthLongFmt.format(new Date(`${b.due_date}T00:00:00`))}`;
}

/** Aviso ao registrar um valor que ainda depende de um lançamento do mês. */
export function missingValueWarning(b: FinancialBillingRow): string | undefined {
  if (billingKindOf(b) === "meta") {
    return Number(b.meta_dispatches) === 0 && Number(b.meta_cost) === 0
      ? "Os disparos e o custo da Meta ainda não foram lançados. Lance antes, senão o valor registrado fica errado."
      : undefined;
  }
  return Number(b.commission_pct) > 0 && Number(b.revenue_amount) === 0
    ? `O valor arrecadado ainda não foi informado, então os ${b.commission_pct}% de comissão não estão neste total.`
    : undefined;
}

// ── Faixas de prazo ────────────────────────────────────────────────────

export type Bucket = "overdue" | "week" | "month" | "later";

export const BUCKETS: Bucket[] = ["overdue", "week", "month", "later"];

export function bucketOf(days: number): Bucket {
  if (days < 0) return "overdue";
  if (days <= URGENT_WINDOW_DAYS) return "week";
  return days <= 30 ? "month" : "later";
}

export function dueText(days: number): string {
  if (days < 0) return `${-days} ${days === -1 ? "dia" : "dias"} de atraso`;
  if (days === 0) return "Vence hoje";
  return days === 1 ? "Vence amanhã" : `Vence em ${days} dias`;
}

// ── Um cliente ─────────────────────────────────────────────────────────

/** Uma pendência aberta: mensalidade, repasse Meta ou implantação. */
export interface OpenItem {
  /** Ausente = implantação. */
  billing?: FinancialBillingRow;
  dueDate: string;
  value: number;
  daysUntilDue: number;
  hasNfe: boolean;
  hasPix: boolean;
  sentAt: string | null;
}

export interface ClientStatus {
  /** Da mais atrasada para a mais distante. */
  openItems: OpenItem[];
  openTotal: number;
  receivedTotal: number;
}

/** Cliente tem implantação a cobrar? Valor zerado significa que não tem. */
export function hasSetupCharge(client: Pick<FinancialClientRow, "setup_value">): boolean {
  return Number(client.setup_value) > 0;
}

export function clientStatus(
  client: FinancialClientRow,
  billings: FinancialBillingRow[],
  today: string
): ClientStatus {
  const openItems: OpenItem[] = [];
  let receivedTotal = client.setup_paid ? Number(client.setup_value) : 0;

  // Implantação de R$ 0 = cliente sem implantação. Sem isso ela virava uma
  // pendência "atrasada" eterna (vence no 1º vencimento e nunca recebe baixa).
  if (hasSetupCharge(client) && !client.setup_paid) {
    const dueDate = client.setup_due_date ?? client.first_billing_date;
    openItems.push({
      dueDate,
      value: Number(client.setup_value),
      daysUntilDue: daysUntil(dueDate, today),
      hasNfe: Boolean(client.setup_nfe_path),
      hasPix: Boolean(client.setup_pix_link),
      sentAt: client.setup_email_sent_at,
    });
  }

  for (const billing of billings) {
    const { total_value } = calcBillingTotal(billing);
    if (billing.paid) {
      receivedTotal += total_value;
      continue;
    }
    openItems.push({
      billing,
      dueDate: billing.due_date,
      value: total_value,
      daysUntilDue: daysUntil(billing.due_date, today),
      hasNfe: Boolean(billing.nfe_path),
      // No boleto automático o Pix vem junto com o boleto: ninguém precisa preencher.
      hasPix: Boolean(billing.pix_link) || client.bank_charge_enabled,
      sentAt: billing.email_sent_at,
    });
  }

  openItems.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  return { openItems, openTotal: sumItems(openItems), receivedTotal };
}

export const sumItems = (items: OpenItem[]) => items.reduce((s, i) => s + i.value, 0);

/** O que falta para conseguir enviar esta cobrança. */
export function missingToSend(client: Pick<FinancialClientRow, "email">, item: OpenItem): string[] {
  if (item.sentAt) return [];
  return [!client.email && "e-mail", !item.hasNfe && "NFe", !item.hasPix && "PIX"].filter(
    (m): m is string => Boolean(m)
  );
}

// ── Filtro da lista ────────────────────────────────────────────────────

/** Uma faixa de prazo, ou "ok" = nada em aberto. */
export type StatusFilter = "" | Bucket | "ok";

export function matchesFilter(status: ClientStatus, filter: StatusFilter): boolean {
  if (filter === "") return true;
  if (filter === "ok") return status.openItems.length === 0;
  return status.openItems.some((i) => bucketOf(i.daysUntilDue) === filter);
}
