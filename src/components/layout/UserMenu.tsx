import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { prepareFinanceAuthRedirect, supabase } from "@/lib/supabase";
import { sairDoFinanceiro } from "@/lib/finance/sair";

type UserInfo = { email: string; name: string; initial: string };

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const [user, setUser] = useState<UserInfo | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const load = async () => {
      const { data, error } = await supabase!.auth.getUser();
      const u = data.user;
      if (error || !u) {
        // Sessão local existia mas a conta não existe mais no servidor —
        // força saída em vez de só esconder o menu. O AuthGuard escuta
        // SIGNED_OUT e redireciona pro login.
        if (alive) setUser(null);
        await supabase!.auth.signOut({ scope: "local" });
        return;
      }
      if (!alive) return;
      const meta = (u.user_metadata ?? {}) as Record<string, string>;
      const name =
        meta.full_name || meta.name || (u.email ? u.email.split("@")[0] : "Usuário");
      setUser({
        email: u.email ?? "",
        name,
        initial: (name[0] ?? "U").toUpperCase(),
      });
    };
    load();
    const { data: sub } = supabase.auth.onAuthStateChange(() => load());
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (!supabase || !user) return null;

  const handleLogout = async () => {
    // Envia o que estiver pendente, encerra a sessão e apaga os dados deste aparelho.
    if ((await sairDoFinanceiro()) === "cancelado") return;
    const hub =
      (import.meta.env.VITE_AUTH_HUB_URL as string | undefined) ??
      "https://auth.vexodev.com.br";
    prepareFinanceAuthRedirect();
    window.location.href = `${hub}?app=financeiro&redirect=${encodeURIComponent(
      window.location.origin,
    )}`;
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-sidebar-accent"
          aria-label="Menu do usuário"
        >
          <div className="grid size-7 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
            {user.initial}
          </div>
          {!compact && (
            <span className="hidden max-w-[110px] truncate text-xs font-medium text-foreground sm:inline">
              {user.name}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <div className="font-semibold">{user.name}</div>
          {user.email && (
            <div className="truncate text-xs font-normal text-muted-foreground">
              {user.email}
            </div>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleLogout}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="mr-2 h-4 w-4" />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
