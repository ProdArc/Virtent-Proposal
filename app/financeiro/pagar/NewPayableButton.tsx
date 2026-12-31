"use client";

import { useState } from "react";
import { Plus } from "@phosphor-icons/react";
import { FormPanel } from "@/components/financeiro/FormPanel";
import { Segmented } from "@/components/financeiro/Segmented";
import { btnPrimary, inputClass, labelClass } from "@/components/financeiro/ui";
import { createPayableAction } from "./actions";
import { PayableExtraFields, PayableMainFields } from "./PayableFields";

type Mode = "single" | "installments" | "recurring";

export function NewPayableButton({ suppliers, categories }: { suppliers: string[]; categories: string[] }) {
  const [mode, setMode] = useState<Mode>("single");
  const [dueDate, setDueDate] = useState("");
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  // Acompanha o vencimento até alguém mexer nela.
  const [paidOn, setPaidOn] = useState<string | null>(null);
  const paid = alreadyPaid && mode === "single";

  return (
    <FormPanel
      button={
        <>
          <Plus size={15} weight="bold" aria-hidden="true" />
          Nova conta
        </>
      }
      buttonClass={btnPrimary}
      wide
      title="Nova conta a pagar"
      submit={paid ? "Lançar conta paga" : "Lançar conta"}
      submitting="Lançando..."
      action={(data) => createPayableAction({}, data)}
      success={() => (paid ? "Conta lançada como paga" : "Conta lançada")}
      onOpen={() => {
        setMode("single");
        setDueDate("");
        setAlreadyPaid(false);
        setPaidOn(null);
      }}
    >
      <PayableMainFields suppliers={suppliers} categories={categories} onDueDate={setDueDate} />

      <Segmented
        legend="Repetição"
        options={[
          ["single", "Conta única"],
          ["installments", "Parcelar"],
          ["recurring", "Repetir"],
        ]}
        value={mode}
        onChange={setMode}
      />

      {mode === "single" && (
        <div>
          <label className="flex w-fit cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
            <input
              type="checkbox"
              name="alreadyPaid"
              checked={alreadyPaid}
              onChange={(e) => setAlreadyPaid(e.target.checked)}
              className="h-4 w-4"
            />
            <span className="text-ink">Já está paga</span>
          </label>
          {alreadyPaid && (
            <div className="mt-3">
              <label htmlFor="nova-pago-em" className={labelClass}>
                Data do pagamento
              </label>
              <input
                id="nova-pago-em"
                name="paidOn"
                type="date"
                required
                value={paidOn ?? dueDate}
                onChange={(e) => setPaidOn(e.target.value)}
                className={`${inputClass} max-w-44`}
              />
              <p className="mt-1.5 text-xs text-secondary-ink">É a data que aparece no Caixa e no DRE.</p>
            </div>
          )}
        </div>
      )}

      {mode === "installments" && (
        <div>
          <label htmlFor="nova-parcelas" className={labelClass}>
            Número de parcelas
          </label>
          <input
            id="nova-parcelas"
            name="installments"
            type="number"
            min={2}
            max={60}
            required
            defaultValue={2}
            className={`${inputClass} max-w-44`}
          />
          <p className="mt-1.5 text-xs text-secondary-ink">
            O valor é dividido entre as parcelas, uma por mês a partir do vencimento.
          </p>
        </div>
      )}

      {mode === "recurring" && (
        <div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="nova-frequencia" className={labelClass}>
                Frequência
              </label>
              <select id="nova-frequencia" name="recurrence" defaultValue="monthly" className={inputClass}>
                <option value="monthly">Todo mês</option>
                <option value="weekly">Toda semana</option>
                <option value="yearly">Todo ano</option>
              </select>
            </div>
            <div>
              <label htmlFor="nova-vezes" className={labelClass}>
                Quantas vezes
              </label>
              <input
                id="nova-vezes"
                name="occurrences"
                type="number"
                min={2}
                max={60}
                required
                defaultValue={12}
                className={inputClass}
              />
            </div>
          </div>
          <p className="mt-1.5 text-xs text-secondary-ink">
            Cada vez vira uma conta própria: dá para mudar o valor de um mês sem afetar os outros.
          </p>
        </div>
      )}

      <details>
        <summary className="w-fit cursor-pointer list-none text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover">
          Mais opções
        </summary>
        <div className="mt-4">
          <PayableExtraFields />
        </div>
      </details>
    </FormPanel>
  );
}
