import Link from "next/link";
import type { ReactNode } from "react";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { listMovements, type CashMovementRow } from "@/lib/cash";
import { dayOf, localToday, shiftMonth } from "@/lib/dates";
import { calcBillingTotal, listAllBillings, listFinancialClients, type FinancialClientRow } from "@/lib/financial";
import { movementHref } from "@/lib/ledger";
import {
  listCategories,
  listPayables,
  listSuppliers,
  normalizeName,
  type CategoryRow,
  type PayableRow,
  type SupplierRow,
} from "@/lib/payables";
import { CardHeader, HeroCard, PageHeader, Panel } from "@/components/financeiro/ui";
import { MonthSwitcher } from "./MonthSwitcher";

// Dividendos não são despesa operacional — é distribuição de lucro, sai do
// caixa mas não deveria derrubar a margem do DRE (ver mesmo critério em
// lib/business-health.ts).
const DRE_EXCLUDED_CATEGORY_NAME = normalizeName("Dividendos");
const TOOLTIP_ITEMS = 8;

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthLongFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const monthShortFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthName = (key: string) => monthLongFmt.format(new Date(`${key}-01T00:00:00`));
const monthShort = (key: string) => capitalize(monthShortFmt.format(new Date(`${key}-01T00:00:00`)).replace(".", ""));
const isZero = (n: number) => Math.abs(n) < 0.005;
/** `out`: despesa, que se guarda positiva e se mostra com sinal de menos. */
const money = (n: number, out = false) => {
  if (isZero(n)) return "—";
  return `${(out ? -n : n) < 0 ? "−" : ""}${currency.format(Math.abs(n))}`;
};
const margin = (resultado: number, receita: number) =>
  receita > 0 ? `Margem de ${((resultado / receita) * 100).toFixed(1).replace(".", ",")}%` : null;

function signedSum(movements: CashMovementRow[]): number {
  return movements.reduce((s, m) => s + (m.direction === "in" ? Number(m.amount) : -Number(m.amount)), 0);
}

interface DreItem {
  key: string;
  title: string;
  detail: string | null;
  href: string | null;
  amount: number;
}

interface DreGroup {
  key: string;
  name: string;
  color?: string;
  total: number;
  items: DreItem[];
}

const COLS =
  "grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-x-3 px-2 sm:grid-cols-[minmax(0,1fr)_8rem_8rem_4.5rem]";

/** Variação contra o mês anterior. `upIsGood` só nos totais: subir despesa é ruim. */
function Change({ now, before, upIsGood }: { now: number; before: number; upIsGood?: boolean }) {
  if (before <= 0.005 || now <= 0.005) return <span className="hidden text-right text-muted sm:block">—</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const tone =
    upIsGood === undefined || pct === 0 ? "text-muted" : pct > 0 === upIsGood ? "text-paid-ink" : "text-overdue-ink";
  return (
    <span className={`hidden text-right text-xs tabular-nums sm:block ${tone}`}>
      {pct === 0 ? "igual" : `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct)}%`}
    </span>
  );
}

function TotalRow({
  label,
  now,
  before,
  out = false,
  upIsGood = true,
}: {
  label: ReactNode;
  now: number;
  before: number;
  out?: boolean;
  upIsGood?: boolean;
}) {
  return (
    <div className={`${COLS} min-h-10 font-semibold`}>
      <span className="pl-6 text-ink">{label}</span>
      <span className={`text-right tabular-nums ${!out && now < -0.005 ? "text-overdue-ink" : "text-ink"}`}>
        {money(now, out)}
      </span>
      <span className="hidden text-right font-normal tabular-nums text-muted sm:block">{money(before, out)}</span>
      <Change now={now} before={before} upIsGood={upIsGood} />
    </div>
  );
}

/** Linha que abre os lançamentos que formam o total. Com mouse, eles também aparecem ao passar por cima. */
function GroupRow({ group, before, out = false }: { group: DreGroup; before: number; out?: boolean }) {
  const hidden = group.items.length - TOOLTIP_ITEMS;
  return (
    <details className="group/linha">
      <summary
        className={`${COLS} group/topo relative min-h-10 cursor-pointer list-none rounded-lg transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:min-h-11`}
      >
        <span className="flex min-w-0 items-center gap-2 text-ink">
          <CaretRight
            size={12}
            weight="bold"
            aria-hidden="true"
            className="-mr-0.5 shrink-0 text-muted transition-transform group-open/linha:rotate-90"
          />
          {group.color && (
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
          )}
          <span className="truncate">{group.name}</span>
        </span>
        <span className="text-right tabular-nums text-ink">{money(group.total, out)}</span>
        <span className="hidden text-right tabular-nums text-muted sm:block">{money(before, out)}</span>
        <Change now={group.total} before={before} />

        {group.items.length > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-6 top-full z-10 hidden w-80 rounded-xl bg-strong px-3 py-2 shadow-pop group-open/linha:!hidden pointer-fine:group-hover/topo:block"
          >
            {group.items.slice(0, TOOLTIP_ITEMS).map((item) => (
              <span key={item.key} className="flex justify-between gap-3 py-0.5 text-[12px] text-on-strong">
                <span className="min-w-0 truncate">{item.title}</span>
                <span className="shrink-0 tabular-nums">{money(item.amount, out)}</span>
              </span>
            ))}
            {hidden > 0 && (
              <span className="block pt-0.5 text-[12px] text-on-strong-soft">
                {hidden === 1 ? "e mais 1. Clique para ver." : `e mais ${hidden}. Clique para ver todos.`}
              </span>
            )}
          </span>
        )}
      </summary>
      {group.items.length === 0 ? (
        <p className="px-2 pb-2 pl-8 text-xs text-secondary-ink">Nada neste mês.</p>
      ) : (
        <ul className="pb-2">
          {group.items.map((item) => (
            <li key={item.key} className={`${COLS} min-h-8 text-xs`}>
              <span className="min-w-0 pl-6">
                {item.href ? (
                  <Link href={item.href} className="text-ink hover:text-brand-ink hover:underline">
                    {item.title}
                  </Link>
                ) : (
                  <span className="text-ink">{item.title}</span>
                )}
                {item.detail && <span className="text-secondary-ink"> · {item.detail}</span>}
              </span>
              <span className="text-right tabular-nums text-muted">{money(item.amount, out)}</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export const dynamic = "force-dynamic";

export default async function DrePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const sp = await searchParams;
  const todayMonth = localToday().slice(0, 7);
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : todayMonth;
  const prevMonth = shiftMonth(month, -1);

  let movements: CashMovementRow[] = [];
  let payables: PayableRow[] = [];
  let categories: CategoryRow[] = [];
  let suppliers: SupplierRow[] = [];
  let clients: FinancialClientRow[] = [];
  let billings: Awaited<ReturnType<typeof listAllBillings>> = [];
  let configError: string | null = null;

  try {
    movements = await listMovements();
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar o DRE.";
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

  // Categoria de cada despesa vem do cadastro de contas a pagar — um módulo
  // indisponível não deve derrubar o DRE, só agrupa tudo em "Sem categoria".
  try {
    [payables, categories, suppliers] = await Promise.all([
      listPayables(),
      listCategories(true),
      listSuppliers(),
    ]);
  } catch {
    // segue com os arrays vazios
  }

  // Pra simulação de fechamento (receita em aberto) — se o módulo de
  // recebíveis não estiver disponível, a simulação simplesmente não aparece,
  // o DRE realizado acima continua funcionando normalmente.
  try {
    [clients, billings] = await Promise.all([listFinancialClients(), listAllBillings()]);
  } catch {
    // segue com os arrays vazios
  }

  const payableById = new Map(payables.map((p) => [p.id, p]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  const billingById = new Map(billings.map((b) => [b.id, b]));

  const byMonth = new Map<string, CashMovementRow[]>();
  for (const m of movements) {
    const key = dayOf(m.occurred_at).slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), m]);
  }

  /** Junta por origem: pagamento parcial soma, e um valor desfeito no mesmo mês some. */
  function toGroup(key: string, name: string, list: CashMovementRow[], out: boolean, color?: string): DreGroup {
    const items = new Map<string, DreItem>();
    for (const m of list) {
      const id = m.source_id ?? m.id;
      const payable = m.kind === "payable" && m.source_id ? payableById.get(m.source_id) : undefined;
      const item = items.get(id) ?? {
        key: id,
        title: m.kind === "payable" ? (payable?.title ?? "Conta sem cadastro") : (m.counterpart ?? m.description),
        detail: payable ? (supplierById.get(payable.supplier_id)?.name ?? null) : null,
        href: movementHref(m, billingById),
        amount: 0,
      };
      item.amount += signedSum([m]) * (out ? -1 : 1);
      items.set(id, item);
    }
    const kept = [...items.values()].filter((i) => !isZero(i.amount)).sort((a, b) => b.amount - a.amount);
    return { key, name, color, items: kept, total: kept.reduce((s, i) => s + i.amount, 0) };
  }

  function buildDre(key: string) {
    const list = byMonth.get(key) ?? [];
    const receitas = [
      toGroup("setup", "Implantações", list.filter((m) => m.kind === "setup"), false),
      toGroup("monthly", "Mensalidades e Meta", list.filter((m) => m.kind === "monthly"), false),
    ];

    const byCategory = new Map<string, CashMovementRow[]>();
    for (const m of list) {
      if (m.kind !== "payable") continue;
      const payable = m.source_id ? payableById.get(m.source_id) : undefined;
      const category = payable ? categoryById.get(payable.category_id) : undefined;
      if (category && normalizeName(category.name) === DRE_EXCLUDED_CATEGORY_NAME) continue;
      const id = category?.id ?? "_none";
      byCategory.set(id, [...(byCategory.get(id) ?? []), m]);
    }
    const despesas = [...byCategory].map(([id, rows]) => {
      const category = categoryById.get(id);
      return toGroup(id, category?.name ?? "Sem categoria", rows, true, category?.color ?? "var(--color-subtle)");
    });

    const receita = receitas.reduce((s, g) => s + g.total, 0);
    const despesa = despesas.reduce((s, g) => s + g.total, 0);
    return { key, receitas, despesas, receita, despesa, resultado: receita - despesa };
  }

  const atual = buildDre(month);
  const anterior = buildDre(prevMonth);
  const beforeOf = (groups: DreGroup[], key: string) => groups.find((g) => g.key === key)?.total ?? 0;
  // Categoria que só teve gasto no mês passado também aparece: sumir com ela esconderia a economia.
  const despesas = [
    ...atual.despesas,
    ...anterior.despesas
      .filter((g) => !atual.despesas.some((a) => a.key === g.key))
      .map((g) => ({ ...g, total: 0, items: [] })),
  ]
    .filter((g) => !isZero(g.total) || !isZero(beforeOf(anterior.despesas, g.key)))
    .sort((a, b) => b.total - a.total);

  const monthKeys = [...byMonth.keys()].sort();
  const trend = monthKeys
    .map(buildDre)
    .filter((t) => !isZero(t.receita) || !isZero(t.despesa))
    .slice(-12)
    .reverse();

  // ── Simulação: tudo que vence no mês e ainda não foi recebido ──
  const clientEntryKey = (c: FinancialClientRow) => (c.setup_due_date ?? c.first_billing_date).slice(0, 7);
  const receitaEmAberto =
    clients
      .filter((c) => !c.setup_paid && clientEntryKey(c) === month)
      .reduce((s, c) => s + Number(c.setup_value), 0) +
    billings
      .filter((b) => !b.paid && b.due_date.slice(0, 7) === month)
      .reduce((s, b) => s + calcBillingTotal(b).revenue_value, 0);
  const receitaSimulada = atual.receita + receitaEmAberto;
  const resultadoSimulado = receitaSimulada - atual.despesa;

  // Aporte, devolução, saldo inicial: passa pelo caixa mas não é resultado.
  const foraDoResultado = signedSum(
    (byMonth.get(month) ?? []).filter((m) => m.kind === "manual" || m.kind === "opening")
  );

  // Do primeiro mês com movimento até o próximo, incluindo o que está na tela.
  const options = [monthKeys[0] ?? month, month, shiftMonth(todayMonth, 1)].sort();
  const months: { key: string; label: string }[] = [];
  for (let key = options[2]; key >= options[0]; key = shiftMonth(key, -1)) {
    months.push({ key, label: capitalize(monthName(key)) });
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        back={{ href: "/financeiro/caixa", label: "Voltar para o Caixa" }}
        title="DRE"
        subtitle="O que entrou e saiu de fato no mês. O que está previsto não entra."
        actions={<MonthSwitcher month={month} months={months} />}
      />

      <HeroCard
        label={`Resultado de ${monthName(month)}`}
        value={isZero(atual.resultado) ? currency.format(0) : money(atual.resultado)}
        tone={atual.resultado < -0.005 ? "overdue" : "neutral"}
        hint={margin(atual.resultado, atual.receita) ?? "Nenhuma receita recebida neste mês"}
      />

      <Panel className="my-4" padded={false}>
        <div className="p-3 sm:p-4">
          <div className={`${COLS} min-h-8 text-[12px] font-medium text-muted`}>
            <span className="pl-6">Conta</span>
            <span className="text-right">{monthShort(month)}</span>
            <span className="hidden text-right sm:block">{monthShort(prevMonth)}</span>
            <span className="hidden text-right sm:block">Variação</span>
          </div>

          {atual.receitas.map((g) => (
            <GroupRow key={g.key} group={g} before={beforeOf(anterior.receitas, g.key)} />
          ))}
          <TotalRow label="Receita" now={atual.receita} before={anterior.receita} />

          <div className="mt-3">
            {despesas.map((g) => (
              <GroupRow key={g.key} group={g} before={beforeOf(anterior.despesas, g.key)} out />
            ))}
            <TotalRow label="Despesas" now={atual.despesa} before={anterior.despesa} out upIsGood={false} />
          </div>

          <div className="mt-3 rounded-lg bg-raised">
            <TotalRow label="Resultado" now={atual.resultado} before={anterior.resultado} />
          </div>

          {!isZero(foraDoResultado) && (
            <p className="mt-3 px-2 text-xs text-secondary-ink">
              Fora do resultado: {money(foraDoResultado)} de saldo inicial ou entradas avulsas (aporte, devolução).
            </p>
          )}
        </div>
      </Panel>

      {!isZero(receitaEmAberto) && (
        <Panel className="mb-4">
          <CardHeader
            title="E se tudo que vence no mês for recebido?"
            description="Simulação. As despesas são só as já pagas: o que falta pagar não entra."
          />
          <dl className="space-y-1.5">
            {[
              ["Receita já recebida", atual.receita],
              ["Falta receber no mês", receitaEmAberto],
              ["Receita simulada", receitaSimulada],
              ["Despesas pagas", -atual.despesa],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-secondary-ink">{label}</dt>
                <dd className="tabular-nums text-ink">{money(Number(value))}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5">
            <div>
              <p className="font-semibold text-ink">Resultado simulado</p>
              <p className="text-xs text-secondary-ink">{margin(resultadoSimulado, receitaSimulada)}</p>
            </div>
            <p
              className={`text-[20px] font-semibold tracking-[-0.02em] tabular-nums ${
                resultadoSimulado < -0.005 ? "text-overdue-ink" : "text-ink"
              }`}
            >
              {money(resultadoSimulado)}
            </p>
          </div>
        </Panel>
      )}

      <Panel>
        <CardHeader title="Últimos meses" description="Clique em um mês para abrir o DRE dele" />
        {trend.length === 0 ? (
          <p className="text-secondary-ink">Nenhuma receita ou despesa registrada ainda.</p>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-[12px] text-muted">
                <th className="px-2 py-2 text-left font-medium">Mês</th>
                <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Receita</th>
                <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Despesas</th>
                <th className="w-32 px-2 py-2 text-right font-medium sm:w-auto">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {trend.map((t) => (
                <tr
                  key={t.key}
                  aria-current={t.key === month ? "true" : undefined}
                  className={`[&>td]:transition-colors hover:[&>td]:bg-surface ${t.key === month ? "[&>td]:bg-raised" : ""}`}
                >
                  <td className="h-10 rounded-l-lg px-2">
                    <Link
                      href={`/financeiro/caixa/dre?month=${t.key}`}
                      className="flex min-h-10 flex-col justify-center font-medium text-ink hover:text-brand-ink"
                    >
                      {monthShort(t.key)}
                      <span className="text-xs font-normal tabular-nums text-secondary-ink sm:hidden">
                        {currency.format(t.receita)} − {currency.format(t.despesa)}
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-2 text-right tabular-nums text-ink sm:table-cell">{money(t.receita)}</td>
                  <td className="hidden px-2 text-right tabular-nums text-ink sm:table-cell">{money(t.despesa, true)}</td>
                  <td
                    className={`rounded-r-lg px-2 text-right font-medium tabular-nums ${
                      t.resultado < -0.005 ? "text-overdue-ink" : "text-ink"
                    }`}
                  >
                    {money(t.resultado)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}
