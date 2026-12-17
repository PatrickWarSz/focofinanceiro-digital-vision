import { useEffect, useState } from "react";
import { useFinance, cardInvoiceAtual } from "@/lib/finance/store";
import { cartoesApi } from "@/lib/finance/api";
import { MONTHS, type CategoryGroup, type MonthKey } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatBRL } from "@/lib/finance/format";
export function CartoesManager() {
  const { state, addCartao, updateCartao, removeCartao, setFaturaInicial } = useFinance();
  const [novo, setNovo] = useState("");

  // Ano selecionado só pra esta tela — o resto do app continua fixo no ano
  // corrente (state.ano). Isso permite cadastrar fatura de parcelas que caem
  // em anos futuros (ex.: uma compra de 2026 que ainda parcela até 2027).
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
    cartoesApi
      .getFaturaInicialPorAno(anoSelecionado)
      .then((res) => {
        if (alive) setFaturaOutroAno(res);
      })
      .finally(() => {
        if (alive) setCarregandoOutroAno(false);
      });
    return () => {
      alive = false;
    };
  }, [anoSelecionado, anoAtual]);

  const faturaDoCard = (card: (typeof state.cartoes)[number]) =>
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
        console.error("[configuracoes] setFaturaInicial outro ano", error);
        toast.error("Não consegui salvar essa fatura. Tenta de novo.");
      }
    });
  };

  return (
    <div className="space-y-5">
      <form
        className="flex flex-col gap-3 rounded-md border border-dashed border-border bg-surface p-4 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!novo.trim()) return;
          addCartao(novo.trim());
          setNovo("");
          toast.success("Cartão adicionado");
        }}
      >
        <div className="flex-1">
          <Label className="mb-1.5 block text-xs">Novo cartão</Label>
          <Input
            value={novo}
            onChange={(e) => setNovo(e.target.value)}
            placeholder="Ex.: Nubank"
          />
        </div>
        <Button type="submit" className="gap-1.5">
          <Plus className="size-4" /> Adicionar
        </Button>
      </form>

      {state.cartoes.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>Cadastrando fatura do ano:</span>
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
        <div className="rounded-md border border-dashed border-border bg-surface p-8 text-center text-sm text-muted-foreground">
          Nenhum cartão cadastrado.
        </div>
      ) : (
        <div className="space-y-4">
          {state.cartoes.map((card) => {
            const fatura = faturaDoCard(card);
            return (
              <div key={card.id} className="rounded-md border border-border bg-card p-4">
                <div className="mb-3 flex items-center gap-2">
                  <Input
                    value={card.nome}
                    onChange={(e) => updateCartao(card.id, { nome: e.target.value })}
                    className="h-9 max-w-xs font-medium"
                  />
                  <button
                    onClick={() => removeCartao(card.id)}
                    className="ml-auto rounded p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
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
                <div className="mt-3 text-xs text-muted-foreground">
                  Total cadastrado:{" "}
                  <span className="num font-medium text-foreground">
                    {formatBRL(
                      Object.values(fatura).reduce(
                        (a, b) => a + (b || 0),
                        0,
                      ),
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

