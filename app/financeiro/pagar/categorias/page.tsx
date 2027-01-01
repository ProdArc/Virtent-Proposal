import { ActionForm } from "@/components/financeiro/ActionForm";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { btnPrimary, btnSecondary, ConfigError, EmptyState, PageHeader, Panel } from "@/components/financeiro/ui";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { listCategories, listPayables, type CategoryRow, type PayableRow } from "@/lib/payables";
import { archiveCategoryAction } from "../actions";
import { CategoryButton } from "./CategoryButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const NO_USE = { count: 0, total: 0 };

export const dynamic = "force-dynamic";

export default async function CategoriasPage() {
  let categories: CategoryRow[] = [];
  let payables: PayableRow[] = [];
  try {
    [categories, payables] = await Promise.all([listCategories(true), listPayables()]);
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro ao carregar categorias."} />;
  }

  const usage = new Map<string, typeof NO_USE>();
  for (const p of payables) {
    const u = usage.get(p.category_id) ?? { ...NO_USE };
    u.count += 1;
    u.total += Number(p.amount);
    usage.set(p.category_id, u);
  }

  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);

  const newCategory = (
    <CategoryButton
      button={
        <>
          <Plus size={15} weight="bold" aria-hidden="true" />
          Nova categoria
        </>
      }
      buttonClass={btnPrimary}
    />
  );

  const table = (rows: CategoryRow[]) => (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr className="text-left text-[12px] text-muted">
          <th className="px-3 py-2 font-medium">Categoria</th>
          <th className="hidden w-24 px-3 py-2 text-right font-medium sm:table-cell">Contas</th>
          <th className="w-32 px-3 py-2 text-right font-medium">Total lançado</th>
          <th className="w-24 px-3 py-2">
            <span className="sr-only">Ação</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c) => {
          const u = usage.get(c.id) ?? NO_USE;
          return (
            <tr key={c.id} className="[&>td]:transition-colors hover:[&>td]:bg-surface">
              <td className="h-10 rounded-l-lg px-3 py-1.5 align-middle">
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color }}
                  />
                  <span title={c.name} className="truncate font-medium text-ink">
                    {c.name}
                  </span>
                </span>
              </td>
              <td className="hidden px-3 text-right align-middle tabular-nums text-ink sm:table-cell">{u.count}</td>
              <td className="px-3 text-right align-middle tabular-nums text-ink">{currency.format(u.total)}</td>
              <td className="rounded-r-lg px-3 text-right align-middle">
                {c.archived ? (
                  <ActionForm action={archiveCategoryAction} done="Categoria reativada">
                    <input type="hidden" name="id" value={c.id} />
                    <input type="hidden" name="archived" value="false" />
                    <SubmitButton pendingLabel="Aguarde..." className={btnSecondary}>
                      Reativar
                    </SubmitButton>
                  </ActionForm>
                ) : (
                  <CategoryButton
                    category={c}
                    payableCount={u.count}
                    others={active.filter((o) => o.id !== c.id).map((o) => ({ id: o.id, name: o.name }))}
                    button={
                      <>
                        Editar<span className="sr-only"> {c.name}</span>
                      </>
                    }
                  />
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={{ href: "/financeiro/pagar", label: "Voltar para A pagar" }}
        title="Categorias"
        subtitle="Separam as contas a pagar e os gastos do DRE."
        actions={newCategory}
      />

      {active.length === 0 ? (
        <EmptyState
          title="Nenhuma categoria ativa"
          description="Cadastre aqui ou digite o nome ao lançar uma conta: ela é criada sozinha."
          action={newCategory}
        />
      ) : (
        <Panel padded={false} className="p-1.5">
          {table(active)}
        </Panel>
      )}

      {archived.length > 0 && (
        <details className="mt-5">
          <summary className="w-fit cursor-pointer list-none px-1 text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover">
            Arquivadas ({archived.length})
          </summary>
          <Panel padded={false} className="mt-3 p-1.5">
            {table(archived)}
          </Panel>
        </details>
      )}
    </div>
  );
}
