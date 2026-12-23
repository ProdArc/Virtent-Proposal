import "server-only";
import { calcBillingTotal, type FinancialBillingRow, type FinancialClientRow } from "@/lib/financial";
import { billingKindOf, type BillingKind } from "@/lib/billing-methods";
import { normalizeName, type CategoryRow, type PayableRow } from "@/lib/payables";

// Categorias de distribuição de lucro — não são custo operacional, são o
// dinheiro que SOBRA depois da margem saindo do caixa da empresa. Contar
// como custo faria a margem cair artificialmente todo mês que o sócio se
// paga, escondendo a margem operacional real.
const MARGIN_EXCLUDED_CATEGORY_NAMES = ["Dividendos", "Folha / Pró-labore"].map(normalizeName);

/**
 * Saúde do negócio: margem, MRR/potencial, churn e crescimento — métricas que
 * não aparecem em "Faturamento por mês" (que é só receita bruta por ciclo).
 * Fica num módulo próprio porque a lógica de "MRR reconstituído mês a mês" é
 * densa o bastante pra merecer ficar fora do componente de página.
 *
 * Definições (documentadas aqui porque não são óbvias):
 * - Margem: receita PAGA menos custo PAGO no mês (due_date da cobrança /
 *   due_date da conta) — só conta o que já se realizou, nunca o em aberto.
 *   Dividendos e pró-labore ficam de fora do custo (ver MARGIN_EXCLUDED_CATEGORY_NAMES).
 * - MRR ("receita recorrente mensal"): por cliente ativo, soma do valor da
 *   cobrança PAGA mais recente de cada forma de cobrança (mensalidade e
 *   repasse Meta contam separado, já que são séries independentes — ver
 *   billingSeries em lib/financial.ts). Reconstituído retroativamente mês a
 *   mês: "MRR em março" usa só cobranças com due_date <= fim de março.
 * - Churn: clientes cancelados no mês / clientes ativos no início do mês.
 */

function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

function monthEndIso(key: string): string {
  const [year, month] = key.split("-").map(Number);
  // Dia 0 do mês seguinte = último dia do mês atual.
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function clientEntryDate(c: FinancialClientRow): string {
  return c.setup_due_date ?? c.first_billing_date;
}

export interface MonthlyHealth {
  key: string;
  revenue: number;
  costs: number;
  margin: number;
  /** null quando não há receita no mês — % não faz sentido dividindo por zero. */
  marginPct: number | null;
  newClients: number;
  churnedClients: number;
  activeClientsEnd: number;
  /** % de clientes ativos no início do mês que cancelaram durante o mês. */
  churnRatePct: number | null;
  mrr: number;
  /** % de variação do MRR vs o mês anterior. null no 1º mês da série (sem base de comparação). */
  mrrGrowthPct: number | null;
}

export interface BusinessHealthSnapshot {
  months: MonthlyHealth[];
  /** Último mês com due_date <= hoje — "o mês passado fechado", usado pros KPIs de destaque. */
  latest: MonthlyHealth | null;
  activeClientsNow: number;
  mrrNow: number;
  arrNow: number;
  avgTicketNow: number;
  /** Clientes ativos sem repasse Meta ligado — potencial de upsell mais óbvio do produto. */
  upsellMetaCount: number;
  upsellMetaClients: { id: string; name: string }[];
}

export function computeBusinessHealth(
  clients: FinancialClientRow[],
  billings: FinancialBillingRow[],
  payables: PayableRow[],
  categories: CategoryRow[],
  todayIso: string
): BusinessHealthSnapshot {
  const marginExcludedCategoryIds = new Set(
    categories.filter((c) => MARGIN_EXCLUDED_CATEGORY_NAMES.includes(normalizeName(c.name))).map((c) => c.id)
  );
  // Meses observados: desde a 1ª entrada de cliente até o mês atual — garante
  // que a série de MRR/churn não "começa" tarde só porque a 1ª cobrança paga
  // demorou a existir.
  const firstEntry = clients.reduce(
    (min, c) => (clientEntryDate(c) < min ? clientEntryDate(c) : min),
    todayIso
  );
  const monthSet = new Set<string>();
  for (let cursor = monthKey(firstEntry); cursor <= monthKey(todayIso); ) {
    monthSet.add(cursor);
    const [y, m] = cursor.split("-").map(Number);
    cursor = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;
  }
  const monthKeys = [...monthSet].sort();

  // Índice por cliente+tipo, ordenado por due_date — pra achar rápido "a
  // cobrança paga mais recente até tal data" sem reordenar a cada mês.
  const paidByClientKind = new Map<string, FinancialBillingRow[]>();
  for (const b of billings) {
    if (!b.paid) continue;
    const key = `${b.client_id}:${billingKindOf(b)}`;
    const arr = paidByClientKind.get(key) ?? [];
    arr.push(b);
    paidByClientKind.set(key, arr);
  }
  for (const arr of paidByClientKind.values()) arr.sort((a, b) => a.due_date.localeCompare(b.due_date));

  /** Valor da cobrança paga mais recente de um cliente+tipo até (inclusive) `asOfIso`. */
  function latestPaidValue(clientId: string, kind: BillingKind, asOfIso: string): number {
    const arr = paidByClientKind.get(`${clientId}:${kind}`);
    if (!arr) return 0;
    let found: FinancialBillingRow | null = null;
    for (const b of arr) {
      if (b.due_date > asOfIso) break;
      found = b;
    }
    return found ? calcBillingTotal(found).revenue_value : 0;
  }

  function mrrAsOf(asOfIso: string): number {
    let total = 0;
    for (const c of clients) {
      const active = clientEntryDate(c) <= asOfIso && (!c.canceled_at || c.canceled_at.slice(0, 10) > asOfIso);
      if (!active) continue;
      total += latestPaidValue(c.id, "monthly", asOfIso);
      if (c.bill_meta) total += latestPaidValue(c.id, "meta", asOfIso);
    }
    return total;
  }

  const paidPayablesByMonth = new Map<string, number>();
  for (const p of payables) {
    if (p.status !== "paid") continue;
    if (marginExcludedCategoryIds.has(p.category_id)) continue;
    const key = monthKey(p.due_date);
    paidPayablesByMonth.set(key, (paidPayablesByMonth.get(key) ?? 0) + p.paid_amount);
  }

  const paidRevenueByMonth = new Map<string, number>();
  for (const b of billings) {
    if (!b.paid) continue;
    const key = monthKey(b.due_date);
    paidRevenueByMonth.set(key, (paidRevenueByMonth.get(key) ?? 0) + calcBillingTotal(b).revenue_value);
  }

  const newClientsByMonth = new Map<string, number>();
  const churnedClientsByMonth = new Map<string, number>();
  for (const c of clients) {
    const entryKey = monthKey(clientEntryDate(c));
    newClientsByMonth.set(entryKey, (newClientsByMonth.get(entryKey) ?? 0) + 1);
    if (c.canceled_at) {
      const churnKey = monthKey(c.canceled_at);
      churnedClientsByMonth.set(churnKey, (churnedClientsByMonth.get(churnKey) ?? 0) + 1);
    }
  }

  let runningActive = 0;
  let prevMrr: number | null = null;
  const months: MonthlyHealth[] = monthKeys.map((key) => {
    const end = monthEndIso(key);
    const activeAtStart = runningActive;
    const newClients = newClientsByMonth.get(key) ?? 0;
    const churnedClients = churnedClientsByMonth.get(key) ?? 0;
    runningActive += newClients - churnedClients;

    const revenue = paidRevenueByMonth.get(key) ?? 0;
    const costs = paidPayablesByMonth.get(key) ?? 0;
    const margin = revenue - costs;
    const mrr = mrrAsOf(end);

    const month: MonthlyHealth = {
      key,
      revenue,
      costs,
      margin,
      marginPct: revenue > 0 ? (margin / revenue) * 100 : null,
      newClients,
      churnedClients,
      activeClientsEnd: runningActive,
      churnRatePct: activeAtStart > 0 ? (churnedClients / activeAtStart) * 100 : null,
      mrr,
      mrrGrowthPct: prevMrr !== null && prevMrr > 0 ? ((mrr - prevMrr) / prevMrr) * 100 : null,
    };
    prevMrr = mrr;
    return month;
  });

  // "Último mês fechado": o mês atual normalmente está incompleto (cobranças
  // deste mês ainda nem venceram todas), então os KPIs de destaque olham pro
  // mês anterior — senão "churn deste mês" sempre pareceria ótimo só por
  // ainda não ter acontecido.
  const currentMonthKey = monthKey(todayIso);
  const closedMonths = months.filter((m) => m.key < currentMonthKey);
  const latest = closedMonths.at(-1) ?? months.at(-1) ?? null;

  const activeClients = clients.filter((c) => !c.canceled_at);
  const mrrNow = mrrAsOf(todayIso);
  const avgTicketNow = activeClients.length > 0 ? mrrNow / activeClients.length : 0;

  const upsellMetaClients = activeClients
    .filter((c) => !c.bill_meta)
    .map((c) => ({ id: c.id, name: c.name }));

  return {
    months,
    latest,
    activeClientsNow: activeClients.length,
    mrrNow,
    arrNow: mrrNow * 12,
    avgTicketNow,
    upsellMetaCount: upsellMetaClients.length,
    upsellMetaClients,
  };
}
