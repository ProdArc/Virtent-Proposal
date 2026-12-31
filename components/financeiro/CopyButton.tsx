"use client";

import { Copy } from "@phosphor-icons/react";
import { toast } from "./Toast";

export function CopyButton({ value, what }: { value: string; what: string }) {
  return (
    <button
      type="button"
      aria-label={`Copiar ${what}`}
      title={`Copiar ${what}`}
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => toast(`${what} copiado`),
          () => toast("Não foi possível copiar", "error")
        )
      }
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-neutral-bg hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-11 pointer-coarse:w-11"
    >
      <Copy size={14} aria-hidden="true" />
    </button>
  );
}
