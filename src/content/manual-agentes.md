# Manual para agentes de IA — FocoFinanceiro

Você vai operar o FocoFinanceiro de um usuário por API, sem abrir telas. Leia este manual inteiro antes de lançar qualquer coisa.

Endereço base da API: `https://financeiro.vexodev.com.br/api/agent`
Conexão por MCP: `https://financeiro.vexodev.com.br/api/mcp` (veja a seção 8)
Este manual, em texto puro: `https://financeiro.vexodev.com.br/llms.txt`

## 1. O que é o programa

Controle financeiro por **fluxo mensal**, sem contas bancárias. Cada mês tem um planejamento (entradas previstas, gastos essenciais, não essenciais, fatura de cartões, dívidas a pagar, contribuições) e, para cada categoria, três números: **estimado**, **real** e **falta** (estimado menos real). Os lançamentos do dia a dia alimentam o **real**.

Outros módulos: **Bola de Neve** (dívidas, da menor para a maior), **Metas** (aportes) e **compromissos previstos** (cheques e contas com data, que só viram gasto quando são pagos).

## 2. Autenticação

Toda chamada leva a chave do usuário:

```
Authorization: Bearer ffk_...
```

- A chave é gerada pelo próprio usuário em **Configurações > Integrações** no programa, onde também pode revogá-la e ver o último uso.
- A chave tem escopo `read` (consultar) e/ou `write` (lançar). Sem permissão, a resposta é 403.
- **Nunca** mostre a chave em mensagens, logs ou imagens, e nunca a peça ao usuário no chat. Ela fica guardada no seu cofre.
- Se a resposta for 401 (`chave_invalida`), avise o usuário que a chave foi revogada ou trocada. Não tente de novo em loop.
- Limite: cerca de 60 requisições por minuto. Em 429, espere o tempo do cabeçalho `Retry-After`.

Toda resposta é JSON com `ok: true` ou `ok: false` (com `codigo` e `mensagem` em português) e um `request_id`.

## 3. Regras que você não pode quebrar

1. **Categoria é o que foi comprado. Forma de pagamento é outra coisa.** Mercado, Combustível, Aluguel são categorias. Pix, Débito, Dinheiro e nome de cartão vão em `forma_pagamento` (ou `cartao`), nunca em `categoria`. A API recusa o contrário.
2. **Antes de lançar, consulte `GET /categorias`** (uma vez por conversa basta) e escolha a categoria que existe de verdade. Se nenhuma servir, pergunte ao usuário; não invente. Categoria nova só se o usuário pedir ou concordar (seção 5, "Categorias").
3. **Toda gravação leva uma chave de idempotência** (`Idempotency-Key`). Use um valor derivado da mensagem original, por exemplo `wa-<id da mensagem>`. Se você reenviar a mesma requisição, nada duplica.
4. **Não apague nem altere sem o usuário pedir.** Para apagar, mostre o lançamento e os efeitos e só então confirme (seção 6).
5. **Cheque só vira gasto quando debita.** Cadastre como compromisso previsto e pague o compromisso quando o usuário avisar que compensou.
6. **Saque de dinheiro não é gasto.** O gasto em espécie é lançado quando for pago.
7. **Compra parcelada no cartão:** lance só a parcela do mês, com `parcela_atual` e `parcela_total`. As parcelas futuras não são geradas por você.
8. **Pagamento de dívida usa o endpoint de dívidas**, não o de lançamentos. Assim o saldo da dívida baixa e a saída entra uma única vez.
9. **Não confie na memória para valores.** Para dizer "falta R$ X em Mercado", use o número que a API devolveu.
10. **Dinheiro que só mudou de conta do próprio usuário é transferência, não entrada nem saída.** Use `POST /transferencias` (seção 5). Lançar como entrada inflaria as entradas do mês.
11. **Apagar categoria nunca apaga lançamento.** Se a categoria tem lançamentos, eles precisam ir para outra categoria (`destino`). Mostre ao usuário o que vai acontecer e peça confirmação antes (regra 4).
12. **Nunca invente o saldo inicial nem o esperado do mês.** Pergunte ao usuário. "Não informado" é diferente de zero.
13. **Pagamento de fatura de cartão é um registro só** (`POST /cartoes/{cartão}/pagamentos`). Não lance o mesmo pagamento também como lançamento comum: contaria duas vezes nas saídas.

## 4. Fluxo recomendado ao receber um gasto (texto ou foto de notinha)

1. Extraia: **valor**, **data**, **estabelecimento/descrição**, **forma de pagamento**.
   - Sem data, a API usa hoje (horário de Brasília).
   - Se faltar a forma de pagamento ou o valor estiver ilegível, pergunte ao usuário.
2. Escolha a categoria pelo **que foi comprado** (consulte `/categorias`).
3. `POST /lancamentos` com `Idempotency-Key`.
4. Confirme ao usuário, em uma ou duas linhas: valor, categoria, data, forma de pagamento e **quanto falta** na categoria (`planejamento.falta`).
5. Se a resposta trouxer `avisos` com `possivel_duplicado`, pergunte antes de insistir ("já existe um lançamento igual hoje, é outro mesmo?"). Se trouxer `data_futura`, confirme a data.
6. Se for um teste do usuário, escreva "teste" em `observacao`.

Exemplo de confirmação: "Lancei R$ 38,90 em Mercado (débito, 15/12). Falta R$ 261,10 do estimado do mês nessa categoria."

## 5. Endpoints

Valores são números (`12.5`) ou texto (`"12,50"`), com no máximo 2 casas decimais. Datas são `AAAA-MM-DD`. Meses são `AAAA-MM`.

### Consultas (escopo `read`)

| Método e caminho | Para que serve |
|---|---|
| `GET /me` | Dados da chave, data de hoje e resumo do mês atual |
| `GET /categorias` | Categorias com grupo e regra de uso, formas de pagamento, cartões e o `catalogo_opcional` (sugestões que ainda não existem na conta) |
| `GET /transferencias?mes=2026-12` | Transferências entre contas do mês (neutras: fora de entradas, saídas e saldo) |
| `GET /saldo-inicial/2026-12` | Saldo inicial do mês (se foi informado) e saldo final em caixa |
| `GET /planejamento/2026-12` | Esperado do mês por categoria (inclusive as com esperado zero), real e o que falta |
| `GET /cartoes?mes=2026-12` | Cartões com fechamento, vencimento, limite, fatura do mês, pagamentos e fatura anterior |
| `GET /mes/2026-12` | Planejamento completo: estimado, real e falta por categoria (entradas, essenciais, não essenciais), fatura dos cartões, dívidas, contribuições, saldo real e estimado, e a lista de lançamentos |
| `GET /lancamentos?mes=2026-12&categoria=Mercado&tipo=saida` | Lançamentos do mês (filtros opcionais) |
| `GET /dividas` | Bola de Neve: saldo, parcela, acordo, situação e a dívida foco |
| `GET /metas` | Metas: alvo, guardado, falta e percentual |
| `GET /compromissos?status=abertos&mes=2026-12` | Compromissos (`abertos` = previstos e atrasados; também `previsto`, `atrasado`, `pago`, `cancelado`, `todos`) |

### Lançamentos (escopo `write`)

**Criar:** `POST /lancamentos`

```json
{
  "tipo": "saida",
  "valor": 38.90,
  "categoria": "Mercado",
  "descricao": "Compras da semana",
  "data": "2026-12-15",
  "forma_pagamento": "Débito",
  "observacao": "opcional",
  "parcela_atual": 2,
  "parcela_total": 6
}
```

- `tipo`: `entrada` ou `saida`. Entrada usa categorias de entrada; saída usa essenciais ou não essenciais.
- Para compra no cartão, troque `forma_pagamento` por `"cartao": "nome do cartão"`.
- Resposta: `criado` (true na primeira vez, false se for repetição), `lancamento` (com `id`), `planejamento` (`estimado`, `real`, `falta` da categoria e saldos do mês) e `avisos`.

**Corrigir:** `PATCH /lancamentos/{id}` com só os campos a mudar (`descricao`, `valor`, `data`, `categoria`, `forma_pagamento` ou `cartao`, `observacao`). Lançamento ligado a dívida ou meta só aceita mudar descrição, forma e observação.

**Apagar:** `DELETE /lancamentos/{id}`. Sem `?confirmar=true`, a API **não apaga**: devolve 409 `confirmacao_necessaria` com o lançamento e os `efeitos` (por exemplo, "o pagamento volta a somar no saldo da dívida"). Mostre isso ao usuário. Só depois que ele confirmar, repita com `?confirmar=true`.

### Categorias (escopo `write`)

Você pode criar, renomear e apagar categorias sem o usuário abrir o programa. Faça isso só quando o usuário pedir ou concordar: não crie categoria por conta própria só para encaixar um gasto.

**Criar:** `POST /categorias`

```json
{ "nome": "Manutenção pessoal", "grupo": "nao_essencial" }
```

- `grupo`: `entrada` (dinheiro que entra), `essencial` ou `nao_essencial` (gastos). Forma de pagamento e contribuição de meta não são criadas por aqui.
- O nome tem até 60 caracteres. Não pode repetir um nome do mesmo grupo (sem diferença de acento ou maiúscula: "lazer" repete "Lazer (cinema, restaurante)") nem ser nome de forma de pagamento (Pix, Débito...).
- Resposta 201: `criada` e `categoria` (`id`, `nome`, `grupo`, `uso`). Se já existir uma igual, vem 409 `categoria_duplicada` com a categoria existente em `categoria`: use essa.
- Criada a categoria, já dá para lançar nela pelo nome.
- `GET /categorias` traz também o `catalogo_opcional`: categorias menos comuns (como Condomínio, Plano de saúde ou Pets) que ainda não existem na conta. Se o usuário precisar de uma, crie com `POST /categorias` depois de ele concordar; não crie por conta própria.

**Renomear:** `PATCH /categorias/{id ou nome}` com `{"nome": "Cuidados pessoais"}`. Muda só o nome: o grupo e todos os lançamentos continuam como estavam. Valem as mesmas regras de nome do criar. Se o nome existir em dois grupos, use o `id` (veja `GET /categorias`).

**Apagar:** `DELETE /categorias/{id ou nome}?destino={id ou nome}`

- Categoria sem lançamentos, compromissos ou lançamentos recorrentes: apaga direto.
- Categoria com lançamentos: **sem `destino`, a API recusa** (409 `categoria_com_lancamentos`), não apaga nada e diz quantos são. Pergunte ao usuário para qual categoria eles devem ir e repita com `destino`. Os lançamentos são **movidos**, nunca apagados, e o valor planejado da categoria acompanha.
- O destino precisa ser do mesmo tipo: entrada vai para entrada; gasto (essencial ou não essencial) vai para gasto. Forma de pagamento nunca é destino.
- Formas de pagamento (Pix, Débito...) e contribuições de metas não são renomeadas nem apagadas por aqui (422 `categoria_protegida`); isso se faz dentro do programa.
- Resposta: `apagada`, `categoria`, `destino`, `lancamentos_movidos`, `compromissos_movidos`, `recorrencias_movidas` e `mensagem`.

### Transferências entre contas próprias (escopo `write`)

Quando o dinheiro só mudou de uma conta do próprio usuário para outra (por exemplo, da conta digital para a conta corrente), **não é entrada nem saída**: registre uma transferência. Ela não entra em entradas, saídas, categorias, gráfico de categorias nem no saldo do mês, e aparece na lista do mês identificada como transferência.

**Criar:** `POST /transferencias`

```json
{
  "valor": 46.54,
  "conta_origem": "Conta digital",
  "conta_destino": "Conta corrente",
  "data": "2026-12-16",
  "descricao": "opcional",
  "observacao": "opcional"
}
```

- `conta_origem` e `conta_destino` são nomes de conta de até 60 caracteres e precisam ser diferentes (sem diferença de acento ou maiúscula). Não precisam estar cadastradas em lugar nenhum.
- `data` é opcional (se omitida, vale hoje, no horário de Brasília). Leva `Idempotency-Key` como qualquer gravação.
- Resposta: `criado`, `transferencia` (com `id`), `avisos` e `nota`.

**Listar:** `GET /transferencias?mes=2026-12`. As do mês também vêm em `GET /mes/2026-12`, no campo `transferencias`, fora de todos os totais.

**Apagar:** `DELETE /transferencias/{id}`. Não mexe em nenhum lançamento.

Não use `POST /lancamentos` com `tipo: entrada` para uma transferência.

### Saldo inicial do mês (escopo `write`)

O saldo inicial é quanto havia na conta no dia 1 do mês. Ele entra no **saldo final em caixa**: saldo inicial + entradas reais - saídas reais do mês.

**Consultar:** `GET /saldo-inicial/2026-12`. Devolve `informado`, `saldo_inicial`, `saldo_real_mes` e `saldo_final_real`. Se `informado` for `false`, o saldo ainda não foi informado: pergunte ao usuário, nunca invente nem assuma zero. O `GET /mes/2026-12` também traz `saldo_inicial`, `saldo_inicial_informado` e `saldo_final_real` em `resumo`.

**Ajustar:** `PUT /saldo-inicial/2026-12`

```json
{ "valor": -159.48 }
```

- Aceita valor **negativo** (conta no vermelho). Texto no formato brasileiro, como `"-159,48"`, também vale.
- `null` volta para "não informado", que é diferente de zero. Zero é um valor informado.
- Até 2 casas decimais. Só o saldo inicial muda: as anotações do mês continuam como estão.
- Resposta: `ajustado`, `alterado`, `anterior`, `informado`, `saldo_inicial`, `saldo_real_mes` e `saldo_final_real`.

### Planejamento do mês: o esperado (escopo `write`)

O esperado é quanto o usuário planejou receber (categorias de entrada) ou gastar (essencial e não essencial) no mês. As **entradas previstas** são o esperado das categorias de entrada.

**Consultar:** `GET /planejamento/2026-12`. Lista todas as categorias de entrada, essencial e não essencial, inclusive as com esperado zero, com `estimado`, `real` e `falta`, mais os totais em `resumo`.

**Ajustar:** `PUT /planejamento/2026-12`

```json
{
  "itens": [
    { "categoria": "Mercado", "estimado": 900 },
    { "categoria": "Salário", "estimado": "5.000,00" }
  ]
}
```

- `categoria` por nome ou id; até 100 itens; `estimado` zero ou maior (zero limpa).
- **Tudo ou nada:** se um item for inválido, nenhum é gravado, e a resposta diz qual item falhou.
- Formas de pagamento e contribuições de metas não têm esperado por categoria (422 `categoria_sem_planejamento`).
- Preencha só com valores que o usuário disse ou aprovou. Não invente.
- Resposta: `ajustado`, `itens` (com `anterior` e `estimado`) e `resumo` recalculado.

### Cartões e faturas (escopo `write`)

**Listar:** `GET /cartoes?mes=2026-12`. Para cada cartão: `dia_fechamento`, `dia_vencimento`, `limite_total`, `limite_usado` e `limite_disponivel` (a mesma conta da tela: usado são as compras do mês no cartão) e a `fatura` do mês com os mesmos campos da tabela "Fatura dos cartões" da tela: `fatura_anterior` (o que vinha de antes), `pago` (pago neste mês), `restante_anterior` (fatura anterior menos o pago), `compras_do_mes` e `total_em_aberto` (o que ainda falta pagar, somando as compras do mês), além da lista `pagamentos`. O `mes_anterior` resume o mês passado.

**Criar:** `POST /cartoes`

```json
{ "nome": "Cartão Roxo", "dia_fechamento": 3, "dia_vencimento": 10, "limite": 2500 }
```

Só o `nome` é obrigatório. Não repete nome de cartão que já existe (409 `cartao_duplicado`).

**Editar:** `PATCH /cartoes/{id ou nome}`. Envie só o que muda: `nome`, `dia_fechamento`, `dia_vencimento` ou `limite`. `null` limpa fechamento, vencimento ou limite. Os dias vão de 1 a 31 e o limite é maior que zero.

**Pagar fatura:** `POST /cartoes/{id ou nome}/pagamentos`

```json
{ "valor": 240, "data": "2026-12-11" }
```

- `data` é o dia em que o dinheiro saiu (se omitida, hoje, em Brasília). `mes` é o mês em que o pagamento conta, o mesmo mês da coluna "Pago" da tela (se omitido, o mês da `data`). Leva `Idempotency-Key`.
- É **um registro só**: conta **uma vez** nas saídas do mês e baixa o `restante_anterior` (a fatura anterior daquele mês). Pagamento parcial vale, e vários pagamentos somam.
- **Nunca lance o mesmo pagamento também como lançamento comum**: contaria duas vezes. Se já existir um lançamento à vista parecido (mesmo valor, falando em "fatura" ou no nome do cartão), a API recusa com 409 `possivel_pagamento_ja_lancado` e **não registra nada**. Apague o lançamento e registre o pagamento, ou repita com `"confirmar_duplicidade": true` só se o usuário disse que é outro pagamento.
- Se o valor passar do `restante_anterior`, vem o aviso `pagamento_maior_que_o_restante`.
- Resposta: `criado`, `pagamento`, `avisos`, `cartao` (com a fatura atualizada) e `resumo_mes`.

**Apagar pagamento:** `DELETE /cartoes/{id ou nome}/pagamentos/{id do pagamento}`. O pago e a saída do mês voltam, porque os dois vêm desse registro. Depois de apagar, registrar de novo conta uma vez só.

**Fatura inicial:** `PUT /cartoes/{id ou nome}/fatura-inicial/2026-12` com `{ "valor": 1500 }`. É o ponto de partida do que já se devia antes de usar o programa. Só vale quando o mês anterior não tem fatura rastreada; senão a resposta traz o aviso `fatura_inicial_nao_usada`. Zero limpa.

### Dívidas (Bola de Neve)

- **Pagar:** `POST /dividas/{id}/pagamento` com `{"valor": 200}` ou `{"quitar": true}`. Opcionais: `data`, `categoria`, `forma_pagamento`, `observacao`. Sem `categoria`, a API usa a categoria de dívida do usuário. Pagamento acima do saldo é recusado (409).
- **Ajustar saldo** (juros, multa, desconto; não é pagamento): `POST /dividas/{id}/ajuste` com `{"tipo": "aumento" ou "reducao", "valor": 50, "observacao": "juros de dezembro"}`. A observação é obrigatória.
- Priorize o `foco_atual` de `GET /dividas` ao sugerir onde colocar dinheiro extra.

### Metas

`POST /metas/{id}/contribuicao` com `{"valor": 100}`. Soma no guardado e registra a saída do mês. Se o usuário tiver mais de uma categoria de contribuição, informe `categoria`. A resposta avisa `meta_atingida`.

### Compromissos previstos (cheques, boletos, entradas combinadas)

- **Criar:** `POST /compromissos` com `{"tipo": "saida", "nome": "Cheque 123", "valor": 3000, "data": "2026-12-20"}` (`tipo` também aceita `entrada`; `forma_pagamento`, `categoria` e `observacao` são opcionais).
- **Pagar ou receber** (quando o cheque debitar ou o dinheiro entrar): `POST /compromissos/{id}/pagar`. Se o compromisso não tiver categoria e forma de pagamento, informe `categoria` e `forma_pagamento`. Opcionais: `data` (do débito) e `valor` (se foi diferente do previsto).
- **Cancelar:** `POST /compromissos/{id}/cancelar`. Compromisso já pago não cancela; para desfazer, apague o lançamento gerado e ele volta a ficar previsto.
- Na lista, `situacao: "atrasado"` significa previsto com data vencida.

## 6. Erros comuns e o que fazer

| Código | O que significa | O que fazer |
|---|---|---|
| `categoria_e_forma_de_pagamento` | Você usou Pix, Débito etc. como categoria | Escolha a categoria do que foi comprado e passe a forma em `forma_pagamento` |
| `categoria_nao_encontrada` | Categoria inexistente | Veja `sugestoes` e `/categorias`; se nenhuma servir, pergunte ao usuário |
| `categoria_ambigua` | Mais de uma combina | Use um nome mais específico ou o `id` |
| `forma_pagamento_desconhecida` / `_obrigatoria` | Forma ausente ou fora da lista | Use uma da lista devolvida em `formas_de_pagamento` ou `cartoes` |
| `requisicao_invalida` | Campo ausente, errado ou desconhecido | Leia `problemas` (campo e mensagem) |
| `categoria_duplicada` (409) | Já existe categoria com esse nome no grupo | Use a que já existe (vem em `categoria`) ou escolha outro nome |
| `categoria_com_lancamentos` (409) | A categoria tem lançamentos e não veio `destino` | Nada foi apagado. Pergunte ao usuário para onde os lançamentos vão e repita com `destino` |
| `destino_incompativel` (422) | Entrada não vai para gasto, gasto não vai para entrada, forma de pagamento nunca é destino | Escolha um destino do mesmo tipo |
| `destino_nao_encontrado` (404) / `destino_ambiguo` | Destino inexistente ou com nome em dois grupos | Use o `id` do destino (veja `GET /categorias`) |
| `nome_e_forma_de_pagamento` (422) | O nome é de uma forma de pagamento (Pix, Débito...) | Escolha outro nome para a categoria |
| `categoria_protegida` (422) | Forma de pagamento ou contribuição de meta | Isso se gerencia no programa, não pela API |
| `grupo_nao_permitido` / `grupo_invalido` (422) | Grupo que a API não cria | Use `entrada`, `essencial` ou `nao_essencial` |
| `contas_iguais` (422) | Origem e destino são a mesma conta | Uma transferência precisa de duas contas diferentes |
| `transferencia_nao_encontrada` (404) | Id inexistente | Veja `GET /transferencias` |
| `periodo_invalido` (400) | Mês fora do formato AAAA-MM | Use `2026-12` |
| `valor_invalido` (422) | Valor que o banco não aceita (ex.: saldo inicial sem o campo `valor`) | Envie número em reais; para limpar o saldo inicial use `null` |
| `categoria_sem_planejamento` / `item_duplicado` (422) | Esperado em forma de pagamento ou meta; categoria repetida na lista | Corrija o item indicado em `item`; nada foi gravado |
| `cartao_nao_encontrado` (404) / `cartao_ambiguo` (422) | Cartão inexistente ou nome que combina com mais de um | Veja `GET /cartoes` e use o `id` |
| `cartao_duplicado` (409) | Já existe cartão com esse nome | Use o existente (vem em `cartao`) |
| `dia_invalido` / `limite_invalido` (422) | Dia fora de 1 a 31, ou limite não positivo | Corrija o campo |
| `possivel_pagamento_ja_lancado` (409) | Já existe um lançamento parecido com este pagamento de fatura; nada foi registrado | Apague o lançamento e registre o pagamento; ou `confirmar_duplicidade: true` se for outro pagamento |
| `pagamento_nao_encontrado` (404) | Pagamento inexistente para este cartão | Veja `pagamentos` em `GET /cartoes` |
| `idempotency_key_reutilizada` (409) | A mesma chave foi usada com outros dados | Gere uma chave nova para a operação nova |
| `confirmacao_necessaria` (409) | Falta confirmar a exclusão | Mostre os `efeitos` ao usuário e peça confirmação |
| `valor_maior_que_saldo` (409) | Pagamento acima do saldo da dívida | Use `quitar: true` ou o valor do `saldo_atual` |
| `lancamento_vinculado` (409) | Lançamento de dívida/meta não aceita mudar valor, data ou categoria | Apague (com confirmação) e lance de novo pelo endpoint da dívida/meta |
| `chave_invalida` (401) / `escopo_insuficiente` (403) | Chave revogada ou sem permissão | Avise o usuário; não repita em loop |
| `assinatura_inativa` (403) | A assinatura do usuário está vencida ou cancelada | Avise o usuário para regularizar no programa; não repita em loop |
| `erro_no_servidor` (5xx) | Falha temporária | Tente de novo com a **mesma** chave de idempotência |

Se der erro de rede ou 5xx em uma gravação, **repita com a mesma `Idempotency-Key`**: ou ela grava uma vez, ou devolve o que já foi gravado (`criado: false`).

## 7. Boas práticas

- Responda ao usuário em linguagem simples e curta, sem jargão de API.
- Nunca diga que lançou antes de receber `ok: true`.
- Em dúvida entre duas categorias, pergunte; é melhor uma pergunta do que um lançamento no lugar errado.
- O usuário pode estar com a vida financeira apertada: seja objetivo e sem julgamento ao falar de gastos.

## 8. Conexão por MCP (opcional)

Se o seu agente fala MCP, ele pode usar as mesmas operações como ferramentas, sem escrever chamadas HTTP.

- Endereço: `https://financeiro.vexodev.com.br/api/mcp`
- Transporte: Streamable HTTP, sem sessão (cada requisição é independente), respostas em JSON.
- Autenticação: o mesmo cabeçalho `Authorization: Bearer ffk_...`. O cliente MCP precisa permitir cabeçalhos personalizados.

Ferramentas:

| Ferramenta | O que faz |
|---|---|
| `listar_categorias` | Categorias, formas de pagamento e cartões (chame antes de lançar) |
| `lancar_gasto` | Cria uma saída (equivale a `POST /lancamentos` com `tipo: saida`) |
| `lancar_entrada` | Cria uma entrada |
| `consultar_mes` | Planejamento do mês: estimado, real e falta por categoria |
| `consultar_dividas` | Bola de Neve e dívida foco |
| `registrar_pagamento_divida` | Pagamento ou quitação (aceita o nome da dívida ou o id) |
| `consultar_metas` | Metas, guardado e falta |
| `criar_categoria` | Cria categoria (`nome` e `grupo`: `entrada`, `essencial` ou `nao_essencial`) |
| `renomear_categoria` | Muda só o nome (`categoria` por nome ou id, e `nome`) |
| `apagar_categoria` | Apaga categoria; com lançamentos exige `destino` e move os lançamentos |
| `registrar_transferencia` | Transferência entre contas próprias (`valor`, `conta_origem`, `conta_destino`, `idempotency_key`) |
| `consultar_transferencias` | Transferências de um mês (`periodo`, opcional) |
| `apagar_transferencia` | Apaga uma transferência pelo `id` |
| `consultar_saldo_inicial` | Saldo inicial do mês (se foi informado) e saldo final em caixa |
| `ajustar_saldo_inicial` | Define o saldo inicial (aceita negativo; `null` = não informado) |
| `consultar_planejamento` | Esperado do mês por categoria, real e o que falta |
| `ajustar_planejamento` | Define o esperado de várias categorias de uma vez (tudo ou nada) |
| `listar_cartoes` | Cartões com limite, fatura do mês, pagamentos e fatura anterior |
| `criar_cartao` | Cria cartão (`nome`; fechamento, vencimento e limite opcionais) |
| `editar_cartao` | Corrige nome, fechamento, vencimento ou limite (`null` limpa) |
| `registrar_pagamento_fatura` | Registra pagamento (total ou parcial) de fatura: um registro só |
| `apagar_pagamento_fatura` | Apaga um pagamento de fatura pelo `id` |
| `ajustar_fatura_inicial` | Define a fatura inicial de um cartão em um mês |

As regras das seções 3 a 6 valem igual. Nas ferramentas de gravação, **sempre envie `idempotency_key`** (por exemplo `wa-<id da mensagem>`): o MCP não gera chave sozinho, então um reenvio sem chave pode duplicar. Quando uma ferramenta falha por regra de negócio, o resultado vem com `isError: true` e o mesmo JSON de erro descrito na seção 6.
