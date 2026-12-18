import { useEffect, useState, type ReactNode } from "react";
import { Loader2, Sparkles, AlertTriangle } from "lucide-react";
import { completeFinanceAuthHandoff, prepareFinanceAuthRedirect, supabase } from "@/lib/supabase";
import { getMyWorkspaceInfo, createFinanceiroCheckout } from "@/lib/finance/api";
import { sairDoFinanceiro } from "@/lib/finance/sair";
import { CHAVE_ACESSO_LIBERADO, limparDadosLocaisDoNavegador } from "@/lib/local-data";
import { Button } from "@/components/ui/button";

const AUTH_HUB_URL =
  (import.meta.env.VITE_AUTH_HUB_URL as string | undefined) ?? "https://auth.vexodev.com.br";

async function redirectToLogin() {
  // Sessão caiu ou saída concluída: nada de dado financeiro fica para a próxima pessoa
  // deste aparelho. A fila de envio é mantida aqui para não perder lançamento offline
  // (no "Sair" normal a fila já foi tratada antes, em sairDoFinanceiro).
  try {
    await limparDadosLocaisDoNavegador({ manterFilaPendente: true });
  } catch {
    /* limpeza é melhor esforço: o redirecionamento não pode travar */
  }
  prepareFinanceAuthRedirect();
  window.location.href = `${AUTH_HUB_URL}?app=financeiro&redirect=${encodeURIComponent(
    window.location.origin,
  )}`;
}

async function signOutFinanceiroOnly() {
  await supabase?.auth.signOut({ scope: "local" });
}

type GuardState = "checking" | "no-module" | "expired" | "ok" | "error";

// Último acesso validado neste aparelho. Sem internet não dá pra consultar a
// assinatura — e travar o app justamente offline seria o pior dos mundos.
const ACCESS_CACHE_KEY = CHAVE_ACESSO_LIBERADO;

function marcarAcessoLiberado() {
  try {
    localStorage.setItem(ACCESS_CACHE_KEY, String(Date.now()));
  } catch {
    /* noop */
  }
}

function tinhaAcessoLiberado(): boolean {
  try {
    return !!localStorage.getItem(ACCESS_CACHE_KEY);
  } catch {
    return false;
  }
}

function FullScreenLoader() {
  return (
    <div className="grid min-h-screen place-items-center bg-background">
      <Loader2 className="size-6 animate-spin text-muted-foreground" />
    </div>
  );
}

/**
 * Kill Switch de verdade: assinatura venceu (trial ou pagamento em atraso).
 * Só permite regularizar o pagamento aqui — nenhuma rota do app é acessível
 * até o `data_vencimento` avançar (o que acontece via asaas-webhook).
 */
function PaywallScreen({ workspaceId }: { workspaceId: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCheckout = async () => {
    setLoading(true);
    setError(null);
    try {
      const invoiceUrl = await createFinanceiroCheckout(workspaceId);
      window.location.href = invoiceUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gerar cobrança.");
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    if ((await sairDoFinanceiro()) === "cancelado") return;
    void redirectToLogin();
  };

  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-amber-100 text-amber-700">
          <AlertTriangle className="size-6" />
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Sua assinatura precisa ser regularizada
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          O período de teste ou o pagamento do FocoFinanceiro está pendente. Assine por{" "}
          <strong className="text-foreground">R$ 19,90/mês</strong> pra continuar usando.
        </p>
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        <div className="mt-6 flex flex-col gap-2">
          <button
            onClick={handleCheckout}
            disabled={loading}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60"
          >
            {loading ? "Gerando cobrança..." : "Assinar agora"}
          </button>
          <button
            onClick={handleLogout}
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Sair
          </button>
        </div>
      </div>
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
    if ((await sairDoFinanceiro()) === "cancelado") return;
    void redirectToLogin();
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
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setErrorMessage("Não foi possível conectar ao serviço de acesso. Tente novamente em alguns instantes.");
      setState("error");
      return;
    }

    let cancelled = false;

    async function check(client: NonNullable<typeof supabase>) {
      const completedHandoff = completeFinanceAuthHandoff();
      if (completedHandoff) {
        await client.auth.initialize();
      }

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        redirectToLogin();
        return;
      }

      // getSession() só lê o token local — não garante que o usuário ainda
      // existe no Supabase. getUser() revalida contra o servidor a cada
      // checagem, então uma conta apagada/revogada é barrada aqui, na hora,
      // em vez de só ser pega depois por uma tela que depende de RLS.
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError && !navigator.onLine && tinhaAcessoLiberado()) {
        if (!cancelled) setState("ok");
        return;
      }
      if (userError && userError.status !== 401 && userError.status !== 403) throw userError;
      if (userError || !userData.user) {
        await signOutFinanceiroOnly();
        redirectToLogin();
        return;
      }

      let info: Awaited<ReturnType<typeof getMyWorkspaceInfo>> = null;
      try {
        info = await getMyWorkspaceInfo();
      } catch {
        info = null;
      }
      if (cancelled) return;

      // Offline de verdade: sem internet, se este aparelho já foi liberado
      // antes, o app abre com os dados locais. Isso NÃO cobre "online mas
      // sem permissão" — usuário apagado ou RLS bloqueando tem que cair no
      // bloqueio abaixo, mesmo que este aparelho já tenha tido acesso um dia.
      if (!info && !navigator.onLine && tinhaAcessoLiberado()) {
        setState("ok");
        return;
      }

      if (!info) throw new Error("workspace-unavailable");
      if (!info.modulosAtivos.includes("foco_financeiro")) {
        setState("no-module");
        return;
      }

      setWorkspaceId(info.id);

      // Kill Switch: data de vencimento vencida = bloqueia, só libera pagamento.
      // Status "canceled"/"atrasado" sempre bloqueia; senão, decide pela data.
      const venceu = info.dataVencimento ? new Date(info.dataVencimento) < new Date() : true;
      if (venceu || info.statusAssinatura === "canceled") {
        setState("expired");
        return;
      }

      marcarAcessoLiberado();
      setState("ok");
    }

    void check(client).catch(() => {
      if (cancelled) return;
      setErrorMessage(navigator.onLine
        ? "Não foi possível verificar seu acesso. Tente novamente; se continuar, saia e entre novamente na sua conta VEXO."
        : "Sem conexão para verificar seu acesso. Conecte-se à internet e tente novamente.");
      setState("error");
    });

    const { data: sub } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") redirectToLogin();
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  if (state === "checking") return <FullScreenLoader />;
  if (state === "error") return <div className="grid min-h-screen place-items-center bg-background px-4">
    <div className="w-full max-w-md space-y-4 text-center">
      <h1 className="text-xl font-semibold">Não conseguimos abrir sua conta</h1>
      <p role="alert" className="text-sm text-muted-foreground">{errorMessage}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => window.location.reload()}>Tentar novamente</Button>
        <Button variant="outline" onClick={() => void signOutFinanceiroOnly().then(redirectToLogin).catch(() => setErrorMessage("Não foi possível sair. Confira sua conexão e tente novamente."))}>Entrar novamente</Button>
      </div>
    </div>
  </div>;
  if (state === "no-module") return <TrialInviteScreen />;
  if (state === "expired" && workspaceId) return <PaywallScreen workspaceId={workspaceId} />;
  return <>{children}</>;
}
