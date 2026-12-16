import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader, Section } from "@/components/ui-extra/Section";
import { Stat } from "@/components/ui-extra/Stat";
import { useFinance, monthSummary } from "@/lib/finance/store";
import { MONTHS } from "@/lib/finance/types";
import { formatBRL } from "@/lib/finance/format";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Settings, Sparkles, TrendingUp } from "lucide-react";
import { ProjecaoAnual } from "@/components/finance/ProjecaoAnual";
import { projetar12Meses } from "@/lib/finance/calculations";

export const Route = createFileRoute("/ano")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Relatório anual · FocoFinanceiro" },
      { property: "og:description", content: "Visão consolidada do ano: entradas, saídas, saldo, dívidas e contribuições." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Relatório anual · FocoFinanceiro" },
      {
        name: "description",
        content: "Visão consolidada do ano: entradas, saídas, saldo, dívidas e contribuições.",
      },
    ],
  }),
  component: DashboardPage,
});

const CHART_COLORS = ["#2563EB", "#10B981", "#F59E0B", "#64748B", "#EF4444", "#8B5CF6"];

function DashboardPage() {
  const { state } = useFinance();

  const rows = MONTHS.map((m) => {
    const s = monthSummary(state, m.key);
    return {
      mes: m.short,
      mesKey: m.key,
      mesLabel: m.label,
      entradaEst: s.entradaEstimada,
      entradaReal: s.entradaReal,
      saidaEst: s.saidaEstimadaTotal,
      saidaReal: s.saidaRealTotal,
      saldoReal: s.saldoReal,
      dividas: s.dividasPagas,
      contrib: s.contribFeitas,
    };
  });

  const totalEntrada = rows.reduce((a, b) => a + b.entradaReal, 0);
  const totalSaida = rows.reduce((a, b) => a + b.saidaReal, 0);
  const totalSaldo = totalEntrada - totalSaida;
  const totalDividas = rows.reduce((a, b) => a + b.dividas, 0);
  const totalContrib = rows.reduce((a, b) => a + b.contrib, 0);

  // Considera apenas meses com dados reais apurados (ignora meses zerados/futuros)
  const mesesComMovimento = rows.filter((r) => r.entradaReal > 0 || r.saidaReal > 0);
  const qtdMesesReais = mesesComMovimento.length;

  const mediaEntradaReal = qtdMesesReais > 0 ? totalEntrada / qtdMesesReais : 0;
  const mediaSaidaReal = qtdMesesReais > 0 ? totalSaida / qtdMesesReais : 0;

  const melhorMes = mesesComMovimento.length > 0
    ? [...mesesComMovimento].sort((a, b) => b.saldoReal - a.saldoReal)[0]
    : null;
  const piorMes = mesesComMovimento.length > 0
    ? [...mesesComMovimento].sort((a, b) => a.saldoReal - b.saldoReal)[0]
    : null;

  const catTotals = new Map<string, number>();
  for (const m of MONTHS) {
    for (const t of state.meses[m.key].transactions) {
      if (t.tipo === "saida") {
        catTotals.set(t.categoriaId, (catTotals.get(t.categoriaId) || 0) + t.valor);
      }
    }
  }
  const pieData = Array.from(catTotals.entries())
    .map(([id, valor]) => ({
      name: state.categorias.find((c) => c.id === id)?.nome || "—",
      value: valor,
    }))
    .filter((d) => d.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  return (
    <AppShell>
      <PageHeader
        eyebrow={`Ano ${state.ano}`}
        title="Relatório anual"
        description="Resumo consolidado do ano. Clique em um mês pra abrir os detalhes."
        action={
          <Link
            to="/configuracoes"
            className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            <Settings className="size-4" /> Configurações
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Entradas no ano"
          value={totalEntrada}
          tone="primary"
          hint={qtdMesesReais > 0 ? `Média de ${formatBRL(mediaEntradaReal)}/mês (${qtdMesesReais} ${qtdMesesReais === 1 ? "mês apurado" : "meses apurados"})` : "Sem movimentação"}
        />
        <Stat
          label="Saídas no ano"
          value={totalSaida}
          hint={qtdMesesReais > 0 ? `Média de ${formatBRL(mediaSaidaReal)}/mês` : "Sem movimentação"}
        />
        <Stat
          label="Saldo líquido"
          value={totalSaldo}
          tone={totalSaldo >= 0 ? "positive" : "negative"}
          hint={
            melhorMes && piorMes
              ? `Melhor: ${melhorMes.mes} (${formatBRL(melhorMes.saldoReal)}) · Pior: ${piorMes.mes} (${formatBRL(piorMes.saldoReal)})`
              : undefined
          }
        />
        <Stat label="Contribuições" value={totalContrib} tone="positive" />
      </div>

      <Section
        title="Projeção dos próximos 12 meses"
        description="Onde seu saldo tende a chegar mantendo o ritmo atual."
        className="mt-6"
        action={
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="size-3" /> forecast
          </span>
        }
      >
        <ProjecaoAnual resultado={projetar12Meses(state)} />
      </Section>

      <Section
        title="Quer uma leitura em texto desses números?"
        description="O Consultor IA já conhece seu ano inteiro — pergunta e ele te explica em linguagem simples."
        className="mt-6"
      >
        <Link
          to="/coach"
          className="group flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/[0.04] p-4 transition-colors hover:bg-primary/[0.07]"
        >
          <span className="flex items-center gap-2.5 text-sm font-medium text-foreground">
            <Sparkles className="size-4 text-primary" /> Abrir Consultor IA
          </span>
          <ArrowRight className="size-4 text-primary transition-transform group-hover:translate-x-0.5" />
        </Link>
      </Section>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Entradas vs Saídas" description="Comparação mensal (valor real)." className="lg:col-span-2">
          <div className="h-72 w-full">
            <ResponsiveContainer>
              <BarChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="mes" stroke="var(--color-muted-foreground)" fontSize={11} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v: number) => formatBRL(v)}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="entradaReal" name="Entradas" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Bar dataKey="saidaReal" name="Saídas" fill="#64748B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title="Saldo mensal" description="Real (linha azul).">
          <div className="h-72 w-full">
            <ResponsiveContainer>
              <LineChart data={rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="mes" stroke="var(--color-muted-foreground)" fontSize={11} />
                <YAxis stroke="var(--color-muted-foreground)" fontSize={11} />
                <Tooltip
                  contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v: number) => formatBRL(v)}
                />
                <Line type="monotone" dataKey="saldoReal" stroke="#2563EB" strokeWidth={2} dot={{ r: 3, fill: "#2563EB" }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Section>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Section title="Visão por mês" className="lg:col-span-3">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                  <th className="pb-2 pr-3 font-medium">Mês</th>
                  <th className="pb-2 pr-3 text-right font-medium">Entradas</th>
                  <th className="pb-2 pr-3 text-right font-medium">Saídas</th>
                  <th className="pb-2 pr-3 text-right font-medium">Saldo</th>
                  <th className="pb-2 text-right font-medium">Dívidas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.mesKey} className="hover:bg-surface">
                    <td className="py-2.5 pr-3">
                      <Link to="/mes/$mes" params={{ mes: r.mesKey }} className="group inline-flex items-center gap-1.5 text-foreground hover:text-primary">
                        {r.mesLabel}
                        <ArrowRight className="size-3.5 -translate-x-0.5 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
                      </Link>
                    </td>
                    <td className="num py-2.5 pr-3 text-right">{formatBRL(r.entradaReal)}</td>
                    <td className="num py-2.5 pr-3 text-right">{formatBRL(r.saidaReal)}</td>
                    <td className={"num py-2.5 pr-3 text-right font-medium " + (r.saldoReal >= 0 ? "text-[color:var(--color-success)]" : "text-destructive")}>
                      {formatBRL(r.saldoReal)}
                    </td>
                    <td className="num py-2.5 text-right">{formatBRL(r.dividas)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border">
                  <td className="pt-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">Total</td>
                  <td className="num pt-3 text-right font-semibold">{formatBRL(totalEntrada)}</td>
                  <td className="num pt-3 text-right font-semibold">{formatBRL(totalSaida)}</td>
                  <td className={"num pt-3 text-right font-semibold " + (totalSaldo >= 0 ? "text-[color:var(--color-success)]" : "text-destructive")}>
                    {formatBRL(totalSaldo)}
                  </td>
                  <td className="num pt-3 text-right font-semibold">{formatBRL(totalDividas)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Section>

        <Section title="Top categorias de gasto" description="Onde seu dinheiro foi este ano." className="lg:col-span-2">
          {pieData.length === 0 ? (
            <div className="grid h-64 place-items-center text-sm text-muted-foreground">
              Adicione movimentações para ver a distribuição.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer>
                <PieChart>
                  <Tooltip
                    contentStyle={{ background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12 }}
                    formatter={(v: number) => formatBRL(v)}
                  />
                  <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={2}>
                    {pieData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: 11 }} layout="vertical" align="right" verticalAlign="middle" />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Section>
      </div>
    </AppShell>
  );
}
