"use client";

import { useEffect } from "react";
import { EmptyState, btnPrimary } from "./ui";

/** Tela de erro das páginas internas: o menu continua no lugar. */
export function PageError({ error, unstable_retry }: { error: Error; unstable_retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <EmptyState
        title="Não foi possível abrir esta página"
        description="Pode ser uma falha passageira na conexão com o banco de dados. Nada do que já estava salvo se perdeu."
        action={
          <button type="button" className={btnPrimary} onClick={unstable_retry}>
            Tentar de novo
          </button>
        }
      />
    </div>
  );
}
