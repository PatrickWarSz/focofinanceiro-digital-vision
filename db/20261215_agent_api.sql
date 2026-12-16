-- ============================================================================
-- API para agentes de IA — etapa 1 (chave de API, categorias, mês, lançamento)
-- Rode este script UMA VEZ no SQL Editor do Supabase.
--
-- ANTES DE RODAR, confira que as tabelas abaixo têm a coluna workspace_id
-- (o app depende de RLS, então o repositório não mostra isso). Deve listar
-- 12 linhas ou mais — se faltar alguma tabela, me avise antes de continuar:
--
--   select table_name from information_schema.columns
--   where table_schema = 'public' and column_name = 'workspace_id'
--     and table_name in (
--       'finan_categorias','finan_cartoes','finan_cartao_fatura_inicial',
--       'finan_estimativas','finan_transacoes','finan_faturas_cartao',
--       'finan_contribuicoes','finan_recorrencias','finan_metas',
--       'finan_snowball_debts','finan_dividas_lancamentos','finan_mes_notas')
--   order by 1;
--
-- Segurança — como este desenho isola os dados:
--  * O servidor da API NÃO usa a service_role. Ele só tem a chave anon (a mesma
--    do app) e chama as funções abaixo, que são SECURITY DEFINER.
--  * Cada função recebe a chave do agente, descobre o workspace_id dela e só
--    toca linhas daquele workspace, sempre filtrando explicitamente.
--  * As tabelas de chaves e de auditoria ficam sem nenhum grant para
--    anon/authenticated: só as funções as enxergam.
--  * A chave é guardada apenas como hash SHA-256; o texto da chave aparece uma
--    única vez, na criação.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Colunas novas em finan_transacoes (compatíveis com o app atual)
-- ----------------------------------------------------------------------------
alter table public.finan_transacoes
  add column if not exists observacao text,
  add column if not exists origem text not null default 'manual',
  add column if not exists idempotency_key text;

create unique index if not exists finan_transacoes_idem_uidx
  on public.finan_transacoes (workspace_id, idempotency_key)
  where idempotency_key is not null;

-- ----------------------------------------------------------------------------
-- 2. Chaves de API e log de auditoria
-- ----------------------------------------------------------------------------
create table if not exists public.finan_agent_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  nome text not null,
  prefixo text not null,
  key_hash text not null unique,
  escopos text[] not null default array['read'],
  criado_em timestamptz not null default now(),
  ultimo_uso_em timestamptz,
  revogada_em timestamptz,
  constraint finan_agent_keys_escopos_ck check (escopos <@ array['read','write'])
);

create index if not exists finan_agent_keys_ws_idx on public.finan_agent_keys (workspace_id);

create table if not exists public.finan_agent_audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null,
  key_id uuid,
  operacao text not null,
  status text not null check (status in ('ok', 'erro')),
  codigo text,
  detalhe jsonb,
  idempotency_key text,
  criado_em timestamptz not null default now()
);

create index if not exists finan_agent_audit_ws_idx
  on public.finan_agent_audit (workspace_id, criado_em desc);

alter table public.finan_agent_keys enable row level security;
alter table public.finan_agent_audit enable row level security;
revoke all on public.finan_agent_keys from anon, authenticated;
revoke all on public.finan_agent_audit from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Funções internas (nunca expostas a anon/authenticated)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent__auth(p_key text, p_escopo text default null)
returns public.finan_agent_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.finan_agent_keys;
begin
  if p_key is null or length(p_key) < 20 or length(p_key) > 200 then
    raise exception 'chave_invalida' using errcode = '28000';
  end if;

  select * into v
  from public.finan_agent_keys
  where key_hash = encode(sha256(convert_to(p_key, 'utf8')), 'hex');

  if not found or v.revogada_em is not null then
    raise exception 'chave_invalida' using errcode = '28000';
  end if;

  if p_escopo is not null and not (p_escopo = any (v.escopos)) then
    raise exception 'escopo_insuficiente' using errcode = '42501';
  end if;

  update public.finan_agent_keys set ultimo_uso_em = now() where id = v.id;
  return v;
end;
$$;

create or replace function public.finan_agent__audit(
  p_ws uuid, p_key uuid, p_op text, p_status text,
  p_codigo text default null, p_detalhe jsonb default null, p_idem text default null
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.finan_agent_audit
    (workspace_id, key_id, operacao, status, codigo, detalhe, idempotency_key)
  values (p_ws, p_key, p_op, p_status, p_codigo, p_detalhe, p_idem);
$$;

create or replace function public.finan_agent__erro(
  p_ws uuid, p_key uuid, p_op text, p_codigo text, p_msg text,
  p_idem text default null, p_extra jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.finan_agent__audit(p_ws, p_key, p_op, 'erro', p_codigo,
    jsonb_build_object('mensagem', p_msg), p_idem);
  return jsonb_build_object('ok', false, 'codigo', p_codigo, 'mensagem', p_msg) || p_extra;
end;
$$;

revoke all on function public.finan_agent__auth(text, text) from public, anon, authenticated;
revoke all on function public.finan_agent__audit(uuid, uuid, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.finan_agent__erro(uuid, uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Administração de chaves (só service_role / SQL Editor — não expor ao app)
--    A tela de Integrações (etapa 4) vai ganhar versões para o usuário logado.
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_chave(
  p_workspace_id uuid,
  p_nome text,
  p_escopos text[] default array['read', 'write']
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_chave text;
  v_id uuid;
begin
  if p_workspace_id is null or nullif(btrim(p_nome), '') is null then
    raise exception 'workspace e nome são obrigatórios';
  end if;
  if not exists (select 1 from public.workspaces where id = p_workspace_id) then
    raise exception 'workspace não encontrado';
  end if;

  v_chave := 'ffk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.finan_agent_keys (workspace_id, nome, prefixo, key_hash, escopos)
  values (
    p_workspace_id, btrim(p_nome), left(v_chave, 12),
    encode(sha256(convert_to(v_chave, 'utf8')), 'hex'), p_escopos
  )
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id, 'chave', v_chave, 'prefixo', left(v_chave, 12), 'escopos', p_escopos,
    'aviso', 'Guarde a chave agora: ela não pode ser exibida de novo.'
  );
end;
$$;

create or replace function public.finan_agent_revogar_chave(p_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.finan_agent_keys
  set revogada_em = coalesce(revogada_em, now())
  where id = p_id;
$$;

revoke all on function public.finan_agent_criar_chave(uuid, text, text[]) from public, anon, authenticated;
revoke all on function public.finan_agent_revogar_chave(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Funções que a API chama (anon + chave do agente)
-- ----------------------------------------------------------------------------

-- Quem sou eu: dados da chave e do workspace.
create or replace function public.finan_agent_me(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  w jsonb;
begin
  k := public.finan_agent__auth(p_key, null);
  select jsonb_build_object(
    'id', id, 'status_assinatura', status_assinatura, 'plano_atual', plano_atual,
    'data_vencimento', data_vencimento, 'modulos_ativos', modulos_ativos
  ) into w from public.workspaces where id = k.workspace_id;

  perform public.finan_agent__audit(k.workspace_id, k.id, 'me', 'ok');
  return jsonb_build_object(
    'chave', jsonb_build_object(
      'id', k.id, 'nome', k.nome, 'prefixo', k.prefixo, 'escopos', k.escopos,
      'criado_em', k.criado_em
    ),
    'workspace', coalesce(w, '{}'::jsonb)
  );
end;
$$;

-- Categorias e cartões ativos do workspace.
create or replace function public.finan_agent_referencias(p_key text)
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
  perform public.finan_agent__audit(ws, k.id, 'referencias', 'ok');
  return jsonb_build_object(
    'categorias', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'grupo', c.grupo) order by c.criado_em)
      from public.finan_categorias c where c.workspace_id = ws and c.ativo
    ), '[]'::jsonb),
    'cartoes', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) order by c.criado_em)
      from public.finan_cartoes c where c.workspace_id = ws and c.ativo
    ), '[]'::jsonb)
  );
end;
$$;

-- Estado de um ano, no mesmo formato que o app carrega (loadFinanceState).
create or replace function public.finan_agent_snapshot(p_key text, p_ano int)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
begin
  if p_ano is null or p_ano < 2000 or p_ano > 2100 then
    raise exception 'ano_invalido' using errcode = '22023';
  end if;
  k := public.finan_agent__auth(p_key, 'read');
  ws := k.workspace_id;
  perform public.finan_agent__audit(ws, k.id, 'snapshot', 'ok', null, jsonb_build_object('ano', p_ano));

  return jsonb_build_object(
    'categorias', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em)
      from public.finan_categorias t where t.workspace_id = ws and t.ativo), '[]'::jsonb),
    'cartoes', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em)
      from public.finan_cartoes t where t.workspace_id = ws and t.ativo), '[]'::jsonb),
    'fatura_inicial', coalesce((select jsonb_agg(to_jsonb(t))
      from public.finan_cartao_fatura_inicial t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb),
    'estimativas', coalesce((select jsonb_agg(to_jsonb(t))
      from public.finan_estimativas t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb),
    'transacoes', coalesce((select jsonb_agg(to_jsonb(t) order by t.data desc)
      from public.finan_transacoes t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb),
    'faturas', coalesce((select jsonb_agg(to_jsonb(t))
      from public.finan_faturas_cartao t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb),
    'contribuicoes', coalesce((select jsonb_agg(to_jsonb(t))
      from public.finan_contribuicoes t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb),
    'recorrencias', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em)
      from public.finan_recorrencias t where t.workspace_id = ws), '[]'::jsonb),
    'metas', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em)
      from public.finan_metas t where t.workspace_id = ws and t.ativo), '[]'::jsonb),
    'snowball', coalesce((select jsonb_agg(to_jsonb(t) order by t.criado_em)
      from public.finan_snowball_debts t where t.workspace_id = ws and t.ativo), '[]'::jsonb),
    'dividas_lancamentos', coalesce((select jsonb_agg(to_jsonb(t) order by t.data_lancamento)
      from public.finan_dividas_lancamentos t where t.workspace_id = ws), '[]'::jsonb),
    'notas', coalesce((select jsonb_agg(to_jsonb(t))
      from public.finan_mes_notas t where t.workspace_id = ws and t.ano = p_ano), '[]'::jsonb)
  );
end;
$$;

-- Cria um lançamento (idempotente). Erros de regra voltam como {ok:false,...}.
create or replace function public.finan_agent_criar_lancamento(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_tipo text := lower(btrim(coalesce(p_dados->>'tipo', '')));
  v_valor numeric;
  v_desc text := btrim(coalesce(p_dados->>'descricao', ''));
  v_data date;
  v_forma text := btrim(coalesce(p_dados->>'forma_pagamento', ''));
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_cat_id uuid;
  v_cat_grupo text;
  v_card_id uuid;
  v_row public.finan_transacoes;
  v_dups jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  if v_tipo not in ('entrada', 'saida') then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'tipo_invalido', 'tipo deve ser entrada ou saida', v_idem);
  end if;

  begin
    v_valor := (p_dados->>'valor')::numeric;
  exception when others then
    v_valor := null;
  end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  v_valor := round(v_valor, 2);
  if v_valor <= 0 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;

  if v_desc = '' or length(v_desc) > 160 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'descricao_invalida', 'descricao é obrigatória (até 160 caracteres)', v_idem);
  end if;
  if v_forma = '' or length(v_forma) > 60 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'forma_pagamento_invalida', 'forma_pagamento é obrigatória', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres', null);
  end if;
  if v_obs is not null and length(v_obs) > 500 then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'observacao_invalida', 'observacao deve ter até 500 caracteres', v_idem);
  end if;

  begin
    v_data := coalesce(nullif(p_dados->>'data', '')::date, v_hoje);
  exception when others then
    v_data := null;
  end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'data_invalida', 'data deve ser uma data válida no formato AAAA-MM-DD', v_idem);
  end if;
  if v_data > v_hoje then
    v_avisos := v_avisos || to_jsonb('data_futura'::text);
  end if;

  -- Categoria: precisa existir neste workspace, estar ativa e combinar com o tipo.
  begin
    v_cat_id := (p_dados->>'categoria_id')::uuid;
  exception when others then
    v_cat_id := null;
  end;
  select c.grupo into v_cat_grupo
  from public.finan_categorias c
  where c.id = v_cat_id and c.workspace_id = ws and c.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'categoria_nao_encontrada', 'categoria_id não existe neste workspace', v_idem);
  end if;
  if v_cat_grupo = 'pagamento' then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'categoria_e_forma_de_pagamento',
      'Forma de pagamento não é categoria: use a categoria do que foi comprado e informe a forma em forma_pagamento', v_idem);
  end if;
  if (v_tipo = 'entrada' and v_cat_grupo <> 'entrada')
     or (v_tipo = 'saida' and v_cat_grupo not in ('essencial', 'nao_essencial')) then
    return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'categoria_incompativel',
      'A categoria não combina com o tipo do lançamento (entrada usa categorias de entrada; saída usa essenciais ou não essenciais)', v_idem);
  end if;

  if nullif(p_dados->>'cartao_id', '') is not null then
    begin
      v_card_id := (p_dados->>'cartao_id')::uuid;
    exception when others then
      v_card_id := null;
    end;
    if v_card_id is null or not exists (
      select 1 from public.finan_cartoes c where c.id = v_card_id and c.workspace_id = ws and c.ativo
    ) then
      return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'cartao_nao_encontrado', 'cartao_id não existe neste workspace', v_idem);
    end if;
  end if;

  -- Idempotência: mesma chave + mesmo conteúdo devolve o lançamento já criado.
  if v_idem is not null then
    select * into v_row from public.finan_transacoes
    where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_row.tipo is distinct from v_tipo or v_row.valor is distinct from v_valor
         or v_row.data is distinct from v_data or v_row.categoria_id is distinct from v_cat_id then
        return public.finan_agent__erro(ws, k.id, 'criar_lancamento', 'idempotency_key_reutilizada',
          'Esta idempotency_key já foi usada com outros dados', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, 'criar_lancamento', 'ok', 'repetido',
        jsonb_build_object('transacao_id', v_row.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'lancamento', to_jsonb(v_row), 'avisos', v_avisos);
    end if;
  end if;

  -- Aviso (não bloqueia): mesmo valor, data, categoria e descrição já lançados.
  select coalesce(jsonb_agg(t.id), '[]'::jsonb) into v_dups
  from public.finan_transacoes t
  where t.workspace_id = ws and t.tipo = v_tipo and t.valor = v_valor and t.data = v_data
    and t.categoria_id = v_cat_id and lower(t.descricao) = lower(v_desc);
  if jsonb_array_length(v_dups) > 0 then
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('codigo', 'possivel_duplicado', 'lancamento_ids', v_dups));
  end if;

  insert into public.finan_transacoes
    (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento, card_id,
     prox_mes, observacao, origem, idempotency_key)
  values
    (ws, v_data, v_tipo, v_cat_id, v_desc, v_valor, v_forma, v_card_id,
     false, v_obs, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_row;

  if not found then
    -- Outra requisição com a mesma chave ganhou a corrida: devolve a que ficou.
    select * into v_row from public.finan_transacoes
    where workspace_id = ws and idempotency_key = v_idem;
    perform public.finan_agent__audit(ws, k.id, 'criar_lancamento', 'ok', 'repetido',
      jsonb_build_object('transacao_id', v_row.id), v_idem);
    return jsonb_build_object('ok', true, 'criado', false, 'lancamento', to_jsonb(v_row), 'avisos', v_avisos);
  end if;

  perform public.finan_agent__audit(ws, k.id, 'criar_lancamento', 'ok', null,
    jsonb_build_object('transacao_id', v_row.id, 'valor', v_valor, 'tipo', v_tipo), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'lancamento', to_jsonb(v_row), 'avisos', v_avisos);
end;
$$;

revoke all on function public.finan_agent_me(text) from public;
revoke all on function public.finan_agent_referencias(text) from public;
revoke all on function public.finan_agent_snapshot(text, int) from public;
revoke all on function public.finan_agent_criar_lancamento(text, jsonb) from public;
grant execute on function public.finan_agent_me(text) to anon, authenticated;
grant execute on function public.finan_agent_referencias(text) to anon, authenticated;
grant execute on function public.finan_agent_snapshot(text, int) to anon, authenticated;
grant execute on function public.finan_agent_criar_lancamento(text, jsonb) to anon, authenticated;

-- ============================================================================
-- Como criar a primeira chave (rode separado, depois da migração):
--
--   select id, nome from public.workspaces;   -- ache o seu workspace
--   select public.finan_agent_criar_chave('<id-do-workspace>', 'Muse', array['read','write']);
--
-- Para revogar:  select public.finan_agent_revogar_chave('<id-da-chave>');
-- ============================================================================
