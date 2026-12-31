"use client";

import { useRef, useTransition } from "react";
import { toast } from "@/components/financeiro/Toast";
import { btnGhost, btnSecondary } from "@/components/financeiro/ui";
import { removeAvatarAction, uploadAvatarAction, type AvatarResult } from "./actions";

/** Troca e remoção da foto. Escolher o arquivo já envia, sem um segundo botão. */
export function AvatarButtons({ hasAvatar }: { hasAvatar: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  function run(change: () => Promise<AvatarResult>, done: string) {
    startTransition(async () => {
      const result = await change().catch((): AvatarResult => ({
        error: "Não foi possível salvar a foto. O limite é 5 MB.",
      }));
      toast(result.error ?? done, result.error ? "error" : "ok");
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Foto de perfil"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Limpa para a mesma foto poder ser escolhida de novo depois de um erro.
          e.target.value = "";
          if (!file) return;
          const data = new FormData();
          data.set("file", file);
          run(() => uploadAvatarAction(data), "Foto atualizada");
        }}
      />
      <button type="button" className={btnSecondary} disabled={pending} onClick={() => input.current?.click()}>
        {pending ? "Aguarde..." : hasAvatar ? "Trocar foto" : "Adicionar foto"}
      </button>
      {hasAvatar && (
        <button
          type="button"
          className={btnGhost}
          disabled={pending}
          onClick={() => run(removeAvatarAction, "Foto removida")}
        >
          Remover foto
        </button>
      )}
    </div>
  );
}
