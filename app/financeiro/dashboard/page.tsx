import Link from "next/link";
import {
  calcBillingTotal,
  distinctSegments,
  listAllBillings,
  listFinancialClients,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "@/lib/financial";
import { CardHeader, ConfigError, HeroCard, PageHeader, Panel } from "@/components/financeiro/ui";
import { FilterSelect } from "@/components/ui/FilterSelect";
import { CashFlowPanel, type CashFlowWindow } from "@/components/financeiro/CashFlowPanel";
import { ChartLegend, ChartTable, MonthBars } from "@/components/financeiro/MonthBars";
import { listPayables } from "@/lib/payables";
import { remainingAmount } from "@/lib/payables-status";
import { daysUntil } from "@/lib/financeiro-status";
import { localToday } from "@/lib/dates";
import { splitClientName } from "@/lib/format";
import { DashboardTabs } from "./DashboardTabs";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pctFmt = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });
const monthShortFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const orDash = (v: number) => (v > 0 ? currency.format(v) : "—");

const PATH = "/financeiro/dashboard";
const TOP_CLIENTS = 10;

const STATUS_OPTIONS = [
  { value: "", label: "Faturado" },
  { value: "paid", label: "Recebido" },
  { value: "open", label: "Em aberto" },
  { value: "overdue", label: "Vencido" },
];

/** Linhas de faturamento com a barra de participação embaixo do nome. */
function RevenueTable({
  what,
  rows,
  max,
  showMeta,
  hideHead = false,
}: {
  what: string;
  rows: {
    key: string;
    name: string;
    detail: string;
    href?: string;
    setup: number;
    monthly: number;
    total: number;
    passThrough: number;
  }[];
  max: number;
  showMeta: boolean;
  hideHead?: boolean;
}) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
      <thead className={hideHead ? "sr-only" : ""}>
        <tr className="text-left text-[12px] text-muted">
          <th className="px-3 py-2 font-medium">{what}</th>
          <th className="hidden w-32 px-3 py-2 text-right font-medium md:table-cell">Implantação</th>
          <th className="hidden w-32 px-3 py-2 text-right font-medium md:table-cell">Mensalidades</th>
          {showMeta && <th className="hidden w-32 px-3 py-2 text-right font-medium lg:table-cell">Repasse Meta</th>}
          <th className="w-32 px-3 py-2 text-right font-medium">Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="[&>td]:transition-colors hover:[&>td]:bg-surface">
            <td className="rounded-l-lg px-3 py-2">
              <span className="flex items-baseline gap-2">
                {r.href ? (
                  <Link
                    href={r.href}
                    className="truncate font-medium text-ink hover:text-brand-ink hover:underline pointer-coarse:-my-2.5 pointer-coarse:py-2.5"
                  >
                    {r.name}
                  </Link>
                ) : (
                  <span className="truncate font-medium text-ink">{r.name}</span>
                )}
                <span className="truncate text-xs text-secondary-ink">{r.detail}</span>
              </span>
              <span aria-hidden="true" className="mt-1.5 flex h-1 max-w-md gap-0.5">
                {r.monthly > 0 && (
                  <span className="rounded-full bg-series-1" style={{ width: `${(r.monthly / max) * 100}%` }} />
                )}
                {r.setup > 0 && (
                  <span className="rounded-full bg-series-2" style={{ width: `${(r.setup / max) * 100}%` }} />
                )}
              </span>
            </td>
            <td className="hidden px-3 text-right tabular-nums text-muted md:table-cell">{orDash(r.setup)}</td>
            <td className="hidden px-3 text-right tabular-nums text-muted md:table-cell">{orDash(r.monthly)}</td>
            {showMeta && (
              <td className="hidden px-3 text-right tabular-nums text-muted lg:table-cell">{orDash(r.passThrough)}</td>
            )}
            <td className="rounded-r-lg px-3 text-right font-medium tabular-nums text-ink">
              {currency.format(r.total)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Data em que o cliente entrou: o vencimento da implantação, que é quando a
 * unidade de fato começou. Cai pro 1º vencimento da mensalidade quando a
 * implantação não tem data — nunca usa `created_at`, senão todo cliente
 * antigo migrado pro sistema apareceria como entrada do mês do cadastro.
 */
function clientEntryDate(c: FinancialClientRow): string {
  return c.setup_due_date ?? c.first_billing_date;
}

function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

function monthLabel(key: string, fmt: Intl.DateTimeFormat): string {
  return capitalize(fmt.format(new Date(`${key}-01T00:00:00`)).replace(".", ""));
}

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; status?: string; client?: string; segment?: string }>;
}) {
  const { month, status, client, segment } = await searchParams;
  const activeStatus = status ?? "";
  const activeClient = client ?? "";
  const activeSegment = segment ?? "";

  let clients: FinancialClientRow[] = [];
  let billings: FinancialBillingRow[] = [];
  let configError: string | null = null;

  try {
    [clients, billings] = await Promise.all([listFinancialClients(), listAllBillings()]);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase.";
  }

  if (configError) return <ConfigError message={configError} />;

  const todayIso = localToday();
  const clientsById = new Map(clients.map((c) => [c.id, c]));

  // Meses de referência disponíveis: união das mensalidades e das entradas.
  const monthSet = new Set<string>();
  for (const b of billings) monthSet.add(monthKey(b.due_date));
  for (const c of clients) monthSet.add(monthKey(clientEntryDate(c)));
  const availableMonths = [...monthSet].sort((a, b) => b.localeCompare(a));
  const activeMonth = month && monthSet.has(month) ? month : "";

  const segmentSuggestions = distinctSegments(clients);

  /** Aplica o filtro de status a um item cobrado (implantação ou mensalidade). */
  function matchesStatus(paid: boolean, dueDate: string): boolean {
    if (activeStatus === "paid") return paid;
    if (activeStatus === "open") return !paid;
    if (activeStatus === "overdue") return !paid && dueDate < todayIso;
    return true;
  }

  const inClientFilter = (id: string) => !activeClient || id === activeClient;
  const inSegmentFilter = (id: string) =>
    !activeSegment || clientsById.get(id)?.segment === activeSegment;

  // --- Faturamento por cliente (respeita todos os filtros) ---
  interface ClientRevenue {
    id: string;
    name: string;
    setup: number;
    /** Faturamento recorrente da Virtent: mensalidade + comissão + adicional por disparo. */
    monthly: number;
    commission: number;
    metaFee: number;
    /** Custo da Meta só repassado ao cliente — entra no caixa, mas fica fora do faturamento. */
    passThrough: number;
  }
  const revenueByClient = new Map<string, ClientRevenue>();
  const ensureRow = (id: string): ClientRevenue => {
    const existing = revenueByClient.get(id);
    if (existing) return existing;
    const row: ClientRevenue = {
      id,
      name: clientsById.get(id)?.name ?? "Cliente removido",
      setup: 0,
      monthly: 0,
      commission: 0,
      metaFee: 0,
      passThrough: 0,
    };
    revenueByClient.set(id, row);
    return row;
  };

  for (const c of clients) {
    if (!inClientFilter(c.id) || !inSegmentFilter(c.id)) continue;
    const entry = clientEntryDate(c);
    if (activeMonth && monthKey(entry) !== activeMonth) continue;
    if (!matchesStatus(c.setup_paid, entry)) continue;
    ensureRow(c.id).setup += c.setup_value;
  }

  for (const b of billings) {
    if (!inClientFilter(b.client_id) || !inSegmentFilter(b.client_id)) continue;
    if (activeMonth && monthKey(b.due_date) !== activeMonth) continue;
    if (!matchesStatus(b.paid, b.due_date)) continue;
    const { revenue_value, commission_value, meta_fee_value, pass_through_value } =
      calcBillingTotal(b);
    const row = ensureRow(b.client_id);
    row.monthly += revenue_value;
    row.commission += commission_value;
    row.metaFee += meta_fee_value;
    row.passThrough += pass_through_value;
  }

  const clientRows = [...revenueByClient.values()]
    .map((r) => ({ ...r, total: r.setup + r.monthly }))
    .filter((r) => r.total > 0 || r.passThrough > 0)
    .sort((a, b) => b.total - a.total);

  const setupTotal = clientRows.reduce((s, r) => s + r.setup, 0);
  const monthlyTotal = clientRows.reduce((s, r) => s + r.monthly, 0);
  const commissionTotal = clientRows.reduce((s, r) => s + r.commission, 0);
  const metaFeeTotal = clientRows.reduce((s, r) => s + r.metaFee, 0);
  const passThroughTotal = clientRows.reduce((s, r) => s + r.passThrough, 0);
  const grandTotal = setupTotal + monthlyTotal;

  // --- Faturamento por segmento (mesmo recorte de clientRows, agrupado) ---
  interface SegmentRevenue {
    segment: string;
    setup: number;
    monthly: number;
    passThrough: number;
    clientCount: number;
  }
  const revenueBySegment = new Map<string, SegmentRevenue>();
  for (const r of clientRows) {
    const label = clientsById.get(r.id)?.segment || "Sem segmento";
    const row = revenueBySegment.get(label) ?? {
      segment: label,
      setup: 0,
      monthly: 0,
      passThrough: 0,
      clientCount: 0,
    };
    row.setup += r.setup;
    row.monthly += r.monthly;
    row.passThrough += r.passThrough;
    row.clientCount += 1;
    revenueBySegment.set(label, row);
  }
  const segmentRows = [...revenueBySegment.values()]
    .map((r) => ({ ...r, total: r.setup + r.monthly }))
    .sort((a, b) => b.total - a.total);

  // --- Clientes que entraram no mês de referência ---
  const enteredClients = clients.filter(
    (c) =>
      inClientFilter(c.id) &&
      inSegmentFilter(c.id) &&
      (!activeMonth || monthKey(clientEntryDate(c)) === activeMonth)
  );

  // --- Série mensal: implantação x mensalidade ---
  // Ignora o filtro de mês de propósito: o gráfico É a visão do tempo todo; o
  // mês selecionado aparece destacado em vez de virar uma barra só.
  const byMonth = new Map<string, { setup: number; monthly: number }>();
  const bucket = (key: string) => {
    const b = byMonth.get(key) ?? { setup: 0, monthly: 0 };
    byMonth.set(key, b);
    return b;
  };
  for (const c of clients) {
    if (!inClientFilter(c.id) || !inSegmentFilter(c.id)) continue;
    const entry = clientEntryDate(c);
    if (!matchesStatus(c.setup_paid, entry)) continue;
    bucket(monthKey(entry)).setup += c.setup_value;
  }
  for (const b of billings) {
    if (!inClientFilter(b.client_id) || !inSegmentFilter(b.client_id)) continue;
    if (!matchesStatus(b.paid, b.due_date)) continue;
    bucket(monthKey(b.due_date)).monthly += calcBillingTotal(b).revenue_value;
  }
  const months = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({ key, ...v, total: v.setup + v.monthly }))
    .filter((m) => m.total > 0);

  // Fluxo de caixa: cruza recebíveis e contas a pagar em aberto por janela de
  // vencimento. Falha silenciosa se o módulo de pagar ainda não foi instalado
  // no banco — o resto do dashboard não deve quebrar por causa disso.
  let cashFlow: CashFlowWindow[] | null = null;
  try {
    const payables = await listPayables();
    const openPayables = payables.filter((p) => p.status === "pending");
    const openBillings = billings.filter((b) => !b.paid);
    cashFlow = [7, 30].map((days) => ({
      days,
      toReceive: openBillings
        .filter((b) => {
          const d = daysUntil(b.due_date, todayIso);
          return d <= days; // vencidos entram: ainda são caixa esperado
        })
        .reduce((s, b) => s + calcBillingTotal(b).total_value, 0),
      toPay: openPayables
        .filter((p) => daysUntil(p.due_date, todayIso) <= days)
        .reduce((s, p) => s + remainingAmount(p), 0),
    }));
  } catch {
    cashFlow = null;
  }

  const thisMonth = monthKey(todayIso);
  const scopeLabel = activeMonth ? `em ${monthLongFmt.format(new Date(`${activeMonth}-01T00:00:00`))}` : "em todo o período";
  const statusLabel = { paid: "Recebido", open: "Em aberto", overdue: "Vencido" }[activeStatus] ?? "Faturado";
  // Só faz sentido avisar quando o total mistura os dois: meses já gerados à frente.
  const forecastTotal = activeMonth
    ? 0
    : months.filter((m) => m.key > thisMonth).reduce((s, m) => s + m.total, 0);
  const hasFilter = Boolean(activeMonth || activeStatus || activeClient || activeSegment);

  const monthHref = (key: string) => {
    const params = new URLSearchParams();
    if (key !== activeMonth) params.set("month", key);
    if (activeClient) params.set("client", activeClient);
    if (activeSegment) params.set("segment", activeSegment);
    if (activeStatus) params.set("status", activeStatus);
    const query = params.toString();
    return query ? `${PATH}?${query}` : PATH;
  };

  const clientTable = clientRows.map((r) => {
    const { unit, brand } = splitClientName(r.name);
    return { ...r, key: r.id, name: unit, detail: brand, href: `/financeiro/${r.id}` };
  });
  const maxClient = Math.max(1, ...clientRows.map((r) => r.total));
  const showMeta = passThroughTotal > 0;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Quanto foi faturado, por mês e por cliente"
        actions={<DashboardTabs active="faturamento" />}
      />

      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <FilterSelect
          name="month"
          label="Mês de referência"
          defaultValue={activeMonth}
          options={[
            { value: "", label: "Todo o período" },
            ...availableMonths.map((m) => ({ value: m, label: monthLabel(m, monthLongFmt) })),
          ]}
          basePath={PATH}
        />
        <FilterSelect
          name="status"
          label="Situação"
          defaultValue={activeStatus}
          options={STATUS_OPTIONS}
          basePath={PATH}
        />
        <FilterSelect
          name="client"
          label="Cliente"
          defaultValue={activeClient}
          options={[
            { value: "", label: "Todos os clientes" },
            ...clients.map((c) => ({ value: c.id, label: c.name })),
          ]}
          basePath={PATH}
        />
        {segmentSuggestions.length > 0 && (
          <FilterSelect
            name="segment"
            label="Segmento"
            defaultValue={activeSegment}
            options={[
              { value: "", label: "Todos os segmentos" },
              ...segmentSuggestions.map((s) => ({ value: s, label: s })),
            ]}
            basePath={PATH}
          />
        )}
      </div>

      <HeroCard
        label={`${statusLabel} ${scopeLabel}`}
        value={currency.format(grandTotal)}
        hint={
          <>
            {forecastTotal > 0 && <>Inclui {currency.format(forecastTotal)} de meses que ainda vão chegar. </>}
            {showMeta && <>Fora deste total: {currency.format(passThroughTotal)} de custo da Meta, só repassado. </>}
            {hasFilter && (
              <Link href={PATH} className="font-medium text-brand-ink hover:text-brand-ink-hover">
                Limpar filtros
              </Link>
            )}
          </>
        }
      >
        {grandTotal > 0 && (
          <>
            <div aria-hidden="true" className="mb-4 flex h-2 gap-0.5 overflow-hidden rounded-full">
              {monthlyTotal > 0 && <span className="min-w-1 bg-series-1" style={{ flexGrow: monthlyTotal, flexBasis: 0 }} />}
              {setupTotal > 0 && <span className="min-w-1 bg-series-2" style={{ flexGrow: setupTotal, flexBasis: 0 }} />}
            </div>
            <div className="flex flex-wrap gap-x-10 gap-y-3">
              {(
                [
                  ["Mensalidades", monthlyTotal, "bg-series-1"],
                  ["Implantação", setupTotal, "bg-series-2"],
                ] as const
              ).map(([name, value, fill]) => (
                <div key={name}>
                  <p className="flex items-center gap-2 text-xs text-muted">
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full ${fill}`} />
                    {name} · {pctFmt.format(value / grandTotal)}
                  </p>
                  <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{currency.format(value)}</p>
                  {fill === "bg-series-1" && commissionTotal + metaFeeTotal > 0 && (
                    <p className="text-xs text-secondary-ink">
                      {[
                        commissionTotal > 0 && `${currency.format(commissionTotal)} de comissão`,
                        metaFeeTotal > 0 && `${currency.format(metaFeeTotal)} de adicional por disparo`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              ))}
              <div>
                <p className="text-xs text-muted">Clientes que entraram</p>
                <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{enteredClients.length}</p>
              </div>
            </div>
          </>
        )}
      </HeroCard>

      <div className={`mt-4 grid gap-4 ${cashFlow ? "xl:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}>
        <Panel className="min-w-0 sm:p-6">
          <CardHeader
            title="Faturamento por mês"
            description="Clique em um mês para filtrar a página"
            aside={
              <ChartLegend
                items={[
                  { name: "Mensalidades", fill: "bg-series-1" },
                  { name: "Implantação", fill: "bg-series-2" },
                  ...(months.some((m) => m.key > thisMonth)
                    ? [{ name: "Previsto", fill: "bg-ink/60", hatch: true }]
                    : []),
                ]}
              />
            }
          />
          {months.length === 0 ? (
            <p className="py-10 text-center text-[13px] text-secondary-ink">Nenhum faturamento com esses filtros.</p>
          ) : (
            <>
              <MonthBars
                label="Faturamento por mês, em reais"
                height={230}
                months={months.map((m) => ({
                  key: m.key,
                  label: monthLabel(m.key, monthShortFmt).replace(" de ", " "),
                  title: monthLabel(m.key, monthLongFmt),
                  segments: [
                    { name: "Mensalidades", value: m.monthly, fill: "bg-series-1" },
                    { name: "Implantação", value: m.setup, fill: "bg-series-2" },
                  ],
                  tip: [
                    ["Total", currency.format(m.total)],
                    ["Mensalidades", currency.format(m.monthly)],
                    ["Implantação", currency.format(m.setup)],
                  ],
                  forecast: m.key > thisMonth,
                  dimmed: activeMonth !== "" && m.key !== activeMonth,
                  href: monthHref(m.key),
                }))}
              />
              <ChartTable
                head={["Mês", "Mensalidades", "Implantação", "Total"]}
                rows={months.toReversed().map((m) => ({
                  key: m.key,
                  cells: [
                    monthLabel(m.key, monthLongFmt) + (m.key > thisMonth ? " (previsto)" : ""),
                    currency.format(m.monthly),
                    currency.format(m.setup),
                    currency.format(m.total),
                  ],
                }))}
              />
            </>
          )}
          <p className="mt-4 text-xs text-secondary-ink">
            A implantação entra no mês em que vence, e a mensalidade, no mês de referência.
          </p>
        </Panel>
        {cashFlow && <CashFlowPanel windows={cashFlow} />}
      </div>

      {clientRows.length > 0 && (
        <>
          {segmentSuggestions.length > 0 && !activeSegment && !activeClient && (
            <Panel padded={false} className="mt-4 p-1.5 sm:p-3">
              <h2 className="px-3 pb-1 pt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">Por segmento</h2>
              <RevenueTable
                what="Segmento"
                rows={segmentRows.map((r) => ({
                  ...r,
                  key: r.segment,
                  name: r.segment,
                  detail: `${r.clientCount} ${r.clientCount === 1 ? "cliente" : "clientes"}`,
                }))}
                max={Math.max(1, ...segmentRows.map((r) => r.total))}
                showMeta={showMeta}
              />
            </Panel>
          )}

          <Panel padded={false} className="mt-4 p-1.5 sm:p-3">
            <h2 className="flex flex-wrap items-baseline gap-x-2 px-3 pb-1 pt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">
              Por cliente
              <span className="text-xs font-normal tracking-normal text-secondary-ink">
                {clientRows.length} {clientRows.length === 1 ? "cliente" : "clientes"} · {currency.format(grandTotal)}
              </span>
            </h2>
            <RevenueTable what="Cliente" rows={clientTable.slice(0, TOP_CLIENTS)} max={maxClient} showMeta={showMeta} />
            {clientTable.length > TOP_CLIENTS && (
              <details className="group">
                <summary className="w-fit cursor-pointer list-none px-3 py-2.5 text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover group-open:hidden">
                  Ver os outros {clientTable.length - TOP_CLIENTS} clientes
                </summary>
                <RevenueTable
                  what="Cliente"
                  rows={clientTable.slice(TOP_CLIENTS)}
                  max={maxClient}
                  showMeta={showMeta}
                  hideHead
                />
              </details>
            )}
          </Panel>
        </>
      )}
    </>
  );
}
