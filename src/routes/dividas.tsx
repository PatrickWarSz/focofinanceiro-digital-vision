import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, CATEGORY_COLORS, parcelaOf, TIPO_CREDOR_LABEL, type SnowballDebt, type TipoCredor } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { ColorPicker } from "@/components/finance/ColorPicker";
import { ComparadorEstrategia } from "@/components/finance/ComparadorEstrategia";
import { EmptyState } from "@/components/ui-extra/EmptyState";
import { formatBRL } from "@/lib/finance/format";
import { cn } from "@/lib/utils";
import {
  Plus,
  Trash2,
  Snowflake,
  CheckCircle2,
  Circle,
  Trophy,
  TrendingDown,
  TrendingUp,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dividas")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Bola de Neve · FocoFinanceiro" },
      { property: "og:description", content: "Organize pagamentos e estratégias de quitação de dívidas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Bola de Neve · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Quite suas dívidas com o método bola de neve: pague primeiro a menor e ganhe ritmo.",
      },
    ],
  }),
  component: DividasPage,
});

function DividasPage() {
  const { state, addSnowball, updateSnowball, removeSnowball } = useFinance();

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    valorInicial: "",
    prazoMeses: "",
    cor: CATEGORY_COLORS[0] as string,
    credor: "",
    tipoCredor: "" as TipoCredor | "",
    taxaJurosMensal: "",
  });
  // Dialog de lançamento (pagamento variável ou ajuste de saldo) aberto no momento.
  const [lancamentoDialog, setLancamentoDialog] = useState<{
    debt: SnowballDebt;
    mode: "pagamento" | "ajuste";
    periodo?: string; // "YYYY-MM" — só no modo pagamento, clicado a partir da grade de meses
  } | null>(null);
  // Dialog de edição de credor/tipo/juros/negociação/negativada.
  const [detalhesDialog, setDetalhesDialog] = useState<SnowballDebt | null>(null);
  // Dialog de pagamento avulso "Snowflake" — dinheiro extra sem ligação com a parcela do mês.
  const [snowflakeDialog, setSnowflakeDialog] = useState<SnowballDebt | null>(null);

  // Ordenadas: menor saldo primeiro (snowball). Quitadas por último.
  const ordered = useMemo(
    () =>
      [...state.snowball].sort((a, b) => {
        if (a.valorAtual === 0 && b.valorAtual > 0) return 1;
        if (b.valorAtual === 0 && a.valorAtual > 0) return -1;
        return a.valorAtual - b.valorAtual;
      }),
    [state.snowball],
  );

  // KPIs
  const totalInicial = state.snowball.reduce((a, d) => a + d.valorInicial, 0);
  const totalAtual = state.snowball.reduce((a, d) => a + d.valorAtual, 0);
  const totalPago = totalInicial - totalAtual;
  const progressoGeral = totalInicial > 0 ? totalPago / totalInicial : 0;
  const quitadas = state.snowball.filter((d) => d.valorAtual === 0).length;

  // Parcela liberada = soma das parcelas de dívidas já quitadas (efeito bola de neve)
  const parcelaLiberada = state.snowball
    .filter((d) => d.valorAtual === 0)
    .reduce((a, d) => a + (d.prazoMeses && d.prazoMeses > 0 ? d.valorInicial / d.prazoMeses : 0), 0);

  // Foco atual (menor dívida ainda em aberto)
  const foco = ordered.find((d) => d.valorAtual > 0);
  const proxima = ordered.filter((d) => d.valorAtual > 0)[1];

  const handleAdd = () => {
    const valor = parseFloat(form.valorInicial.replace(",", "."));
    const prazo = parseInt(form.prazoMeses, 10);
    if (!form.nome.trim() || !valor || valor <= 0) {
      toast.error("Informe nome e valor inicial da dívida.");
      return;
    }
    if (!prazo || prazo <= 0) {
      toast.error("Em quantos meses você vai quitar essa dívida?");
      return;
    }
    addSnowball({
      nome: form.nome.trim(),
      valorInicial: valor,
      valorAtual: valor,
      prazoMeses: prazo,
      minMensal: valor / prazo,
      cor: form.cor,
      credor: form.credor.trim() || undefined,
      tipoCredor: form.tipoCredor || undefined,
      taxaJurosMensal: form.taxaJurosMensal ? parseFloat(form.taxaJurosMensal.replace(",", ".")) : undefined,
    });
    setForm({
      nome: "", valorInicial: "", prazoMeses: "", cor: CATEGORY_COLORS[0],
      credor: "", tipoCredor: "", taxaJurosMensal: "",
    });
    setShowForm(false);
    toast.success("Dívida cadastrada — vamos quitar!");
  };

  return (
    <AppShell>
      <PageHeader
        eyebrow="Bola de Neve"
        title="Bola de Neve da Dívida"
        description="Cadastre cada dívida com valor e prazo. A cada mês pago, seu saldo diminui — e quando quitar uma, a parcela dela vira combustível pra atacar a próxima."
        action={
          <Button onClick={() => setShowForm((v) => !v)} className="gap-1.5">
            <Plus className="size-4" /> Nova dívida
          </Button>
        }
      />

      {/* KPIs — foco em QUITAR, não acumular */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-md border border-border bg-card p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Dívida inicial
          </div>
          <div className="num mt-1 text-xl font-semibold">{formatBRL(totalInicial)}</div>
        </div>
        <div className="rounded-md border border-border bg-card p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Falta quitar
          </div>
          <div className="num mt-1 text-xl font-semibold text-destructive">
            {formatBRL(totalAtual)}
          </div>
        </div>
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/[0.04] p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-400">
            Já quitado
          </div>
          <div className="num mt-1 text-xl font-semibold text-emerald-700 dark:text-emerald-400">
            {formatBRL(totalPago)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {quitadas} de {state.snowball.length} dívidas
          </div>
        </div>
        <div className="rounded-md border border-primary/30 bg-primary/[0.04] p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
            Progresso geral
          </div>
          <div className="num mt-1 text-xl font-semibold text-primary">
            {(progressoGeral * 100).toFixed(0)}%
          </div>
          <Progress value={progressoGeral * 100} className="mt-2 h-1.5" />
        </div>
      </div>

      {/* Efeito bola de neve — parcela liberada */}
      {parcelaLiberada > 0 && foco && (
        <div className="mt-4 flex items-center gap-3 rounded-md border border-primary/30 bg-primary/[0.04] p-4">
          <div className="grid size-10 place-items-center rounded-full bg-primary/15 text-primary">
            <Sparkles className="size-5" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold">
              Bola de neve ativa: <span className="num">{formatBRL(parcelaLiberada)}</span>/mês
              liberados
            </div>
            <div className="text-xs text-muted-foreground">
              Adicione esse valor à parcela de <strong>{foco.nome}</strong> pra quitar mais rápido.
            </div>
          </div>
        </div>
      )}

      {/* Form */}
      {showForm && (
        <Section title="Nova dívida" className="mt-6">
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
            <div className="md:col-span-2">
              <Label className="mb-1.5 block text-xs">Nome da dívida</Label>
              <Input
                value={form.nome}
                onChange={(e) => setForm({ ...form, nome: e.target.value })}
                placeholder="Ex.: Cartão Nubank"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Valor total (R$)</Label>
              <Input
                value={form.valorInicial}
                onChange={(e) => setForm({ ...form, valorInicial: e.target.value })}
                placeholder="0,00"
                className="num"
                inputMode="decimal"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Quitar em quantos meses?</Label>
              <Input
                value={form.prazoMeses}
                onChange={(e) => setForm({ ...form, prazoMeses: e.target.value })}
                placeholder="Ex.: 12"
                className="num"
                inputMode="numeric"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Credor (banco, loja, pessoa)</Label>
              <Input
                value={form.credor}
                onChange={(e) => setForm({ ...form, credor: e.target.value })}
                placeholder="Ex.: Nubank"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Tipo</Label>
              <Select
                value={form.tipoCredor}
                onValueChange={(v) => setForm({ ...form, tipoCredor: v as TipoCredor })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(TIPO_CREDOR_LABEL) as TipoCredor[]).map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIPO_CREDOR_LABEL[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Juros ao mês % (opcional)</Label>
              <Input
                value={form.taxaJurosMensal}
                onChange={(e) => setForm({ ...form, taxaJurosMensal: e.target.value })}
                placeholder="Ex.: 12,5"
                className="num"
                inputMode="decimal"
              />
            </div>
            <div className="md:col-span-3">
              <Label className="mb-1.5 block text-xs">Cor</Label>
              <ColorPicker value={form.cor} onChange={(c) => setForm({ ...form, cor: c })} />
            </div>
            {form.valorInicial && form.prazoMeses && (
              <div className="md:col-span-4 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
                Parcela estimada:{" "}
                <strong className="num text-foreground">
                  {formatBRL(
                    (parseFloat(form.valorInicial.replace(",", ".")) || 0) /
                      (parseInt(form.prazoMeses, 10) || 1),
                  )}
                </strong>
                /mês
              </div>
            )}
            <div className="flex items-end gap-2 md:col-span-4">
              <Button onClick={handleAdd} className="gap-1.5">
                <Plus className="size-4" /> Adicionar
              </Button>
              <Button variant="outline" onClick={() => setShowForm(false)}>
                Cancelar
              </Button>
            </div>
          </div>
        </Section>
      )}

      {/* Lista */}
      {state.snowball.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<Snowflake className="size-7" />}
            title="Vamos transformar suas dívidas em uma bola de neve"
            description="O método é simples: você quita a MENOR primeiro, ganha motivação, e usa a parcela dela pra atacar a próxima. Toda dívida quitada acelera a seguinte."
            hints={[
              "Cadastre todas suas dívidas (cartão, empréstimo, financiamento)",
              "Diga o valor e em quantos meses quer quitar cada uma",
              "Marque cada mês conforme paga — o saldo diminui automaticamente",
              "Quando quitar a menor, some a parcela dela na próxima",
            ]}
            action={
              <Button onClick={() => setShowForm(true)} className="gap-1.5">
                <Plus className="size-4" /> Adicionar primeira dívida
              </Button>
            }
          />
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {ordered.map((d) => {
            const pago = d.valorInicial - d.valorAtual;
            const progresso = d.valorInicial > 0 ? pago / d.valorInicial : 0;
            const parcela = parcelaOf(d);
            const mesesPagos = new Set(
              d.lancamentos
                .filter((l) => l.tipo === "pagamento" && l.dataLancamento.startsWith(String(state.ano)))
                .map((l) => l.dataLancamento.slice(0, 7)),
            ).size;
            // Baseado no SALDO restante ÷ parcela — não na contagem de meses com pagamento.
            // Isso é o que faz o efeito bola de neve aparecer: pagou mais que a parcela num
            // mês (com o dinheiro liberado de outra dívida quitada)? Os meses restantes caem
            // de verdade, em vez de só descontar "1 mês" como antes.
            const mesesRestantes = parcela > 0 ? Math.ceil(d.valorAtual / parcela) : null;
            const dataProjetada =
              mesesRestantes != null && mesesRestantes > 0
                ? new Date(new Date().setMonth(new Date().getMonth() + mesesRestantes))
                : null;
            const isFocus = foco?.id === d.id;
            const isDone = d.valorAtual === 0;
            // Teto legal do rotativo: juros não podem passar de 100% do valor original.
            // Alerta quando a dívida de cartão já está perto (>=80%) desse teto.
            const pctSobreInicial = d.valorInicial > 0 ? d.valorAtual / d.valorInicial : 0;
            const pertoDoTetoRotativo = d.tipoCredor === "cartao" && pctSobreInicial >= 0.8 && !isDone;

            return (
              <div
                key={d.id}
                className={
                  "overflow-hidden rounded-md border bg-card transition-colors " +
                  (isFocus
                    ? "border-primary/40 shadow-sm ring-1 ring-primary/20"
                    : isDone
                      ? "border-emerald-500/30 bg-emerald-500/[0.03]"
                      : "border-border")
                }
              >
                <div className="flex items-start gap-3 border-b border-border/60 p-4">
                  <span
                    className="mt-1 size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: d.cor || CATEGORY_COLORS[0] }}
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        value={d.nome}
                        onChange={(e) => updateSnowball(d.id, { nome: e.target.value })}
                        className="h-8 max-w-xs border-transparent bg-transparent px-1 text-sm font-semibold shadow-none focus-visible:border-input focus-visible:bg-background"
                      />
                      {isFocus && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-primary">
                          <Snowflake className="size-3" /> Foco agora
                        </span>
                      )}
                      {isDone && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
                          <Trophy className="size-3" /> Quitada
                        </span>
                      )}
                      {d.aOrganizar && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400">
                          A organizar
                        </span>
                      )}
                      {d.negativada && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-destructive">
                          Negativada
                        </span>
                      )}
                      {d.emNegociacao && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-sky-600 dark:text-sky-400">
                          Em negociação
                        </span>
                      )}
                    </div>

                    {(d.credor || d.tipoCredor) && (
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {d.credor}
                        {d.credor && d.tipoCredor ? " · " : ""}
                        {d.tipoCredor ? TIPO_CREDOR_LABEL[d.tipoCredor] : ""}
                        {d.taxaJurosMensal ? ` · ${d.taxaJurosMensal}% a.m.` : ""}
                      </div>
                    )}

                    {pertoDoTetoRotativo && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/[0.06] px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                        <TrendingUp className="mt-0.5 size-3 shrink-0" />
                        <span>
                          Essa dívida já está em {formatBRL(d.valorAtual)}, perto do teto legal de
                          juros do rotativo (o cartão não pode cobrar mais que 100% do valor
                          original). Vale negociar parcelamento com o banco.
                        </span>
                      </div>
                    )}

                    {d.emNegociacao && d.valorNegociado != null && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-md border border-sky-500/30 bg-sky-500/[0.06] px-2.5 py-1.5 text-[11px] text-sky-700 dark:text-sky-400">
                        <Sparkles className="mt-0.5 size-3 shrink-0" />
                        <span>
                          Acordo: quita por {formatBRL(d.valorNegociado)}
                          {d.dataLimiteAcordo
                            ? ` até ${new Date(d.dataLimiteAcordo + "T00:00:00").toLocaleDateString("pt-BR")}`
                            : ""}
                          . Atrasar pode reativar o valor cheio.
                        </span>
                      </div>
                    )}

                    <div className="mt-2 grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                      <div>
                        <div className="text-muted-foreground">Valor inicial</div>
                        <div className="num font-medium">{formatBRL(d.valorInicial)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Falta quitar</div>
                        <div className="num font-medium text-destructive">
                          {formatBRL(d.valorAtual)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Já pago</div>
                        <div className="num font-medium text-[color:var(--color-success)]">
                          {formatBRL(pago)}
                        </div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Parcela/mês</div>
                        <div className="num font-medium">{formatBRL(parcela)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Prazo</div>
                        <div className="flex items-baseline gap-1">
                          <Input
                            type="number"
                            min={1}
                            value={d.prazoMeses || ""}
                            onChange={(e) => {
                              const p = parseInt(e.target.value, 10) || 0;
                              updateSnowball(d.id, {
                                prazoMeses: p,
                                minMensal: p > 0 ? d.valorInicial / p : 0,
                              });
                            }}
                            className="num h-7 w-14 px-1.5 text-xs"
                          />
                          <span className="text-[10px] text-muted-foreground">meses</span>
                        </div>
                      </div>
                    </div>

                    <Progress value={progresso * 100} className="mt-3 h-1.5" />
                    <div className="mt-1 flex flex-wrap justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      <span>
                        {(progresso * 100).toFixed(0)}% quitado · {mesesPagos}/{d.prazoMeses} meses
                        pagos
                      </span>
                      <span className="flex items-center gap-1">
                        <TrendingDown className="size-3" />
                        {isDone
                          ? "Dívida zerada 🎉"
                          : mesesRestantes == null
                            ? "Defina o prazo pra projetar"
                            : `${mesesRestantes} ${mesesRestantes === 1 ? "mês restante" : "meses restantes"}${
                                dataProjetada
                                  ? ` · ~${dataProjetada.toLocaleDateString("pt-BR", { month: "short", year: "numeric" })}`
                                  : ""
                              }`}
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => setDetalhesDialog(d)}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    title="Editar credor, tipo, juros e negociação"
                  >
                    Detalhes
                  </button>
                  <button
                    onClick={() => setSnowflakeDialog(d)}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    title="Sobrou um trocado? Jogue direto nessa dívida, sem afetar a parcela do mês"
                  >
                    <Sparkles className="size-3.5" /> Extra
                  </button>
                  <button
                    onClick={() => setLancamentoDialog({ debt: d, mode: "ajuste" })}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
                    title="Registrar juros, atraso, nova compra ou desconto negociado"
                  >
                    <TrendingUp className="size-3.5" /> Ajustar saldo
                  </button>
                  <button
                    onClick={() => {
                      if (confirm(`Remover "${d.nome}"?`)) {
                        removeSnowball(d.id);
                        toast.success("Dívida removida");
                      }
                    }}
                    className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Remover"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>

                {/* Pagamentos do ano */}
                <div className="px-4 py-3">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      Pagamentos {state.ano} · clique no mês pra registrar (valor livre, pode ser
                      diferente da parcela)
                    </div>
                    {isFocus && parcelaLiberada > 0 && (
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-primary">
                        + {formatBRL(parcelaLiberada)} da bola de neve
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
                    {MONTHS.map((m, idx) => {
                      const key = `${state.ano}-${String(idx + 1).padStart(2, "0")}`;
                      const valor = d.lancamentos
                        .filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === key)
                        .reduce((a, l) => a + l.valor, 0);
                      const pagoMes = valor > 0;
                      const diverge = pagoMes && Math.abs(valor - parcela) > 0.01;
                      return (
                        <button
                          key={m.key}
                          onClick={() => setLancamentoDialog({ debt: d, mode: "pagamento", periodo: key })}
                          title={
                            pagoMes
                              ? `${m.label}: ${formatBRL(valor)} pago${diverge ? ` (estimado: ${formatBRL(parcela)})` : ""} — clique para ver ou registrar outro`
                              : `${m.label}: registrar pagamento (estimado: ${formatBRL(parcela)})`
                          }
                          className={
                            "flex flex-col items-center gap-1 rounded-md border px-1.5 py-2 text-[10px] font-medium transition-colors " +
                            (pagoMes
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground")
                          }
                        >
                          {pagoMes ? (
                            <CheckCircle2 className="size-3.5" />
                          ) : (
                            <Circle className="size-3.5" />
                          )}
                          <span className="font-mono uppercase tracking-wider">{m.short}</span>
                          {pagoMes && (
                            <span className={cn("num text-[9px]", diverge && "text-amber-600 dark:text-amber-400")}>
                              {formatBRL(valor)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ComparadorEstrategia debts={state.snowball} />

      {lancamentoDialog && (
        <LancamentoDialog
          debt={lancamentoDialog.debt}
          mode={lancamentoDialog.mode}
          periodo={lancamentoDialog.periodo}
          onClose={() => setLancamentoDialog(null)}
        />
      )}

      {detalhesDialog && (
        <DetalhesDialog
          debt={detalhesDialog}
          onUpdate={(patch) => updateSnowball(detalhesDialog.id, patch)}
          onClose={() => setDetalhesDialog(null)}
        />
      )}

      {snowflakeDialog && (
        <SnowflakeDialog debt={snowflakeDialog} onClose={() => setSnowflakeDialog(null)} />
      )}

      {/* Explicação do método */}
      <div className="mt-8 rounded-md border border-border bg-surface p-4">
        <div className="mb-2 flex items-center gap-2">
          <Snowflake className="size-4 text-primary" />
          <span className="text-sm font-semibold">Como funciona o método bola de neve</span>
        </div>
        <ol className="space-y-1 text-xs text-muted-foreground">
          <li>
            <strong className="text-foreground">1.</strong> Liste TODAS suas dívidas e o prazo pra
            quitar cada uma.
          </li>
          <li>
            <strong className="text-foreground">2.</strong> Pague a parcela mínima de todas, mas
            foque energia extra na <strong className="text-foreground">menor</strong>.
          </li>
          <li>
            <strong className="text-foreground">3.</strong> Ao quitar a menor, some a parcela dela
            à próxima. A bola de neve cresce.
          </li>
          <li>
            <strong className="text-foreground">4.</strong> Repita até zerar todas — cada quitação
            acelera a seguinte.
          </li>
        </ol>
        {foco && proxima && (
          <div className="mt-3 rounded border border-primary/20 bg-primary/[0.04] p-2 text-xs">
            <strong className="text-primary">Seu plano agora:</strong> quite{" "}
            <strong>{foco.nome}</strong> primeiro. Depois, ataque <strong>{proxima.nome}</strong>{" "}
            com{" "}
            <span className="num">
              {formatBRL(
                (foco.prazoMeses && foco.prazoMeses > 0 ? foco.valorInicial / foco.prazoMeses : 0) + parcelaLiberada,
              )}
            </span>
            /mês.
          </div>
        )}
      </div>
    </AppShell>
  );
}

/**
 * Pagamento avulso "Snowflake": dinheiro que sobrou e não tem ligação com a
 * parcela do mês (troco, PIX extra, bônus) — joga tudo direto nesta dívida.
 * Grava como um lançamento tipo "pagamento" comum (o saldo já reage certo),
 * só marcado na observação como extra pra diferenciar visualmente do resto.
 */
function SnowflakeDialog({ debt, onClose }: { debt: SnowballDebt; onClose: () => void }) {
  const { registrarLancamentoDivida } = useFinance();
  const [valor, setValor] = useState("");
  const [data, setData] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    const v = parseFloat(valor.replace(",", "."));
    if (!v || v <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    setSaving(true);
    await registrarLancamentoDivida({
      dividaId: debt.id,
      tipo: "pagamento",
      valor: v,
      data,
      observacao: "Pagamento extra (Snowflake) — dinheiro avulso fora da parcela do mês",
    });
    setSaving(false);
    toast.success("Pagamento extra registrado — saldo atualizado.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <Sparkles className="size-4 text-primary" /> Pagamento extra — {debt.nome}
          </DialogTitle>
          <DialogDescription>
            Sobrou um trocado? Joga direto aqui — não afeta a parcela combinada do mês, só
            adianta a quitação.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div>
            <Label className="mb-1.5 block text-xs">Valor</Label>
            <Input
              autoFocus
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="0,00"
              className="num"
              inputMode="decimal"
            />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Data</Label>
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={saving}>
            {saving ? "Salvando…" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Edita os dados de contexto da dívida: credor, tipo, juros, e situação de
 * negociação/negativação — tudo que não muda o saldo, só o que orienta a
 * decisão de priorização.
 */
function DetalhesDialog({
  debt,
  onUpdate,
  onClose,
}: {
  debt: SnowballDebt;
  onUpdate: (patch: Partial<SnowballDebt>) => void;
  onClose: () => void;
}) {
  const [credor, setCredor] = useState(debt.credor ?? "");
  const [tipoCredor, setTipoCredor] = useState<TipoCredor | "">(debt.tipoCredor ?? "");
  const [taxaJurosMensal, setTaxaJurosMensal] = useState(
    debt.taxaJurosMensal != null ? String(debt.taxaJurosMensal).replace(".", ",") : "",
  );
  const [negativada, setNegativada] = useState(debt.negativada ?? false);
  const [emNegociacao, setEmNegociacao] = useState(debt.emNegociacao ?? false);
  const [valorNegociado, setValorNegociado] = useState(
    debt.valorNegociado != null ? String(debt.valorNegociado).replace(".", ",") : "",
  );
  const [dataLimiteAcordo, setDataLimiteAcordo] = useState(debt.dataLimiteAcordo ?? "");

  const handleSave = () => {
    onUpdate({
      credor: credor.trim() || undefined,
      tipoCredor: tipoCredor || undefined,
      taxaJurosMensal: taxaJurosMensal ? parseFloat(taxaJurosMensal.replace(",", ".")) : undefined,
      negativada,
      emNegociacao,
      valorNegociado: emNegociacao && valorNegociado ? parseFloat(valorNegociado.replace(",", ".")) : undefined,
      dataLimiteAcordo: emNegociacao && dataLimiteAcordo ? dataLimiteAcordo : undefined,
      aOrganizar: false,
    });
    toast.success("Detalhes atualizados.");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Detalhes — {debt.nome}</DialogTitle>
          <DialogDescription>
            Onde essa dívida está e como ela pesa — usado pra alertas e priorização.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div>
            <Label className="mb-1.5 block text-xs">Credor (banco, loja, pessoa)</Label>
            <Input value={credor} onChange={(e) => setCredor(e.target.value)} placeholder="Ex.: Nubank" />
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Tipo</Label>
            <Select value={tipoCredor} onValueChange={(v) => setTipoCredor(v as TipoCredor)}>
              <SelectTrigger>
                <SelectValue placeholder="Selecione" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TIPO_CREDOR_LABEL) as TipoCredor[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TIPO_CREDOR_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Juros ao mês % (opcional)</Label>
            <Input
              value={taxaJurosMensal}
              onChange={(e) => setTaxaJurosMensal(e.target.value)}
              placeholder="Ex.: 12,5"
              className="num"
              inputMode="decimal"
            />
          </div>

          <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
            <Checkbox id="negativada" checked={negativada} onCheckedChange={(v) => setNegativada(!!v)} />
            <Label htmlFor="negativada" className="text-xs font-normal">
              Está negativada (CPF no Serasa/SPC)
            </Label>
          </div>

          <div className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
            <Checkbox id="emNegociacao" checked={emNegociacao} onCheckedChange={(v) => setEmNegociacao(!!v)} />
            <Label htmlFor="emNegociacao" className="text-xs font-normal">
              Tenho um acordo/desconto negociado
            </Label>
          </div>

          {emNegociacao && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-sky-500/30 bg-sky-500/[0.04] p-3">
              <div>
                <Label className="mb-1.5 block text-xs">Valor do acordo (R$)</Label>
                <Input
                  value={valorNegociado}
                  onChange={(e) => setValorNegociado(e.target.value)}
                  placeholder="Ex.: 290,00"
                  className="num"
                  inputMode="decimal"
                />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Prazo do acordo</Label>
                <Input
                  type="date"
                  value={dataLimiteAcordo}
                  onChange={(e) => setDataLimiteAcordo(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={handleSave}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Formulário de lançamento no razão da dívida — usado tanto pro clique num mês
 * (mode="pagamento", valor livre e editável, não mais fixo na parcela) quanto
 * pro botão "Ajustar saldo" (mode="ajuste": dívida aumentou por juros/atraso,
 * ou você negociou uma redução).
 */
function LancamentoDialog({
  debt,
  mode,
  periodo,
  onClose,
}: {
  debt: SnowballDebt;
  mode: "pagamento" | "ajuste";
  periodo?: string;
  onClose: () => void;
}) {
  const { registrarLancamentoDivida, removerLancamentoDivida } = useFinance();
  const parcela = parcelaOf(debt);

  const [tipo, setTipo] = useState<"pagamento" | "ajuste_aumento" | "ajuste_reducao">(
    mode === "pagamento" ? "pagamento" : "ajuste_aumento",
  );
  const [valor, setValor] = useState(mode === "pagamento" ? parcela.toFixed(2).replace(".", ",") : "");
  const [data, setData] = useState(periodo ? `${periodo}-01` : new Date().toISOString().slice(0, 10));
  const [observacao, setObservacao] = useState("");
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const lancamentosDoPeriodo =
    mode === "pagamento" && periodo
      ? debt.lancamentos
          .filter((l) => l.tipo === "pagamento" && l.dataLancamento.slice(0, 7) === periodo)
          .sort((a, b) => a.dataLancamento.localeCompare(b.dataLancamento))
      : [];

  const handleSubmit = async () => {
    const v = parseFloat(valor.replace(",", "."));
    if (!v || v <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    if (!data) {
      toast.error("Informe a data.");
      return;
    }
    setSaving(true);
    await registrarLancamentoDivida({
      dividaId: debt.id,
      tipo,
      valor: v,
      data,
      observacao: observacao.trim() || undefined,
    });
    setSaving(false);
    onClose();
  };

  const handleRemove = async (lancamentoId: string) => {
    setRemovingId(lancamentoId);
    await removerLancamentoDivida(lancamentoId);
    setRemovingId(null);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mode === "pagamento" ? `Pagamento — ${debt.nome}` : `Ajustar saldo — ${debt.nome}`}</DialogTitle>
          <DialogDescription>
            {mode === "pagamento"
              ? "Pagou mais, menos, ou diferente da parcela estimada? Registre o valor real."
              : "A dívida cresceu (juros, atraso, nova compra) ou você negociou desconto? Registre aqui — isso não mexe no caixa, só no saldo da dívida."}
          </DialogDescription>
        </DialogHeader>

        {lancamentosDoPeriodo.length > 0 && (
          <div className="space-y-1.5 rounded-md border border-border bg-surface p-2.5">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Já lançado neste mês
            </div>
            {lancamentosDoPeriodo.map((l) => (
              <div key={l.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="min-w-0 truncate text-muted-foreground">
                  {new Date(`${l.dataLancamento}T00:00:00`).toLocaleDateString("pt-BR")}
                  {l.observacao ? ` · ${l.observacao}` : ""}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="num font-medium text-foreground">{formatBRL(l.valor)}</span>
                  <button
                    onClick={() => handleRemove(l.id)}
                    disabled={removingId === l.id}
                    className="text-muted-foreground hover:text-destructive disabled:opacity-50"
                    aria-label="Remover lançamento"
                    title="Remover este lançamento (estorna a transação vinculada, se houver)"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-3">
          {mode === "ajuste" && (
            <div>
              <Label className="mb-1.5 block text-xs">O que aconteceu?</Label>
              <RadioGroup
                value={tipo}
                onValueChange={(v) => setTipo(v as typeof tipo)}
                className="grid grid-cols-2 gap-2"
              >
                <Label
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs",
                    tipo === "ajuste_aumento" ? "border-destructive/40 bg-destructive/5" : "border-border",
                  )}
                >
                  <RadioGroupItem value="ajuste_aumento" /> Dívida aumentou
                </Label>
                <Label
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs",
                    tipo === "ajuste_reducao"
                      ? "border-[color:var(--color-success)]/40 bg-[color:var(--color-success)]/5"
                      : "border-border",
                  )}
                >
                  <RadioGroupItem value="ajuste_reducao" /> Consegui desconto
                </Label>
              </RadioGroup>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Valor (R$)</Label>
              <Input
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                inputMode="decimal"
                className="num"
                placeholder={mode === "pagamento" ? formatBRL(parcela) : "0,00"}
                autoFocus
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Data</Label>
              <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="num" />
            </div>
          </div>

          <div>
            <Label className="mb-1.5 block text-xs">Observação (opcional)</Label>
            <Input
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder={mode === "pagamento" ? "Ex.: paguei só a mínima esse mês" : "Ex.: juros por atraso"}
            />
          </div>

          {mode === "pagamento" && (
            <div className="text-[11px] text-muted-foreground">
              Parcela estimada: <strong className="num text-foreground">{formatBRL(parcela)}</strong> — pode
              registrar um valor diferente, sem problema.
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={saving} className="gap-1.5">
            {mode === "ajuste" && (tipo === "ajuste_aumento" ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />)}
            {saving ? "Salvando…" : "Registrar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
