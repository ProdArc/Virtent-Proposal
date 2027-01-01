import { listProposals, type ProposalListItem, type ProposalStatus } from "@/lib/proposals";
import { ConfigError, EmptyState, PageHeader, Panel } from "@/components/financeiro/ui";
import { StatusBadge } from "@/components/financeiro/StatusBadge";
import { dayLabel } from "@/lib/dates";
import type { Tone } from "@/lib/urgency";
import { NewProposalButton } from "./NewProposalButton";
import { ProposalActions } from "./ProposalActions";

const STATUS: Record<ProposalStatus, { label: string; tone: Tone }> = {
  rascunho: { label: "Rascunho", tone: "neutral" },
  enviada: { label: "Enviada", tone: "onboarding" },
  visualizada: { label: "Vista pelo cliente", tone: "paid" },
};

// A lista precisa refletir status atualizado (enviada → visualizada) a cada acesso.
export const dynamic = "force-dynamic";

export default async function PropostasPage() {
  let proposals: ProposalListItem[] = [];
  try {
    proposals = await listProposals();
  } catch (err) {
    return (
      <ConfigError
        message={err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase."}
      />
    );
  }

  const count = proposals.length;

  return (
    <>
      <PageHeader
        title="Propostas"
        subtitle={`${count} ${count === 1 ? "proposta" : "propostas"}`}
        back={{ href: "/painel", label: "Voltar para o painel" }}
        actions={<NewProposalButton />}
      />

      {count === 0 ? (
        <EmptyState
          title="Nenhuma proposta ainda"
          description="Crie a primeira em Nova proposta. O link para enviar ao cliente fica pronto na hora."
        />
      ) : (
        <Panel padded={false} className="p-2">
          <ul>
            {proposals.map((p) => {
              const status = STATUS[p.status];
              return (
                <li
                  key={p.id}
                  className="flex flex-col gap-2 rounded-xl px-3 py-3 transition-colors hover:bg-wash md:grid md:items-center md:gap-4 md:grid-cols-[minmax(0,1fr)_7.5rem_8.5rem_auto]"
                >
                  <div className="flex items-start justify-between gap-3 md:contents">
                    <div className="min-w-0">
                      <a
                        href={`/p/${p.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate rounded pointer-coarse:-my-2.5 pointer-coarse:py-2.5 text-sm font-medium text-ink hover:text-brand-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                      >
                        {p.client_name}
                      </a>
                      <p className="truncate text-xs text-secondary-ink">/p/{p.slug}</p>
                    </div>
                    <StatusBadge tone={status?.tone ?? "neutral"} className="shrink-0 justify-self-start">
                      {status?.label ?? p.status}
                    </StatusBadge>
                  </div>
                  <div className="flex items-center justify-between gap-3 md:contents">
                    <span className="text-xs tabular-nums text-secondary-ink">
                      <span className="max-md:sr-only">Criada em </span>
                      {dayLabel(p.created_at)}
                    </span>
                    <ProposalActions id={p.id} slug={p.slug} clientName={p.client_name} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </>
  );
}
