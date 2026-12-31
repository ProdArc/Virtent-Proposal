"use client";

import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { inputClass } from "@/components/financeiro/ui";
import { saveOpeningBalanceAction } from "./actions";

const LABEL = "mb-1.5 block text-[13px] font-medium text-muted";

export function OpeningBalanceButton({ amount, date }: { amount: number; date: string }) {
  return (
    <FormPanel
      button="Saldo inicial"
      title="Saldo inicial"
      description="Quanto havia em caixa antes de começar a usar o sistema."
      submit="Salvar saldo inicial"
      action={(data) => saveOpeningBalanceAction({}, data)}
      success={() => "Saldo inicial salvo"}
    >
      <p className="rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
        Mudar este valor muda o saldo do Caixa e o de todas as linhas do Extrato.
      </p>
      <div>
        <label htmlFor="saldo-valor" className={LABEL}>
          Valor
        </label>
        <CurrencyInput id="saldo-valor" name="amount" required showZero defaultValue={Math.abs(amount)} className="w-44" />
        <label className="mt-2.5 flex w-fit items-center gap-2 pointer-coarse:min-h-11">
          <input type="checkbox" name="negative" defaultChecked={amount < 0} className="h-4 w-4" />
          <span className="text-xs text-muted">Começou negativo</span>
        </label>
      </div>
      <div>
        <label htmlFor="saldo-data" className={LABEL}>
          Data de referência
        </label>
        <input id="saldo-data" name="date" type="date" required defaultValue={date} className={`${inputClass} max-w-44`} />
      </div>
    </FormPanel>
  );
}
