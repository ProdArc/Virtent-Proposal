import Link from "next/link";
import type { ReactNode } from "react";

const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

export interface BarSegment {
  name: string;
  value: number;
  /** Classe de fundo, ex: "bg-series-1". */
  fill: string;
}

export interface BarMonth {
  key: string;
  /** "dez 26" */
  label: string;
  /** "Dezembro de 2026" */
  title: string;
  /** Empilhados a partir do zero: valor positivo sobe, negativo desce. */
  segments: BarSegment[];
  /** Linhas da dica: nome e valor já formatado. */
  tip: [string, string][];
  /** Mês que ainda não chegou: barra listrada. */
  forecast?: boolean;
  dimmed?: boolean;
  href?: string;
}

/**
 * Barras por mês em HTML, sem biblioteca. A dica aparece ao passar o mouse e
 * ao focar pelo teclado; tudo que ela mostra também está na tabela da página.
 */
export function MonthBars({
  months,
  label,
  height = 190,
  format = (v) => compact.format(v),
}: {
  months: BarMonth[];
  label: string;
  height?: number;
  format?: (value: number) => string;
}) {
  const up = (m: BarMonth) => m.segments.reduce((s, x) => s + Math.max(0, x.value), 0);
  const down = (m: BarMonth) => m.segments.reduce((s, x) => s + Math.max(0, -x.value), 0);
  const maxUp = Math.max(0, ...months.map(up));
  const maxDown = Math.max(0, ...months.map(down));
  const px = (v: number) => (v === 0 ? 0 : Math.max(2, (v / (maxUp + maxDown || 1)) * height));

  const stack = (m: BarMonth, sign: 1 | -1): ReactNode => {
    const parts = m.segments.filter((s) => s.value * sign > 0);
    return parts.map((s, i) => (
      <span
        key={s.name}
        className={`w-6 max-w-full shrink-0 ${s.fill} ${m.forecast ? "fin-hatch" : ""} ${
          i === parts.length - 1 ? (sign > 0 ? "rounded-t" : "rounded-b") : ""
        }`}
        style={{ height: Math.max(1, px(Math.abs(s.value)) - (i > 0 ? 2 : 0)) }}
      />
    ));
  };

  return (
    // row-reverse: quando não cabe tudo, a rolagem começa nos meses mais recentes.
    <div className="flex flex-row-reverse overflow-x-auto pb-1">
      <div role="group" aria-label={label} className="flex min-w-full shrink-0">
        {months.map((m, i) => {
          const inner = (
            <>
              <span className="flex flex-col items-center justify-end" style={{ height: px(maxUp) + 20 }}>
                {up(m) > 0 && <span className="mb-1 text-[12px] tabular-nums text-muted">{format(up(m))}</span>}
                <span className="flex w-full flex-col-reverse items-center gap-0.5">{stack(m, 1)}</span>
              </span>
              <span aria-hidden="true" className="block h-px w-full bg-border" />
              {maxDown > 0 && (
                <span className="flex flex-col items-center" style={{ height: px(maxDown) + 20 }}>
                  <span className="flex w-full flex-col items-center gap-0.5">{stack(m, -1)}</span>
                  {down(m) > 0 && <span className="mt-1 text-[12px] tabular-nums text-muted">−{format(down(m))}</span>}
                </span>
              )}
              <span className="mt-1.5 block whitespace-nowrap text-center text-[12px] text-secondary-ink">
                {m.label}
              </span>
              <span
                role="tooltip"
                className={`pointer-events-none absolute top-0 z-10 hidden w-max rounded-xl bg-strong px-3 py-2 text-left text-[12px] shadow-pop group-hover:block group-focus-visible:block ${
                  i < months.length / 2 ? "left-[calc(50%+18px)]" : "right-[calc(50%+18px)]"
                }`}
              >
                <span className="mb-1 block text-on-strong-soft">
                  {m.title}
                  {m.forecast && " · previsto"}
                </span>
                {m.tip.map(([name, value]) => (
                  <span key={name} className="flex justify-between gap-4">
                    <span className="text-on-strong-soft">{name}</span>
                    <span className="font-medium tabular-nums text-on-strong">{value}</span>
                  </span>
                ))}
              </span>
            </>
          );
          const className = `group relative block min-w-12 flex-1 rounded-lg pt-1 transition-[background-color,opacity] hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 ${
            m.dimmed ? "opacity-40 hover:opacity-100" : ""
          }`;
          return m.href ? (
            <Link key={m.key} href={m.href} scroll={false} aria-label={m.title} className={className}>
              {inner}
            </Link>
          ) : (
            <div key={m.key} tabIndex={0} aria-label={m.title} className={className}>
              {inner}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChartLegend({ items }: { items: { name: string; fill: string; hatch?: boolean }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((i) => (
        <span key={i.name} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-[3px] ${i.fill} ${i.hatch ? "fin-hatch" : ""}`} />
          {i.name}
        </span>
      ))}
    </div>
  );
}

/** Os números do gráfico em texto. A primeira coluna é o nome da linha. */
export function ChartTable({
  head,
  rows,
  label = "Ver em tabela",
}: {
  head: string[];
  rows: { key: string; cells: string[] }[];
  label?: string;
}) {
  return (
    <details className="mt-4">
      <summary className="w-fit cursor-pointer list-none text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover">
        {label}
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-[13px]">
          <thead>
            <tr className="text-[12px] text-muted">
              {head.map((h, i) => (
                <th key={h} className={`py-2 font-medium ${i === 0 ? "pr-4 text-left" : "pl-4 text-right"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                {r.cells.map((c, i) => (
                  <td key={head[i]} className={`py-2 tabular-nums text-ink ${i === 0 ? "pr-4" : "pl-4 text-right"}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
