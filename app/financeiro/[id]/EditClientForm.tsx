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
        </SidePanel>
      )}
    </>
  );
}
