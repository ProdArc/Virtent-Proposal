import { ActionForm } from "@/components/financeiro/ActionForm";
import type { BankTransactionRow } from "@/lib/bank-transactions";
import { KIND_LABEL, type CashMovementRow } from "@/lib/cash";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { btnGhost, btnPrimary, DirectionIcon, inputClass, labelClass } from "@/components/financeiro/ui";
import { dayLabel } from "@/lib/dates";
import {
  dismissBankTransactionAction,
  linkAsIncomeAction,
  linkAsPayableAction,
  reconcileAction,
} from "./actions";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");

/**
 * Uma movimentação pendente do extrato — vira conta a pagar (saída) ou
 * entrada de caixa (entrada) com um clique, ou é ignorada se já está
 * contabilizada por outro caminho. Nunca o contrário: o valor e a data vêm
 * sempre da transação bancária, nunca de um campo editável aqui.
 */
export function BankTransactionCard({
  tx,
  matches,
  suppliers,
  categories,
}: {
  tx: BankTransactionRow;
  matches: CashMovementRow[];
  suppliers: string[];
  categories: string[];
}) {
  const isIn = tx.direction === "in";

  return (
    <details className="group border-b border-hairline last:border-b-0">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface sm:px-5">
        <DirectionIcon direction={tx.direction} />

        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 leading-snug text-ink">
            {tx.description}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-secondary-ink">
            {dateFmt(tx.occurred_at)}
            {matches.length > 0 && (
              <span className="rounded-md bg-paid-bg px-1.5 text-[12px] font-medium leading-5 text-paid-ink">
                Já lançado, falta conciliar
              </span>
            )}
          </span>
        </span>

        <span
          className="shrink-0 font-medium tabular-nums text-ink"
        >
          {!isIn && "−"}
          {currency.format(Number(tx.amount))}
        </span>
      </summary>

      <div className="border-t border-hairline px-4 py-4 sm:px-5">
        {matches.length > 0 && (
          <div className="mb-4 rounded-2xl bg-paid-bg p-3">
            <p className="mb-2 text-xs font-semibold text-paid-ink">
              Já existe um lançamento com o mesmo valor. Provavelmente é este:
            </p>
            <div className="flex flex-col gap-2">
              {matches.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-card px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{m.description}</p>
                    <p className="text-xs text-secondary-ink">
                      {dayLabel(m.occurred_at)} · {KIND_LABEL[m.kind]}
                    </p>
                  </div>
                  <ActionForm action={reconcileAction} done="Movimentação conciliada" className="shrink-0">
                    <input type="hidden" name="bankTxId" value={tx.id} />
                    <input type="hidden" name="cashMovementId" value={m.id} />
                    <SubmitButton
                      pendingLabel="Conciliando..."
                      className={btnPrimary}
                    >
                      Conciliar
                    </SubmitButton>
                  </ActionForm>
                </div>
              ))}
            </div>
          </div>
        )}

        {isIn ? (
          <ActionForm action={linkAsIncomeAction} done="Entrada lançada" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input type="hidden" name="bankTxId" value={tx.id} />
            <div className="sm:col-span-2">
              <label htmlFor={`description-${tx.id}`} className={labelClass}>Descrição</label>
              <input id={`description-${tx.id}`} name="description"
                type="text"
                required
                defaultValue={tx.description}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor={`counterpart-${tx.id}`} className={labelClass}>De quem (opcional)</label>
              <input id={`counterpart-${tx.id}`} name="counterpart" type="text" placeholder="Ex: João, Cliente X" className={inputClass} />
            </div>
            <div>
              <label htmlFor={`category-${tx.id}`} className={labelClass}>Categoria</label>
              <input id={`category-${tx.id}`} name="category"
                type="text"
                list="bank-category-options"
                placeholder="Ex: Aporte, Devolução..."
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`note-${tx.id}`} className={labelClass}>Observação</label>
              <input id={`note-${tx.id}`} name="note" type="text" defaultValue={tx.note ?? ""} className={inputClass} />
            </div>
            <div className="pt-1 sm:col-span-2">
              <SubmitButton
                pendingLabel="Lançando..."
                className={btnPrimary}
              >
                Lançar como entrada
              </SubmitButton>
            </div>
          </ActionForm>
        ) : (
          <ActionForm action={linkAsPayableAction} done="Conta lançada" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input type="hidden" name="bankTxId" value={tx.id} />
            <div>
              <label htmlFor={`supplier-${tx.id}`} className={labelClass}>Fornecedor</label>
              <input id={`supplier-${tx.id}`} name="supplier"
                type="text"
                list="bank-supplier-options"
                required
                autoComplete="off"
                placeholder="Ex: Imobiliária Central"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor={`category-${tx.id}`} className={labelClass}>Categoria</label>
              <input id={`category-${tx.id}`} name="category"
                type="text"
                list="bank-category-options"
                required
                autoComplete="off"
                placeholder="Ex: Aluguel"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`title-${tx.id}`} className={labelClass}>Título</label>
              <input id={`title-${tx.id}`} name="title"
                type="text"
                defaultValue={tx.description}
                placeholder="Se vazio, usa o nome da categoria"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`note-${tx.id}`} className={labelClass}>Observação</label>
              <input id={`note-${tx.id}`} name="note" type="text" defaultValue={tx.note ?? ""} className={inputClass} />
            </div>
            <div className="pt-1 sm:col-span-2">
              <SubmitButton
                pendingLabel="Lançando..."
                className={btnPrimary}
              >
                Lançar como conta paga
              </SubmitButton>
            </div>
          </ActionForm>
        )}

        {/* Fora do formulário acima: o navegador descarta <form> dentro de <form>. */}
        <DismissButton bankTxId={tx.id} />

        <datalist id="bank-supplier-options">
          {suppliers.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="bank-category-options">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>
    </details>
  );
}

function DismissButton({ bankTxId }: { bankTxId: string }) {
  return (
    <ActionForm action={dismissBankTransactionAction} done="Movimentação ignorada" className="mt-2">
      <input type="hidden" name="bankTxId" value={bankTxId} />
      <ConfirmButton
        confirmText="Ignorar esta movimentação? Ela sai da fila sem mudar o Caixa. Use quando o valor já estiver lançado de outro jeito."
        className={`${btnGhost} -ml-3`}
      >
        Ignorar
      </ConfirmButton>
    </ActionForm>
  );
}
