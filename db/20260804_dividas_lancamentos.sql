-- ============================================================================
-- Bola de Neve — livro-razão de dívidas (dados imutáveis)
-- Rode este script UMA VEZ no SQL Editor do Supabase.
--
-- Antes: cada dívida guardava um JSONB `pagamentos` ("2026-03" -> 1200), um
-- valor por mês, sobrescrito a cada clique, e o clique NÃO gerava transação
-- financeira nenhuma (o dinheiro sumia do fluxo de caixa do mês).
--
-- Agora: todo movimento da dívida é um lançamento (pagamento, aumento por
-- juros/atraso, redução por acordo). `valor_atual` vira cache derivado.
-- ============================================================================

create table if not exists public.finan_dividas_lancamentos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default get_my_workspace_id(),
  divida_id uuid not null references public.finan_snowball_debts(id) on delete cascade,
  tipo text not null check (tipo in ('pagamento', 'ajuste_aumento', 'ajuste_reducao')),
  valor numeric not null check (valor > 0),
  valor_esperado numeric,
  data_lancamento date not null default current_date,
  observacao text,
  transacao_id uuid references public.finan_transacoes(id) on delete set null,
  origem text not null default 'app',
  criado_em timestamptz not null default now()
);

create index if not exists finan_dividas_lancamentos_divida_idx
  on public.finan_dividas_lancamentos (divida_id, data_lancamento);
create index if not exists finan_dividas_lancamentos_transacao_idx
  on public.finan_dividas_lancamentos (transacao_id);

grant select, insert, update, delete on public.finan_dividas_lancamentos to authenticated;
grant all on public.finan_dividas_lancamentos to service_role;

alter table public.finan_dividas_lancamentos enable row level security;

drop policy if exists "lancamentos_divida_select" on public.finan_dividas_lancamentos;
create policy "lancamentos_divida_select" on public.finan_dividas_lancamentos
  for select to authenticated
  using (workspace_id = get_my_workspace_id());

drop policy if exists "lancamentos_divida_insert" on public.finan_dividas_lancamentos;
create policy "lancamentos_divida_insert" on public.finan_dividas_lancamentos
  for insert to authenticated
  with check (workspace_id = get_my_workspace_id());

drop policy if exists "lancamentos_divida_update" on public.finan_dividas_lancamentos;
create policy "lancamentos_divida_update" on public.finan_dividas_lancamentos
  for update to authenticated
  using (workspace_id = get_my_workspace_id())
  with check (workspace_id = get_my_workspace_id());

drop policy if exists "lancamentos_divida_delete" on public.finan_dividas_lancamentos;
create policy "lancamentos_divida_delete" on public.finan_dividas_lancamentos
  for delete to authenticated
  using (workspace_id = get_my_workspace_id());

-- ============================================================================
-- Recalcula o cache valor_atual a partir dos lançamentos
-- ============================================================================
create or replace function public.finan_recalc_divida(p_divida_id uuid)
returns numeric
language plpgsql
as $$
declare
  v_inicial numeric;
  v_delta numeric;
  v_atual numeric;
begin
  select valor_inicial into v_inicial
  from public.finan_snowball_debts where id = p_divida_id;
  if v_inicial is null then return null; end if;

  select coalesce(sum(
    case tipo
      when 'pagamento' then -valor
      when 'ajuste_reducao' then -valor
      when 'ajuste_aumento' then valor
    end), 0)
  into v_delta
  from public.finan_dividas_lancamentos
  where divida_id = p_divida_id;

  v_atual := greatest(0, v_inicial + v_delta);

  update public.finan_snowball_debts
  set valor_atual = v_atual
  where id = p_divida_id;

  return v_atual;
end;
$$;

grant execute on function public.finan_recalc_divida(uuid) to authenticated, service_role;

-- ============================================================================
-- Registra um lançamento (e, quando for pagamento novo, a transação real)
-- ============================================================================
create or replace function public.finan_registrar_lancamento_divida(
  p_divida_id uuid,
  p_tipo text,
  p_valor numeric,
  p_data date default current_date,
  p_observacao text default null,
  p_valor_esperado numeric default null,
  p_transacao_id uuid default null,
  p_categoria_id uuid default null,
  p_forma_pagamento text default 'Pix',
  p_descricao text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_transacao_id uuid := p_transacao_id;
  v_nome text;
  v_row public.finan_dividas_lancamentos%rowtype;
begin
  if p_valor is null or p_valor <= 0 then
    raise exception 'Valor do lançamento deve ser maior que zero';
  end if;

  select nome into v_nome from public.finan_snowball_debts where id = p_divida_id;
  if v_nome is null then
    raise exception 'Dívida não encontrada';
  end if;

  -- Pagamento sem transação vinculada e com categoria informada:
  -- cria a saída real, para o dinheiro aparecer no fluxo de caixa do mês.
  if p_tipo = 'pagamento' and v_transacao_id is null and p_categoria_id is not null then
    insert into public.finan_transacoes (data, tipo, categoria_id, descricao, valor, forma_pagamento)
    values (
      p_data, 'saida', p_categoria_id,
      coalesce(nullif(p_descricao, ''), 'Pagamento — ' || v_nome),
      p_valor, coalesce(p_forma_pagamento, 'Pix')
    )
    returning id into v_transacao_id;
  end if;

  insert into public.finan_dividas_lancamentos
    (divida_id, tipo, valor, valor_esperado, data_lancamento, observacao, transacao_id)
  values
    (p_divida_id, p_tipo, p_valor, p_valor_esperado, coalesce(p_data, current_date),
     nullif(p_observacao, ''), v_transacao_id)
  returning * into v_row;

  return jsonb_build_object(
    'lancamento', to_jsonb(v_row),
    'valor_atual', public.finan_recalc_divida(p_divida_id)
  );
end;
$$;

grant execute on function public.finan_registrar_lancamento_divida(
  uuid, text, numeric, date, text, numeric, uuid, uuid, text, text
) to authenticated, service_role;

-- ============================================================================
-- Remove lançamento (por id ou pela transação de origem) e recalcula
-- ============================================================================
create or replace function public.finan_remover_lancamento_divida(
  p_lancamento_id uuid default null,
  p_transacao_id uuid default null,
  p_apagar_transacao boolean default true
)
returns jsonb
language plpgsql
as $$
declare
  v_divida_id uuid;
  v_transacoes uuid[];
begin
  select array_agg(distinct l.transacao_id) filter (where l.transacao_id is not null),
         min(l.divida_id)
  into v_transacoes, v_divida_id
  from public.finan_dividas_lancamentos l
  where (p_lancamento_id is not null and l.id = p_lancamento_id)
     or (p_transacao_id is not null and l.transacao_id = p_transacao_id);

  if v_divida_id is null then
    return jsonb_build_object('valor_atual', null);
  end if;

  delete from public.finan_dividas_lancamentos l
  where (p_lancamento_id is not null and l.id = p_lancamento_id)
     or (p_transacao_id is not null and l.transacao_id = p_transacao_id);

  -- Quando o usuário apaga o lançamento pela tela da dívida, a saída no extrato
  -- some junto. Quando quem sumiu foi a transação, ela já foi apagada antes.
  if p_apagar_transacao and p_transacao_id is null and v_transacoes is not null then
    delete from public.finan_transacoes where id = any(v_transacoes);
  end if;

  return jsonb_build_object('valor_atual', public.finan_recalc_divida(v_divida_id));
end;
$$;

grant execute on function public.finan_remover_lancamento_divida(uuid, uuid, boolean)
  to authenticated, service_role;

-- ============================================================================
-- Migração do histórico antigo (JSONB `pagamentos`) → lançamentos
-- Roda uma única vez: só insere onde ainda não existe lançamento migrado.
-- ============================================================================
insert into public.finan_dividas_lancamentos
  (workspace_id, divida_id, tipo, valor, valor_esperado, data_lancamento, observacao, origem)
select
  d.workspace_id,
  d.id,
  'pagamento',
  (p.value)::numeric,
  case when d.prazo_meses > 0 then d.valor_inicial / d.prazo_meses else nullif(d.min_mensal, 0) end,
  to_date(p.key || '-01', 'YYYY-MM-DD'),
  'Migrado do histórico anterior',
  'migracao'
from public.finan_snowball_debts d
cross join lateral jsonb_each_text(coalesce(d.pagamentos, '{}'::jsonb)) as p(key, value)
where (p.value)::numeric > 0
  and not exists (
    select 1 from public.finan_dividas_lancamentos l
    where l.divida_id = d.id and l.origem = 'migracao'
  );

-- Realinha o cache de todas as dívidas que já têm lançamentos.
do $$
declare r record;
begin
  for r in select distinct divida_id from public.finan_dividas_lancamentos loop
    perform public.finan_recalc_divida(r.divida_id);
  end loop;
end $$;
