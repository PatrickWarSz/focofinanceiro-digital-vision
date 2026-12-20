import { createFileRoute, Link } from "@tanstack/react-router";
import { type ComponentType } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui-extra/Section";
import {
  CalendarCheck,
  Target,
  Snowflake,
  Settings,
  ChevronRight,
  Scale,
  CreditCard,
  Tags,
  Sparkles,
} from "lucide-react";


export const Route = createFileRoute("/mais")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Mais · FocoFinanceiro" },
      { property: "og:description", content: "Todos os módulos do FocoFinanceiro em um só lugar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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
  { to: "/cartoes", icon: CreditCard, title: "Cartões e faturas", description: "Seus cartões e faturas por mês." },
  { to: "/categorias", icon: Tags, title: "Categorias", description: "Organização de entradas e gastos." },
  { to: "/assistente", icon: Sparkles, title: "Assistente", description: "Conecte seu assistente e veja o que ele fez." },
  { to: "/calendario", icon: CalendarCheck, title: "Calendário", description: "Contas e vencimentos do mês." },
  { to: "/metas", icon: Target, title: "Metas", description: "Objetivos e aportes mensais." },
  { to: "/dividas", icon: Snowflake, title: "Bola de Neve", description: "Estratégia de quitação de dívidas." },
  { to: "/painel-decisao", icon: Scale, title: "Painel de Decisão", description: "Dívida vs. necessidade vs. desejo — o que priorizar quando o dinheiro não dá pra tudo." },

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
        description="Assinatura, integrações e backup dos dados."
      />
    </AppShell>
  );
}
