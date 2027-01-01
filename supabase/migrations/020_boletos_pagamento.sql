-- Pagamento dos boletos: o que o banco confirmou e os avisos (webhooks) recebidos.

alter table bank_charges
  add column if not exists received_cents bigint check (received_cents >= 0),
  add column if not exists received_via text check (received_via in ('boleto', 'pix')),
  add column if not exists received_on date,
  -- Preenchido quando a baixa termina. Enquanto for nulo, a conferência diária
  -- volta à cobrança; depois disso, nenhum aviso repetido mexe nela de novo.
  add column if not exists settled_at timestamptz;

create index if not exists bank_charges_billing_idx on bank_charges (billing_id);

-- O aviso é gravado antes de ser processado e nunca vale como prova de
-- pagamento: a baixa só acontece depois de consultar o banco.
create table if not exists bank_charge_events (
  id uuid primary key default gen_random_uuid(),
  -- Cobrança + situação + horário: o mesmo aviso reenviado cai na mesma linha.
  event_key text not null unique,
  provider_id text not null,
  status text,
  payload jsonb not null,
  result text,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table bank_charge_events enable row level security;
