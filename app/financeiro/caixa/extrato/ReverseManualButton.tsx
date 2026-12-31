"use client";

import { useActionState } from "react";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { reverseManualMovementAction, type FormState } from "../actions";

const initial: FormState = {};

/** Só para entrada manual: o resto se corrige na cobrança ou na conta de origem. */
export function ReverseManualButton({ id, amount, description }: { id: string; amount: string; description: string }) {
  const [state, formAction] = useActionState(reverseManualMovementAction, initial);

  return (
    <form action={formAction} className="shrink-0">
      <input type="hidden" name="id" value={id} />
      <ConfirmButton
        confirmText={`Estornar a entrada de ${amount}? "${description}" sai do saldo e continua no Extrato, marcada como estornada.`}
        className="text-xs font-medium text-brand-ink hover:text-brand-ink-hover pointer-coarse:min-h-11"
      >
        Estornar
      </ConfirmButton>
      {state.error && (
        <p role="alert" className="mt-1 text-xs text-overdue-ink">
          {state.error}
        </p>
      )}
    </form>
  );
}
