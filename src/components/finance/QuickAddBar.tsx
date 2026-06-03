import { useState } from "react";
import { useFinance } from "@/lib/finance/store";
import type { MonthKey } from "@/lib/finance/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus } from "lucide-react";
import { toast } from "sonner";

const FALLBACK = ["Pix", "Dinheiro", "Boleto", "Débito"];

/** Barra fixa na parte inferior para lançamento rápido. */
export function QuickAddBar({ mes }: { mes: MonthKey }) {
  const { state, addTransaction } = useFinance();
  const today = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState(today);
  const [tipo, setTipo] = useState<"entrada" | "saida">("saida");
  const [categoriaId, setCategoriaId] = useState("");
  const [descricao, setDescricao] = useState("");
  const [valor, setValor] = useState("");
  const [pgto, setPgto] = useState("pg:Pix");

  const cats = state.categorias.filter((c) =>
    tipo === "entrada" ? c.grupo === "entrada" : c.grupo === "essencial" || c.grupo === "nao_essencial",
  );
  const pgs = state.categorias.filter((c) => c.grupo === "pagamento").map((c) => c.nome);
  const methods = pgs.length ? pgs : FALLBACK;

  function submit() {
    const v = parseFloat(valor);
    if (!categoriaId) return toast.error("Selecione a categoria");
    if (!v || v <= 0) return toast.error("Informe o valor");
    let cardId: string | undefined;
    let formaPagamento = "Pix";
    if (pgto.startsWith("card:")) {
      cardId = pgto.slice(5);
      formaPagamento = state.cartoes.find((c) => c.id === cardId)?.nome ?? "Cartão";
    } else {
      formaPagamento = pgto.slice(3);
    }
    addTransaction(mes, {
      data,
      tipo,
      categoriaId,
      descricao,
      valor: v,
      formaPagamento,
      cardId,
      parcelas: 1,
      proxMes: false,
    });
    toast.success("Lançado");
    setDescricao("");
    setValor("");
  }

  return (
    <div className="sticky bottom-0 z-30 -mx-4 mt-6 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
      <div className="flex items-center gap-2 overflow-x-auto">
        <span className="hidden shrink-0 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground md:inline">
          Lançar
        </span>
        <Input
          type="date"
          value={data}
          onChange={(e) => setData(e.target.value)}
          className="h-9 w-[140px] shrink-0"
        />
        <Select value={tipo} onValueChange={(v) => { setTipo(v as "entrada" | "saida"); setCategoriaId(""); }}>
          <SelectTrigger className="h-9 w-[110px] shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="entrada">Entrada</SelectItem>
            <SelectItem value="saida">Saída</SelectItem>
          </SelectContent>
        </Select>
        <Select value={categoriaId} onValueChange={setCategoriaId}>
          <SelectTrigger className="h-9 w-[160px] shrink-0">
            <SelectValue placeholder="Categoria" />
          </SelectTrigger>
          <SelectContent>
            {cats.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          placeholder="Descrição"
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          className="h-9 min-w-[140px] flex-1"
        />
        <Input
          type="number"
          step="0.01"
          placeholder="0,00"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          className="num h-9 w-[110px] shrink-0 text-right"
        />
        <Select value={pgto} onValueChange={setPgto}>
          <SelectTrigger className="h-9 w-[150px] shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {methods.map((p) => (
              <SelectItem key={p} value={`pg:${p}`}>{p}</SelectItem>
            ))}
            {state.cartoes.map((c) => (
              <SelectItem key={c.id} value={`card:${c.id}`}>Cartão · {c.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button onClick={submit} size="sm" className="h-9 shrink-0 gap-1">
          <Plus className="size-4" /> Lançar
        </Button>
      </div>
    </div>
  );
}
