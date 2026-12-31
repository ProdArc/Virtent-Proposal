"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PeriodSelect } from "@/components/financeiro/PeriodSelect";
import { filterFieldClass as FIELD } from "@/components/financeiro/ui";
import type { MovementKind } from "@/lib/cash";
import type { LedgerFilter } from "@/lib/ledger";

const TYPES = [
  { value: "", label: "Tudo" },
  { value: "in", label: "Entradas" },
  { value: "out", label: "Saídas" },
];

export function LedgerFilters({
  current,
  kinds,
  kindLabels,
}: {
  current: LedgerFilter;
  kinds: MovementKind[];
  kindLabels: Record<MovementKind, string>;
}) {
  const router = useRouter();
  const [q, setQ] = useState(current.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setQ(current.q), [current.q]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function go(patch: Partial<LedgerFilter>) {
    const params = new URLSearchParams(Object.entries({ ...current, ...patch }).filter(([, v]) => v));
    router.push(`/financeiro/caixa/extrato${params.size ? `?${params}` : ""}`);
  }

  return (
    <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[auto_minmax(0,1fr)_12rem_12rem]">
      <div className="flex w-fit rounded-[10px] bg-raised p-[3px] shadow-bevel-in" role="group" aria-label="Tipo">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => go({ type: t.value })}
            aria-pressed={current.type === t.value}
            className={`h-7 rounded-[7px] px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 pointer-coarse:h-10 ${
              current.type === t.value ? "bg-selected text-ink shadow-bevel-selected" : "text-secondary-ink hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <input
        type="search"
        value={q}
        placeholder="Buscar por descrição ou nome"
        aria-label="Buscar movimentação"
        onChange={(e) => {
          const next = e.target.value;
          setQ(next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => go({ q: next.trim() }), 300);
        }}
        className={FIELD}
      />

      <select
        aria-label="Origem da movimentação"
        value={current.kind}
        onChange={(e) => go({ kind: e.target.value })}
        className={FIELD}
      >
        <option value="">Todas as origens</option>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {kindLabels[k]}
          </option>
        ))}
      </select>

      <PeriodSelect
        from={current.from}
        to={current.to}
        onChange={go}
        className={FIELD}
        datesClassName="sm:col-span-2 lg:col-span-4 lg:justify-end"
      />
    </div>
  );
}
