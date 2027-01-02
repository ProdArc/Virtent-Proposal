-- Valor investido no Inter, informado por uma pessoa. A API do banco não diz
-- quanto está aplicado: o sistema soma aplicações e resgates do extrato, e este
-- valor é o ponto de partida da soma. Vale sempre a linha mais nova.
create table if not exists bank_investment_marks (
  id uuid primary key default gen_random_uuid(),
  amount_cents bigint not null check (amount_cents >= 0),
  as_of date not null,
  -- O que o extrato do dia já mostrava ao salvar: está dentro do valor informado e não pode somar de novo.
  day_net_cents bigint not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table bank_investment_marks enable row level security;
