-- Testes das funções de categorias e transferências (Pacote D). Rodar só em Postgres LOCAL.
-- Veja db/testes/README.md. Qualquer falha derruba o script com a mensagem do teste.
\set ON_ERROR_STOP on
begin;

create function pg_temp.assert(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FALHOU: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;

-- Espera que a chamada levante o SQLSTATE indicado.
create function pg_temp.espera_erro(sqlstate_esperado text, comando text, msg text) returns void language plpgsql as $$
declare v_state text;
begin
  begin
    execute comando;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate;
    if v_state = sqlstate_esperado then raise notice 'ok: %', msg; return; end if;
    raise exception 'FALHOU: % (esperava %, veio % / %)', msg, sqlstate_esperado, v_state, sqlerrm;
  end;
  raise exception 'FALHOU: % (não deu erro)', msg;
end $$;

-- Dados de teste ---------------------------------------------------------
create temp table ctx as select
  gen_random_uuid() as wa, gen_random_uuid() as wb, gen_random_uuid() as wc,
  'ffk_' || repeat('a', 60) as k_w, 'ffk_' || repeat('b', 60) as k_r,
  'ffk_' || repeat('c', 60) as k_b, 'ffk_' || repeat('d', 60) as k_c;

insert into workspaces (id, status_assinatura, data_vencimento, modulos_ativos)
select wa, 'active', now() + interval '10 days', '["foco_financeiro"]'::jsonb from ctx
union all select wb, 'active', now() + interval '10 days', '["foco_financeiro"]'::jsonb from ctx
union all select wc, 'canceled', now() - interval '1 day', '["foco_financeiro"]'::jsonb from ctx;

insert into finan_agent_keys (workspace_id, nome, prefixo, key_hash, escopos)
select wa, 'escrita', 'ffk_aaaa', encode(sha256(convert_to(k_w,'utf8')),'hex'), array['read','write'] from ctx
union all select wa, 'leitura', 'ffk_bbbb', encode(sha256(convert_to(k_r,'utf8')),'hex'), array['read'] from ctx
union all select wb, 'outra conta', 'ffk_cccc', encode(sha256(convert_to(k_b,'utf8')),'hex'), array['read','write'] from ctx
union all select wc, 'vencida', 'ffk_dddd', encode(sha256(convert_to(k_c,'utf8')),'hex'), array['read','write'] from ctx;

insert into finan_categorias (workspace_id, nome, grupo)
select wa, n, g from ctx, (values
  ('Mercado','essencial'),('Lazer','nao_essencial'),('Salário','entrada'),('Extra','entrada'),
  ('Pix','pagamento'),('Débito','pagamento'),('Reserva de emergência','contribuicao')) v(n,g);
insert into finan_categorias (workspace_id, nome, grupo) select wb, 'Mercado', 'essencial' from ctx;

-- 0. Normalização igual à do resolvedor da API
select pg_temp.assert(finan_agent__norm('  AÇÃO   Ç Ã ') = 'acao c a', 'norm: sem acento, sem caixa, espaços únicos');
-- Paridade com o normalizador TypeScript (mesmos casos de tests/agent-categorias.test.ts)
select pg_temp.assert(finan_agent__norm('Manutenção pessoal') = 'manutencao pessoal', 'norm paridade TS: Manutenção pessoal');
select pg_temp.assert(finan_agent__norm('CAFÉ  da   Manhã') = 'cafe da manha', 'norm paridade TS: CAFÉ da Manhã');
select pg_temp.assert(finan_agent__norm('Öl ÜBER Ñandú') = 'ol uber nandu', 'norm paridade TS: Öl ÜBER Ñandú');

select pg_temp.assert(finan_agent__norm_base('Lazer (cinema, restaurante)') = 'lazer', 'norm_base: ignora o texto entre parênteses');

-- 1. CRIAR --------------------------------------------------------------
create temp table r1 as select finan_agent_criar_categoria((select k_w from ctx),
  '{"nome":"Manutenção pessoal","grupo":"nao_essencial"}'::jsonb) as r;
select pg_temp.assert((r->>'ok')::boolean and (r->>'criada')::boolean
  and r->'categoria'->>'nome' = 'Manutenção pessoal' and r->'categoria'->>'grupo' = 'nao_essencial'
  and (r->'categoria'->>'id') is not null, 'criar: devolve id, nome e grupo') from r1;
select pg_temp.assert((select count(*) from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.ativo
  and c.nome = 'Manutenção pessoal') = 1, 'criar: gravou 1 categoria ativa no workspace certo');
select pg_temp.assert((select count(*) from finan_categorias c, ctx where c.workspace_id = ctx.wb
  and c.nome = 'Manutenção pessoal') = 0, 'criar: não vazou para outro workspace');

select pg_temp.assert((select (finan_agent_criar_categoria(k_w, '{"nome":"  MANUTENCAO   PESSOAL ","grupo":"nao_essencial"}'::jsonb)->>'codigo')
  from ctx) = 'categoria_duplicada', 'criar: duplicada no mesmo grupo (sem acento nem caixa) é recusada');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"manutencao pessoal","grupo":"nao_essencial"}'::jsonb)
  ->'categoria'->>'nome' from ctx) = 'Manutenção pessoal', 'criar: duplicada devolve a categoria que já existe');
insert into finan_categorias (workspace_id, nome, grupo) select wa, 'Academia (mensalidade, avulso)', 'essencial' from ctx;
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"academia","grupo":"essencial"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_duplicada', 'criar: "Academia" repete "Academia (mensalidade, avulso)" (nome-base, como o resolvedor)');
select pg_temp.assert((select (finan_agent_criar_categoria(k_w, '{"nome":"Manutenção pessoal","grupo":"essencial"}'::jsonb)->>'ok')::boolean
  from ctx), 'criar: mesmo nome em OUTRO grupo é permitido');
select pg_temp.assert((select (finan_agent_criar_categoria(k_b, '{"nome":"Manutenção pessoal","grupo":"nao_essencial"}'::jsonb)->>'ok')::boolean
  from ctx), 'criar: outro workspace pode ter o mesmo nome');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"pix","grupo":"essencial"}'::jsonb)->>'codigo' from ctx)
  = 'nome_e_forma_de_pagamento', 'criar: nome de forma de pagamento nunca vira categoria');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"Cartão novo","grupo":"pagamento"}'::jsonb)->>'codigo' from ctx)
  = 'grupo_nao_permitido', 'criar: grupo pagamento não é criado pela integração');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"Metas","grupo":"contribuicao"}'::jsonb)->>'codigo' from ctx)
  = 'grupo_nao_permitido', 'criar: grupo contribuicao não é criado pela integração');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"X","grupo":"abc"}'::jsonb)->>'codigo' from ctx)
  = 'grupo_invalido', 'criar: grupo inexistente é recusado');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, '{"nome":"   ","grupo":"essencial"}'::jsonb)->>'codigo' from ctx)
  = 'nome_invalido', 'criar: nome vazio é recusado');
select pg_temp.assert((select finan_agent_criar_categoria(k_w, jsonb_build_object('nome', repeat('a',61), 'grupo','essencial'))->>'codigo' from ctx)
  = 'nome_invalido', 'criar: nome com mais de 60 caracteres é recusado');

-- Permissão e assinatura
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_categoria(%L, '{"nome":"Z","grupo":"essencial"}')$f$, (select k_r from ctx)),
  'permissão: chave "só consultar" não cria categoria');
select pg_temp.espera_erro('42501', format($f$select finan_agent_renomear_categoria(%L, gen_random_uuid(), '{"nome":"Z"}')$f$, (select k_r from ctx)),
  'permissão: chave "só consultar" não renomeia');
select pg_temp.espera_erro('42501', format($f$select finan_agent_apagar_categoria(%L, gen_random_uuid(), '{}')$f$, (select k_r from ctx)),
  'permissão: chave "só consultar" não apaga');
select pg_temp.assert((select count(*) from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.nome = 'Z') = 0,
  'permissão: nada foi criado pela chave "só consultar"');
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_categoria(%L, '{"nome":"Z","grupo":"essencial"}')$f$, (select k_c from ctx)),
  'assinatura inativa bloqueia criar categoria');

-- 2. RENOMEAR -----------------------------------------------------------
-- Lançamentos de teste na categoria Mercado
insert into finan_transacoes (workspace_id, data, tipo, categoria_id, descricao, valor, forma_pagamento)
select c.workspace_id, date '2026-12-05', 'saida', c.id, 'compra ' || g, 10 * g, 'Pix'
from finan_categorias c, ctx, generate_series(1,3) g where c.workspace_id = ctx.wa and c.nome = 'Mercado';

create temp table cat as select c.nome, c.id from finan_categorias c, ctx where c.workspace_id = ctx.wa and c.ativo;

select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Mercado'), '{"nome":"Supermercado"}'::jsonb)
  ->'categoria'->>'nome' from ctx) = 'Supermercado', 'renomear: muda o nome');
select pg_temp.assert((select grupo from finan_categorias where id = (select id from cat where nome='Mercado')) = 'essencial',
  'renomear: o grupo continua o mesmo');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat where nome='Mercado')) = 3,
  'renomear: os 3 lançamentos continuam na categoria');
select pg_temp.assert((select (finan_agent_renomear_categoria(k_w, (select id from cat where nome='Mercado'), '{"nome":"Supermercado"}'::jsonb)->>'alterada')::boolean
  from ctx) = false, 'renomear: mesmo nome não faz nada');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Mercado'), '{"nome":"supermercado"}'::jsonb)->>'ok' from ctx)
  = 'true', 'renomear: só trocar caixa/acento da própria categoria é permitido');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Extra'), '{"nome":"Manutenção pessoal"}'::jsonb)->>'ok' from ctx)
  = 'true', 'renomear: nome igual ao de categoria de OUTRO grupo é permitido');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Mercado'), '{"nome":"Manutenção pessoal"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_duplicada', 'renomear: no MESMO grupo o nome repetido é recusado');
select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Extra'), '{"nome":"Extra"}'::jsonb) from ctx;
-- volta ao nome e testa duplicidade no mesmo grupo
select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Mercado'), '{"nome":"Mercado"}'::jsonb) from ctx;
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Lazer'), '{"nome":"Manutenção Pessoal"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_duplicada', 'renomear: duplicada no mesmo grupo é recusada');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Lazer'), '{"nome":"PIX"}'::jsonb)->>'codigo' from ctx)
  = 'nome_e_forma_de_pagamento', 'renomear: não vira forma de pagamento');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Pix'), '{"nome":"Pix 2"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_protegida', 'renomear: forma de pagamento não é renomeada pela integração');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, (select id from cat where nome='Reserva de emergência'), '{"nome":"Outra"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_protegida', 'renomear: contribuição de meta não é renomeada pela integração');
select pg_temp.assert((select finan_agent_renomear_categoria(k_w, gen_random_uuid(), '{"nome":"Outra"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_nao_encontrada', 'renomear: id inexistente');
select pg_temp.assert((select finan_agent_renomear_categoria(k_b, (select id from cat where nome='Mercado'), '{"nome":"Roubada"}'::jsonb)->>'codigo' from ctx)
  = 'categoria_nao_encontrada', 'isolamento: outro workspace não renomeia categoria alheia');
select pg_temp.assert((select nome from finan_categorias where id = (select id from cat where nome='Mercado')) = 'Mercado',
  'isolamento: o nome continua intacto');

-- 3. APAGAR -------------------------------------------------------------
-- sem lançamentos: apaga direto
create temp table r_vazia as select finan_agent_criar_categoria((select k_w from ctx), '{"nome":"Temporária","grupo":"essencial"}'::jsonb) as r;
select pg_temp.assert((select (finan_agent_apagar_categoria(k_w, ((select r from r_vazia)->'categoria'->>'id')::uuid, '{}'::jsonb)->>'apagada')::boolean from ctx),
  'apagar: categoria sem lançamentos é apagada direto');
select pg_temp.assert((select ativo from finan_categorias where id = ((select r from r_vazia)->'categoria'->>'id')::uuid) = false,
  'apagar: exclusão lógica (ativo=false), como na tela');

-- com lançamentos e SEM destino: recusa, mensagem diz quantos
create temp table r_rec as select finan_agent_apagar_categoria((select k_w from ctx), (select id from cat where nome='Mercado'), '{}'::jsonb) as r;
select pg_temp.assert((select r->>'codigo' from r_rec) = 'categoria_com_lancamentos', 'apagar: com lançamentos e sem destino é recusado');
select pg_temp.assert((select r->>'mensagem' from r_rec) like '%3 lançamentos%', 'apagar: a mensagem diz quantos lançamentos a categoria tem');
select pg_temp.assert((select r->>'mensagem' from r_rec) like '%Nada foi apagado%', 'apagar: a mensagem garante que nada foi apagado');
select pg_temp.assert((select (r->>'lancamentos')::int from r_rec) = 3, 'apagar: devolve a contagem estruturada');
select pg_temp.assert((select ativo from finan_categorias where id = (select id from cat where nome='Mercado')), 'apagar: a categoria continua ativa após a recusa');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat where nome='Mercado')) = 3,
  'apagar: nenhum lançamento foi mexido após a recusa');

-- destino incompatível / inválido
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), jsonb_build_object('destino_id', (select id from cat where nome='Salário')))->>'codigo' from ctx)
  = 'destino_incompativel', 'apagar: gasto não vai para categoria de entrada');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Salário'), jsonb_build_object('destino_id', (select id from cat where nome='Lazer')))->>'codigo' from ctx)
  = 'destino_incompativel', 'apagar: entrada não vai para categoria de gasto');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), jsonb_build_object('destino_id', (select id from cat where nome='Pix')))->>'codigo' from ctx)
  = 'destino_incompativel', 'apagar: forma de pagamento nunca é destino');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), jsonb_build_object('destino_id', (select id from cat where nome='Mercado')))->>'codigo' from ctx)
  = 'destino_invalido', 'apagar: destino não pode ser a própria categoria');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), jsonb_build_object('destino_id', gen_random_uuid()))->>'codigo' from ctx)
  = 'destino_nao_encontrado', 'apagar: destino inexistente');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), jsonb_build_object('destino_id', (select c.id from finan_categorias c, ctx where c.workspace_id = ctx.wb and c.nome = 'Mercado')))->>'codigo' from ctx)
  = 'destino_nao_encontrado', 'isolamento: destino de outro workspace não existe');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Mercado'), '{"destino_id":"lixo"}'::jsonb)->>'codigo' from ctx)
  = 'destino_invalido', 'apagar: destino_id que não é id é recusado');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat where nome='Mercado')) = 3,
  'apagar: nenhuma recusa mexeu nos lançamentos');

-- pagamento e contribuição não são apagados
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Débito'), '{}'::jsonb)->>'codigo' from ctx)
  = 'categoria_protegida', 'apagar: forma de pagamento não é apagada pela integração');
select pg_temp.assert((select finan_agent_apagar_categoria(k_w, (select id from cat where nome='Reserva de emergência'), '{}'::jsonb)->>'codigo' from ctx)
  = 'categoria_protegida', 'apagar: contribuição de meta não é apagada pela integração');
select pg_temp.assert((select finan_agent_apagar_categoria(k_b, (select id from cat where nome='Mercado'), '{}'::jsonb)->>'codigo' from ctx)
  = 'categoria_nao_encontrada', 'isolamento: outro workspace não apaga categoria alheia');

-- com destino: move lançamentos, compromissos, recorrências e soma o planejado
insert into finan_compromissos (workspace_id, tipo, nome, valor, data, categoria_id)
select ctx.wa, 'saida', 'boleto', 50, date '2026-12-20', (select id from cat where nome='Mercado') from ctx;
insert into finan_recorrencias (workspace_id, categoria_id, tipo, descricao, valor)
select ctx.wa, (select id from cat where nome='Mercado'), 'saida', 'fixo', 5 from ctx;
insert into finan_estimativas (workspace_id, ano, mes, grupo, categoria_id, estimado)
select ctx.wa, 2026, 12, 'essenciais', (select id from cat where nome='Mercado'), 400 from ctx
union all select ctx.wa, 2026, 12, 'naoEssenciais', (select id from cat where nome='Lazer'), 100 from ctx;

create temp table r_ok as select finan_agent_apagar_categoria((select k_w from ctx), (select id from cat where nome='Mercado'),
  jsonb_build_object('destino_id', (select id from cat where nome='Lazer'))) as r;
select pg_temp.assert((select (r->>'apagada')::boolean from r_ok), 'apagar com destino: apagada');
select pg_temp.assert((select (r->>'lancamentos_movidos')::int from r_ok) = 3 and (select r->'destino'->>'nome' from r_ok) = 'Lazer',
  'apagar com destino: devolve quantos foram movidos e o destino');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat where nome='Lazer')) = 3,
  'apagar com destino: os 3 lançamentos foram para o destino');
select pg_temp.assert((select count(*) from finan_transacoes t, ctx where t.workspace_id = ctx.wa) = 3 and
  (select sum(valor) from finan_transacoes t, ctx where t.workspace_id = ctx.wa) = 60,
  'apagar com destino: nenhum lançamento foi apagado e a soma dos valores é a mesma');
select pg_temp.assert((select count(*) from finan_transacoes where categoria_id = (select id from cat where nome='Mercado')) = 0,
  'apagar com destino: nenhum lançamento ficou órfão');
select pg_temp.assert((select categoria_id from finan_compromissos limit 1) = (select id from cat where nome='Lazer'), 'apagar com destino: compromisso acompanhou');
select pg_temp.assert((select categoria_id from finan_recorrencias limit 1) = (select id from cat where nome='Lazer'), 'apagar com destino: recorrência acompanhou');
select pg_temp.assert((select estimado from finan_estimativas where categoria_id = (select id from cat where nome='Lazer') and mes = 12 and grupo = 'naoEssenciais') = 500
  and (select count(*) from finan_estimativas where categoria_id = (select id from cat where nome='Mercado')) = 0,
  'apagar com destino: o planejado da categoria apagada soma no destino (400+100)');
select pg_temp.assert((select ativo from finan_categorias where id = (select id from cat where nome='Mercado')) = false, 'apagar com destino: categoria ficou inativa');

-- 4. AUDITORIA e atividade da tela --------------------------------------
select pg_temp.assert((select count(distinct operacao) from finan_agent_audit
  where operacao in ('criar_categoria','renomear_categoria','apagar_categoria') and status = 'ok') = 3,
  'auditoria: as 3 operações de categoria ficam registradas');
select pg_temp.assert(exists (select 1 from finan_agent_audit where operacao = 'apagar_categoria' and status = 'erro' and codigo = 'categoria_com_lancamentos'),
  'auditoria: a recusa por lançamentos também fica registrada');

-- 5. TRANSFERÊNCIAS ------------------------------------------------------
create temp table antes as select count(*) as n, coalesce(sum(valor),0) as soma from finan_transacoes;
create temp table t1 as select finan_agent_criar_transferencia((select k_w from ctx),
  '{"valor":46.54,"conta_origem":"Asaas","conta_destino":"Itaú","data":"2026-12-16","descricao":"Saque do Asaas"}'::jsonb) as r;
select pg_temp.assert((select (r->>'criado')::boolean and (r->'transferencia'->>'valor')::numeric = 46.54
  and r->'transferencia'->>'origem' = 'agente' from t1), 'transferência: criada com origem=agente');
select pg_temp.assert((select count(*) = (select n from antes) and coalesce(sum(valor),0) = (select soma from antes) from finan_transacoes),
  'transferência: NÃO cria lançamento (entradas e saídas do mês não mudam)');
select pg_temp.assert((r->'transferencia' ? 'workspace_id') = false, 'transferência: não expõe workspace_id') from t1;
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":10,"conta_origem":"Itaú","conta_destino":" ITAU "}'::jsonb)->>'codigo' from ctx)
  = 'contas_iguais', 'transferência: origem e destino iguais (sem acento nem caixa) são recusados');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":0,"conta_origem":"A","conta_destino":"B"}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'transferência: valor zero');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":"abc","conta_origem":"A","conta_destino":"B"}'::jsonb)->>'codigo' from ctx) = 'valor_invalido', 'transferência: valor texto');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":5,"conta_origem":"","conta_destino":"B"}'::jsonb)->>'codigo' from ctx) = 'conta_origem_invalida', 'transferência: sem conta de origem');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":5,"conta_origem":"A","conta_destino":""}'::jsonb)->>'codigo' from ctx) = 'conta_destino_invalida', 'transferência: sem conta de destino');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":5,"conta_origem":"A","conta_destino":"B","data":"2026-02-31"}'::jsonb)->>'codigo' from ctx) = 'data_invalida', 'transferência: data inexistente');

-- idempotência
create temp table t2 as select finan_agent_criar_transferencia((select k_w from ctx),
  '{"valor":20,"conta_origem":"Nubank","conta_destino":"Itaú","idempotency_key":"abc-1"}'::jsonb) as r;
select pg_temp.assert((select (finan_agent_criar_transferencia(k_w, '{"valor":20,"conta_origem":"nubank","conta_destino":"Itaú","idempotency_key":"abc-1"}'::jsonb)->>'criado')::boolean from ctx) = false,
  'transferência: repetir com a mesma idempotency_key não duplica');
select pg_temp.assert((select count(*) from finan_transferencias where idempotency_key = 'abc-1') = 1, 'transferência: continua 1 registro');
select pg_temp.assert((select finan_agent_criar_transferencia(k_w, '{"valor":21,"conta_origem":"Nubank","conta_destino":"Itaú","idempotency_key":"abc-1"}'::jsonb)->>'codigo' from ctx)
  = 'idempotency_key_reutilizada', 'transferência: mesma chave com outros dados é recusada');

-- permissão, leitura, isolamento, apagar
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_transferencia(%L, '{"valor":1,"conta_origem":"A","conta_destino":"B"}')$f$, (select k_r from ctx)),
  'permissão: chave "só consultar" não cria transferência');
select pg_temp.espera_erro('42501', format($f$select finan_agent_apagar_transferencia(%L, gen_random_uuid())$f$, (select k_r from ctx)),
  'permissão: chave "só consultar" não apaga transferência');
select pg_temp.espera_erro('42501', format($f$select finan_agent_criar_transferencia(%L, '{"valor":1,"conta_origem":"A","conta_destino":"B"}')$f$, (select k_c from ctx)),
  'assinatura inativa bloqueia transferência');
select pg_temp.assert((select jsonb_array_length(finan_agent_transferencias(k_r, 2026)) from ctx) = 2, 'listar: chave de leitura vê as 2 transferências do ano');
select pg_temp.assert((select jsonb_array_length(finan_agent_transferencias(k_r, 2025)) from ctx) = 0, 'listar: outro ano vem vazio');
select pg_temp.assert((select jsonb_array_length(finan_agent_transferencias(k_b, 2026)) from ctx) = 0, 'isolamento: outro workspace não vê transferências alheias');
select pg_temp.assert((select finan_agent_apagar_transferencia(k_b, ((select r from t1)->'transferencia'->>'id')::uuid)->>'codigo' from ctx)
  = 'transferencia_nao_encontrada', 'isolamento: outro workspace não apaga transferência alheia');
select pg_temp.assert((select (finan_agent_apagar_transferencia(k_w, ((select r from t1)->'transferencia'->>'id')::uuid)->>'apagada')::boolean from ctx), 'apagar transferência: ok');
select pg_temp.assert((select count(*) from finan_transferencias) = 1, 'apagar transferência: sobrou só a outra');

-- RLS da tela: usuário logado só enxerga o próprio workspace
insert into finan_transferencias (workspace_id, data, valor, conta_origem, conta_destino) select wb, date '2026-12-01', 1, 'X', 'Y' from ctx;
select set_config('app.ws', (select wa::text from ctx), true);
set local role authenticated;
select pg_temp.assert((select count(*) from finan_transferencias) = 1, 'RLS: a tela enxerga só as transferências do próprio workspace');
insert into finan_transferencias (data, valor, conta_origem, conta_destino) values (date '2026-12-17', 7.5, 'Conta digital', 'Conta corrente');
select pg_temp.assert((select count(*) from finan_transferencias) = 2 and
  (select workspace_id from finan_transferencias where valor = 7.5) = get_my_workspace_id(),
  'tela: inserir sem workspace_id usa o do usuário logado (default) e o RLS aceita');
select pg_temp.espera_erro('42501', $f$insert into finan_transferencias (workspace_id, data, valor, conta_origem, conta_destino) values (gen_random_uuid(), date '2026-12-17', 1, 'A', 'B')$f$,
  'RLS: usuário não consegue gravar transferência em outro workspace');
select pg_temp.assert((select count(*) from finan_transferencias where origem = 'manual') = 1, 'tela: transferência criada pela tela fica com origem=manual');
reset role;

-- 6. Atividade da tela traduz as operações novas (a tela lê finan_agent_atividade)
select set_config('app.ws', (select wa::text from ctx), true);
select pg_temp.assert((select count(*) from jsonb_array_elements(finan_agent_atividade(100)) a where a->>'operacao' = 'criar_categoria') >= 1,
  'atividade: a tela recebe as operações de categoria');

rollback;
\echo TODOS OS TESTES SQL PASSARAM
