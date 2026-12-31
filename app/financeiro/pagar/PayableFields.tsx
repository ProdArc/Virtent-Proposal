"use client";

import { useId } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { inputClass, labelClass } from "@/components/financeiro/ui";
import type { PayableRow } from "@/lib/payables";
import { PAYMENT_METHODS } from "@/lib/payables-status";

/** Campo de texto que aceita digitar livre e sugere o que já existe. */
function SuggestField({
  label,
  name,
  options,
  defaultValue,
  placeholder,
  hint,
}: {
  label: string;
  name: string;
  options: string[];
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        list={`${id}-opcoes`}
        required
        autoComplete="off"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className={inputClass}
      />
      <datalist id={`${id}-opcoes`}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      {hint && <p className="mt-1.5 text-xs text-secondary-ink">{hint}</p>}
    </div>
  );
}

export function PayableMainFields({
  suppliers,
  categories,
  payable,
  supplierName,
  categoryName,
  onDueDate,
}: {
  suppliers: string[];
  categories: string[];
  payable?: PayableRow;
  supplierName?: string;
  categoryName?: string;
  onDueDate?: (date: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SuggestField
        label="Fornecedor"
        name="supplier"
        options={suppliers}
        defaultValue={supplierName}
        placeholder="Ex: Imobiliária Central"
        hint={payable ? undefined : "Se for novo, é cadastrado ao salvar."}
      />
      <SuggestField
        label="Categoria"
        name="category"
        options={categories}
        defaultValue={categoryName}
        placeholder="Ex: Aluguel"
      />
      <div>
        <label htmlFor={`${id}-valor`} className={labelClass}>
          Valor
        </label>
        <CurrencyInput
          id={`${id}-valor`}
          name="amount"
          required
          defaultValue={payable ? Number(payable.amount) : undefined}
        />
        {payable?.recurrence && (
          <p className="mt-1.5 text-xs text-secondary-ink">Muda só esta conta, não as outras da repetição.</p>
        )}
      </div>
      <div>
        <label htmlFor={`${id}-vencimento`} className={labelClass}>
          Vencimento
        </label>
        <input
          id={`${id}-vencimento`}
          name="dueDate"
          type="date"
          required
          defaultValue={payable?.due_date}
          onChange={(e) => onDueDate?.(e.target.value)}
          className={inputClass}
        />
      </div>
    </div>
  );
}

export function PayableExtraFields({ payable }: { payable?: PayableRow }) {
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-descricao`} className={labelClass}>
          Descrição
        </label>
        <input
          id={`${id}-descricao`}
          name="title"
          defaultValue={payable?.title}
          placeholder="Vazio usa o nome da categoria"
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-forma`} className={labelClass}>
          Forma de pagamento
        </label>
        <select
          id={`${id}-forma`}
          name="paymentMethod"
          defaultValue={payable?.payment_method ?? ""}
          className={inputClass}
        >
          <option value="">Não definida</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-emissao`} className={labelClass}>
          Data de emissão
        </label>
        <input
          id={`${id}-emissao`}
          name="issueDate"
          type="date"
          defaultValue={payable?.issue_date ?? ""}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-origem`} className={labelClass}>
          Conta de origem
        </label>
        <input
          id={`${id}-origem`}
          name="accountOrigin"
          defaultValue={payable?.account_origin ?? ""}
          placeholder="Ex: Santander PJ"
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-centro`} className={labelClass}>
          Centro de custo
        </label>
        <input
          id={`${id}-centro`}
          name="costCenter"
          defaultValue={payable?.cost_center ?? ""}
          className={inputClass}
        />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-obs`} className={labelClass}>
          Observações
        </label>
        <textarea
          id={`${id}-obs`}
          name="notes"
          rows={3}
          defaultValue={payable?.notes ?? ""}
          className={`${inputClass} py-2`}
        />
      </div>
    </div>
  );
}
