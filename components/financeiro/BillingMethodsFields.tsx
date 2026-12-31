"use client";

import { useState, type ReactNode } from "react";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { inputClass, labelClass } from "./ui";

export interface BillingMethodsDefaults {
  billFixed: boolean;
  billCommission: boolean;
  billMeta: boolean;
  monthlyValue: number;
  commissionPct: number;
  metaFeePerDispatch: number;
  metaFirstBillingDate: string | null;
}

/**
 * Formas de cobrança do cliente, marcáveis em combinação. Campo de forma
 * desmarcada só fica escondido (continua no form) — assim o valor não se
 * perde se a forma for remarcada. Lido no servidor por
 * `parseBillingMethodsForm` (lib/financial.ts).
 */
export function BillingMethodsFields({
  defaults,
  metaDateHint,
}: {
  defaults: BillingMethodsDefaults;
  /** Explica de onde vem a data sugerida do 1º repasse (muda entre cadastro e edição). */
  metaDateHint: string;
}) {
  const [fixed, setFixed] = useState(defaults.billFixed);
  const [commission, setCommission] = useState(defaults.billCommission);
  const [meta, setMeta] = useState(defaults.billMeta);

  const none = !fixed && !commission && !meta;

  return (
    <fieldset>
      <legend className={labelClass}>Formas de cobrança</legend>
      <p className="mb-2.5 text-xs text-secondary-ink">
        Marque todas que valem para este cliente. A mensalidade e o percentual saem no mesmo boleto; o repasse
        Meta sai em outro.
      </p>

      <div className="space-y-2">
        <Method
          name="billFixed"
          checked={fixed}
          onChange={setFixed}
          title="Mensalidade fixa"
          description="O mesmo valor todo mês."
        >
          <label htmlFor="cobranca-valor" className={labelClass}>
            Valor
          </label>
          <CurrencyInput
            id="cobranca-valor"
            name="monthlyValue"
            required={fixed}
            defaultValue={defaults.monthlyValue}
          />
        </Method>

        <Method
          name="billCommission"
          checked={commission}
          onChange={setCommission}
          title="Percentual da arrecadação"
          description="Uma parte do que a unidade arrecadou no mês."
        >
          <label htmlFor="cobranca-percentual" className={labelClass}>
            Percentual
          </label>
          <div className={AFFIX}>
            <input
              id="cobranca-percentual"
              name="commissionPct"
              type="number"
              step="0.1"
              min={0}
              max={100}
              required={commission}
              defaultValue={defaults.commissionPct || 5}
              className={`${AFFIX_INPUT} pl-3`}
            />
            <span className="select-none pr-3 text-sm text-secondary-ink">%</span>
          </div>
        </Method>

        <Method
          name="billMeta"
          checked={meta}
          onChange={setMeta}
          title="Repasse Meta"
          description="O custo da Meta pago no nosso cartão, mais um adicional por contato disparado. Mensagem na janela de atendimento não conta."
        >
          <label htmlFor="cobranca-disparo" className={labelClass}>
            Adicional por disparo
          </label>
          <div className={AFFIX}>
            <span className="select-none pl-3 text-sm text-secondary-ink">R$</span>
            <input
              id="cobranca-disparo"
              name="metaFeePerDispatch"
              type="text"
              inputMode="decimal"
              required={meta}
              defaultValue={String(defaults.metaFeePerDispatch || 0.005).replace(".", ",")}
              className={`${AFFIX_INPUT} px-2`}
            />
          </div>
          <label htmlFor="cobranca-repasse" className={`${labelClass} mt-3`}>
            1º vencimento do repasse
          </label>
          <input
            id="cobranca-repasse"
            name="metaFirstBillingDate"
            type="date"
            defaultValue={defaults.metaFirstBillingDate ?? ""}
            className={inputClass}
          />
          <p className="mt-1 text-xs text-secondary-ink">{metaDateHint}</p>
        </Method>
      </div>

      {none && (
        <p role="alert" className="mt-2 text-xs font-medium text-pending-ink">
          Marque ao menos uma forma de cobrança.
        </p>
      )}
    </fieldset>
  );
}

const AFFIX =
  "flex items-center rounded-lg border border-border bg-card focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25";
const AFFIX_INPUT = "-my-px w-full min-w-0 bg-transparent text-sm text-ink focus:outline-none";

function Method({
  name,
  checked,
  onChange,
  title,
  description,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-surface p-4 sm:flex sm:items-start sm:justify-between sm:gap-6">
      <label className="flex min-w-0 cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          name={name}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <span>
          <span className="block text-sm font-medium text-ink">{title}</span>
          <span className="block text-xs text-secondary-ink">{description}</span>
        </span>
      </label>
      {/* Escondido, não removido: o valor continua indo no form. */}
      <div className={checked ? "mt-3 sm:mt-0 sm:w-48 sm:shrink-0" : "hidden"}>{children}</div>
    </div>
  );
}
