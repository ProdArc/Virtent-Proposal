import Link from "next/link";
import { listProposals, type ProposalListItem } from "@/lib/proposals";
import { LogoutButton } from "@/components/ui/LogoutButton";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { deleteProposalAction } from "./actions";
import { dayLabel } from "@/lib/dates";

// Ferramenta interna de consulta — sem os efeitos/animações da proposta em si,
// só a paleta base do site pra consistência visual mínima. Acesso protegido
// por sessão via cookie no proxy.ts (ver lib/auth.ts), não nesta página.

const STATUS_LABEL: Record<string, string> = {
  rascunho: "Rascunho",
  enviada: "Enviada",
  visualizada: "Visualizada",
};

const STATUS_STYLE: Record<string, string> = {
  rascunho: "bg-[#F4F4F5] text-[#71717A]",
  enviada: "bg-[#ECFDF5] text-[#065F46]",
  visualizada: "bg-[#FFF7ED] text-[#B45309]",
};

// A lista precisa refletir status atualizado (enviada → visualizada) a cada acesso.
export const dynamic = "force-dynamic";

export default async function PropostasPage() {
  let proposals: ProposalListItem[] = [];
  let configError: string | null = null;

  try {
    proposals = await listProposals();
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro desconhecido ao conectar ao Supabase.";
  }

  if (configError) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#F9FBF8] px-6">
        <div className="max-w-md text-center">
          <p className="text-xs uppercase tracking-[0.18em] font-semibold text-[#B45309] mb-3">
            Configuração pendente
          </p>
          <h1 className="text-xl font-bold text-[#18181B] mb-2">
            Não foi possível conectar ao banco
          </h1>
          <p className="text-sm text-[#71717A] leading-relaxed">{configError}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F9FBF8] py-12 sm:py-16 px-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/painel"
            className="text-xs text-[#71717A] hover:text-[#18181B] transition-colors"
          >
            ← Painel
          </Link>
          <LogoutButton />
        </div>
        <div className="flex items-start justify-between gap-4 mt-4 mb-1">
          <div>
            <p className="text-xs uppercase tracking-[0.18em] font-semibold text-[#065F46] mb-3">
              Virtent
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#18181B]">
              Propostas comerciais
            </h1>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/propostas/nova"
              className="inline-flex items-center justify-center text-sm font-semibold px-4 py-2 rounded-lg bg-[#065F46] text-white hover:bg-[#047857] transition-colors"
            >
              + Nova proposta
            </Link>
          </div>
        </div>
        <p className="text-sm text-[#71717A] mb-8">
          {proposals.length} proposta{proposals.length === 1 ? "" : "s"} cadastrada
          {proposals.length === 1 ? "" : "s"}.
        </p>

        {proposals.length === 0 ? (
          <p className="text-sm text-[#71717A] leading-relaxed">
            Nenhuma proposta ainda. Rode{" "}
            <code className="font-mono text-xs bg-[#F4F4F5] px-1.5 py-0.5 rounded">
              npm run seed
            </code>{" "}
            para criar a proposta de exemplo, ou insira uma linha na tabela{" "}
            <code className="font-mono text-xs bg-[#F4F4F5] px-1.5 py-0.5 rounded">
              proposals
            </code>{" "}
            no Supabase.
          </p>
        ) : (
          <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
            {proposals.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E4E4E7] last:border-b-0 hover:bg-[#F9FBF8] transition-colors duration-150"
              >
                <Link
                  href={`/p/${p.slug}`}
                  className="flex min-w-0 flex-1 items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#18181B] truncate">
                      {p.client_name}
                    </p>
                    <p className="text-xs text-[#A1A1AA] font-[family-name:var(--font-geist-mono)] truncate">
                      /p/{p.slug}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <span className="text-xs text-[#A1A1AA]">
                      {dayLabel(p.created_at)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                        STATUS_STYLE[p.status] ?? "bg-[#F4F4F5] text-[#71717A]"
                      }`}
                    >
                      {STATUS_LABEL[p.status] ?? p.status}
                    </span>
                  </div>
                </Link>
                <form action={deleteProposalAction} className="shrink-0">
                  <input type="hidden" name="id" value={p.id} />
                  <ConfirmButton
                    confirmText={`Excluir a proposta de "${p.client_name}"? O link /p/${p.slug} para de funcionar imediatamente. Essa ação não pode ser desfeita.`}
                    className="text-xs font-medium text-[#B91C1C] hover:text-[#991B1B] transition-colors"
                  >
                    Excluir
                  </ConfirmButton>
                </form>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
