import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { CartoesManager } from "@/components/finance/CartoesManager";

export const Route = createFileRoute("/cartoes")({
  head: () => ({ meta: [
    { title: "Cartões e faturas · FocoFinanceiro" },
    { name: "description", content: "Gerencie os cartões e as faturas iniciais por mês." },
    { property: "og:title", content: "Cartões e faturas · FocoFinanceiro" },
    { property: "og:description", content: "Gerencie os cartões e as faturas iniciais por mês." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Page,
});

function Page() {
  return <AppShell><PageHeader title="Cartões e faturas" description="Gerencie os cartões e as faturas iniciais por mês." /><CartoesManager /></AppShell>;
}
