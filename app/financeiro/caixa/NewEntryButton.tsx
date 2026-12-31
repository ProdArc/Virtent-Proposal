"use client";

import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { DateField } from "@/components/financeiro/DateField";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { btnPrimary, inputClass } from "@/components/financeiro/ui";
import { addManualEntryAction } from "./actions";

const LABEL = "mb-1.5 block text-[13px] font-medium text-muted";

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
      <fieldset>
        <legend className={LABEL}>Situação</legend>
        <div className="inline-flex rounded-[10px] bg-raised p-[3px] shadow-bevel-in">
          {(
            [
              ["received", "Já recebi"],
              ["pending", "Ainda vou receber"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="cursor-pointer">
              <input
                type="radio"
                name="status"
                value={value}
                checked={status === value}
                onChange={() => setStatus(value)}
                className="peer sr-only"
              />
              <span className="flex h-7 items-center rounded-[7px] px-3 text-[13px] font-medium text-secondary-ink transition-colors peer-checked:bg-selected peer-checked:text-ink peer-checked:shadow-bevel-selected peer-focus-visible:ring-2 peer-focus-visible:ring-brand/50 pointer-coarse:h-10">
                {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="entrada-valor" className={LABEL}>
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
        <label htmlFor="entrada-descricao" className={LABEL}>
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
        <label htmlFor="entrada-origem" className={LABEL}>
          De quem (opcional)
        </label>
        <input id="entrada-origem" name="counterpart" className={inputClass} />
      </div>
    </FormPanel>
  );
}
