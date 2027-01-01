"use client";

import { LinkSimple, Trash } from "@phosphor-icons/react";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { toast } from "@/components/financeiro/Toast";
import { btnSecondary } from "@/components/financeiro/ui";
import { deleteProposalAction } from "./actions";
import { copyProposalLink } from "./links";

export function ProposalActions({ id, slug, clientName }: { id: string; slug: string; clientName: string }) {
  async function remove(data: FormData) {
    const { error } = await deleteProposalAction(data).catch(() => ({
      error: "Não foi possível excluir a proposta. Tente de novo.",
    }));
    toast(error ?? "Proposta excluída", error ? "error" : "ok");
  }

  return (
    <div className="flex items-center justify-end gap-1.5">
      <button type="button" className={btnSecondary} onClick={() => copyProposalLink(slug)}>
        <LinkSimple size={15} aria-hidden="true" />
        Copiar link
      </button>
      <form action={remove}>
        <input type="hidden" name="id" value={id} />
        <ConfirmButton
          confirmText={`Excluir a proposta de "${clientName}"? O link enviado para de funcionar na hora, e não dá para desfazer.`}
          className="flex h-[30px] items-center gap-[7px] rounded-lg px-2 text-[13px] font-medium text-muted transition-colors hover:bg-overdue-bg hover:text-overdue-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-11 pointer-coarse:px-3"
        >
          <Trash size={15} aria-hidden="true" />
          Excluir
        </ConfirmButton>
      </form>
    </div>
  );
}
