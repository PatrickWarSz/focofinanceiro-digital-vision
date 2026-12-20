import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { AssistentePanel } from "@/components/finance/AssistentePanel";

export const Route = createFileRoute("/assistente")({
  head: () => ({
    meta: [
      { title: "Assistente · FocoFinanceiro" },
      { name: "description", content: "Conecte o seu assistente e veja o que ele fez no FocoFinanceiro." },
    ],
  }),
  component: AssistentePage,
});

function AssistentePage() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Assistente"
        title="Seu assistente"
        description="Ele lança seus gastos por você. Você só conversa com ele e os lançamentos aparecem aqui."
      />
      <AssistentePanel />
    </AppShell>
  );
}
