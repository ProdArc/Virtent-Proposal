"use client";

import { useState } from "react";
import { localToday, shiftMonth } from "@/lib/dates";

function monthRange(first: string, last = first) {
  const [y, m] = last.split("-").map(Number);
  return { from: `${first}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
}

function periods(future: boolean) {
  const month = localToday().slice(0, 7);
  const year = month.slice(0, 4);
  return [
    { value: "all", label: "Qualquer data", from: "", to: "" },
    { value: "month", label: "Este mês", ...monthRange(month) },
    ...(future ? [{ value: "next", label: "Próximo mês", ...monthRange(shiftMonth(month, 1)) }] : []),
    { value: "last", label: "Mês passado", ...monthRange(shiftMonth(month, -1)) },
    { value: "quarter", label: "Últimos 3 meses", ...monthRange(shiftMonth(month, -2), month) },
    { value: "year", label: "Este ano", from: `${year}-01-01`, to: `${year}-12-31` },
  ];
}

/** Período pronto ou "Escolher datas", que mostra os dois campos de data. */
export function PeriodSelect({
  from,
  to,
  onChange,
  future = false,
  className,
  datesClassName = "",
}: {
  from: string;
  to: string;
  onChange: (range: { from?: string; to?: string }) => void;
  /** Lista de vencimentos: oferece também o próximo mês. */
  future?: boolean;
  className: string;
  datesClassName?: string;
}) {
  const presets = periods(future);
  const preset = presets.find((p) => p.from === from && p.to === to);
  const [custom, setCustom] = useState(false);
  const showDates = custom || !preset;

  return (
    <>
      <select
        aria-label="Período"
        value={showDates ? "custom" : preset?.value}
        onChange={(e) => {
          const next = presets.find((p) => p.value === e.target.value);
          setCustom(!next);
          if (next) onChange({ from: next.from, to: next.to });
        }}
        className={className}
      >
        {presets.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
        <option value="custom">Escolher datas</option>
      </select>

      {showDates && (
        <div className={`flex items-center gap-2 text-xs text-secondary-ink ${datesClassName}`}>
          <span>De</span>
          <input
            type="date"
            aria-label="Data inicial"
            value={from}
            onChange={(e) => onChange({ from: e.target.value })}
            className={`${className} min-w-0 sm:max-w-40`}
          />
          <span>até</span>
          <input
            type="date"
            aria-label="Data final"
            value={to}
            onChange={(e) => onChange({ to: e.target.value })}
            className={`${className} min-w-0 sm:max-w-40`}
          />
        </div>
      )}
    </>
  );
}
