-- Ciclos de cobrança excluídos de propósito. Sem isso, ensureCurrentBilling
-- recria na hora (ao abrir a página do cliente) qualquer ciclo entre o 1º
-- vencimento e hoje que estiver faltando — então excluir uma mensalidade
-- atrasada (ou futura já gerada) parecia não fazer nada.
create table if not exists financial_billing_skips (
  client_id uuid not null references financial_clients(id) on delete cascade,
  kind text not null,
  cycle_month text not null check (cycle_month ~ '^\d{4}-\d{2}$'), -- "AAAA-MM", mesmo critério de cycleKey
  created_at timestamptz not null default now(),
  primary key (client_id, kind, cycle_month)
);
