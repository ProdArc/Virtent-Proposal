"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { updateClientAction, type FormActionState } from "./actions";
import type { FinancialClientRow } from "@/lib/financial";
import { CurrencyInput } from "@/components/ui/CurrencyInput";
import { CnpjInput } from "@/components/ui/CnpjInput";
import { BillingMethodsFields } from "@/components/financeiro/BillingMethodsFields";
import { CenterDialog, SidePanel, usePanel } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary } from "@/components/financeiro/ui";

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

const FORM_ID = "editar-cliente";

/** Botão + painel lateral com os dados do cliente. `situation` são as ações de cancelar/excluir. */
export function EditClientButton({
  client,
  segmentSuggestions,
  openCount,
  situation,
}: {
  client: FinancialClientRow;
  segmentSuggestions: string[];
  /** Cobranças em aberto: só pergunta sobre o vencimento delas se existirem. */
  openCount: number;
  situation: ReactNode;
}) {
  const panel = usePanel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  // Formulário à espera da resposta sobre o vencimento das cobranças em aberto.
  const [awaitingDueDay, setAwaitingDueDay] = useState<FormData | null>(null);

  function save(data: FormData, applyToOpen = false) {
    data.set("applyDueDayToOpenBillings", applyToOpen ? "on" : "");
    setAwaitingDueDay(null);
    setError("");
    startTransition(async () => {
      const result = await updateClientAction({}, data).catch((): FormActionState => ({
        error: "Não foi possível salvar. Tente de novo.",
      }));
      if (result.error) {
        setError(result.error);
        return;
      }
      panel.hide();
      toast("Dados salvos");
    });
  }

  // Sem `action={...}`: o React limparia o formulário depois de um erro.
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (openCount > 0 && Number(data.get("dueDay")) !== client.due_day) setAwaitingDueDay(data);
    else save(data);
  }

  return (
    <>
      <button
        type="button"
        className={btnSecondary}
        onClick={() => {
          setError("");
          panel.show();
        }}
      >
        Editar dados
      </button>

      {panel.mounted && (
        <SidePanel
          key={panel.key}
          open={panel.open}
          onClose={panel.hide}
          busy={pending}
          wide
          title="Editar dados"
          description={client.name}
          actions={(close) => (
            <>
              {error && (
                <p role="alert" className="mr-auto text-xs font-medium text-overdue-ink">
                  {error}
                </p>
              )}
              <button type="button" className={btnSecondary} disabled={pending} onClick={close}>
                Voltar
              </button>
              <button type="submit" form={FORM_ID} className={btnPrimary} disabled={pending}>
                {pending ? "Salvando..." : "Salvar"}
              </button>
            </>
          )}
        >
          <form id={FORM_ID} onSubmit={handleSubmit}>
      <input type="hidden" name="id" value={client.id} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="sm:col-span-2">
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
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
          <label className="mb-1.5 block text-[13px] font-medium text-muted">CNPJ</label>
          <CnpjInput
            name="cnpj"
            defaultValue={client.cnpj}
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-ink bg-card placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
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
          <label className="mb-1.5 block text-[13px] font-medium text-muted">Segmento</label>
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
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
            Valor de implantação
          </label>
          <CurrencyInput name="setupValue" required showZero defaultValue={client.setup_value} />
        </div>
        <div>
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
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
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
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
          <label className="mb-1.5 block text-[13px] font-medium text-muted">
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

          </form>

          <section className="mb-3 mt-8 border-t border-hairline pt-5">
            <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Situação do cliente</h3>
            {situation}
          </section>

          <CenterDialog
            open={awaitingDueDay !== null}
            onClose={() => setAwaitingDueDay(null)}
            title="Mudar também o vencimento das cobranças em aberto?"
          >
            <p className="text-muted">
              {openCount === 1 ? "Há 1 cobrança não paga" : `Há ${openCount} cobranças não pagas`} com o
              dia antigo. As pagas não mudam.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={btnSecondary} onClick={() => awaitingDueDay && save(awaitingDueDay)}>
                Só as próximas
              </button>
              <button
                type="button"
                className={btnPrimary}
                onClick={() => awaitingDueDay && save(awaitingDueDay, true)}
              >
                Mudar as em aberto
              </button>
            </div>
          </CenterDialog>
        </SidePanel>
      )}
    </>
  );
}
