import { createFileRoute, redirect } from "@tanstack/react-router";
import { MONTHS } from "@/lib/finance/types";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    const mesAtual = MONTHS[new Date().getMonth()].key;
    throw redirect({ to: "/mes/$mes", params: { mes: mesAtual } });
  },
});
