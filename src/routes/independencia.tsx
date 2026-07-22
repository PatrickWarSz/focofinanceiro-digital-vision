import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { Stat } from "@/components/ui-extra/Stat";
import { useFinance } from "@/lib/finance/store";
import { MONTHS } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";
import {
  anualParaMensal,
  custoEssencialMensal,
  valorFuturo,
} from "@/lib/finance/calculations";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Rocket, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/independencia")({
  head: () => ({
    meta: [
      { title: "Independência Financeira · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Simule quanto precisa acumular pra viver de renda passiva e em quantos anos chega lá.",
      },
    ],
  }),
  component: IndepPage,
});

interface IndepConfig {
  idadeAtual: number;
  idadeAposentar: number;
  rendaAnualPct: number; // 0.03 = 3% a.a.
  capitalInicial: number;
  aporteMensal: number;
  custoOverride?: number;
}

const STORAGE_KEY = "focofin_indep_config";

function loadConfig(): IndepConfig {
  if (typeof localStorage === "undefined") {
    return {
      idadeAtual: 30,
      idadeAposentar: 60,
      rendaAnualPct: 0.06,
      capitalInicial: 0,
      aporteMensal: 500,
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* noop */
  }
  return {
    idadeAtual: 30,
    idadeAposentar: 60,
    rendaAnualPct: 0.06,
    capitalInicial: 0,
    aporteMensal: 500,
  };
}

function IndepPage() {
  const { state } = useFinance();
  const [cfg, setCfg] = useState<IndepConfig>(() => loadConfig());

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      /* noop */
    }
  }, [cfg]);

  const mesAtualKey = MONTHS[new Date().getMonth()].key;
  const custoAuto = custoEssencialMensal(state, mesAtualKey);
  const custo = cfg.custoOverride ?? custoAuto;
  const anos = Math.max(0, cfg.idadeAposentar - cfg.idadeAtual);
  const meses = anos * 12;

  // Patrimônio necessário: (custo mensal * 12) / renda anual líquida
  const patrimonioNecessario = useMemo(() => {
    if (cfg.rendaAnualPct <= 0) return 0;
    return (custo * 12) / cfg.rendaAnualPct;
  }, [custo, cfg.rendaAnualPct]);

  const taxaMensal = anualParaMensal(cfg.rendaAnualPct);

  const patrimonioProjetado = useMemo(
    () => valorFuturo(cfg.capitalInicial, cfg.aporteMensal, taxaMensal, meses),
    [cfg.capitalInicial, cfg.aporteMensal, taxaMensal, meses],
  );

  const rendaMensalProjetada = patrimonioProjetado * taxaMensal;
  const atingiuMeta = patrimonioProjetado >= patrimonioNecessario;

  // Curva de acumulação ano a ano
  const curva = useMemo(() => {
    const pts: { idade: number; patrimonio: number; alvo: number }[] = [];
    for (let a = 0; a <= anos; a++) {
      pts.push({
        idade: cfg.idadeAtual + a,
        patrimonio: valorFuturo(
          cfg.capitalInicial,
          cfg.aporteMensal,
          taxaMensal,
          a * 12,
        ),
        alvo: patrimonioNecessario,
      });
    }
    return pts;
  }, [
    anos,
    cfg.idadeAtual,
    cfg.capitalInicial,
    cfg.aporteMensal,
    taxaMensal,
    patrimonioNecessario,
  ]);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Bônus da planilha"
        title="Independência Financeira"
        description="Quanto você precisa acumular pra viver do rendimento — e o que muda se você aumentar o aporte."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Stat label="Custo de vida (mês)" value={custo} />
        <Stat
          label="Patrimônio necessário"
          value={patrimonioNecessario}
          tone="primary"
        />
        <Stat
          label={`Projeção aos ${cfg.idadeAposentar}`}
          value={patrimonioProjetado}
          tone={atingiuMeta ? "positive" : "negative"}
        />
        <Stat
          label="Renda passiva projetada"
          value={rendaMensalProjetada}
          tone="positive"
        />
      </div>

      {atingiuMeta ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
          <div className="grid size-10 place-items-center rounded-md bg-emerald-500 text-white">
            <Rocket className="size-5" />
          </div>
          <div className="text-sm">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300">
              Você chega lá!
            </div>
            <p className="text-muted-foreground">
              Mantendo esse aporte, aos {cfg.idadeAposentar} anos você terá{" "}
              <strong className="text-foreground">
                {formatBRL(patrimonioProjetado)}
              </strong>{" "}
              — o suficiente pra render{" "}
              <strong className="text-foreground">
                {formatBRL(rendaMensalProjetada)}
              </strong>{" "}
              por mês.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
          <div className="grid size-10 place-items-center rounded-md bg-amber-500 text-white">
            <TrendingUp className="size-5" />
          </div>
          <div className="text-sm">
            <div className="font-semibold text-amber-700 dark:text-amber-300">
              Falta{" "}
              {formatBRL(Math.max(0, patrimonioNecessario - patrimonioProjetado))}
            </div>
            <p className="text-muted-foreground">
              Aumente o aporte mensal ou dê mais tempo pros juros compostos
              trabalharem por você.
            </p>
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Section
          title="Parâmetros"
          description="Ajuste os valores e veja o gráfico atualizar."
          className="lg:col-span-2"
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Sua idade
                </label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={cfg.idadeAtual}
                  onChange={(e) =>
                    setCfg((c) => ({ ...c, idadeAtual: Number(e.target.value) }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Aposentar aos
                </label>
                <input
                  type="number"
                  min={cfg.idadeAtual + 1}
                  max={100}
                  value={cfg.idadeAposentar}
                  onChange={(e) =>
                    setCfg((c) => ({
                      ...c,
                      idadeAposentar: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Custo de vida mensal (que você quer manter)
              </label>
              <input
                type="number"
                min={0}
                step={100}
                value={cfg.custoOverride ?? Math.round(custoAuto)}
                onChange={(e) =>
                  setCfg((c) => ({ ...c, custoOverride: Number(e.target.value) }))
                }
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Puxado dos seus essenciais — ajuste se quiser um padrão de vida
                diferente na aposentadoria.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Rentabilidade líquida do patrimônio (a.a.)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.5}
                  value={(cfg.rendaAnualPct * 100).toFixed(1)}
                  onChange={(e) =>
                    setCfg((c) => ({
                      ...c,
                      rendaAnualPct: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
                <span className="text-sm text-muted-foreground">% a.a.</span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Referência: renda fixa conservadora ~5%, carteira balanceada
                ~8%, ações longo prazo ~10%.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Já acumulado
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={cfg.capitalInicial}
                  onChange={(e) =>
                    setCfg((c) => ({
                      ...c,
                      capitalInicial: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Aporte mensal
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={cfg.aporteMensal}
                  onChange={(e) =>
                    setCfg((c) => ({ ...c, aporteMensal: Number(e.target.value) }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="Curva de acumulação"
          description="Patrimônio ano a ano até a aposentadoria."
          className="lg:col-span-3"
        >
          <div className="h-80 w-full">
            <ResponsiveContainer>
              <AreaChart
                data={curva}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="indepGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis
                  dataKey="idade"
                  stroke="var(--color-muted-foreground)"
                  fontSize={11}
                  tickFormatter={(v) => `${v} anos`}
                />
                <YAxis
                  stroke="var(--color-muted-foreground)"
                  fontSize={11}
                  tickFormatter={(v: number) =>
                    v.toLocaleString("pt-BR", { notation: "compact" })
                  }
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--color-card)",
                    border: "1px solid var(--color-border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  formatter={(v: number, name) => [
                    formatBRL(v),
                    name === "patrimonio" ? "Patrimônio" : "Meta",
                  ]}
                  labelFormatter={(v) => `${v} anos`}
                />
                <Area
                  type="monotone"
                  dataKey="patrimonio"
                  stroke="#10B981"
                  strokeWidth={2}
                  fill="url(#indepGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="alvo"
                  stroke="#2563EB"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  fill="transparent"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Section>
      </div>
    </AppShell>
  );
}
