import Link from "next/link";
import { listAllBillings, listFinancialClients } from "@/lib/financial";
import { listCategories, listPayables } from "@/lib/payables";
import { computeBusinessHealth, type MonthlyHealth } from "@/lib/business-health";
import { btnSecondary, ConfigError, PageHeader } from "@/components/financeiro/ui";
import { localToday } from "@/lib/dates";

// Paleta: mesma do resto do dashboard (SERIES_SETUP/SERIES_MONTHLY em
// app/financeiro/dashboard/page.tsx), mais um tom pra margem negativa.
const SERIES_MRR = "#2a78d6";
const SERIES_MARGIN_POS = "#1baf7a";
const SERIES_MARGIN_NEG = "#d6453d";

const PLOT_HEIGHT_PX = 160;
const BAR_MAX_PX = 135;

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const compactCurrency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});
const pctFmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const monthShortFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLabel = (key: string, fmt: Intl.DateTimeFormat) =>
  capitalize(fmt.format(new Date(`${key}-01T00:00:00`)).replace(".", ""));

// Com sinal: usado pra variação (crescimento do MRR), onde "+" é bom e "-" é ruim.
const fmtPctSigned = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${pctFmt.format(v)}%`);
// Sem sinal: usado pra taxa (churn), que é sempre >= 0 — não é "ganho" nem "perda", é a própria métrica.
const fmtPctRate = (v: number | null) => (v === null ? "—" : `${pctFmt.format(v)}%`);

export const dynamic = "force-dynamic";

export default async function BusinessHealthPage() {
  let configError: string | null = null;
  let months: MonthlyHealth[] = [];
  let snapshot: Awaited<ReturnType<typeof computeBusinessHealth>> | null = null;

  try {
    const [clients, billings, payables, categories] = await Promise.all([
      listFinancialClients(),
      listAllBillings(),
      listPayables().catch(() => []),
      listCategories(true).catch(() => []),
    ]);
    const todayIso = localToday();
    snapshot = computeBusinessHealth(clients, billings, payables, categories, todayIso);
    months = snapshot.months.slice(-12);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase.";
  }

  if (configError || !snapshot) return <ConfigError message={configError ?? "Erro ao calcular."} />;

  const { latest, mrrNow, arrNow, avgTicketNow, activeClientsNow, upsellMetaCount, upsellMetaClients } =
    snapshot;

  const maxMrr = Math.max(1, ...months.map((m) => m.mrr));
  const maxMarginAbs = Math.max(1, ...months.map((m) => Math.abs(m.margin)));

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Margem, potencial, churn e crescimento"
        actions={
          <div className="inline-flex rounded-[10px] bg-raised p-[3px] shadow-bevel-in">
            <Link
              href="/financeiro/dashboard"
              className="inline-flex h-7 items-center rounded-[7px] px-3 text-[13px] text-muted pointer-coarse:h-10 transition-colors hover:text-ink"
            >
              Faturamento
            </Link>
            <span className="inline-flex h-7 items-center rounded-[7px] bg-selected px-3 text-[13px] font-medium text-ink shadow-bevel-selected pointer-coarse:h-10">
              Saúde do negócio
            </span>
          </div>
        }
      />

      {/* Potencial */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">
            <span className="mr-1.5 inline-block h-2 w-2 rounded-sm align-middle" style={{ backgroundColor: SERIES_MRR }} />
            MRR (receita recorrente)
          </p>
          <p className="text-xl font-extrabold tracking-tight text-ink tabular-nums">{currency.format(mrrNow)}</p>
          <p className="text-[12px] text-subtle">por mês, clientes ativos hoje</p>
        </div>
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">Potencial anualizado (ARR)</p>
          <p className="text-xl font-extrabold tracking-tight text-ink tabular-nums">{currency.format(arrNow)}</p>
          <p className="text-[12px] text-subtle">MRR × 12</p>
        </div>
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">Ticket médio</p>
          <p className="text-xl font-extrabold tracking-tight text-ink tabular-nums">{currency.format(avgTicketNow)}</p>
          <p className="text-[12px] text-subtle">{activeClientsNow} cliente{activeClientsNow === 1 ? "" : "s"} ativo{activeClientsNow === 1 ? "" : "s"}</p>
        </div>
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">Crescimento do MRR</p>
          <p
            className={`text-xl font-extrabold tracking-tight tabular-nums ${
              latest && latest.mrrGrowthPct !== null && latest.mrrGrowthPct < 0 ? "text-overdue-ink" : "text-ink"
            }`}
          >
            {latest ? fmtPctSigned(latest.mrrGrowthPct) : "—"}
          </p>
          <p className="text-[12px] text-subtle">{latest ? monthLabel(latest.key, monthLongFmt) : "sem dado"} vs mês anterior</p>
        </div>
      </div>

      {/* Margem e churn do último mês fechado */}
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">
            Margem de {latest ? monthLabel(latest.key, monthLongFmt) : "—"}
          </p>
          <p
            className={`text-xl font-extrabold tracking-tight tabular-nums ${
              latest && latest.margin < 0 ? "text-overdue-ink" : "text-ink"
            }`}
          >
            {latest ? currency.format(latest.margin) : "—"}
          </p>
          <p className="text-[12px] text-subtle">
            {latest
              ? `${currency.format(latest.revenue)} recebido − ${currency.format(latest.costs)} pago${
                  latest.marginPct !== null ? ` · ${pctFmt.format(latest.marginPct)}% de margem` : ""
                }`
              : "sem dado"}
          </p>
        </div>
        <div className="min-w-0 rounded-3xl bg-card p-4 shadow-card">
          <p className="mb-1 text-xs font-medium text-secondary-ink">
            Churn de {latest ? monthLabel(latest.key, monthLongFmt) : "—"}
          </p>
          <p
            className={`text-xl font-extrabold tracking-tight tabular-nums ${
              latest && latest.churnedClients > 0 ? "text-overdue-ink" : "text-ink"
            }`}
          >
            {latest ? fmtPctRate(latest.churnRatePct) : "—"}
          </p>
          <p className="text-[12px] text-subtle">
            {latest ? `${latest.churnedClients} cancelado${latest.churnedClients === 1 ? "" : "s"} · ${latest.newClients} novo${latest.newClients === 1 ? "" : "s"}` : "sem dado"}
          </p>
        </div>
      </div>

      {/* Evolução do MRR */}
      <section className="rounded-3xl bg-card shadow-card p-6 sm:p-8 mb-6">
        <div className="mb-6">
          <h2 className="text-sm font-bold text-ink">Evolução do MRR</h2>
          <p className="text-xs text-subtle">Receita recorrente reconstituída mês a mês — últimos 12 meses</p>
        </div>

        {months.every((m) => m.mrr === 0) ? (
          <p className="text-sm text-secondary-ink">Sem dado suficiente ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex items-end gap-3 min-w-max pt-10 px-4">
              {months.map((m) => {
                const barPx = Math.max((m.mrr / maxMrr) * BAR_MAX_PX, m.mrr > 0 ? 3 : 0);
                return (
                  <div key={m.key} className="group relative flex w-16 flex-col items-center">
                    <div className="flex w-full flex-col justify-end" style={{ height: PLOT_HEIGHT_PX }}>
                      <span className="mb-1 text-center text-[10px] font-semibold text-muted tabular-nums">
                        {m.mrr > 0 ? compactCurrency.format(m.mrr) : "—"}
                      </span>
                      <div className="w-full rounded-t" style={{ backgroundColor: SERIES_MRR, height: barPx }} />
                    </div>
                    <p className="mt-2 text-[10px] whitespace-nowrap text-secondary-ink">
                      {monthLabel(m.key, monthShortFmt)}
                    </p>
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-strong px-3 py-2 text-left shadow-lg group-hover:block">
                      <p className="text-[12px] font-semibold text-on-strong mb-1">{monthLabel(m.key, monthLongFmt)}</p>
                      <p className="text-[12px] text-on-strong-soft tabular-nums">MRR: {currency.format(m.mrr)}</p>
                      <p className="text-[12px] text-on-strong-soft tabular-nums">Crescimento: {fmtPctSigned(m.mrrGrowthPct)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Margem mensal */}
      <section className="rounded-3xl bg-card shadow-card p-6 sm:p-8 mb-6">
        <div className="mb-6">
          <h2 className="text-sm font-bold text-ink">Margem mensal</h2>
          <p className="text-xs text-subtle">Receita paga menos custo pago, por mês de vencimento</p>
        </div>

        {months.every((m) => m.revenue === 0 && m.costs === 0) ? (
          <p className="text-sm text-secondary-ink">Sem dado suficiente ainda.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <div className="flex items-end gap-3 min-w-max pt-10 px-4">
                {months.map((m) => {
                  const barPx = Math.max((Math.abs(m.margin) / maxMarginAbs) * BAR_MAX_PX, m.margin !== 0 ? 3 : 0);
                  const positive = m.margin >= 0;
                  return (
                    <div key={m.key} className="group relative flex w-16 flex-col items-center">
                      <div
                        className="flex w-full flex-col justify-end"
                        style={{ height: PLOT_HEIGHT_PX / 2 }}
                      >
                        {positive && (
                          <>
                            <span className="mb-1 text-center text-[10px] font-semibold text-muted tabular-nums">
                              {compactCurrency.format(m.margin)}
                            </span>
                            <div className="w-full rounded-t" style={{ backgroundColor: SERIES_MARGIN_POS, height: barPx }} />
                          </>
                        )}
                      </div>
                      <div className="h-px w-full bg-hairline" />
                      <div className="flex w-full flex-col" style={{ height: PLOT_HEIGHT_PX / 2 }}>
                        {!positive && (
                          <>
                            <div className="w-full rounded-b" style={{ backgroundColor: SERIES_MARGIN_NEG, height: barPx }} />
                            <span className="mt-1 text-center text-[10px] font-semibold text-overdue-ink tabular-nums">
                              {compactCurrency.format(m.margin)}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-2 text-[10px] whitespace-nowrap text-secondary-ink">
                        {monthLabel(m.key, monthShortFmt)}
                      </p>
                      <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-strong px-3 py-2 text-left shadow-lg group-hover:block">
                        <p className="text-[12px] font-semibold text-on-strong mb-1">{monthLabel(m.key, monthLongFmt)}</p>
                        <p className="text-[12px] text-on-strong-soft tabular-nums">Receita: {currency.format(m.revenue)}</p>
                        <p className="text-[12px] text-on-strong-soft tabular-nums">Custos: {currency.format(m.costs)}</p>
                        <p className="text-[12px] text-on-strong-soft tabular-nums">
                          Margem: {currency.format(m.margin)}
                          {m.marginPct !== null && ` (${pctFmt.format(m.marginPct)}%)`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <details className="group mt-5">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold text-brand-ink hover:text-brand-ink-hover transition-colors">
                <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0 text-subtle transition-transform duration-200 group-open:rotate-90">
                  <path d="M7 4l6 6-6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Ver dados em tabela
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-2 pr-4 text-left text-[12px] font-semibold text-muted">Mês</th>
                      <th className="py-2 px-4 text-right text-[12px] font-semibold text-muted">Receita</th>
                      <th className="py-2 px-4 text-right text-[12px] font-semibold text-muted">Custos</th>
                      <th className="py-2 px-4 text-right text-[12px] font-semibold text-muted">Margem</th>
                      <th className="py-2 pl-4 text-right text-[12px] font-semibold text-muted">Churn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={m.key} className="border-b border-neutral-bg last:border-b-0">
                        <td className="py-2 pr-4 text-ink">{monthLabel(m.key, monthLongFmt)}</td>
                        <td className="py-2 px-4 text-right text-muted tabular-nums">{currency.format(m.revenue)}</td>
                        <td className="py-2 px-4 text-right text-muted tabular-nums">{currency.format(m.costs)}</td>
                        <td
                          className={`py-2 px-4 text-right font-semibold tabular-nums ${m.margin < 0 ? "text-overdue-ink" : "text-ink"}`}
                        >
                          {currency.format(m.margin)}
                          {m.marginPct !== null && <span className="ml-1 font-normal text-subtle">({pctFmt.format(m.marginPct)}%)</span>}
                        </td>
                        <td className="py-2 pl-4 text-right tabular-nums text-muted">
                          {m.churnedClients > 0 ? `${m.churnedClients} (${fmtPctRate(m.churnRatePct)})` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      {/* Potencial de upsell */}
      <section className="rounded-3xl bg-card shadow-card p-6 sm:p-8">
        <div className="mb-5">
          <h2 className="text-sm font-bold text-ink">Potencial de upsell — repasse Meta</h2>
          <p className="text-xs text-subtle">
            Clientes ativos que ainda não têm repasse Meta ligado — o jeito mais direto de aumentar o
            MRR sem captar cliente novo
          </p>
        </div>

        {upsellMetaCount === 0 ? (
          <p className="text-sm text-secondary-ink">Todos os clientes ativos já têm repasse Meta ligado.</p>
        ) : (
          <>
            <p className="mb-3 text-sm font-semibold text-ink">
              {upsellMetaCount} cliente{upsellMetaCount === 1 ? "" : "s"} sem repasse Meta
            </p>
            <ul className="divide-y divide-hairline">
              {upsellMetaClients.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/financeiro/${c.id}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm text-ink hover:text-brand-ink transition-colors"
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
