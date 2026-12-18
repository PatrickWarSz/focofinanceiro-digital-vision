# supabase/ — o que roda no Supabase e agora está no Git

O projeto Supabase "Vexo Project" é **compartilhado** com outros produtos da Vexo. Aqui ficam só
as peças do FocoFinanceiro (cobrança via Asaas).

## functions/ — cópia do que está no ar em 17/12/2026 (sem mudar comportamento)

| Função | JWT na borda | Como se protege |
|---|---|---|
| `asaas-customer` | desligado | valida o token no código + exige admin do workspace |
| `asaas-checkout` | ligado | token + admin do workspace; preço vem do servidor |
| `asaas-cancel-sub` | ligado | token + admin do workspace |
| `asaas-webhook` | desligado (é o Asaas que chama) | token secreto `asaas-access-token` |

Transcritas do código publicado (CRLF virou LF e os comentários de cabeçalho das funções
auxiliares foram omitidos). Antes de depender delas, confira com
`supabase functions download <nome>` e um `diff`.

Implantação (feita pelo Patrick): `supabase functions deploy <nome> --project-ref <ref>`.
Para `asaas-customer` e `asaas-webhook` mantenha `--no-verify-jwt`, como hoje.

### Segredos que estas funções leem (só os NOMES; valores ficam no Supabase)
`ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

## propostas/ — correções prontas, NÃO publicadas
- `asaas-webhook/` — webhook com idempotência (+ `db/20261218_asaas_webhook_eventos.sql`).
- `asaas-checkout.sem-duplicar.patch` — impede criar uma segunda assinatura no Asaas.
  Aplicar com `patch -p0 < supabase/propostas/asaas-checkout.sem-duplicar.patch`
  na raiz do projeto. Não testado contra o Asaas: use o sandbox primeiro.

## O que ainda NÃO está versionado (precisa exportar do banco)
Schema e RLS das tabelas do FocoFinanceiro (`workspaces`, `usuarios`, `finan_*`) vivem só no
Supabase. A pasta `db/` tem apenas as migrações recentes (dívidas e API de agentes). Para exportar:

    supabase db dump --project-ref <ref> --schema public -f db/schema_publico.sql
    supabase db dump --project-ref <ref> --schema public --role-only   # só se precisar dos papéis

E para auditar RLS (cole no SQL Editor; é só leitura):

    select c.relname as tabela, c.relrowsecurity as rls_ligada,
           (select count(*) from pg_policies p
             where p.schemaname = 'public' and p.tablename = c.relname) as politicas
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and (c.relname like 'finan\_%' or c.relname in ('workspaces', 'usuarios'))
    order by 1;

Toda tabela com `rls_ligada = false` ou `politicas = 0` precisa de atenção.
