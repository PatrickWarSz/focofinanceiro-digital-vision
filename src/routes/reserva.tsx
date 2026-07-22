import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { Stat } from "@/components/ui-extra/Stat";
import { useFinance } from "@/lib/finance/store";
import { MONTHS } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";
import {
  custoEssencialMensal,
  mesesParaMeta,
  valorFuturo,
  OPCOES_RENDA_FIXA,
} from "@/lib/finance/calculations";
import { ShieldCheck, Sparkles, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/reserva")({
  head: () => ({
    meta: [
      { title: "Reserva de Emergência · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Calcule sua reserva ideal, simule aportes com juros compostos e compare rendimentos.",
      },
    ],
  }),
  component: ReservaPage,
});

interface ReservaConfig {
  mesesAlvo: 3 | 6 | 12;
  capitalInicial: number;
  aporteMensal: number;
  opcaoId: string;
  custoOverride?: number;
}

const STORAGE_KEY = "focofin_reserva_config";

function loadConfig(): ReservaConfig {
  if (typeof localStorage === "undefined") {
    return { mesesAlvo: 6, capitalInicial: 0, aporteMensal: 300, opcaoId: "nubank" };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...JSON.parse(raw) };
  } catch {
    /* noop */
  }
  return { mesesAlvo: 6, capitalInicial: 0, aporteMensal: 300, opcaoId: "nubank" };
}

function ReservaPage() {
  const { state } = useFinance();
  const [cfg, setCfg] = useState<ReservaConfig>(() => loadConfig());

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
  const alvo = custo * cfg.mesesAlvo;
  const opcao = OPCOES_RENDA_FIXA.find((o) => o.id === cfg.opcaoId) ?? OPCOES_RENDA_FIXA[0];

  const meses = useMemo(
    () => mesesParaMeta(cfg.capitalInicial, cfg.aporteMensal, opcao.taxaMensal, alvo),
    [cfg.capitalInicial, cfg.aporteMensal, opcao.taxaMensal, alvo],
  );
  const em12m = useMemo(
    () => valorFuturo(cfg.capitalInicial, cfg.aporteMensal, opcao.taxaMensal, 12),
    [cfg.capitalInicial, cfg.aporteMensal, opcao.taxaMensal],
  );
  const rendimentoMedio = useMemo(() => em12m * opcao.taxaMensal, [em12m, opcao.taxaMensal]);
  const cobertura = alvo > 0 ? Math.min(1, cfg.capitalInicial / alvo) : 0;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Bônus da planilha"
        title="Reserva de Emergência"
        description="Quanto você precisa guardar pra dormir tranquilo — e quanto tempo leva pra chegar lá."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Stat label="Custo essencial (mês)" value={custo} />
        <Stat
          label={`Reserva ideal (${cfg.mesesAlvo} meses)`}
          value={alvo}
          tone="primary"
        />
        <Stat label="Você já tem" value={cfg.capitalInicial} tone="positive" />
        <Stat
          label="Faltam"
          value={Math.max(0, alvo - cfg.capitalInicial)}
          tone={cobertura >= 1 ? "positive" : "negative"}
        />
      </div>

      <div className="mt-4 rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-medium">Cobertura atual</span>
          <span className="font-mono tabular-nums">{(cobertura * 100).toFixed(0)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-gradient-to-r from-primary to-primary/70 transition-all"
            style={{ width: `${cobertura * 100}%` }}
          />
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title="Configurar meta"
          description="Ajuste os parâmetros que definem sua reserva."
        >
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Meses de custo essencial cobertos
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([3, 6, 12] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setCfg((c) => ({ ...c, mesesAlvo: m }))}
                    className={
                      "rounded-md border px-3 py-2 text-sm font-medium transition-colors " +
                      (cfg.mesesAlvo === m
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background text-muted-foreground hover:bg-accent")
                    }
                  >
                    {m} meses
                    <div className="mt-0.5 text-[10px] font-normal text-muted-foreground">
                      {m === 3 ? "mínimo" : m === 6 ? "recomendado" : "conservador"}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">
                Custo essencial mensal
              </label>
              <input
                type="number"
                min={0}
                step={50}
                value={cfg.custoOverride ?? Math.round(custoAuto)}
                onChange={(e) =>
                  setCfg((c) => ({ ...c, custoOverride: Number(e.target.value) }))
                }
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Auto-preenchido dos seus estimados de essenciais em{" "}
                {MONTHS.find((m) => m.key === mesAtualKey)?.label}.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">
                  Já guardado hoje
                </label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={cfg.capitalInicial}
                  onChange={(e) =>
                    setCfg((c) => ({ ...c, capitalInicial: Number(e.target.value) }))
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
                  step={50}
                  value={cfg.aporteMensal}
                  onChange={(e) =>
                    setCfg((c) => ({ ...c, aporteMensal: Number(e.target.value) }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                Onde você vai deixar o dinheiro
              </label>
              <div className="grid grid-cols-1 gap-1.5">
                {OPCOES_RENDA_FIXA.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setCfg((c) => ({ ...c, opcaoId: o.id }))}
                    className={
                      "flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors " +
                      (cfg.opcaoId === o.id
                        ? "border-primary bg-primary/10"
                        : "border-input bg-background hover:bg-accent")
                    }
                  >
                    <div>
                      <div className="font-medium">{o.nome}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {o.descricao}
                      </div>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-primary">
                      {(o.taxaMensal * 100).toFixed(3)}% a.m
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="Simulação com juros compostos"
          description="Projeção baseada nos parâmetros acima."
        >
          <div className="space-y-3">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
                <span className="font-semibold">Tempo pra atingir a meta</span>
              </div>
              <div className="font-display text-3xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {meses === 0
                  ? "Já atingido 🎉"
                  : meses === Infinity
                    ? "∞ — aumente o aporte"
                    : `${meses} ${meses === 1 ? "mês" : "meses"}`}
              </div>
              {meses > 0 && meses !== Infinity && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Cerca de {(meses / 12).toFixed(1)} anos mantendo{" "}
                  {formatBRL(cfg.aporteMensal)}/mês.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border bg-background p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <TrendingUp className="size-3" /> Em 12 meses terá
                </div>
                <div className="font-display text-lg font-semibold tabular-nums">
                  {formatBRL(em12m)}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <Sparkles className="size-3" /> Rendimento médio (mês)
                </div>
                <div className="font-display text-lg font-semibold tabular-nums text-primary">
                  {formatBRL(rendimentoMedio)}
                </div>
              </div>
            </div>

            <div className="rounded-md border border-dashed border-border p-3">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                <strong className="text-foreground">Como calcular:</strong> a
                simulação usa juros compostos mensais — cada mês seu saldo
                rende{" "}
                <span className="font-mono">
                  {(opcao.taxaMensal * 100).toFixed(3)}%
                </span>
                , depois seu aporte é somado. Taxas indicativas; consulte
                sempre a fonte oficial (Selic, CDI) pra números atualizados.
              </p>
            </div>
          </div>
        </Section>
      </div>
    </AppShell>
  );
}
