-- Nota fiscal de serviço (NFS-e) emitida pelo sistema.

alter table financial_clients
  -- O nome do cliente aqui é um apelido da unidade; a nota exige o nome que está na Receita.
  add column if not exists legal_name text;

create table if not exists service_invoices (
  id uuid primary key default gen_random_uuid(),
  -- "set null": apagar o cliente ou a cobrança não pode apagar o rastro de uma nota que continua valendo.
  client_id uuid references financial_clients(id) on delete set null,
  billing_id uuid references financial_billings(id) on delete set null,
  -- C0001-202701, e C0001-202701-2 se a primeira foi cancelada e saiu outra.
  reference text not null,
  -- false: ambiente de testes, sem valor fiscal.
  live boolean not null,
  status text not null check (status in ('sending', 'processing', 'authorized', 'rejected', 'canceled')),
  amount_cents bigint not null check (amount_cents >= 0),
  number text,
  access_key text,
  public_url text,
  pdf_url text,
  problem text,
  attempts integer not null default 1,
  locked_until timestamptz,
  issued_at timestamptz,
  canceled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A linha é gravada ANTES do envio: é ela que impede a segunda nota da mesma cobrança.
  unique (reference, live)
);

create index if not exists service_invoices_client_idx on service_invoices (client_id);
create index if not exists service_invoices_billing_idx on service_invoices (billing_id);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table service_invoices enable row level security;
