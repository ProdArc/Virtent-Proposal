import Link from "next/link";
import { listMovements, KIND_LABEL, type CashMovementRow } from "@/lib/cash";
import { dayLabel, stampLabel } from "@/lib/dates";
import { listAllBillings } from "@/lib/financial";
import { buildLedger, ledgerQuery, MOVEMENT_KINDS, movementHref, parseLedgerFilter } from "@/lib/ledger";
import { btnSecondary, DirectionIcon, EmptyState, PageHeader, Panel } from "@/components/financeiro/ui";
import { LedgerFilters } from "./LedgerFilters";
import { ReverseManualButton } from "./ReverseManualButton";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const money = (n: number) => `${n < 0 ? "−" : ""}${currency.format(Math.abs(n))}`;

const TAG = "shrink-0 rounded-md px-1.5 text-[12px] font-medium leading-5";

export const dynamic = "force-dynamic";

export default async function ExtratoPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; kind?: string; q?: string; from?: string; to?: string }>;
}) {
  const filter = parseLedgerFilter(await searchParams);

  let movements: CashMovementRow[] = [];
  let configError: string | null = null;

  try {
    movements = await listMovements();
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar o extrato.";
  }

  if (configError) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="max-w-lg text-center">
          <p className="text-xs uppercase tracking-[0.18em] font-semibold text-pending-ink mb-3">
            Configuração pendente
          </p>
          <h1 className="text-xl font-bold text-ink mb-2">Caixa ainda não instalado no banco</h1>
          <p className="text-sm text-neutral-ink">
            Rode a migração <code className="font-mono">008_caixa.sql</code> no SQL Editor do
            Supabase.
          </p>
          <p className="mt-3 text-xs text-secondary-ink">{configError}</p>
        </div>
      </div>
    );
  }

  // Só serve para levar da movimentação ao cliente: sem isso a linha fica sem link.
  const billings = new Map((await listAllBillings().catch(() => [])).map((b) => [b.id, b]));

  const rows = buildLedger(movements, filter);
  const totalOf = (direction: "in" | "out") =>
    rows.filter((m) => m.direction === direction).reduce((s, m) => s + Number(m.amount), 0);
  const query = ledgerQuery(filter);

  return (
    <>
      <PageHeader
        back={{ href: "/financeiro/caixa", label: "Voltar para o Caixa" }}
        title="Extrato"
        subtitle="Para corrigir uma linha, abra a cobrança ou a conta de origem."
        actions={
          rows.length > 0 && (
            <a href={`/financeiro/caixa/extrato/export?${query}`} className={btnSecondary}>
              Exportar CSV
            </a>
          )
        }
      />

      <LedgerFilters current={filter} kinds={MOVEMENT_KINDS} kindLabels={KIND_LABEL} />

      {movements.length === 0 ? (
        <EmptyState
          title="Nenhuma movimentação ainda"
          description="O Extrato se preenche sozinho quando você registra um recebimento ou paga uma conta."
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Nenhuma movimentação neste filtro"
          action={
            <Link href="/financeiro/caixa/extrato" className={btnSecondary}>
              Limpar filtros
            </Link>
          }
        />
      ) : (
        <Panel padded={false} className="p-1.5">
          <p className="flex flex-wrap items-center gap-x-1.5 px-3 pb-2 pt-2.5 text-xs text-secondary-ink">
            <span>
              {rows.length} {rows.length === 1 ? "movimentação" : "movimentações"} ·{" "}
              <strong className="font-medium text-ink">{currency.format(totalOf("in"))}</strong> de entradas ·{" "}
              <strong className="font-medium text-ink">−{currency.format(totalOf("out"))}</strong> de saídas
            </span>
            {query && (
              <Link href="/financeiro/caixa/extrato" className="font-medium text-brand-ink hover:text-brand-ink-hover">
                Limpar filtros
              </Link>
            )}
          </p>

          <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-left text-[12px] text-muted">
                <th className="hidden w-[7.5rem] px-3 py-2 font-medium sm:table-cell">Data</th>
                <th className="px-3 py-2 font-medium">Descrição</th>
                <th className="hidden w-32 px-3 py-2 font-medium lg:table-cell">Origem</th>
                <th className="w-28 px-3 py-2 text-right font-medium sm:w-36">Valor</th>
                <th className="hidden w-36 px-3 py-2 text-right font-medium sm:table-cell">Saldo</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => {
                const isIn = m.direction === "in";
                const href = movementHref(m, billings);
                const canceled = m.isReversal || m.isReversed;
                const amount = `${isIn ? "" : "−"}${currency.format(Number(m.amount))}`;
                return (
                  <tr key={m.id} className="[&>td]:transition-colors hover:[&>td]:bg-surface">
                    <td
                      title={stampLabel(m.occurred_at)}
                      className="hidden rounded-l-lg px-3 align-middle tabular-nums text-muted sm:table-cell"
                    >
                      {dayLabel(m.occurred_at)}
                    </td>
                    <td className="h-10 rounded-l-lg px-3 py-1.5 align-middle sm:rounded-none">
                      <div className="flex items-center gap-2.5">
                        <DirectionIcon direction={m.direction} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
                            {href ? (
                              <Link
                                href={href}
                                title={m.description}
                                className="line-clamp-2 text-ink hover:text-brand-ink hover:underline sm:block sm:truncate"
                              >
                                {m.description}
                              </Link>
                            ) : (
                              <span title={m.description} className="line-clamp-2 text-ink sm:block sm:truncate">
                                {m.description}
                              </span>
                            )}
                            {m.isReversal && <span className={`${TAG} bg-neutral-bg text-muted`}>Estorno</span>}
                            {m.isReversed && <span className={`${TAG} bg-neutral-bg text-muted`}>Estornada</span>}
                            {m.bank_transaction_id && (
                              <span className={`${TAG} bg-paid-bg text-paid-ink`}>✓ Conciliada</span>
                            )}
                            {m.kind === "manual" && !canceled && (
                              <ReverseManualButton id={m.id} amount={amount} description={m.description} />
                            )}
                          </div>
                          <p className="text-xs text-secondary-ink sm:hidden">
                            {dayLabel(m.occurred_at)} · {KIND_LABEL[m.kind]}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-3 align-middle text-muted lg:table-cell">{KIND_LABEL[m.kind]}</td>
                    <td
                      className={`rounded-r-lg px-3 text-right align-middle font-medium tabular-nums sm:rounded-none ${
                        canceled ? "text-muted" : "text-ink"
                      } ${m.isReversed ? "line-through" : ""}`}
                    >
                      {amount}
                    </td>
                    <td
                      className={`hidden rounded-r-lg px-3 text-right align-middle tabular-nums sm:table-cell ${
                        m.balance < 0 ? "text-overdue-ink" : "text-muted"
                      }`}
                    >
                      {money(m.balance)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}
