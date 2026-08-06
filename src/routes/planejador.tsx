import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { AiPlanner } from "@/components/finance/AiPlanner";
import { MONTHS, type MonthKey } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/planejador")({
  head: () => ({
    meta: [
      { title: "Consultor IA · FocoFinanceiro" },
      {
        name: "description",
        content:
          "Conte sua situação financeira e a IA monta o planejamento do mês, preenche os gastos estimados e cria suas metas.",
      },
      { property: "og:title", content: "Consultor IA · FocoFinanceiro" },
      {
        property: "og:description",
        content:
          "Anamnese financeira: a IA monta e aplica seu planejamento mensal dentro do programa.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PlanejadorPage,
});

function PlanejadorPage() {
  const [mes, setMes] = useState<MonthKey>(MONTHS[new Date().getMonth()].key);

  return (
    <AppShell>
      <PageHeader
        title="Consultor IA"
        description="Descreva sua vida financeira. A IA monta o planejamento e preenche o programa por você."
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Aplicar no mês:</span>
        {MONTHS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMes(m.key)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
              mes === m.key
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            {m.short}
          </button>
        ))}
      </div>

      <AiPlanner mes={mes} />
    </AppShell>
  );
}
