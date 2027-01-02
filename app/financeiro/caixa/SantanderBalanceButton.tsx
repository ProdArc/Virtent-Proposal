"use client";

import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnSecondary, labelClass } from "@/components/financeiro/ui";
import { saveSantanderBalanceAction } from "./actions";

export function SantanderBalanceButton({ amount }: { amount: number }) {
  return (
    <FormPanel
      button="Saldo do Santander"
      buttonClass={btnSecondary}
      title="Saldo do Santander"
      description="Copie o valor que aparece hoje no aplicativo do Santander."
      submit="Salvar saldo"
      action={saveSantanderBalanceAction}
      success={() => "Saldo do Santander salvo"}
    >
      <div>
        <label htmlFor="santander-valor" className={labelClass}>
          Saldo hoje
        </label>
        <CurrencyInput id="santander-valor" name="amount" required showZero defaultValue={amount} className="w-44" />
      </div>
      <p className="text-xs text-secondary-ink">
        Atualize quando um boleto cair lá ou quando transferir o dinheiro. Isto não muda o saldo do Caixa.
      </p>
    </FormPanel>
  );
}
