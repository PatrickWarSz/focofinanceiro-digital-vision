-- ============================================================================
-- API para agentes de IA — etapa 2
-- (editar/apagar lançamentos, pagar e ajustar dívidas, aportar em metas,
--  compromissos previstos)
-- Rode este script UMA VEZ no SQL Editor do Supabase, DEPOIS do
-- 20261215_agent_api.sql. Pode rodar de novo sem problema.
--
-- O isolamento é o mesmo da etapa 1: funções SECURITY DEFINER que recebem a
-- chave do agente, descobrem o workspace e só tocam linhas dele.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Colunas novas
-- ----------------------------------------------------------------------------
-- Liga um aporte à meta que recebeu o valor (a tela só guarda isso em memória
-- e perde o vínculo ao recarregar; aqui fica gravado, para poder reverter).
alter table public.finan_transacoes
  add column if not exists meta_id uuid;

-- Idempotência nos lançamentos do razão da dívida (pagamento e ajuste).
alter table public.finan_dividas_lancamentos
  add column if not exists idempotency_key text;

create unique index if not exists finan_dividas_lanc_idem_uidx
  on public.finan_dividas_lancamentos (workspace_id, idempotency_key)
  where idempotency_key is not null;

-- ----------------------------------------------------------------------------
-- 2. Compromissos previstos (cheques, boletos, entradas combinadas...)
--    Só viram lançamento real quando são pagos/recebidos.
-- ----------------------------------------------------------------------------
create table if not exists public.finan_compromissos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  tipo text not null check (tipo in ('entrada', 'saida')),
  nome text not null,
  valor numeric not null check (valor > 0),
  data date not null,
  status text not null default 'previsto' check (status in ('previsto', 'pago', 'cancelado')),
  categoria_id uuid,
  forma_pagamento text,
  observacao text,
  transacao_id uuid references public.finan_transacoes(id) on delete set null,
  pago_em date,
  origem text not null default 'manual',
  idempotency_key text,
  criado_em timestamptz not null default now()
);

create index if not exists finan_compromissos_ws_data_idx
  on public.finan_compromissos (workspace_id, data);
create unique index if not exists finan_compromissos_idem_uidx
  on public.finan_compromissos (workspace_id, idempotency_key)
  where idempotency_key is not null;

alter table public.finan_compromissos enable row level security;

-- Leitura/escrita pelo app (usuário logado), igual às outras tabelas finan_*.
grant select, insert, update, delete on public.finan_compromissos to authenticated;
grant all on public.finan_compromissos to service_role;
revoke all on public.finan_compromissos from anon;

drop policy if exists "compromissos_select" on public.finan_compromissos;
create policy "compromissos_select" on public.finan_compromissos
  for select to authenticated using (workspace_id = get_my_workspace_id());
drop policy if exists "compromissos_insert" on public.finan_compromissos;
create policy "compromissos_insert" on public.finan_compromissos
  for insert to authenticated with check (workspace_id = get_my_workspace_id());
drop policy if exists "compromissos_update" on public.finan_compromissos;
create policy "compromissos_update" on public.finan_compromissos
  for update to authenticated
  using (workspace_id = get_my_workspace_id()) with check (workspace_id = get_my_workspace_id());
drop policy if exists "compromissos_delete" on public.finan_compromissos;
create policy "compromissos_delete" on public.finan_compromissos
  for delete to authenticated using (workspace_id = get_my_workspace_id());

-- ----------------------------------------------------------------------------
-- 3. Auxiliares internos
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent__hoje()
returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- Grupo da categoria ativa do workspace (null se não existir).
create or replace function public.finan_agent__grupo_cat(p_ws uuid, p_cat uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.grupo from public.finan_categorias c
  where c.id = p_cat and c.workspace_id = p_ws and c.ativo
$$;

revoke all on function public.finan_agent__hoje() from public, anon, authenticated;
revoke all on function public.finan_agent__grupo_cat(uuid, uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Editar lançamento
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_editar_lancamento(p_key text, p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_tx public.finan_transacoes;
  v_chave text;
  v_valor numeric;
  v_desc text;
  v_data date;
  v_forma text;
  v_obs text;
  v_cat uuid;
  v_grupo text;
  v_card uuid;
  v_vinculado boolean;
  v_op text := 'editar_lancamento';
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into v_tx from public.finan_transacoes where id = p_id and workspace_id = ws;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'lancamento_nao_encontrado', 'Lançamento não encontrado neste workspace');
  end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    return public.finan_agent__erro(ws, k.id, v_op, 'nada_para_alterar', 'Informe ao menos um campo para alterar');
  end if;

  for v_chave in select jsonb_object_keys(p_patch) loop
    if v_chave not in ('descricao', 'valor', 'data', 'categoria_id', 'forma_pagamento', 'cartao_id', 'observacao') then
      return public.finan_agent__erro(ws, k.id, v_op, 'campo_desconhecido', 'Campo não editável: ' || v_chave);
    end if;
  end loop;

  -- Pagamento de dívida e aporte em meta mexem em outros saldos: valor, data e
  -- categoria só mudam apagando e lançando de novo pelo endpoint certo.
  v_vinculado := v_tx.meta_id is not null or exists (
    select 1 from public.finan_dividas_lancamentos l where l.transacao_id = p_id and l.workspace_id = ws
  );
  if v_vinculado and (p_patch ? 'valor' or p_patch ? 'data' or p_patch ? 'categoria_id') then
    return public.finan_agent__erro(ws, k.id, v_op, 'lancamento_vinculado',
      'Este lançamento está ligado a uma dívida ou meta. Só descricao, forma_pagamento e observacao podem ser editadas; para mudar valor, data ou categoria apague e lance de novo pelo endpoint da dívida/meta');
  end if;

  v_valor := v_tx.valor; v_desc := v_tx.descricao; v_data := v_tx.data;
  v_forma := v_tx.forma_pagamento; v_obs := v_tx.observacao; v_cat := v_tx.categoria_id; v_card := v_tx.card_id;

  if p_patch ? 'valor' then
    begin v_valor := round((p_patch->>'valor')::numeric, 2); exception when others then v_valor := null; end;
    if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
      return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero');
    end if;
  end if;
  if p_patch ? 'descricao' then
    v_desc := btrim(coalesce(p_patch->>'descricao', ''));
    if v_desc = '' or length(v_desc) > 160 then
      return public.finan_agent__erro(ws, k.id, v_op, 'descricao_invalida', 'descricao é obrigatória (até 160 caracteres)');
    end if;
  end if;
  if p_patch ? 'data' then
    begin v_data := (p_patch->>'data')::date; exception when others then v_data := null; end;
    if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
      return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data deve ser AAAA-MM-DD');
    end if;
  end if;
  if p_patch ? 'forma_pagamento' then
    v_forma := btrim(coalesce(p_patch->>'forma_pagamento', ''));
    if v_forma = '' or length(v_forma) > 60 then
      return public.finan_agent__erro(ws, k.id, v_op, 'forma_pagamento_invalida', 'forma_pagamento é obrigatória');
    end if;
  end if;
  if p_patch ? 'observacao' then
    v_obs := nullif(btrim(coalesce(p_patch->>'observacao', '')), '');
    if v_obs is not null and length(v_obs) > 500 then
      return public.finan_agent__erro(ws, k.id, v_op, 'observacao_invalida', 'observacao deve ter até 500 caracteres');
    end if;
  end if;
  if p_patch ? 'categoria_id' then
    begin v_cat := (p_patch->>'categoria_id')::uuid; exception when others then v_cat := null; end;
    v_grupo := public.finan_agent__grupo_cat(ws, v_cat);
    if v_grupo is null then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_nao_encontrada', 'categoria_id não existe neste workspace');
    end if;
    if v_grupo = 'pagamento' then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_e_forma_de_pagamento',
        'Forma de pagamento não é categoria: use a categoria do que foi comprado');
    end if;
    if (v_tx.tipo = 'entrada' and v_grupo <> 'entrada')
       or (v_tx.tipo = 'saida' and v_grupo not in ('essencial', 'nao_essencial')) then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_incompativel', 'A categoria não combina com o tipo do lançamento');
    end if;
  end if;
  if p_patch ? 'cartao_id' then
    if p_patch->>'cartao_id' is null or btrim(p_patch->>'cartao_id') = '' then
      v_card := null;
    else
      begin v_card := (p_patch->>'cartao_id')::uuid; exception when others then v_card := null; end;
      if v_card is null or not exists (
        select 1 from public.finan_cartoes c where c.id = v_card and c.workspace_id = ws and c.ativo
      ) then
        return public.finan_agent__erro(ws, k.id, v_op, 'cartao_nao_encontrado', 'cartao_id não existe neste workspace');
      end if;
    end if;
  end if;

  update public.finan_transacoes
  set descricao = v_desc, valor = v_valor, data = v_data, categoria_id = v_cat,
      forma_pagamento = v_forma, card_id = v_card, observacao = v_obs
  where id = p_id and workspace_id = ws
  returning * into v_tx;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('transacao_id', p_id, 'campos', (select jsonb_agg(x) from jsonb_object_keys(p_patch) x)));
  return jsonb_build_object('ok', true, 'lancamento', to_jsonb(v_tx));
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Apagar lançamento (com confirmação e reversão dos vínculos)
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_apagar_lancamento(p_key text, p_id uuid, p_confirmar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_tx public.finan_transacoes;
  v_div record;
  v_efeitos jsonb := '[]'::jsonb;
  v_meta_nome text;
  v_comp_nome text;
  v_op text := 'apagar_lancamento';
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into v_tx from public.finan_transacoes where id = p_id and workspace_id = ws;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'lancamento_nao_encontrado', 'Lançamento não encontrado neste workspace');
  end if;

  select d.nome as nome, l.tipo as tipo into v_div
  from public.finan_dividas_lancamentos l
  join public.finan_snowball_debts d on d.id = l.divida_id
  where l.transacao_id = p_id and l.workspace_id = ws
  limit 1;
  if found then
    v_efeitos := v_efeitos || to_jsonb('O pagamento volta a somar no saldo da dívida "' || v_div.nome || '"');
  end if;

  if v_tx.meta_id is not null then
    select nome into v_meta_nome from public.finan_metas where id = v_tx.meta_id and workspace_id = ws;
    if v_meta_nome is not null then
      v_efeitos := v_efeitos || to_jsonb('O aporte sai do guardado da meta "' || v_meta_nome || '"');
    end if;
  end if;

  select nome into v_comp_nome from public.finan_compromissos where transacao_id = p_id and workspace_id = ws limit 1;
  if v_comp_nome is not null then
    v_efeitos := v_efeitos || to_jsonb('O compromisso "' || v_comp_nome || '" volta a ficar previsto');
  end if;

  if not coalesce(p_confirmar, false) then
    perform public.finan_agent__audit(ws, k.id, v_op, 'erro', 'confirmacao_necessaria',
      jsonb_build_object('transacao_id', p_id));
    return jsonb_build_object(
      'ok', false, 'codigo', 'confirmacao_necessaria',
      'mensagem', 'Confirme com o usuário e repita com confirmar=true para apagar este lançamento',
      'lancamento', to_jsonb(v_tx), 'efeitos', v_efeitos
    );
  end if;

  declare
    r record;
  begin
    for r in select divida_id from public.finan_dividas_lancamentos where transacao_id = p_id and workspace_id = ws loop
      delete from public.finan_dividas_lancamentos where transacao_id = p_id and workspace_id = ws and divida_id = r.divida_id;
      perform public.finan_recalc_divida(r.divida_id);
    end loop;
  end;

  if v_tx.meta_id is not null then
    update public.finan_metas set guardado = greatest(0, guardado - v_tx.valor)
    where id = v_tx.meta_id and workspace_id = ws;
  end if;

  update public.finan_compromissos
  set status = 'previsto', transacao_id = null, pago_em = null
  where transacao_id = p_id and workspace_id = ws;

  delete from public.finan_transacoes where id = p_id and workspace_id = ws;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('transacao_id', p_id, 'valor', v_tx.valor, 'efeitos', v_efeitos));
  return jsonb_build_object('ok', true, 'apagado', true, 'lancamento', to_jsonb(v_tx), 'efeitos', v_efeitos);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Pagar dívida (Bola de Neve): razão + saída real, uma única vez
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_pagar_divida(p_key text, p_divida_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  d public.finan_snowball_debts;
  v_op text := 'pagar_divida';
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_quitar boolean := coalesce((p_dados->>'quitar')::boolean, false);
  v_valor numeric;
  v_data date;
  v_cat uuid;
  v_grupo text;
  v_forma text := coalesce(nullif(btrim(coalesce(p_dados->>'forma_pagamento', '')), ''), 'Pix');
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_desc text;
  v_parcela numeric;
  v_led public.finan_dividas_lancamentos;
  v_tx_id uuid;
  v_novo numeric;
  v_hoje date := public.finan_agent__hoje();
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into d from public.finan_snowball_debts where id = p_divida_id and workspace_id = ws and ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'divida_nao_encontrada', 'Dívida não encontrada neste workspace', v_idem);
  end if;

  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres');
  end if;

  -- Repetição com a mesma chave: devolve o pagamento já feito.
  if v_idem is not null then
    select * into v_led from public.finan_dividas_lancamentos where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_led.divida_id <> p_divida_id or v_led.tipo <> 'pagamento' then
        return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_reutilizada', 'Esta idempotency_key já foi usada em outra operação', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('lancamento_id', v_led.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'lancamento_divida', to_jsonb(v_led),
        'transacao_id', v_led.transacao_id, 'valor_atual', d.valor_atual, 'avisos', '[]'::jsonb);
    end if;
  end if;

  if d.valor_atual <= 0 then
    return public.finan_agent__erro(ws, k.id, v_op, 'divida_ja_quitada', 'Esta dívida já está quitada', v_idem);
  end if;

  if v_quitar then
    v_valor := d.valor_atual;
    if p_dados ? 'valor' and nullif(p_dados->>'valor', '') is not null then
      begin
        if round((p_dados->>'valor')::numeric, 2) <> round(d.valor_atual, 2) then
          return public.finan_agent__erro(ws, k.id, v_op, 'valor_diferente_do_saldo',
            'Para quitar, o valor deve ser igual ao saldo atual (' || round(d.valor_atual, 2) || ') ou omitido', v_idem,
            jsonb_build_object('saldo_atual', round(d.valor_atual, 2)));
        end if;
      exception when invalid_text_representation then
        return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor inválido', v_idem);
      end;
    end if;
  else
    begin v_valor := round((p_dados->>'valor')::numeric, 2); exception when others then v_valor := null; end;
    if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
      return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero (ou use quitar=true)', v_idem);
    end if;
    if v_valor > round(d.valor_atual, 2) then
      return public.finan_agent__erro(ws, k.id, v_op, 'valor_maior_que_saldo',
        'O pagamento passa do saldo da dívida. Para quitar use quitar=true', v_idem,
        jsonb_build_object('saldo_atual', round(d.valor_atual, 2)));
    end if;
  end if;

  begin v_data := coalesce(nullif(p_dados->>'data', '')::date, v_hoje); exception when others then v_data := null; end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data deve ser AAAA-MM-DD', v_idem);
  end if;

  begin v_cat := (p_dados->>'categoria_id')::uuid; exception when others then v_cat := null; end;
  v_grupo := public.finan_agent__grupo_cat(ws, v_cat);
  if v_grupo is null then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_nao_encontrada', 'categoria_id não existe neste workspace', v_idem);
  end if;
  if v_grupo not in ('pagamento', 'essencial', 'nao_essencial') then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_incompativel', 'Escolha uma categoria de saída para o pagamento', v_idem);
  end if;

  v_desc := coalesce(nullif(btrim(coalesce(p_dados->>'descricao', '')), ''), 'Pagamento — ' || d.nome);
  v_parcela := case when d.prazo_meses is not null and d.prazo_meses > 0 then round(d.valor_inicial / d.prazo_meses, 2) else d.min_mensal end;

  -- Razão primeiro: a chave única decide quem ganha uma corrida de reenvios.
  insert into public.finan_dividas_lancamentos
    (workspace_id, divida_id, tipo, valor, valor_esperado, data_lancamento, observacao, origem, idempotency_key)
  values (ws, p_divida_id, 'pagamento', v_valor, v_parcela, v_data, v_obs, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_led;

  if not found then
    select * into v_led from public.finan_dividas_lancamentos where workspace_id = ws and idempotency_key = v_idem;
    perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('lancamento_id', v_led.id), v_idem);
    return jsonb_build_object('ok', true, 'criado', false, 'lancamento_divida', to_jsonb(v_led),
      'transacao_id', v_led.transacao_id, 'valor_atual', (select valor_atual from public.finan_snowball_debts where id = p_divida_id),
      'avisos', '[]'::jsonb);
  end if;

  insert into public.finan_transacoes
    (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento, prox_mes, observacao, origem)
  values (ws, v_data, 'saida', v_cat, v_desc, v_valor, v_forma, false, v_obs, 'agente')
  returning id into v_tx_id;

  update public.finan_dividas_lancamentos set transacao_id = v_tx_id where id = v_led.id returning * into v_led;
  v_novo := public.finan_recalc_divida(p_divida_id);

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('divida_id', p_divida_id, 'valor', v_valor, 'transacao_id', v_tx_id, 'saldo', v_novo), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'lancamento_divida', to_jsonb(v_led),
    'transacao_id', v_tx_id, 'valor_atual', v_novo,
    'avisos', case when v_novo <= 0 then jsonb_build_array('divida_quitada') else '[]'::jsonb end);
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Ajustar saldo da dívida (juros, multa, desconto) — não é pagamento
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_ajustar_divida(p_key text, p_divida_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  d public.finan_snowball_debts;
  v_op text := 'ajustar_divida';
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_tipo text := lower(btrim(coalesce(p_dados->>'tipo', '')));
  v_tipo_db text;
  v_valor numeric;
  v_data date;
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_led public.finan_dividas_lancamentos;
  v_novo numeric;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into d from public.finan_snowball_debts where id = p_divida_id and workspace_id = ws and ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'divida_nao_encontrada', 'Dívida não encontrada neste workspace', v_idem);
  end if;

  if v_tipo not in ('aumento', 'reducao') then
    return public.finan_agent__erro(ws, k.id, v_op, 'tipo_invalido', 'tipo deve ser aumento (juros/multa) ou reducao (desconto)', v_idem);
  end if;
  v_tipo_db := case v_tipo when 'aumento' then 'ajuste_aumento' else 'ajuste_reducao' end;

  if v_obs is null or length(v_obs) > 500 then
    return public.finan_agent__erro(ws, k.id, v_op, 'observacao_obrigatoria',
      'Explique o ajuste em observacao (ex.: juros de dezembro, desconto do acordo), até 500 caracteres', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres');
  end if;

  if v_idem is not null then
    select * into v_led from public.finan_dividas_lancamentos where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_led.divida_id <> p_divida_id or v_led.tipo <> v_tipo_db then
        return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_reutilizada', 'Esta idempotency_key já foi usada em outra operação', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('lancamento_id', v_led.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'lancamento_divida', to_jsonb(v_led), 'valor_atual', d.valor_atual);
    end if;
  end if;

  begin v_valor := round((p_dados->>'valor')::numeric, 2); exception when others then v_valor := null; end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  if v_tipo = 'reducao' and v_valor > round(d.valor_atual, 2) then
    return public.finan_agent__erro(ws, k.id, v_op, 'valor_maior_que_saldo', 'A redução passa do saldo atual da dívida', v_idem,
      jsonb_build_object('saldo_atual', round(d.valor_atual, 2)));
  end if;

  begin v_data := coalesce(nullif(p_dados->>'data', '')::date, public.finan_agent__hoje()); exception when others then v_data := null; end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data deve ser AAAA-MM-DD', v_idem);
  end if;

  insert into public.finan_dividas_lancamentos
    (workspace_id, divida_id, tipo, valor, data_lancamento, observacao, origem, idempotency_key)
  values (ws, p_divida_id, v_tipo_db, v_valor, v_data, v_obs, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_led;

  if not found then
    select * into v_led from public.finan_dividas_lancamentos where workspace_id = ws and idempotency_key = v_idem;
    return jsonb_build_object('ok', true, 'criado', false, 'lancamento_divida', to_jsonb(v_led),
      'valor_atual', (select valor_atual from public.finan_snowball_debts where id = p_divida_id));
  end if;

  v_novo := public.finan_recalc_divida(p_divida_id);
  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('divida_id', p_divida_id, 'tipo', v_tipo_db, 'valor', v_valor, 'saldo', v_novo), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'lancamento_divida', to_jsonb(v_led), 'valor_atual', v_novo);
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Aporte em meta: saída real + soma no guardado, juntos
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_contribuir_meta(p_key text, p_meta_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  m public.finan_metas;
  v_op text := 'contribuir_meta';
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_valor numeric;
  v_data date;
  v_cat uuid;
  v_grupo text;
  v_forma text := coalesce(nullif(btrim(coalesce(p_dados->>'forma_pagamento', '')), ''), 'Pix');
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_tx public.finan_transacoes;
  v_avisos jsonb := '[]'::jsonb;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into m from public.finan_metas where id = p_meta_id and workspace_id = ws and ativo;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'meta_nao_encontrada', 'Meta não encontrada neste workspace', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres');
  end if;

  if v_idem is not null then
    select * into v_tx from public.finan_transacoes where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_tx.meta_id is distinct from p_meta_id then
        return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_reutilizada', 'Esta idempotency_key já foi usada em outra operação', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('transacao_id', v_tx.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'lancamento', to_jsonb(v_tx),
        'meta', jsonb_build_object('id', m.id, 'nome', m.nome, 'alvo', m.alvo, 'guardado', m.guardado), 'avisos', '[]'::jsonb);
    end if;
  end if;

  begin v_valor := round((p_dados->>'valor')::numeric, 2); exception when others then v_valor := null; end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;

  begin v_data := coalesce(nullif(p_dados->>'data', '')::date, public.finan_agent__hoje()); exception when others then v_data := null; end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data deve ser AAAA-MM-DD', v_idem);
  end if;

  begin v_cat := (p_dados->>'categoria_id')::uuid; exception when others then v_cat := null; end;
  v_grupo := public.finan_agent__grupo_cat(ws, v_cat);
  if v_grupo is distinct from 'contribuicao' then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_incompativel',
      'Aporte usa uma categoria do grupo Contribuições/Metas', v_idem);
  end if;

  insert into public.finan_transacoes
    (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento, prox_mes, observacao, origem, idempotency_key, meta_id)
  values (ws, v_data, 'saida', v_cat,
    coalesce(nullif(btrim(coalesce(p_dados->>'descricao', '')), ''), 'Aporte — ' || m.nome),
    v_valor, v_forma, false, v_obs, 'agente', v_idem, p_meta_id)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_tx;

  if not found then
    select * into v_tx from public.finan_transacoes where workspace_id = ws and idempotency_key = v_idem;
    return jsonb_build_object('ok', true, 'criado', false, 'lancamento', to_jsonb(v_tx),
      'meta', jsonb_build_object('id', m.id, 'nome', m.nome, 'alvo', m.alvo, 'guardado', m.guardado), 'avisos', '[]'::jsonb);
  end if;

  update public.finan_metas set guardado = guardado + v_valor where id = p_meta_id returning * into m;
  if m.guardado >= m.alvo then v_avisos := v_avisos || to_jsonb('meta_atingida'::text); end if;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('meta_id', p_meta_id, 'valor', v_valor, 'transacao_id', v_tx.id), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'lancamento', to_jsonb(v_tx),
    'meta', jsonb_build_object('id', m.id, 'nome', m.nome, 'alvo', m.alvo, 'guardado', m.guardado), 'avisos', v_avisos);
end;
$$;

-- ----------------------------------------------------------------------------
-- 9. Compromissos previstos
-- ----------------------------------------------------------------------------
create or replace function public.finan_agent_criar_compromisso(p_key text, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_op text := 'criar_compromisso';
  v_idem text := nullif(btrim(coalesce(p_dados->>'idempotency_key', '')), '');
  v_tipo text := lower(btrim(coalesce(p_dados->>'tipo', 'saida')));
  v_nome text := btrim(coalesce(p_dados->>'nome', ''));
  v_valor numeric;
  v_data date;
  v_cat uuid;
  v_grupo text;
  v_forma text := nullif(btrim(coalesce(p_dados->>'forma_pagamento', '')), '');
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_row public.finan_compromissos;
  v_dups jsonb;
  v_avisos jsonb := '[]'::jsonb;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  if v_tipo not in ('entrada', 'saida') then
    return public.finan_agent__erro(ws, k.id, v_op, 'tipo_invalido', 'tipo deve ser entrada ou saida', v_idem);
  end if;
  if v_nome = '' or length(v_nome) > 120 then
    return public.finan_agent__erro(ws, k.id, v_op, 'nome_invalido', 'nome é obrigatório (até 120 caracteres)', v_idem);
  end if;
  begin v_valor := round((p_dados->>'valor')::numeric, 2); exception when others then v_valor := null; end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero', v_idem);
  end if;
  begin v_data := (p_dados->>'data')::date; exception when others then v_data := null; end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data (vencimento) é obrigatória, no formato AAAA-MM-DD', v_idem);
  end if;
  if v_obs is not null and length(v_obs) > 500 then
    return public.finan_agent__erro(ws, k.id, v_op, 'observacao_invalida', 'observacao deve ter até 500 caracteres', v_idem);
  end if;
  if v_idem is not null and length(v_idem) > 120 then
    return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_invalida', 'idempotency_key deve ter até 120 caracteres');
  end if;

  if nullif(p_dados->>'categoria_id', '') is not null then
    begin v_cat := (p_dados->>'categoria_id')::uuid; exception when others then v_cat := null; end;
    v_grupo := public.finan_agent__grupo_cat(ws, v_cat);
    if v_grupo is null then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_nao_encontrada', 'categoria_id não existe neste workspace', v_idem);
    end if;
    if v_grupo = 'pagamento' then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_e_forma_de_pagamento',
        'Forma de pagamento não é categoria: use a categoria do que será comprado/recebido', v_idem);
    end if;
    if (v_tipo = 'entrada' and v_grupo <> 'entrada') or (v_tipo = 'saida' and v_grupo not in ('essencial', 'nao_essencial')) then
      return public.finan_agent__erro(ws, k.id, v_op, 'categoria_incompativel', 'A categoria não combina com o tipo do compromisso', v_idem);
    end if;
  end if;

  if v_idem is not null then
    select * into v_row from public.finan_compromissos where workspace_id = ws and idempotency_key = v_idem;
    if found then
      if v_row.tipo <> v_tipo or v_row.valor <> v_valor or v_row.data <> v_data then
        return public.finan_agent__erro(ws, k.id, v_op, 'idempotency_key_reutilizada', 'Esta idempotency_key já foi usada com outros dados', v_idem);
      end if;
      perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('compromisso_id', v_row.id), v_idem);
      return jsonb_build_object('ok', true, 'criado', false, 'compromisso', to_jsonb(v_row), 'avisos', '[]'::jsonb);
    end if;
  end if;

  select coalesce(jsonb_agg(c.id), '[]'::jsonb) into v_dups
  from public.finan_compromissos c
  where c.workspace_id = ws and c.status = 'previsto' and c.tipo = v_tipo and c.valor = v_valor
    and c.data = v_data and lower(c.nome) = lower(v_nome);
  if jsonb_array_length(v_dups) > 0 then
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('codigo', 'possivel_duplicado', 'compromisso_ids', v_dups));
  end if;

  insert into public.finan_compromissos
    (workspace_id, tipo, nome, valor, data, categoria_id, forma_pagamento, observacao, origem, idempotency_key)
  values (ws, v_tipo, v_nome, v_valor, v_data, v_cat, v_forma, v_obs, 'agente', v_idem)
  on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
  returning * into v_row;

  if not found then
    select * into v_row from public.finan_compromissos where workspace_id = ws and idempotency_key = v_idem;
    return jsonb_build_object('ok', true, 'criado', false, 'compromisso', to_jsonb(v_row), 'avisos', '[]'::jsonb);
  end if;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null, jsonb_build_object('compromisso_id', v_row.id, 'valor', v_valor), v_idem);
  return jsonb_build_object('ok', true, 'criado', true, 'compromisso', to_jsonb(v_row), 'avisos', v_avisos);
end;
$$;

-- Lista compromissos. p_status: abertos (padrão: previstos + atrasados), previsto,
-- atrasado, pago, cancelado ou todos. p_mes: 'AAAA-MM' (opcional).
create or replace function public.finan_agent_compromissos(p_key text, p_status text default 'abertos', p_mes text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  v_hoje date := public.finan_agent__hoje();
  v_status text := lower(coalesce(nullif(btrim(p_status), ''), 'abertos'));
  v_ini date;
  v_fim date;
begin
  k := public.finan_agent__auth(p_key, 'read');
  ws := k.workspace_id;

  if v_status not in ('abertos', 'previsto', 'atrasado', 'pago', 'cancelado', 'todos') then
    raise exception 'status_invalido' using errcode = '22023';
  end if;
  if p_mes is not null then
    if p_mes !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'mes_invalido' using errcode = '22023';
    end if;
    v_ini := (p_mes || '-01')::date;
    v_fim := (v_ini + interval '1 month')::date;
  end if;

  perform public.finan_agent__audit(ws, k.id, 'compromissos', 'ok', null, jsonb_build_object('status', v_status, 'mes', p_mes));

  return coalesce((
    select jsonb_agg(
      to_jsonb(c) || jsonb_build_object(
        'situacao', case when c.status = 'previsto' and c.data < v_hoje then 'atrasado' else c.status end,
        'dias_para_vencer', (c.data - v_hoje)
      ) order by c.data, c.criado_em)
    from public.finan_compromissos c
    where c.workspace_id = ws
      and (v_ini is null or (c.data >= v_ini and c.data < v_fim))
      and case v_status
        when 'todos' then true
        when 'abertos' then c.status = 'previsto'
        when 'previsto' then c.status = 'previsto' and c.data >= v_hoje
        when 'atrasado' then c.status = 'previsto' and c.data < v_hoje
        else c.status = v_status
      end
  ), '[]'::jsonb);
end;
$$;

-- Pagar/receber: cria o lançamento real e marca o compromisso como pago.
create or replace function public.finan_agent_pagar_compromisso(p_key text, p_id uuid, p_dados jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  c public.finan_compromissos;
  v_op text := 'pagar_compromisso';
  v_valor numeric;
  v_data date;
  v_cat uuid;
  v_grupo text;
  v_forma text;
  v_obs text := nullif(btrim(coalesce(p_dados->>'observacao', '')), '');
  v_tx public.finan_transacoes;
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into c from public.finan_compromissos where id = p_id and workspace_id = ws for update;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'compromisso_nao_encontrado', 'Compromisso não encontrado neste workspace');
  end if;
  if c.status = 'cancelado' then
    return public.finan_agent__erro(ws, k.id, v_op, 'compromisso_cancelado', 'Este compromisso foi cancelado');
  end if;
  if c.status = 'pago' then
    select * into v_tx from public.finan_transacoes where id = c.transacao_id and workspace_id = ws;
    perform public.finan_agent__audit(ws, k.id, v_op, 'ok', 'repetido', jsonb_build_object('compromisso_id', p_id));
    return jsonb_build_object('ok', true, 'criado', false, 'compromisso', to_jsonb(c), 'lancamento', to_jsonb(v_tx));
  end if;

  begin v_valor := coalesce(round(nullif(p_dados->>'valor', '')::numeric, 2), c.valor); exception when others then v_valor := null; end;
  if v_valor is null or v_valor <= 0 or v_valor >= 1000000000 then
    return public.finan_agent__erro(ws, k.id, v_op, 'valor_invalido', 'valor deve ser maior que zero');
  end if;
  begin v_data := coalesce(nullif(p_dados->>'data', '')::date, public.finan_agent__hoje()); exception when others then v_data := null; end;
  if v_data is null or v_data < date '2000-01-01' or v_data > date '2100-12-31' then
    return public.finan_agent__erro(ws, k.id, v_op, 'data_invalida', 'data (do débito/recebimento) deve ser AAAA-MM-DD');
  end if;

  begin v_cat := coalesce(nullif(p_dados->>'categoria_id', '')::uuid, c.categoria_id); exception when others then v_cat := null; end;
  if v_cat is null then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_obrigatoria',
      'Informe a categoria do lançamento (o compromisso não tem categoria)');
  end if;
  v_grupo := public.finan_agent__grupo_cat(ws, v_cat);
  if v_grupo is null then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_nao_encontrada', 'categoria_id não existe neste workspace');
  end if;
  if v_grupo = 'pagamento' then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_e_forma_de_pagamento',
      'Forma de pagamento não é categoria: use a categoria do que foi comprado/recebido');
  end if;
  if (c.tipo = 'entrada' and v_grupo <> 'entrada') or (c.tipo = 'saida' and v_grupo not in ('essencial', 'nao_essencial')) then
    return public.finan_agent__erro(ws, k.id, v_op, 'categoria_incompativel', 'A categoria não combina com o tipo do compromisso');
  end if;

  v_forma := coalesce(nullif(btrim(coalesce(p_dados->>'forma_pagamento', '')), ''), c.forma_pagamento);
  if v_forma is null then
    return public.finan_agent__erro(ws, k.id, v_op, 'forma_pagamento_obrigatoria', 'Informe forma_pagamento (ex.: Pix, Débito)');
  end if;

  insert into public.finan_transacoes
    (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento, prox_mes, observacao, origem)
  values (ws, v_data, c.tipo, v_cat, c.nome, v_valor, v_forma, false, coalesce(v_obs, c.observacao), 'agente')
  returning * into v_tx;

  update public.finan_compromissos
  set status = 'pago', transacao_id = v_tx.id, pago_em = v_data
  where id = p_id returning * into c;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null,
    jsonb_build_object('compromisso_id', p_id, 'transacao_id', v_tx.id, 'valor', v_valor));
  return jsonb_build_object('ok', true, 'criado', true, 'compromisso', to_jsonb(c), 'lancamento', to_jsonb(v_tx));
end;
$$;

create or replace function public.finan_agent_cancelar_compromisso(p_key text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k public.finan_agent_keys;
  ws uuid;
  c public.finan_compromissos;
  v_op text := 'cancelar_compromisso';
begin
  k := public.finan_agent__auth(p_key, 'write');
  ws := k.workspace_id;

  select * into c from public.finan_compromissos where id = p_id and workspace_id = ws for update;
  if not found then
    return public.finan_agent__erro(ws, k.id, v_op, 'compromisso_nao_encontrado', 'Compromisso não encontrado neste workspace');
  end if;
  if c.status = 'pago' then
    return public.finan_agent__erro(ws, k.id, v_op, 'compromisso_ja_pago',
      'Compromisso já pago: para desfazer, apague o lançamento gerado (ele volta a ficar previsto)');
  end if;
  if c.status = 'previsto' then
    update public.finan_compromissos set status = 'cancelado' where id = p_id returning * into c;
  end if;

  perform public.finan_agent__audit(ws, k.id, v_op, 'ok', null, jsonb_build_object('compromisso_id', p_id));
  return jsonb_build_object('ok', true, 'compromisso', to_jsonb(c));
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. Permissões
-- ----------------------------------------------------------------------------
revoke all on function public.finan_agent_editar_lancamento(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_apagar_lancamento(text, uuid, boolean) from public;
revoke all on function public.finan_agent_pagar_divida(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_ajustar_divida(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_contribuir_meta(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_criar_compromisso(text, jsonb) from public;
revoke all on function public.finan_agent_compromissos(text, text, text) from public;
revoke all on function public.finan_agent_pagar_compromisso(text, uuid, jsonb) from public;
revoke all on function public.finan_agent_cancelar_compromisso(text, uuid) from public;

grant execute on function public.finan_agent_editar_lancamento(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_apagar_lancamento(text, uuid, boolean) to anon, authenticated;
grant execute on function public.finan_agent_pagar_divida(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_ajustar_divida(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_contribuir_meta(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_criar_compromisso(text, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_compromissos(text, text, text) to anon, authenticated;
grant execute on function public.finan_agent_pagar_compromisso(text, uuid, jsonb) to anon, authenticated;
grant execute on function public.finan_agent_cancelar_compromisso(text, uuid) to anon, authenticated;
