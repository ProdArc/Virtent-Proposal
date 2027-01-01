import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { btnSecondary, ConfigError, EmptyState, PageHeader, Panel, SectionTitle } from "@/components/financeiro/ui";
import { documentKind } from "@/lib/charges/document";
import { listChargesWithProblem, payerOf, type BankChargeRow } from "@/lib/charges/store";
import { findPayerProblems } from "@/lib/charges/validation";
import { formatCnpj } from "@/lib/cnpj";
import { listFinancialClients, type FinancialClientRow } from "@/lib/financial";
import { ActionForm } from "@/components/financeiro/ActionForm";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { getChargeProvider } from "@/lib/charges";
import { chargesEnabled } from "@/lib/charges/daily";
import { getInvoiceProvider } from "@/lib/invoices";
import { findInvoiceProblems } from "@/lib/invoices/issue";
import { clearChargeProblemAction, setBankChargeEnabledAction } from "./actions";
import { AddressFinder } from "./AddressFinder";
import { BankPanel } from "./BankPanel";

export const dynamic = "force-dynamic";
// Vale para as ações da tela: a rotina fala com o banco um cliente por vez.
export const maxDuration = 300;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Falta o endereço, a cidade e o CEP" em vez de repetir "falta" a cada item. */
function summarize(problems: string[]): string {
  const missing = problems.filter((p) => p.startsWith("falta ")).map((p) => p.slice(6));
  const wrong = problems.filter((p) => !p.startsWith("falta "));
  const list = new Intl.ListFormat("pt-BR").format(missing);
  return capitalize([missing.length ? `falta ${list}` : "", ...wrong].filter(Boolean).join("; "));
}

function ClientRows({ items, canEnable = false }: { items: { client: FinancialClientRow; detail: string }[]; canEnable?: boolean }) {
  return (
    <Panel padded={false} className="p-1.5">
      <ul>
        {items.map(({ client, detail }) => (
          <li key={client.id} className="flex items-center gap-2">
            <Link
              href={`/financeiro/${client.id}`}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-[18px]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{client.name}</span>
                <span className="block text-xs text-secondary-ink">{detail}</span>
              </span>
              {client.bank_charge_enabled && (
                <span className="shrink-0 rounded-md bg-paid-bg px-1.5 py-0.5 text-[12px] font-medium text-paid-ink">Ligado</span>
              )}
              {!canEnable && !client.bank_charge_enabled && <CaretRight size={16} weight="bold" aria-hidden="true" className="shrink-0 text-subtle" />}
            </Link>
            {/* Ligado com cadastro incompleto também precisa poder desligar. */}
            {(canEnable || client.bank_charge_enabled) && (
              <ActionForm
                action={setBankChargeEnabledAction}
                done={client.bank_charge_enabled ? "Boleto automático desligado" : "Boleto automático ligado"}
                className="pr-2 sm:pr-3"
              >
                <input type="hidden" name="id" value={client.id} />
                <input type="hidden" name="enabled" value={String(!client.bank_charge_enabled)} />
                <SubmitButton pendingLabel="Salvando..." className={btnSecondary}>
                  {client.bank_charge_enabled ? "Desligar" : "Ligar"}
                </SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function ProblemRows({ charges, names }: { charges: BankChargeRow[]; names: Map<string, string> }) {
  return (
    <Panel padded={false} className="p-1.5">
      <ul>
        {charges.map((charge) => {
          const [year, month] = charge.cycle_month.split("-");
          const name = (charge.client_id && names.get(charge.client_id)) || "Cliente excluído";
          return (
            <li key={charge.id} className="flex flex-wrap items-center gap-3 p-3 sm:px-[18px]">
              <span className="min-w-0 flex-1 basis-60">
                {charge.client_id ? (
                  <Link
                    href={`/financeiro/${charge.client_id}?ref=${charge.cycle_month}`}
                    className="rounded text-sm font-medium text-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                  >
                    {name}
                  </Link>
                ) : (
                  <span className="text-sm font-medium text-ink">{name}</span>
                )}
                <span className="block text-xs text-secondary-ink">
                  {month}/{year} · {capitalize(charge.problem ?? "")}
                </span>
              </span>
              <ActionForm action={clearChargeProblemAction} done="Marcado como conferido">
                <input type="hidden" name="id" value={charge.id} />
                <SubmitButton pendingLabel="Salvando..." className={btnSecondary}>
                  Já conferi
                </SubmitButton>
              </ActionForm>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export default async function BoletosPage() {
  let clients: FinancialClientRow[];
  let problems: BankChargeRow[];
  let names: Map<string, string>;
  try {
    const [all, flagged] = await Promise.all([listFinancialClients(), listChargesWithProblem()]);
    clients = all.filter((c) => !c.canceled_at);
    names = new Map(all.map((c) => [c.id, c.name]));
    problems = flagged;
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido."} />;
  }

  const active = chargesEnabled();
  let live: boolean | null = null;
  let bankError = "";
  if (active) {
    try {
      live = getChargeProvider().live;
    } catch (err) {
      bankError = err instanceof Error ? err.message : "Erro desconhecido.";
    }
  }

  // null: nota fiscal desligada.
  let liveInvoices: boolean | null = null;
  try {
    liveInvoices = getInvoiceProvider()?.live ?? null;
  } catch (err) {
    bankError ||= err instanceof Error ? err.message : "Erro desconhecido.";
  }

  const checked = clients.map((client) => ({ client, problems: findPayerProblems(payerOf(client)) }));
  const ready = checked.filter((c) => c.problems.length === 0);
  const incomplete = checked.filter((c) => c.problems.length > 0);
  const searchable = clients
    .filter((client) => (!client.address_street || !client.legal_name) && documentKind(client.cnpj ?? "") === "cnpj")
    .map((client) => ({ id: client.id, name: client.name, cnpj: client.cnpj ?? "" }));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Boletos"
        subtitle={`${ready.length} de ${clients.length} clientes ativos com os dados completos`}
        back={{ href: "/financeiro/config", label: "Voltar para Configurações" }}
      />

      {problems.length > 0 && (
        <section className="mb-6">
          <SectionTitle>Boletos para conferir ({problems.length})</SectionTitle>
          <ProblemRows charges={problems} names={names} />
        </section>
      )}

      {clients.length === 0 ? (
        <EmptyState title="Nenhum cliente ativo" description="Os clientes aparecem aqui depois de cadastrados." />
      ) : (
        <div className="space-y-6">
          {!active && (
            <p className="px-1 text-[13px] text-secondary-ink">
              A emissão automática ainda está desligada. Por enquanto, esta tela serve para completar os cadastros.
            </p>
          )}
          {bankError && <p role="alert" className="rounded-lg bg-overdue-bg px-3 py-2 text-xs text-overdue-ink">{bankError}</p>}
          {live !== null && <BankPanel live={live} liveInvoices={live && liveInvoices === true} enabledCount={clients.filter((c) => c.bank_charge_enabled).length} />}
          {ready.length > 0 && (
            <section>
              <SectionTitle>Prontos ({ready.length})</SectionTitle>
              <ClientRows
                canEnable={active}
                items={ready.map(({ client }) => {
                  const missing = liveInvoices === null ? [] : findInvoiceProblems(client);
                  const nota = missing.length ? ` · Para a nota fiscal: ${summarize(missing).toLowerCase()}` : "";
                  return {
                    client,
                    detail: `${formatCnpj(client.cnpj ?? "")} · ${client.address_city}/${client.address_state}${nota}`,
                  };
                })}
              />
            </section>
          )}
          {searchable.length > 0 && <AddressFinder clients={searchable} />}
          {incomplete.length > 0 && (
            <section>
              <SectionTitle>Faltam dados ({incomplete.length})</SectionTitle>
              <ClientRows items={incomplete.map(({ client, problems }) => ({ client, detail: summarize(problems) }))} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
