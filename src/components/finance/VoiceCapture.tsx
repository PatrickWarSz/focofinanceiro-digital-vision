import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Mic, MicOff, Sparkles, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseTransactionText, type ParsedTransaction } from "@/lib/ai-parse.functions";
import { useFinance } from "@/lib/finance/store";
import type { MonthKey } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";
import { cn } from "@/lib/utils";
import { dateForPeriod } from "@/lib/finance/year";
import { periodoKey } from "@/lib/finance/monthMap";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mes: MonthKey;
}

type SR = typeof window extends { SpeechRecognition: infer T } ? T : unknown;

function getSpeechRecognition(): (new () => any) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => any;
    webkitSpeechRecognition?: new () => any;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceCapture({ open, onOpenChange, mes }: Props) {
  const { state, addTransaction } = useFinance();
  const parseFn = useServerFn(parseTransactionText);
  const [texto, setTexto] = useState("");
  const [gravando, setGravando] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedTransaction | null>(null);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (!open) {
      setTexto("");
      setParsed(null);
      setParsing(false);
      setGravando(false);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch { /* noop */ }
        recognitionRef.current = null;
      }
    }
  }, [open]);

  const SR = getSpeechRecognition();
  const speechSupported = !!SR;

  function toggleMic() {
    if (!SR) {
      toast.error("Este navegador não suporta ditado por voz. Use texto.");
      return;
    }
    if (gravando) {
      recognitionRef.current?.stop();
      return;
    }
    const rec = new SR();
    rec.lang = "pt-BR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e: any) => {
      let final = "";
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      if (final) setTexto((prev) => (prev ? prev + " " : "") + final.trim());
      else if (interim) {
        // mostra em tempo real substituindo se ainda não houver final
        setTexto((prev) => {
          const base = prev.trim();
          return base + (base ? " " : "") + interim.trim();
        });
      }
    };
    rec.onend = () => setGravando(false);
    rec.onerror = (e: any) => {
      console.error("[voice]", e);
      setGravando(false);
      if (e?.error === "not-allowed") toast.error("Permita o acesso ao microfone.");
      else if (e?.error !== "aborted") toast.error("Não deu pra gravar. Tente digitar.");
    };
    recognitionRef.current = rec;
    setGravando(true);
    try {
      rec.start();
    } catch (err) {
      console.error(err);
      setGravando(false);
    }
  }

  async function analisar() {
    if (!texto.trim()) return toast.error("Digite ou grave algo primeiro.");
    setParsing(true);
    try {
      const hoje = dateForPeriod(state.ano, mes);
      const res = await parseFn({
        data: {
          texto,
          categorias: state.categorias.map((c) => ({ id: c.id, nome: c.nome, grupo: c.grupo })),
          cartoes: state.cartoes.map((c) => ({ id: c.id, nome: c.nome })),
          hojeIso: hoje,
        },
      });
      setParsed(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao analisar.");
    } finally {
      setParsing(false);
    }
  }

  function confirmar() {
    if (!parsed) return;
    if (!parsed.categoriaId) return toast.error("Escolha uma categoria antes de salvar.");
    if (!parsed.valor || parsed.valor <= 0) return toast.error("Valor inválido.");

    const cat = state.categorias.find((c) => c.id === parsed.categoriaId);
    const hoje = dateForPeriod(state.ano, mes);
    if ((parsed.data || hoje).slice(0, 7) !== periodoKey(state.ano, mes)) {
      return toast.error("Ajuste a data para o mês e ano abertos antes de salvar.");
    }

    // Auto-vincula meta (menor progresso) se categoria for contribuição
    let goalId: string | undefined;
    if (cat?.grupo === "contribuicao") {
      const meta = state.metas
        .filter((m) => m.guardado < m.alvo)
        .sort((a, b) => a.guardado / (a.alvo || 1) - b.guardado / (b.alvo || 1))[0];
      goalId = meta?.id;
    }

    // Auto-vincula menor dívida se categoria for pagamento
    let snowballDebtId: string | undefined;
    if (cat?.grupo === "pagamento") {
      const div = state.snowball
        .filter((d) => d.valorAtual > 0)
        .sort((a, b) => a.valorAtual - b.valorAtual)[0];
      snowballDebtId = div?.id;
    }

    addTransaction(mes, {
      data: parsed.data || hoje,
      tipo: parsed.tipo,
      categoriaId: parsed.categoriaId,
      descricao: parsed.descricao || texto.slice(0, 80),
      valor: parsed.valor,
      formaPagamento: parsed.formaPagamento || "Pix",
      cardId: parsed.cartaoId || undefined,
      goalId,
      snowballDebtId,
    });

    toast.success(
      goalId
        ? "Aporte lançado e somado à meta 🎯"
        : snowballDebtId
          ? "Pagamento registrado na dívida ❄️"
          : "Movimentação lançada ✨",
    );
    onOpenChange(false);
  }

  const catsFiltered = state.categorias.filter((c) =>
    parsed?.tipo === "entrada"
      ? c.grupo === "entrada"
      : c.grupo !== "entrada",
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            Lançar por voz ou texto
          </DialogTitle>
          <DialogDescription>
            Diga ou digite naturalmente. Ex.: <em>"gastei 45 no ifood no crédito"</em>.
          </DialogDescription>
        </DialogHeader>

        {!parsed ? (
          <div className="space-y-3">
            <div className="relative">
              <Textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder="Ex.: recebi 3200 de salário hoje  ·  gastei 89,90 no mercado no débito  ·  paguei 450 do cartão nubank"
                rows={4}
                className="pr-14"
                autoFocus
              />
              <button
                type="button"
                onClick={toggleMic}
                disabled={!speechSupported}
                className={cn(
                  "absolute right-2 top-2 grid size-10 place-items-center rounded-md border transition-colors",
                  gravando
                    ? "border-destructive/40 bg-destructive/10 text-destructive animate-pulse"
                    : speechSupported
                      ? "border-border bg-surface text-primary hover:bg-primary/10"
                      : "border-border bg-surface text-muted-foreground/40 cursor-not-allowed",
                )}
                title={
                  speechSupported
                    ? gravando ? "Parar gravação" : "Gravar áudio"
                    : "Voz indisponível neste navegador"
                }
              >
                {gravando ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
            </div>
            {!speechSupported && (
              <p className="text-[11px] text-muted-foreground">
                💡 Ditado por voz precisa de Chrome ou Safari. Digitação funciona em todos.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button onClick={analisar} disabled={parsing || !texto.trim()} className="gap-1.5">
                {parsing ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Analisando…
                  </>
                ) : (
                  <>
                    <Send className="size-4" /> Analisar com IA
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-primary/30 bg-primary/[0.04] p-3 text-xs text-muted-foreground">
              A IA entendeu isto — revise antes de salvar:
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1 block text-xs">Tipo</Label>
                <Select
                  value={parsed.tipo}
                  onValueChange={(v) => setParsed({ ...parsed, tipo: v as "saida" | "entrada", categoriaId: null })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="saida">Saída</SelectItem>
                    <SelectItem value="entrada">Entrada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Valor</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={parsed.valor}
                  onChange={(e) => setParsed({ ...parsed, valor: parseFloat(e.target.value) || 0 })}
                  className="num text-right"
                />
              </div>
            </div>

            <div>
              <Label className="mb-1 block text-xs">Categoria</Label>
              <Select
                value={parsed.categoriaId ?? ""}
                onValueChange={(v) => setParsed({ ...parsed, categoriaId: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Escolha…" />
                </SelectTrigger>
                <SelectContent>
                  {catsFiltered.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="mb-1 block text-xs">Descrição</Label>
              <Input
                value={parsed.descricao}
                onChange={(e) => setParsed({ ...parsed, descricao: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="mb-1 block text-xs">Forma</Label>
                <Select
                  value={parsed.cartaoId ? `card:${parsed.cartaoId}` : `pg:${parsed.formaPagamento || "Pix"}`}
                  onValueChange={(v) => {
                    if (v.startsWith("card:")) {
                      setParsed({ ...parsed, cartaoId: v.slice(5), formaPagamento: null });
                    } else {
                      setParsed({ ...parsed, cartaoId: null, formaPagamento: v.slice(3) });
                    }
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Pix", "Dinheiro", "Débito", "Crédito", "Boleto"].map((p) => (
                      <SelectItem key={p} value={`pg:${p}`}>{p}</SelectItem>
                    ))}
                    {state.cartoes.map((c) => (
                      <SelectItem key={c.id} value={`card:${c.id}`}>Cartão · {c.nome}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1 block text-xs">Data</Label>
                <Input
                  type="date"
                  value={parsed.data || new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setParsed({ ...parsed, data: e.target.value })}
                />
              </div>
            </div>

            <div className="rounded-md bg-surface p-3 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Você disse</span>
                <span className="text-[10px]">confiança {Math.round(parsed.confianca * 100)}%</span>
              </div>
              <p className="mt-1 italic text-foreground">"{texto}"</p>
              <div className="mt-2 font-medium text-foreground">
                → {parsed.tipo === "saida" ? "Saída" : "Entrada"} de {formatBRL(parsed.valor)}
              </div>
              {parsed.observacao && (
                <p className="mt-1 text-[11px] text-warning">⚠️ {parsed.observacao}</p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:flex-row">
              <Button variant="outline" onClick={() => setParsed(null)} className="gap-1.5">
                <X className="size-4" /> Refazer
              </Button>
              <Button onClick={confirmar} className="flex-1">Confirmar e lançar</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
