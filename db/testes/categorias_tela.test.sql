-- Testes de categorias na TELA e semente enxuta (Pacote E). Rodar só em Postgres LOCAL (db/testes/README.md).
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

update finan_categorias set nome = 'Lazer (cinema, restaurante)' where nome = 'Lazer';
create temp table cat as select c.nome, c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa;
select set_config('app.ws', (select wa::text from ctx), true);

-- 1. TELA: criar -------------------------------------------------------------
select pg_temp.assert((select (finan_criar_categoria('{"nome":"Cuidados pessoais","grupo":"nao_essencial"}'::jsonb)->>'ok')::boolean), 'tela criar: cria categoria de gasto');
select pg_temp.assert((select (finan_criar_categoria('{"nome":"Cartão de crédito","grupo":"pagamento"}'::jsonb)->>'ok')::boolean), 'tela criar: cria forma de pagamento (a tela pode; o assistente não)');
select pg_temp.assert((select (finan_criar_categoria('{"nome":"Viagem dos sonhos","grupo":"contribuicao"}'::jsonb)->>'ok')::boolean), 'tela criar: cria contribuição de meta');
select pg_temp.assert((select finan_criar_categoria('{"nome":"  cuidados   PESSOAIS ","grupo":"nao_essencial"}'::jsonb)->>'codigo') = 'categoria_duplicada', 'tela criar: duplicada no mesmo grupo (sem acento nem caixa) é recusada');
select pg_temp.assert((select finan_criar_categoria('{"nome":"Lazer","grupo":"nao_essencial"}'::jsonb)->>'codigo') = 'categoria_duplicada', 'tela criar: "Lazer" repete "Lazer (cinema, restaurante)" (nome-base)');
select pg_temp.assert((select (finan_criar_categoria('{"nome":"Cuidados pessoais","grupo":"essencial"}'::jsonb)->>'ok')::boolean), 'tela criar: mesmo nome em outro grupo é permitido');
select pg_temp.assert((select finan_criar_categoria('{"nome":"pix","grupo":"essencial"}'::jsonb)->>'codigo') = 'nome_e_forma_de_pagamento', 'tela criar: nome de forma de pagamento nunca vira categoria de gasto');
select pg_temp.assert((select finan_criar_categoria('{"nome":" ","grupo":"essencial"}'::jsonb)->>'codigo') = 'nome_invalido', 'tela criar: nome vazio');
select pg_temp.assert((select finan_criar_categoria('{"nome":"X","grupo":"abc"}'::jsonb)->>'codigo') = 'grupo_invalido', 'tela criar: grupo inválido');

-- paridade de mensagens: a tela recusa o que o assistente recusa, com a MESMA frase
select pg_temp.assert((select finan_criar_categoria('{"nome":"mercado","grupo":"essencial"}'::jsonb)->>'mensagem')
  = (select finan_agent_criar_categoria(k_w, '{"nome":"mercado","grupo":"essencial"}'::jsonb)->>'mensagem' from ctx), 'paridade: mensagem de duplicada igual na tela e no assistente');
select pg_temp.assert((select finan_criar_categoria('{"nome":"PIX","grupo":"nao_essencial"}'::jsonb)->>'mensagem')
  = (select finan_agent_criar_categoria(k_w, '{"nome":"PIX","grupo":"nao_essencial"}'::jsonb)->>'mensagem' from ctx), 'paridade: mensagem de forma de pagamento igual');
select pg_temp.assert((select finan_criar_categoria('{"nome":"","grupo":"essencial"}'::jsonb)->>'mensagem')
  = (select finan_agent_criar_categoria(k_w, '{"nome":"","grupo":"essencial"}'::jsonb)->>'mensagem' from ctx), 'paridade: mensagem de nome inválido igual');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"Outra forma","grupo":"pagamento"}'::jsonb)->>'codigo' from ctx) = 'grupo_nao_permitido', 'assistente: continua sem criar forma de pagamento');

-- 2. TELA: renomear ------------------------------------------------------------
create temp table cat2 as select c.nome, c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa;
select pg_temp.assert((select (finan_renomear_categoria((select id from cat2 where nome='Mercado' limit 1), '{"nome":"Supermercado"}'::jsonb)->>'alterada')::boolean), 'tela renomear: muda o nome');
select pg_temp.assert((select finan_renomear_categoria((select id from cat2 where nome='Salário' limit 1), '{"nome":"Salário"}'::jsonb)->>'alterada') = 'false', 'tela renomear: mesmo nome não faz nada');
select pg_temp.assert((select finan_renomear_categoria((select c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.nome = 'Cuidados pessoais' and c.grupo = 'nao_essencial'), '{"nome":"lazer"}'::jsonb)->>'codigo') = 'categoria_duplicada', 'tela renomear: nome repetido no grupo é recusado');
select pg_temp.assert((select (finan_renomear_categoria((select id from cat2 where nome='Pix'), '{"nome":"Pix instantâneo"}'::jsonb)->>'ok')::boolean), 'tela renomear: renomeia forma de pagamento (o assistente não)');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat2 where nome='Pix'), '{"nome":"Pix"}'::jsonb)->>'codigo' from ctx) = 'categoria_protegida', 'assistente: continua sem renomear forma de pagamento');
select pg_temp.assert((select finan_renomear_categoria((select id from cat2 where nome='Mercado'), '{"nome":"Cartão de crédito"}'::jsonb)->>'codigo') = 'nome_e_forma_de_pagamento', 'tela renomear: categoria de gasto não vira forma de pagamento');
select pg_temp.assert((select finan_renomear_categoria((select id from cat2 where nome='Mercado'), '{"nome":"Supermercado"}'::jsonb)->>'mensagem') is null, 'tela renomear: sem mensagem de erro quando nada muda');
create temp table cuid as select c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.nome = 'Cuidados pessoais' and c.grupo = 'nao_essencial';
select pg_temp.assert((select finan_renomear_categoria((select id from cuid), '{"nome":"lazer (outro)"}'::jsonb)->>'mensagem') is not null
  and (select finan_renomear_categoria((select id from cuid), '{"nome":"lazer (outro)"}'::jsonb)->>'mensagem')
    = (select finan_agent_renomear_categoria(k_w, (select id from cuid), '{"nome":"lazer (outro)"}'::jsonb)->>'mensagem' from ctx), 'paridade: mensagem de renomear duplicada igual na tela e no assistente');
select pg_temp.assert((select finan_renomear_categoria(gen_random_uuid(), '{"nome":"X"}'::jsonb)->>'codigo') = 'categoria_nao_encontrada', 'tela renomear: id inexistente');

-- 3. TELA: uso e apagar -----------------------------------------------------------
insert into finan_transacoes (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento)
select wa, date '2026-12-05', 'saida', (select id from cat2 where nome='Mercado'), 'compra ' || g, 10, 'Pix' from ctx, generate_series(1,3) g;
select pg_temp.assert((select (finan_categoria_uso((select id from cat2 where nome='Mercado'))->>'lancamentos')::int) = 3, 'uso: conta os lançamentos da categoria');
select pg_temp.assert((select (finan_categoria_uso((select id from cat2 where nome='Salário'))->>'lancamentos')::int) = 0, 'uso: categoria sem lançamentos');
create temp table rec as select finan_apagar_categoria((select id from cat2 where nome='Mercado'), '{}'::jsonb) as r;
select pg_temp.assert((r->>'codigo') = 'categoria_com_lancamentos' and (r->>'mensagem') like '%3 lançamentos%' and (r->>'mensagem') like '%Nada foi apagado%', 'tela apagar: com lançamentos e sem destino é recusado, com a mesma mensagem do assistente') from rec;
select pg_temp.assert((select r->>'mensagem' from rec) = (select finan_agent_apagar_categoria(k_w, (select id from cat2 where nome='Mercado'), '{}'::jsonb)->>'mensagem' from ctx), 'paridade: mensagem de apagar com lançamentos igual na tela e no assistente');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat2 where nome='Mercado')) = 3, 'tela apagar: nada foi mexido após a recusa');
select pg_temp.assert((select finan_apagar_categoria((select id from cat2 where nome='Mercado'), jsonb_build_object('destino_id', (select id from cat2 where nome='Salário')))->>'codigo') = 'destino_incompativel', 'tela apagar: gasto não vai para entrada');
create temp table mv as select finan_apagar_categoria((select id from cat2 where nome='Mercado'), jsonb_build_object('destino_id', (select id from cat2 where nome='Lazer (cinema, restaurante)'))) as r;
select pg_temp.assert((r->>'apagada')::boolean and (r->>'lancamentos_movidos')::int = 3, 'tela apagar: com destino move os lançamentos') from mv;
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat2 where nome='Lazer (cinema, restaurante)')) = 3 and (select count(*) from finan_transacoes) = 3, 'tela apagar: nenhum lançamento foi apagado ou ficou órfão');
select pg_temp.assert((select (finan_apagar_categoria((select id from cat2 where nome='Cartão de crédito'), '{}'::jsonb)->>'apagada')::boolean), 'tela apagar: forma de pagamento é apagada como hoje (sem destino)');
select pg_temp.assert((select ativo from finan_categorias where id = (select id from cat2 where nome='Cartão de crédito')) = false, 'tela apagar: exclusão lógica, como antes');

-- 4. PERMISSÕES e ISOLAMENTO -------------------------------------------------------------
select set_config('app.ws', (select wb::text from ctx), true);
select pg_temp.assert((select finan_renomear_categoria((select id from cat2 where nome='Salário'), '{"nome":"Roubada"}'::jsonb)->>'codigo') = 'categoria_nao_encontrada', 'isolamento: outro workspace não renomeia categoria alheia pela tela');
select pg_temp.assert((select finan_apagar_categoria((select id from cat2 where nome='Salário'), '{}'::jsonb)->>'codigo') = 'categoria_nao_encontrada', 'isolamento: outro workspace não apaga categoria alheia pela tela');
select pg_temp.assert((select finan_categoria_uso((select id from cat2 where nome='Salário'))->>'codigo') = 'categoria_nao_encontrada', 'isolamento: outro workspace não vê o uso de categoria alheia');
select set_config('app.ws', '', true);
select pg_temp.espera_erro('42501', $f$select finan_criar_categoria('{"nome":"X","grupo":"essencial"}')$f$, 'tela: sem workspace (não logado) é recusada');
select set_config('app.ws', (select wa::text from ctx), true);
select set_config('app.cat', (select id::text from cat2 where nome='Salário'), true);
set local role anon;
select pg_temp.espera_erro('42501', $f$select finan_criar_categoria('{"nome":"X","grupo":"essencial"}')$f$, 'permissão: visitante sem login não executa as funções da tela');
reset role;
set local role authenticated;
select pg_temp.assert((select (finan_criar_categoria('{"nome":"Pela tela logada","grupo":"essencial"}'::jsonb)->>'ok')::boolean), 'permissão: usuário logado executa as funções da tela');
select pg_temp.espera_erro('42501', $f$select finan_categoria__criar(gen_random_uuid(), '{"nome":"X","grupo":"essencial"}', 'tela')$f$, 'permissão: a implementação interna NÃO é chamável pelo usuário');
reset role;

-- 5. SEMENTE enxuta ----------------------------------------------------------------
create temp table nova as select gen_random_uuid() as w;   -- conta realmente nova (sem categorias)
select set_config('app.ws', (select w::text from nova), true);
select finan_seed_categorias_padrao((select w from nova));
select pg_temp.assert((select count(*) from finan_categorias c, nova where c.workspace_id = nova.w) = 28, 'semente: conta nova nasce com 28 categorias (eram 64)');
select pg_temp.assert((select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.grupo = 'entrada') = 3
  and (select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.grupo = 'essencial') = 10
  and (select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.grupo = 'nao_essencial') = 9
  and (select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.grupo = 'pagamento') = 4
  and (select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.grupo = 'contribuicao') = 2, 'semente: 3 entradas, 10 essenciais, 9 não essenciais, 4 formas de pagamento, 2 metas');
select pg_temp.assert((select count(*) from (select c.grupo, finan_agent__norm_base(c.nome) from finan_categorias c, nova where c.workspace_id = nova.w group by 1, 2 having count(*) > 1) d) = 0, 'semente: nenhuma duplicidade de nome-base dentro do mesmo grupo');
select pg_temp.assert((select count(*) from finan_categorias c, nova where c.workspace_id = nova.w and c.ativo) = 28, 'semente: todas ativas');
select finan_seed_categorias_padrao((select w from nova));
select pg_temp.assert((select count(*) from finan_categorias c, nova where c.workspace_id = nova.w) = 28, 'semente: rodar de novo não duplica');
-- conta que já tem categorias não recebe nada
select set_config('app.ws', (select wa::text from ctx), true);
create temp table antes_sem as select count(*) as n from finan_categorias c, ctx where c.workspace_id = ctx.wa;
select finan_seed_categorias_padrao((select wa from ctx));
select pg_temp.assert((select count(*) from finan_categorias c, ctx where c.workspace_id = ctx.wa) = (select n from antes_sem)
  and (select count(*) from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.nome = 'Água') = 0, 'semente: conta existente (com categorias) continua exatamente como estava');
select pg_temp.espera_erro('P0001', format($f$select finan_seed_categorias_padrao(%L)$f$, (select w from nova)), 'semente: só o dono da conta semeia a própria conta');

rollback;
\echo TODOS OS TESTES SQL (CATEGORIAS NA TELA E SEMENTE) PASSARAM
