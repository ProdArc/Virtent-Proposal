"use client";

import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnSecondary, labelClass } from "@/components/financeiro/ui";
import { saveInvestedAction } from "./actions";

export function AdjustInvestedButton({ amount }: { amount: number }) {
  return (
    <FormPanel
      button="Acertar valor"
      buttonClass={btnSecondary}
      title="Valor investido no Inter"
      description="Copie o valor que aparece hoje no aplicativo do Inter, já com o rendimento."
      submit="Salvar valor"
      action={saveInvestedAction}
      success={() => "Valor investido salvo"}
    >
      <div>
        <label htmlFor="investido-valor" className={labelClass}>
          Investido hoje
        </label>
        <CurrencyInput id="investido-valor" name="amount" required showZero defaultValue={amount} className="w-44" />
      </div>
      <p className="text-xs text-secondary-ink">
        Daqui para a frente, o sistema soma o que você aplicar e desconta o que resgatar. Isto não muda o saldo do Caixa.
      </p>
    </FormPanel>
  );
}
