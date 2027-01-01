-- E-mails automáticos de cada boleto: envio e lembretes.
create table if not exists bank_charge_messages (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid not null references bank_charges(id) on delete cascade,
  -- Código do boleto no banco: se ele for trocado, o novo precisa ser enviado.
  boleto_id text not null,
  kind text not null check (kind in ('boleto', 'before_due', 'overdue_3', 'overdue_7')),
  status text not null check (status in ('sending', 'sent', 'failed')),
  problem text,
  attempts integer not null default 1,
  locked_until timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  -- A linha é gravada ANTES do envio: é ela que impede o mesmo e-mail de sair duas vezes.
  unique (charge_id, boleto_id, kind)
);

-- Sem nenhuma policy: só a service role key (servidor) enxerga a tabela.
alter table bank_charge_messages enable row level security;
