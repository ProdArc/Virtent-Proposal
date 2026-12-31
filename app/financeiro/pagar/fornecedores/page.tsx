import { Plus } from "@phosphor-icons/react/dist/ssr";
import { btnPrimary, btnSecondary, ConfigError, EmptyState, PageHeader, Panel } from "@/components/financeiro/ui";
import { listPayables, listSuppliers, type PayableRow, type SupplierRow } from "@/lib/payables";
import { remainingAmount } from "@/lib/payables-status";
import { todayIso } from "@/lib/urgency";
import { displayDocument } from "@/lib/format";
import { SupplierButton } from "./SupplierButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const NO_STATS = { openTotal: 0, openCount: 0, month: 0, year: 0, count: 0 };

export const dynamic = "force-dynamic";

export default async function FornecedoresPage() {
  let suppliers: SupplierRow[] = [];
  let payables: PayableRow[] = [];
  try {
    [suppliers, payables] = await Promise.all([listSuppliers(), listPayables()]);
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro ao carregar fornecedores."} />;
  }

  const today = todayIso();
  const monthKey = today.slice(0, 7);
  const yearKey = today.slice(0, 4);

  const stats = new Map<string, typeof NO_STATS>();
  for (const p of payables) {
    const s = stats.get(p.supplier_id) ?? { ...NO_STATS };
    s.count += 1;
    if (p.status === "pending") {
      s.openTotal += remainingAmount(p);
      s.openCount += 1;
    }
    if (p.status === "paid") {
      const paid = Number(p.paid_amount);
      if (p.due_date.slice(0, 7) === monthKey) s.month += paid;
      if (p.due_date.slice(0, 4) === yearKey) s.year += paid;
    }
    stats.set(p.supplier_id, s);
  }

  const newSupplier = (
    <SupplierButton
      button={
        <>
          <Plus size={15} weight="bold" aria-hidden="true" />
          Novo fornecedor
        </>
      }
      buttonClass={btnPrimary}
    />
  );

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        back={{ href: "/financeiro/pagar", label: "Voltar para A pagar" }}
        title="Fornecedores"
        subtitle={`${suppliers.length} ${suppliers.length === 1 ? "cadastrado" : "cadastrados"}. Os valores pagos contam pela data de vencimento.`}
        actions={newSupplier}
      />

      {suppliers.length === 0 ? (
        <EmptyState
          title="Nenhum fornecedor cadastrado"
          description="Cadastre aqui ou digite o nome ao lançar uma conta: ele é criado sozinho."
          action={newSupplier}
        />
      ) : (
        <Panel padded={false} className="p-1.5">
          <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="px-3 py-2 font-medium">Fornecedor</th>
                <th className="w-32 px-3 py-2 text-right font-medium">Em aberto</th>
                <th className="hidden w-32 px-3 py-2 text-right font-medium md:table-cell">Pago no mês</th>
                <th className="hidden w-32 px-3 py-2 text-right font-medium md:table-cell">Pago no ano</th>
                <th className="w-20 px-3 py-2 sm:w-24">
                  <span className="sr-only">Ação</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => {
                const st = stats.get(s.id) ?? NO_STATS;
                return (
                  <tr key={s.id} className="[&>td]:transition-colors hover:[&>td]:bg-surface">
                    <td className="h-12 rounded-l-lg px-3 py-2 align-middle">
                      <span title={s.name} className="block truncate font-medium text-ink">
                        {s.name}
                      </span>
                      <span className="block truncate text-xs text-secondary-ink">
                        {displayDocument(s.document) || "Sem documento"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right align-middle tabular-nums text-ink">
                      {st.openCount > 0 ? (
                        <>
                          <span className="block font-medium">{currency.format(st.openTotal)}</span>
                          <span className="block text-xs text-secondary-ink">
                            {st.openCount} {st.openCount === 1 ? "conta" : "contas"}
                          </span>
                        </>
                      ) : (
                        <span className="text-secondary-ink">Nada</span>
                      )}
                    </td>
                    <td className="hidden px-3 text-right align-middle tabular-nums text-ink md:table-cell">
                      {currency.format(st.month)}
                    </td>
                    <td className="hidden px-3 text-right align-middle tabular-nums text-ink md:table-cell">
                      {currency.format(st.year)}
                    </td>
                    <td className="rounded-r-lg px-3 text-right align-middle">
                      <SupplierButton
                        supplier={s}
                        payableCount={st.count}
                        button={
                          <>
                            Editar<span className="sr-only"> {s.name}</span>
                          </>
                        }
                        buttonClass={btnSecondary}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
