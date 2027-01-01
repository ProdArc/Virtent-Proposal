"use client";

import { useFormStatus } from "react-dom";
import { ActionForm } from "@/components/financeiro/ActionForm";
import { setBankChargeEnabledAction } from "../config/boletos/actions";

function Switch({ on, disabled, label }: { on: boolean; disabled: boolean; label: string }) {
  const { pending } = useFormStatus();
  // Enquanto salva, já mostra a posição nova.
  const shown = pending ? !on : on;
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={shown}
      aria-label={label}
      disabled={pending || disabled}
      className="group -ml-1 inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-1 text-[12px] text-muted transition-colors hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:cursor-not-allowed pointer-coarse:h-11"
    >
      <span
        aria-hidden="true"
        className={`flex h-[18px] w-8 shrink-0 items-center rounded-full p-0.5 transition-colors ${
          shown ? "bg-brand" : "bg-track shadow-bevel-in"
        } ${disabled ? "opacity-50" : ""}`}
      >
        <span className={`h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${shown ? "translate-x-3.5" : ""}`} />
      </span>
      {shown ? "Automático ligado" : "Automático desligado"}
    </button>
  );
}

/** Liga ou desliga boleto, nota e e-mail automáticos do cliente. Vale para todas as cobranças dele. */
export function AutoSwitch({
  clientId,
  clientName,
  enabled,
  canEnable,
}: {
  clientId: string;
  clientName: string;
  enabled: boolean;
  canEnable: boolean;
}) {
  return (
    <ActionForm
      action={setBankChargeEnabledAction}
      done={`${clientName}: automático ${enabled ? "desligado" : "ligado"}`}
      className="mt-1"
    >
      <input type="hidden" name="id" value={clientId} />
      <input type="hidden" name="enabled" value={String(!enabled)} />
      <Switch on={enabled} disabled={!enabled && !canEnable} label={`Automático de ${clientName}`} />
      {!enabled && !canEnable && <p className="text-xs text-secondary-ink">Complete o cadastro para poder ligar.</p>}
    </ActionForm>
  );
}
