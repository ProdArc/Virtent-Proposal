import Link from "next/link";
import { dayLabel } from "@/lib/dates";
import type { CategoryRow, PayableRow, SupplierRow } from "@/lib/payables";
import { dueLabel, PAYABLE_STATE_TONE, payableState, remainingAmount } from "@/lib/payables-status";
import { StatusBadge } from "@/components/financeiro/StatusBadge";
import { PayButton } from "./PayButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");

export function PayablesTable({
  items,
  suppliers,
  categories,
  today,
}: {
  items: PayableRow[];
  suppliers: Map<string, SupplierRow>;
  categories: Map<string, CategoryRow>;
  today: string;
}) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
      <thead>
        <tr className="text-left text-[12px] text-muted">
          <th className="hidden w-28 px-3 py-2 font-medium sm:table-cell">Vencimento</th>
          <th className="px-3 py-2 font-medium">Fornecedor</th>
          <th className="hidden w-40 px-3 py-2 font-medium xl:table-cell">Categoria</th>
          <th className="hidden w-40 px-3 py-2 font-medium md:table-cell">Situação</th>
          <th className="w-28 px-3 py-2 text-right font-medium sm:w-32">Valor</th>
          <th className="hidden w-44 px-3 py-2 lg:table-cell">
            <span className="sr-only">Ação</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((p) => {
          const supplier = suppliers.get(p.supplier_id)?.name ?? "Fornecedor removido";
          const category = categories.get(p.category_id);
          const remaining = remainingAmount(p);
          const isOpen = p.status === "pending";
          const partial = isOpen && Number(p.paid_amount) > 0;
          const situation = (
            <StatusBadge tone={PAYABLE_STATE_TONE[payableState(p, today)]} size="sm">
              {p.status === "paid" && p.paid_at ? `✓ Paga em ${dayLabel(p.paid_at)}` : dueLabel(p, today)}
            </StatusBadge>
          );
          const pay = isOpen && remaining > 0 && (
            <PayButton
              id={p.id}
              supplier={supplier}
              title={p.title}
              remaining={remaining}
              dueText={`Vencimento ${dateFmt(p.due_date)}`}
            />
          );
          return (
            <tr key={p.id} className="[&>td]:transition-colors hover:[&>td]:bg-surface">
              <td className="hidden rounded-l-lg px-3 align-middle tabular-nums text-muted sm:table-cell">
                {dateFmt(p.due_date)}
              </td>
              <td className="h-12 rounded-l-lg px-3 py-2 align-middle sm:rounded-none">
                <Link href={`/financeiro/pagar/${p.id}`} className="group/nome block">
                  <span className="block truncate font-medium text-ink group-hover/nome:text-brand-ink group-hover/nome:underline">
                    {supplier}
                  </span>
                  <span title={p.title} className="block truncate text-xs text-secondary-ink">
                    {p.title}
                  </span>
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-secondary-ink md:hidden">
                  {p.status !== "paid" && <span className="sm:hidden">{dateFmt(p.due_date)}</span>}
                  {situation}
                </div>
                {pay && <div className="mt-2 lg:hidden">{pay}</div>}
              </td>
              <td className="hidden px-3 align-middle text-muted xl:table-cell">
                {category && (
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: category.color }}
                    />
                    <span className="truncate">{category.name}</span>
                  </span>
                )}
              </td>
              <td className="hidden px-3 align-middle md:table-cell">{situation}</td>
              <td className="rounded-r-lg px-3 py-2 text-right align-top tabular-nums sm:align-middle lg:rounded-none">
                <span
                  className={`block font-medium ${p.status === "canceled" ? "text-muted line-through" : "text-ink"}`}
                >
                  {currency.format(partial ? remaining : Number(p.amount))}
                </span>
                {partial && (
                  <span className="block text-xs text-secondary-ink">de {currency.format(Number(p.amount))}</span>
                )}
              </td>
              <td className="hidden rounded-r-lg px-3 text-right align-middle lg:table-cell">{pay}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
