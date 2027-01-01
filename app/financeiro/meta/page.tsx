import Link from "next/link";
import {
  calcBillingTotal,
  listAllBillings,
  listFinancialClients,
  type FinancialBillingRow,
  type FinancialClientRow,
} from "@/lib/financial";
import { formatFee } from "@/lib/billing-methods";
import { dueText } from "@/lib/financeiro-status";
import { splitClientName } from "@/lib/format";
import { daysUntil, URGENT_WINDOW_DAYS } from "@/lib/urgency";
import { btnSecondary, CardHeader, ConfigError, EmptyState, HeroCard, PageHeader, Panel } from "@/components/financeiro/ui";
import { ChartTable } from "@/components/financeiro/MonthBars";
import { MetaEntryForm } from "@/components/financeiro/MetaEntryForm";
import { updateMetaBillingAction } from "./actions";
import { localToday } from "@/lib/dates";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const intFmt = new Intl.NumberFormat("pt-BR");
const monthYearFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
const dateFmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("pt-BR");
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const cycleName = (iso: string) => monthYearFmt.format(new Date(`${iso}T00:00:00`));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const dynamic = "force-dynamic";

export default async function RepasseMetaPage() {
  let clients: FinancialClientRow[] = [];
  let billings: FinancialBillingRow[] = [];
  let configError: string | null = null;

  try {
    [clients, billings] = await Promise.all([listFinancialClients(), listAllBillings()]);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar o repasse Meta.";
  }

  if (configError) return <ConfigError message={configError} />;

  const todayIso = localToday();

  const metaBillingsByClient = new Map<string, FinancialBillingRow[]>();
  for (const b of billings) {
    if (b.kind !== "meta") continue;
    metaBillingsByClient.set(b.client_id, [...(metaBillingsByClient.get(b.client_id) ?? []), b]);
  }

  const hasOpen = (id: string) => (metaBillingsByClient.get(id) ?? []).some((b) => !b.paid);
  // Clientes com repasse Meta ligado — inclui cancelado com ciclo ainda em
  // aberto (cancelar não apaga o que já é devido, só para de gerar ciclo novo).
  // Quem tem ciclo em aberto vem primeiro.
  const metaClients = clients
    .filter((c) => c.bill_meta)
    .sort((a, b) => Number(hasOpen(b.id)) - Number(hasOpen(a.id)) || a.name.localeCompare(b.name, "pt-BR"));

  const openMeta = billings.filter((b) => b.kind === "meta" && !b.paid);
  const pendingEntry = openMeta.filter((b) => b.due_date <= todayIso && Number(b.meta_dispatches) === 0);
  const openTotal = openMeta.reduce((s, b) => s + calcBillingTotal(b).total_value, 0);

  const passThrough = openMeta.reduce((s, b) => s + calcBillingTotal(b).pass_through_value, 0);
  const ownFee = openMeta.reduce((s, b) => s + calcBillingTotal(b).meta_fee_value, 0);

  if (metaClients.length === 0) {
    return (
      <>
        <PageHeader title="Repasse Meta" />
        <EmptyState
          title="Nenhum cliente com repasse Meta"
          description="Marque Repasse Meta nas formas de cobrança de um cliente para ele aparecer aqui."
          action={
            <Link href="/financeiro" className={btnSecondary}>
              Ver clientes
            </Link>
          }
        />
      </>
    );
  }

  const totals = (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:text-right">
      {pendingEntry.length > 0 && (
        <div className="col-span-2">
          <dt className="text-[13px] font-medium text-secondary-ink">Já lançado, em aberto</dt>
          <dd className="text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums text-ink">
            {currency.format(openTotal)}
          </dd>
        </div>
      )}
      <div>
        <dt className="text-xs text-secondary-ink">Custo da Meta</dt>
        <dd className="text-[15px] font-semibold tabular-nums text-ink">{currency.format(passThrough)}</dd>
      </div>
      <div>
        <dt className="text-xs text-secondary-ink">Adicional da Virtent</dt>
        <dd className="text-[15px] font-semibold tabular-nums text-ink">{currency.format(ownFee)}</dd>
      </div>
    </dl>
  );

  return (
    <>
      <PageHeader
        title="Repasse Meta"
        subtitle={`${plural(metaClients.length, "cliente", "clientes")} com repasse ligado`}
      />

      {pendingEntry.length > 0 ? (
        <HeroCard
          label="Para lançar agora"
          value={plural(pendingEntry.length, "ciclo", "ciclos")}
          hint="Sem os disparos e o custo da Meta, a cobrança sai zerada."
          side={totals}
        />
      ) : (
        <HeroCard
          label="Repasse em aberto"
          value={currency.format(openTotal)}
          hint="✓ Nenhum ciclo esperando lançamento"
          side={totals}
        />
      )}

      <div className="mt-4 space-y-4">
        {metaClients.map((client) => {
          const all = (metaBillingsByClient.get(client.id) ?? []).toSorted((a, b) =>
            a.due_date.localeCompare(b.due_date)
          );
          const open = all.filter((b) => !b.paid);
          const paid = all.filter((b) => b.paid).toReversed();
          const { unit, brand } = splitClientName(client.name);

          return (
            <Panel key={client.id} className="sm:p-6">
              <CardHeader
                title={
                  <Link href={`/financeiro/${client.id}`} className="hover:text-brand-ink hover:underline pointer-coarse:py-2.5">
                    {unit}
                  </Link>
                }
                description={[
                  brand,
                  `${formatFee(Number(client.meta_fee_per_dispatch))} por disparo`,
                  client.canceled_at && "Cliente cancelado",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />

              {open.length === 0 ? (
                <p className="text-[13px] text-secondary-ink">✓ Em dia, nenhum ciclo em aberto.</p>
              ) : (
                <ul className="space-y-2">
                  {open.map((b) => {
                    const days = daysUntil(b.due_date, todayIso);
                    const missing = Number(b.meta_dispatches) === 0;
                    const urgent = days <= URGENT_WINDOW_DAYS;
                    return (
                      <li
                        key={b.id}
                        className="flex flex-col gap-4 rounded-2xl bg-surface p-4 lg:flex-row lg:items-end lg:gap-6"
                      >
                        <div className="shrink-0 lg:w-56">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/financeiro/${client.id}?ref=${b.due_date.slice(0, 7)}`}
                              className="text-sm font-semibold text-ink hover:text-brand-ink hover:underline pointer-coarse:py-2.5"
                            >
                              {capitalize(cycleName(b.due_date))}
                            </Link>
                            {missing && urgent && (
                              <span className="rounded-md bg-pending-bg px-1.5 py-0.5 text-[12px] font-medium text-pending-ink">
                                Falta lançar
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-secondary-ink">
                            <span
                              className={days < 0 ? "font-medium text-overdue-ink" : urgent ? "font-medium text-pending-ink" : ""}
                            >
                              {dueText(days)}
                            </span>{" "}
                            · {dateFmt(b.due_date)}
                          </p>
                        </div>
                        <MetaEntryForm
                          billingId={b.id}
                          clientId={client.id}
                          cycle={cycleName(b.due_date)}
                          dispatches={Number(b.meta_dispatches ?? 0)}
                          cost={Number(b.meta_cost ?? 0)}
                          fee={Number(b.meta_fee_per_dispatch)}
                          action={updateMetaBillingAction}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}

              {paid.length > 0 && (
                <ChartTable
                  label={paid.length === 1 ? "Ver 1 ciclo pago" : `Ver ${paid.length} ciclos pagos`}
                  head={["Ciclo", "Disparos", "Custo da Meta", "Adicional", "Total"]}
                  rows={paid.map((b) => {
                    const t = calcBillingTotal(b);
                    return {
                      key: b.id,
                      cells: [
                        capitalize(cycleName(b.due_date)),
                        intFmt.format(Number(b.meta_dispatches)),
                        currency.format(t.pass_through_value),
                        currency.format(t.meta_fee_value),
                        currency.format(t.total_value),
                      ],
                    };
                  })}
                />
              )}
            </Panel>
          );
        })}
      </div>
    </>
  );
}
