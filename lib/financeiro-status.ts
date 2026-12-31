import type { FinancialBillingRow, FinancialClientRow } from "@/lib/financial";
import { calcBillingTotal } from "@/lib/financial";
import { billingKindOf } from "@/lib/billing-methods";
import {
  daysUntil,
  groupForDays,
  todayIso,
  URGENT_WINDOW_DAYS,
  type Tone,
  type UrgencyGroup,
} from "@/lib/urgency";

// As primitivas puras moram em lib/urgency.ts (sem server-only, pra poderem
// ser usadas por client component). Reexportadas aqui por conveniência.
export {
  daysUntil,
  groupForDays,
  todayIso,
  URGENT_WINDOW_DAYS,
  GROUP_ORDER,
  GROUP_LABEL,
  GROUP_HINT,
  GROUP_TONE,
} from "@/lib/urgency";
export type { Tone, UrgencyGroup } from "@/lib/urgency";

/**
 * Regras de status e urgência do painel financeiro. Fica fora dos componentes
 * de propósito: é a parte que precisa estar certa (dinheiro), e assim dá pra
 * conferir sem renderizar tela.
 */


export function billingState(b: FinancialBillingRow, today: string): BillingState {
  if (b.paid) return "paid";
  const days = daysUntil(b.due_date, today);
  if (days < 0) return "overdue";
  if (days <= URGENT_WINDOW_DAYS) return "overdue"; // ≤7 dias também é ação imediata
  if (days <= 30) return "pending";
  return "future";
}

/** Estado de uma cobrança. `overdue` cobre atrasado E vencendo em ≤7 dias — os dois pedem ação imediata. */
export type BillingState = "paid" | "overdue" | "pending" | "future";

export const STATE_LABEL: Record<BillingState, string> = {
  paid: "Paga",
  overdue: "Atrasada ou vencendo",
  pending: "Em aberto",
  future: "A vencer",
};

export const STATE_TONE: Record<BillingState, Tone> = {
  paid: "paid",
  overdue: "overdue",
  pending: "pending",
  future: "neutral",
};

// ── Urgência do cliente ────────────────────────────────────────────────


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

/** Uma pendência aberta — mensalidade ou implantação, tratadas igual pro cálculo de urgência. */
export interface OpenItem {
  kind: "setup" | "monthly";
  /** Cobrança de origem — pode haver 2 no mesmo vencimento (mensalidade + repasse Meta). */
  billingId?: string;
  dueDate: string;
  value: number;
  daysUntilDue: number;
  label: string;
}

export interface ClientStatus {
  openItems: OpenItem[];
  openTotal: number;
  receivedTotal: number;
  overdueCount: number;
  /** Vencidos + vencendo em ≤7 dias: alimenta o card "Ação urgente". */
  urgentCount: number;
  /** Menor prazo entre as pendências (negativo = atrasado); null se não há nada em aberto. */
  soonestDays: number | null;
  group: UrgencyGroup;
  /** O que fazer agora, já resolvido pra UI. */
  action: { tone: Tone; label: string };
  /** false quando o cliente não tem implantação (valor R$ 0): nada a cobrar nem a mostrar. */
  hasSetup: boolean;
  /** Estado da implantação como camada própria (cadastro), separada do prazo. */
  setupTone: Tone;
  setupLabel: string;
  /** Pendências administrativas que travam o envio (NFe, PIX, e-mail). */
  blockers: string[];
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const dayFmt = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

function shortMonth(iso: string): string {
  const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const [year, month] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]}/${String(year).slice(2)}`;
}


/** Insumos que faltam pra conseguir enviar a cobrança de um ciclo. */
function billingBlockers(client: FinancialClientRow, b: FinancialBillingRow): string[] {
  const missing: string[] = [];
  if (!client.email) missing.push("e-mail da unidade");
  if (!b.nfe_path) missing.push("NFe");
  if (!b.pix_link) missing.push("link PIX");
  return missing;
}

function setupBlockers(client: FinancialClientRow): string[] {
  const missing: string[] = [];
  if (!client.email) missing.push("e-mail da unidade");
  if (!client.setup_nfe_path) missing.push("NFe da implantação");
  if (!client.setup_pix_link) missing.push("link PIX da implantação");
  return missing;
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
  let openTotal = 0;
  let receivedTotal = client.setup_paid ? client.setup_value : 0;
  let overdueCount = 0;
  let urgentCount = 0;

  // Implantação de R$ 0 = cliente sem implantação. Sem isso ela virava uma
  // pendência "atrasada" eterna (vence no 1º vencimento e nunca recebe baixa).
  const hasSetup = hasSetupCharge(client);

  if (hasSetup && !client.setup_paid) {
    const due = client.setup_due_date ?? client.first_billing_date;
    const days = daysUntil(due, today);
    openItems.push({
      kind: "setup",
      dueDate: due,
      value: client.setup_value,
      daysUntilDue: days,
      label: "Implantação",
    });
    openTotal += client.setup_value;
    if (days < 0) overdueCount += 1;
    if (days <= URGENT_WINDOW_DAYS) urgentCount += 1;
  }

  for (const b of billings) {
    const { total_value } = calcBillingTotal(b);
    if (b.paid) {
      receivedTotal += total_value;
      continue;
    }
    const days = daysUntil(b.due_date, today);
    openItems.push({
      kind: "monthly",
      billingId: b.id,
      dueDate: b.due_date,
      value: total_value,
      daysUntilDue: days,
      label: billingKindOf(b) === "meta" ? `${shortMonth(b.due_date)} · Meta` : shortMonth(b.due_date),
    });
    openTotal += total_value;
    if (days < 0) overdueCount += 1;
    if (days <= URGENT_WINDOW_DAYS) urgentCount += 1;
  }

  openItems.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  const soonest = openItems[0] ?? null;
  const soonestDays = soonest ? soonest.daysUntilDue : null;

  // Camada de cadastro (implantação) — azul enquanto em andamento, vermelho se
  // já venceu, verde quando concluída. Nunca âmbar, pra não colidir com prazo.
  const setupDue = client.setup_due_date ?? client.first_billing_date;
  const setupOverdue = hasSetup && !client.setup_paid && daysUntil(setupDue, today) < 0;
  const setupTone: Tone = !hasSetup ? "neutral" : client.setup_paid ? "paid" : setupOverdue ? "overdue" : "onboarding";
  const setupLabel = !hasSetup
    ? "Sem implantação"
    : client.setup_paid
    ? "Implantação concluída"
    : setupOverdue
      ? "Implantação vencida"
      : "Implantação em andamento";

  // Bloqueios administrativos da pendência mais próxima.
  let blockers: string[] = [];
  if (soonest?.kind === "setup") blockers = setupBlockers(client);
  else if (soonest?.kind === "monthly") {
    const b = billings.find((x) => x.id === soonest.billingId);
    blockers = b ? billingBlockers(client, b) : [];
  }

  return {
    openItems,
    openTotal,
    receivedTotal,
    overdueCount,
    urgentCount,
    soonestDays,
    group: groupForDays(soonestDays),
    action: nextAction(client, billings, today, soonest, blockers),
    hasSetup,
    setupTone,
    setupLabel,
    blockers,
  };
}

function nextAction(
  client: FinancialClientRow,
  billings: FinancialBillingRow[],
  today: string,
  soonest: OpenItem | null,
  blockers: string[]
): { tone: Tone; label: string } {
  if (!soonest) return { tone: "paid", label: "Tudo em dia" };

  const days = soonest.daysUntilDue;
  const when =
    days < 0
      ? `atrasada há ${-days} ${plural(-days, "dia", "dias")}`
      : days === 0
        ? "vence hoje"
        : `vence em ${days} ${plural(days, "dia", "dias")}`;

  if (blockers.length > 0) {
    return { tone: days <= URGENT_WINDOW_DAYS ? "overdue" : "pending", label: `Falta ${blockers[0]} · ${when}` };
  }

  const alreadySent =
    soonest.kind === "setup"
      ? client.setup_email_sent_at
      : (billings.find((x) => x.id === soonest.billingId)?.email_sent_at ?? null);

  if (!alreadySent) {
    return { tone: days <= URGENT_WINDOW_DAYS ? "overdue" : "pending", label: `Cobrança pronta para enviar · ${when}` };
  }

  return {
    tone: days < 0 ? "overdue" : "neutral",
    label: `Enviada em ${dayFmt(alreadySent)} · ${when}`,
  };
}

// ── Filtros ────────────────────────────────────────────────────────────

export type StatusFilter = "" | "urgent" | "overdue" | "upcoming" | "ok";

export const FILTER_LABEL: Record<StatusFilter, string> = {
  "": "Todos",
  urgent: "Ação urgente",
  overdue: "Atrasado",
  upcoming: "A vencer",
  ok: "Em dia",
};

export function matchesFilter(status: ClientStatus, filter: StatusFilter): boolean {
  switch (filter) {
    case "urgent":
      return status.urgentCount > 0;
    case "overdue":
      return status.overdueCount > 0;
    case "upcoming":
      return status.openItems.length > 0 && status.overdueCount === 0;
    case "ok":
      return status.openItems.length === 0;
    default:
      return true;
  }
}
