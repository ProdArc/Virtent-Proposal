import type { BankBalance } from "@/lib/bank-balance";
import { CardHeader, Panel } from "@/components/financeiro/ui";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (n: number) => `${n < 0 ? "−" : ""}${currency.format(Math.abs(n))}`;

function Card({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-hairline bg-card p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-hairline">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bank-logos/inter.svg" alt="" className="h-6 w-6 object-contain" />
        </span>
        <p className="truncate text-sm font-bold leading-tight text-ink">{name}</p>
      </div>
      {children}
    </div>
  );
}

export function InterCardLoading() {
  return (
    <Card name="Banco Inter">
      <p className="mt-3 text-[12px] font-medium text-secondary-ink">Consultando o saldo...</p>
      <div aria-hidden="true" className="mt-1 h-6 w-32 rounded-md bg-raised motion-safe:animate-pulse" />
    </Card>
  );
}

/** Saldo da conta no Inter, consultado na hora. */
export async function InterCard({ bank }: { bank: Promise<BankBalance> }) {
  const result = await bank;
  if ("error" in result) {
    return (
      <Card name="Banco Inter">
        <p className="mt-2.5 text-[12px] text-overdue-ink">{result.error}</p>
      </Card>
    );
  }
  return (
    <Card name={result.live ? "Banco Inter" : "Banco Inter (testes)"}>
      <p className="mt-3 text-[12px] font-medium text-secondary-ink">
        {result.asOf ? `Saldo em ${result.asOf}` : "Saldo"}
      </p>
      <p className={`text-xl font-extrabold leading-tight tabular-nums ${result.balance < 0 ? "text-overdue-ink" : "text-ink"}`}>
        {money(result.balance)}
      </p>
    </Card>
  );
}

/** Saldo do banco contra o do sistema. Sem o saldo do banco não há o que comparar. */
export async function BankCheck({ bank, saldo }: { bank: Promise<BankBalance>; saldo: number }) {
  const result = await bank;
  if ("error" in result) return null;
  const diff = Math.round((result.balance - saldo) * 100) / 100;
  const matches = Math.abs(diff) <= 0.01;
  return (
    <Panel className="mb-4">
      <CardHeader title="Conferência com o banco" description="Saldo no Inter contra o saldo do sistema" />
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          { dt: "No Inter", dd: money(result.balance), tone: "text-ink" },
          { dt: "No sistema", dd: money(saldo), tone: "text-ink" },
          {
            dt: "Diferença",
            dd: matches ? "✓ Tudo certo" : `${diff > 0 ? "+" : ""}${money(diff)}`,
            tone: matches ? "text-paid-ink" : "text-pending-ink",
          },
        ].map(({ dt, dd, tone }) => (
          <div key={dt} className="rounded-2xl bg-raised p-3.5">
            <dt className="text-xs text-secondary-ink">{dt}</dt>
            <dd className={`mt-0.5 text-base font-semibold tabular-nums ${tone}`}>{dd}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
