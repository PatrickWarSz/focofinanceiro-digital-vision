-- Esquema MÍNIMO só para testar as funções de agente num Postgres local (NÃO rode no Supabase).
-- As tabelas reais não estão no repositório; aqui ficam só as colunas que as funções usam.
-- Uso (Postgres 14+): ver db/testes/README.md
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  status_assinatura text, data_vencimento timestamptz, modulos_ativos jsonb
);
create table if not exists public.usuarios (id uuid primary key, workspace_id uuid, tipo text);
create table if not exists public.finan_categorias (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  nome text not null, grupo text not null, ativo boolean not null default true,
  cor text, criado_em timestamptz not null default now()
);
create table if not exists public.finan_cartoes (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  nome text not null, ativo boolean not null default true, criado_em timestamptz not null default now()
);
create table if not exists public.finan_transacoes (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  data date not null, tipo text not null, categoria_id uuid, descricao text, valor numeric not null,
  forma_pagamento text, card_id uuid, prox_mes boolean default false,
  criado_em timestamptz not null default now()
);
create table if not exists public.finan_dividas_lancamentos (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null
);
create table if not exists public.finan_recorrencias (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  categoria_id uuid, ativo boolean default true, tipo text, descricao text, valor numeric,
  criado_em timestamptz not null default now()
);
create table if not exists public.finan_estimativas (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  ano int not null, mes int not null, grupo text not null, categoria_id uuid not null, estimado numeric not null default 0,
  unique (workspace_id, ano, mes, grupo, categoria_id)
);
create table if not exists public.finan_snowball_debts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  nome text, valor_atual numeric, ativo boolean default true, pagamentos jsonb
);
create table if not exists public.finan_metas (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  nome text, alvo numeric, guardado numeric, ativo boolean default true
);
create or replace function public.get_my_workspace_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.ws', true), '')::uuid
$$;

-- Pacote E: colunas e tabelas de saldo inicial, cartões e faturas (só o que as funções usam)
alter table public.finan_cartoes add column if not exists dia_fechamento int;
alter table public.finan_cartoes add column if not exists dia_vencimento int;
alter table public.finan_cartoes add column if not exists limite numeric;
create table if not exists public.finan_mes_notas (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  ano int not null, mes int not null, notas text, saldo_inicial numeric,
  unique (workspace_id, ano, mes)
);
create table if not exists public.finan_faturas_cartao (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  card_id uuid not null, ano int not null, mes int not null, valor_pago numeric not null default 0,
  unique (card_id, ano, mes)
);
create table if not exists public.finan_cartao_fatura_inicial (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
  card_id uuid not null, ano int not null, mes int not null, valor numeric not null default 0,
  unique (card_id, ano, mes)
);

create or replace function public.workspace_has_modulo(p text) returns boolean language sql stable as $$ select true $$;
