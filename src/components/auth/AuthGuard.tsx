import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { getMyWorkspaceInfo } from "@/lib/finance/api";

const AUTH_HUB_URL =
  (import.meta.env.VITE_AUTH_HUB_URL as string | undefined) ?? "https://auth.vexodev.com.br";

function redirectToLogin() {
  window.location.href = `${AUTH_HUB_URL}?app=financeiro&redirect=${encodeURIComponent(
    window.location.origin,
  )}`;
}

type GuardState = "checking" | "no-module" | "ok";

function FullScreenLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

/**
 * Tela pra quem está logado (dono ou funcionário de outro app VEXO) mas
 * ainda não tem o módulo Foco Financeiro contratado. Nunca redireciona
 * automaticamente daqui — isso é o que causava o loop de redirect.
 */
function TrialInviteScreen() {
  const handleLogout = async () => {
    await supabase?.auth.signOut();
    redirectToLogin();
  };

  const handleRetry = () => window.location.reload();

  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Conheça o FocoFinanceiro
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sua conta VEXO ainda não tem o módulo de finanças pessoais ativo. Teste grátis por 15
          dias, sem cartão de crédito.
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <button
            onClick={handleRetry}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Já assinei, tentar de novo
          </button>
          <button
            onClick={handleLogout}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Criar minha conta / Sair
          </button>
        </div>
      </div>
    </div>
  );
}

export function AuthGuard({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GuardState>("checking");

  useEffect(() => {
    if (!supabase) {
      // Sem Supabase configurado não tem como validar nada — falha visível,
      // não uma tela em branco.
      console.error("[AuthGuard] Supabase não configurado.");
      return;
    }

    let cancelled = false;

    async function check() {
      const { data } = await supabase!.auth.getSession();
      if (!data.session) {
        redirectToLogin();
        return;
      }

      const info = await getMyWorkspaceInfo();
      if (cancelled) return;

      if (!info || !info.modulosAtivos.includes("foco_financeiro")) {
        setState("no-module");
        return;
      }

      setState("ok");
    }

    check();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") redirectToLogin();
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (state === "checking") return <FullScreenLoader />;
  if (state === "no-module") return <TrialInviteScreen />;
  return <>{children}</>;
}
