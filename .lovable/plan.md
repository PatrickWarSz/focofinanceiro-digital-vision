# Plano: FocoFinanceiro → SaaS TOP

## O que a planilha faz e ainda não temos (ou temos fraco)

| Módulo da planilha | Status hoje | Ação |
|---|---|---|
| Controle de fatura do cartão (valor meses anteriores + atual + pago, por mês, por cartão) | Parcial (só gasto no cartão) | Refazer com fluxo dedicado de fatura |
| Situação da saída (à vista × cartão) | Ausente | Card no mês com split visual |
| Reserva de Emergência (custo essencial × 6 meses + simulador c/ juros compostos) | Ausente | Módulo novo `/reserva` |
| Simulador de Independência Financeira (patrimônio × renda passiva) | Ausente | Módulo novo `/independencia` |
| Comparador de rendimento (Selic/CDB/Poupança/etc) | Ausente | Widget dentro de Reserva/Independência |
| Metas com foto/capa | Só cor | Adicionar upload de imagem |
| Relatório anual (top gastos, categorias, dívidas pagas, contribuições) | Simples | Reforçar com rankings e comparativos mês a mês |

## Diferenciais para virar "EU PRECISO DISSO"

1. **Modo "Fecho do mês"** — wizard de 60s no fim do mês: revisar fatura, categorizar pendentes, alocar sobra em metas/reserva/dívidas (o app sugere onde colocar via IA).
2. **Health Score financeiro** (0–100) no topo do dashboard, calculado a partir de: taxa de poupança, cobertura da reserva, % comprometido com dívidas, aderência ao plano. Aparece com badge de evolução mês a mês.
3. **Projeção de 12 meses** — gráfico do saldo projetado usando recorrências + metas + snowball (mostra "se você seguir o plano, em dez/2026 terá R$ X").
4. **Alertas inteligentes** — passou do estimado em X categoria, fatura fechando em N dias, meta atrasada, reserva abaixo do ideal.
5. **Import CSV de extrato bancário** (Nubank/Itaú/Bradesco) com categorização automática por regras + IA.
6. **Compartilhar meta** (link público read-only da meta com progresso — viraliza).
7. **Exportar relatório PDF mensal** com marca própria.

## Escopo desta rodada (o que vou entregar agora)

Prioridade em impacto visível + fidelidade à planilha:

### 1. Fatura de cartão dedicada (planilha fiel)
- Nova aba no mês: por cartão → `valor meses anteriores` + `valor atual (fatura)` + `valor pago`
- Deriva do controle de gastos no cartão + pagamentos manuais
- Card "Situação da saída" no mês: total, à vista, no cartão

### 2. Reserva de Emergência (`/reserva`)
- Input: custos essenciais do mês (auto-preenchido do planejamento)
- Meta: 3/6/12 meses (usuário escolhe)
- Simulador c/ juros compostos: capital inicial + contribuição mensal + rentabilidade a.m → tempo p/ atingir
- Comparador embutido: Selic, CDB 100% CDI, Poupança, Caixinha Nubank

### 3. Independência Financeira (`/independencia`)
- Custo de vida essencial (mês) + idade atual + idade de aposentadoria + rentabilidade média
- Calcula: patrimônio necessário, contribuição mensal necessária, projeção com juros compostos
- Gráfico de acumulação ao longo dos anos

### 4. Health Score no dashboard mensal
- Cálculo transparente (usuário clica e vê a fórmula)
- Componentes: poupança, reserva, dívidas, aderência ao plano
- Cor + delta vs. mês anterior

### 5. Projeção 12 meses no `/ano`
- Linha de saldo projetado usando recorrências ativas + snowball + aportes de meta

### 6. Meta com capa (foto)
- Upload local (Supabase Storage se disponível, senão base64 comprimido)

### 7. Polimento
- Consolidar navegação lateral por seções claras (já feito em parte)
- Empty states com CTA direto pro módulo relevante
- Skeleton loaders nos módulos pesados

## Fora desta rodada (deixo para próxima se topar)

- Import de CSV bancário (precisa parser por banco)
- Alertas via push notification (precisa VAPID + service worker)
- Compartilhar meta pública (precisa rota pública + Supabase policy)
- Export PDF mensal (biblioteca pesada, faço se pedir)
- Modo Fecho do Mês (wizard) — depende dos módulos acima estarem prontos

## Notas técnicas
- Todos os cálculos financeiros ficam em `src/lib/finance/calculations.ts` (puro, testável)
- Novos tipos em `types.ts`: `Fatura`, `ReservaConfig`, `IndependenciaConfig`, `Meta.capaUrl`
- Store estende com `faturas[]`, `reservaConfig`, `independenciaConfig`, persistindo em Supabase quando logado
- Nenhuma quebra nos dados existentes (migrations opcionais com defaults)

Confirma que posso tocar essas 7 entregas nesta rodada? Se quiser mudar prioridade (ex: começar por Health Score + Projeção antes de Reserva/Independência), me diz.
