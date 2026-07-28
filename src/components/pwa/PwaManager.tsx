import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, X } from "lucide-react";

import {
  registerServiceWorker,
  activateWaitingServiceWorker,
} from "@/lib/pwa/registerServiceWorker";

const IOS_HINT_DISMISSED_KEY = "focofinanceiro:ios-install-hint:v1";

// Chrome/Edge/Android expõem esse evento; ainda não faz parte do lib.dom padrão do TS.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isIosDevice(): boolean {
  if (typeof window === "undefined") return false;
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

/**
 * Monta o SW, oferece atualização quando há versão nova, e mostra o CTA de
 * instalação nativo (Android/desktop) ou a dica manual (iOS Safari, que não
 * suporta beforeinstallprompt). Renderiza apenas overlays flutuantes — nunca
 * bloqueia a árvore de UI principal.
 */
export function PwaManager() {
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    registerServiceWorker(() => {
      toast("Nova versão do FocoFinanceiro disponível", {
        duration: Infinity,
        action: {
          label: "Atualizar",
          onClick: () => activateWaitingServiceWorker(),
        },
      });
    });

    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    }
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);

    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (
        isIosDevice() &&
        !isStandalone() &&
        !window.localStorage.getItem(IOS_HINT_DISMISSED_KEY)
      ) {
        hintTimer = setTimeout(() => setShowIosHint(true), 2500);
      }
    } catch {
      // localStorage indisponível (modo privado restrito) — sem dica, sem quebra.
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      if (hintTimer) clearTimeout(hintTimer);
    };
  }, []);

  async function handleInstallClick() {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    await installPromptEvent.userChoice;
    setInstallPromptEvent(null);
  }

  function dismissIosHint() {
    setShowIosHint(false);
    try {
      window.localStorage.setItem(IOS_HINT_DISMISSED_KEY, "1");
    } catch {
      // sem persistência disponível — tudo bem, a dica só reaparece na sessão seguinte.
    }
  }

  return (
    <>
      {installPromptEvent && (
        <button
          onClick={handleInstallClick}
          style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
          className="fixed right-4 z-50 flex items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-lg shadow-primary/30 transition-transform active:scale-95 md:hidden"
        >
          <Download className="size-4" />
          Instalar app
        </button>
      )}

      {showIosHint && (
        <div
          style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
          className="fixed inset-x-4 z-50 rounded-xl border border-border bg-card p-4 shadow-xl md:hidden"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-foreground">
                Instale o FocoFinanceiro
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Toque em <strong className="text-foreground">Compartilhar</strong> e depois em{" "}
                <strong className="text-foreground">Adicionar à Tela de Início</strong>.
              </p>
            </div>
            <button
              onClick={dismissIosHint}
              aria-label="Dispensar"
              className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
