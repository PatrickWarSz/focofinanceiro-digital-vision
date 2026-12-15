import { createFileRoute, redirect } from "@tanstack/react-router";
import { MONTHS } from "@/lib/finance/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Seu mês financeiro · FocoFinanceiro" },
      { name: "description", content: "Abra seu controle financeiro mensal para planejar receitas e acompanhar despesas." },
      { property: "og:title", content: "Seu mês financeiro · FocoFinanceiro" },
      { property: "og:description", content: "Planeje receitas e acompanhe despesas no FocoFinanceiro." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  beforeLoad: () => {
    const mesAtual = MONTHS[new Date().getMonth()].key;
    throw redirect({ to: "/mes/$mes", params: { mes: mesAtual } });
  },
});
