"use client";

import { useActionState, useRef, useState } from "react";
import { updateClientAction, type FormActionState } from "./actions";
import type { FinancialClientRow } from "@/lib/financial";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { CnpjInput } from "@/components/ui/CnpjInput";
import { BillingMethodsFields } from "@/components/financeiro/BillingMethodsFields";

const initialState: FormActionState = {};
const DUE_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

/**
 * Sugestão de 1º repasse Meta pra quem ainda não tem: o próximo vencimento a
 * partir de hoje. Ligar o repasse num cliente antigo não pode cair no
 * `first_billing_date`, senão gera repasse vazio pra todos os meses passados.
 */
function nextDueDateFromToday(dueDay: number): string {
  const now = new Date();
  const day = Math.min(Math.max(dueDay, 1), 28);
  const thisMonth = new Date(Date.UTC(now.getFullYear(), now.getMonth(), day));
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const next =
    thisMonth.getTime() >= todayUtc
      ? thisMonth
      : new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, day));
  return next.toISOString().slice(0, 10);
}

export function EditClientForm({
  client,
  segmentSuggestions,
}: {
  client: FinancialClientRow;
  segmentSuggestions: string[];
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(updateClientAction, initialState);
  const applyDueDayRef = useRef<HTMLInputElement>(null);

  /**
   * Mudar o dia de vencimento só afeta ciclos gerados DEPOIS (ver
   * ensureCurrentBilling) — sem isso, cobrança já gerada pro mês que vem fica
   * "errada" até o usuário editá-la na mão. Pergunta ANTES de salvar: se
   * confirmar, o servidor também re-data as cobranças abertas (não pagas) pro
   * novo dia, mantendo mês/ano de cada uma.
   */
  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    const select = e.currentTarget.elements.namedItem("dueDay") as HTMLSelectElement | null;
    const flag = applyDueDayRef.current;
    if (!select || !flag) return;

    const changed = Number(select.value) !== client.due_day;
    flag.value =
      changed &&
      window.confirm(
        "O dia de vencimento mudou. Atualizar também o vencimento das mensalidades e repasses Meta ainda não pagos para o novo dia?"
      )
        ? "on"
        : "";
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-[30px] pointer-coarse:h-11 items-center justify-center rounded-lg bg-card px-3 text-[13px] font-medium text-ink ring-1 ring-line transition-colors hover:bg-neutral-bg"
      >
        Editar dados do cliente
      </button>
    );
  }

  return (
    <form
      action={formAction}
      onSubmit={handleSubmit}
      className="mt-3 rounded-3xl bg-card p-5 shadow-card sm:p-6"
    >
      <input type="hidden" name="id" value={client.id} />
      <input type="hidden" name="applyDueDayToOpenBillings" ref={applyDueDayRef} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-muted mb-1.5">
            Nome da empresa
          </label>
          <input
            name="name"
            type="text"
            required
            defaultValue={client.name}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">CNPJ</label>
          <CnpjInput name="cnpj" defaultValue={client.cnpj} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">
            E-mail(s) da unidade
          </label>
          <input
            name="email"
            type="email"
            multiple
            defaultValue={client.email ?? ""}
            placeholder="unidade@exemplo.com, financeiro@exemplo.com"
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <p className="mt-1 text-[12px] text-subtle">Separe vários e-mails por vírgula.</p>
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">Segmento</label>
          <input
            name="segment"
            type="text"
            list="segment-suggestions"
            defaultValue={client.segment ?? ""}
            placeholder="Ex: Franquia, Academia, Clínica..."
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <datalist id="segment-suggestions">
            {segmentSuggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">
            Valor de implantação
          </label>
          <CurrencyInput name="setupValue" required defaultValue={client.setup_value} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">
            Vencimento da implantação
          </label>
          <input
            name="setupDueDate"
            type="date"
            defaultValue={client.setup_due_date ?? ""}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>
        <BillingMethodsFields
          defaults={{
            billFixed: client.bill_fixed,
            billCommission: client.bill_commission,
            billMeta: client.bill_meta,
            monthlyValue: client.monthly_value,
            commissionPct: client.commission_pct,
            metaFeePerDispatch: client.meta_fee_per_dispatch,
            metaFirstBillingDate:
              client.meta_first_billing_date ?? nextDueDateFromToday(client.due_day),
          }}
          metaDateHint={
            client.meta_first_billing_date
              ? "Os ciclos de repasse começam nesta data."
              : "Sugestão: próximo vencimento. Antes dele não é gerado repasse."
          }
          inputClassName="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
        />
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">
            Dia de vencimento das cobranças
          </label>
          <select
            name="dueDay"
            required
            defaultValue={client.due_day}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          >
            {DUE_DAYS.map((day) => (
              <option key={day} value={day}>
                Todo dia {day}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-muted mb-1.5">
            Primeiro vencimento da mensalidade
          </label>
          <input
            name="firstBillingDate"
            type="date"
            required
            defaultValue={client.first_billing_date}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
          <p className="text-[12px] text-subtle mt-1">
            Só afeta o 1º ciclo, antes de qualquer cobrança já gerada.
          </p>
        </div>
      </div>

      {state.error && (
        <p className="text-sm text-pending-ink bg-pending-bg border border-pending-line/40 rounded-lg px-3 py-2 mb-4">
          {state.error}
        </p>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center justify-center text-[13px] font-medium px-3 py-1 rounded-lg bg-brand text-white hover:bg-brand-hover disabled:opacity-60 disabled:cursor-not-allowed transition-colors min-h-[30px] pointer-coarse:min-h-11"
        >
          {pending ? "Salvando..." : "Salvar alterações"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-sm font-medium text-secondary-ink hover:text-ink transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
