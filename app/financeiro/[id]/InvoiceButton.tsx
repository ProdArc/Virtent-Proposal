"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { CenterDialog } from "@/components/financeiro/Dialog";
import { toast } from "@/components/financeiro/Toast";
import { btnDanger, btnPrimary, btnSecondary, inputClass, labelClass } from "@/components/financeiro/ui";
import type { InvoiceActionResult } from "./invoice-actions";

/** Botão de uma ação da nota fiscal. Com `question`, confirma antes; com `askReason`, pede o motivo. */
export function InvoiceButton({
  action,
  fields,
  question,
  detail,
  askReason = false,
  className = btnSecondary,
  children,
}: {
  action: (data: FormData) => Promise<InvoiceActionResult>;
  fields: Record<string, string>;
  question?: string;
  detail?: string;
  askReason?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function run() {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    if (askReason) data.set("reason", reason);
    setError("");
    startTransition(async () => {
      const result = await action(data).catch((): InvoiceActionResult => ({
        error: "Não deu para confirmar o resultado. Atualize a página antes de tentar de novo.",
      }));
      if ("error" in result) {
        if (open) setError(result.error);
        else toast(result.error, "error");
        return;
      }
      setOpen(false);
      setReason("");
      toast(result.message);
    });
  }

  return (
    <>
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          setError("");
          if (question) setOpen(true);
          else run();
        }}
      >
        {pending ? "Aguarde..." : children}
      </button>
      {question && (
        <CenterDialog open={open} onClose={() => !pending && setOpen(false)} title={question}>
          <p className="text-muted">{detail}</p>
          {askReason && (
            <div className="mt-4">
              <label htmlFor={`${id}-motivo`} className={labelClass}>
                Motivo
              </label>
              <input
                id={`${id}-motivo`}
                type="text"
                autoComplete="off"
                maxLength={255}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex: valor da mensalidade incorreto"
                aria-describedby={`${id}-motivo-dica`}
                className={inputClass}
              />
              <p id={`${id}-motivo-dica`} className="mt-1 text-xs text-secondary-ink">
                Fica registrado no governo. Pelo menos 15 letras.
              </p>
            </div>
          )}
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-overdue-bg px-3 py-2 text-xs text-overdue-ink">
              {error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={btnSecondary} disabled={pending} onClick={() => setOpen(false)}>
              Voltar
            </button>
            <button type="button" className={askReason ? btnDanger : btnPrimary} disabled={pending} onClick={run}>
              {pending ? "Aguarde..." : children}
            </button>
          </div>
        </CenterDialog>
      )}
    </>
  );
}
