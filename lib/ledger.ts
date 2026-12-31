import { isReversal, type CashMovementRow, type MovementKind } from "@/lib/cash";
import { dayOf } from "@/lib/dates";
import { normalizeName } from "@/lib/payables";

export const MOVEMENT_KINDS: MovementKind[] = ["opening", "setup", "monthly", "payable", "manual"];

export interface LedgerFilter {
  type: string;
  kind: string;
  q: string;
  from: string;
  to: string;
}

export interface LedgerRow extends CashMovementRow {
  day: string;
  /** Saldo do caixa logo depois desta movimentação, sem considerar o filtro. */
  balance: number;
  /** Esta linha é um estorno. */
  isReversal: boolean;
  /** Esta linha foi estornada por outra. */
  isReversed: boolean;
}

/** Extrato com saldo por linha, na ordem de listMovements (mais novo primeiro). Usado na tela e no CSV. */
export function buildLedger(movements: CashMovementRow[], filter: LedgerFilter): LedgerRow[] {
  const byId = new Map(movements.map((m) => [m.id, m]));
  const reversals = new Set(movements.filter((m) => isReversal(m, byId)).map((m) => m.id));
  const reversed = new Set(
    movements.filter((m) => reversals.has(m.id)).map((m) => m.reverses_id as string)
  );

  // O saldo sai da base completa, de baixo para cima, e só depois se filtra.
  let running = 0;
  const rows = [...movements].reverse().map((m) => {
    running += m.direction === "in" ? Number(m.amount) : -Number(m.amount);
    return {
      ...m,
      day: dayOf(m.occurred_at),
      balance: Math.round(running * 100) / 100,
      isReversal: reversals.has(m.id),
      isReversed: reversed.has(m.id),
    };
  });

  const needle = normalizeName(filter.q);
  return rows.reverse().filter(
    (m) =>
      (!filter.type || m.direction === filter.type) &&
      (!filter.kind || m.kind === filter.kind) &&
      (!filter.from || m.day >= filter.from) &&
      (!filter.to || m.day <= filter.to) &&
      (!needle || normalizeName(`${m.description} ${m.counterpart ?? ""}`).includes(needle))
  );
}

export function parseLedgerFilter(sp: Record<string, string | undefined>): LedgerFilter {
  const day = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
  return {
    type: sp.type === "in" || sp.type === "out" ? sp.type : "",
    kind: MOVEMENT_KINDS.includes(sp.kind as MovementKind) ? (sp.kind as string) : "",
    q: sp.q ?? "",
    from: day(sp.from),
    to: day(sp.to),
  };
}

export function ledgerQuery(filter: LedgerFilter): string {
  return new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
}

/** Página que deu origem à movimentação. `billings` resolve a cobrança para o cliente. */
export function movementHref(
  m: CashMovementRow,
  billings: Map<string, { client_id: string; due_date: string }>
): string | null {
  if (!m.source_id) return null;
  if (m.source_type === "payable") return `/financeiro/pagar/${m.source_id}`;
  if (m.source_type === "client_setup") return `/financeiro/${m.source_id}`;
  const billing = m.source_type === "billing" ? billings.get(m.source_id) : undefined;
  return billing ? `/financeiro/${billing.client_id}?ref=${billing.due_date.slice(0, 7)}` : null;
}
