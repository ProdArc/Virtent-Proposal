import { ActionForm } from "@/components/financeiro/ActionForm";
import { listConnections } from "@/lib/pluggy-connections";
import { BankLogo, btnGhost, CardHeader, ConfigError, EmptyState, PageHeader, Panel } from "@/components/financeiro/ui";
import { ConfirmButton } from "@/app/financeiro/[id]/ConfirmButton";
import { ConnectBankButton } from "./ConnectBankButton";
import { SyncButton } from "./SyncButton";
import { removeConnectionAction } from "./actions";
import { dayLabel } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function ConectarBancoPage() {
  if (!process.env.PLUGGY_CLIENT_ID || !process.env.PLUGGY_CLIENT_SECRET) {
    return (
      <>
        <PageHeader back={{ href: "/financeiro/caixa/banco", label: "Voltar" }} title="Conectar banco" />
        <ConfigError message="PLUGGY_CLIENT_ID / PLUGGY_CLIENT_SECRET não configuradas no .env.local." />
      </>
    );
  }

  let connections: Awaited<ReturnType<typeof listConnections>> = [];
  let configError: string | null = null;
  try {
    connections = await listConnections();
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar conexões.";
  }

  if (configError) {
    return (
      <>
        <PageHeader back={{ href: "/financeiro/caixa/banco", label: "Voltar" }} title="Conectar banco" />
        <ConfigError message={`${configError} Rode a migração 012_pluggy_connections.sql no SQL Editor do Supabase.`} />
      </>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={{ href: "/financeiro/caixa/banco", label: "Voltar" }}
        title="Conectar banco"
        subtitle="Contas que enviam movimentações para o Caixa"
        actions={
          <>
            {connections.length > 0 && <SyncButton />}
            <ConnectBankButton />
          </>
        }
      />

      {connections.length === 0 ? (
        <EmptyState
          title="Nenhuma conta conectada"
          description="Use Conectar conta para trazer as movimentações do banco. É grátis, pelo Meu Pluggy."
        />
      ) : (
        <Panel padded={false} className="p-1.5 sm:p-3">
          <h2 className="px-3 pb-1 pt-2.5 text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Contas conectadas
            <span className="ml-2 text-xs font-normal tracking-normal text-secondary-ink">{connections.length}</span>
          </h2>
          <ul>
            {connections.map((c) => {
              const name = c.account_name ?? c.institution_name;
              return (
                <li key={c.id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-surface">
                  <BankLogo name={name} />
                  <div className="min-w-0 flex-1">
                    <p title={name} className="truncate text-sm font-medium text-ink">
                      {name}
                    </p>
                    <p className="text-xs text-secondary-ink">
                      {c.account_type === "CREDIT" ? "Cartão de crédito" : "Conta bancária"} ·{" "}
                      {c.last_synced_at
                        ? `sincronizada na mão em ${dayLabel(c.last_synced_at)}`
                        : "nunca sincronizada na mão"}
                    </p>
                  </div>
                  <ActionForm action={removeConnectionAction} done="Conta desconectada">
                    <input type="hidden" name="id" value={c.id} />
                    <ConfirmButton
                      confirmText={`Desconectar ${name}? O que já foi importado continua no extrato. Só para de buscar movimentações novas.`}
                      className={btnGhost}
                    >
                      Desconectar
                    </ConfirmButton>
                  </ActionForm>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <Panel className="mt-4 sm:p-6">
        <CardHeader
          title="Como funciona"
          description="A senha do banco nunca passa pelo nosso servidor: quem conecta é o Meu Pluggy, plano grátis da Pluggy."
        />
        <details open={connections.length === 0}>
          <summary className="w-fit cursor-pointer list-none text-[13px] font-medium text-brand-ink hover:text-brand-ink-hover">
            Preparar o primeiro uso
          </summary>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] text-muted">
            <li>
              Entre em{" "}
              <a
                href="https://dashboard.pluggy.ai"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-brand-ink hover:text-brand-ink-hover"
              >
                dashboard.pluggy.ai
              </a>{" "}
              com a conta que gerou o Client ID deste projeto.
            </li>
            <li>
              Abra a aplicação, vá na aba de conectores e ligue o <strong className="font-medium text-ink">MeuPluggy</strong>.
            </li>
          </ol>
        </details>
      </Panel>
    </div>
  );
}
