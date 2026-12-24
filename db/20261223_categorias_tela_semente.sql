-- ============================================================================
-- Pacote E, parte 3: categorias com as mesmas regras na TELA e na integração + semente enxuta
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts 20261215 a 20261222.
-- Pode rodar de novo sem problema.
--
-- ANTES DE RODAR, confira:
--   select proname from pg_proc where proname in ('finan_agent_criar_categoria',
--     'finan_agent_renomear_categoria','finan_agent_apagar_categoria','finan_seed_categorias_padrao',
--     'workspace_has_modulo','get_my_workspace_id');     -- 6 linhas (as 3 primeiras vêm do script 20261219)
--
-- O QUE MUDA: só FUNÇÕES. Nenhuma tabela e nenhum dado é alterado; nenhuma categoria existente
-- é apagada ou renomeada. Contas que já existem continuam com as categorias que têm.
--
-- 1) As regras de criar, renomear e apagar categoria passam a morar numa implementação interna
--    única (finan_categoria__criar/_renomear/_apagar). O assistente (funções finan_agent_*) e a
--    tela (funções finan_criar_categoria, finan_renomear_categoria, finan_apagar_categoria)
--    chamam a MESMA implementação: a tela recusa o que a integração recusa, com a mesma mensagem.
--    As funções finan_agent_* mantêm assinatura, regras e mensagens do script 20261219.
--    Diferença só da tela: ela também cria, renomeia e apaga formas de pagamento e contribuições
--    de metas (o assistente continua sem tocar nelas).
-- 2) A semente padrão (finan_seed_categorias_padrao) passa a criar a lista enxuta, só para conta
--    NOVA (a função continua saindo sem fazer nada se a conta já tem categorias).
-- ============================================================================

create or replace function public.finan_categoria__falha(p_codigo text, p_mensagem text, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable as $$
  select jsonb_build_object('ok', false, 'codigo', p_codigo, 'mensagem', p_mensagem) || coalesce(p_extra, '{}'::jsonb)
$$;

-- Fecha a chamada do assistente: audita (ok ou erro) e devolve a resposta sem o campo interno.
create or replace function public.finan_categoria__fechar(p_ws uuid, p_key uuid, p_op text, r jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (r->>'ok')::boolean is true then
    perform public.finan_agent__audit(p_ws, p_key, p_op, 'ok', null, coalesce(r->'_audit', '{}'::jsonb));
    return r - '_audit';
  end if;
  return public.finan_agent__erro(p_ws, p_key, p_op, r->>'codigo', r->>'mensagem', null, r - 'ok' - 'codigo' - 'mensagem');
end;
$$;

-- ----------------------------------------------------------------------------
-- Implementação única: CRIAR  (p_modo = 'agente' ou 'tela')
-- ----------------------------------------------------------------------------
create or replace function public.finan_categoria__criar(p_ws uuid, p_dados jsonb, p_modo text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
  v_grupo text := lower(btrim(coalesce(p_dados->>'grupo', '')));
  v_exist record;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || p_ws::text));

  if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
    return public.finan_categoria__falha('nome_invalido', 'O nome da categoria é obrigatório e deve ter até 60 caracteres.');
  end if;
  if p_modo = 'agente' and v_grupo in ('pagamento', 'contribuicao') then
    return public.finan_categoria__falha('grupo_nao_permitido',
      'Formas de pagamento e contribuições de metas não são criadas por aqui. Use o grupo entrada, essencial ou nao_essencial.');
  end if;
  if v_grupo not in ('entrada', 'essencial', 'nao_essencial', 'pagamento', 'contribuicao')
     or (p_modo = 'agente' and v_grupo not in ('entrada', 'essencial', 'nao_essencial')) then
    return public.finan_categoria__falha('grupo_invalido', 'O grupo deve ser entrada, essencial ou nao_essencial.');
  end if;

  -- Forma de pagamento nunca vira categoria de gasto/entrada.
  if v_grupo <> 'pagamento' and exists (
       select 1 from public.finan_categorias c
       where c.workspace_id = p_ws and c.ativo and c.grupo = 'pagamento'
         and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome)) then
    return public.finan_categoria__falha('nome_e_forma_de_pagamento',
      '"' || v_nome || '" é uma forma de pagamento, não uma categoria. Use outro nome para a categoria e informe a forma no campo forma_pagamento do lançamento.');
  end if;

  select c.id, c.nome, c.grupo into v_exist from public.finan_categorias c
  where c.workspace_id = p_ws and c.ativo and c.grupo = v_grupo
    and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome);
  if found then
    return public.finan_categoria__falha('categoria_duplicada',
      'Já existe a categoria "' || v_exist.nome || '" neste grupo. Use a que já existe.',
      jsonb_build_object('categoria', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome, 'grupo', v_exist.grupo)));
  end if;

  if (select count(*) from public.finan_categorias c where c.workspace_id = p_ws and c.ativo) >= 200 then
    return public.finan_categoria__falha('limite_de_categorias',
      'Você já tem 200 categorias. Apague alguma que não usa antes de criar outra.');
  end if;

  v_id := gen_random_uuid();
  insert into public.finan_categorias (id, workspace_id, nome, grupo, ativo) values (v_id, p_ws, v_nome, v_grupo, true);
  return jsonb_build_object('ok', true, 'criada', true,
    'categoria', jsonb_build_object('id', v_id, 'nome', v_nome, 'grupo', v_grupo),
    '_audit', jsonb_build_object('categoria_id', v_id, 'nome', v_nome, 'grupo', v_grupo));
end;
$$;

-- ----------------------------------------------------------------------------
-- Implementação única: RENOMEAR
-- ----------------------------------------------------------------------------
create or replace function public.finan_categoria__renomear(p_ws uuid, p_id uuid, p_dados jsonb, p_modo text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
  v_cat record;
  v_exist record;
  v_n int;
begin
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || p_ws::text));

  select c.id, c.nome, c.grupo into v_cat from public.finan_categorias c where c.id = p_id and c.workspace_id = p_ws and c.ativo;
  if not found then
    return public.finan_categoria__falha('categoria_nao_encontrada', 'Categoria não encontrada neste workspace.');
  end if;
  if p_modo = 'agente' and v_cat.grupo in ('pagamento', 'contribuicao') then
    return public.finan_categoria__falha('categoria_protegida',
      '"' || v_cat.nome || '" é uma forma de pagamento ou contribuição de meta. Isso se gerencia dentro do programa, não pelo assistente.');
  end if;
  if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
    return public.finan_categoria__falha('nome_invalido', 'O novo nome é obrigatório e deve ter até 60 caracteres.');
  end if;

  select count(*) into v_n from public.finan_transacoes t where t.workspace_id = p_ws and t.categoria_id = p_id;

  if v_nome = v_cat.nome then
    return jsonb_build_object('ok', true, 'alterada', false, 'lancamentos', v_n,
      'categoria', jsonb_build_object('id', v_cat.id, 'nome', v_cat.nome, 'grupo', v_cat.grupo),
      '_audit', jsonb_build_object('categoria_id', p_id, 'de', v_cat.nome, 'para', v_nome));
  end if;

  if v_cat.grupo <> 'pagamento' and exists (
       select 1 from public.finan_categorias c
       where c.workspace_id = p_ws and c.ativo and c.grupo = 'pagamento'
         and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome)) then
    return public.finan_categoria__falha('nome_e_forma_de_pagamento',
      '"' || v_nome || '" é uma forma de pagamento, não uma categoria. Escolha outro nome.');
  end if;

  select c.id, c.nome, c.grupo into v_exist from public.finan_categorias c
  where c.workspace_id = p_ws and c.ativo and c.grupo = v_cat.grupo and c.id <> p_id
    and public.finan_agent__norm_base(c.nome) = public.finan_agent__norm_base(v_nome);
  if found then
    return public.finan_categoria__falha('categoria_duplicada',
      'Já existe a categoria "' || v_exist.nome || '" neste grupo. Escolha outro nome.',
      jsonb_build_object('categoria', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome, 'grupo', v_exist.grupo)));
  end if;

  update public.finan_categorias set nome = v_nome where id = p_id and workspace_id = p_ws;
  return jsonb_build_object('ok', true, 'alterada', true, 'lancamentos', v_n,
    'categoria', jsonb_build_object('id', p_id, 'nome', v_nome, 'grupo', v_cat.grupo),
    '_audit', jsonb_build_object('categoria_id', p_id, 'de', v_cat.nome, 'para', v_nome));
end;
$$;

-- ----------------------------------------------------------------------------
-- Implementação única: APAGAR (com destino quando há lançamentos)
-- ----------------------------------------------------------------------------
create or replace function public.finan_categoria__apagar(p_ws uuid, p_id uuid, p_dados jsonb, p_modo text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_cat record; v_dest record; v_dest_id uuid;
  v_lanc int; v_comp int; v_rec int;
  v_partes text[] := '{}';
  v_grupo_est text; v_familia_ok boolean; v_dest_json jsonb := null;
begin
  perform pg_advisory_xact_lock(hashtext('finan_categorias:' || p_ws::text));

  select c.id, c.nome, c.grupo into v_cat from public.finan_categorias c where c.id = p_id and c.workspace_id = p_ws and c.ativo;
  if not found then
    return public.finan_categoria__falha('categoria_nao_encontrada', 'Categoria não encontrada neste workspace.');
  end if;
  if v_cat.grupo in ('pagamento', 'contribuicao') then
    if p_modo = 'agente' then
      return public.finan_categoria__falha('categoria_protegida',
        '"' || v_cat.nome || '" é uma forma de pagamento ou contribuição de meta. Isso se gerencia dentro do programa, não pelo assistente.');
    end if;
    -- Tela: forma de pagamento e contribuição de meta não têm lançamentos por categoria para mover.
    update public.finan_categorias set ativo = false where id = p_id and workspace_id = p_ws;
    return jsonb_build_object('ok', true, 'apagada', true,
      'categoria', jsonb_build_object('id', p_id, 'nome', v_cat.nome, 'grupo', v_cat.grupo), 'destino', null,
      'lancamentos_movidos', 0, 'compromissos_movidos', 0, 'recorrencias_movidas', 0,
      '_audit', jsonb_build_object('categoria_id', p_id, 'nome', v_cat.nome));
  end if;

  select count(*) into v_lanc from public.finan_transacoes t where t.workspace_id = p_ws and t.categoria_id = p_id;
  select count(*) into v_comp from public.finan_compromissos c where c.workspace_id = p_ws and c.categoria_id = p_id;
  select count(*) into v_rec from public.finan_recorrencias r where r.workspace_id = p_ws and r.categoria_id = p_id;

  begin
    v_dest_id := nullif(p_dados->>'destino_id', '')::uuid;
  exception when others then
    return public.finan_categoria__falha('destino_invalido', 'destino_id inválido.');
  end;

  if v_dest_id is null then
    if v_lanc + v_comp + v_rec > 0 then
      if v_lanc > 0 then v_partes := v_partes || (v_lanc || case when v_lanc = 1 then ' lançamento' else ' lançamentos' end); end if;
      if v_comp > 0 then v_partes := v_partes || (v_comp || case when v_comp = 1 then ' compromisso' else ' compromissos' end); end if;
      if v_rec > 0 then v_partes := v_partes || (v_rec || case when v_rec = 1 then ' lançamento recorrente' else ' lançamentos recorrentes' end); end if;
      return public.finan_categoria__falha('categoria_com_lancamentos',
        'A categoria "' || v_cat.nome || '" tem ' || array_to_string(v_partes, ', ')
          || '. Nada foi apagado. Para apagar, diga para qual categoria eles devem ir (destino); os lançamentos são movidos, não apagados.',
        jsonb_build_object('lancamentos', v_lanc, 'compromissos', v_comp, 'recorrencias', v_rec));
    end if;
  else
    if v_dest_id = p_id then
      return public.finan_categoria__falha('destino_invalido', 'O destino não pode ser a própria categoria que está sendo apagada.');
    end if;
    select c.id, c.nome, c.grupo into v_dest from public.finan_categorias c where c.id = v_dest_id and c.workspace_id = p_ws and c.ativo;
    if not found then
      return public.finan_categoria__falha('destino_nao_encontrado', 'A categoria de destino não existe neste workspace.');
    end if;
    v_familia_ok := (v_cat.grupo = 'entrada' and v_dest.grupo = 'entrada')
                 or (v_cat.grupo in ('essencial', 'nao_essencial') and v_dest.grupo in ('essencial', 'nao_essencial'));
    if not v_familia_ok then
      return public.finan_categoria__falha('destino_incompativel',
        'O destino "' || v_dest.nome || '" não combina com "' || v_cat.nome
          || '": entrada só pode ir para outra categoria de entrada, e gasto para outra categoria de gasto (essencial ou não essencial).');
    end if;
    v_dest_json := jsonb_build_object('id', v_dest.id, 'nome', v_dest.nome, 'grupo', v_dest.grupo);

    update public.finan_transacoes set categoria_id = v_dest_id where workspace_id = p_ws and categoria_id = p_id;
    update public.finan_compromissos set categoria_id = v_dest_id where workspace_id = p_ws and categoria_id = p_id;
    update public.finan_recorrencias set categoria_id = v_dest_id where workspace_id = p_ws and categoria_id = p_id;

    -- O valor planejado da categoria apagada acompanha os lançamentos (soma no destino).
    v_grupo_est := case v_dest.grupo when 'entrada' then 'entradas' when 'essencial' then 'essenciais' else 'naoEssenciais' end;
    insert into public.finan_estimativas (workspace_id, ano, mes, grupo, categoria_id, estimado)
    select p_ws, e.ano, e.mes, v_grupo_est, v_dest_id, e.estimado
    from public.finan_estimativas e where e.workspace_id = p_ws and e.categoria_id = p_id
    on conflict (workspace_id, ano, mes, grupo, categoria_id)
      do update set estimado = public.finan_estimativas.estimado + excluded.estimado;
    delete from public.finan_estimativas where workspace_id = p_ws and categoria_id = p_id;
  end if;

  update public.finan_categorias set ativo = false where id = p_id and workspace_id = p_ws;
  return jsonb_build_object('ok', true, 'apagada', true,
    'categoria', jsonb_build_object('id', p_id, 'nome', v_cat.nome, 'grupo', v_cat.grupo),
    'destino', v_dest_json,
    'lancamentos_movidos', v_lanc, 'compromissos_movidos', v_comp, 'recorrencias_movidas', v_rec,
    '_audit', jsonb_build_object('categoria_id', p_id, 'nome', v_cat.nome, 'destino_id', v_dest_id, 'lancamentos_movidos', v_lanc));
end;
$$;

-- ----------------------------------------------------------------------------
-- Funções do ASSISTENTE (mesma assinatura do script 20261219)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_categoria(p_key text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.finan_agent_keys;
begin
  k := public.finan_agent__auth(p_key, 'write');
  return public.finan_categoria__fechar(k.workspace_id, k.id, 'criar_categoria',
    public.finan_categoria__criar(k.workspace_id, p_dados, 'agente'));
end;
$$;

create or replace function public.finan_agent_renomear_categoria(p_key text, p_id uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.finan_agent_keys;
begin
  k := public.finan_agent__auth(p_key, 'write');
  return public.finan_categoria__fechar(k.workspace_id, k.id, 'renomear_categoria',
    public.finan_categoria__renomear(k.workspace_id, p_id, p_dados, 'agente'));
end;
$$;

create or replace function public.finan_agent_apagar_categoria(p_key text, p_id uuid, p_dados jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.finan_agent_keys;
begin
  k := public.finan_agent__auth(p_key, 'write');
  return public.finan_categoria__fechar(k.workspace_id, k.id, 'apagar_categoria',
    public.finan_categoria__apagar(k.workspace_id, p_id, p_dados, 'agente'));
end;
$$;

-- ----------------------------------------------------------------------------
-- Funções da TELA (usuário logado; mesmas regras e mensagens)
-- ----------------------------------------------------------------------------
create or replace function public.finan_categoria__ws_da_tela()
returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v uuid := public.get_my_workspace_id();
begin
  if v is null or not public.workspace_has_modulo('foco_financeiro') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return v;
end;
$$;

create or replace function public.finan_criar_categoria(p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.finan_categoria__criar(public.finan_categoria__ws_da_tela(), p_dados, 'tela') - '_audit';
end;
$$;

create or replace function public.finan_renomear_categoria(p_id uuid, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.finan_categoria__renomear(public.finan_categoria__ws_da_tela(), p_id, p_dados, 'tela') - '_audit';
end;
$$;

create or replace function public.finan_apagar_categoria(p_id uuid, p_dados jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public.finan_categoria__apagar(public.finan_categoria__ws_da_tela(), p_id, p_dados, 'tela') - '_audit';
end;
$$;

-- Quanto a categoria é usada (a tela mostra antes de apagar).
create or replace function public.finan_categoria_uso(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare ws uuid := public.finan_categoria__ws_da_tela(); c record;
begin
  select x.id, x.nome, x.grupo into c from public.finan_categorias x where x.id = p_id and x.workspace_id = ws and x.ativo;
  if not found then
    return public.finan_categoria__falha('categoria_nao_encontrada', 'Categoria não encontrada neste workspace.');
  end if;
  return jsonb_build_object('ok', true,
    'categoria', jsonb_build_object('id', c.id, 'nome', c.nome, 'grupo', c.grupo),
    'lancamentos', (select count(*) from public.finan_transacoes t where t.workspace_id = ws and t.categoria_id = p_id),
    'compromissos', (select count(*) from public.finan_compromissos t where t.workspace_id = ws and t.categoria_id = p_id),
    'recorrencias', (select count(*) from public.finan_recorrencias t where t.workspace_id = ws and t.categoria_id = p_id));
end;
$$;

-- ----------------------------------------------------------------------------
-- Semente enxuta (só conta NOVA; mesmas proteções da função anterior)
-- ----------------------------------------------------------------------------
create or replace function public.finan_seed_categorias_padrao(p_workspace_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if p_workspace_id is distinct from public.get_my_workspace_id()
     or not public.workspace_has_modulo('foco_financeiro') then
    raise exception 'não autorizado';
  end if;

  if exists (select 1 from public.finan_categorias where workspace_id = p_workspace_id) then
    return;
  end if;

  insert into public.finan_categorias (workspace_id, nome, grupo) values
    (p_workspace_id, 'Salário', 'entrada'),
    (p_workspace_id, 'Prestação de serviço', 'entrada'),
    (p_workspace_id, 'Extra', 'entrada'),
    (p_workspace_id, 'Aluguel', 'essencial'),
    (p_workspace_id, 'Luz', 'essencial'),
    (p_workspace_id, 'Água', 'essencial'),
    (p_workspace_id, 'Internet', 'essencial'),
    (p_workspace_id, 'Telefone / Celular', 'essencial'),
    (p_workspace_id, 'Mercado', 'essencial'),
    (p_workspace_id, 'Saúde', 'essencial'),
    (p_workspace_id, 'Combustível', 'essencial'),
    (p_workspace_id, 'Transporte', 'essencial'),
    (p_workspace_id, 'Higiene e limpeza', 'essencial'),
    (p_workspace_id, 'Lazer', 'nao_essencial'),
    (p_workspace_id, 'Streaming', 'nao_essencial'),
    (p_workspace_id, 'Delivery', 'nao_essencial'),
    (p_workspace_id, 'Compras', 'nao_essencial'),
    (p_workspace_id, 'Roupas', 'nao_essencial'),
    (p_workspace_id, 'Viagens e passeios', 'nao_essencial'),
    (p_workspace_id, 'Academia / Esportes', 'nao_essencial'),
    (p_workspace_id, 'Assinaturas e apps', 'nao_essencial'),
    (p_workspace_id, 'Presentes', 'nao_essencial'),
    (p_workspace_id, 'Pix', 'pagamento'),
    (p_workspace_id, 'Dinheiro', 'pagamento'),
    (p_workspace_id, 'Boleto', 'pagamento'),
    (p_workspace_id, 'Débito', 'pagamento'),
    (p_workspace_id, 'Reserva de Emergência', 'contribuicao'),
    (p_workspace_id, 'Investimentos', 'contribuicao');
end;
$function$;

revoke all on function public.finan_categoria__falha(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.finan_categoria__fechar(uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.finan_categoria__criar(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.finan_categoria__renomear(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.finan_categoria__apagar(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.finan_categoria__ws_da_tela() from public, anon, authenticated;
revoke all on function public.finan_criar_categoria(jsonb) from public, anon;
revoke all on function public.finan_renomear_categoria(uuid, jsonb) from public, anon;
revoke all on function public.finan_apagar_categoria(uuid, jsonb) from public, anon;
revoke all on function public.finan_categoria_uso(uuid) from public, anon;
grant execute on function public.finan_criar_categoria(jsonb) to authenticated;
grant execute on function public.finan_renomear_categoria(uuid, jsonb) to authenticated;
grant execute on function public.finan_apagar_categoria(uuid, jsonb) to authenticated;
grant execute on function public.finan_categoria_uso(uuid) to authenticated;
grant execute on function public.finan_agent_criar_categoria(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_renomear_categoria(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_apagar_categoria(text, uuid, jsonb) to anon, authenticated;
