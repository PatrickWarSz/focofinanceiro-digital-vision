# FocoFinanceiro — Offline real + o que falta para o uso diário

## Antes de tudo: um erro de build ativo

O diálogo de pagamento de dívida (`DebtPaymentDialog.tsx`) chama `addDebtLedger`, que não existe no store — hoje isso quebra o build. Primeiro passo: implementar essa ação no store (grava o movimento no razão `finan_dividas_lancamentos`, atualiza o valor atual da dívida e, se houver categoria, a saída no extrato do mês). Isso também é o que faz o "aumentou/desconto" finalmente funcionar.



## Resposta curta

O programa já está funcional para você começar a usar este mês. O buraco real é justamente o que você apontou: hoje ele **não funciona offline de verdade**.

O que existe hoje: um service worker que cacheia a "casca" do app e mostra uma página "Você está offline". Ou seja, sem internet a tela abre, mas **sem seus dados e sem poder lançar gasto** — porque todos os dados vêm direto do banco na nuvem e toda gravação é enviada na hora, sem fila.

## O que vamos construir (offline-first)

### 1. Abrir sempre, mesmo sem internet
Guardar uma cópia local do seu mês/ano (categorias, lançamentos, metas, dívidas, caixa) no aparelho. Ao abrir o app:
- mostra imediatamente a cópia local (abre em milissegundos, com ou sem sinal);
- se houver internet, atualiza em segundo plano com o que está na nuvem.

### 2. Lançar gasto sem sinal
Toda gravação (novo lançamento, estimado, pagamento de dívida, aporte em meta, caixa atual) passa a entrar numa **fila de saída** local. Sem internet, ela fica guardada e o número na tela já atualiza. Quando a internet volta, a fila é enviada sozinha, na ordem, e o app recarrega do servidor.

### 3. Você sempre sabe em que estado está
- Faixa discreta "Offline — X lançamentos aguardando envio" quando não há sinal.
- Aviso rápido "Tudo sincronizado" quando a fila esvazia.
- Botão "Sincronizar agora" em Configurações, e alerta se algum item falhar (com opção de tentar de novo).

### 4. Sessão que não expira no meio do mato
Manter a sessão válida offline para o app não te jogar na tela de login sem internet.

### 5. Cache correto dos arquivos do app
Ajustar o service worker para pré-cachear os arquivos do build (não só a página de offline), de forma que qualquer tela abra sem rede.

## O que mais acho que falta (podemos fazer agora ou depois)

Prioridade alta para o uso real deste mês:
- **Lançamento em 2 toques**: atalho na tela inicial do celular e botão flutuante que já abre valor + categoria mais usada.
- **Recorrências automáticas**: contas fixas entrando sozinhas todo mês, sem você cadastrar de novo.
- **Fechamento do mês**: um passo simples que copia estimados/recorrências para o mês seguinte.
- **Exportar CSV/planilha** dos lançamentos (backup e confiança).

Prioridade média:
- Notificação de conta a vencer (no celular).
- Anexo de comprovante (foto) no lançamento.
- Resumo semanal do coach IA.

## Detalhes técnicos

- Camada local com IndexedDB (via `idb-keyval`) guardando o snapshot de `FinanceState` por ano; `store.tsx` hidrata desse snapshot antes de chamar `loadFinanceState`.
- Substituir o `sync()` fire-and-forget por um **outbox**: cada mutação vira `{id, tipo, payload, tentativas}` persistido; um worker de sincronização drena a fila com retry exponencial em `online` e ao abrir o app. Estado local permanece a fonte da UI (optimistic).
- Erros de rede não derrubam mais o estado; só erros de negócio (validação/RLS) marcam o item como falho e são exibidos.
- `public/sw.js`: precache dos assets do build (lista gerada no build) + navegação `NetworkFirst` com fallback para o shell cacheado em vez de `offline.html` quando houver snapshot.
- Sessão Supabase com `persistSession` no armazenamento local do app; `AuthGuard` não redireciona para login quando `navigator.onLine === false` e existe sessão em cache.
- Funções de IA continuam exigindo internet — offline elas ficam desabilitadas com aviso claro.

## Escopo desta entrega

Itens 1 a 5 (offline-first completo). Os extras da segunda seção ficam para a sequência, conforme você priorizar.
