import Link from "next/link";
import type { ReactNode } from "react";
import { listAllBillings, listFinancialClients } from "@/lib/financial";
import { listCategories, listPayables } from "@/lib/payables";
import { computeBusinessHealth } from "@/lib/business-health";
import { localToday } from "@/lib/dates";
import { splitClientName } from "@/lib/format";
import { CardHeader, ConfigError, PageHeader, Panel } from "@/components/financeiro/ui";
import { ChartLegend, ChartTable, MonthBars } from "@/components/financeiro/MonthBars";
import { DashboardTabs } from "../DashboardTabs";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const pctFmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const monthShortFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const monthOnlyFmt = new Intl.DateTimeFormat("pt-BR", { month: "long" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthDate = (key: string) => new Date(`${key}-01T00:00:00`);
const shortMonth = (key: string) => capitalize(monthShortFmt.format(monthDate(key)).replace(".", "").replace(" de ", " "));
const longMonth = (key: string) => capitalize(monthLongFmt.format(monthDate(key)));
const money = (v: number) => (v < 0 ? `−${currency.format(-v)}` : currency.format(v));
const pct = (v: number | null) => (v === null ? "—" : `${v < 0 ? "−" : ""}${pctFmt.format(Math.abs(v))}%`);

export const dynamic = "force-dynamic";

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-secondary-ink">{label}</p>
      <p className="mt-0.5 text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink">{value}</p>
      <p className="text-xs text-secondary-ink">{note}</p>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-[13px] text-secondary-ink">{children}</p>;
}

export default async function BusinessHealthPage() {
  let snapshot: ReturnType<typeof computeBusinessHealth>;
  try {
    const [clients, billings, payables, categories] = await Promise.all([
      listFinancialClients(),
      listAllBillings(),
      listPayables().catch(() => []),
      listCategories(true).catch(() => []),
    ]);
    snapshot = computeBusinessHealth(clients, billings, payables, categories, localToday());
  } catch (err) {
    return (
      <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase."} />
    );
  }

  const { latest, mrrNow, arrNow, avgTicketNow, activeClientsNow, upsellMetaCount, upsellMetaClients } = snapshot;
  const months = snapshot.months.slice(-12);
  const latestName = latest ? monthOnlyFmt.format(monthDate(latest.key)) : "";
  const growth = latest?.mrrGrowthPct ?? null;
  const base = (key: string) => ({ key, label: shortMonth(key), title: longMonth(key) });

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Receita recorrente, margem e clientes"
        actions={<DashboardTabs active="saude" />}
      />

      <Panel className="sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div>
            <p className="text-[13px] font-medium text-secondary-ink">Receita recorrente por mês (MRR)</p>
            <p className="mt-1 text-[34px] font-semibold leading-none tracking-[-0.025em] text-ink sm:text-[44px]">
              {currency.format(mrrNow)}
            </p>
            {growth !== null && (
              <p className="mt-2 text-[13px] text-secondary-ink">
                <span
                  className={`font-medium ${growth > 0 ? "text-paid-ink" : growth < 0 ? "text-overdue-ink" : "text-ink"}`}
                >
                  {growth > 0 ? "↑ " : growth < 0 ? "↓ " : ""}
                  {pctFmt.format(Math.abs(growth))}%
                </span>{" "}
                em {latestName}, contra o mês anterior
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-10 gap-y-4 sm:grid-cols-3">
            <Stat label="Em um ano (ARR)" value={currency.format(arrNow)} note="MRR × 12" />
            <Stat label="Ticket médio" value={currency.format(avgTicketNow)} note="por cliente ativo" />
            <Stat label="Clientes ativos" value={String(activeClientsNow)} note="hoje" />
          </div>
        </div>

        <div className="mt-6">
          {months.every((m) => m.mrr === 0) ? (
            <Empty>O gráfico aparece quando houver a primeira mensalidade paga.</Empty>
          ) : (
            <>
              <MonthBars
                label="Receita recorrente por mês, em reais"
                months={months.map((m) => ({
                  ...base(m.key),
                  segments: [{ name: "MRR", value: m.mrr, fill: "bg-series-1" }],
                  tip: [
                    ["MRR", currency.format(m.mrr)],
                    ["Variação", pct(m.mrrGrowthPct)],
                  ],
                }))}
              />
              <ChartTable
                head={["Mês", "MRR", "Variação"]}
                rows={months.toReversed().map((m) => ({
                  key: m.key,
                  cells: [longMonth(m.key), currency.format(m.mrr), pct(m.mrrGrowthPct)],
                }))}
              />
            </>
          )}
        </div>
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel className="min-w-0 sm:p-6">
          <CardHeader
            title="Margem"
            description="Sem dividendos e pró-labore"
            aside={
              latest && (
                <div className="text-right">
                  <p
                    className={`text-[22px] font-semibold leading-tight tracking-[-0.02em] ${latest.margin < 0 ? "text-overdue-ink" : "text-ink"}`}
                  >
                    {money(latest.margin)}
                  </p>
                  <p className="text-xs text-secondary-ink">
                    {latest.marginPct !== null && `${pct(latest.marginPct)} `}em {latestName}
                  </p>
                </div>
              )
            }
          />
          {months.every((m) => m.revenue === 0 && m.costs === 0) ? (
            <Empty>Ainda não há recebimentos nem pagamentos.</Empty>
          ) : (
            <>
              <MonthBars
                label="Margem por mês, em reais"
                height={150}
                months={months.map((m) => ({
                  ...base(m.key),
                  segments: [
                    { name: "Margem", value: m.margin, fill: m.margin < 0 ? "bg-overdue-solid" : "bg-paid-solid" },
                  ],
                  tip: [
                    ["Margem", money(m.margin)],
                    ["Recebido", currency.format(m.revenue)],
                    ["Pago", money(-m.costs)],
                  ],
                }))}
              />
              <ChartTable
                head={["Mês", "Recebido", "Pago", "Margem", "%"]}
                rows={months.toReversed().map((m) => ({
                  key: m.key,
                  cells: [
                    shortMonth(m.key),
                    currency.format(m.revenue),
                    money(-m.costs),
                    money(m.margin),
                    pct(m.marginPct),
                  ],
                }))}
              />
            </>
          )}
        </Panel>

        <Panel className="min-w-0 sm:p-6">
          <CardHeader
            title="Entrada e saída de clientes"
            description="Churn: parte que cancelou no mês"
            aside={
              latest && (
                <div className="text-right">
                  <p
                    className={`text-[22px] font-semibold leading-tight tracking-[-0.02em] ${latest.churnedClients > 0 ? "text-overdue-ink" : "text-ink"}`}
                  >
                    {pct(latest.churnRatePct)}
                  </p>
                  <p className="text-xs text-secondary-ink">churn em {latestName}</p>
                </div>
              )
            }
          />
          <MonthBars
            label="Clientes que entraram e que cancelaram por mês"
            height={130}
            format={String}
            months={months.map((m) => ({
              ...base(m.key),
              segments: [
                { name: "Entraram", value: m.newClients, fill: "bg-series-2" },
                { name: "Cancelaram", value: -m.churnedClients, fill: "bg-overdue-solid" },
              ],
              tip: [
                ["Entraram", String(m.newClients)],
                ["Cancelaram", String(m.churnedClients)],
                ["Churn", pct(m.churnRatePct)],
              ],
            }))}
          />
          <div className="mt-3">
            <ChartLegend
              items={[
                { name: "Entraram", fill: "bg-series-2" },
                { name: "Cancelaram", fill: "bg-overdue-solid" },
              ]}
            />
          </div>
          <ChartTable
            head={["Mês", "Entraram", "Cancelaram", "Ativos", "Churn"]}
            rows={months.toReversed().map((m) => ({
              key: m.key,
              cells: [
                shortMonth(m.key),
                String(m.newClients),
                String(m.churnedClients),
                String(m.activeClientsEnd),
                pct(m.churnRatePct),
              ],
            }))}
          />
        </Panel>
      </div>

      <Panel className="mt-4 sm:p-6">
        <CardHeader
          title="Onde dá para crescer: repasse Meta"
          description={
            activeClientsNow === 0
              ? "Os clientes ativos sem o repasse Meta aparecem aqui."
              : upsellMetaCount === 0
              ? "✓ Todos os clientes ativos já usam o repasse Meta."
              : "Clientes ativos que ainda não usam. É receita nova sem precisar de cliente novo."
          }
          aside={
            upsellMetaCount > 0 && (
              <p className="text-[13px] text-secondary-ink">
                <span className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{upsellMetaCount}</span> de{" "}
                {activeClientsNow} clientes
              </p>
            )
          }
        />
        {upsellMetaCount > 0 && (
          <ul className="-mx-2 grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {upsellMetaClients.map((c) => {
              const { unit, brand } = splitClientName(c.name);
              return (
                <li key={c.id} className="min-w-0">
                  <Link
                    href={`/financeiro/${c.id}`}
                    className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-[13px] transition-colors hover:bg-surface pointer-coarse:min-h-11"
                  >
                    <span className="truncate font-medium text-ink">{unit}</span>
                    <span className="truncate text-xs text-secondary-ink">{brand}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
