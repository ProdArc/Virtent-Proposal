"use client";

import { useTransition } from "react";
import { ArrowsClockwise } from "@phosphor-icons/react";
import { toast } from "@/components/financeiro/Toast";
import { btnSecondary } from "@/components/financeiro/ui";
import { syncNowAction, type SaveResult } from "./actions";

export function SyncButton() {
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={btnSecondary}
      onClick={() =>
        startTransition(async () => {
          const result = await syncNowAction().catch((): SaveResult => ({
            error: "Não foi possível sincronizar. Tente de novo.",
          }));
          toast(result.error ?? "Contas sincronizadas", result.error ? "error" : "ok");
        })
      }
    >
      <ArrowsClockwise size={15} aria-hidden="true" className={pending ? "animate-spin" : ""} />
      {pending ? "Sincronizando..." : "Sincronizar agora"}
    </button>
  );
}
