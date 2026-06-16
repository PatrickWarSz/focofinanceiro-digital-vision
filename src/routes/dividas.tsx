import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, CATEGORY_COLORS } from "@/lib/finance/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ColorPicker } from "@/components/finance/ColorPicker";
import { EmptyState } from "@/components/ui-extra/EmptyState";
import { formatBRL } from "@/lib/finance/format";
import { Plus, Trash2, Snowflake, CheckCircle2, Circle, Trophy } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/dividas")({
  head: () => ({
    meta: [
      { title: "Bola de Neve · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Quite suas dívidas com o método bola de neve: pague primeiro as menores e ganhe ritmo.",
      },
    ],
  }),
  component: DividasPage,
});

function DividasPage() {
  const { state, addSnowball, updateSnowball, removeSnowball, setSnowballPagamento } =
    useFinance();

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    nome: "",
    valorInicial: "",
    minMensal: "",
    cor: CATEGORY_COLORS[0] as string,
  });

  // Ordenadas: menor saldo primeiro (snowball)
  const ordered = useMemo(
    () =>
      [...state.snowball].sort((a, b) => {
        if (a.valorAtual === 0 && b.valorAtual > 0) return 1;
        if (b.valorAtual === 0 && a.valorAtual > 0) return -1;
        return a.valorAtual - b.valorAtual;
      }),
    [state.snowball],
  );

  const totalInicial = state.snowball.reduce((a, d) => a + d.valorInicial, 0);
  const totalAtual = state.snowball.reduce((a, d) => a + d.valorAtual, 0);
  const totalMin = state.snowball.reduce((a, d) => a + d.minMensal, 0);
  const totalPago = totalInicial - totalAtual;
  const progressoGeral = totalInicial > 0 ? totalPago / totalInicial : 0;
  const quitadas = state.snowball.filter((d) => d.valorAtual === 0).length;

  const handleAdd = () => {
    const valor = parseFloat(form.valorInicial.replace(",", "."));
    const min = parseFloat(form.minMensal.replace(",", "."));
    if (!form.nome.trim() || !valor || valor <= 0) {
      toast.error("Informe nome e valor inicial.");
      return;
    }
    addSnowball({
      nome: form.nome.trim(),
      valorInicial: valor,
      valorAtual: valor,
      minMensal: isNaN(min) ? 0 : min,
      cor: form.cor,
    });
    setForm({ nome: "", valorInicial: "", minMensal: "", cor: CATEGORY_COLORS[0] });
    setShowForm(false);
    toast.success("Dívida adicionada");
  };

  return (
    <AppShell>
      <PageHeader
        eyebrow="Bola de Neve"
        title="Bola de Neve da Dívida"
        description="Liste suas dívidas, pague primeiro a menor e use o efeito bola de neve pra acelerar a quitação."
        action={
          <Button onClick={() => setShowForm((v) => !v)} className="gap-1.5">
            <Plus className="size-4" /> Nova dívida
          </Button>
        }
      />

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-md border border-border bg-card p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Dívida inicial
          </div>
          <div className="num mt-1 text-xl font-semibold">{formatBRL(totalInicial)}</div>
        </div>
        <div className="rounded-md border border-border bg-card p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Dívida atual
          </div>
          <div className="num mt-1 text-xl font-semibold text-destructive">
            {formatBRL(totalAtual)}
          </div>
        </div>
        <div className="rounded-md border border-border bg-card p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            Mínimo mensal
          </div>
          <div className="num mt-1 text-xl font-semibold">{formatBRL(totalMin)}</div>
        </div>
        <div className="rounded-md border border-primary/30 bg-primary/[0.04] p-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-primary">
            Progresso geral
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <div className="num text-xl font-semibold text-primary">
              {(progressoGeral * 100).toFixed(0)}%
            </div>
            <div className="text-xs text-muted-foreground">
              {quitadas} de {state.snowball.length} quitadas
            </div>
          </div>
          <Progress value={progressoGeral * 100} className="mt-2 h-1.5" />
        </div>
      </div>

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
              <Label className="mb-1.5 block text-xs">Valor inicial (R$)</Label>
              <Input
                value={form.valorInicial}
                onChange={(e) => setForm({ ...form, valorInicial: e.target.value })}
                placeholder="0,00"
                className="num"
                inputMode="decimal"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Parcela mínima (R$)</Label>
              <Input
                value={form.minMensal}
                onChange={(e) => setForm({ ...form, minMensal: e.target.value })}
                placeholder="0,00"
                className="num"
                inputMode="decimal"
              />
            </div>
            <div className="md:col-span-3">
              <Label className="mb-1.5 block text-xs">Cor</Label>
              <ColorPicker value={form.cor} onChange={(c) => setForm({ ...form, cor: c })} />
            </div>
            <div className="flex items-end gap-2">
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
            description="O método bola de neve é simples e funciona: você quita a menor primeiro, ganha motivação e usa essa parcela pra atacar a próxima."
            hints={[
              "Cadastre TODAS as suas dívidas (cartão, empréstimo, parcelas)",
              "Pague o mínimo de todas + um extra na MENOR",
              "Cada dívida quitada vira combustível pra próxima",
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
          {ordered.map((d, i) => {
            const pago = d.valorInicial - d.valorAtual;
            const progresso = d.valorInicial > 0 ? pago / d.valorInicial : 0;
            const isFocus = i === 0 && d.valorAtual > 0;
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
                    <div className="flex items-center gap-2">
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
                    <div className="mt-1 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div>
                        <div className="text-muted-foreground">Valor inicial</div>
                        <div className="num font-medium">{formatBRL(d.valorInicial)}</div>
                      </div>
                      <div>
                        <div className="text-muted-foreground">Saldo atual</div>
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
                        <div className="text-muted-foreground">Parcela mín.</div>
                        <Input
                          type="number"
                          step="0.01"
                          value={d.minMensal || ""}
                          onChange={(e) =>
                            updateSnowball(d.id, { minMensal: parseFloat(e.target.value) || 0 })
                          }
                          className="num h-7 w-24 px-1.5 text-xs"
                          placeholder="0,00"
                        />
                      </div>
                    </div>
                    <Progress value={progresso * 100} className="mt-3 h-1.5" />
                    <div className="mt-1 flex justify-between font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      <span>{(progresso * 100).toFixed(0)}% quitado</span>
                      <span>
                        {d.minMensal > 0 && d.valorAtual > 0
                          ? `~${Math.ceil(d.valorAtual / d.minMensal)} meses restantes`
                          : "—"}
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
                  <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                    Pagamentos {state.ano}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-12">
                    {MONTHS.map((m, idx) => {
                      const key = `${state.ano}-${String(idx + 1).padStart(2, "0")}`;
                      const valor = d.pagamentos[key] || 0;
                      const pago = valor > 0;
                      return (
                        <button
                          key={m.key}
                          onClick={() => {
                            if (pago) {
                              setSnowballPagamento(d.id, key, 0);
                            } else {
                              setSnowballPagamento(d.id, key, d.minMensal || 0);
                            }
                          }}
                          title={
                            pago
                              ? `${m.label}: ${formatBRL(valor)} — clique para desfazer`
                              : `${m.label}: marcar como pago`
                          }
                          className={
                            "flex flex-col items-center gap-1 rounded-md border px-1.5 py-2 text-[10px] font-medium transition-colors " +
                            (pago
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground")
                          }
                        >
                          {pago ? (
                            <CheckCircle2 className="size-3.5" />
                          ) : (
                            <Circle className="size-3.5" />
                          )}
                          <span className="font-mono uppercase tracking-wider">{m.short}</span>
                          {pago && (
                            <span className="num text-[9px]">{formatBRL(valor)}</span>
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

      <div className="mt-8 rounded-md border border-border bg-surface p-4">
        <div className="mb-1 flex items-center gap-2">
          <Snowflake className="size-4 text-primary" />
          <span className="text-sm font-semibold">Como funciona o método</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Liste todas as suas dívidas. Pague o mínimo de todas elas. Use cada centavo extra na{" "}
          <strong className="text-foreground">menor</strong> dívida primeiro. Quando quitar a
          menor, junte a parcela dela com a próxima — sua "bola de neve" cresce a cada quitação.
          A IA usa esses dados pra te dar próximos passos.
        </p>
      </div>
    </AppShell>
  );
}
