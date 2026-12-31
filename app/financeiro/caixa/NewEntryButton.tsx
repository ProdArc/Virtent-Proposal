"use client";

import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { DateField } from "@/components/financeiro/DateField";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { Segmented } from "@/components/financeiro/Segmented";
import { btnPrimary, inputClass, labelClass } from "@/components/financeiro/ui";
import { addManualEntryAction } from "./actions";

/**
 * Entrada que não vem de cobrança de cliente (aporte, devolução, serviço
 * avulso). "Já recebi" entra no Caixa; "Ainda vou receber" fica em pendências.
 */
export function NewEntryButton() {
  const [status, setStatus] = useState<"received" | "pending">("received");
  const isPending = status === "pending";

  return (
    <FormPanel
      button={
        <>
          <Plus size={15} weight="bold" aria-hidden="true" />
          Nova entrada
        </>
      }
      buttonClass={btnPrimary}
      title="Nova entrada"
      description="Dinheiro que não vem de mensalidade, implantação nem repasse Meta."
      submit={isPending ? "Registrar pendência" : "Registrar entrada"}
      submitting="Registrando..."
      action={(data) => addManualEntryAction({}, data)}
      success={() => (isPending ? "Pendência registrada" : "Entrada registrada no Caixa")}
      onOpen={() => setStatus("received")}
    >
      <Segmented
        legend="Situação"
        name="status"
        options={[
          ["received", "Já recebi"],
          ["pending", "Ainda vou receber"],
        ]}
        value={status}
        onChange={setStatus}
      />

      <div>
        <label htmlFor="entrada-valor" className={labelClass}>
          Valor
        </label>
        <CurrencyInput id="entrada-valor" name="amount" required className="w-44" />
      </div>
      <DateField
        key={status}
        label={isPending ? "Vencimento" : "Data em que o dinheiro caiu"}
        future={isPending}
      />
      <div>
        <label htmlFor="entrada-descricao" className={labelClass}>
          Descrição
        </label>
        <input
          id="entrada-descricao"
          name="description"
          required
          placeholder={isPending ? "Ex: serviço avulso, reembolso" : "Ex: aporte dos sócios, devolução"}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="entrada-origem" className={labelClass}>
          De quem (opcional)
        </label>
        <input id="entrada-origem" name="counterpart" className={inputClass} />
      </div>
    </FormPanel>
  );
}
