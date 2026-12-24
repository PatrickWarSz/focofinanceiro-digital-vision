import { useEffect, useState } from "react";
import { useFinance, type UsoCategoria } from "@/lib/finance/store";
import { catalogoDisponivel } from "@/lib/finance/categorias-padrao";
import type { Category, CategoryGroup } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

const GROUP_LABELS: Record<CategoryGroup, string> = {
  entrada: "Entradas",
  essencial: "Gastos essenciais",
  nao_essencial: "Gastos não essenciais",
  pagamento: "Formas de pagamento à vista",
  contribuicao: "Contribuições / Metas",
};

/** Destinos possíveis ao apagar: entrada vai para entrada; gasto vai para gasto. */
export function destinosPossiveis(categoria: Pick<Category, "id" | "grupo">, todas: Category[]): Category[] {
  const familia: CategoryGroup[] = categoria.grupo === "entrada" ? ["entrada"] : ["essencial", "nao_essencial"];
  return todas.filter((c) => c.id !== categoria.id && familia.includes(c.grupo));
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Uma linha: o nome só é salvo ao sair do campo ou com Enter, e a recusa aparece embaixo. */
function LinhaCategoria({
  categoria,
  onRenomear,
  onApagar,
}: {
  categoria: Category;
  onRenomear: (nome: string) => Promise<string | null>;
  onApagar: () => void;
}) {
  const [rascunho, setRascunho] = useState(categoria.nome);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setRascunho(categoria.nome);
  }, [categoria.nome]);

  const salvar = async () => {
    const novo = rascunho.trim();
    if (salvando || novo === categoria.nome) {
      setRascunho(categoria.nome);
      return;
    }
    setSalvando(true);
    const mensagem = await onRenomear(novo);
    setSalvando(false);
    setErro(mensagem);
    if (mensagem) setRascunho(categoria.nome);
  };

  return (
    <li className="px-3 py-1.5">
      <div className="flex items-center gap-2">
        <Input
          value={rascunho}
          maxLength={60}
          disabled={salvando}
          aria-label={`Nome da categoria ${categoria.nome}`}
          aria-invalid={!!erro}
          onChange={(e) => {
            setRascunho(e.target.value);
            if (erro) setErro(null);
          }}
          onBlur={salvar}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setRascunho(categoria.nome);
              setErro(null);
              e.currentTarget.blur();
            }
          }}
          className="h-8 border-transparent bg-transparent shadow-none focus-visible:border-input focus-visible:bg-background"
        />
        <button
          type="button"
          onClick={onApagar}
          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          aria-label={`Remover ${categoria.nome}`}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      {erro && (
        <p role="alert" className="px-2 pt-1 text-xs text-destructive">
          {erro}
        </p>
      )}
    </li>
  );
}

export function CategoriasManager() {
  const { state, criarCategoria, renomearCategoria, usoDaCategoria, apagarCategoria } = useFinance();
  const [novoNome, setNovoNome] = useState("");
  const [novoGrupo, setNovoGrupo] = useState<CategoryGroup>("essencial");
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);

  // Diálogo de apagar
  const [apagando, setApagando] = useState<Category | null>(null);
  const [uso, setUso] = useState<UsoCategoria | null | "carregando">("carregando");
  const [destinoId, setDestinoId] = useState<string>("");
  const [erroApagar, setErroApagar] = useState<string | null>(null);
  const [processando, setProcessando] = useState(false);

  const grupos: CategoryGroup[] = ["entrada", "essencial", "nao_essencial", "pagamento", "contribuicao"];
  const sugestoes = catalogoDisponivel(state.categorias);

  const abrirApagar = async (c: Category) => {
    setApagando(c);
    setUso("carregando");
    setDestinoId("");
    setErroApagar(null);
    setUso(await usoDaCategoria(c.id));
  };

  const totalUso = uso && uso !== "carregando" ? uso.lancamentos + uso.compromissos + uso.recorrencias : 0;
  const destinos = apagando ? destinosPossiveis(apagando, state.categorias) : [];
  const precisaDestino = totalUso > 0;

  const confirmarApagar = async () => {
    if (!apagando) return;
    setProcessando(true);
    setErroApagar(null);
    const r = await apagarCategoria(apagando.id, precisaDestino ? destinoId : null);
    setProcessando(false);
    if (!r.ok) {
      setErroApagar(r.mensagem);
      return;
    }
    toast.success(precisaDestino ? "Categoria apagada. Os lançamentos foram movidos." : "Categoria removida");
    setApagando(null);
  };

  const textoUso = () => {
    if (!uso || uso === "carregando") return "";
    const partes: string[] = [];
    if (uso.lancamentos) partes.push(plural(uso.lancamentos, "lançamento", "lançamentos"));
    if (uso.compromissos) partes.push(plural(uso.compromissos, "compromisso", "compromissos"));
    if (uso.recorrencias) partes.push(plural(uso.recorrencias, "lançamento recorrente", "lançamentos recorrentes"));
    return partes.join(", ");
  };

  return (
    <div className="space-y-6">
      <form
        className="flex flex-col gap-3 rounded-md border border-dashed border-border bg-surface p-4 sm:flex-row sm:items-start"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!novoNome.trim() || criando) return;
          setCriando(true);
          setErroNovo(null);
          const r = await criarCategoria(novoNome.trim(), novoGrupo);
          setCriando(false);
          if (!r.ok) {
            setErroNovo(r.mensagem);
            return;
          }
          setNovoNome("");
          toast.success("Categoria adicionada");
        }}
      >
        <div className="flex-1">
          <Label className="mb-1.5 block text-xs">Nome</Label>
          <Input
            value={novoNome}
            maxLength={60}
            onChange={(e) => {
              setNovoNome(e.target.value);
              if (erroNovo) setErroNovo(null);
            }}
            placeholder="Ex.: Academia"
            aria-invalid={!!erroNovo}
          />
          {erroNovo && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {erroNovo}
            </p>
          )}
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
        <Button type="submit" className="gap-1.5 sm:mt-[22px]" disabled={criando}>
          <Plus className="size-4" /> Adicionar
        </Button>
      </form>

      {sugestoes.length > 0 && (
        <details className="rounded-md border border-border bg-muted/20 p-4">
          <summary className="cursor-pointer select-none text-sm font-medium text-muted-foreground">
            Sugestões de categorias (opcional)
          </summary>
          <p className="mt-2 text-xs text-muted-foreground">
            Categorias que só algumas pessoas usam. Toque para adicionar a que fizer sentido para você.
          </p>
          {(["essencial", "nao_essencial"] as const).map((g) => {
            const lista = sugestoes.filter((s) => s.grupo === g);
            if (lista.length === 0) return null;
            return (
              <div key={g} className="mt-3">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{GROUP_LABELS[g]}</div>
                <div className="flex flex-wrap gap-2">
                  {lista.map((s) => (
                    <button
                      key={s.nome}
                      type="button"
                      className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-background px-3 text-xs hover:border-primary hover:text-primary"
                      onClick={async () => {
                        const r = await criarCategoria(s.nome, s.grupo);
                        if (r.ok) toast.success(`"${s.nome}" adicionada`);
                        else toast.error(r.mensagem);
                      }}
                    >
                      <Plus className="size-3" aria-hidden /> {s.nome}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </details>
      )}

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {grupos.map((g) => {
          const items = state.categorias.filter((c) => c.grupo === g);
          return (
            <div key={g} className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-4 py-2.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">{GROUP_LABELS[g]}</div>
                <div className="text-xs text-muted-foreground">{items.length} itens</div>
              </div>
              <ul className="divide-y divide-border">
                {items.length === 0 && <li className="px-4 py-3 text-xs text-muted-foreground">Nenhuma categoria.</li>}
                {items.map((c) => (
                  <LinhaCategoria
                    key={c.id}
                    categoria={c}
                    onRenomear={async (nome) => {
                      const r = await renomearCategoria(c.id, nome);
                      return r.ok ? null : r.mensagem;
                    }}
                    onApagar={() => abrirApagar(c)}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <AlertDialog open={!!apagando} onOpenChange={(o) => !o && !processando && setApagando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apagar a categoria “{apagando?.nome}”?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm">
                {uso === "carregando" && <p>Conferindo se ela está em uso…</p>}
                {uso !== "carregando" && !precisaDestino && <p>Ela não tem lançamentos. Pode apagar sem medo.</p>}
                {precisaDestino && (
                  <>
                    <p>
                      Esta categoria tem <strong>{textoUso()}</strong>. Eles <strong>não são apagados</strong>: vão para a categoria
                      que você escolher abaixo.
                    </p>
                    <div>
                      <Label className="mb-1.5 block text-xs">Para qual categoria eles devem ir?</Label>
                      <Select value={destinoId} onValueChange={setDestinoId}>
                        <SelectTrigger aria-label="Categoria de destino">
                          <SelectValue placeholder="Escolha a categoria de destino" />
                        </SelectTrigger>
                        <SelectContent>
                          {destinos.map((d) => (
                            <SelectItem key={d.id} value={d.id}>
                              {d.nome}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}
                {erroApagar && (
                  <p role="alert" className="text-destructive">
                    {erroApagar}
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={processando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={uso === "carregando" || processando || (precisaDestino && !destinoId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault(); // o diálogo só fecha quando der certo
                void confirmarApagar();
              }}
            >
              {precisaDestino ? "Mover e apagar" : "Apagar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
