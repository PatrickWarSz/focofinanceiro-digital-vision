-- ============================================================================
-- API para agentes de IA — Pacote D, parte 1: categorias (criar, renomear, apagar)
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts
-- 20261215, 20261216 e 20261217. Pode rodar de novo sem problema.
--
-- ANTES DE RODAR, confira (devem existir; é o que as funções novas usam):
--   select to_regclass('public.finan_categorias'), to_regclass('public.finan_transacoes'),
--          to_regclass('public.finan_compromissos'), to_regclass('public.finan_recorrencias'),
--          to_regclass('public.finan_estimativas'), to_regclass('public.finan_agent_keys');
--   -- nenhuma coluna pode vir vazia.
--   select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
--    where t.relname = 'finan_estimativas' and c.contype in ('u','p')
--      and pg_get_constraintdef(c.oid) ilike '%workspace_id, ano, mes, grupo, categoria_id%';
--   -- deve devolver 1 linha (é a chave única usada ao juntar estimativas).
--
-- Este script só CRIA/SUBSTITUI funções. Não altera tabela nem dado existente.
-- Regras (valem para REST e MCP, porque a API chama estas funções):
--  * criar: nome 1–60 caracteres, grupo entrada/essencial/nao_essencial, sem repetir
--    nome no mesmo grupo (sem acento nem caixa), nome não pode ser forma de pagamento;
--  * renomear: muda só o nome; grupo e lançamentos ficam como estão;
--  * apagar: se a categoria tem lançamentos (ou compromissos/recorrências), só apaga com
--    categoria de destino do mesmo tipo; os lançamentos MUDAM de categoria, nunca somem;
--  * formas de pagamento e contribuições (metas) não são tocadas por esta API;
--  * chave "só consultar" é recusada (escopo write) e assinatura inativa bloqueia.
-- ============================================================================

-- Nome comparável: sem acento, sem caixa, espaços únicos. (Igual ao resolvedor da API.)
create or replace function public.finan_agent__norm(p text)
returns text
language sql
immutable
as $$
  select btrim(regexp_replace(
    lower(translate(coalesce(p, ''),
      'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäåéèêëíìîïóòôõöúùûüçñ',
      'AAAAAAEEEEIIIIOOOOOUUUUCNaaaaaaeeeeiiiiooooouuuucn')),
    '\s+', ' ', 'g'))
$$;

-- Nome-base: ignora o texto entre parênteses ("Lazer (cinema, restaurante)" -> "lazer"),
-- que é só exemplo. É assim que o resolvedor da API compara nomes de categoria.
create or replace function public.finan_agent__norm_base(p text)
returns text
language sql
immutable
as $$
  select public.finan_agent__norm(regexp_replace(coalesce(p, ''), '\(.*?\)', ' ', 'g'))
$$;

-- ----------------------------------------------------------------------------
-- Criar categoria
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_categoria(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
  v_grupo text := lower(btrim(coalesce(p_dados->>'grupo', '')));
  v_exist record;
  v_id uuid;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || ws::text));

  if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'nome_invalido',
      'O nome da categoria é obrigatório e deve ter até 60 caracteres.');
  end if;
  if v_grupo in ('pagamento', 'contribuicao') then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'grupo_nao_permitido',
      'Formas de pagamento e contribuições de metas não são criadas por aqui. Use o grupo entrada, essencial ou nao_essencial.');
  end if;
  if v_grupo not in ('entrada', 'essencial', 'nao_essencial') then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'grupo_invalido',
      'O grupo deve ser entrada, essencial ou nao_essencial.');
  end if;

  -- Forma de pagamento nunca vira categoria de gasto/entrada.
  if exists (select 1 from public.finan_categorias c
             where c.workspace_id = ws and c.ativo and c.grupo = 'pagamento'
               and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome)) then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'nome_e_forma_de_pagamento',
      '"' || v_nome || '" é uma forma de pagamento, não uma categoria. Use outro nome para a categoria e informe a forma no campo forma_pagamento do lançamento.');
  end if;

  select c.id, c.nome, c.grupo into v_exist
  from public.finan_categorias c
  where c.workspace_id = ws and c.ativo and c.grupo = v_grupo
    and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome);
  if found then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'categoria_duplicada',
      'Já existe a categoria "' || v_exist.nome || '" neste grupo. Use a que já existe.', null,
      jsonb_build_object('categoria', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome, 'grupo', v_exist.grupo)));
  end if;

  if (select count(*) from public.finan_categorias c where c.workspace_id = ws and c.ativo) >= 200 then
    return public.finan_agent__erro(ws, k.id, 'criar_categoria', 'limite_de_categorias',
      'Você já tem 200 categorias. Apague alguma que não usa antes de criar outra.');
  end if;

  v_id := gen_random_uuid();
  insert into public.finan_categorias (id, workspace_id, nome, grupo, ativo)
  values (v_id, ws, v_nome, v_grupo, true);

  perform public.finan_agent__audit(ws, k.id, 'criar_categoria', 'ok', null,
    jsonb_build_object('categoria_id', v_id, 'nome', v_nome, 'grupo', v_grupo));
  return jsonb_build_object('ok', true, 'criada', true,
    'categoria', jsonb_build_object('id', v_id, 'nome', v_nome, 'grupo', v_grupo));
end;
$$;

-- ----------------------------------------------------------------------------
-- Renomear categoria (só o nome)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_renomear_categoria(p_key text, p_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
  v_cat record;
  v_exist record;
  v_n int;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || ws::text));

  select c.id, c.nome, c.grupo into v_cat
  from public.finan_categorias c where c.id = p_id and c.workspace_id = ws and c.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'renomear_categoria', 'categoria_nao_encontrada',
      'Categoria não encontrada neste workspace.');
  end if;
  if v_cat.grupo in ('pagamento', 'contribuicao') then
    return public.finan_agent__erro(ws, k.id, 'renomear_categoria', 'categoria_protegida',
      '"' || v_cat.nome || '" é uma forma de pagamento ou contribuição de meta. Isso se gerencia dentro do programa, não pelo assistente.');
  end if;

  if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
    return public.finan_agent__erro(ws, k.id, 'renomear_categoria', 'nome_invalido',
      'O novo nome é obrigatório e deve ter até 60 caracteres.');
  end if;

  select count(*) into v_n from public.finan_transacoes t where t.workspace_id = ws and t.categoria_id = p_id;

  if v_nome = v_cat.nome then
    return jsonb_build_object('ok', true, 'alterada', false, 'lancamentos', v_n,
      'categoria', jsonb_build_object('id', v_cat.id, 'nome', v_cat.nome, 'grupo', v_cat.grupo));
  end if;

  if exists (select 1 from public.finan_categorias c
             where c.workspace_id = ws and c.ativo and c.grupo = 'pagamento'
               and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome)) then
    return public.finan_agent__erro(ws, k.id, 'renomear_categoria', 'nome_e_forma_de_pagamento',
      '"' || v_nome || '" é uma forma de pagamento, não uma categoria. Escolha outro nome.');
  end if;

  select c.id, c.nome, c.grupo into v_exist
  from public.finan_categorias c
  where c.workspace_id = ws and c.ativo and c.grupo = v_cat.grupo and c.id <> p_id
    and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome);
  if found then
    return public.finan_agent__erro(ws, k.id, 'renomear_categoria', 'categoria_duplicada',
      'Já existe a categoria "' || v_exist.nome || '" neste grupo. Escolha outro nome.', null,
      jsonb_build_object('categoria', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome, 'grupo', v_exist.grupo)));
  end if;

  update public.finan_categorias set nome = v_nome where id = p_id and workspace_id = ws;

  perform public.finan_agent__audit(ws, k.id, 'renomear_categoria', 'ok', null,
    jsonb_build_object('categoria_id', p_id, 'de', v_cat.nome, 'para', v_nome));
  return jsonb_build_object('ok', true, 'alterada', true, 'lancamentos', v_n,
    'categoria', jsonb_build_object('id', p_id, 'nome', v_nome, 'grupo', v_cat.grupo));
end;
$$;

-- ----------------------------------------------------------------------------
-- Apagar categoria (com destino para os lançamentos, se houver)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_apagar_categoria(p_key text, p_id uuid, p_dados jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_cat record;
  v_dest record;
  v_dest_id uuid;
  v_lanc int;
  v_comp int;
  v_rec int;
  v_partes text[] := '{}';
  v_grupo_est text;
  v_familia_ok boolean;
  v_dest_json jsonb := null;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || ws::text));

  select c.id, c.nome, c.grupo into v_cat
  from public.finan_categorias c where c.id = p_id and c.workspace_id = ws and c.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'categoria_nao_encontrada',
      'Categoria não encontrada neste workspace.');
  end if;
  if v_cat.grupo in ('pagamento', 'contribuicao') then
    return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'categoria_protegida',
      '"' || v_cat.nome || '" é uma forma de pagamento ou contribuição de meta. Isso se gerencia dentro do programa, não pelo assistente.');
  end if;

  select count(*) into v_lanc from public.finan_transacoes t where t.workspace_id = ws and t.categoria_id = p_id;
  select count(*) into v_comp from public.finan_compromissos c where c.workspace_id = ws and c.categoria_id = p_id;
  select count(*) into v_rec from public.finan_recorrencias r where r.workspace_id = ws and r.categoria_id = p_id;

  begin
    v_dest_id := nullif(p_dados->>'destino_id', '')::uuid;
  exception when others then
    return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'destino_invalido', 'destino_id inválido.');
  end;

  if v_dest_id is null then
    if v_lanc + v_comp + v_rec > 0 then
      if v_lanc > 0 then v_partes := v_partes || (v_lanc || case when v_lanc = 1 then ' lançamento' else ' lançamentos' end); end if;
      if v_comp > 0 then v_partes := v_partes || (v_comp || case when v_comp = 1 then ' compromisso' else ' compromissos' end); end if;
      if v_rec > 0 then v_partes := v_partes || (v_rec || case when v_rec = 1 then ' lançamento recorrente' else ' lançamentos recorrentes' end); end if;
      return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'categoria_com_lancamentos',
        'A categoria "' || v_cat.nome || '" tem ' || array_to_string(v_partes, ', ')
          || '. Nada foi apagado. Para apagar, diga para qual categoria eles devem ir (destino); os lançamentos são movidos, não apagados.',
        null,
        jsonb_build_object('lancamentos', v_lanc, 'compromissos', v_comp, 'recorrencias', v_rec));
    end if;
  else
    if v_dest_id = p_id then
      return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'destino_invalido',
        'O destino não pode ser a própria categoria que está sendo apagada.');
    end if;
    select c.id, c.nome, c.grupo into v_dest
    from public.finan_categorias c where c.id = v_dest_id and c.workspace_id = ws and c.ativo;
    if not found then
      return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'destino_nao_encontrado',
        'A categoria de destino não existe neste workspace.');
    end if;
    -- Entrada só vai para entrada; gasto só vai para gasto. Forma de pagamento nunca é destino.
    v_familia_ok := (v_cat.grupo = 'entrada' and v_dest.grupo = 'entrada')
                 or (v_cat.grupo in ('essencial', 'nao_essencial') and v_dest.grupo in ('essencial', 'nao_essencial'));
    if not v_familia_ok then
      return public.finan_agent__erro(ws, k.id, 'apagar_categoria', 'destino_incompativel',
        'O destino "' || v_dest.nome || '" não combina com "' || v_cat.nome
          || '": entrada só pode ir para outra categoria de entrada, e gasto para outra categoria de gasto (essencial ou não essencial).');
    end if;

    v_dest_json := jsonb_build_object('id', v_dest.id, 'nome', v_dest.nome, 'grupo', v_dest.grupo);

    update public.finan_transacoes set categoria_id = v_dest_id
      where workspace_id = ws and categoria_id = p_id;
    update public.finan_compromissos set categoria_id = v_dest_id
      where workspace_id = ws and categoria_id = p_id;
    update public.finan_recorrencias set categoria_id = v_dest_id
      where workspace_id = ws and categoria_id = p_id;

    -- O valor planejado da categoria apagada acompanha os lançamentos (soma no destino).
    v_grupo_est := case v_dest.grupo when 'entrada' then 'entradas' when 'essencial' then 'essenciais' else 'naoEssenciais' end;
    insert into public.finan_estimativas (workspace_id, ano, mes, grupo, categoria_id, estimado)
    select ws, e.ano, e.mes, v_grupo_est, v_dest_id, e.estimado
    from public.finan_estimativas e where e.workspace_id = ws and e.categoria_id = p_id
    on conflict (workspace_id, ano, mes, grupo, categoria_id)
      do update set estimado = public.finan_estimativas.estimado + excluded.estimado;
    delete from public.finan_estimativas where workspace_id = ws and categoria_id = p_id;
  end if;

  -- Exclusão lógica, igual à tela (ativo = false).
  update public.finan_categorias set ativo = false where id = p_id and workspace_id = ws;

  perform public.finan_agent__audit(ws, k.id, 'apagar_categoria', 'ok', null,
    jsonb_build_object('categoria_id', p_id, 'nome', v_cat.nome, 'destino_id', v_dest_id, 'lancamentos_movidos', v_lanc));
  return jsonb_build_object('ok', true, 'apagada', true,
    'categoria', jsonb_build_object('id', p_id, 'nome', v_cat.nome, 'grupo', v_cat.grupo),
    'destino', v_dest_json,
    'lancamentos_movidos', v_lanc, 'compromissos_movidos', v_comp, 'recorrencias_movidas', v_rec);
end;
$$;

revoke all on function public.finan_agent__norm(text) from public, anon, authenticated;
revoke all on function public.finan_agent__norm_base(text) from public, anon, authenticated;
revoke all on function public.finan_agent_criar_categoria(text, jsonb) from public;
revoke all on function public.finan_agent_renomear_categoria(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_apagar_categoria(text, uuid, jsonb) from public;
grant execute on function public.finan_agent_criar_categoria(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_renomear_categoria(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_apagar_categoria(text, uuid, jsonb) to anon, authenticated;
