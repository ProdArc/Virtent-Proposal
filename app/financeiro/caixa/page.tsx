import Link from "next/link";
import { getCashBalance, getOpeningMovement, listMovements, type CashMovementRow } from "@/lib/cash";
import { calcBillingTotal, listAllBillings, listFinancialClients } from "@/lib/financial";
import { listPayables } from "@/lib/payables";
import { remainingAmount } from "@/lib/payables-status";
import { listManualReceivables, type ManualReceivableRow } from "@/lib/manual-receivables";
import { dayOf, localToday, shiftDay } from "@/lib/dates";
import { Bank, ChartPieSlice, HandCoins, ListBullets, Receipt } from "@phosphor-icons/react/dist/ssr";
import { getLiveBalances, type LiveBalance } from "@/lib/pluggy-connections";
import { BankBalanceCard, btnSecondary, CardHeader, HeroCard, inputClass, PageHeader, Panel, QuickAction } from "@/components/financeiro/ui";
import { SummaryCard } from "@/components/financeiro/SummaryCard";
import { BalanceChart } from "@/components/financeiro/BalanceChart";
import { NewEntryButton } from "./NewEntryButton";
import { OpeningBalanceButton } from "./OpeningBalanceButton";
import { ManualReceivablesList } from "./ManualReceivablesList";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const signed = (n: number) => `${n < 0 ? "−" : "+"}${currency.format(Math.abs(n))}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Dinheiro que ainda vai entrar ou sair, pela data de vencimento. */
interface Forecast {
  due: string;
  receber: number;
  pagar: number;
}

function sumForecast(items: Forecast[], until: string) {
  const inRange = items.filter((i) => i.due <= until);
  return {
    receber: inRange.reduce((s, i) => s + i.receber, 0),
    pagar: inRange.reduce((s, i) => s + i.pagar, 0),
  };
}

/** Primeiro dia em que o saldo previsto fica negativo. Vencidos contam como hoje. */
function firstNegativeDay(items: Forecast[], saldo: number, today: string, until: string) {
  const byDay = new Map<string, number>();
  for (const i of items) {
    if (i.due > until) continue;
    const day = i.due < today ? today : i.due;
    byDay.set(day, (byDay.get(day) ?? 0) + i.receber - i.pagar);
  }
  let running = saldo;
  for (const day of [...byDay.keys()].sort()) {
    running += byDay.get(day) ?? 0;
    if (running < -0.004) return { day, balance: running };
  }
  return null;
}

function ProjectionCard({ label, saldo, data }: { label: string; saldo: number; data: { receber: number; pagar: number } }) {
  const projected = saldo + data.receber - data.pagar;
  return (
    <div className="rounded-2xl bg-raised p-4">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p
        className={`mt-1 text-[22px] font-semibold tracking-[-0.02em] tabular-nums ${
          projected < 0 ? "text-overdue-ink" : "text-ink"
        }`}
      >
        {projected < 0 && "−"}
        {currency.format(Math.abs(projected))}
      </p>
      <dl className="mt-3 space-y-1 text-xs">
        {[
          ["Saldo hoje", currency.format(saldo)],
          ["A receber", `+${currency.format(data.receber)}`],
          ["A pagar", `−${currency.format(data.pagar)}`],
        ].map(([dt, dd]) => (
          <div key={dt} className="flex justify-between gap-3">
            <dt className="text-secondary-ink">{dt}</dt>
            <dd className="tabular-nums text-ink">{dd}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export const dynamic = "force-dynamic";

export default async function CaixaPage({
  searchParams,
}: {
  searchParams: Promise<{ until?: string }>;
}) {
  const sp = await searchParams;
  const untilParam = sp.until && /^\d{4}-\d{2}-\d{2}$/.test(sp.until) ? sp.until : "";

  let movements: CashMovementRow[] = [];
  let balance = { balance: 0, total_in: 0, total_out: 0, movements: 0 };
  let opening: CashMovementRow | null = null;
  let configError: string | null = null;

  try {
    [movements, balance, opening] = await Promise.all([
      listMovements(),
      getCashBalance(),
      getOpeningMovement(),
    ]);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar o caixa.";
  }

  if (configError) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="max-w-lg text-center">
          <p className="text-xs uppercase tracking-[0.18em] font-semibold text-pending-ink mb-3">
            Configuração pendente
          </p>
          <h1 className="text-xl font-bold text-ink mb-2">Caixa ainda não instalado no banco</h1>
          <p className="text-sm text-neutral-ink leading-relaxed">
            Rode a migração <code className="font-mono">008_caixa.sql</code> no SQL Editor do
            Supabase para criar o livro de movimentações.
          </p>
          <p className="mt-3 text-xs text-secondary-ink">{configError}</p>
        </div>
      </div>
    );
  }

  const today = localToday();
  const monthKey = today.slice(0, 7);
  const monthName = monthLongFmt.format(new Date(`${monthKey}-01T00:00:00`));

  const inMonth = movements.filter((m) => m.kind !== "opening" && dayOf(m.occurred_at).startsWith(monthKey));
  const sumOf = (direction: "in" | "out") =>
    inMonth.filter((m) => m.direction === direction).reduce((s, m) => s + Number(m.amount), 0);
  const entradasMes = sumOf("in");
  const saidasMes = sumOf("out");
  const resultadoMes = entradasMes - saidasMes;

  // ── Previsto (ainda não aconteceu), não se mistura com o saldo ──
  let forecast: Forecast[] = [];
  let openManualReceivables: ManualReceivableRow[] = [];
  try {
    const [clients, billings, payables, manualReceivables] = await Promise.all([
      listFinancialClients(),
      listAllBillings(),
      listPayables().catch(() => []),
      listManualReceivables().catch(() => []),
    ]);
    openManualReceivables = manualReceivables.filter((r) => r.status === "pending");
    forecast = [
      ...billings
        .filter((b) => !b.paid)
        .map((b) => ({ due: b.due_date, receber: calcBillingTotal(b).total_value, pagar: 0 })),
      ...clients
        .filter((c) => !c.setup_paid)
        .map((c) => ({ due: c.setup_due_date ?? c.first_billing_date, receber: Number(c.setup_value), pagar: 0 })),
      ...openManualReceivables.map((r) => ({ due: r.due_date, receber: Number(r.amount), pagar: 0 })),
      ...payables
        .filter((p) => p.status === "pending")
        .map((p) => ({ due: p.due_date, receber: 0, pagar: remainingAmount(p) })),
    ];
  } catch {
    // Um módulo indisponível não deve derrubar o painel de caixa.
  }

  // Só o que vence até o fim deste mês: os ciclos dos próximos meses já existem
  // no banco e inflariam o previsto.
  const previsto = sumForecast(forecast, `${monthKey}-31`);

  // ── Evolução do saldo, mês a mês (últimos 12) ──
  const byMonth = new Map<string, number>();
  for (const m of movements) {
    const key = dayOf(m.occurred_at).slice(0, 7);
    const delta = m.direction === "in" ? Number(m.amount) : -Number(m.amount);
    byMonth.set(key, (byMonth.get(key) ?? 0) + delta);
  }
  let running = 0;
  const chartSeries = [...byMonth.keys()]
    .sort()
    .map((key) => {
      running += byMonth.get(key) ?? 0;
      return { key, balance: round2(running) };
    })
    .slice(-12);

  const saldo = balance.balance;
  const in30Days = shiftDay(today, 30);
  const negative = firstNegativeDay(forecast, saldo, today, in30Days);

  // Sem conexão ou com a Pluggy fora do ar, a parte dos bancos não aparece.
  let liveBalances: LiveBalance[] = [];
  try {
    liveBalances = await getLiveBalances();
  } catch {
    liveBalances = [];
  }
  const connected = liveBalances.filter((b) => !b.error);
  const withError = liveBalances.length - connected.length;
  const bancosTotal = round2(connected.reduce((s, b) => s + b.balance, 0));
  const diff = round2(bancosTotal - saldo);
  const bate = Math.abs(diff) <= 0.01;

  return (
    <>
      <PageHeader
        title="Caixa"
        subtitle="Dinheiro que já entrou e saiu de fato"
        actions={
          <>
            <OpeningBalanceButton
              amount={opening ? (opening.direction === "in" ? Number(opening.amount) : -Number(opening.amount)) : 0}
              date={opening ? dayOf(opening.occurred_at) : today}
            />
            <NewEntryButton />
          </>
        }
      />

      <HeroCard
        label="Saldo em caixa"
        value={`${saldo < 0 ? "−" : ""}${currency.format(Math.abs(saldo))}`}
        tone={saldo < 0 ? "overdue" : "neutral"}
        hint={
          <>
            {balance.movements} {balance.movements === 1 ? "movimentação registrada" : "movimentações registradas"}
          </>
        }
        side={
          liveBalances.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {liveBalances.map((b) => (
                <BankBalanceCard
                  key={b.connectionId}
                  name={b.accountName ?? b.institutionName}
                  value={currency.format(b.balance)}
                  error={b.error}
                />
              ))}
            </div>
          ) : undefined
        }
      >
        <div className="flex flex-wrap gap-2">
          <QuickAction href="/financeiro/caixa/extrato" label="Extrato" icon={ListBullets} />
          <QuickAction href="/financeiro/caixa/banco" label="Banco" icon={Bank} />
          <QuickAction href="/financeiro/caixa/dre" label="DRE" icon={ChartPieSlice} />
          <QuickAction href="/financeiro" label="A receber" icon={HandCoins} />
          <QuickAction href="/financeiro/pagar" label="A pagar" icon={Receipt} />
        </div>
      </HeroCard>

      <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryCard
          label={`Entradas de ${monthName}`}
          value={currency.format(entradasMes)}
          hint="já recebido"
          href={`/financeiro/caixa/extrato?type=in&from=${monthKey}-01&to=${today}`}
        />
        <SummaryCard
          label={`Saídas de ${monthName}`}
          value={`−${currency.format(saidasMes)}`}
          hint="já pago"
          href={`/financeiro/caixa/extrato?type=out&from=${monthKey}-01&to=${today}`}
        />
        <SummaryCard
          label="Falta receber"
          value={currency.format(previsto.receber)}
          hint="vencido ou vence até o fim do mês"
          href="/financeiro"
        />
        <SummaryCard
          label="Falta pagar"
          value={currency.format(previsto.pagar)}
          hint="vencido ou vence até o fim do mês"
          href="/financeiro/pagar"
        />
      </div>

      <ManualReceivablesList items={openManualReceivables} today={today} />

      {connected.length > 0 && (
        <Panel className="mb-4">
          <CardHeader
            title="Conferência com o banco"
            description="Soma dos bancos conectados contra o saldo do sistema"
            aside={
              <Link href="/financeiro/caixa/banco" className={btnSecondary}>
                Ver movimentações do banco
              </Link>
            }
          />
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              { dt: "Nos bancos", dd: currency.format(bancosTotal), tone: "text-ink" },
              { dt: "No sistema", dd: currency.format(saldo), tone: "text-ink" },
              {
                dt: "Diferença",
                dd: bate ? "✓ Tudo certo" : signed(diff),
                tone: bate ? "text-paid-ink" : "text-pending-ink",
              },
            ].map(({ dt, dd, tone }) => (
              <div key={dt} className="rounded-2xl bg-raised p-3.5">
                <dt className="text-xs text-secondary-ink">{dt}</dt>
                <dd className={`mt-0.5 text-base font-semibold tabular-nums ${tone}`}>{dd}</dd>
              </div>
            ))}
          </dl>
          {withError > 0 && (
            <p className="mt-3 text-xs text-secondary-ink">
              {withError === 1
                ? "1 conta está sem saldo agora e não entra nesta soma."
                : `${withError} contas estão sem saldo agora e não entram nesta soma.`}
            </p>
          )}
        </Panel>
      )}

      <Panel className="mb-4">
        <CardHeader
          title={`Resultado de ${monthName}`}
          description="Entradas menos saídas até hoje"
          aside={
            <Link href="/financeiro/caixa/dre" className={btnSecondary}>
              Ver DRE
            </Link>
          }
        />
        <p
          className={`text-[24px] font-semibold tracking-[-0.02em] tabular-nums ${
            resultadoMes < 0 ? "text-overdue-ink" : "text-ink"
          }`}
        >
          {signed(resultadoMes)}
        </p>
        {entradasMes + saidasMes > 0 && (
          <div aria-hidden="true" className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
            <div className="bg-paid-solid" style={{ flexGrow: entradasMes }} />
            <div className="bg-onboarding-solid" style={{ flexGrow: saidasMes }} />
          </div>
        )}
        <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-secondary-ink">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-paid-solid" />
            Entradas {currency.format(entradasMes)}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-onboarding-solid" />
            Saídas −{currency.format(saidasMes)}
          </span>
        </div>
      </Panel>

      <Panel className="mb-4">
        <CardHeader
          title="Saldo previsto"
          description="Saldo de hoje, mais o que falta receber, menos o que falta pagar até a data"
          aside={
            <form action="/financeiro/caixa" className="flex items-center gap-2">
              <label htmlFor="until" className="text-xs text-secondary-ink">
                Até
              </label>
              <input
                id="until"
                name="until"
                type="date"
                required
                min={today}
                defaultValue={untilParam || undefined}
                className={`${inputClass} w-40`}
              />
              <button type="submit" className={btnSecondary}>
                Calcular
              </button>
            </form>
          }
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {untilParam && (
            <ProjectionCard
              label={`Até ${dateFmt(untilParam)}`}
              saldo={saldo}
              data={sumForecast(forecast, untilParam)}
            />
          )}
          <ProjectionCard label="Em 7 dias" saldo={saldo} data={sumForecast(forecast, shiftDay(today, 7))} />
          <ProjectionCard label="Em 30 dias" saldo={saldo} data={sumForecast(forecast, in30Days)} />
        </div>
        {negative && (
          <p className="mt-3 rounded-lg bg-overdue-bg px-3 py-2 text-xs text-overdue-ink">
            O saldo previsto fica negativo em {dateFmt(negative.day)}: −{currency.format(Math.abs(negative.balance))}.
          </p>
        )}
      </Panel>

      <Panel>
        <CardHeader title="Evolução do saldo" description="Saldo ao fim de cada mês" />
        <BalanceChart series={chartSeries} />
      </Panel>
    </>
  );
}
