import { Link, useLocation } from "@tanstack/react-router";
import {
  CalendarCheck,
  Settings,
  Wallet,
  Repeat,
  Target,
  Moon,
  Sun,
  Snowflake,
  Sparkles,
  Home,
  BarChart3,
  Calendar,
  ShieldCheck,
  Rocket,
  LayoutGrid,
  Wand2,
} from "lucide-react";

import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONTHS } from "@/lib/finance/types";
import { useDarkMode } from "@/hooks/useDarkMode";
import { UserMenu } from "@/components/layout/UserMenu";
import { SyncStatusBadge } from "@/components/offline/SyncStatusBadge";

function NavLink({
  to,
  icon: Icon,
  children,
  exact,
}: {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  children: ReactNode;
  exact?: boolean;
}) {
  const { pathname } = useLocation();
  const active = exact ? pathname === to : pathname === to || pathname.startsWith(to + "/");
  return (
    <Link
      to={to}
      className={cn(
        "group flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
        active
          ? "bg-sidebar-accent text-sidebar-primary font-medium"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{children}</span>
    </Link>
  );
}

function GroupLabel({ children }: { children: ReactNode }) {
  return (
    <div className="mt-5 mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70">
      {children}
    </div>
  );
}

function MobileTopBar({ dark, toggle }: { dark: boolean; toggle: () => void }) {
  const mesAtual = MONTHS[new Date().getMonth()].key;
  return (
    <header
      className="sticky top-0 z-30 flex items-center justify-between border-b border-sidebar-border bg-sidebar/95 px-4 py-3 backdrop-blur md:hidden"
      style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
    >
      <Link to="/mes/$mes" params={{ mes: mesAtual }} className="flex items-center gap-2">
        <div className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
          <Wallet className="size-4" />
        </div>
        <div className="text-sm font-semibold tracking-tight">FocoFinanceiro</div>
      </Link>
      <div className="flex items-center gap-1">
        <SyncStatusBadge className="mr-1" />
        <button
          onClick={toggle}
          aria-label="Alternar tema"
          className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
        >
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <UserMenu compact />
      </div>
    </header>
  );
}

function MobileBottomNav() {
  const { pathname } = useLocation();
  const mesAtual = MONTHS[new Date().getMonth()].key;
  const items = [
    { to: "/mes/$mes", params: { mes: mesAtual }, icon: Home, label: "Mês", match: "/mes" },
    { to: "/metas", icon: Target, label: "Metas" },
    { to: "/coach", icon: Sparkles, label: "Coach" },
    { to: "/ano", icon: BarChart3, label: "Ano" },
    { to: "/mais", icon: LayoutGrid, label: "Mais" },
  ] as const;
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex items-stretch justify-around border-t border-sidebar-border bg-sidebar/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "max(0.25rem, env(safe-area-inset-bottom))" }}
    >
      {items.map((it) => {
        const match = "match" in it ? it.match : it.to;
        const active = pathname === match || pathname.startsWith(match + "/");
        const Icon = it.icon;
        const isCoach = it.to === "/coach";
        const linkProps = "params" in it ? { to: it.to, params: it.params } : { to: it.to };
        return (
          <Link
            key={it.label}
            {...(linkProps as { to: string; params?: Record<string, string> })}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors",
              active ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className={cn("size-5", isCoach && !active && "text-primary")} />
            <span>{it.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { dark, toggle } = useDarkMode();
  const mesAtual = MONTHS[new Date().getMonth()].key;

  return (
    <div className="min-h-screen bg-surface">
      <MobileTopBar dark={dark} toggle={toggle} />
      <div className="mx-auto flex max-w-[1400px]">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-5 md:flex">
          <Link
            to="/mes/$mes"
            params={{ mes: mesAtual }}
            className="flex items-center gap-2.5 px-2 pb-4"
          >
            <div className="grid size-9 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
              <Wallet className="size-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-sm font-semibold tracking-tight">
                Foco Financeiro
              </div>
              <div className="truncate font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                &gt; controle pessoal &lt;
              </div>
            </div>
          </Link>

          <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto pr-1">
            <GroupLabel>Principal</GroupLabel>
            <Link
              to="/mes/$mes"
              params={{ mes: mesAtual }}
              className={cn(
                "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
                "text-foreground hover:bg-sidebar-accent/60",
              )}
            >
              <Home className="size-4 shrink-0" />
              <span className="truncate">
                Início <span className="ml-1 text-[10px] text-muted-foreground">(mês atual)</span>
              </span>
            </Link>
            <Link
              to="/coach"
              className={cn(
                "group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-all",
                "bg-gradient-to-r from-primary/10 via-primary/5 to-transparent text-foreground hover:from-primary/15 hover:via-primary/8",
              )}
            >
              <Sparkles className="size-4 shrink-0 text-primary" />
              <span className="font-medium">Coach IA</span>
              <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-primary">
                novo
              </span>
            </Link>
            <Link
              to="/planejador"
              className={cn(
                "group relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-all",
                "bg-gradient-to-r from-primary/10 via-primary/5 to-transparent text-foreground hover:from-primary/15 hover:via-primary/8",
              )}
            >
              <Wand2 className="size-4 shrink-0 text-primary" />
              <span className="font-medium">Consultor IA</span>
              <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-primary">
                novo
              </span>
            </Link>

            <NavLink to="/calendario" icon={CalendarCheck}>
              Calendário
            </NavLink>
            <NavLink to="/ano" icon={BarChart3}>
              Relatório anual
            </NavLink>

            <GroupLabel>Planejamento</GroupLabel>
            <NavLink to="/metas" icon={Target}>
              Metas
            </NavLink>
            <NavLink to="/recorrencias" icon={Repeat}>
              Recorrências
            </NavLink>
            <NavLink to="/dividas" icon={Snowflake}>
              Bola de Neve
            </NavLink>
            <NavLink to="/reserva" icon={ShieldCheck}>
              Reserva de emergência
            </NavLink>
            <NavLink to="/independencia" icon={Rocket}>
              Independência financeira
            </NavLink>

            <GroupLabel>Sistema</GroupLabel>
            <NavLink to="/configuracoes" icon={Settings}>
              Configurações
            </NavLink>

            <div className="mt-6 rounded-md border border-dashed border-border/70 bg-surface/60 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Calendar className="size-3" /> Navegar mês
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Use o seletor no topo da tela do mês pra pular entre{" "}
                <strong className="text-foreground">janeiro</strong> e{" "}
                <strong className="text-foreground">dezembro</strong>.
              </p>
            </div>
          </nav>

          <div className="mt-4 flex items-center justify-between px-2 pt-4">
            <span className="text-[10px] text-muted-foreground">v1 · sincronizado</span>
            <span className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground/70">
              by <span className="font-semibold text-foreground/70">&gt;VEXO&lt;</span>
            </span>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 hidden h-14 items-center justify-end gap-1.5 border-b border-border bg-background/80 px-6 backdrop-blur md:flex">
            <SyncStatusBadge className="mr-auto" />
            <button
              onClick={toggle}
              aria-label="Alternar tema"
              className="grid size-9 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              title={dark ? "Modo claro" : "Modo escuro"}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <UserMenu />
          </header>
          <main className="min-w-0 flex-1 px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-10">
            {children}
          </main>
        </div>
      </div>
      <MobileBottomNav />
    </div>
  );
}
