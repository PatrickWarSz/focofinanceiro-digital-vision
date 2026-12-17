# Controle de ano

- [x] Adicionar escolha de ano compartilhada e carregar os dados corretos.
- [x] Corrigir navegação dezembro/janeiro e datas dos lançamentos.
- [x] Verificar testes de período (6 passaram).
- [ ] Verificar seleção, gravação e releitura nas telas Mês e Ano com sessão real — bloqueado pelo login externo VEXO, sem sessão disponível no ambiente.
- [x] Aplicar atualização de segurança obrigatória.

# Compromissos no calendário

- [x] Exibir compromissos do mês e da conta, com detalhes, status e totais por tipo.
- [x] Testar datas, isolamento, atrasos e exclusão de encerrados dos totais (11 testes novos; 9 testes existentes também passaram).
- [ ] Validar calendário com sessão real — bloqueado pelo login externo VEXO; o navegador foi redirecionado ao login e não há sessão disponível no ambiente.
# Pacote A

- [ ] Corrigir distribuição anual para fechar com saídas reais, incluindo A categorizar.
- [ ] Saldo inicial mensal vazio com transporte opcional — verificar persistência disponível.
- [ ] Parcelamento previsto, edição/exclusão segura e prévia — verificar persistência de status/série.
- [ ] Cartão com fechamento, vencimento e limite — verificar campos persistidos.
- [ ] Metas com exclusão explícita, confirmação e centavos; verificar vínculo de contribuições.
- [ ] Dados com sincronização transparente e erros de login acionáveis.
- [ ] Cartões e categorias fora de Configurações.
- [ ] Regressão, verificação visual e entrega ZIP com relatório.
- [ ] Gerar SQL idempotente com campos de saldo inicial, parcelas previstas e cartão, sem executar no banco nem atualizar lançamentos de dezembro.
