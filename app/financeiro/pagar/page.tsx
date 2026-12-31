import Link from "next/link";
import {
  listCategories,
  listPayables,
  listSuppliers,
  normalizeName,
  type CategoryRow,
  type PayableRow,
  type SupplierRow,
} from "@/lib/payables";
import {
  matchesPayableFilter,
  payableGroup,
  remainingAmount,
  PAYABLE_FILTER_LABEL,
  type PayableFilter,
} from "@/lib/payables-status";
import { todayIso, daysUntil, type UrgencyGroup } from "@/lib/urgency";
import { Storefront, Tag, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import { btnSecondary, EmptyState, HeroCard, PageHeader, Panel, QuickAction } from "@/components/financeiro/ui";
import { SummaryCard } from "@/components/financeiro/SummaryCard";
import { PayableFilters } from "./PayableFilters";
import { NewPayableButton } from "./NewPayableButton";
import { PayablesTable } from "./PayablesTable";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "long" });
const PAID_PREVIEW = 10;
const countLabel = (n: number) => `${n} ${n === 1 ? "conta" : "contas"}`;
const FILTERS: PayableFilter[] = ["", "urgent", "overdue", "upcoming", "paid"];

export const dynamic = "force-dynamic";

export default async function ContasAPagarPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    q?: string;
    supplier?: string;
    category?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const sp = await searchParams;
  const activeFilter: PayableFilter = FILTERS.includes(sp.status as PayableFilter)
    ? (sp.status as PayableFilter)
    : "";
  const search = sp.q ?? "";
  const supplierFilter = sp.supplier ?? "";
  const categoryFilter = sp.category ?? "";
  const from = sp.from ?? "";
  const to = sp.to ?? "";

  let payables: PayableRow[] = [];
  let suppliers: SupplierRow[] = [];
  let categories: CategoryRow[] = [];
  let configError: string | null = null;

  try {
    [payables, suppliers, categories] = await Promise.all([
      listPayables(),
      listSuppliers(),
      listCategories(true),
    ]);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase.";
  }

  if (configError) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="max-w-lg text-center">
          <p className="text-xs uppercase tracking-[0.18em] font-semibold text-pending-ink mb-3">
            Configuração pendente
          </p>
          <h1 className="text-xl font-bold text-ink mb-2">Módulo ainda não instalado no banco</h1>
          <p className="text-sm text-neutral-ink leading-relaxed">
            Rode a migração <code className="font-mono">007_contas_a_pagar.sql</code> no SQL Editor
            do Supabase para criar as tabelas de fornecedores, categorias e contas.
          </p>
          <p className="mt-3 text-xs text-secondary-ink">{configError}</p>
        </div>
      </div>
    );
  }

  const today = todayIso();
  const suppliersById = new Map(suppliers.map((s) => [s.id, s]));
  const categoriesById = new Map(categories.map((c) => [c.id, c]));

  // ── Números do topo (base inteira, independem do filtro) ──
  const monthKey = today.slice(0, 7);
  const openPayables = payables.filter((p) => p.status === "pending");

  const dueThisMonth = payables
    .filter((p) => p.status !== "canceled" && p.due_date.slice(0, 7) === monthKey)
    .reduce((s, p) => s + Number(p.amount), 0);
  const paidThisMonth = payables
    .filter((p) => p.status === "paid" && p.due_date.slice(0, 7) === monthKey)
    .reduce((s, p) => s + Number(p.amount), 0);
  const overdue = openPayables.filter((p) => daysUntil(p.due_date, today) < 0);
  const overdueTotal = overdue.reduce((s, p) => s + remainingAmount(p), 0);
  const dueIn7 = openPayables.filter((p) => {
    const d = daysUntil(p.due_date, today);
    return d >= 0 && d <= 7;
  });
  const dueIn7Total = dueIn7.reduce((s, p) => s + remainingAmount(p), 0);

  const counts = Object.fromEntries(
    FILTERS.map((f) => [f, payables.filter((p) => matchesPayableFilter(p, today, f)).length])
  ) as Record<PayableFilter, number>;

  // ── Filtros combinados ──
  const needle = normalizeName(search);
  const visible = payables.filter((p) => {
    if (!matchesPayableFilter(p, today, activeFilter)) return false;
    if (supplierFilter && p.supplier_id !== supplierFilter) return false;
    if (categoryFilter && p.category_id !== categoryFilter) return false;
    if (from && p.due_date < from) return false;
    if (to && p.due_date > to) return false;
    if (needle) {
      const haystack = normalizeName(
        `${p.title} ${suppliersById.get(p.supplier_id)?.name ?? ""} ${categoriesById.get(p.category_id)?.name ?? ""}`
      );
      if (!haystack.includes(needle)) return false;
    }
    return true;
  });

  const visibleOpen = visible.filter((p) => p.status === "pending");
  const visibleTotal = visibleOpen.reduce((s, p) => s + remainingAmount(p), 0);
  const visibleOverdue = visibleOpen
    .filter((p) => p.due_date < today)
    .reduce((s, p) => s + remainingAmount(p), 0);

  const byDue = (a: PayableRow, b: PayableRow) =>
    a.due_date.localeCompare(b.due_date) ||
    (suppliersById.get(a.supplier_id)?.name ?? "").localeCompare(
      suppliersById.get(b.supplier_id)?.name ?? "",
      "pt-BR"
    );
  const openIn = (group: UrgencyGroup) => visibleOpen.filter((p) => payableGroup(p, today) === group).sort(byDue);
  const done = visible
    .filter((p) => p.status !== "pending")
    .sort((a, b) => (b.paid_at ?? b.due_date).localeCompare(a.paid_at ?? a.due_date));
  const hasFilter = Boolean(activeFilter || search || supplierFilter || categoryFilter || from || to);
  const donePreview = hasFilter ? done : done.slice(0, PAID_PREVIEW);

  const sections = [
    { title: "Atrasadas", items: openIn("immediate") },
    { title: "Vencem em até 7 dias", items: openIn("week") },
    { title: "Vencem em até 30 dias", items: openIn("month") },
    { title: "Vencem depois", items: openIn("ok") },
  ].filter((g) => g.items.length > 0);

  const paramsWith = (patch: Record<string, string>) => {
    const params = new URLSearchParams();
    const merged = {
      status: activeFilter,
      q: search,
      supplier: supplierFilter,
      category: categoryFilter,
      from,
      to,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/financeiro/pagar?${qs}` : "/financeiro/pagar";
  };

  const query = paramsWith({}).split("?")[1] ?? "";
  const missingThisMonth = openPayables
    .filter((p) => p.due_date.slice(0, 7) === monthKey)
    .reduce((s, p) => s + remainingAmount(p), 0);
  const newPayable = (
    <NewPayableButton
      suppliers={suppliers.map((s) => s.name)}
      categories={categories.filter((c) => !c.archived).map((c) => c.name)}
    />
  );
  const table = (items: PayableRow[]) => (
    <PayablesTable items={items} suppliers={suppliersById} categories={categoriesById} today={today} />
  );

  return (
    <>
      <PageHeader
        title="A pagar"
        subtitle={`${countLabel(openPayables.length)} em aberto`}
        actions={
          <>
            {visible.length > 0 && (
              <a href={`/financeiro/pagar/export?${query}`} className={btnSecondary}>
                Exportar CSV
              </a>
            )}
            {newPayable}
          </>
        }
      />

      <HeroCard
        label={`Falta pagar em ${monthFmt.format(new Date(`${monthKey}-01T00:00:00`))}`}
        value={currency.format(missingThisMonth)}
        hint={`${currency.format(paidThisMonth)} já pagos de ${currency.format(dueThisMonth)} que vencem no mês`}
      >
        <div className="flex flex-wrap gap-2">
          <QuickAction
            href={paramsWith({ status: "overdue" })}
            label="Atrasadas"
            icon={WarningCircle}
            badge={overdue.length}
            tone="danger"
          />
          <QuickAction href="/financeiro/pagar/fornecedores" label="Fornecedores" icon={Storefront} />
          <QuickAction href="/financeiro/pagar/categorias" label="Categorias" icon={Tag} />
        </div>
      </HeroCard>

      <div className="mb-5 mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <SummaryCard
          label="Atrasadas"
          value={currency.format(overdueTotal)}
          hint={countLabel(overdue.length)}
          tone={overdue.length > 0 ? "overdue" : "neutral"}
          href={paramsWith({ status: "overdue" })}
          active={activeFilter === "overdue"}
        />
        <SummaryCard
          label="Vencem em até 7 dias"
          value={currency.format(dueIn7Total)}
          hint={countLabel(dueIn7.length)}
          tone={dueIn7.length > 0 ? "pending" : "neutral"}
          href={paramsWith({ status: "urgent" })}
          active={activeFilter === "urgent"}
        />
        <SummaryCard
          label="Contas do mês já pagas"
          value={currency.format(paidThisMonth)}
          hint="pela data de vencimento"
          href={paramsWith({ status: "paid" })}
          active={activeFilter === "paid"}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <PayableFilters
        active={activeFilter}
        counts={counts}
        labels={PAYABLE_FILTER_LABEL}
        suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))}
        categories={categories.map((c) => ({ id: c.id, name: c.name, archived: c.archived }))}
        current={{ q: search, supplier: supplierFilter, category: categoryFilter, from, to }}
      />

      {hasFilter && visible.length > 0 && (
        <p className="mb-3 px-1 text-xs text-secondary-ink">
          {countLabel(visible.length)} ·{" "}
          <strong className="font-medium text-ink">{currency.format(visibleTotal)}</strong> em aberto
          {visibleOverdue > 0 && (
            <>
              {" "}
              · <strong className="font-medium text-overdue-ink">{currency.format(visibleOverdue)}</strong> vencidos
            </>
          )}
          <Link href="/financeiro/pagar" className="ml-2 font-medium text-brand-ink hover:text-brand-ink-hover">
            Limpar filtros
          </Link>
        </p>
      )}

      {payables.length === 0 ? (
        <EmptyState
          title="Nenhuma conta lançada"
          description="Use Nova conta para lançar a primeira e acompanhar os vencimentos."
          action={newPayable}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          title="Nenhuma conta neste filtro"
          action={
            <Link href="/financeiro/pagar" className={btnSecondary}>
              Limpar filtros
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {!hasFilter && sections.length === 0 && (
            <Panel>
              <p className="font-medium text-ink">✓ Tudo em dia</p>
              <p className="text-xs text-secondary-ink">Nenhuma conta em aberto.</p>
            </Panel>
          )}
          {sections.map(({ title, items }) => (
            <Panel key={title} padded={false} className="p-1.5">
              <h2 className="flex flex-wrap items-baseline gap-x-2 px-3 pb-1 pt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">
                {title}
                <span className="text-xs font-normal tracking-normal text-secondary-ink">
                  {countLabel(items.length)} · {currency.format(items.reduce((s, p) => s + remainingAmount(p), 0))}
                </span>
              </h2>
              {table(items)}
            </Panel>
          ))}
          {done.length > 0 && (
            <Panel padded={false} className="p-1.5">
              <h2 className="flex flex-wrap items-baseline gap-x-2 px-3 pb-1 pt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">
                Pagas e canceladas
                <span className="text-xs font-normal tracking-normal text-secondary-ink">
                  {donePreview.length < done.length
                    ? `${donePreview.length} mais recentes de ${done.length}`
                    : countLabel(done.length)}
                </span>
              </h2>
              {table(donePreview)}
              {donePreview.length < done.length && (
                <Link
                  href={paramsWith({ status: "paid" })}
                  className="block px-3 py-2.5 text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover"
                >
                  Ver todas as pagas
                </Link>
              )}
            </Panel>
          )}
        </div>
      )}
    </>
  );
}
