"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, type ComponentProps } from "react";
import { toast } from "./Toast";

/**
 * Formulário de uma ação que lança erro quando falha. Sem isto, a falha
 * trocaria a página inteira pela tela de erro: aqui vira aviso, e o que foi
 * digitado continua nos campos.
 */
export function ActionForm({
  action,
  done,
  ...props
}: Omit<ComponentProps<"form">, "action"> & {
  action: (data: FormData) => Promise<void>;
  /** Aviso de sucesso: "Link PIX salvo". */
  done?: string;
}) {
  const failed = useRef(false);

  return (
    <form
      {...props}
      action={async (data) => {
        failed.current = false;
        try {
          await action(data);
          if (done) toast(done);
        } catch (err) {
          unstable_rethrow(err);
          failed.current = true;
          toast("Não foi possível concluir. Tente de novo.", "error");
        }
      }}
      // O React limpa o formulário ao fim de toda ação, mesmo quando deu errado.
      onReset={(e) => {
        if (failed.current) e.preventDefault();
      }}
    />
  );
}
