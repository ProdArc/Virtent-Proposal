"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { CenterDialog } from "@/components/financeiro/Dialog";
import { btnDanger, btnSecondary } from "@/components/financeiro/ui";

/**
 * Botão de formulário que pergunta antes de enviar. `confirmText` é escrito
 * como "Pergunta? O que muda." — a pergunta vira o título do diálogo.
 */
export function ConfirmButton({
  confirmText,
  className,
  children,
}: {
  confirmText: string;
  className: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { pending } = useFormStatus();
  const wasPending = useRef(false);

  useEffect(() => {
    if (wasPending.current && !pending) setOpen(false);
    wasPending.current = pending;
  }, [pending]);

  const cut = confirmText.indexOf("? ");
  const question = cut < 0 ? confirmText : confirmText.slice(0, cut + 1);
  const detail = cut < 0 ? "" : confirmText.slice(cut + 2);

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      <CenterDialog open={open} onClose={() => !pending && setOpen(false)} title={question}>
        {detail && <p className="text-muted">{detail}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnSecondary} disabled={pending} onClick={() => setOpen(false)}>
            Voltar
          </button>
          <button type="submit" className={btnDanger} disabled={pending}>
            {pending ? "Aguarde..." : children}
          </button>
        </div>
      </CenterDialog>
    </>
  );
}
