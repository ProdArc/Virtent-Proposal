"use client";

import { useState, useTransition } from "react";
import { bulkSetSegmentAction } from "@/app/financeiro/actions";
import { toast } from "./Toast";
import { btnGhost, btnPrimary } from "./ui";

/** Barra que surge no pé da lista, sem cobrir a prévia, quando há clientes marcados. */
export function BulkActionBar({
  ids,
  summary,
  segmentSuggestions,
  onClear,
}: {
  ids: string[];
  /** "4 clientes · R$ 12.480,00" */
  summary: string;
  segmentSuggestions: string[];
  onClear: () => void;
}) {
  const [segment, setSegment] = useState("");
  const [pending, startTransition] = useTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          const result = await bulkSetSegmentAction(ids, segment).catch(() => ({
            error: "Não foi possível salvar. Tente de novo.",
          }));
          if (result.error) {
            toast(result.error, "error");
            return;
          }
          toast("Segmento atualizado");
          onClear();
        });
      }}
      className="sticky bottom-24 z-30 mx-auto mt-3 hidden w-fit max-w-full items-center gap-2 rounded-2xl bg-card p-2 pl-4 shadow-pop sm:flex lg:bottom-6"
    >
      <span className="whitespace-nowrap text-[13px] font-medium tabular-nums text-ink">{summary}</span>
      <input
        value={segment}
        onChange={(e) => setSegment(e.target.value)}
        required
        list="segmentos"
        aria-label="Segmento para os clientes marcados"
        placeholder="Definir segmento"
        className="w-44 rounded-lg border-0 bg-control px-3 text-sm text-ink shadow-bevel-in placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30"
      />
      <datalist id="segmentos">
        {segmentSuggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <button type="submit" disabled={pending} className={btnPrimary}>
        {pending ? "Aplicando..." : "Aplicar segmento"}
      </button>
      <button type="button" disabled={pending} onClick={onClear} className={btnGhost}>
        Desmarcar
      </button>
    </form>
  );
}
