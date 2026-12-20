# Testes das funções SQL de agentes

Rodam só num Postgres **local** (nunca no Supabase de produção). Servem para provar as regras
de categorias e transferências (duplicidade, destino ao apagar, escopo, idempotência).

    createdb foco_teste
    psql foco_teste -v ON_ERROR_STOP=1 -f db/testes/esquema_minimo.sql
    for f in db/20261215_agent_api.sql db/20261216_agent_api_etapa2.sql \
             db/20261217_agent_api_etapa4.sql db/20261219_agent_categorias.sql \
             db/20261220_agent_transferencias.sql; do psql foco_teste -v ON_ERROR_STOP=1 -f $f; done
    psql foco_teste -v ON_ERROR_STOP=1 -f db/testes/categorias_transferencias.test.sql

Cada teste termina com `ok: <nome>`; qualquer falha derruba o script com a mensagem do teste.
