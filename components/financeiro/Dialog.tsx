"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import { X } from "@phosphor-icons/react";

// Igual à maior duração de saída em app/globals.css.
const EXIT_DURATION_MS = 220;

interface BaseDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}

/** Liga a prop `open` ao `<dialog>` nativo: Esc, clique no fundo e saída animada. */
function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (!dialog.open) return;
    dialog.classList.add("saindo");
    const timer = window.setTimeout(() => {
      dialog.close();
      dialog.classList.remove("saindo");
    }, EXIT_DURATION_MS);
    // Reabrir durante a saída cancela a saída.
    return () => {
      window.clearTimeout(timer);
      dialog.classList.remove("saindo");
    };
  }, [open]);

  return {
    ref,
    onCancel: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onClose();
    },
    // O Chrome fecha à força no segundo Esc seguido, sem passar pelo cancel.
    onClose: () => {
      if (open) onClose();
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      if (e.target === e.currentTarget) onClose();
    },
  };
}

/**
 * Painel à direita (criar, ver, editar) — 460 px, folha subindo do pé da
 * tela no celular (regra CSS em app/globals.css). `actions` fica fixo
 * embaixo: "Remover" à esquerda, "Cancelar"/"Salvar" à direita, por
 * convenção de quem monta o formulário dentro.
 */
export function SidePanel({
  open,
  onClose,
  title,
  actions,
  children,
}: BaseDialogProps & { actions?: ReactNode }) {
  const dialogProps = useDialog(open, onClose);

  return (
    <dialog
      {...dialogProps}
      className="painel fixed top-2 right-2 bottom-2 left-auto m-0 h-auto max-h-none w-[min(460px,calc(100vw-16px))] max-w-none flex-col rounded-2xl bg-card p-0 text-ink shadow-pop open:flex"
      aria-label={title}
    >
      <div className="flex items-center justify-between gap-3 border-b border-hairline px-5 py-4">
        <h2 className="text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h2>
        <button
          type="button"
          aria-label="Fechar"
          onClick={onClose}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-tint hover:text-ink"
        >
          <X size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

      {actions && (
        <div className="flex items-center justify-between gap-3 border-t border-hairline px-5 py-4">
          {actions}
        </div>
      )}
    </dialog>
  );
}

/** Diálogo central — confirmação ou formulário curto, até 420 px. */
export function CenterDialog({ open, onClose, title, children }: BaseDialogProps) {
  const dialogProps = useDialog(open, onClose);

  return (
    <dialog
      {...dialogProps}
      className="caixa m-auto w-[min(420px,calc(100vw-32px))] max-w-none rounded-2xl bg-card text-ink shadow-pop"
      aria-label={title}
    >
      <div className="p-5">
        <h2 className="mb-3 text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
