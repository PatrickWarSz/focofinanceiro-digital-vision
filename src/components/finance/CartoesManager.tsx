import { useEffect, useState } from "react";
import { useFinance, cardInvoiceAtual } from "@/lib/finance/store";
import { limiteDoCartao } from "@/lib/finance/cartoes";
import { cartoesApi } from "@/lib/finance/api";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, CreditCard, AlertTriangle, Calendar } from "lucide-react";
import { toast } from "sonner";
import { formatBRL } from "@/lib/finance/format";

export function CartoesManager() {
  const { state, addCartao, updateCartao, removeCartao, setFaturaInicial } = useFinance();
  const [novo, setNovo] = useState("");
  const [novoFechamento, setNovoFechamento] = useState("");
  const [novoVencimento, setNovoVencimento] = useState("");
  const [novoLimite, setNovoLimite] = useState("");

  const anoAtual = state.ano;
  const [anoSelecionado, setAnoSelecionado] = useState(anoAtual);
  const anosDisponiveis = [anoAtual, anoAtual + 1, anoAtual + 2, anoAtual + 3];

  const [faturaOutroAno, setFaturaOutroAno] = useState<
    Record<string, Partial<Record<MonthKey, number>>>
  >({});
  const [carregandoOutroAno, setCarregandoOutroAno] = useState(false);

  useEffect(() => {
    if (anoSelecionado === anoAtual) return;
    let alive = true;
    setCarregandoOutroAno(true);
    cartoesApi.getFaturaInicialPorAno(anoSelecionado).then((res) => {
      if (!alive) return;
      setFaturaOutroAno(res);
      setCarregandoOutroAno(false);
    });
    return () => {
      alive = false;
    };
  }, [anoSelecionado, anoAtual]);

  const faturaDoCard = (card: { id: string; faturaInicial: Partial<Record<MonthKey, number>> }) =>
    anoSelecionado === anoAtual ? card.faturaInicial : faturaOutroAno[card.id] ?? {};

  const onChangeFatura = (cardId: string, mes: MonthKey, valor: number) => {
    if (anoSelecionado === anoAtual) {
      setFaturaInicial(cardId, mes, valor);
      return;
    }
    setFaturaOutroAno((prev) => ({
      ...prev,
      [cardId]: { ...prev[cardId], [mes]: valor },
    }));
    cartoesApi.setFaturaInicial(cardId, anoSelecionado, mes, valor).then(({ error }) => {
      if (error) {
        console.error("[cartoes] setFaturaInicial outro ano", error);
        toast.error("Não consegui salvar essa fatura. Tenta de novo.");
      }
    });
  };

  // Mês atual do calendário para resumo de limite
  const mesAtualKey = MONTHS[new Date().getMonth()]?.key ?? "JAN";
  const diaHoje = new Date().getDate();

  return (
    <div className="space-y-6">
      {/* Formulário de Novo Cartão */}
      <form
        className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-card p-4 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!novo.trim()) return;
          const f = parseInt(novoFechamento, 10);
          const v = parseInt(novoVencimento, 10);
          const l = parseFloat(novoLimite.replace(/\./g, "").replace(",", "."));
          addCartao(novo.trim(), {
            diaFechamento: Number.isFinite(f) && f >= 1 && f <= 31 ? f : null,
            diaVencimento: Number.isFinite(v) && v >= 1 && v <= 31 ? v : null,
            limite: Number.isFinite(l) && l > 0 ? l : null,
          });
          setNovo("");
          setNovoFechamento("");
          setNovoVencimento("");
          setNovoLimite("");
          toast.success("Cartão adicionado com sucesso!");
        }}
      >
        <div className="flex-2">
          <Label className="mb-1.5 block text-xs">Nome do cartão</Label>
          <Input
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            placeholder="Ex.: Itaú Click, Nubank"
          />
        </div>
        <div className="w-24">
          <Label className="mb-1.5 block text-xs">Fechamento</Label>
          <Input
            type="number"
            min="1"
            max="31"
            value={novoFechamento}
            onChange={(e) => setNovoFechamento(e.target.value)}
            placeholder="Dia"
          />
        </div>
        <div className="w-24">
          <Label className="mb-1.5 block text-xs">Vencimento</Label>
          <Input
            type="number"
            min="1"
            max="31"
            value={novoVencimento}
            onChange={(e) => setNovoVencimento(e.target.value)}
            placeholder="Dia"
          />
        </div>
        <div className="w-32">
          <Label className="mb-1.5 block text-xs">Limite (R$)</Label>
          <Input
            value={novoLimite}
            onChange={(e) => setNovoLimite(e.target.value)}
            placeholder="0,00"
          />
        </div>
        <Button type="submit" className="gap-1.5">
          <Plus className="size-4" /> Cadastrar
        </Button>
      </form>

      {state.cartoes.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Cadastrando faturas do ano:</span>
          <Select
            value={String(anoSelecionado)}
            onValueChange={(v) => setAnoSelecionado(Number(v))}
          >
            <SelectTrigger className="h-8 w-24 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {anosDisponiveis.map((a) => (
                <SelectItem key={a} value={String(a)}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {anoSelecionado !== anoAtual && (
            <span className="text-[11px] text-primary">
              {carregandoOutroAno ? "Carregando…" : `Fatura futura — não aparece no app até ${anoSelecionado}`}
            </span>
          )}
        </div>
      )}

      {state.cartoes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Nenhum cartão cadastrado ainda.
        </div>
      ) : (
        <div className="space-y-5">
          {state.cartoes.map((card) => {
            const fatura = faturaDoCard(card);

            // Compras reais do mês atual no cartão (usado)
            // Mesma conta que a API de agentes usa (finance/cartoes.ts): um número só para os dois.
            const lim = limiteDoCartao(state, mesAtualKey, card.id);
            const comprasDoMes = lim.limite_usado;
            const limiteTotal = card.limite ?? 0;
            const limiteDisponivel = lim.limite_disponivel;
            const pctUso = lim.percentual_uso ?? 0;

            // Alerta de vencimento próximo (faltam até 5 dias ou é hoje)
            const diaVenc = card.diaVencimento;
            const diasAteVenc = diaVenc ? diaVenc - diaHoje : null;
            const vencimentoProximo = diasAteVenc !== null && diasAteVenc >= 0 && diasAteVenc <= 5;

            return (
              <div key={card.id} className="rounded-xl border border-border bg-card p-4 shadow-xs">
                {/* Cabeçalho do Cartão */}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                      <CreditCard className="size-4" />
                    </div>
                    <Input
                      value={card.nome}
                      onChange={(e) => updateCartao(card.id, { nome: e.target.value })}
                      className="h-8 w-48 font-semibold text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Alerta visual de vencimento próximo */}
                    {vencimentoProximo && (
                      <span className="flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="size-3" />
                        {diasAteVenc === 0 ? "Fatura vence hoje!" : `Vence em ${diasAteVenc} dia(s)`}
                      </span>
                    )}

                    <button
                      onClick={() => removeCartao(card.id)}
                      className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Excluir cartão"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>

                {/* Configurações de Fechamento, Vencimento e Limite */}
                <div className="mb-4 grid grid-cols-1 gap-3 rounded-lg border border-border/60 bg-muted/20 p-3 sm:grid-cols-3">
                  <div>
                    <Label className="mb-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Calendar className="size-3" /> Fechamento (dia)
                    </Label>
                    <Input
                      type="number"
                      min="1"
                      max="31"
                      value={card.diaFechamento ?? ""}
                      placeholder="Ex: 20"
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateCartao(card.id, { diaFechamento: Number.isFinite(val) ? val : null });
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <Label className="mb-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Calendar className="size-3" /> Vencimento (dia)
                    </Label>
                    <Input
                      type="number"
                      min="1"
                      max="31"
                      value={card.diaVencimento ?? ""}
                      placeholder="Ex: 28"
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        updateCartao(card.id, { diaVencimento: Number.isFinite(val) ? val : null });
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <Label className="mb-1 text-[11px] text-muted-foreground">Limite Total (R$)</Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={card.limite ?? ""}
                      placeholder="0,00"
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        updateCartao(card.id, { limite: Number.isFinite(val) && val > 0 ? val : null });
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* KPI de Limite Utilizado vs Disponível */}
                {limiteTotal > 0 && (
                  <div className="mb-4 rounded-lg border border-border/80 bg-surface p-3 text-xs">
                    <div className="flex justify-between items-center mb-1.5 text-[11px]">
                      <span className="text-muted-foreground">
                        Compras do mês ({mesAtualKey}): <strong className="text-foreground">{formatBRL(comprasDoMes)}</strong>
                      </span>
                      <span className="text-muted-foreground">
                        Disponível: <strong className="text-primary">{formatBRL(limiteDisponivel ?? 0)}</strong>
                      </span>
                    </div>
                    {/* Barra de progresso */}
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className={`h-full transition-all ${
                          pctUso >= 90 ? "bg-destructive" : pctUso >= 70 ? "bg-amber-500" : "bg-primary"
                        }`}
                        style={{ width: `${pctUso}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-muted-foreground font-mono">
                      <span>{pctUso}% usado</span>
                      <span>Limite: {formatBRL(limiteTotal)}</span>
                    </div>
                  </div>
                )}

                {/* Grade de faturas mês a mês */}
                <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  Fatura inicial por mês de {anoSelecionado} (compras de meses anteriores)
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                  {MONTHS.map((m) => {
                    const info =
                      anoSelecionado === anoAtual ? cardInvoiceAtual(state, m.key, card.id) : null;
                    const calculado = info?.calculado ?? false;
                    const valorExibido = info ? info.inicial : fatura[m.key] ?? 0;
                    return (
                      <div key={m.key}>
                        <Label className="mb-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                          {m.short}
                          {calculado && <span className="text-primary">·auto</span>}
                        </Label>
                        {calculado ? (
                          <div className="flex h-8 items-center justify-end rounded-md border border-dashed border-border/80 bg-surface px-2 text-xs text-muted-foreground">
                            {formatBRL(valorExibido)}
                          </div>
                        ) : (
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={fatura[m.key] ?? ""}
                            onChange={(e) =>
                              onChangeFatura(card.id, m.key, parseFloat(e.target.value) || 0)
                            }
                            className="num h-8 text-right text-xs"
                            placeholder="0,00"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
