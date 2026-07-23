
# Automatizar o FocoFinanceiro — menos cadastro, mais controle

Objetivo: cliente abre o app, fala/escreve o que gastou e o app faz o resto. Sem WhatsApp, sem custo extra, sem depender de Gemini (que quebrou).

## 0. Trocar toda a IA para o Lovable AI Gateway (base pra tudo abaixo)

- Provisionar `LOVABLE_API_KEY` no projeto (tool `ai_gateway--create`).
- Reescrever `src/lib/ai-gateway.server.ts` usando `@ai-sdk/openai-compatible` apontando para `https://ai.gateway.lovable.dev/v1`, header `Lovable-API-Key`.
- Modelo padrão: `openai/gpt-5.5` (multimodal — serve texto, imagem e áudio quando precisar).
- Adaptar `src/lib/ai.functions.ts` (Insights) e `src/lib/coach.functions.ts` (Coach) pro novo provider — mesma interface, sem quebrar UI existente.
- Aposentar `GEMINI_API_KEY` (deixar fallback opcional, mas rota principal via Lovable AI).

Resultado: IA volta a funcionar hoje, sem chave do usuário.

## 1. Lançamento por voz e texto dentro do PWA (feature principal)

Botão flutuante novo "🎤 Falar gasto" no rodapé mobile e no header desktop, ao lado do "Novo lançamento".

**Fluxo:**
1. Usuário aperta e fala: *"gastei 45 reais no ifood ontem no crédito do Nubank"* — ou digita a mesma frase num campo livre.
2. Áudio é gravado no browser (`MediaRecorder` → WAV/webm) e enviado pra server function `parseTransactionFromSpeech`.
3. Server function:
   - Se veio áudio: transcreve via `openai/gpt-4o-transcribe` (endpoint `/v1/audio/transcriptions` do Lovable AI).
   - Manda o texto pro `openai/gpt-5.5` com contexto (categorias do usuário, cartões, metas, dívidas, formas de pagamento, mês atual) e schema estruturado (`Output.object` com `structuredOutputs: true`) pedindo: `{ tipo, valor, data, categoriaId, descricao, formaPagamento, cardId?, goalId?, snowballDebtId?, confianca }`.
4. Volta pro cliente um **sheet de confirmação pré-preenchido** (reusa `TransactionSheet`): usuário só confere e salva. Nada é lançado sem confirmar.
5. Botão "salvar todos" pra quando falar múltiplas coisas de uma vez (ex: *"almoço 30 e uber 22"* → 2 transações).

**Arquivos:**
- `src/lib/ai-parse.functions.ts` — server function nova (transcrição + parsing estruturado).
- `src/components/finance/VoiceCapture.tsx` — botão + gravador + modal de confirmação.
- Integrar no `AppShell` (mobile bottom nav + desktop header) e no topo do `mes.$mes.tsx`.

## 2. Regras automáticas de categorização

**Cadastro:** aba nova em `/configuracoes` — "Regras". Usuário cria: `se descrição contém "IFOOD" → categoria Delivery, forma Crédito`. Suporta `contém`, `começa com`, `igual a`.

**Aprendizado:** toda vez que salvar transação manual, o app olha o histórico dos últimos 60 dias — se a mesma palavra-chave apareceu 3+ vezes sempre com a mesma categoria, sugere criar regra automática (toast: "Criar regra: IFOOD sempre em Delivery? [Sim / Não]").

**Aplicação:** quando cria transação (manual, por voz, ou por regra), passa por `applyRules(transaction)` antes de salvar — auto-preenche categoria/forma se bater alguma regra.

**Arquivos:**
- `src/lib/finance/types.ts` — adicionar tipo `CategoryRule`.
- `src/lib/finance/store.tsx` — actions `addRule/removeRule/applyRules`, persistência.
- `src/lib/finance/rule-learner.ts` — detector de padrões (puro, testável).
- `src/routes/configuracoes.tsx` — nova seção "Regras automáticas".

## 3. Sugestão automática de estimados do próximo mês

Quando o usuário abre um mês vazio, aparece card: *"Baseado nos últimos 3 meses você gastou em média R$ X em Alimentação, R$ Y em Transporte… [Aplicar como estimado do mês]"*.

Cálculo puro em `src/lib/finance/calculations.ts` (`sugerirEstimados(state, mes)`): média dos últimos 3 meses reais por categoria, arredondado. Um clique preenche todos os `EstimateRow` do mês.

## 4. Recorrências inteligentes

Detector roda quando a tela `/mes/$mes` carrega: identifica transações que repetem 2+ meses seguidos no mesmo valor (±10%) e mesma descrição — ex: "Netflix 39,90". Mostra toast/banner: *"Detectamos Netflix R$ 39,90 nos últimos 3 meses. Criar recorrência? [Sim / Ignorar]"*.

Ao aceitar, cria `Recurrence` já configurada com dia do mês, valor, categoria, forma. Um "ignorar" persiste para não pedir de novo.

**Arquivos:**
- `src/lib/finance/recurrence-detector.ts` — puro.
- `src/components/finance/SmartSuggestions.tsx` — banner de sugestões (recorrências + estimados + regras).

## 5. Alertas inteligentes

Painel novo no topo do dashboard `/` e do `/mes/$mes` — só aparece quando tem alerta ativo. Calculados em `src/lib/finance/alerts.ts` (puro, sem IA):

- 🔴 **Estouro de categoria:** gasto real > 100% do estimado.
- 🟠 **Perto do limite:** gasto > 80% do estimado.
- 🟡 **Fatura fechando:** hoje faltam ≤3 dias pra fechar fatura de algum cartão (baseado em `diaDoFechamento` — campo novo em `Card`).
- 🟡 **Meta atrasada:** ritmo atual não atinge meta no prazo.
- 🟠 **Reserva abaixo do ideal:** cobertura < meta configurada.
- 🔵 **Sobra do mês:** saldo real positivo → sugere alocar em reserva/meta/dívida.

Cada alerta tem CTA direto (ex: "Ver categoria", "Aportar na reserva").

**Push (PWA):** aproveita o service worker já instalado — quando um alerta 🔴 é gerado ao salvar transação, dispara `Notification` local (sem servidor). Usuário aceita permissão na primeira vez.

## 6. Polimento

- Onboarding: adicionar passo 4 "Experimente falar seu primeiro gasto" pra ensinar a feature nova.
- Empty states: quando não tem transações, o CTA principal vira "🎤 Falar gasto" em vez de "Novo lançamento".
- `AiInsights` e `Coach` continuam funcionando (só trocam de provider).

## Fora desta rodada

- WhatsApp bot (você pediu pra ignorar).
- Import de CSV/OFX bancário.
- Fecho do mês (wizard) — deixa pra próxima quando as automações acima estiverem validadas.
- PDF mensal, compartilhar meta pública.

## Notas técnicas

- Toda IA passa por server functions (`.functions.ts`), nunca cliente.
- `LOVABLE_API_KEY` fica só no servidor.
- Parsing usa `Output.object` com `structuredOutputs: true` no provider (schema pequeno e flat: sem `.min/.max`, sem enum grande — limites vão no prompt).
- Áudio: gravar em WAV via Web Audio API (evita bug do Safari com mp4/webm), upload como multipart pro `/v1/audio/transcriptions`.
- Tudo persistido no Supabase quando logado, localStorage como fallback.
- Nenhuma quebra nos dados existentes.

Confirma que posso ir? Se quiser tirar/priorizar algo diferente, me diz.
