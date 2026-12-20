-- ============================================================================
-- Pacote D, parte 2: transferência entre contas próprias
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts
-- 20261215 a 20261217 (e do 20261219). Pode rodar de novo sem problema.
--
-- ANTES DE RODAR, confira:
--   select to_regclass('public.finan_transferencias');          -- deve ser NULL na 1ª vez
--   select proname from pg_proc where proname = 'get_my_workspace_id'; -- deve existir
--
-- Este script só CRIA uma tabela nova e funções novas. Nenhuma tabela nem dado existente
-- é alterado, e finan_transacoes NÃO é tocada: a transferência é neutra por construção
-- (não entra em entradas, saídas, donut, saldo do mês nem fatura, porque nenhum desses
-- cálculos lê esta tabela).
-- ============================================================================

create table if not exists public.finan_transferencias (
  id uuid primary key default gen_random_uuid(),
  -- A tela não envia workspace_id: o banco preenche com o do usuário logado (igual às outras tabelas).
  workspace_id uuid not null default public.get_my_workspace_id(),
  data date not null,
  valor numeric not null check (valor > 0 and valor < 1000000000),
  conta_origem text not null check (length(btrim(conta_origem)) between 1 and 60),
  conta_destino text not null check (length(btrim(conta_destino)) between 1 and 60),
  descricao text check (descricao is null or length(descricao) <= 160),
  observacao text check (observacao is null or length(observacao) <= 500),
  origem text not null default 'manual',
  idempotency_key text,
  criado_em timestamptz not null default now(),
  constraint finan_transferencias_contas_distintas_ck
    check (lower(btrim(conta_origem)) <> lower(btrim(conta_destino)))
);

create index if not exists finan_transferencias_ws_data_idx
  on public.finan_transferencias (workspace_id, data);
create unique index if not exists finan_transferencias_idem_uidx
  on public.finan_transferencias (workspace_id, idempotency_key)
  where idempotency_key is not null;

alter table public.finan_transferencias enable row level security;

-- Leitura/escrita pelo app (usuário logado), igual às outras tabelas finan_*.
grant select, insert, update, delete on public.finan_transferencias to authenticated;
grant all on public.finan_transferencias to service_role;
revoke all on public.finan_transferencias from anon;

drop policy if exists "transferencias_select" on public.finan_transferencias;
create policy "transferencias_select" on public.finan_transferencias
  for select to authenticated using (workspace_id = get_my_workspace_id());
drop policy if exists "transferencias_insert" on public.finan_transferencias;
create policy "transferencias_insert" on public.finan_transferencias
  for insert to authenticated with check (workspace_id = get_my_workspace_id());
drop policy if exists "transferencias_update" on public.finan_transferencias;
create policy "transferencias_update" on public.finan_transferencias
  for update to authenticated
  using (workspace_id = get_my_workspace_id()) with check (workspace_id = get_my_workspace_id());
drop policy if exists "transferencias_delete" on public.finan_transferencias;
create policy "transferencias_delete" on public.finan_transferencias
  for delete to authenticated using (workspace_id = get_my_workspace_id());

-- ----------------------------------------------------------------------------
-- API de agentes
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_transferencia(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_valor numeric;
  v_origem text := btrim(regexp_replace(coalesce(p_dados->>'conta_origem', ''), '\s+', ' ', 'g'));
  v_destino text := btrim(regexp_replace(coalesce(p_dados->>'conta_destino', ''), '\s+', ' ', 'g'));
  v_desc text := nullif(btrim(coalesce(p_dados->>'descricao', '')), '');
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_data date;
  v_row public.finan_transferencias;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_avisos jsonb := '[]'::jsonb;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  begin
    v_valor := (p_dados->>'valor')::numeric;
  exception when others then
    v_valor := null;
  end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  v_valor := round(v_valor, 2);
  if v_valor <= 0 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;

  if v_origem = '' or length(v_origem) > 60 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'conta_origem_invalida',
      'conta_origem é obrigatória (até 60 caracteres). Exemplo: "Asaas".', v_idem);
  end if;
  if v_destino = '' or length(v_destino) > 60 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'conta_destino_invalida',
      'conta_destino é obrigatória (até 60 caracteres). Exemplo: "Itaú".', v_idem);
  end if;
  if public.finan_agent__norm(v_origem) = public.finan_agent__norm(v_destino) then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'contas_iguais',
      'Origem e destino são a mesma conta. Uma transferência precisa de duas contas diferentes.', v_idem);
  end if;
  if v_desc is not null and length(v_desc) > 160 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'descricao_invalida', 'descricao deve ter até 160 caracteres', v_idem);
  end if;
  if v_obs is not null and length(v_obs) > 500 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'observacao_invalida', 'observacao deve ter até 500 caracteres', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres', null);
  end if;

  begin
    v_data := coalesce(nullif(p_dados->>'data', '')::date, v_hoje);
  exception when others then
    v_data := null;
  end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'data_invalida',
      'data deve ser uma data válida no formato AAAA-MM-DD', v_idem);
  end if;
  if v_data > v_hoje then
    v_avisos := v_avisos || to_jsonb('data_futura'::text);
  end if;

  if v_idem is not null then
    select * into v_row from public.finan_transferencias where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_row.valor is distinct from v_valor or v_row.data is distinct from v_data
         or public.finan_agent__norm(v_row.conta_origem) is distinct from public.finan_agent__norm(v_origem)
         or public.finan_agent__norm(v_row.conta_destino) is distinct from public.finan_agent__norm(v_destino) then
        return public.finan_agent__erro(ws, k.id, 'criar_transferencia', 'idempotency_key_reutilizada',
          'Esta idempotency_key já foi usada com outros dados', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, 'criar_transferencia', 'ok', 'repetido',
        jsonb_build_object('transferencia_id', v_row.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'transferencia', to_jsonb(v_row) - 'workspace_id', 'avisos', v_avisos);
    end if;
  end if;

  insert into public.finan_transferencias
    (workspace_id, data, valor, conta_origem, conta_destino, descricao, observacao, origem, idempotency_key)
  values (ws, v_data, v_valor, v_origem, v_destino, v_desc, v_obs, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_row;

  if not found then
    select * into v_row from public.finan_transferencias where workspace_id = ws and idempotency_key = v_idem;
    perform public.finan_agent__audit(ws, k.id, 'criar_transferencia', 'ok', 'repetido',
      jsonb_build_object('transferencia_id', v_row.id), v_idem);
    return jsonb_build_object('ok', true, 'criado', false, 'transferencia', to_jsonb(v_row) - 'workspace_id', 'avisos', v_avisos);
  end if;

  perform public.finan_agent__audit(ws, k.id, 'criar_transferencia', 'ok', null,
    jsonb_build_object('transferencia_id', v_row.id, 'valor', v_valor, 'de', v_origem, 'para', v_destino), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'transferencia', to_jsonb(v_row) - 'workspace_id', 'avisos', v_avisos);
end;
$$;

create or replace function public.finan_agent_apagar_transferencia(p_key text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_row public.finan_transferencias;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  delete from public.finan_transferencias where id = p_id and workspace_id = ws returning * into v_row;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'apagar_transferencia', 'transferencia_nao_encontrada',
      'Transferência não encontrada neste workspace.');
  end if;
  perform public.finan_agent__audit(ws, k.id, 'apagar_transferencia', 'ok', null,
    jsonb_build_object('transferencia_id', p_id, 'valor', v_row.valor));
  return jsonb_build_object('ok', true, 'apagada', true, 'transferencia', to_jsonb(v_row) - 'workspace_id');
end;
$$;

-- Transferências de um ano (a API usa no GET /mes e a tela via tabela).
create or replace function public.finan_agent_transferencias(p_key text, p_ano int)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
begin
  k := public.finan_agent__auth(p_key, 'read');
  ws := k.workspace_id;
  if p_ano is null or p_ano < 2000 or p_ano > 2100 then
    raise exception 'ano_invalido' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) - 'workspace_id' - 'idempotency_key' order by t.data, t.criado_em)
    from public.finan_transferencias t
    where t.workspace_id = ws and t.data >= make_date(p_ano, 1, 1) and t.data < make_date(p_ano + 1, 1, 1)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.finan_agent_criar_transferencia(text, jsonb) from public;
revoke all on function public.finan_agent_apagar_transferencia(text, uuid) from public;
revoke all on function public.finan_agent_transferencias(text, int) from public;
grant execute on function public.finan_agent_criar_transferencia(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_apagar_transferencia(text, uuid) to anon, authenticated;
grant execute on function public.finan_agent_transferencias(text, int) to anon, authenticated;
