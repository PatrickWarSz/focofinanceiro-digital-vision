import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import { CategoriasManager } from "@/components/finance/CategoriasManager";

export const Route = createFileRoute("/categorias")({
  head: () => ({ meta: [
    { title: "Categorias · FocoFinanceiro" },
    { name: "description", content: "Organize as categorias de entradas, gastos e contribuições." },
    { property: "og:title", content: "Categorias · FocoFinanceiro" },
    { property: "og:description", content: "Organize as categorias de entradas, gastos e contribuições." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Page,
});

function Page() {
  return <AppShell><PageHeader title="Categorias" description="Organize as categorias de entradas, gastos e contribuições." /><CategoriasManager /></AppShell>;
}
