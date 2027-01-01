"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { updateClientAction, type FormActionState } from "./actions";
import type { FinancialClientRow } from "@/lib/financial";
import { ClientFields } from "@/components/financeiro/ClientFields";
import { CenterDialog, SidePanel, usePanel } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary } from "@/components/financeiro/ui";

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
  // O mesmo para a mudança de valor ou comissão: o servidor diz quais cobranças ficaram com a regra antiga.
  const [awaitingValue, setAwaitingValue] = useState<{ data: FormData; items: NonNullable<FormActionState["outdated"]> } | null>(null);

  function save(data: FormData, applyToOpen = false) {
    data.set("applyDueDayToOpenBillings", applyToOpen ? "on" : "");
    setAwaitingDueDay(null);
    setError("");
    startTransition(async () => {
      const result = await updateClientAction({}, data).catch((): FormActionState => ({
        error: "Não foi possível salvar. Tente de novo.",
      }));
      if (result.error) {
        setAwaitingValue(null);
        setError(result.error);
        return;
      }
      if (result.outdated) {
        setAwaitingValue({ data, items: result.outdated });
        return;
      }
      setAwaitingValue(null);
      panel.hide();
      toast("Dados salvos");
    });
  }

  function answerValue(apply: boolean) {
    if (!awaitingValue) return;
    const { data } = awaitingValue;
    data.set("applyValueToOpenBillings", apply ? "yes" : "no");
    save(data, data.get("applyDueDayToOpenBillings") === "on");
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
            <ClientFields client={client} segmentSuggestions={segmentSuggestions} />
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

          <CenterDialog
            open={awaitingValue !== null}
            onClose={() => !pending && setAwaitingValue(null)}
            title="Mudar também o valor das cobranças em aberto?"
          >
            <p className="text-muted">Estas foram criadas com a regra antiga. As pagas, as vencidas e as que já têm NFe não mudam.</p>
            <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
              {awaitingValue?.items.map((item) => (
                <li key={item.id} className="py-2 text-[13px]">
                  <span className="block font-medium text-ink">Vencimento {item.dueDate.split("-").reverse().join("/")}</span>
                  <span className="block text-xs tabular-nums text-secondary-ink">
                    De {item.from} para <span className="font-medium text-ink">{item.to}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" className={btnSecondary} disabled={pending} onClick={() => answerValue(false)}>
                Só as próximas
              </button>
              <button type="button" className={btnPrimary} disabled={pending} onClick={() => answerValue(true)}>
                {pending ? "Salvando..." : "Mudar as em aberto"}
              </button>
            </div>
          </CenterDialog>
        </SidePanel>
      )}
    </>
  );
}
