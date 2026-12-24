-- Testes dos cartões, pagamento de fatura e fatura inicial (Pacote E). Rodar só em Postgres LOCAL (db/testes/README.md).
\set ON_ERROR_STOP on
begin;

create function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALHOU: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;
create function pg_temp.espera_erro(sqlstate_esperado text, comando text, msg text) returns void language plpgsql as $$
declare v_state text;
begin
  begin execute comando;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state = sqlstate_esperado then raise notice 'ok: %', msg; return; end if;
    raise exception 'FALHOU: % (esperava %, veio % / %)', msg, sqlstate_esperado, v_state, sqlerrm;
  end;
  raise exception 'FALHOU: % (não deu erro)', msg;
end $$;

create temp table ctx as select gen_random_uuid() as wa, gen_random_uuid() as wb, gen_random_uuid() as wc,
  'ffk_' || repeat('a', 60) as k_w, 'ffk_' || repeat('b', 60) as k_r,
  'ffk_' || repeat('c', 60) as k_b, 'ffk_' || repeat('d', 60) as k_c;
insert into workspaces (id, status_assinatura, data_vencimento, modulos_ativos)
select wa, 'active', now() + interval '10 days', '["foco_financeiro"]'::jsonb from ctx
union all select wb, 'active', now() + interval '10 days', '["foco_financeiro"]'::jsonb from ctx
union all select wc, 'canceled', now() - interval '1 day', '["foco_financeiro"]'::jsonb from ctx;
insert into finan_agent_keys (workspace_id, nome, prefixo, key_hash, escopos)
select wa, 'escrita', 'ffk_aaaa', encode(sha256(convert_to(k_w,'utf8')),'hex'), array['read','write'] from ctx
union all select wa, 'leitura', 'ffk_bbbb', encode(sha256(convert_to(k_r,'utf8')),'hex'), array['read'] from ctx
union all select wb, 'outra', 'ffk_cccc', encode(sha256(convert_to(k_b,'utf8')),'hex'), array['read','write'] from ctx
union all select wc, 'vencida', 'ffk_dddd', encode(sha256(convert_to(k_c,'utf8')),'hex'), array['read','write'] from ctx;
insert into finan_categorias (workspace_id, nome, grupo)
select wa, n, g from ctx, (values ('Mercado','essencial'),('Lazer','nao_essencial'),('Salário','entrada'),('Pix','pagamento'),('Reserva','contribuicao')) v(n,g);
insert into finan_categorias (workspace_id, nome, grupo) select wb, 'Mercado', 'essencial' from ctx;

-- Cartões de teste
insert into finan_cartoes (id, workspace_id, nome, dia_fechamento, dia_vencimento, limite)
select gen_random_uuid(), wa, 'Itaú Visa', 10, 17, 3000 from ctx
union all select gen_random_uuid(), wb, 'Nubank', 5, 12, 1000 from ctx;
create temp table crt as select c.id, c.nome, c.workspace_id from finan_cartoes c;
create temp table cta as select id from crt where nome = 'Itaú Visa';
create temp table ctb as select id from crt where nome = 'Nubank';

-- 1. CRIAR CARTÃO ----------------------------------------------------------
create temp table c1 as select finan_agent_criar_cartao((select k_w from ctx), '{"nome":"  Cartão  Roxo ","dia_fechamento":3,"dia_vencimento":"10","limite":2500.555}'::jsonb) as r;
select pg_temp.assert((r->>'ok')::boolean and r->'cartao'->>'nome' = 'Cartão Roxo' and (r->'cartao'->>'dia_vencimento')::int = 10 and (r->'cartao'->>'limite')::numeric = 2500.56, 'criar cartão: nome limpo, dias e limite (2 casas)') from c1;
select pg_temp.assert((select count(*) from finan_cartoes c, ctx where c.workspace_id = ctx.wa and c.nome = 'Cartão Roxo' and c.ativo) = 1, 'criar cartão: gravou no workspace certo');
select pg_temp.assert((select (finan_agent_criar_cartao(k_w, '{"nome":"sem limite"}'::jsonb)->>'ok')::boolean from ctx), 'criar cartão: só o nome basta (fechamento, vencimento e limite opcionais)');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"cartao ROXO"}'::jsonb)->>'codigo' from ctx) = 'cartao_duplicado', 'criar cartão: nome repetido (sem acento nem caixa) é recusado');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"itau visa"}'::jsonb)->'cartao'->>'nome' from ctx) = 'Itaú Visa', 'criar cartão: o erro de duplicado traz o cartão que já existe (campo "cartao")');
select pg_temp.assert((select finan_agent_criar_cartao(k_b, '{"nome":"Cartão Roxo"}'::jsonb)->>'ok' from ctx) = 'true', 'criar cartão: outro workspace pode ter o mesmo nome');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"  "}'::jsonb)->>'codigo' from ctx) = 'nome_invalido', 'criar cartão: nome vazio');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"X","dia_fechamento":0}'::jsonb)->>'codigo' from ctx) = 'dia_invalido', 'criar cartão: dia 0');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"X","dia_vencimento":32}'::jsonb)->>'codigo' from ctx) = 'dia_invalido', 'criar cartão: dia 32');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"X","dia_vencimento":"abc"}'::jsonb)->>'codigo' from ctx) = 'dia_invalido', 'criar cartão: dia em texto');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"X","limite":0}'::jsonb)->>'codigo' from ctx) = 'limite_invalido', 'criar cartão: limite zero');
select pg_temp.assert((select finan_agent_criar_cartao(k_w, '{"nome":"X","limite":-5}'::jsonb)->>'codigo' from ctx) = 'limite_invalido', 'criar cartão: limite negativo');
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_cartao(%L, '{"nome":"Z"}')$f$, (select k_r from ctx)), 'criar cartão: chave "só consultar" é recusada');
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_cartao(%L, '{"nome":"Z"}')$f$, (select k_c from ctx)), 'criar cartão: assinatura inativa bloqueia');

-- 2. EDITAR CARTÃO ---------------------------------------------------------
create temp table e1 as select finan_agent_editar_cartao((select k_w from ctx), (select id from cta), '{"limite":4000}'::jsonb) as r;
select pg_temp.assert((r->'cartao'->>'limite')::numeric = 4000 and (r->'cartao'->>'dia_fechamento')::int = 10 and r->'cartao'->>'nome' = 'Itaú Visa', 'editar cartão: muda só o limite; nome e dias ficam') from e1;
select finan_agent_editar_cartao(k_w, (select id from cta), '{"dia_fechamento":12,"dia_vencimento":20}'::jsonb) from ctx;
select pg_temp.assert((select dia_fechamento from finan_cartoes where id = (select id from cta)) = 12 and (select dia_vencimento from finan_cartoes where id = (select id from cta)) = 20 and (select limite from finan_cartoes where id = (select id from cta)) = 4000, 'editar cartão: corrige fechamento e vencimento sem perder o limite');
select finan_agent_editar_cartao(k_w, (select id from cta), '{"limite":null}'::jsonb) from ctx;
select pg_temp.assert((select limite from finan_cartoes where id = (select id from cta)) is null and (select dia_fechamento from finan_cartoes where id = (select id from cta)) = 12, 'editar cartão: null limpa só o limite');
select pg_temp.assert((select finan_agent_editar_cartao(k_w, (select id from cta), '{}'::jsonb)->>'codigo' from ctx) = 'nada_para_alterar', 'editar cartão: sem campos é recusado');
select pg_temp.assert((select finan_agent_editar_cartao(k_w, (select id from cta), '{"nome":"cartão roxo"}'::jsonb)->>'codigo' from ctx) = 'cartao_duplicado', 'editar cartão: renomear para nome de outro cartão é recusado');
select pg_temp.assert((select (finan_agent_editar_cartao(k_w, (select id from cta), '{"nome":"ITAU VISA"}'::jsonb)->>'ok')::boolean from ctx), 'editar cartão: trocar caixa/acento do próprio nome é permitido');
select pg_temp.assert((select finan_agent_editar_cartao(k_w, (select id from cta), '{"dia_fechamento":40}'::jsonb)->>'codigo' from ctx) = 'dia_invalido', 'editar cartão: dia inválido');
select pg_temp.assert((select finan_agent_editar_cartao(k_w, (select id from cta), '{"limite":"x"}'::jsonb)->>'codigo' from ctx) = 'limite_invalido', 'editar cartão: limite inválido');
select pg_temp.assert((select finan_agent_editar_cartao(k_w, gen_random_uuid(), '{"limite":1}'::jsonb)->>'codigo' from ctx) = 'cartao_nao_encontrado', 'editar cartão: id inexistente');
select pg_temp.assert((select finan_agent_editar_cartao(k_b, (select id from cta), '{"limite":1}'::jsonb)->>'codigo' from ctx) = 'cartao_nao_encontrado', 'isolamento: outro workspace não edita cartão alheio');
select pg_temp.espera_erro('42501', format($f$select finan_agent_editar_cartao(%L, gen_random_uuid(), '{"limite":1}')$f$, (select k_r from ctx)), 'editar cartão: chave "só consultar" é recusada');

-- 3. PAGAMENTO DE FATURA ---------------------------------------------------
insert into finan_faturas_cartao (workspace_id, card_id, ano, mes, valor_pago) select wa, (select id from cta), 2026, 12, 100 from ctx;
create temp table antes as select (select count(*) from finan_transacoes) as ntx, (select valor_pago from finan_faturas_cartao where ano = 2026 and mes = 12) as legado;
create temp table pg1 as select finan_agent_registrar_pagamento_fatura((select k_w from ctx), (select id from cta),
  '{"ano":2026,"mes":12,"valor":240,"data":"2026-12-11","idempotency_key":"fat-1"}'::jsonb) as r;
select pg_temp.assert((r->>'criado')::boolean and (r->'pagamento'->>'valor')::numeric = 240 and r->'pagamento'->>'origem' = 'agente' and r->'pagamento'->>'data' = '2026-12-11', 'pagamento: registrado com valor, data e origem=agente') from pg1;
select pg_temp.assert((r->'pagamento' ? 'workspace_id') = false and (r->'pagamento' ? 'idempotency_key') = false, 'pagamento: não expõe workspace_id nem a chave de idempotência') from pg1;
select pg_temp.assert((select count(*) from finan_transacoes) = (select ntx from antes), 'pagamento: NÃO cria lançamento (a saída vem do próprio pagamento, uma vez só)');
select pg_temp.assert((select valor_pago from finan_faturas_cartao where ano = 2026 and mes = 12) = (select legado from antes), 'pagamento: o "pago" antigo (valor_pago) continua intocado');
select pg_temp.assert((select (finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":240,"data":"2026-12-11","idempotency_key":"fat-1"}'::jsonb)->>'criado')::boolean from ctx) = false, 'pagamento: repetir com a mesma chave NÃO duplica (registrar de novo)');
select pg_temp.assert((select count(*) from finan_fatura_pagamentos) = 1, 'pagamento: continua 1 registro');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":241,"data":"2026-12-11","idempotency_key":"fat-1"}'::jsonb)->>'codigo' from ctx) = 'idempotency_key_reutilizada', 'pagamento: mesma chave com outros dados é recusada');
select pg_temp.assert((select (finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":60.5,"idempotency_key":"fat-2"}'::jsonb)->>'criado')::boolean from ctx), 'pagamento: um segundo pagamento parcial é outro registro');
select pg_temp.assert((select sum(valor) from finan_fatura_pagamentos) = 300.5, 'pagamento: os parciais somam');
select pg_temp.assert((select data from finan_fatura_pagamentos where idempotency_key = 'fat-2') = (now() at time zone 'America/Sao_Paulo')::date, 'pagamento: sem data usa hoje (Brasília)');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":10,"data":"2099-01-01"}'::jsonb)->'avisos' from ctx) = '["data_futura"]'::jsonb, 'pagamento: data futura gera aviso');
delete from finan_fatura_pagamentos where data = date '2099-01-01';
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":0}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'pagamento: valor zero');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":-5}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'pagamento: valor negativo');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":13,"valor":5}'::jsonb)->>'codigo' from ctx) = 'periodo_invalido', 'pagamento: mês da fatura inválido');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":5,"data":"2026-02-31"}'::jsonb)->>'codigo' from ctx) = 'data_invalida', 'pagamento: data inexistente');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_w, gen_random_uuid(), '{"ano":2026,"mes":12,"valor":5}'::jsonb)->>'codigo' from ctx) = 'cartao_nao_encontrado', 'pagamento: cartão inexistente');
select pg_temp.assert((select finan_agent_registrar_pagamento_fatura(k_b, (select id from cta), '{"ano":2026,"mes":12,"valor":5}'::jsonb)->>'codigo' from ctx) = 'cartao_nao_encontrado', 'isolamento: outro workspace não paga fatura de cartão alheio');
select pg_temp.espera_erro('42501', format($f$select finan_agent_registrar_pagamento_fatura(%L, gen_random_uuid(), '{"ano":2026,"mes":12,"valor":5}')$f$, (select k_r from ctx)), 'pagamento: chave "só consultar" é recusada');
select pg_temp.espera_erro('42501', format($f$select finan_agent_registrar_pagamento_fatura(%L, gen_random_uuid(), '{"ano":2026,"mes":12,"valor":5}')$f$, (select k_c from ctx)), 'pagamento: assinatura inativa bloqueia');

-- listar e apagar
select pg_temp.assert((select jsonb_array_length(finan_agent_fatura_pagamentos(k_r, 2026)) from ctx) = 2, 'listar: chave de leitura vê os 2 pagamentos do ano');
select pg_temp.assert((select jsonb_array_length(finan_agent_fatura_pagamentos(k_r, 2025)) from ctx) = 0, 'listar: outro ano vem vazio');
select pg_temp.assert((select jsonb_array_length(finan_agent_fatura_pagamentos(k_b, 2026)) from ctx) = 0, 'isolamento: outro workspace não vê pagamentos alheios');
select pg_temp.assert((select finan_agent_apagar_pagamento_fatura(k_b, (select id from cta), ((select r from pg1)->'pagamento'->>'id')::uuid)->>'codigo' from ctx) = 'pagamento_nao_encontrado', 'isolamento: outro workspace não apaga pagamento alheio');
select pg_temp.assert((select finan_agent_apagar_pagamento_fatura(k_w, (select id from ctb), ((select r from pg1)->'pagamento'->>'id')::uuid)->>'codigo' from ctx) = 'pagamento_nao_encontrado', 'apagar: o pagamento tem que ser do cartão informado');
select pg_temp.espera_erro('42501', format($f$select finan_agent_apagar_pagamento_fatura(%L, gen_random_uuid(), gen_random_uuid())$f$, (select k_r from ctx)), 'apagar: chave "só consultar" é recusada');
create temp table ap as select finan_agent_apagar_pagamento_fatura((select k_w from ctx), (select id from cta), ((select r from pg1)->'pagamento'->>'id')::uuid) as r;
select pg_temp.assert((r->>'apagado')::boolean and (r->'pagamento'->>'valor')::numeric = 240, 'apagar: apaga o registro e devolve o que foi apagado') from ap;
select pg_temp.assert((select sum(valor) from finan_fatura_pagamentos) = 60.5, 'apagar: o total pago cai só pelo valor apagado');
select pg_temp.assert((select (finan_agent_registrar_pagamento_fatura(k_w, (select id from cta), '{"ano":2026,"mes":12,"valor":240,"data":"2026-12-11","idempotency_key":"fat-1"}'::jsonb)->>'criado')::boolean from ctx), 'apagar e registrar de novo: volta a contar UMA vez');
select pg_temp.assert((select sum(valor) from finan_fatura_pagamentos) = 300.5 and (select count(*) from finan_fatura_pagamentos) = 2, 'apagar e registrar de novo: total certo, sem duplicar');

-- 4. FATURA INICIAL --------------------------------------------------------
create temp table fi as select finan_agent_ajustar_fatura_inicial((select k_w from ctx), (select id from cta), '{"ano":2026,"mes":1,"valor":1500.5}'::jsonb) as r;
select pg_temp.assert((r->>'ok')::boolean and (r->>'valor')::numeric = 1500.5 and r->>'anterior' is null, 'fatura inicial: grava e informa que não havia valor anterior') from fi;
select finan_agent_ajustar_fatura_inicial(k_w, (select id from cta), '{"ano":2026,"mes":1,"valor":900}'::jsonb) from ctx;
select pg_temp.assert((select count(*) from finan_cartao_fatura_inicial where card_id = (select id from cta)) = 1 and (select valor from finan_cartao_fatura_inicial where card_id = (select id from cta)) = 900, 'fatura inicial: reajustar atualiza a mesma linha');
select pg_temp.assert((select (finan_agent_ajustar_fatura_inicial(k_w, (select id from cta), '{"ano":2026,"mes":1,"valor":0}'::jsonb)->>'ok')::boolean from ctx), 'fatura inicial: zero é aceito (limpa)');
select pg_temp.assert((select finan_agent_ajustar_fatura_inicial(k_w, (select id from cta), '{"ano":2026,"mes":1,"valor":-1}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'fatura inicial: negativa é recusada');
select pg_temp.assert((select finan_agent_ajustar_fatura_inicial(k_w, (select id from cta), '{"ano":2026,"mes":0,"valor":1}'::jsonb)->>'codigo' from ctx) = 'periodo_invalido', 'fatura inicial: mês inválido');
select pg_temp.assert((select finan_agent_ajustar_fatura_inicial(k_b, (select id from cta), '{"ano":2026,"mes":1,"valor":1}'::jsonb)->>'codigo' from ctx) = 'cartao_nao_encontrado', 'isolamento: outro workspace não mexe na fatura inicial alheia');
select pg_temp.espera_erro('42501', format($f$select finan_agent_ajustar_fatura_inicial(%L, gen_random_uuid(), '{"ano":2026,"mes":1,"valor":1}')$f$, (select k_r from ctx)), 'fatura inicial: chave "só consultar" é recusada');
select pg_temp.assert(exists (select 1 from finan_agent_audit where operacao = 'registrar_pagamento_fatura' and status = 'ok')
  and exists (select 1 from finan_agent_audit where operacao = 'apagar_pagamento_fatura' and status = 'ok')
  and exists (select 1 from finan_agent_audit where operacao = 'criar_cartao' and status = 'ok')
  and exists (select 1 from finan_agent_audit where operacao = 'ajustar_fatura_inicial' and status = 'ok'), 'auditoria: as operações de cartão ficam registradas');

-- 5. TELA (RLS) --------------------------------------------------------------
select set_config('app.ws', (select wa::text from ctx), true);
select set_config('app.card', (select id::text from cta), true);
set local role authenticated;
select pg_temp.assert((select count(*) from finan_fatura_pagamentos) = 2, 'RLS: a tela enxerga só os pagamentos do próprio workspace');
insert into finan_fatura_pagamentos (card_id, ano, mes, data, valor) values (current_setting('app.card')::uuid, 2026, 12, date '2026-12-15', 7.5);
select pg_temp.assert((select workspace_id from finan_fatura_pagamentos where valor = 7.5) = get_my_workspace_id() and (select origem from finan_fatura_pagamentos where valor = 7.5) = 'manual', 'tela: inserir sem workspace_id usa o do usuário logado e fica origem=manual');
select pg_temp.espera_erro('42501', $f$insert into finan_fatura_pagamentos (workspace_id, card_id, ano, mes, data, valor) values (gen_random_uuid(), gen_random_uuid(), 2026, 12, date '2026-12-15', 1)$f$, 'RLS: não grava pagamento em outro workspace');
reset role;

rollback;
\echo TODOS OS TESTES SQL (CARTÕES) PASSARAM
