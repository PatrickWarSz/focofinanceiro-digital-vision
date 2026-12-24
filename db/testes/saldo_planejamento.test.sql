-- Testes do saldo inicial e do planejamento (Pacote E). Rodar só em Postgres LOCAL (db/testes/README.md).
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
create temp table cat as select c.nome, c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa;
create temp table catb as select c.id from finan_categorias c, ctx where c.workspace_id = ctx.wb;

-- 1. SALDO INICIAL ---------------------------------------------------------
create temp table s1 as select finan_agent_ajustar_saldo_inicial((select k_w from ctx), '{"ano":2026,"mes":12,"valor":-159.48}'::jsonb) as r;
select pg_temp.assert((r->>'ok')::boolean and (r->>'saldo_inicial')::numeric = -159.48 and (r->>'informado')::boolean, 'saldo inicial: aceita valor NEGATIVO') from s1;
select pg_temp.assert((select saldo_inicial from finan_mes_notas n, ctx where n.workspace_id = ctx.wa and n.ano = 2026 and n.mes = 12) = -159.48, 'saldo inicial: gravou na mesma tabela da tela (finan_mes_notas)');
select pg_temp.assert((select (r->'anterior') is null or r->>'anterior' is null from s1), 'saldo inicial: sem valor anterior na primeira vez');

-- preserva a anotação do mês
update finan_mes_notas set notas = 'anotação do mês' where saldo_inicial = -159.48;
select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":12,"valor":300}'::jsonb) from ctx;
select pg_temp.assert((select notas from finan_mes_notas where ano = 2026 and mes = 12) = 'anotação do mês', 'saldo inicial: a anotação do mês NÃO é apagada');
select pg_temp.assert((select count(*) from finan_mes_notas) = 1, 'saldo inicial: continua 1 linha para o mês (atualiza, não duplica)');
select pg_temp.assert((select (finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":12,"valor":300}'::jsonb)->>'alterado')::boolean from ctx) = false, 'saldo inicial: mesmo valor não é "alterado"');

-- "não informado" é diferente de zero
create temp table z0 as select finan_agent_ajustar_saldo_inicial((select k_w from ctx), '{"ano":2026,"mes":12,"valor":0}'::jsonb) as r;
select pg_temp.assert((r->>'informado')::boolean = true, 'saldo inicial: zero é resposta "informado"') from z0;
select pg_temp.assert((select saldo_inicial from finan_mes_notas where ano = 2026 and mes = 12) = 0, 'saldo inicial: zero fica gravado como zero');
create temp table zn as select finan_agent_ajustar_saldo_inicial((select k_w from ctx), '{"ano":2026,"mes":12,"valor":null}'::jsonb) as r;
select pg_temp.assert((r->>'informado')::boolean = false, 'saldo inicial: null responde "não informado"') from zn;
select pg_temp.assert((select saldo_inicial from finan_mes_notas where ano = 2026 and mes = 12) is null, 'saldo inicial: null deixa o campo vazio (não zero)');
select pg_temp.assert((select (finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":11,"valor":12.349}'::jsonb)->>'saldo_inicial')::numeric from ctx) = 12.35, 'saldo inicial: arredonda para 2 casas');

-- validações
select pg_temp.assert((select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":13,"valor":1}'::jsonb)->>'codigo' from ctx) = 'periodo_invalido', 'saldo inicial: mês 13 é recusado');
select pg_temp.assert((select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":1999,"mes":1,"valor":1}'::jsonb)->>'codigo' from ctx) = 'periodo_invalido', 'saldo inicial: ano fora do intervalo');
select pg_temp.assert((select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":12}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'saldo inicial: sem o campo valor é recusado (nunca vira zero sozinho)');
select pg_temp.assert((select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":12,"valor":"abc"}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'saldo inicial: texto é recusado');
select pg_temp.assert((select finan_agent_ajustar_saldo_inicial(k_w, '{"ano":2026,"mes":12,"valor":1000000000}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'saldo inicial: valor absurdo é recusado');

-- permissão, assinatura e isolamento
select pg_temp.espera_erro('42501', format($f$select finan_agent_ajustar_saldo_inicial(%L, '{"ano":2026,"mes":12,"valor":1}')$f$, (select k_r from ctx)), 'saldo inicial: chave "só consultar" é recusada');
select pg_temp.espera_erro('42501', format($f$select finan_agent_ajustar_saldo_inicial(%L, '{"ano":2026,"mes":12,"valor":1}')$f$, (select k_c from ctx)), 'saldo inicial: assinatura inativa bloqueia');
select finan_agent_ajustar_saldo_inicial(k_b, '{"ano":2026,"mes":12,"valor":777}'::jsonb) from ctx;
select pg_temp.assert((select count(*) from finan_mes_notas n, ctx where n.workspace_id = ctx.wa and n.ano = 2026 and n.mes = 12 and n.saldo_inicial is not null) = 0, 'isolamento: outro workspace não mexe no saldo inicial alheio');
select pg_temp.assert(exists (select 1 from finan_agent_audit where operacao = 'ajustar_saldo_inicial' and status = 'ok'), 'auditoria: o ajuste do saldo inicial fica registrado');

-- 2. PLANEJAMENTO ------------------------------------------------------------
create temp table p1 as select finan_agent_ajustar_planejamento((select k_w from ctx), jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(
  jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',800),
  jsonb_build_object('categoria_id',(select id from cat where nome='Lazer'),'estimado',150.5),
  jsonb_build_object('categoria_id',(select id from cat where nome='Salário'),'estimado',5000)))) as r;
select pg_temp.assert((r->>'ok')::boolean and jsonb_array_length(r->'itens') = 3, 'planejamento: grava vários itens de uma vez') from p1;
select pg_temp.assert((select grupo from finan_estimativas e where e.categoria_id = (select id from cat where nome='Mercado')) = 'essenciais'
  and (select grupo from finan_estimativas e where e.categoria_id = (select id from cat where nome='Lazer')) = 'naoEssenciais'
  and (select grupo from finan_estimativas e where e.categoria_id = (select id from cat where nome='Salário')) = 'entradas', 'planejamento: cada categoria vai para o grupo certo (entradas/essenciais/naoEssenciais), como na tela');
select pg_temp.assert((select estimado from finan_estimativas e where e.categoria_id = (select id from cat where nome='Lazer')) = 150.5, 'planejamento: valor gravado');
select pg_temp.assert((select (r->'itens'->0->>'anterior')::numeric from p1) = 0, 'planejamento: anterior = 0 na primeira vez');

create temp table p2 as select finan_agent_ajustar_planejamento((select k_w from ctx), jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(
  jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',900)))) as r;
select pg_temp.assert((select (r->'itens'->0->>'anterior')::numeric from p2) = 800 and (select count(*) from finan_estimativas e where e.categoria_id = (select id from cat where nome='Mercado')) = 1,
  'planejamento: reajustar atualiza a mesma linha e informa o valor anterior');
create temp table pz as select finan_agent_ajustar_planejamento((select k_w from ctx), jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from cat where nome='Lazer'),'estimado',0)))) as r;
select pg_temp.assert((r->>'ok')::boolean, 'planejamento: zero é aceito') from pz;
select pg_temp.assert((select estimado from finan_estimativas e where e.categoria_id = (select id from cat where nome='Lazer')) = 0, 'planejamento: zero limpa o esperado');
select pg_temp.assert((select count(*) from finan_estimativas) = 3, 'planejamento: outros meses não foram criados por engano');
select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',11,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',100)))) from ctx;
select pg_temp.assert((select estimado from finan_estimativas e where e.mes = 12 and e.categoria_id = (select id from cat where nome='Mercado')) = 900, 'planejamento: ajustar novembro não mexe em dezembro');

-- tudo ou nada
create temp table antes as select count(*) as n, coalesce(sum(estimado),0) as soma from finan_estimativas;
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(
  jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',1),
  jsonb_build_object('categoria_id',(select id from cat where nome='Pix'),'estimado',50))))->>'codigo' from ctx) = 'categoria_sem_planejamento', 'planejamento: forma de pagamento não tem esperado');
select pg_temp.assert((select count(*) = (select n from antes) and sum(estimado) = (select soma from antes) from finan_estimativas), 'planejamento: TUDO OU NADA (o item bom antes do ruim também não foi gravado)');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from cat where nome='Reserva'),'estimado',50))))->>'codigo' from ctx) = 'categoria_sem_planejamento', 'planejamento: contribuição de meta não tem esperado');
select pg_temp.assert((select r->>'item' from (select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(
  jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',1), jsonb_build_object('categoria_id',(select id from cat where nome='Pix'),'estimado',5)))) as r from ctx) x) = '2', 'planejamento: a recusa diz qual item (posição) falhou');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',-1))))->>'codigo' from ctx) = 'valor_invalido', 'planejamento: negativo é recusado');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado','abc'))))->>'codigo' from ctx) = 'valor_invalido', 'planejamento: texto é recusado');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(
  jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',1), jsonb_build_object('categoria_id',(select id from cat where nome='Mercado'),'estimado',2))))->>'codigo' from ctx) = 'item_duplicado', 'planejamento: categoria repetida na lista é recusada');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens', jsonb_build_array(jsonb_build_object('categoria_id',(select id from catb limit 1),'estimado',5))))->>'codigo' from ctx) = 'categoria_nao_encontrada', 'isolamento: categoria de outro workspace não existe');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens','[]'::jsonb))->>'codigo' from ctx) = 'itens_invalidos', 'planejamento: lista vazia é recusada');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, jsonb_build_object('ano',2026,'mes',12,'itens',(select jsonb_agg(jsonb_build_object('categoria_id', gen_random_uuid(), 'estimado', 1)) from generate_series(1,101))))->>'codigo' from ctx) = 'itens_invalidos', 'planejamento: mais de 100 itens é recusado');
select pg_temp.assert((select finan_agent_ajustar_planejamento(k_w, '{"ano":2026,"mes":13,"itens":[{"categoria_id":"x","estimado":1}]}'::jsonb)->>'codigo' from ctx) = 'periodo_invalido', 'planejamento: mês inválido');
select pg_temp.espera_erro('42501', format($f$select finan_agent_ajustar_planejamento(%L, '{"ano":2026,"mes":12,"itens":[]}')$f$, (select k_r from ctx)), 'planejamento: chave "só consultar" é recusada');
select pg_temp.espera_erro('42501', format($f$select finan_agent_ajustar_planejamento(%L, '{"ano":2026,"mes":12,"itens":[]}')$f$, (select k_c from ctx)), 'planejamento: assinatura inativa bloqueia');
select pg_temp.assert(exists (select 1 from finan_agent_audit where operacao = 'ajustar_planejamento' and status = 'ok'), 'auditoria: o ajuste de planejamento fica registrado');

rollback;
\echo TODOS OS TESTES SQL (SALDO E PLANEJAMENTO) PASSARAM
