-- Saldo da conta do Santander, digitado por uma pessoa enquanto a conta não é
-- encerrada. Entra só na conferência com o banco. Vale sempre a linha mais nova.
create table if not exists santander_balances (
  id uuid primary key default gen_random_uuid(),
  amount_cents bigint not null check (amount_cents >= 0),
  as_of date not null,
  created_by text,
  created_at timestamptz not null default now()
);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table santander_balances enable row level security;
