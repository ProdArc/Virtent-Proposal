"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PeriodSelect } from "@/components/financeiro/PeriodSelect";
import { filterFieldClass } from "@/components/financeiro/ui";
import type { PayableFilter } from "@/lib/payables-status";

const ORDER: PayableFilter[] = ["", "urgent", "overdue", "upcoming", "paid"];

interface Current {
  q: string;
  supplier: string;
  category: string;
  from: string;
  to: string;
}

/**
 * Filtros combinados: status + fornecedor + categoria + período + busca, todos
 * na mesma query string, então valem ao mesmo tempo e a URL é compartilhável.
 */
export function PayableFilters({
  active,
  counts,
  labels,
  suppliers,
  categories,
  current,
}: {
  active: PayableFilter;
  counts: Record<PayableFilter, number>;
  labels: Record<PayableFilter, string>;
  suppliers: { id: string; name: string }[];
  categories: { id: string; name: string; archived: boolean }[];
  current: Current;
}) {
  const router = useRouter();
  const [q, setQ] = useState(current.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setQ(current.q), [current.q]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function urlWith(patch: Partial<Current & { status: PayableFilter }>) {
    const merged = { status: active, ...current, ...patch };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, String(v));
    const qs = params.toString();
    return qs ? `/financeiro/pagar?${qs}` : "/financeiro/pagar";
  }

  const go = (patch: Partial<Current & { status: PayableFilter }>) => router.push(urlWith(patch));

  return (
    <div className="mb-4 flex flex-col gap-3">
      <div className="fin-scroll-x -mx-4 flex items-center gap-2 px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 sm:pb-0">
        {ORDER.map((filter) => {
          const isActive = filter === active;
          return (
            <button
              key={filter || "all"}
              type="button"
              onClick={() => go({ status: filter })}
              aria-pressed={isActive}
              className={`inline-flex h-[30px] pointer-coarse:h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                isActive
                  ? "bg-brand-light text-brand-ink border-transparent"
                  : "border-transparent bg-card text-muted shadow-card hover:text-ink"
              }`}
            >
              {labels[filter]}
              <span className={`tabular-nums ${isActive ? "opacity-80" : "text-secondary-ink"}`}>
                {counts[filter]}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_12rem_10rem]">
        <input
            type="search"
            value={q}
            placeholder="Buscar por fornecedor, título ou categoria"
            aria-label="Buscar conta"
            onChange={(e) => {
              const next = e.target.value;
              setQ(next);
              if (timer.current) clearTimeout(timer.current);
              timer.current = setTimeout(() => go({ q: next.trim() }), 300);
            }}
            className={filterFieldClass}
          />

        <select
          aria-label="Filtrar por fornecedor"
          value={current.supplier}
          onChange={(e) => go({ supplier: e.target.value })}
          className={filterFieldClass}
        >
          <option value="">Todos os fornecedores</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por categoria"
          value={current.category}
          onChange={(e) => go({ category: e.target.value })}
          className={filterFieldClass}
        >
          <option value="">Todas as categorias</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.archived ? " (arquivada)" : ""}
            </option>
          ))}
        </select>

        <PeriodSelect
          from={current.from}
          to={current.to}
          onChange={go}
          future
          className={filterFieldClass}
          datesClassName="sm:col-span-2 lg:col-span-4 lg:justify-end"
        />
      </div>
    </div>
  );
}
