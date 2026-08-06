import { createFileRoute, Link } from "@tanstack/react-router";
import { type ComponentType } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import {
  CalendarCheck,
  Repeat,
  Snowflake,
  ShieldCheck,
  Rocket,
  Settings,
  Wand2,
  ChevronRight,
} from "lucide-react";

export const Route = createFileRoute("/mais")({
  head: () => ({
    meta: [
      { title: "Mais · FocoFinanceiro" },
      { name: "description", content: "Todos os módulos do FocoFinanceiro em um só lugar." },
    ],
  }),
  component: MaisPage,
});

const PLANEJAMENTO: {
  to: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
}[] = [
  { to: "/planejador", icon: Wand2, title: "Consultor IA", description: "Conte sua situação e a IA monta e aplica seu plano." },
  { to: "/calendario", icon: CalendarCheck, title: "Calendário", description: "Contas e vencimentos do mês." },
  { to: "/recorrencias", icon: Repeat, title: "Recorrências", description: "Lançamentos que se repetem todo mês." },
  { to: "/dividas", icon: Snowflake, title: "Bola de Neve", description: "Estratégia de quitação de dívidas." },
  { to: "/reserva", icon: ShieldCheck, title: "Reserva de emergência", description: "Quanto você já guardou pra imprevistos." },
  { to: "/independencia", icon: Rocket, title: "Independência financeira", description: "Sua trilha rumo à liberdade financeira." },
];

function ModuleCard({ to, icon: Icon, title, description }: (typeof PLANEJAMENTO)[number]) {
  return (
    <Link
      to={to}
      className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-primary/[0.03] active:scale-[0.99]"
    >
      <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-foreground">{title}</div>
        <div className="mt-0.5 text-xs leading-snug text-muted-foreground">{description}</div>
      </div>
      <ChevronRight className="mt-1.5 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function MaisPage() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Hub"
        title="Mais"
        description="Os módulos de planejamento do FocoFinanceiro, todos aqui."
      />

      <div className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
        Planejamento
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {PLANEJAMENTO.map((m) => (
          <ModuleCard key={m.to} {...m} />
        ))}
      </div>

      <div className="mb-2 mt-6 px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
        Sistema
      </div>
      <ModuleCard
        to="/configuracoes"
        icon={Settings}
        title="Configurações"
        description="Categorias, cartões, assinatura e preferências."
      />
    </AppShell>
  );
}
