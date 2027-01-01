-- Token de acesso do Banco Inter, compartilhado entre as instâncias do site
-- (o Inter só aceita 5 pedidos de token por minuto). Guardado criptografado —
-- ver lib/inter/token-store.ts.
create table if not exists inter_tokens (
  cache_key text primary key,
  token_encrypted text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table inter_tokens enable row level security;
