import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, CATEGORY_COLORS, type SnowballDebt } from "@/lib/finance/types";
import { DebtPaymentDialog } from "@/components/finance/DebtPaymentDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ColorPicker } from "@/components/finance/ColorPicker";
import { EmptyState } from "@/components/ui-extra/EmptyState";
import { formatBRL } from "@/lib/finance/format";
import {
  Plus,
  Trash2,
  Snowflake,
  CheckCircle2,
  Circle,
  Trophy,
  TrendingDown,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dividas")({
  head: () => ({
    meta: [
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
  const [pagando, setPagando] = useState<{ debt: SnowballDebt; parcela: number; mes?: string } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    valorInicial: "",
    prazoMeses: "",
    cor: CATEGORY_COLORS[0] as string,
  });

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
    .reduce((a, d) => a + (d.prazoMeses > 0 ? d.valorInicial / d.prazoMeses : 0), 0);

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
    });
    setForm({ nome: "", valorInicial: "", prazoMeses: "", cor: CATEGORY_COLORS[0] });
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
            const parcela = d.prazoMeses > 0 ? d.valorInicial / d.prazoMeses : d.minMensal;
            const mesesPagos = Object.values(d.pagamentos).filter((v) => v > 0).length;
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
                    </div>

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
                      Pagamentos {state.ano} · clique no mês pra registrar valor real, pagar a mais/menos ou lançar juros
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
                      const valor = d.pagamentos[key] || 0;
                      const pagoMes = valor > 0;
                      return (
                        <button
                          key={m.key}
                          onClick={() =>
                            setPagando({ debt: d, parcela, mes: `${key}-05` })
                          }
                          title={
                            pagoMes
                              ? `${m.label}: ${formatBRL(valor)} pago — clique para registrar outro lançamento`
                              : `${m.label}: registrar pagamento (estimado ${formatBRL(parcela)})`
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
                          {pagoMes && <span className="num text-[9px]">{formatBRL(valor)}</span>}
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
                (foco.prazoMeses > 0 ? foco.valorInicial / foco.prazoMeses : 0) + parcelaLiberada,
              )}
            </span>
            /mês.
          </div>
        )}
      </div>

      <DebtPaymentDialog
        debt={pagando?.debt ?? null}
        parcela={pagando?.parcela ?? 0}
        dataSugerida={pagando?.mes}
        open={!!pagando}
        onOpenChange={(v) => !v && setPagando(null)}
      />
    </AppShell>
  );
}
