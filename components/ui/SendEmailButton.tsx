"use client";

import { useState, useTransition } from "react";
import { SidePanel, usePanel } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnPrimary, btnSecondary } from "@/components/financeiro/ui";
import { dayLabel } from "@/lib/dates";

/**
 * Abre a prévia real do e-mail de cobrança antes de enviar. O painel fica
 * travado durante o envio e fecha sozinho no fim: deixá-lo aberto já fez a
 * mesma cobrança sair duas vezes.
 */
export function SendEmailButton({
  action,
  hiddenFields,
  to,
  subject,
  previewHtml,
  blockedReason,
  sentAt,
}: {
  action: (formData: FormData) => Promise<{ error?: string }>;
  hiddenFields: Record<string, string>;
  to: string;
  subject: string;
  previewHtml: string;
  blockedReason: string | null;
  sentAt: string | null;
}) {
  const panel = usePanel();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const sentLabel = sentAt ? dayLabel(sentAt) : null;

  function send() {
    const formData = new FormData();
    for (const [name, value] of Object.entries(hiddenFields)) formData.set(name, value);
    setError("");
    startTransition(async () => {
      const result = await action(formData).catch(() => ({
        error: "Não foi possível confirmar o envio. Atualize a página antes de tentar de novo.",
      }));
      if (result.error) {
        setError(result.error);
        return;
      }
      panel.hide();
      toast("E-mail enviado");
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {sentLabel && (
        <span className="rounded-md bg-paid-bg px-1.5 py-0.5 text-[12px] font-medium text-paid-ink">
          Enviado em {sentLabel}
        </span>
      )}
      {blockedReason ? (
        <span className="text-xs text-secondary-ink">
          {sentAt ? "Reenvio" : "Envio por e-mail"} indisponível: {blockedReason}
        </span>
      ) : (
        <button
          type="button"
          className={btnSecondary}
          onClick={() => {
            setError("");
            panel.show();
          }}
        >
          {sentAt ? "Reenviar e-mail" : "Enviar por e-mail"}
        </button>
      )}

      {panel.mounted && (
        <SidePanel
          key={panel.key}
          open={panel.open}
          onClose={panel.hide}
          busy={pending}
          wide
          title={sentAt ? "Reenviar cobrança por e-mail" : "Enviar cobrança por e-mail"}
          description="Confira antes de enviar. É exatamente o que o cliente recebe."
          actions={(close) => (
            <>
              <button type="button" className={btnSecondary} disabled={pending} onClick={close}>
                Voltar
              </button>
              <button type="button" className={btnPrimary} disabled={pending} onClick={send}>
                {pending ? "Enviando..." : sentAt ? "Reenviar e-mail" : "Enviar e-mail"}
              </button>
            </>
          )}
        >
          {sentLabel && (
            <p className="mb-4 rounded-lg bg-pending-bg px-3 py-2 text-xs text-pending-ink">
              Esta cobrança já foi enviada em {sentLabel}. O cliente vai receber de novo.
            </p>
          )}
          {error && (
            <p role="alert" className="mb-4 rounded-lg bg-overdue-bg px-3 py-2 text-xs text-overdue-ink">
              {error}
            </p>
          )}
          <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-secondary-ink">Para</dt>
            <dd className="break-all font-medium">{to}</dd>
            <dt className="text-secondary-ink">Assunto</dt>
            <dd className="font-medium">{subject}</dd>
          </dl>
          <div
            className="mb-3 overflow-hidden rounded-2xl border border-hairline"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </SidePanel>
      )}
    </div>
  );
}
