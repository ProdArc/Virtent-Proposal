"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { X } from "@phosphor-icons/react";
import { btnDanger, btnSecondary } from "./ui";

// Igual à maior duração de saída em app/globals.css.
const EXIT_DURATION_MS = 220;

/** Liga a prop `open` ao `<dialog>` nativo: Esc, clique no fundo e saída animada. */
function useDialog(open: boolean, onDismiss: () => void, onBackdrop: () => void = onDismiss) {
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
    // Enquanto sai, não recebe clique nem tecla: um clique duplo gravaria de novo.
    inert: !open,
    onCancel: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onDismiss();
    },
    // O Chrome fecha à força no segundo Esc seguido, sem passar pelo cancel.
    // Reabre e trata como um pedido normal, senão o que foi digitado se perde.
    onClose: (e: SyntheticEvent<HTMLDialogElement>) => {
      if (!open || e.target !== e.currentTarget) return;
      ref.current?.showModal();
      onDismiss();
    },
    onClick: (e: MouseEvent<HTMLDialogElement>) => {
      if (e.target === e.currentTarget) onBackdrop();
    },
  };
}

/** Diálogo central: confirmação ou escolha curta. O título é a pergunta. */
export function CenterDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const dialogProps = useDialog(open, onClose);

  return (
    <dialog
      {...dialogProps}
      className="caixa m-auto w-[min(420px,calc(100vw-32px))] max-w-none whitespace-normal rounded-3xl bg-card text-left text-[13.5px] font-normal text-ink shadow-pop"
      aria-label={title}
    >
      <div className="p-5">
        <h2 className="mb-2 text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

type WithClose = ReactNode | ((close: () => void) => ReactNode);

/**
 * Painel à direita para criar, ver e editar; no celular, folha que sobe do pé
 * da tela. Com algo digitado, clicar no fundo não faz nada e os outros jeitos
 * de fechar perguntam antes. `children` e `actions` podem ser funções que
 * recebem esse "fechar com cuidado".
 */
export function SidePanel({
  open,
  onClose,
  title,
  description,
  actions,
  wide = false,
  busy = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  actions?: WithClose;
  wide?: boolean;
  /** Enviando: nada fecha o painel até terminar. */
  busy?: boolean;
  children: WithClose;
}) {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);

  const close = () => {
    if (busy) return;
    if (dirty) setAsking(true);
    else onClose();
  };
  const discard = () => {
    setAsking(false);
    setDirty(false);
    onClose();
  };
  const dialogProps = useDialog(open, close, () => {
    if (!dirty) close();
  });
  const slot = (content: WithClose) => (typeof content === "function" ? content(close) : content);

  return (
    <dialog
      {...dialogProps}
      className={`painel fixed top-2 right-2 bottom-2 left-auto m-0 h-auto max-h-none max-w-none flex-col whitespace-normal rounded-3xl bg-card p-0 text-left text-[13.5px] font-normal text-ink shadow-pop open:flex ${
        wide ? "w-[min(680px,calc(100vw-16px))]" : "w-[min(460px,calc(100vw-16px))]"
      }`}
      aria-label={title}
    >
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0">
          <h2 className="text-[22px] font-semibold leading-[1.2] tracking-[-0.02em] text-ink">{title}</h2>
          {description && <div className="mt-1 text-xs text-secondary-ink">{description}</div>}
        </div>
        <button
          type="button"
          aria-label="Fechar"
          onClick={close}
          disabled={busy}
          className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-neutral-bg hover:text-ink disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto px-5 py-2"
        // Um painel aberto dentro deste cuida do que foi digitado nele.
        onInput={(e) => {
          if ((e.target as Element).closest("dialog") === e.currentTarget.closest("dialog")) setDirty(true);
        }}
      >
        {slot(children)}
      </div>

      {actions && (
        <div className="flex items-center justify-end gap-2 border-t border-hairline px-5 py-4">
          {slot(actions)}
        </div>
      )}

      <CenterDialog open={asking} onClose={() => setAsking(false)} title="Descartar o que você preencheu?">
        <p className="text-muted">O que foi alterado neste painel não foi salvo.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={() => setAsking(false)}>
            Continuar editando
          </button>
          <button type="button" className={btnDanger} onClick={discard}>
            Descartar
          </button>
        </div>
      </CenterDialog>
    </dialog>
  );
}

/**
 * Estado de um painel que só existe na página depois de aberto (a lista tem
 * dezenas de botões) e recomeça limpo a cada abertura.
 */
export function usePanel() {
  const [state, setState] = useState({ open: false, version: 0 });
  return {
    open: state.open,
    key: state.version,
    mounted: state.version > 0,
    show: () => setState((s) => ({ open: true, version: s.version + 1 })),
    hide: () => setState((s) => ({ ...s, open: false })),
  };
}
