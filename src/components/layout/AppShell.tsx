import { Link, useLocation } from "@tanstack/react-router";
import {
  LayoutDashboard,
  CalendarDays,
  CalendarCheck,
  Settings,
  Wallet,
  Repeat,
  Target,
  Moon,
  Sun,
  Snowflake,
  Sparkles,
} from "lucide-react";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MONTHS } from "@/lib/finance/types";
import { useDarkMode } from "@/hooks/useDarkMode";
import { Onboarding } from "@/components/finance/Onboarding";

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

export function AppShell({ children }: { children: ReactNode }) {
  const { dark, toggle } = useDarkMode();
  return (
    <div className="min-h-screen bg-surface">
      <div className="mx-auto flex max-w-[1400px]">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-5 md:flex">
          <div className="flex items-center justify-between px-2 pb-5">
            <Link to="/" className="flex items-center gap-2">
              <div className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
                <Wallet className="size-4" />
              </div>
              <div className="leading-tight">
                <div className="text-sm font-semibold tracking-tight">FocoFinanceiro</div>
                <div className="font-mono text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  controle &gt; pessoal
                </div>
              </div>
            </Link>
            <button
              onClick={toggle}
              aria-label="Alternar tema"
              className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              title={dark ? "Modo claro" : "Modo escuro"}
            >
              {dark ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
            </button>
          </div>

          <nav className="flex flex-col gap-0.5">
            <NavLink to="/" icon={LayoutDashboard} exact>
              Relatório anual
            </NavLink>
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
            <NavLink to="/calendario" icon={CalendarCheck}>
              Calendário
            </NavLink>
            <NavLink to="/metas" icon={Target}>
              Metas
            </NavLink>
            <NavLink to="/dividas" icon={Snowflake}>
              Bola de Neve
            </NavLink>
            <NavLink to="/recorrencias" icon={Repeat}>
              Recorrências
            </NavLink>
            <NavLink to="/configuracoes" icon={Settings}>
              Configurações
            </NavLink>
          </nav>

          <div className="mt-6 px-2 pb-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Meses
          </div>
          <nav className="flex flex-col gap-0.5 overflow-y-auto pb-4">
            {MONTHS.map((m) => (
              <NavLink key={m.key} to={`/mes/${m.key}`} icon={CalendarDays}>
                {m.label}
              </NavLink>
            ))}
          </nav>

          <div className="mt-auto px-2 pt-4 text-[10px] text-muted-foreground">
            v1 · localStorage
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
      <Onboarding />
    </div>
  );
}
