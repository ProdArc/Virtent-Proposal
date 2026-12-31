"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { MovementKind } from "@/lib/cash";
import { localToday, shiftMonth } from "@/lib/dates";
import type { LedgerFilter } from "@/lib/ledger";

const FIELD =
  "w-full rounded-lg border-0 bg-control px-3 text-sm text-ink shadow-bevel-in placeholder:text-subtle focus:outline-none focus:ring-2 focus:ring-brand/30";

const TYPES = [
  { value: "", label: "Tudo" },
  { value: "in", label: "Entradas" },
  { value: "out", label: "Saídas" },
];

function monthEnd(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function periods() {
  const today = localToday();
  const month = today.slice(0, 7);
  const last = shiftMonth(month, -1);
  return [
    { value: "all", label: "Qualquer data", from: "", to: "" },
    { value: "month", label: "Este mês", from: `${month}-01`, to: monthEnd(month) },
    { value: "last", label: "Mês passado", from: `${last}-01`, to: monthEnd(last) },
    { value: "quarter", label: "Últimos 3 meses", from: `${shiftMonth(month, -2)}-01`, to: monthEnd(month) },
    { value: "year", label: "Este ano", from: `${month.slice(0, 4)}-01-01`, to: `${month.slice(0, 4)}-12-31` },
  ];
}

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
  const presets = periods();
  const preset = presets.find((p) => p.from === current.from && p.to === current.to);
  const [custom, setCustom] = useState(false);
  const showDates = custom || !preset;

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

      <select
        aria-label="Período"
        value={showDates ? "custom" : preset?.value}
        onChange={(e) => {
          const next = presets.find((p) => p.value === e.target.value);
          setCustom(!next);
          if (next) go({ from: next.from, to: next.to });
        }}
        className={FIELD}
      >
        {presets.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
        <option value="custom">Escolher datas</option>
      </select>

      {showDates && (
        <div className="flex items-center gap-2 text-xs text-secondary-ink sm:col-span-2 lg:col-span-4 lg:justify-end">
          <span>De</span>
          <input
            type="date"
            aria-label="Data inicial"
            value={current.from}
            onChange={(e) => go({ from: e.target.value })}
            className={`${FIELD} min-w-0 sm:max-w-40`}
          />
          <span>até</span>
          <input
            type="date"
            aria-label="Data final"
            value={current.to}
            onChange={(e) => go({ to: e.target.value })}
            className={`${FIELD} min-w-0 sm:max-w-40`}
          />
        </div>
      )}
    </div>
  );
}
