import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatBRL } from "@/lib/finance/format";
import { aporteMensalNecessario } from "@/lib/finance/calculations";
import { addMonthsClamped, hojeISO, mesesAteData } from "@/lib/finance/monthMap";
import { Sparkles } from "lucide-react";

interface PrazoMetaInputProps {
  alvo: number;
  guardado: number;
  /** Prazo atual em ISO (yyyy-mm-dd), controlado pelo componente pai. */
  prazo?: string;
  onPrazoChange: (prazoISO: string | undefined) => void;
  /** Chamado quando o usuário aceita a contribuição mensal sugerida. */
  onAplicarSugestao: (valor: number) => void;
}

/**
 * Calculadora de "quanto guardar por mês" pra uma meta. O usuário escolhe se
 * prefere pensar em data-alvo ou em nº de meses (ex.: "daqui a 11 meses,
 * quando cai o Prime Day") — os dois caminhos levam ao mesmo lugar: uma data
 * ISO salva em `prazo` + uma sugestão de aporte mensal calculada na hora.
 */
export function PrazoMetaInput({
  alvo,
  guardado,
  prazo,
  onPrazoChange,
  onAplicarSugestao,
}: PrazoMetaInputProps) {
  const [modo, setModo] = useState<"data" | "meses">(prazo ? "data" : "meses");
  const [mesesInput, setMesesInput] = useState<number>(prazo ? mesesAteData(prazo) : 11);

  const mesesRestantes = modo === "meses" ? mesesInput : prazo ? mesesAteData(prazo) : null;
  const faltam = Math.max(0, alvo - guardado);

  const sugestao = useMemo(() => {
    if (mesesRestantes == null || alvo <= 0) return null;
    return aporteMensalNecessario(alvo, guardado, mesesRestantes);
  }, [alvo, guardado, mesesRestantes]);

  const dataProjetadaLabel = useMemo(() => {
    if (modo !== "meses" || mesesInput <= 0) return null;
    const iso = addMonthsClamped(hojeISO(), mesesInput);
    return new Date(iso + "T00:00:00").toLocaleDateString("pt-BR", {
      month: "long",
      year: "numeric",
    });
  }, [modo, mesesInput]);

  function handleModoChange(v: string) {
    if (!v) return;
    const novoModo = v as "data" | "meses";
    setModo(novoModo);
    if (novoModo === "meses") {
      onPrazoChange(mesesInput > 0 ? addMonthsClamped(hojeISO(), mesesInput) : undefined);
    }
  }

  function handleMesesChange(n: number) {
    setMesesInput(n);
    onPrazoChange(n > 0 ? addMonthsClamped(hojeISO(), n) : undefined);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs">Prazo</Label>
        <ToggleGroup
          type="single"
          value={modo}
          onValueChange={handleModoChange}
          size="sm"
          className="h-7 justify-start"
        >
          <ToggleGroupItem value="meses" className="h-7 px-2 text-[11px]">
            Nº de meses
          </ToggleGroupItem>
          <ToggleGroupItem value="data" className="h-7 px-2 text-[11px]">
            Data
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {modo === "meses" ? (
        <div>
          <Input
            type="number"
            min={1}
            step={1}
            value={mesesInput || ""}
            onChange={(e) => handleMesesChange(parseInt(e.target.value, 10) || 0)}
            placeholder="Ex.: 11"
            className="num"
          />
          {dataProjetadaLabel && (
            <p className="mt-1 text-[11px] text-muted-foreground">≈ {dataProjetadaLabel}</p>
          )}
        </div>
      ) : (
        <Input
          type="date"
          value={prazo ?? ""}
          onChange={(e) => onPrazoChange(e.target.value || undefined)}
        />
      )}

      {alvo > 0 && mesesRestantes != null && (
        <div className="rounded-md border border-dashed border-primary/40 bg-primary/5 p-2.5">
          {faltam <= 0 ? (
            <p className="text-[11px] font-medium text-[color:var(--color-success)]">
              🎉 Já guardou o suficiente pra essa meta.
            </p>
          ) : mesesRestantes <= 0 ? (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Prazo é agora — precisaria guardar {formatBRL(faltam)} de uma vez.
            </p>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-foreground">
                <Sparkles className="mr-1 inline size-3 text-primary" />
                Guarde{" "}
                <span className="num font-semibold">{formatBRL(sugestao ?? 0)}</span>
                /mês pra bater em {mesesRestantes} {mesesRestantes === 1 ? "mês" : "meses"}.
              </p>
              <button
                type="button"
                onClick={() => onAplicarSugestao(Math.round((sugestao ?? 0) * 100) / 100)}
                className="shrink-0 rounded border border-primary/50 px-2 py-1 text-[10px] font-medium text-primary hover:bg-primary/10"
              >
                Usar valor
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
