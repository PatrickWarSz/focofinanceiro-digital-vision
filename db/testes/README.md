# Testes das funções SQL de agentes e da tela

Rodam só num Postgres **local** (nunca no Supabase de produção). Provam as regras no banco:
categorias, transferências, saldo inicial, planejamento, cartões, pagamento de fatura e semente.

    createdb foco_teste
    psql foco_teste -v ON_ERROR_STOP=1 -f db/testes/esquema_minimo.sql
    for f in db/20261215_agent_api.sql db/20261216_agent_api_etapa2.sql \
             db/20261217_agent_api_etapa4.sql db/20261219_agent_categorias.sql \
             db/20261220_agent_transferencias.sql db/20261221_agent_saldo_inicial_planejamento.sql \
             db/20261222_agent_cartoes.sql db/20261223_categorias_tela_semente.sql; do
      psql foco_teste -v ON_ERROR_STOP=1 -f $f
    done
    for t in categorias_transferencias saldo_planejamento cartoes categorias_tela; do
      psql foco_teste -v ON_ERROR_STOP=1 -f db/testes/$t.test.sql
    done

Cada teste termina com `ok: <nome>`; qualquer falha derruba o script com a mensagem do teste.
Resultado esperado: 94 + 43 + 65 + 46 = 248 asserções, e cada migração roda duas vezes sem erro
(são idempotentes). O esquema mínimo só tem as colunas que as funções usam: as tabelas reais
não estão no repositório.
