import Link from "next/link";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { ConfigError, EmptyState, PageHeader, Panel, SectionTitle } from "@/components/financeiro/ui";
import { documentKind } from "@/lib/charges/document";
import { payerOf } from "@/lib/charges/store";
import { findPayerProblems } from "@/lib/charges/validation";
import { formatCnpj } from "@/lib/cnpj";
import { listFinancialClients, type FinancialClientRow } from "@/lib/financial";
import { AddressFinder } from "./AddressFinder";

export const dynamic = "force-dynamic";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Falta o endereço, a cidade e o CEP" em vez de repetir "falta" a cada item. */
function summarize(problems: string[]): string {
  const missing = problems.filter((p) => p.startsWith("falta ")).map((p) => p.slice(6));
  const wrong = problems.filter((p) => !p.startsWith("falta "));
  const list = new Intl.ListFormat("pt-BR").format(missing);
  return capitalize([missing.length ? `falta ${list}` : "", ...wrong].filter(Boolean).join("; "));
}

function ClientRows({ items }: { items: { client: FinancialClientRow; detail: string }[] }) {
  return (
    <Panel padded={false} className="p-1.5">
      <ul>
        {items.map(({ client, detail }) => (
          <li key={client.id}>
            <Link
              href={`/financeiro/${client.id}`}
              className="flex items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 sm:px-[18px]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{client.name}</span>
                <span className="block text-xs text-secondary-ink">{detail}</span>
              </span>
              <CaretRight size={16} weight="bold" aria-hidden="true" className="shrink-0 text-subtle" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default async function BoletosPage() {
  let clients: FinancialClientRow[];
  try {
    clients = (await listFinancialClients()).filter((c) => !c.canceled_at);
  } catch (err) {
    return <ConfigError message={err instanceof Error ? err.message : "Erro desconhecido."} />;
  }

  const checked = clients.map((client) => ({ client, problems: findPayerProblems(payerOf(client)) }));
  const ready = checked.filter((c) => c.problems.length === 0);
  const incomplete = checked.filter((c) => c.problems.length > 0);
  const searchable = incomplete
    .filter(({ client }) => !client.address_street && documentKind(client.cnpj ?? "") === "cnpj")
    .map(({ client }) => ({ id: client.id, name: client.name, cnpj: client.cnpj ?? "" }));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Boletos"
        subtitle={`${ready.length} de ${clients.length} clientes ativos com os dados completos`}
        back={{ href: "/financeiro/config", label: "Voltar para Configurações" }}
      />

      {clients.length === 0 ? (
        <EmptyState title="Nenhum cliente ativo" description="Os clientes aparecem aqui depois de cadastrados." />
      ) : (
        <div className="space-y-6">
          <p className="px-1 text-[13px] text-secondary-ink">
            A emissão automática ainda está desligada. Por enquanto, esta tela serve para completar os cadastros.
          </p>
          {searchable.length > 0 && <AddressFinder clients={searchable} />}
          {incomplete.length > 0 && (
            <section>
              <SectionTitle>Faltam dados ({incomplete.length})</SectionTitle>
              <ClientRows items={incomplete.map(({ client, problems }) => ({ client, detail: summarize(problems) }))} />
            </section>
          )}
          {ready.length > 0 && (
            <section>
              <SectionTitle>Prontos ({ready.length})</SectionTitle>
              <ClientRows
                items={ready.map(({ client }) => ({
                  client,
                  detail: `${formatCnpj(client.cnpj ?? "")} · ${client.address_city}/${client.address_state}`,
                }))}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
