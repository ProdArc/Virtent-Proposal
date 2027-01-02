import { Suspense } from "react";
import type { BankBalance } from "@/lib/bank-balance";
import type { InvestedResult } from "@/lib/bank-investments";
import type { InvestmentMove } from "@/lib/inter/statement";
import type { SantanderBalance } from "@/lib/santander-balance";
import { CardHeader, Panel } from "@/components/financeiro/ui";
import { AdjustInvestedButton } from "./AdjustInvestedButton";
import { SantanderBalanceButton } from "./SantanderBalanceButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dayLabel = (day: string) => day.split("-").reverse().join("/");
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

type Props = { bank: Promise<BankBalance>; invested: Promise<InvestedResult | null> };

function Row({ label, value, strong, tone = "text-ink" }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-[12px] text-secondary-ink">{label}</dt>
      <dd className={`tabular-nums ${strong ? "text-lg font-bold" : "text-sm font-semibold"} ${tone}`}>{value}</dd>
    </div>
  );
}

function Moves({ items }: { items: InvestmentMove[] }) {
  return (
    <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
      {items.map((move, i) => (
        <li key={i} className="flex items-start justify-between gap-3 text-xs">
          <span className="min-w-0">
            <span className="block text-ink">{move.title}</span>
            <span className="text-secondary-ink">{dayLabel(move.day)}</span>
          </span>
          <span className="shrink-0 tabular-nums text-ink">
            {move.cents < 0 ? "resgate " : "aplicação "}
            {currency.format(Math.abs(move.cents) / 100)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Saldo da conta no Inter, consultado na hora, e o que está investido lá. */
export async function InterCard({ bank, invested }: Props) {
  const result = await bank;
  if ("error" in result) {
    return (
      <Card name="Banco Inter">
        <p className="mt-2.5 text-[12px] text-overdue-ink">{result.error}</p>
      </Card>
    );
  }
  const available = (
    <Row
      label={result.asOf ? `Disponível em ${result.asOf}` : "Disponível"}
      value={money(result.balance)}
      tone={result.balance < 0 ? "text-overdue-ink" : undefined}
    />
  );
  return (
    <Card name={result.live ? "Banco Inter" : "Banco Inter (testes)"}>
      <Suspense
        fallback={
          <dl className="mt-3 space-y-1.5">
            {available}
            <Row label="Investido" value="consultando..." />
          </dl>
        }
      >
        <InvestedRows invested={invested} balance={result.balance}>
          {available}
        </InvestedRows>
      </Suspense>
    </Card>
  );
}

async function InvestedRows({
  invested,
  balance,
  children,
}: {
  invested: Props["invested"];
  balance: number;
  children: React.ReactNode;
}) {
  const result = await invested;
  if (!result || "error" in result) {
    return (
      <>
        <dl className="mt-3 space-y-1.5">{children}</dl>
        {result && <p className="mt-2 text-xs text-pending-ink">Não deu para ler o valor investido. {result.error}</p>}
      </>
    );
  }
  const { cents, negative, mark, since, moves, unsure, canAdjust } = result;
  return (
    <>
      <dl className="mt-3 space-y-1.5">
        {children}
        <Row label="Investido" value={money(cents / 100)} />
        <div className="border-t border-hairline pt-1.5">
          <Row label="Total no Inter" value={money(balance + cents / 100)} strong />
        </div>
      </dl>
      <p className={`mt-2 text-xs ${negative ? "text-pending-ink" : "text-secondary-ink"}`}>
        {negative
          ? "O extrato tem mais resgates do que aplicações. Acerte o valor investido."
          : mark
            ? `Valor acertado em ${dayLabel(mark.asOf)}, mais o que foi aplicado e resgatado depois.`
            : moves.length > 0
              ? `Aplicado menos resgatado desde ${dayLabel(since)}, sem o rendimento.`
              : `Nenhuma aplicação no extrato desde ${dayLabel(since)}.`}
      </p>
      {moves.length + unsure.length > 0 && (
        <details className="mt-2">
          <summary className="w-fit cursor-pointer text-xs font-medium text-brand-ink hover:text-brand-ink-hover">
            Ver aplicações e resgates
          </summary>
          {moves.length > 0 && <Moves items={moves} />}
          {unsure.length > 0 && (
            <>
              <p className="mt-3 text-xs text-secondary-ink">Fora da soma: o Inter não marcou estas como investimento.</p>
              <Moves items={unsure} />
            </>
          )}
        </details>
      )}
      {canAdjust && (
        <div className="mt-3">
          <AdjustInvestedButton amount={cents / 100} />
        </div>
      )}
    </>
  );
}

/** Dinheiro no banco contra o do sistema. Sem o saldo do banco não há o que comparar. */
export async function BankCheck({
  bank,
  invested,
  santander,
  saldo,
}: Props & { santander: Promise<SantanderBalance | null>; saldo: number }) {
  const [result, extra, other] = await Promise.all([bank, invested, santander]);
  if ("error" in result) return null;
  const hasInvested = extra !== null && !("error" in extra);
  const inter = result.balance + (hasInvested ? extra.cents / 100 : 0);
  const inSantander = (other?.cents ?? 0) / 100;
  const total = inter + inSantander;
  const diff = Math.round((total - saldo) * 100) / 100;
  const matches = Math.abs(diff) <= 0.01;
  return (
    <Panel className="mb-4">
      <CardHeader
        title="Conferência com o banco"
        description={
          hasInvested
            ? "Disponível e investido no Inter contra o saldo do sistema"
            : "Saldo disponível no Inter, sem os investimentos, contra o saldo do sistema"
        }
        aside={other && <SantanderBalanceButton amount={inSantander} />}
      />
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          { dt: inSantander > 0 ? "Nos bancos" : "No Inter", dd: money(total), tone: "text-ink" },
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
      {other?.asOf && inSantander > 0 && (
        <p className="mt-3 text-xs text-secondary-ink">
          Inter {money(inter)} mais Santander {money(inSantander)}, informado em {dayLabel(other.asOf)}.
        </p>
      )}
    </Panel>
  );
}
