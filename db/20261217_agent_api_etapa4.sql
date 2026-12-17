-- ============================================================================
-- API para agentes de IA — etapa 4
-- (tela de Integrações: o usuário logado gera, lista e revoga as próprias
--  chaves e vê a atividade do agente; bloqueio por assinatura inativa)
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts
-- 20261215 e 20261216. Pode rodar de novo sem problema.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Bloqueio por assinatura: a API segue a mesma regra do app (AuthGuard)
--    - o workspace precisa ter o módulo foco_financeiro;
--    - status "canceled" bloqueia;
--    - data_vencimento vazia ou vencida bloqueia.
--    Chave de agente de conta bloqueada recebe 403 "assinatura_inativa".
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent__auth(p_key text, p_escopo text default null)
returns public.finan_agent_keys
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v public.finan_agent_keys;
  w record;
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

  select status_assinatura, data_vencimento, modulos_ativos into w
  from public.workspaces where id = v.workspace_id;

  if not found
     or not coalesce(to_jsonb(w.modulos_ativos) ? 'foco_financeiro', false)
     or w.status_assinatura = 'canceled'
     or w.data_vencimento is null
     or w.data_vencimento::timestamptz < now() then
    raise exception 'assinatura_inativa' using errcode = '42501';
  end if;

  if p_escopo is not null and not (p_escopo = any (v.escopos)) then
    raise exception 'escopo_insuficiente' using errcode = '42501';
  end if;

  update public.finan_agent_keys set ultimo_uso_em = now() where id = v.id;
  return v;
end;
$$;

revoke all on function public.finan_agent__auth(text, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Gestão das chaves pelo usuário logado (tela de Integrações)
--    Só enxergam e alteram chaves do workspace do usuário. Não precisam de
--    assinatura ativa: quem está bloqueado ainda pode revogar chaves.
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_listar_chaves()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws uuid := public.get_my_workspace_id();
begin
  if ws is null then
    raise exception 'sem_workspace' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', k.id, 'nome', k.nome, 'prefixo', k.prefixo, 'escopos', k.escopos,
      'criado_em', k.criado_em, 'ultimo_uso_em', k.ultimo_uso_em, 'revogada_em', k.revogada_em
    ) order by (k.revogada_em is not null), k.criado_em desc)
    from public.finan_agent_keys k
    where k.workspace_id = ws
  ), '[]'::jsonb);
end;
$$;

create or replace function public.finan_agent_nova_chave(p_nome text, p_escopos text[] default array['read', 'write'])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws uuid := public.get_my_workspace_id();
  v_nome text := btrim(coalesce(p_nome, ''));
  v_escopos text[];
  v_chave text;
  v_id uuid;
begin
  if ws is null then
    raise exception 'sem_workspace' using errcode = '28000';
  end if;
  if v_nome = '' or length(v_nome) > 60 then
    raise exception 'nome_invalido' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct e order by e), array['read']) into v_escopos
  from unnest(coalesce(p_escopos, array['read'])) e;
  if not (v_escopos <@ array['read', 'write']) then
    raise exception 'escopo_invalido' using errcode = '22023';
  end if;
  -- Quem pode gravar também precisa poder ler (a API devolve o saldo ao lançar).
  if 'write' = any (v_escopos) and not ('read' = any (v_escopos)) then
    v_escopos := array['read', 'write'];
  end if;

  if (select count(*) from public.finan_agent_keys where workspace_id = ws and revogada_em is null) >= 10 then
    raise exception 'limite_de_chaves' using errcode = '54000';
  end if;

  v_chave := 'ffk_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.finan_agent_keys (workspace_id, nome, prefixo, key_hash, escopos)
  values (ws, v_nome, left(v_chave, 12), encode(sha256(convert_to(v_chave, 'utf8')), 'hex'), v_escopos)
  returning id into v_id;

  perform public.finan_agent__audit(ws, v_id, 'chave_criada', 'ok', null, jsonb_build_object('nome', v_nome, 'escopos', v_escopos));
  return jsonb_build_object('id', v_id, 'nome', v_nome, 'chave', v_chave, 'prefixo', left(v_chave, 12), 'escopos', v_escopos);
end;
$$;

create or replace function public.finan_agent_revogar_minha_chave(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws uuid := public.get_my_workspace_id();
  v_n int;
begin
  if ws is null then
    raise exception 'sem_workspace' using errcode = '28000';
  end if;
  update public.finan_agent_keys
  set revogada_em = coalesce(revogada_em, now())
  where id = p_id and workspace_id = ws;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return jsonb_build_object('ok', false, 'codigo', 'chave_nao_encontrada');
  end if;
  perform public.finan_agent__audit(ws, p_id, 'chave_revogada', 'ok');
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.finan_agent_atividade(p_limite int default 20)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ws uuid := public.get_my_workspace_id();
  v_lim int := least(greatest(coalesce(p_limite, 20), 1), 100);
begin
  if ws is null then
    raise exception 'sem_workspace' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'criado_em', a.criado_em, 'operacao', a.operacao, 'status', a.status,
      'codigo', a.codigo, 'chave_nome', k.nome
    ) order by a.id desc)
    from (
      select * from public.finan_agent_audit where workspace_id = ws order by id desc limit v_lim
    ) a
    left join public.finan_agent_keys k on k.id = a.key_id
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.finan_agent_listar_chaves() from public, anon;
revoke all on function public.finan_agent_nova_chave(text, text[]) from public, anon;
revoke all on function public.finan_agent_revogar_minha_chave(uuid) from public, anon;
revoke all on function public.finan_agent_atividade(int) from public, anon;
grant execute on function public.finan_agent_listar_chaves() to authenticated;
grant execute on function public.finan_agent_nova_chave(text, text[]) to authenticated;
grant execute on function public.finan_agent_revogar_minha_chave(uuid) to authenticated;
grant execute on function public.finan_agent_atividade(int) to authenticated;
