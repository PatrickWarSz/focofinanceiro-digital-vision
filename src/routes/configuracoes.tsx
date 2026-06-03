import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, type CategoryGroup } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, Download, Upload, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { formatBRL } from "@/lib/finance/format";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({
    meta: [
      { title: "Configurações · FocoFinanceiro" },
      { name: "description", content: "Configure categorias, cartões e dados iniciais." },
    ],
  }),
  component: ConfigPage,
});

const GROUP_LABELS: Record<CategoryGroup, string> = {
  entrada: "Entradas",
  essencial: "Gastos essenciais",
  nao_essencial: "Gastos não essenciais",
  pagamento: "Formas de pagamento à vista",
  contribuicao: "Contribuições / Metas",
};

function CategoriasManager() {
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

function CartoesManager() {
  const { state, addCartao, updateCartao, removeCartao, setFaturaInicial } = useFinance();
  const [novo, setNovo] = useState("");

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

      {state.cartoes.length === 0 ? (
        <div className="rounded-md border border-dashed border-border bg-surface p-8 text-center text-sm text-muted-foreground">
          Nenhum cartão cadastrado.
        </div>
      ) : (
        <div className="space-y-4">
          {state.cartoes.map((card) => (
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
                Fatura inicial por mês (compras de meses anteriores)
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {MONTHS.map((m) => (
                  <div key={m.key}>
                    <Label className="mb-1 block text-[10px] text-muted-foreground">
                      {m.short}
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={card.faturaInicial[m.key] ?? ""}
                      onChange={(e) =>
                        setFaturaInicial(card.id, m.key, parseFloat(e.target.value) || 0)
                      }
                      className="num h-8 text-right text-xs"
                      placeholder="0,00"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-3 text-xs text-muted-foreground">
                Total cadastrado:{" "}
                <span className="num font-medium text-foreground">
                  {formatBRL(
                    Object.values(card.faturaInicial).reduce(
                      (a, b) => a + (b || 0),
                      0,
                    ),
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DadosManager() {
  const { exportJSON, importJSON, resetAll } = useFinance();
  const [showReset, setShowReset] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="gap-1.5"
          onClick={() => {
            const blob = new Blob([exportJSON()], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `focofinanceiro-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download className="size-4" /> Exportar JSON
        </Button>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
          <Upload className="size-4" /> Importar JSON
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const txt = await f.text();
              if (importJSON(txt)) toast.success("Dados importados");
              else toast.error("Arquivo inválido");
              e.target.value = "";
            }}
          />
        </label>
        <Button
          variant="outline"
          className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setShowReset((v) => !v)}
        >
          <AlertTriangle className="size-4" /> Apagar tudo
        </Button>
      </div>
      {showReset && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="mb-3 text-foreground">
            Tem certeza? Isso apaga categorias, cartões e todas as movimentações de todos os
            meses.
          </p>
          <div className="flex gap-2">
            <Button
              variant="destructive"
              onClick={() => {
                resetAll();
                setShowReset(false);
                toast.success("Tudo apagado");
              }}
            >
              Sim, apagar tudo
            </Button>
            <Button variant="outline" onClick={() => setShowReset(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Os dados ficam salvos apenas neste navegador (localStorage). Faça backup pelo botão
        Exportar JSON.
      </p>
    </div>
  );
}

function ConfigPage() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Configuração"
        title="Configurações"
        description="Cadastre as categorias e cartões que você usa antes de começar a lançar movimentações."
      />

      <Tabs defaultValue="categorias">
        <TabsList>
          <TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="cartoes">Cartões</TabsTrigger>
          <TabsTrigger value="dados">Dados</TabsTrigger>
        </TabsList>
        <TabsContent value="categorias" className="mt-5">
          <Section
            title="Categorias"
            description="Organize entradas, gastos essenciais e não essenciais, formas de pagamento à vista e metas."
          >
            <CategoriasManager />
          </Section>
        </TabsContent>
        <TabsContent value="cartoes" className="mt-5">
          <Section
            title="Cartões de crédito"
            description="Cadastre os cartões usados e o valor inicial da fatura em cada mês (compras feitas antes)."
          >
            <CartoesManager />
          </Section>
        </TabsContent>
        <TabsContent value="dados" className="mt-5">
          <Section title="Backup e reset" description="Exporte, importe ou limpe seus dados.">
            <DadosManager />
          </Section>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
