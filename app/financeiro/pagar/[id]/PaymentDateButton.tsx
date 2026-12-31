"use client";

import { DateField } from "@/components/financeiro/DateField";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { setPaymentDateAction } from "../actions";

export function PaymentDateButton({ id, paidOn }: { id: string; paidOn: string }) {
  return (
    <FormPanel
      button="Corrigir data"
      title="Corrigir data do pagamento"
      submit="Salvar data"
      action={async (data) => {
        await setPaymentDateAction(data);
        return {};
      }}
      success={() => "Data do pagamento corrigida"}
    >
      <input type="hidden" name="id" value={id} />
      <DateField
        label="Data do pagamento"
        name="paidOn"
        initial={paidOn}
        hint="A saída muda de data no Caixa e no DRE."
      />
    </FormPanel>
  );
}
