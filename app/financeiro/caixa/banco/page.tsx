import { findMatchesForPendingTransactions, listPendingBankTransactions, type BankTransactionRow } from "@/lib/bank-transactions";
import { listCategories, listSuppliers } from "@/lib/payables";
import type { CashMovementRow } from "@/lib/cash";
import { ConfigError, EmptyState, PageHeader } from "@/components/financeiro/ui";
import { BankTransactionCard } from "./BankTransactionCard";

export const dynamic = "force-dynamic";

export default async function BankTransactionsPage() {
  let pending: BankTransactionRow[] = [];
  let matchesByTx: Record<string, CashMovementRow[]> = {};
  let suppliers: string[] = [];
  let categories: string[] = [];
  let configError: string | null = null;

  try {
    const [tx, s, c] = await Promise.all([
      listPendingBankTransactions(),
      listSuppliers().catch(() => []),
      listCategories().catch(() => []),
    ]);
    pending = tx;
    suppliers = s.map((x) => x.name);
    categories = c.map((x) => x.name);

    matchesByTx = await findMatchesForPendingTransactions(tx);
  } catch (err) {
    configError = err instanceof Error ? err.message : "Erro ao carregar o extrato bancário.";
  }

  if (configError) {
    return (
      <>
        <PageHeader back={{ href: "/financeiro/caixa", label: "Voltar para o Caixa" }} title="Movimentações antigas do banco" />
        <ConfigError message={`${configError} Rode a migração 011_bank_transactions.sql no SQL Editor do Supabase.`} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        back={{ href: "/financeiro/caixa", label: "Voltar para o Caixa" }}
        title="Movimentações antigas do banco"
        subtitle={`${pending.length} ${pending.length === 1 ? "movimentação" : "movimentações"} do Santander e do C6, até novembro de 2026, para lançar, conciliar ou ignorar.`}
      />

      {pending.length === 0 ? (
        <EmptyState
          title="Nada pendente"
          description="Todas as movimentações antigas do Santander e do C6 já foram tratadas."
        />
      ) : (
        <div className="rounded-3xl bg-card shadow-card overflow-hidden">
          {pending.map((tx) => (
            <BankTransactionCard
              key={tx.id}
              tx={tx}
              matches={matchesByTx[tx.id] ?? []}
              suppliers={suppliers}
              categories={categories}
            />
          ))}
        </div>
      )}
    </>
  );
}
