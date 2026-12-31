"use client";

import { useActionState, useState } from "react";
import { createFinancialClientAction, type NewFinancialClientState } from "./actions";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { CnpjInput } from "@/components/ui/CnpjInput";
import { BillingMethodsFields } from "@/components/financeiro/BillingMethodsFields";

const initialState: NewFinancialClientState = {};

const DUE_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

/** Sugestão inicial: pós-pago, então o 1º vencimento é 1 ciclo à frente do dia escolhido, nunca o mês corrente. */
function suggestFirstBillingDate(dueDay: number): string {
  const now = new Date();
  const day = Math.min(Math.max(dueDay, 1), 28);
  const suggested = new Date(now.getFullYear(), now.getMonth() + 1, day);
  return suggested.toISOString().slice(0, 10);
}

export function NewClientForm({ segmentSuggestions }: { segmentSuggestions: string[] }) {
  const [state, formAction, pending] = useActionState(createFinancialClientAction, initialState);
  const [dueDay, setDueDay] = useState(10);
  const [firstBillingDate, setFirstBillingDate] = useState(() => suggestFirstBillingDate(10));
  const [firstBillingTouched, setFirstBillingTouched] = useState(false);

  function handleDueDayChange(value: number) {
    setDueDay(value);
    if (!firstBillingTouched) {
      setFirstBillingDate(suggestFirstBillingDate(value));
    }
  }

  return (
    <form action={formAction} className="rounded-3xl bg-card shadow-card p-6 sm:p-8">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
        <div className="sm:col-span-2">
          <label htmlFor="name" className="block text-xs font-semibold text-muted mb-1.5">
            Nome da empresa
          </label>
          <input
            id="name"
            name="name"
            type="text"
            required
            placeholder="Cartão de TODOS - Campinas Sudoeste"
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>

        <div>
          <label htmlFor="cnpj" className="block text-xs font-semibold text-muted mb-1.5">
            CNPJ
          </label>
          <CnpjInput id="cnpj" name="cnpj" />
        </div>

        <div>
          <label htmlFor="email" className="block text-xs font-semibold text-muted mb-1.5">
            E-mail(s) da unidade
          </label>
          <input
            id="email"
            name="email"
            type="email"
            multiple
            placeholder="unidade@exemplo.com, financeiro@exemplo.com"
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <p className="mt-1 text-[12px] text-subtle">Separe vários e-mails por vírgula.</p>
        </div>

        <div>
          <label htmlFor="segment" className="block text-xs font-semibold text-muted mb-1.5">
            Segmento
          </label>
          <input
            id="segment"
            name="segment"
            type="text"
            list="segment-suggestions"
            placeholder="Ex: Franquia, Academia, Clínica..."
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <datalist id="segment-suggestions">
            {segmentSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>

        <div>
          <label htmlFor="setupValue" className="block text-xs font-semibold text-muted mb-1.5">
            Valor de implantação
          </label>
          <CurrencyInput id="setupValue" name="setupValue" required />
        </div>

        <div>
          <label htmlFor="setupDueDate" className="block text-xs font-semibold text-muted mb-1.5">
            Vencimento da implantação
          </label>
          <input
            id="setupDueDate"
            name="setupDueDate"
            type="date"
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>

        <BillingMethodsFields
          defaults={{
            billFixed: true,
            billCommission: true,
            billMeta: false,
            monthlyValue: 0,
            commissionPct: 5,
            metaFeePerDispatch: 0.005,
            metaFirstBillingDate: null,
          }}
          metaDateHint="Vazio = junto com a 1ª mensalidade."
          inputClassName="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
        />

        <div>
          <label htmlFor="dueDay" className="block text-xs font-semibold text-muted mb-1.5">
            Dia de vencimento das cobranças
          </label>
          <select
            id="dueDay"
            name="dueDay"
            required
            value={dueDay}
            onChange={(e) => handleDueDayChange(Number(e.target.value))}
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          >
            {DUE_DAYS.map((day) => (
              <option key={day} value={day}>
                Todo dia {day}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="firstBillingDate" className="block text-xs font-semibold text-muted mb-1.5">
            Primeiro vencimento da mensalidade
          </label>
          <input
            id="firstBillingDate"
            name="firstBillingDate"
            type="date"
            required
            value={firstBillingDate}
            onChange={(e) => {
              setFirstBillingTouched(true);
              setFirstBillingDate(e.target.value);
            }}
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <p className="text-[12px] text-subtle mt-1">
            Pós-pago: normalmente 1 mês após o cadastro, não o mês corrente.
          </p>
        </div>

      </div>

      {state.error && (
        <p className="text-sm text-pending-ink bg-pending-bg border border-pending-line/40 rounded-lg px-3 py-2 mb-4">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center justify-center text-[13px] font-medium px-3 py-1 rounded-lg bg-brand text-white hover:bg-brand-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors min-h-[30px] pointer-coarse:min-h-11"
      >
        {pending ? "Criando..." : "Criar cliente"}
      </button>
    </form>
  );
}
