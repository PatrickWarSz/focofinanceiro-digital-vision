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
const GROUP_LABELS: Record<CategoryGroup, string> = {
  entrada: "Entradas",
  essencial: "Gastos essenciais",
  nao_essencial: "Gastos não essenciais",
  pagamento: "Formas de pagamento à vista",
  contribuicao: "Contribuições / Metas",
};

export function CategoriasManager() {
  const { state, addCategoria, updateCategoria, removeCategoria } = useFinance();
  const [novoNome, setNovoNome] = useState("");
  const [novoGrupo, setNovoGrupo] = useState<CategoryGroup>("essencial");

  const grupos: CategoryGroup[] = ["entrada", "essencial", "nao_essencial", "pagamento", "contribuicao"];

  return (
    <div className="space-y-6">
      <form
        className="flex flex-col gap-3 rounded-md border border-dashed border-border bg-surface p-4 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!novoNome.trim()) return;
          addCategoria(novoNome.trim(), novoGrupo);
          setNovoNome("");
          toast.success("Categoria adicionada");
        }}
      >
        <div className="flex-1">
          <Label className="mb-1.5 block text-xs">Nome</Label>
          <Input
            value={novoNome}
            onChange={(e) => setNovoNome(e.target.value)}
            placeholder="Ex.: Academia"
          />
        </div>
        <div className="sm:w-56">
          <Label className="mb-1.5 block text-xs">Grupo</Label>
          <Select value={novoGrupo} onValueChange={(v) => setNovoGrupo(v as CategoryGroup)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {grupos.map((g) => (
                <SelectItem key={g} value={g}>
                  {GROUP_LABELS[g]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" className="gap-1.5">
          <Plus className="size-4" /> Adicionar
        </Button>
      </form>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {grupos.map((g) => {
          const items = state.categorias.filter((c) => c.grupo === g);
          return (
            <div key={g} className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-4 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
                  {GROUP_LABELS[g]}
                </div>
                <div className="text-xs text-muted-foreground">{items.length} itens</div>
              </div>
              <ul className="divide-y divide-border">
                {items.length === 0 && (
                  <li className="px-4 py-3 text-xs text-muted-foreground">
                    Nenhuma categoria.
                  </li>
                )}
                {items.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 px-3 py-1.5">
                    <Input
                      value={c.nome}
                      onChange={(e) => updateCategoria(c.id, { nome: e.target.value })}
                      className="h-8 border-transparent bg-transparent shadow-none focus-visible:border-input focus-visible:bg-background"
                    />
                    <button
                      onClick={() => removeCategoria(c.id)}
                      className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Remover"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

