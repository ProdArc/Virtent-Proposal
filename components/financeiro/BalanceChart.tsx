"use client";

import { useRef, useState } from "react";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const monthShort = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit" });
const monthLong = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface BalancePoint {
  key: string; // "2026-08"
  balance: number;
}

const W = 720;
const H = 200;
const PAD = { top: 16, right: 12, bottom: 26, left: 12 };

/**
 * Linha da evolução do saldo. SVG inline em vez de biblioteca: o projeto não
 * tem nenhuma, e um gráfico de uma série não justifica adicionar.
 *
 * viewBox + preserveAspectRatio="none" no eixo X deixa o traçado acompanhar a
 * largura do container sem recalcular nada no cliente — só o índice do ponto
 * sob o ponteiro (mouse ou toque) precisa de matemática em tempo real, feita
 * em cima da largura real do container (getBoundingClientRect), não do viewBox.
 */
export function BalanceChart({ series }: { series: BalancePoint[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (series.length === 0) {
    return (
      <p className="text-sm text-neutral-ink">
        Nenhuma movimentação registrada ainda — o gráfico aparece assim que houver a primeira baixa
        ou pagamento.
      </p>
    );
  }

  if (series.length === 1) {
    const only = series[0];
    return (
      <div className="flex items-baseline gap-3">
        <p className="text-2xl font-bold tabular-nums text-ink">{currency.format(only.balance)}</p>
        <p className="text-xs text-secondary-ink">
          em {monthShort.format(new Date(`${only.key}-01T00:00:00`))} — a linha aparece a partir do
          segundo mês com movimentação
        </p>
      </div>
    );
  }

  const values = series.map((p) => p.balance);
  // O zero sempre entra na escala: sem isso um saldo negativo pareceria alto.
  const max = Math.max(...values, 0);
  const min = Math.min(...values, 0);
  const span = max - min || 1;

  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / (series.length - 1)) * innerW;
  const y = (v: number) => PAD.top + (1 - (v - min) / span) * innerH;

  const line = series.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(p.balance)}`).join(" ");
  const area =
    `M ${x(0)} ${y(min)} ` +
    series.map((p, i) => `L ${x(i)} ${y(p.balance)}`).join(" ") +
    ` L ${x(series.length - 1)} ${y(min)} Z`;

  const last = series[series.length - 1];
  const zeroY = y(0);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    setHoverIndex(Math.round(fraction * (series.length - 1)));
  };

  const active = hoverIndex !== null ? series[hoverIndex] : null;
  // Posição do tooltip em %, com o próprio tooltip se deslocando perto das
  // bordas (via CSS, translateX condicional) pra nunca vazar do card.
  const activeXPct = hoverIndex !== null ? (x(hoverIndex) / W) * 100 : 0;
  const tooltipAlign = activeXPct < 12 ? "left" : activeXPct > 88 ? "right" : "center";

  return (
    <div>
      <div
        ref={containerRef}
        tabIndex={0}
        aria-label="Evolução do saldo. Use as setas para ver cada mês."
        role="group"
        className="relative touch-pan-y select-none rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
        onKeyDown={(e) => {
          const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          if (!step) return;
          e.preventDefault();
          setHoverIndex((i) => Math.min(series.length - 1, Math.max(0, (i ?? series.length - 1) + step)));
        }}
        onBlur={() => setHoverIndex(null)}
        onPointerMove={(e) => updateFromClientX(e.clientX)}
        onPointerDown={(e) => updateFromClientX(e.clientX)}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Evolução do saldo. Último valor: ${currency.format(last.balance)}`}
          className="block h-52 w-full"
        >
          <defs>
            <linearGradient id="balance-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Linha do zero: separa saldo positivo de negativo */}
          {min < 0 && (
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={zeroY}
              y2={zeroY}
              className="stroke-border"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          )}

          <path d={area} fill="url(#balance-fill)" />
          <path
            d={line}
            fill="none"
            stroke="var(--color-brand)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />

          {/* Crosshair: acompanha o ponto mais próximo do ponteiro, não exige mirar na linha de 2px. */}
          {hoverIndex !== null && (
            <line
              x1={x(hoverIndex)}
              x2={x(hoverIndex)}
              y1={PAD.top}
              y2={H - PAD.bottom}
              className="stroke-border"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {/* Pontos em HTML: dentro do SVG esticado virariam elipses. */}
        {[...new Set([series.length - 1, hoverIndex ?? series.length - 1])].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand ring-2 ring-card"
            style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(series[i].balance) / H) * 100}%` }}
          />
        ))}

        {/* Tooltip HTML por cima do SVG — texto nítido em qualquer escala, sem deformar com preserveAspectRatio="none". */}
        {active && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-xl bg-strong px-3 py-2 text-on-strong shadow-pop"
            style={{
              left: `${activeXPct}%`,
              transform:
                tooltipAlign === "left"
                  ? "translateX(0)"
                  : tooltipAlign === "right"
                    ? "translateX(-100%)"
                    : "translateX(-50%)",
            }}
          >
            <p className="whitespace-nowrap text-[12px] text-on-strong-soft">
              {capitalize(monthLong.format(new Date(`${active.key}-01T00:00:00`)))}
            </p>
            <p className="whitespace-nowrap text-sm font-bold tabular-nums">
              {currency.format(active.balance)}
            </p>
          </div>
        )}
      </div>

      {/* Rótulos fora do SVG: dentro dele o preserveAspectRatio="none" os deformaria. */}
      <div className="mt-1 flex justify-between">
        {series.map((p, i) => (
          <span
            key={p.key}
            className={`text-[12px] tabular-nums ${series.length > 6 && (series.length - 1 - i) % 2 ? "max-sm:hidden" : ""} ${
              i === hoverIndex ? "font-bold text-brand-ink" : i === series.length - 1 ? "font-bold text-ink" : "text-secondary-ink"
            }`}
          >
            {monthShort.format(new Date(`${p.key}-01T00:00:00`)).replace(". de ", "/")}
          </span>
        ))}
      </div>
      <details className="mt-3 text-xs">
        <summary className="w-fit cursor-pointer list-none font-medium text-brand-ink hover:text-brand-ink-hover pointer-coarse:min-h-11">
          Ver em tabela
        </summary>
        <table className="mt-2 w-full max-w-sm">
          <thead className="sr-only">
            <tr>
              <th>Mês</th>
              <th>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {[...series].reverse().map((p) => (
              <tr key={p.key}>
                <td className="py-1 text-muted">{capitalize(monthLong.format(new Date(`${p.key}-01T00:00:00`)))}</td>
                <td className={`py-1 text-right tabular-nums ${p.balance < 0 ? "text-overdue-ink" : "text-ink"}`}>
                  {p.balance < 0 && "−"}
                  {currency.format(Math.abs(p.balance))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
