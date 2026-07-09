import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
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
import { Plus, Trash2, Download, Upload, AlertTriangle, CreditCard, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { formatBRL } from "@/lib/finance/format";
import {
  getMyWorkspaceInfo,
  createFinanceiroCheckout,
  cancelFinanceiroSubscription,
  type WorkspaceInfo,
} from "@/lib/finance/api";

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

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  trialing: { label: "Em teste grátis", className: "bg-blue-100 text-blue-700" },
  active: { label: "Ativa", className: "bg-emerald-100 text-emerald-700" },
  canceled: { label: "Cancelada", className: "bg-neutral-200 text-neutral-700" },
  past_due: { label: "Pagamento atrasado", className: "bg-amber-100 text-amber-700" },
};

function AssinaturaManager() {
  const [info, setInfo] = useState<WorkspaceInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = async () => {
    setLoading(true);
    const data = await getMyWorkspaceInfo();
    setInfo(data);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) {
    return <p className="text-sm text-muted-foreground">Carregando assinatura...</p>;
  }
  if (!info) {
    return <p className="text-sm text-destructive">Não foi possível carregar sua assinatura.</p>;
  }

  const statusInfo = STATUS_LABELS[info.statusAssinatura] ?? {
    label: info.statusAssinatura,
    className: "bg-neutral-200 text-neutral-700",
  };
  const vencimento = info.dataVencimento
    ? new Date(info.dataVencimento).toLocaleDateString("pt-BR")
    : "—";
  const isCanceled = info.statusAssinatura === "canceled";

  const handleAssinar = async () => {
    setBusy(true);
    try {
      const invoiceUrl = await createFinanceiroCheckout(info.id);
      window.location.href = invoiceUrl;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar cobrança");
      setBusy(false);
    }
  };

  const handleCancelar = async () => {
    setBusy(true);
    try {
      await cancelFinanceiroSubscription(info.id);
      toast.success("Assinatura cancelada.");
      setConfirmCancel(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao cancelar assinatura");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-md border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              Plano atual
            </div>
            <div className="mt-1 text-lg font-semibold text-foreground">
              FocoFinanceiro · R$ 24,90/mês
            </div>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${statusInfo.className}`}>
            {statusInfo.label}
          </span>
        </div>
        <div className="mt-4 text-sm text-muted-foreground">
          {isCanceled ? "Acesso válido até" : "Próximo vencimento"}:{" "}
          <span className="font-medium text-foreground">{vencimento}</span>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {info.statusAssinatura !== "active" && (
            <Button onClick={handleAssinar} disabled={busy} className="gap-1.5">
              <CreditCard className="size-4" />
              {busy ? "Gerando cobrança..." : "Assinar agora"}
            </Button>
          )}
          {info.portalUrl && (
            <Button variant="outline" asChild className="gap-1.5">
              <a href={info.portalUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="size-4" /> Gerenciar cobranças no Asaas
              </a>
            </Button>
          )}
          {info.statusAssinatura === "active" && !confirmCancel && (
            <Button
              variant="outline"
              className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmCancel(true)}
            >
              Cancelar assinatura
            </Button>
          )}
        </div>

        {confirmCancel && (
          <div className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <p className="mb-3 text-foreground">
              Tem certeza? Você continua com acesso até {vencimento}, mas a cobrança seguinte não
              vai acontecer.
            </p>
            <div className="flex gap-2">
              <Button variant="destructive" onClick={handleCancelar} disabled={busy}>
                {busy ? "Cancelando..." : "Sim, cancelar"}
              </Button>
              <Button variant="outline" onClick={() => setConfirmCancel(false)} disabled={busy}>
                Voltar
              </Button>
            </div>
          </div>
        )}
      </div>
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
          <TabsTrigger value="assinatura">Assinatura</TabsTrigger>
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
        <TabsContent value="assinatura" className="mt-5">
          <Section
            title="Assinatura"
            description="Gerencie seu plano, forma de pagamento e cancelamento."
          >
            <AssinaturaManager />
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
