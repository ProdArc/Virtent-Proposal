"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { shiftMonth } from "@/lib/dates";

const ARROW =
  "flex h-[30px] w-[30px] items-center justify-center rounded-lg text-muted transition-colors hover:bg-neutral-bg hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11";
const url = (month: string) => `/financeiro/caixa/dre?month=${month}`;

/** ‹ dezembro de 2026 › — o nome do mês é um menu com todos os meses. */
export function MonthSwitcher({ month, months }: { month: string; months: { key: string; label: string }[] }) {
  const router = useRouter();
  return (
    <div className="flex items-center gap-1">
      <Link href={url(shiftMonth(month, -1))} aria-label="Mês anterior" className={ARROW}>
        <CaretLeft size={16} weight="bold" aria-hidden="true" />
      </Link>
      <select
        aria-label="Mês do DRE"
        value={month}
        onChange={(e) => router.push(url(e.target.value))}
        className="rounded-lg bg-control px-3 text-sm font-medium text-ink shadow-bevel-in focus:outline-none focus:ring-2 focus:ring-brand/30"
      >
        {months.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
      <Link href={url(shiftMonth(month, 1))} aria-label="Próximo mês" className={ARROW}>
        <CaretRight size={16} weight="bold" aria-hidden="true" />
      </Link>
    </div>
  );
}
