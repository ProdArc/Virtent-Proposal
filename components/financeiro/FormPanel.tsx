"use client";

import { useId, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { SidePanel, usePanel } from "./Dialog";
import { toast } from "./Toast";
import { btnPrimary, btnSecondary } from "./ui";

/**
 * Botão que abre um formulário no painel lateral. Enquanto envia nada fecha
 * nem reenvia; com erro, o painel fica aberto com o que foi digitado.
 */
export function FormPanel({
  button,
  buttonClass = btnSecondary,
  title,
  description,
  submit,
  submitting = "Salvando...",
  action,
  success,
  onOpen,
  wide,
  after,
  children,
}: {
  button: ReactNode;
  buttonClass?: string;
  title: string;
  description?: ReactNode;
  submit: ReactNode;
  submitting?: string;
  action: (data: FormData) => Promise<{ error?: string }>;
  success: (data: FormData) => string;
  onOpen?: () => void;
  wide?: boolean;
  /** Fica abaixo do formulário e fora dele: ações com <form> próprio (excluir, arquivar). */
  after?: ReactNode;
  children: ReactNode;
}) {
  const panel = usePanel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const formId = useId();

  // Sem `action={...}` no form: o React limparia os campos depois de um erro.
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError("");
    startTransition(async () => {
      const result = await action(data).catch(() => ({
        error: "Não foi possível salvar. Tente de novo.",
      }));
      if (result.error) {
        setError(result.error);
        return;
      }
      panel.hide();
      toast(success(data));
    });
  }

  return (
    <>
      <button
        type="button"
        className={buttonClass}
        onClick={() => {
          setError("");
          onOpen?.();
          panel.show();
        }}
      >
        {button}
      </button>

      {panel.mounted && (
        <SidePanel
          key={panel.key}
          open={panel.open}
          onClose={panel.hide}
          busy={pending}
          wide={wide}
          title={title}
          description={description}
          actions={(close) => (
            <>
              <button type="button" className={btnSecondary} disabled={pending} onClick={close}>
                Voltar
              </button>
              <button type="submit" form={formId} className={btnPrimary} disabled={pending}>
                {pending ? submitting : submit}
              </button>
            </>
          )}
        >
          <form id={formId} onSubmit={handleSubmit} className="space-y-5">
            {children}
            {error && (
              <p role="alert" className="rounded-lg bg-overdue-bg px-3 py-2 text-xs font-medium text-overdue-ink">
                {error}
              </p>
            )}
          </form>
          {after}
        </SidePanel>
      )}
    </>
  );
}
