import Link from "next/link";
import type { FinancialBillingRow } from "@/lib/financial";
import { calcBillingTotal } from "@/lib/financial";
import { billingState, STATE_LABEL, type BillingState } from "@/lib/financeiro-status";
import { BILLING_KIND_LABEL, billingKindOf } from "@/lib/billing-methods";
import { dayLabel } from "@/lib/dates";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const MONTH_ABBR = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

/**
 * Cada quadrado mostra SEMPRE a inicial do mês — a identidade do mês não pode
 * depender de hover. O status vem da cor, e a forma diferencia os dois casos
 * que não podem ser confundidos por quem não distingue verde de vermelho:
 * "atrasada" ganha um halo e "a vencer" é vazado em vez de sólido.
 */
const CELL_CLASS: Record<BillingState, string> = {
  paid: "bg-paid-solid text-white",
  overdue: "bg-overdue-solid text-white ring-2 ring-overdue-line",
  pending: "bg-pending-solid text-white",
  future: "bg-card text-neutral-ink border border-neutral-line",
};

// Mês com mensalidade + repasse Meta vira UM quadrado: vale o estado que
// mais pede ação entre os dois.
const STATE_PRIORITY: BillingState[] = ["overdue", "pending", "future", "paid"];

export function MonthTimeline({
  billings,
  today,
  limit = 12,
  order = "desc",
  clientId,
}: {
  billings: FinancialBillingRow[];
  today: string;
  limit?: number;
  /** "desc": mais recente primeiro (padrão do painel). "asc": do mais antigo ao mais novo — lê como uma linha do tempo. */
  order?: "asc" | "desc";
  /** Com o id do cliente, cada mês vira link pra aquela referência na ficha. */
  clientId?: string;
}) {
  const byMonth = new Map<string, FinancialBillingRow[]>();
  for (const b of billings) {
    const key = b.due_date.slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), b]);
  }
  // Pega sempre os `limit` meses mais recentes; só a ordem de exibição muda.
  const recent = [...byMonth.entries()].sort(([a], [b]) => b.localeCompare(a)).slice(0, limit);
  if (order === "asc") recent.reverse();

  if (recent.length === 0) {
    return <p className="text-xs text-secondary-ink">Nenhuma referência gerada ainda.</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {recent.map(([monthKey, rows]) => {
        const states = rows.map((b) => billingState(b, today));
        const state = STATE_PRIORITY.find((s) => states.includes(s)) ?? "paid";
        const monthIndex = Number(monthKey.slice(5, 7)) - 1;
        const label = monthLongFmt.format(new Date(`${monthKey}-01T00:00:00`));
        const allSent = rows.every((b) => b.email_sent_at);
        const details = rows
          .map((b) => {
            const sent = b.email_sent_at
              ? `e-mail enviado em ${dayLabel(b.email_sent_at)}`
              : "e-mail não enviado";
            const kind = rows.length > 1 ? `${BILLING_KIND_LABEL[billingKindOf(b)]}: ` : "";
            return `${kind}${STATE_LABEL[billingState(b, today)]} · ${currency.format(calcBillingTotal(b).total_value)} · ${sent}`;
          })
          .join("\n");
        const cellClass = `relative flex h-6 w-6 shrink-0 items-center justify-center rounded text-[10px] font-bold leading-none ${CELL_CLASS[state]}`;
        const content = (
          <>
            {MONTH_ABBR[monthIndex]}
            {allSent && (
              <span
                aria-hidden="true"
                title=""
                className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-card bg-brand"
              />
            )}
          </>
        );
        return clientId ? (
          <Link
            key={monthKey}
            href={`/financeiro/${clientId}?ref=${monthKey}`}
            title={`${label}\n${details}`}
            aria-label={`${label}: ${STATE_LABEL[state]}`}
            className={`${cellClass} transition-transform hover:scale-110`}
          >
            {content}
          </Link>
        ) : (
          <span key={monthKey} title={`${label}\n${details}`} className={cellClass}>
            {content}
          </span>
        );
      })}
    </div>
  );
}

/** Legenda da timeline — as cores sozinhas não se explicam. */
export function MonthTimelineLegend() {
  const items: [BillingState, string][] = [
    ["paid", "Paga"],
    ["pending", "Em aberto"],
    ["overdue", "Atrasada / vencendo"],
    ["future", "A vencer"],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {items.map(([state, label]) => (
        <span key={state} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-3 w-3 rounded ${CELL_CLASS[state]}`} />
          <span className="text-[10.5px] text-secondary-ink">{label}</span>
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="h-2 w-2 rounded-full border border-card bg-brand" />
        <span className="text-[10.5px] text-secondary-ink">Cobrança enviada</span>
      </span>
    </div>
  );
}
