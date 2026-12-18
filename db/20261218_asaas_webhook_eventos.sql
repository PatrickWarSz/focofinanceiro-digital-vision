-- Pacote C — idempotência do webhook do Asaas (PROPOSTA: só use junto com
-- supabase/propostas/asaas-webhook/). Idempotente: pode rodar mais de uma vez.
--
-- ATENÇÃO antes de rodar: este banco (projeto "Vexo Project") é compartilhado com outros
-- produtos da Vexo. Esta migração só CRIA uma tabela nova e não altera nenhuma existente.
-- Confira antes: select to_regclass('public.asaas_webhook_eventos');  -- deve dar NULL na 1ª vez.

create table if not exists public.asaas_webhook_eventos (
  chave       text primary key,
  evento      text not null,
  recebido_em timestamptz not null default now()
);

create index if not exists asaas_webhook_eventos_recebido_em_idx
  on public.asaas_webhook_eventos (recebido_em);

-- Só a service_role (a Edge Function) acessa: RLS ligada, sem nenhuma policy, e sem grants.
alter table public.asaas_webhook_eventos enable row level security;
revoke all on table public.asaas_webhook_eventos from anon, authenticated;

comment on table public.asaas_webhook_eventos is
  'Eventos do webhook do Asaas já processados (idempotência). Limpeza sugerida: apagar com mais de 90 dias.';
