-- ============================================================================
-- API para agentes de IA — Pacote E, parte 2: cartões, pagamento de fatura e fatura inicial
--
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS dos scripts 20261215 a 20261221.
-- Pode rodar de novo sem problema.
--
-- ANTES DE RODAR, confira:
--   select to_regclass('public.finan_cartoes'), to_regclass('public.finan_faturas_cartao'),
--          to_regclass('public.finan_cartao_fatura_inicial'), to_regclass('public.finan_agent_keys');
--   -- nenhuma coluna pode vir vazia
--   select to_regclass('public.finan_fatura_pagamentos');   -- deve ser NULL na 1ª vez
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'finan_cartoes'
--      and column_name in ('dia_fechamento','dia_vencimento','limite','ativo');   -- 4 linhas
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'finan_cartao_fatura_inicial'
--      and column_name in ('workspace_id','card_id','ano','mes','valor');         -- 5 linhas
--   select 1 from pg_constraint c join pg_class t on t.oid = c.conrelid
--    where t.relname = 'finan_cartao_fatura_inicial' and c.contype in ('u','p')
--      and pg_get_constraintdef(c.oid) ilike '%card_id, ano, mes%';               -- 1 linha
--
-- O QUE MUDA NO BANCO: cria UMA tabela nova (finan_fatura_pagamentos) e funções novas.
-- Nenhuma tabela nem dado existente é alterado. Pagamentos de fatura que já estão em
-- finan_faturas_cartao.valor_pago continuam valendo: o app SOMA os dois (o valor antigo
-- + os pagamentos novos), então o "Pago" que você vê hoje não muda.
--
-- O mês do pagamento é o mês em que ele conta nas saídas e baixa a "Fatura anterior" daquele
-- mês (coluna "Pago" da tabela Fatura dos cartões). Não é o mês da fatura que foi paga.
--
-- Por que um registro por pagamento: para o pagamento ter valor, data e origem, poder ser
-- apagado sozinho e poder ser reenviado sem contar duas vezes (idempotency_key).
-- ============================================================================

create table if not exists public.finan_fatura_pagamentos (
  id uuid primary key default gen_random_uuid(),
  -- A tela não envia workspace_id: o banco preenche com o do usuário logado (igual às outras tabelas).
  workspace_id uuid not null default public.get_my_workspace_id(),
  card_id uuid not null,
  ano int not null check (ano between 2000 and 2100),
  mes int not null check (mes between 1 and 12),            -- mês em que o pagamento CONTA (coluna "Pago" da tela)
  data date not null,                                        -- dia em que o dinheiro saiu
  valor numeric not null check (valor > 0 and valor < 1000000000),
  origem text not null default 'manual',                     -- 'manual' (tela) ou 'agente'
  idempotency_key text,
  criado_em timestamptz not null default now()
);
create index if not exists finan_fatura_pagamentos_ws_idx
  on public.finan_fatura_pagamentos (workspace_id, ano, mes, card_id);
create unique index if not exists finan_fatura_pagamentos_idem_uidx
  on public.finan_fatura_pagamentos (workspace_id, idempotency_key) where idempotency_key is not null;

alter table public.finan_fatura_pagamentos enable row level security;
grant select, insert, update, delete on public.finan_fatura_pagamentos to authenticated;
grant all on public.finan_fatura_pagamentos to service_role;
revoke all on public.finan_fatura_pagamentos from anon;

drop policy if exists "fatura_pagamentos_select" on public.finan_fatura_pagamentos;
create policy "fatura_pagamentos_select" on public.finan_fatura_pagamentos
  for select to authenticated using (workspace_id = get_my_workspace_id());
drop policy if exists "fatura_pagamentos_insert" on public.finan_fatura_pagamentos;
create policy "fatura_pagamentos_insert" on public.finan_fatura_pagamentos
  for insert to authenticated with check (workspace_id = get_my_workspace_id());
drop policy if exists "fatura_pagamentos_update" on public.finan_fatura_pagamentos;
create policy "fatura_pagamentos_update" on public.finan_fatura_pagamentos
  for update to authenticated
  using (workspace_id = get_my_workspace_id()) with check (workspace_id = get_my_workspace_id());
drop policy if exists "fatura_pagamentos_delete" on public.finan_fatura_pagamentos;
create policy "fatura_pagamentos_delete" on public.finan_fatura_pagamentos
  for delete to authenticated using (workspace_id = get_my_workspace_id());

-- ----------------------------------------------------------------------------
-- Criar cartão
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_cartao(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_nome text := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
  v_fech int; v_venc int; v_lim numeric;
  v_exist record;
  v_id uuid;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_cartoes:' || ws::text));

  if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'nome_invalido', 'O nome do cartão é obrigatório e deve ter até 60 caracteres.');
  end if;
  begin
    v_fech := nullif(p_dados->>'dia_fechamento', '')::int;
    v_venc := nullif(p_dados->>'dia_vencimento', '')::int;
  exception when others then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'dia_invalido', 'Os dias de fechamento e de vencimento devem ser números de 1 a 31.');
  end;
  if (v_fech is not null and (v_fech < 1 or v_fech > 31)) or (v_venc is not null and (v_venc < 1 or v_venc > 31)) then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'dia_invalido', 'Os dias de fechamento e de vencimento devem ser de 1 a 31.');
  end if;
  begin
    v_lim := nullif(p_dados->>'limite', '')::numeric;
  exception when others then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'limite_invalido', 'O limite deve ser um valor em reais maior que zero.');
  end;
  if v_lim is not null and (v_lim <= 0 or v_lim >= 1000000000) then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'limite_invalido', 'O limite deve ser um valor em reais maior que zero.');
  end if;
  if v_lim is not null then v_lim := round(v_lim, 2); end if;

  select c.id, c.nome into v_exist from public.finan_cartoes c
   where c.workspace_id = ws and c.ativo and public.finan_agent__norm(c.nome) = public.finan_agent__norm(v_nome);
  if found then
    return public.finan_agent__erro(ws, k.id, 'criar_cartao', 'cartao_duplicado',
      'Já existe o cartão "' || v_exist.nome || '". Use esse ou escolha outro nome.', null,
      jsonb_build_object('cartao', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome)));
  end if;

  v_id := gen_random_uuid();
  insert into public.finan_cartoes (id, workspace_id, nome, dia_fechamento, dia_vencimento, limite, ativo)
  values (v_id, ws, v_nome, v_fech, v_venc, v_lim, true);

  perform public.finan_agent__audit(ws, k.id, 'criar_cartao', 'ok', null, jsonb_build_object('cartao_id', v_id, 'nome', v_nome));
  return jsonb_build_object('ok', true, 'criado', true,
    'cartao', jsonb_build_object('id', v_id, 'nome', v_nome, 'dia_fechamento', v_fech, 'dia_vencimento', v_venc, 'limite', v_lim));
end;
$$;

-- ----------------------------------------------------------------------------
-- Editar cartão (só os campos enviados; null limpa fechamento, vencimento ou limite)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_editar_cartao(p_key text, p_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  c record;
  v_nome text;
  v_fech int; v_venc int; v_lim numeric;
  v_tem_nome boolean := p_dados ? 'nome';
  v_tem_fech boolean := p_dados ? 'dia_fechamento';
  v_tem_venc boolean := p_dados ? 'dia_vencimento';
  v_tem_lim boolean := p_dados ? 'limite';
  v_exist record;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  perform pg_advisory_xact_lock(hashtext('finan_cartoes:' || ws::text));

  select * into c from public.finan_cartoes x where x.id = p_id and x.workspace_id = ws and x.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'cartao_nao_encontrado', 'Cartão não encontrado neste workspace.');
  end if;
  if not (v_tem_nome or v_tem_fech or v_tem_venc or v_tem_lim) then
    return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'nada_para_alterar',
      'Envie pelo menos um campo: nome, dia_fechamento, dia_vencimento ou limite (null limpa).');
  end if;

  v_nome := c.nome; v_fech := c.dia_fechamento; v_venc := c.dia_vencimento; v_lim := c.limite;

  if v_tem_nome then
    v_nome := btrim(regexp_replace(coalesce(p_dados->>'nome', ''), '\s+', ' ', 'g'));
    if v_nome = '' or length(v_nome) > 60 or v_nome ~ '[[:cntrl:]]' then
      return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'nome_invalido', 'O nome do cartão é obrigatório e deve ter até 60 caracteres.');
    end if;
    select x.id, x.nome into v_exist from public.finan_cartoes x
     where x.workspace_id = ws and x.ativo and x.id <> p_id
       and public.finan_agent__norm(x.nome) = public.finan_agent__norm(v_nome);
    if found then
      return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'cartao_duplicado',
        'Já existe o cartão "' || v_exist.nome || '". Escolha outro nome.', null,
        jsonb_build_object('cartao', jsonb_build_object('id', v_exist.id, 'nome', v_exist.nome)));
    end if;
  end if;
  begin
    if v_tem_fech then v_fech := nullif(p_dados->>'dia_fechamento', '')::int; end if;
    if v_tem_venc then v_venc := nullif(p_dados->>'dia_vencimento', '')::int; end if;
  exception when others then
    return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'dia_invalido', 'Os dias de fechamento e de vencimento devem ser números de 1 a 31.');
  end;
  if (v_fech is not null and (v_fech < 1 or v_fech > 31)) or (v_venc is not null and (v_venc < 1 or v_venc > 31)) then
    return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'dia_invalido', 'Os dias de fechamento e de vencimento devem ser de 1 a 31.');
  end if;
  if v_tem_lim then
    begin
      v_lim := nullif(p_dados->>'limite', '')::numeric;
    exception when others then
      return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'limite_invalido', 'O limite deve ser um valor em reais maior que zero (ou null para limpar).');
    end;
    if v_lim is not null and (v_lim <= 0 or v_lim >= 1000000000) then
      return public.finan_agent__erro(ws, k.id, 'editar_cartao', 'limite_invalido', 'O limite deve ser um valor em reais maior que zero (ou null para limpar).');
    end if;
    if v_lim is not null then v_lim := round(v_lim, 2); end if;
  end if;

  update public.finan_cartoes set nome = v_nome, dia_fechamento = v_fech, dia_vencimento = v_venc, limite = v_lim
   where id = p_id and workspace_id = ws;

  perform public.finan_agent__audit(ws, k.id, 'editar_cartao', 'ok', null,
    jsonb_build_object('cartao_id', p_id, 'nome', v_nome));
  return jsonb_build_object('ok', true,
    'cartao', jsonb_build_object('id', p_id, 'nome', v_nome, 'dia_fechamento', v_fech, 'dia_vencimento', v_venc, 'limite', v_lim));
end;
$$;

-- ----------------------------------------------------------------------------
-- Registrar pagamento de fatura (um registro por pagamento; idempotente)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_registrar_pagamento_fatura(p_key text, p_card uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_card record;
  v_ano int; v_mes int;
  v_valor numeric;
  v_data date;
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_row public.finan_fatura_pagamentos;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_avisos jsonb := '[]'::jsonb;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select c.id, c.nome into v_card from public.finan_cartoes c where c.id = p_card and c.workspace_id = ws and c.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'cartao_nao_encontrado', 'Cartão não encontrado neste workspace.', v_idem);
  end if;
  begin
    v_ano := (p_dados->>'ano')::int; v_mes := (p_dados->>'mes')::int;
  exception when others then
    v_ano := null; v_mes := null;
  end;
  if v_ano is null or v_ano < 2000 or v_ano > 2100 or v_mes is null or v_mes < 1 or v_mes > 12 then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'periodo_invalido', 'mes deve ser um mês válido no formato AAAA-MM', v_idem);
  end if;
  begin
    v_valor := (p_dados->>'valor')::numeric;
  exception when others then
    v_valor := null;
  end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  v_valor := round(v_valor, 2);
  if v_valor <= 0 then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres');
  end if;
  begin
    v_data := coalesce(nullif(p_dados->>'data', '')::date, v_hoje);
  exception when others then
    v_data := null;
  end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'data_invalida', 'data deve ser uma data válida no formato AAAA-MM-DD', v_idem);
  end if;
  if v_data > v_hoje then v_avisos := v_avisos || to_jsonb('data_futura'::text); end if;

  if v_idem is not null then
    select * into v_row from public.finan_fatura_pagamentos where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_row.card_id <> p_card or v_row.ano <> v_ano or v_row.mes <> v_mes or v_row.valor <> v_valor or v_row.data <> v_data then
        return public.finan_agent__erro(ws, k.id, 'registrar_pagamento_fatura', 'idempotency_key_reutilizada', 'Esta idempotency_key já foi usada com outros dados', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, 'registrar_pagamento_fatura', 'ok', 'repetido', jsonb_build_object('pagamento_id', v_row.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'pagamento', to_jsonb(v_row) - 'workspace_id' - 'idempotency_key', 'avisos', v_avisos);
    end if;
  end if;

  insert into public.finan_fatura_pagamentos (workspace_id, card_id, ano, mes, data, valor, origem, idempotency_key)
  values (ws, p_card, v_ano, v_mes, v_data, v_valor, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_row;
  if not found then
    select * into v_row from public.finan_fatura_pagamentos where workspace_id = ws and idempotency_key = v_idem;
    perform public.finan_agent__audit(ws, k.id, 'registrar_pagamento_fatura', 'ok', 'repetido', jsonb_build_object('pagamento_id', v_row.id), v_idem);
    return jsonb_build_object('ok', true, 'criado', false, 'pagamento', to_jsonb(v_row) - 'workspace_id' - 'idempotency_key', 'avisos', v_avisos);
  end if;

  perform public.finan_agent__audit(ws, k.id, 'registrar_pagamento_fatura', 'ok', null,
    jsonb_build_object('pagamento_id', v_row.id, 'cartao', v_card.nome, 'valor', v_valor, 'mes', v_ano || '-' || lpad(v_mes::text, 2, '0')), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'pagamento', to_jsonb(v_row) - 'workspace_id' - 'idempotency_key', 'avisos', v_avisos);
end;
$$;

-- ----------------------------------------------------------------------------
-- Apagar um pagamento de fatura (desfaz o "pago" e a saída do mês, porque os dois vêm dele)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_apagar_pagamento_fatura(p_key text, p_card uuid, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_row public.finan_fatura_pagamentos;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  delete from public.finan_fatura_pagamentos where id = p_id and card_id = p_card and workspace_id = ws returning * into v_row;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'apagar_pagamento_fatura', 'pagamento_nao_encontrado', 'Pagamento não encontrado para este cartão.');
  end if;
  perform public.finan_agent__audit(ws, k.id, 'apagar_pagamento_fatura', 'ok', null,
    jsonb_build_object('pagamento_id', p_id, 'valor', v_row.valor));
  return jsonb_build_object('ok', true, 'apagado', true, 'pagamento', to_jsonb(v_row) - 'workspace_id' - 'idempotency_key');
end;
$$;

-- ----------------------------------------------------------------------------
-- Fatura inicial do mês (o valor que a tela digita no cadastro do cartão)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_ajustar_fatura_inicial(p_key text, p_card uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_card record;
  v_ano int; v_mes int;
  v_valor numeric;
  v_anterior numeric;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;
  select c.id, c.nome into v_card from public.finan_cartoes c where c.id = p_card and c.workspace_id = ws and c.ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, 'ajustar_fatura_inicial', 'cartao_nao_encontrado', 'Cartão não encontrado neste workspace.');
  end if;
  begin
    v_ano := (p_dados->>'ano')::int; v_mes := (p_dados->>'mes')::int;
  exception when others then
    v_ano := null; v_mes := null;
  end;
  if v_ano is null or v_ano < 2000 or v_ano > 2100 or v_mes is null or v_mes < 1 or v_mes > 12 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_fatura_inicial', 'periodo_invalido', 'periodo deve ser um mês válido no formato AAAA-MM');
  end if;
  begin
    v_valor := (p_dados->>'valor')::numeric;
  exception when others then
    v_valor := null;
  end;
  if v_valor is null or v_valor < 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, 'ajustar_fatura_inicial', 'valor_invalido', 'A fatura inicial deve ser zero ou maior (zero limpa).');
  end if;
  v_valor := round(v_valor, 2);

  select valor into v_anterior from public.finan_cartao_fatura_inicial where card_id = p_card and ano = v_ano and mes = v_mes;
  insert into public.finan_cartao_fatura_inicial (workspace_id, card_id, ano, mes, valor)
  values (ws, p_card, v_ano, v_mes, v_valor)
  on conflict (card_id, ano, mes) do update set valor = excluded.valor;

  perform public.finan_agent__audit(ws, k.id, 'ajustar_fatura_inicial', 'ok', null,
    jsonb_build_object('cartao', v_card.nome, 'ano', v_ano, 'mes', v_mes, 'de', v_anterior, 'para', v_valor));
  return jsonb_build_object('ok', true, 'ano', v_ano, 'mes', v_mes, 'valor', v_valor, 'anterior', v_anterior);
end;
$$;

-- Pagamentos de um ano (a API soma ao "pago" de cada fatura, como a tela)
create or replace function public.finan_agent_fatura_pagamentos(p_key text, p_ano int)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
begin
  k := public.finan_agent__auth(p_key, 'read');
  if p_ano is null or p_ano < 2000 or p_ano > 2100 then
    raise exception 'ano_invalido' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(p) - 'workspace_id' - 'idempotency_key' order by p.data, p.criado_em)
    from public.finan_fatura_pagamentos p where p.workspace_id = k.workspace_id and p.ano = p_ano
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.finan_agent_criar_cartao(text, jsonb) from public;
revoke all on function public.finan_agent_editar_cartao(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_registrar_pagamento_fatura(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_apagar_pagamento_fatura(text, uuid, uuid) from public;
revoke all on function public.finan_agent_ajustar_fatura_inicial(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_fatura_pagamentos(text, int) from public;
grant execute on function public.finan_agent_criar_cartao(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_editar_cartao(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_registrar_pagamento_fatura(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_apagar_pagamento_fatura(text, uuid, uuid) to anon, authenticated;
grant execute on function public.finan_agent_ajustar_fatura_inicial(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_fatura_pagamentos(text, int) to anon, authenticated;
