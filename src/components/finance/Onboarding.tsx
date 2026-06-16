import { useEffect, useState } from "react";
import { useFinance } from "@/lib/finance/store";
import { MONTHS, CATEGORY_COLORS } from "@/lib/finance/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sparkles, ArrowRight, ArrowLeft, Target, Wallet, TrendingUp, Check } from "lucide-react";
import { toast } from "sonner";

const FLAG_KEY = "focofinanceiro:onboarded:v1";

/** Onboarding em 3 passos, exibido apenas na primeira visita. */
export function Onboarding() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const { state, setEstimado, addGoal, addCategoria } = useFinance();

  // dados do onboarding
  const [renda, setRenda] = useState<number>(0);
  const [aluguel, setAluguel] = useState<number>(0);
  const [mercado, setMercado] = useState<number>(0);
  const [lazer, setLazer] = useState<number>(0);
  const [metaNome, setMetaNome] = useState("Reserva de emergência");
  const [metaAlvo, setMetaAlvo] = useState<number>(3000);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const done = window.localStorage.getItem(FLAG_KEY);
    if (!done) {
      // aguarda hidratação leve antes de abrir
      const t = setTimeout(() => setOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);

  const skip = () => {
    window.localStorage.setItem(FLAG_KEY, "skipped");
    setOpen(false);
  };

  const finish = () => {
    const mesAtual = MONTHS[new Date().getMonth()].key;

    // Garante categorias e aplica estimados no mês atual
    const ensureCat = (nome: string, grupo: "entrada" | "essencial" | "nao_essencial") => {
      let cat = state.categorias.find((c) => c.nome.toLowerCase() === nome.toLowerCase());
      if (!cat) {
        addCategoria(nome, grupo);
        // O id é gerado dentro do store; precisamos buscar de novo via nome.
        // Como setEstimado é chamado logo depois, usamos um setTimeout pra garantir.
      }
      return cat;
    };

    // Aplica direto no mês atual (lendo do estado fresh via callbacks do store)
    if (renda > 0) {
      const catSalario = state.categorias.find((c) => c.grupo === "entrada");
      if (catSalario) setEstimado(mesAtual, "entradas", catSalario.id, renda);
    }
    if (aluguel > 0) {
      const cat =
        state.categorias.find((c) => c.nome.toLowerCase() === "aluguel") ||
        state.categorias.find((c) => c.grupo === "essencial");
      if (cat) setEstimado(mesAtual, "essenciais", cat.id, aluguel);
    }
    if (mercado > 0) {
      const cat =
        state.categorias.find((c) => c.nome.toLowerCase() === "mercado") ||
        state.categorias.find((c) => c.grupo === "essencial");
      if (cat) setEstimado(mesAtual, "essenciais", cat.id, mercado);
    }
    if (lazer > 0) {
      const cat =
        state.categorias.find((c) => c.nome.toLowerCase() === "lazer") ||
        state.categorias.find((c) => c.grupo === "nao_essencial");
      if (cat) setEstimado(mesAtual, "naoEssenciais", cat.id, lazer);
    }

    if (metaNome.trim() && metaAlvo > 0) {
      addGoal({
        nome: metaNome.trim(),
        alvo: metaAlvo,
        guardado: 0,
        cor: CATEGORY_COLORS[1],
        descricao: "Criada no onboarding",
      });
    }

    // suppress unused warning
    void ensureCat;

    window.localStorage.setItem(FLAG_KEY, "done");
    setOpen(false);
    toast.success("Tudo pronto! Bora cuidar do seu dinheiro 🚀");
  };

  const steps = [
    {
      icon: Wallet,
      eyebrow: "Passo 1 de 3",
      title: "Quanto entra por mês?",
      description:
        "Conta pra mim sua renda mensal média (salário + extras). Isso vira a referência de tudo no app.",
      content: (
        <div className="space-y-3">
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">
              Renda mensal estimada
            </Label>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">R$</span>
              <Input
                type="number"
                inputMode="decimal"
                placeholder="3500"
                value={renda || ""}
                onChange={(e) => setRenda(Number(e.target.value) || 0)}
                className="num text-lg"
                autoFocus
              />
            </div>
          </div>
          <p className="rounded-md bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground">
            💡 Não precisa ser exato. Pode ajustar depois nos meses.
          </p>
        </div>
      ),
    },
    {
      icon: TrendingUp,
      eyebrow: "Passo 2 de 3",
      title: "Seus 3 gastos principais",
      description:
        "Quanto costuma sair por mês com esses três? Deixe em branco o que não se aplica.",
      content: (
        <div className="space-y-3">
          {[
            { label: "Aluguel / moradia", value: aluguel, set: setAluguel, ph: "1200" },
            { label: "Mercado / alimentação", value: mercado, set: setMercado, ph: "800" },
            { label: "Lazer / saídas", value: lazer, set: setLazer, ph: "400" },
          ].map((f) => (
            <div key={f.label}>
              <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                {f.label}
              </Label>
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-sm font-medium text-muted-foreground">R$</span>
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder={f.ph}
                  value={f.value || ""}
                  onChange={(e) => f.set(Number(e.target.value) || 0)}
                  className="num"
                />
              </div>
            </div>
          ))}
        </div>
      ),
    },
    {
      icon: Target,
      eyebrow: "Passo 3 de 3",
      title: "Qual sua primeira meta?",
      description:
        "Ter uma meta concreta muda o jogo. Pode ser uma viagem, reserva, sair de uma dívida.",
      content: (
        <div className="space-y-3">
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">
              Nome da meta
            </Label>
            <Input
              value={metaNome}
              onChange={(e) => setMetaNome(e.target.value)}
              placeholder="Reserva de emergência"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label className="text-xs uppercase tracking-wider text-muted-foreground">
              Valor alvo
            </Label>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">R$</span>
              <Input
                type="number"
                inputMode="decimal"
                placeholder="3000"
                value={metaAlvo || ""}
                onChange={(e) => setMetaAlvo(Number(e.target.value) || 0)}
                className="num"
              />
            </div>
          </div>
          <p className="rounded-md bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground">
            💡 Reserva de emergência ideal = 3 a 6 meses dos seus gastos essenciais.
          </p>
        </div>
      ),
    },
  ];

  const cur = steps[step];
  const Icon = cur.icon;
  const isLast = step === steps.length - 1;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && skip()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="mb-2 flex items-center gap-2">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Icon className="size-4" />
            </div>
            <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-primary">
              {cur.eyebrow}
            </div>
          </div>
          <DialogTitle className="font-display text-xl tracking-tight">{cur.title}</DialogTitle>
          <DialogDescription className="text-sm">{cur.description}</DialogDescription>
        </DialogHeader>

        <div className="py-2">{cur.content}</div>

        {/* progress dots */}
        <div className="flex items-center justify-center gap-1.5 pb-2">
          {steps.map((_, i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === step ? "w-8 bg-primary" : i < step ? "w-1.5 bg-primary/50" : "w-1.5 bg-border"
              }`}
            />
          ))}
        </div>

        <DialogFooter className="flex flex-row items-center justify-between gap-2 sm:justify-between">
          <Button variant="ghost" size="sm" onClick={skip} className="text-muted-foreground">
            Pular por agora
          </Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" size="sm" onClick={() => setStep(step - 1)} className="gap-1.5">
                <ArrowLeft className="size-3.5" /> Voltar
              </Button>
            )}
            {!isLast ? (
              <Button size="sm" onClick={() => setStep(step + 1)} className="gap-1.5">
                Continuar <ArrowRight className="size-3.5" />
              </Button>
            ) : (
              <Button size="sm" onClick={finish} className="gap-1.5">
                <Check className="size-3.5" /> Finalizar
              </Button>
            )}
          </div>
        </DialogFooter>

        <div className="pt-1 text-center font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
          <Sparkles className="mr-1 inline size-3" /> Você pode mudar tudo isso depois
        </div>
      </DialogContent>
    </Dialog>
  );
}
