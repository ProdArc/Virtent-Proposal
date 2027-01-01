"use client";

import { useEffect } from "react";

/** Erro fora das áreas internas: na prática, o cliente abrindo a proposta. */
export default function PublicError({ error, unstable_retry }: { error: Error; unstable_retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main
      role="alert"
      className="flex min-h-dvh flex-col items-center justify-center bg-surface px-6 text-center"
    >
      <h1 className="text-2xl font-semibold tracking-[-0.025em] text-ink">Não foi possível abrir a página</h1>
      <p className="mt-2 max-w-[42ch] text-sm leading-relaxed text-secondary-ink">
        Deve ser uma falha passageira. Tente de novo em alguns instantes.
      </p>
      <button
        type="button"
        onClick={unstable_retry}
        className="mt-6 inline-flex items-center rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
      >
        Tentar de novo
      </button>
    </main>
  );
}
