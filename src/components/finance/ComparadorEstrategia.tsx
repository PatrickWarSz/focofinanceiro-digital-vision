import { useMemo, useState } from "react";
import { Section } from "@/components/ui-extra/Section";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { simularEstrategia } from "@/lib/finance/calculations";
import { formatBRL } from "@/lib/finance/format";
import { parcelaOf, type SnowballDebt } from "@/lib/finance/types";
import { Scale, Snowflake, TrendingDown } from "lucide-react";

/**
 * Compara lado a lado a estratégia Bola de Neve (menor valor primeiro,
 * ganha ritmo e motivação) com Avalanche (maior juros primeiro, economiza
 * mais dinheiro) — sem forçar a trocar de método, só mostrando a diferença.
 * Inspirado no comparador do Undebt.it.
 */
export function ComparadorEstrategia({ debts }: { debts: SnowballDebt[] }) {
  const emAberto = useMemo(() => debts.filter((d) => d.valorAtual > 0), [debts]);
  const somaMinimos = useMemo(
    () => emAberto.reduce((a, d) => a + parcelaOf(d), 0),
    [emAberto],
  );
  const [aporteInput, setAporteInput] = useState(somaMinimos > 0 ? somaMinimos.toFixed(2).replace(".", ",") : "");
  const aporte = parseFloat(aporteInput.replace(",", ".")) || 0;

  const temJuros = emAberto.some((d) => d.taxaJurosMensal);

  const snowball = useMemo(
    () => (aporte > 0 ? simularEstrategia(emAberto, aporte, "snowball") : null),
    [emAberto, aporte],
  );
  const avalanche = useMemo(
    () => (aporte > 0 ? simularEstrategia(emAberto, aporte, "avalanche") : null),
    [emAberto, aporte],
  );

  if (emAberto.length < 2) return null;

  const diffMeses = snowball && avalanche ? snowball.meses - avalanche.meses : 0;
  const diffJuros = snowball && avalanche ? snowball.jurosTotalPago - avalanche.jurosTotalPago : 0;

  return (
    <Section
      title="Comparar estratégia de quitação"
      description="Bola de Neve (menor valor primeiro) prioriza motivação. Avalanche (maior juros primeiro) economiza mais dinheiro. Veja a diferença com o que você consegue pagar por mês."
      className="mt-6"
    >
      <div className="mb-4 max-w-xs">
        <Label className="mb-1.5 block text-xs">Quanto você consegue pagar de dívidas por mês?</Label>
        <Input
          value={aporteInput}
          onChange={(e) => setAporteInput(e.target.value)}
          placeholder="0,00"
          className="num"
          inputMode="decimal"
        />
      </div>

      {!temJuros && (
        <div className="mb-4 rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
          Nenhuma dívida tem a taxa de juros preenchida ainda — o comparador fica mais útil quando
          você adiciona os juros de cada uma em "Detalhes". Sem isso, as duas estratégias tendem a
          dar resultado parecido.
        </div>
      )}

      {snowball && avalanche && aporte > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-primary/30 bg-primary/[0.03] p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
              <Snowflake className="size-3.5" /> Bola de Neve (atual)
            </div>
            <div className="text-2xl font-semibold">{snowball.meses} meses</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Juros pagos no total: <span className="num">{formatBRL(snowball.jurosTotalPago)}</span>
            </div>
          </div>
          <div className="rounded-md border border-border bg-card p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <TrendingDown className="size-3.5" /> Avalanche (por juros)
            </div>
            <div className="text-2xl font-semibold">{avalanche.meses} meses</div>
            <div className="mt-1 text-xs text-muted-foreground">
              Juros pagos no total: <span className="num">{formatBRL(avalanche.jurosTotalPago)}</span>
            </div>
          </div>
        </div>
      )}

      {snowball && avalanche && aporte > 0 && (diffMeses !== 0 || Math.abs(diffJuros) > 1) && (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-border bg-surface p-3 text-xs">
          <Scale className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span>
            Se você seguisse a ordem por juros (avalanche) em vez da Bola de Neve,
            {diffMeses > 0 ? ` quitaria tudo ${diffMeses} ${diffMeses === 1 ? "mês" : "meses"} mais rápido` : ""}
            {diffMeses > 0 && diffJuros > 1 ? " e" : ""}
            {diffJuros > 1 ? ` economizaria ${formatBRL(diffJuros)} em juros` : ""}
            {diffMeses <= 0 && diffJuros <= 1 ? " o resultado fica bem parecido no seu caso" : ""}.
            A Bola de Neve continua sendo uma escolha válida — ela prioriza motivação e ritmo, não
            só o número.
          </span>
        </div>
      )}
    </Section>
  );
}
