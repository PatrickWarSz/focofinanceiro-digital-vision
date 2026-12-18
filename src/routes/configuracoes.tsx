import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance, cardInvoiceAtual } from "@/lib/finance/store";
import { cartoesApi } from "@/lib/finance/api";
import { MONTHS, type CategoryGroup, type MonthKey } from "@/lib/finance/types";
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
import { Plus, Trash2, Download, Upload, AlertTriangle, ExternalLink, Check, Sparkles, Shield, Clock, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { IntegracoesPanel } from "@/components/finance/IntegracoesPanel";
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
      { property: "og:title", content: "Configurações · FocoFinanceiro" },
      { property: "og:description", content: "Configure categorias, cartões e dados iniciais." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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

const MONTHLY_PRICE = 19.9;

const FEATURES = [
  "Lançamentos ilimitados de entradas e saídas",
  "Planejamento mensal completo (12 meses)",
  "Cartões de crédito e faturas por mês",
  "Metas e Bola de Neve",
  "Integração com o seu assistente de IA",
  "Backup em nuvem e exportação JSON",
];

function StatusBadge({ status }: { status: string }) {
  if (status === "trialing")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
        <Clock className="h-3 w-3" /> Período de teste ativo
      </span>
    );
  if (status === "active")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700">
        <Check className="h-3 w-3" /> Assinatura ativa
      </span>
    );
  if (status === "canceled")
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-muted-foreground/30 px-3 py-1 text-xs font-medium text-muted-foreground">
        <AlertCircle className="h-3 w-3" /> Assinatura cancelada
      </span>
    );
  if (status === "past_due")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-3 py-1 text-xs font-medium text-destructive">
        <AlertTriangle className="h-3 w-3" /> Pagamento atrasado
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-200 px-3 py-1 text-xs font-medium text-neutral-700">
      {status}
    </span>
  );
}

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

  const vencimento = info.dataVencimento
    ? new Date(info.dataVencimento).toLocaleDateString("pt-BR")
    : "—";
  const isActive = info.statusAssinatura === "active";
  const isCanceled = info.statusAssinatura === "canceled";
  const canCancel = info.hasSubscription && !isCanceled;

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
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="space-y-3 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold text-foreground">Assinatura</h3>
            <p className="text-sm text-muted-foreground">Gerencie seu plano do FocoFinanceiro</p>
          </div>
          <StatusBadge status={info.statusAssinatura} />
        </div>
      </div>

      <div className="space-y-6 px-6 pb-6">
        <div className="grid gap-4 md:grid-cols-2">
          {/* Card do plano — único, destacado */}
          <div className="relative flex flex-col rounded-lg border-2 border-primary bg-primary/5 p-5 shadow-[0_0_0_4px_hsl(var(--primary)/0.08)] md:col-span-2 md:max-w-md">
            <span className="absolute -top-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full bg-primary px-3 py-0.5 text-xs font-medium text-primary-foreground shadow">
              <Sparkles className="h-3 w-3" /> Plano FocoFinanceiro
            </span>
            <div className="mb-3">
              <p className="text-sm font-medium text-primary">Mensal</p>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-3xl font-bold">{formatBRL(MONTHLY_PRICE)}</span>
                <span className="text-sm text-muted-foreground">/ mês</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Cobrança automática via Asaas. Cancele quando quiser.</p>
            </div>
            <ul className="mb-5 flex-1 space-y-2 text-sm">
              {FEATURES.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <Button
              size="lg"
              className="w-full"
              onClick={handleAssinar}
              disabled={busy || isActive}
            >
              {isActive
                ? "Seu plano atual"
                : busy
                  ? "Gerando cobrança..."
                  : "Assinar o FocoFinanceiro"}
            </Button>
          </div>

          {/* Status detalhado */}
          <div className="flex flex-col justify-between rounded-lg border border-border bg-background p-5">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                Status atual
              </div>
              <div className="mt-2 space-y-1 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Plano</span>
                  <span className="font-medium text-foreground">FocoFinanceiro Mensal</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">Valor</span>
                  <span className="font-medium text-foreground">{formatBRL(MONTHLY_PRICE)} / mês</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {isCanceled ? "Acesso até" : "Próximo vencimento"}
                  </span>
                  <span className="font-medium text-foreground">{vencimento}</span>
                </div>
              </div>
            </div>
            {info.portalUrl && (
              <Button variant="outline" asChild className="mt-4 gap-1.5">
                <a href={info.portalUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="size-4" /> Gerenciar cobranças no Asaas
                </a>
              </Button>
            )}
          </div>
        </div>

        {/* Rodapé com selo e cancelamento */}
        <div className="flex flex-col items-start justify-between gap-4 border-t border-border pt-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Shield className="h-3.5 w-3.5" />
            <span>Pagamento 100% seguro via Asaas. Cancele quando quiser.</span>
          </div>
          {canCancel && !confirmCancel && (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmCancel(true)}
            >
              Cancelar assinatura
            </Button>
          )}
        </div>

        {confirmCancel && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm">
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
          <TabsTrigger value="integracoes">Integrações</TabsTrigger>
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
        <TabsContent value="integracoes" className="mt-5">
          <Section
            title="Integrações com agentes de IA"
            description="Conecte um assistente (WhatsApp, chat) para lançar gastos e consultar seu planejamento sem abrir o programa."
          >
            <IntegracoesPanel />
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
