"use client";

import { useId, useState } from "react";
import { localToday, shiftDay } from "@/lib/dates";
import { btnSecondary } from "./ui";

/** Data com atalhos. `future`: aceita datas à frente (vencimento), sem "Ontem". */
export function DateField({
  label,
  name = "date",
  hint,
  future = false,
  initial,
}: {
  label: string;
  name?: string;
  hint?: string;
  future?: boolean;
  /** Data já gravada, quando o campo corrige uma existente. */
  initial?: string;
}) {
  const id = useId();
  const today = localToday();
  const [date, setDate] = useState(initial ?? today);
  const latest = initial && initial > today ? initial : today;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-muted">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          name={name}
          type="date"
          required
          max={future ? undefined : latest}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-describedby={hint ? `${id}-dica` : undefined}
          className="w-44 rounded-lg border border-border bg-control px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        <button type="button" className={btnSecondary} onClick={() => setDate(today)}>
          Hoje
        </button>
        {!future && (
          <button type="button" className={btnSecondary} onClick={() => setDate(shiftDay(today, -1))}>
            Ontem
          </button>
        )}
      </div>
      {hint && (
        <p id={`${id}-dica`} className="mt-2 text-xs text-secondary-ink">
          {hint}
        </p>
      )}
    </div>
  );
}
