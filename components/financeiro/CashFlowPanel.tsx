import { CardHeader, Panel } from "./ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export interface CashFlowWindow {
  days: number;
  toReceive: number;
  toPay: number;
}

/**
 * Cruza o que há para receber com o que há para pagar nos próximos dias. É a
 * razão de os dois módulos viverem no mesmo painel: separados, nenhum responde
 * "vai sobrar ou faltar dinheiro?".
 */
export function CashFlowPanel({ windows }: { windows: CashFlowWindow[] }) {
  // Mesma escala nas duas janelas, para dar para comparar uma com a outra.
  const max = Math.max(1, ...windows.flatMap((w) => [w.toReceive, w.toPay]));

  return (
    <Panel className="sm:p-6">
      <CardHeader title="Vai sobrar ou faltar?" description="Em aberto por vencimento, contando os atrasados" />
      <div className="space-y-6">
        {windows.map((w) => {
          const balance = w.toReceive - w.toPay;
          return (
            <div key={w.days}>
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 className="text-[13px] font-medium text-muted">Próximos {w.days} dias</h3>
                <p
                  className={`text-[17px] font-semibold tracking-[-0.01em] ${balance < 0 ? "text-overdue-ink" : "text-ink"}`}
                >
                  {balance < 0 ? "Faltam " : "Sobram "}
                  {currency.format(Math.abs(balance))}
                </p>
              </div>
              {(
                [
                  ["A receber", w.toReceive, "bg-paid-solid", ""],
                  ["A pagar", w.toPay, "bg-onboarding-solid", "−"],
                ] as const
              ).map(([name, value, fill, sign]) => (
                <div key={name} className="mb-2">
                  <div className="mb-1 flex justify-between gap-3 text-xs">
                    <span className="text-secondary-ink">{name}</span>
                    <span className="tabular-nums text-ink">
                      {value > 0 && sign}
                      {currency.format(value)}
                    </span>
                  </div>
                  <div aria-hidden="true" className="h-2 rounded-full bg-track">
                    {value > 0 && (
                      <div className={`h-2 min-w-1 rounded-full ${fill}`} style={{ width: `${(value / max) * 100}%` }} />
                    )}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-secondary-ink">Não inclui o dinheiro que já está no caixa.</p>
    </Panel>
  );
}
