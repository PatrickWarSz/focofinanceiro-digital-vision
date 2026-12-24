-- ============================================================================
-- API para agentes de IA — Pacote E, parte 1: saldo inicial e planejamento (esperado)
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts 20261215 a 20261220.
-- Pode rodar de novo sem problema.
--
-- NÃO HÁ MIGRAÇÃO DE TABELA: o saldo inicial já mora em finan_mes_notas.saldo_inicial e o
-- esperado em finan_estimativas (as mesmas tabelas que a tela usa). Este script só cria
-- FUNÇÕES, porque a chave do assistente não tem login e só pode escrever por funções seguras.
--
-- ANTES DE RODAR, confira (nenhuma coluna pode vir vazia):
--   select to_regclass('public.finan_mes_notas'), to_regclass('public.finan_estimativas'),
--          to_regclass('public.finan_agent_keys');
--   -- chaves únicas usadas pelos "upsert" (devem devolver 1 linha cada):
--   select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
--    where t.relname = 'finan_mes_notas' and c.contype in ('u','p')
--      and pg_get_constraintdef(c.oid) ilike '%workspace_id, ano, mes%';
--   select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
--    where t.relname = 'finan_estimativas' and c.contype in ('u','p')
--      and pg_get_constraintdef(c.oid) ilike '%workspace_id, ano, mes, grupo, categoria_id%';
--
-- Regras (as mesmas da tela):
--  * saldo inicial: aceita valor NEGATIVO; "null" volta para "não informado" (que é diferente
--    de zero e nunca é inventado); só grava as colunas ano, mes e saldo_inicial, então as
--    anotações do mês ficam como estão;
--  * esperado: por categoria de entrada, essencial ou não essencial; zero limpa; forma de
--    pagamento e contribuição de meta não têm esperado por aqui; tudo ou nada (se um item
--    for inválido, nenhum é gravado);
--  * chave "só consultar" é recusada (escopo write) e assinatura inativa bloqueia.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Saldo inicial do mês
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_ajustar_saldo_inicial(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_ano int;
  v_mes int;
  v_valor numeric;
  v_tem_valor boolean := (p_dados ? 'valor') and jsonb_typeof(p_dados->'valor') <> 'null';
  v_anterior numeric;
  v_existia boolean;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  begin
    v_ano := (p_dados->>'ano')::int;
    v_mes := (p_dados->>'mes')::int;
  exception when others then
    v_ano := null; v_mes := null;
  end;
  if v_ano is null or v_ano < 2000 or v_ano > 2100 or v_mes is null or v_mes < 1 or v_mes > 12 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_saldo_inicial', 'periodo_invalido',
      'periodo deve ser um mês válido no formato AAAA-MM');
  end if;
  if not (p_dados ? 'valor') then
    return public.finan_agent__erro(ws, k.id, 'ajustar_saldo_inicial', 'valor_invalido',
      'Informe o valor do saldo inicial (pode ser negativo) ou null para voltar a "não informado".');
  end if;

  if v_tem_valor then
    begin
      v_valor := (p_dados->>'valor')::numeric;
    exception when others then
      v_valor := null;
    end;
    if v_valor is null or v_valor <= -1000000000 or v_valor >= 1000000000 then
      return public.finan_agent__erro(ws, k.id, 'ajustar_saldo_inicial', 'valor_invalido',
        'O saldo inicial deve ser um valor em reais, por exemplo -159.48 (pode ser negativo).');
    end if;
    v_valor := round(v_valor, 2);
  end if;

  select saldo_inicial, true into v_anterior, v_existia
  from public.finan_mes_notas where workspace_id = ws and ano = v_ano and mes = v_mes;

  -- Só mexe em saldo_inicial: as anotações do mês (coluna notas) não são tocadas.
  insert into public.finan_mes_notas (workspace_id, ano, mes, saldo_inicial)
  values (ws, v_ano, v_mes, v_valor)
  on conflict (workspace_id, ano, mes) do update set saldo_inicial = excluded.saldo_inicial;

  perform public.finan_agent__audit(ws, k.id, 'ajustar_saldo_inicial', 'ok', null,
    jsonb_build_object('ano', v_ano, 'mes', v_mes, 'de', v_anterior, 'para', v_valor));
  return jsonb_build_object('ok', true, 'ano', v_ano, 'mes', v_mes,
    'saldo_inicial', v_valor, 'anterior', v_anterior, 'informado', v_valor is not null,
    'alterado', v_anterior is distinct from v_valor);
end;
$$;

-- ----------------------------------------------------------------------------
-- Planejamento: esperado (estimado) por categoria, vários de uma vez (tudo ou nada)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_ajustar_planejamento(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_ano int;
  v_mes int;
  v_itens jsonb := p_dados->'itens';
  v_n int;
  v_i int;
  v_item jsonb;
  v_cat_id uuid;
  v_cat record;
  v_est numeric;
  v_grupo text;
  v_de numeric;
  v_vistos uuid[] := '{}';
  v_plano jsonb := '[]'::jsonb;
  v_res jsonb := '[]'::jsonb;
  p jsonb;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_estimativas:' || ws::text));

  begin
    v_ano := (p_dados->>'ano')::int;
    v_mes := (p_dados->>'mes')::int;
  exception when others then
    v_ano := null; v_mes := null;
  end;
  if v_ano is null or v_ano < 2000 or v_ano > 2100 or v_mes is null or v_mes < 1 or v_mes > 12 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'periodo_invalido',
      'periodo deve ser um mês válido no formato AAAA-MM');
  end if;
  if v_itens is null or jsonb_typeof(v_itens) <> 'array' or jsonb_array_length(v_itens) = 0 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'itens_invalidos',
      'Envie a lista "itens" com pelo menos uma categoria e o valor esperado.');
  end if;
  v_n := jsonb_array_length(v_itens);
  if v_n > 100 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'itens_invalidos',
      'No máximo 100 categorias por vez.');
  end if;

  -- 1) valida TUDO antes de gravar qualquer coisa
  for v_i in 0 .. v_n - 1 loop
    v_item := v_itens -> v_i;
    begin
      v_cat_id := nullif(v_item->>'categoria_id', '')::uuid;
    exception when others then
      v_cat_id := null;
    end;
    if v_cat_id is null then
      return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'categoria_nao_encontrada',
        'Item ' || (v_i + 1) || ': informe a categoria.', null, jsonb_build_object('item', v_i + 1));
    end if;
    if v_cat_id = any (v_vistos) then
      return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'item_duplicado',
        'Item ' || (v_i + 1) || ': a mesma categoria aparece mais de uma vez.', null, jsonb_build_object('item', v_i + 1));
    end if;
    v_vistos := v_vistos || v_cat_id;

    select c.id, c.nome, c.grupo into v_cat
    from public.finan_categorias c where c.id = v_cat_id and c.workspace_id = ws and c.ativo;
    if not found then
      return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'categoria_nao_encontrada',
        'Item ' || (v_i + 1) || ': categoria não encontrada neste workspace.', null, jsonb_build_object('item', v_i + 1));
    end if;
    if v_cat.grupo not in ('entrada', 'essencial', 'nao_essencial') then
      return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'categoria_sem_planejamento',
        'Item ' || (v_i + 1) || ': "' || v_cat.nome || '" é forma de pagamento ou contribuição de meta e não tem esperado por categoria.',
        null, jsonb_build_object('item', v_i + 1));
    end if;
    begin
      v_est := (v_item->>'estimado')::numeric;
    exception when others then
      v_est := null;
    end;
    if v_est is null or v_est < 0 or v_est >= 1000000000 then
      return public.finan_agent__erro(ws, k.id, 'ajustar_planejamento', 'valor_invalido',
        'Item ' || (v_i + 1) || ': o esperado de "' || v_cat.nome || '" deve ser zero ou maior (zero limpa).',
        null, jsonb_build_object('item', v_i + 1));
    end if;
    v_est := round(v_est, 2);
    v_grupo := case v_cat.grupo when 'entrada' then 'entradas' when 'essencial' then 'essenciais' else 'naoEssenciais' end;
    v_plano := v_plano || jsonb_build_array(jsonb_build_object(
      'categoria_id', v_cat.id, 'nome', v_cat.nome, 'grupo_categoria', v_cat.grupo, 'grupo', v_grupo, 'estimado', v_est));
  end loop;

  -- 2) grava tudo (mesma tabela e mesmo "upsert" da tela)
  for p in select * from jsonb_array_elements(v_plano) loop
    select e.estimado into v_de from public.finan_estimativas e
      where e.workspace_id = ws and e.ano = v_ano and e.mes = v_mes
        and e.grupo = p->>'grupo' and e.categoria_id = (p->>'categoria_id')::uuid;
    insert into public.finan_estimativas (workspace_id, ano, mes, grupo, categoria_id, estimado)
    values (ws, v_ano, v_mes, p->>'grupo', (p->>'categoria_id')::uuid, (p->>'estimado')::numeric)
    on conflict (workspace_id, ano, mes, grupo, categoria_id) do update set estimado = excluded.estimado;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'categoria_id', p->>'categoria_id', 'nome', p->>'nome', 'grupo', p->>'grupo_categoria',
      'anterior', coalesce(v_de, 0), 'estimado', (p->>'estimado')::numeric));
  end loop;

  perform public.finan_agent__audit(ws, k.id, 'ajustar_planejamento', 'ok', null,
    jsonb_build_object('ano', v_ano, 'mes', v_mes, 'itens', v_n));
  return jsonb_build_object('ok', true, 'ano', v_ano, 'mes', v_mes, 'itens', v_res);
end;
$$;

revoke all on function public.finan_agent_ajustar_saldo_inicial(text, jsonb) from public;
revoke all on function public.finan_agent_ajustar_planejamento(text, jsonb) from public;
grant execute on function public.finan_agent_ajustar_saldo_inicial(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_ajustar_planejamento(text, jsonb) to anon, authenticated;
