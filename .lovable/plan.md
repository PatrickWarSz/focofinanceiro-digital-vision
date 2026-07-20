Vou reestruturar o app em três frentes pra resolver o que você apontou: navegação confusa, mês errado por acidente, e metas desconectadas dos lançamentos.

## 1. Navegação — sair da bagunça

**Sidebar desktop reorganizada em grupos claros, sem lista de 12 meses fixa:**

```text
PRINCIPAL
  Início (mês atual)
  Coach IA
  Calendário
  Relatório anual

PLANEJAMENTO
  Metas
  Recorrências
  Bola de Neve

SISTEMA
  Configurações
```

- A lista JAN…DEZ some da lateral. Não vai mais existir "clicar em Julho e cadastrar no mês errado".
- Os meses viram um **seletor de mês no topo da tela do mês** (chevron ‹ Junho 2026 › + dropdown com os 12 meses do ano). Sempre destacando qual mês está aberto, com selo "Mês atual" quando for hoje.
- Ao clicar em "Início", cai direto no **mês atual** (não mais no relatório anual). Relatório anual vira uma aba secundária.

**Mobile:** bottom nav continua com 5 atalhos, mas troco "Contas" por "Mês" pra deixar explícito que é o mês corrente.

## 2. Tela única do mês, sem erro de contexto

- Rota `/` passa a renderizar o **mês atual** automaticamente (redireciona pra `/mes/<mes-atual>`).
- Cabeçalho grande com **nome do mês + ano + selo "Mês atual" / "Passado" / "Futuro"** em cor diferente pra você nunca se confundir.
- Botões ‹ Anterior / Próximo › ao lado do nome, e dropdown de mês pra pular direto.
- Se você estiver num mês que não é o atual, aparece um botão pequeno **"Voltar pro mês atual"** persistente.

## 3. Onboarding e primeira impressão

Ao abrir o app pela primeira vez (ou quando o mês está vazio), a tela mostra um **guia visível de 3 passos** direto no corpo da página (não modal escondido):

1. Cadastre suas entradas previstas
2. Defina os gastos essenciais
3. Registre o primeiro lançamento

Cada passo com um botão de ação que abre exatamente o campo certo. Some assim que preenchido.

## 4. Metas conectadas aos lançamentos (o bug funcional)

Hoje "Metas" é uma tela isolada. Vou conectar:

- No `TransactionSheet` (Novo lançamento), quando o tipo for **saída** e a categoria for do grupo **"contribuição"** (ou marcada como aporte), aparece um novo campo **"Meta destino"** com dropdown das metas ativas.
- Ao salvar, o valor é somado ao `guardado` da meta escolhida automaticamente.
- Na tela de Metas, cada meta mostra **histórico de aportes** (data, valor, mês de origem) além do progresso.
- Quando reverter/excluir o lançamento, o aporte é desfeito da meta.
- Bola de Neve ganha o mesmo tratamento: lançamento de saída em categoria "pagamento" com dropdown opcional "Dívida destino" que baixa o saldo da dívida escolhida.

## Detalhes técnicos

- `AppShell.tsx`: remover bloco "Meses", reagrupar NavLinks em seções com título. Adicionar componente `MonthSwitcher` reutilizável.
- `routes/index.tsx`: virar redirect pro mês atual usando `beforeLoad` e `redirect()` do TanStack Router. Relatório anual move pra `/ano` (novo arquivo).
- `routes/mes.$mes.tsx`: header ganha `MonthSwitcher` + selo de status; botão "Voltar pro mês atual" quando aplicável.
- `lib/finance/types.ts`: `Transaction` ganha campos opcionais `goalId?: string` e `snowballDebtId?: string`.
- `lib/finance/store.tsx`: `addTransaction`/`removeTransaction` atualizam `metas[i].guardado` e `snowball[i].pagamentos` quando o vínculo existe.
- `components/finance/TransactionSheet.tsx`: campos condicionais de meta/dívida quando a categoria é aporte/pagamento.
- `routes/metas.tsx`: card de cada meta mostra lista dos últimos aportes vindos de lançamentos.
- Onboarding inline substitui o modal atual em `components/finance/Onboarding.tsx` — vira um checklist no topo do mês.

Nada de mudança em backend/assinatura/auth.
