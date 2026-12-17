import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { useFinance } from "@/lib/finance/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { ColorPicker } from "@/components/finance/ColorPicker";
import { PrazoMetaInput } from "@/components/finance/PrazoMetaInput";
import { EmptyState } from "@/components/ui-extra/EmptyState";
import { formatBRL } from "@/lib/finance/format";
import { Plus, Trash2, Target, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { CATEGORY_COLORS } from "@/lib/finance/types";
import { MoneyInput } from "@/components/finance/MoneyInput";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from "@/components/ui/alert-dialog";

export const Route = createFileRoute("/metas")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Metas · FocoFinanceiro" },
      { property: "og:description", content: "Acompanhe suas metas financeiras de longo prazo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Metas · FocoFinanceiro" },
      { name: "description", content: "Acompanhe suas metas financeiras de longo prazo." },
    ],
  }),
  component: MetasPage,
});

function MetasPage() {
  const { state, addGoal, updateGoal, removeGoal } = useFinance();
  const [open, setOpen] = useState(false);
  const [deleteGoal, setDeleteGoal] = useState<{ id: string; nome: string } | null>(null);
  const [draft, setDraft] = useState({
    nome: "",
    alvo: 0,
    guardado: 0,
    prazo: "",
    cor: CATEGORY_COLORS[0] as string,
    descricao: "",
    contribuicaoMensal: 0,
  });

  const totalAlvo = state.metas.reduce((a, b) => a + b.alvo, 0);
  const totalGuardado = state.metas.reduce((a, b) => a + b.guardado, 0);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Sonhos & objetivos"
        title="Metas"
        description="Defina objetivos de longo prazo e acompanhe o quanto já guardou pra cada um."
        action={
          <Button onClick={() => setOpen(true)} className="gap-1.5">
            <Plus className="size-4" /> Nova meta
          </Button>
        }
      />

      {state.metas.length > 0 && (
        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Total guardado
            </div>
            <div className="num mt-1 font-display text-2xl font-semibold text-[color:var(--color-success)]">
              {formatBRL(totalGuardado)}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Soma dos alvos
            </div>
            <div className="num mt-1 font-display text-2xl font-semibold">
              {formatBRL(totalAlvo)}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              Progresso geral
            </div>
            <div className="num mt-1 font-display text-2xl font-semibold text-primary">
              {totalAlvo > 0 ? Math.round((totalGuardado / totalAlvo) * 100) : 0}%
            </div>
          </div>
        </div>
      )}

      {open && (
        <Section title="Nova meta" className="mb-6">
          <form
            className="grid gap-3 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.nome.trim()) return toast.error("Dê um nome à meta");
              if (!draft.alvo) return toast.error("Defina o valor alvo");
              addGoal({
                nome: draft.nome.trim(),
                alvo: draft.alvo,
                guardado: draft.guardado,
                prazo: draft.prazo || undefined,
                cor: draft.cor,
                descricao: draft.descricao || undefined,
                contribuicaoMensal: draft.contribuicaoMensal || undefined,
              });
              setDraft({
                nome: "",
                alvo: 0,
                guardado: 0,
                prazo: "",
                cor: CATEGORY_COLORS[0],
                descricao: "",
                contribuicaoMensal: 0,
              });
              setOpen(false);
              toast.success("Meta criada");
            }}
          >
            <div className="md:col-span-2">
              <Label className="mb-1.5 block text-xs">Nome da meta</Label>
              <Input
                value={draft.nome}
                onChange={(e) => setDraft({ ...draft, nome: e.target.value })}
                placeholder="Ex.: Viagem pro Japão"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Valor alvo (R$)</Label>
              <Input
                type="number"
                step="0.01"
                value={draft.alvo || ""}
                onChange={(e) => setDraft({ ...draft, alvo: parseFloat(e.target.value) || 0 })}
                placeholder="20000"
                className="num"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Já guardado (R$)</Label>
              <Input
                type="number"
                step="0.01"
                value={draft.guardado || ""}
                onChange={(e) => setDraft({ ...draft, guardado: parseFloat(e.target.value) || 0 })}
                placeholder="0"
                className="num"
              />
            </div>
            <div className="md:col-span-2">
              <PrazoMetaInput
                alvo={draft.alvo}
                guardado={draft.guardado}
                prazo={draft.prazo || undefined}
                onPrazoChange={(iso) => setDraft({ ...draft, prazo: iso ?? "" })}
                onAplicarSugestao={(valor) => setDraft({ ...draft, contribuicaoMensal: valor })}
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Contribuição mensal (R$)</Label>
              <MoneyInput
                label="Contribuição mensal da nova meta"
                value={draft.contribuicaoMensal}
                onChange={value => setDraft({ ...draft, contribuicaoMensal: value })}
                className="num"
              />
              <p className="mt-1 text-[10px] text-muted-foreground">
                Preenchido pelo botão "Usar valor" acima, mas você pode ajustar na mão.
              </p>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Cor</Label>
              <ColorPicker value={draft.cor} onChange={(c) => setDraft({ ...draft, cor: c })} />
            </div>
            <div className="md:col-span-2">
              <Label className="mb-1.5 block text-xs">Notas (opcional)</Label>
              <Textarea
                value={draft.descricao}
                onChange={(e) => setDraft({ ...draft, descricao: e.target.value })}
                placeholder="Onde quero ir, o que comprar, lembretes…"
                className="min-h-[60px]"
              />
            </div>
            <div className="flex gap-2 md:col-span-2">
              <Button type="submit">Criar meta</Button>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
            </div>
          </form>
        </Section>
      )}

      {state.metas.length === 0 ? (
        <EmptyState
          icon={<Target className="size-7" />}
          title="Sua primeira meta começa agora"
          description="Pessoas com metas claras economizam até 3x mais. Defina um objetivo concreto e acompanhe o progresso."
          hints={[
            "Reserva de emergência: 3-6 meses dos seus gastos essenciais",
            "Viagem dos sonhos, troca de carro, curso, casa própria",
            "Quitar uma dívida grande também conta como meta",
          ]}
          action={
            <Button onClick={() => setOpen(true)} className="gap-1.5">
              <Plus className="size-4" /> Criar primeira meta
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {state.metas.map((g) => {
            const pct = g.alvo > 0 ? Math.min(100, (g.guardado / g.alvo) * 100) : 0;
            const faltam = Math.max(0, g.alvo - g.guardado);
            const done = pct >= 100;
            const contrib = g.contribuicaoMensal ?? 0;
            const mesesRestantes = contrib > 0 ? Math.ceil(faltam / contrib) : null;
            const dataProjetada =
              mesesRestantes != null
                ? new Date(new Date().setMonth(new Date().getMonth() + mesesRestantes))
                : null;
            return (
              <div
                key={g.id}
                className="group relative overflow-hidden rounded-lg border border-border bg-card p-5"
              >
                <div
                  className="absolute left-0 top-0 h-full w-1"
                  style={{ backgroundColor: g.cor || "var(--color-primary)" }}
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Input
                      value={g.nome}
                      onChange={(e) => updateGoal(g.id, { nome: e.target.value })}
                      className="h-9 border-transparent bg-transparent p-0 font-display text-base font-semibold shadow-none focus-visible:border-input focus-visible:bg-background focus-visible:px-3"
                    />
                    {g.descricao && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{g.descricao}</p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteGoal({ id: g.id, nome: g.nome })}
                    className="shrink-0 gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="size-4" /> Excluir
                  </Button>
                </div>

                <div className="mt-4 flex items-baseline justify-between gap-2">
                  <span className="num font-display text-2xl font-semibold">
                    {formatBRL(g.guardado)}
                  </span>
                  <span className="num text-sm text-muted-foreground">
                    de {formatBRL(g.alvo)}
                  </span>
                </div>

                <Progress value={pct} className="mt-2 h-2" />

                <div className="mt-3 flex items-center justify-between text-xs">
                  <span className={done ? "font-medium text-[color:var(--color-success)]" : "text-muted-foreground"}>
                    <TrendingUp className="mr-1 inline size-3" />
                    {pct.toFixed(1)}% {done ? "concluído!" : "completo"}
                  </span>
                  <span className="num text-muted-foreground">
                    {done ? "Meta batida 🎉" : `Faltam ${formatBRL(faltam)}`}
                  </span>
                </div>

                {!done && (
                  <div className="mt-2 text-[11px] text-muted-foreground">
                    {mesesRestantes != null ? (
                      <>
                        No ritmo atual (
                        <span className="num font-medium text-foreground">{formatBRL(contrib)}</span>
                        /mês), bate a meta em{" "}
                        <span className="font-medium text-foreground">
                          {mesesRestantes} {mesesRestantes === 1 ? "mês" : "meses"}
                        </span>
                        {dataProjetada && (
                          <> (~{dataProjetada.toLocaleDateString("pt-BR", { month: "short", year: "numeric" })})</>
                        )}
                        .
                      </>
                    ) : (
                      "Defina uma contribuição mensal pra ver quando bate essa meta."
                    )}
                  </div>
                )}

                {!done && (
                  <div className="mt-3 border-t border-border pt-3">
                    <PrazoMetaInput
                      alvo={g.alvo}
                      guardado={g.guardado}
                      prazo={g.prazo}
                      onPrazoChange={(iso) => updateGoal(g.id, { prazo: iso })}
                      onAplicarSugestao={(valor) =>
                        updateGoal(g.id, { contribuicaoMensal: valor })
                      }
                    />
                  </div>
                )}

                <div className="mt-4 flex items-end gap-2 border-t border-border pt-3">
                  <div className="flex-1">
                    <Label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                      Guardado
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={g.guardado || ""}
                      onChange={(e) =>
                        updateGoal(g.id, { guardado: parseFloat(e.target.value) || 0 })
                      }
                      className="num h-8"
                    />
                  </div>
                  <div className="flex-1">
                    <Label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                      Alvo
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={g.alvo || ""}
                      onChange={(e) => updateGoal(g.id, { alvo: parseFloat(e.target.value) || 0 })}
                      className="num h-8"
                    />
                  </div>
                  <div className="flex-1">
                    <Label className="mb-1 block text-[10px] uppercase tracking-wider text-muted-foreground">
                      Contrib./mês
                    </Label>
                    <MoneyInput
                      label={`Contribuição mensal — ${g.nome}`}
                      value={g.contribuicaoMensal ?? 0}
                      onChange={value => updateGoal(g.id, { contribuicaoMensal: value })}
                      className="num h-8"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <AlertDialog open={deleteGoal !== null} onOpenChange={value => { if (!value) setDeleteGoal(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir meta?</AlertDialogTitle>
            <AlertDialogDescription>A meta “{deleteGoal?.nome}” será removida. Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (deleteGoal) removeGoal(deleteGoal.id); setDeleteGoal(null); }}>Excluir meta</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
}
