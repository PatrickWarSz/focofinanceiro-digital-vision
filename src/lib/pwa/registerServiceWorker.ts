// Registro do Service Worker do FocoFinanceiro.
//
// Filosofia: nunca trocar o app debaixo do usuário sem avisar. Uma nova
// versão fica "esperando" até o usuário confirmar (toast "Atualizar"),
// evitando telas brancas por chunk JS desatualizado no meio de uma sessão.

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1h

export function registerServiceWorker(onUpdateAvailable: () => void): void {
  if (typeof window === "undefined") return;
  if (!("serviceWorker" in navigator)) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        setInterval(() => {
          registration.update().catch(() => {
            // Falha silenciosa: checagem de update não deve gerar ruído pro usuário.
          });
        }, UPDATE_CHECK_INTERVAL_MS);

        registration.addEventListener("updatefound", () => {
          const installingWorker = registration.installing;
          if (!installingWorker) return;

          installingWorker.addEventListener("statechange", () => {
            const hasActiveController = Boolean(navigator.serviceWorker.controller);
            if (installingWorker.state === "installed" && hasActiveController) {
              onUpdateAvailable();
            }
          });
        });
      })
      .catch((err) => {
        console.error("[PWA] Falha ao registrar service worker:", err);
      });
  });

  let hasReloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hasReloaded) return;
    hasReloaded = true;
    window.location.reload();
  });
}

export function activateWaitingServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.getRegistration().then((registration) => {
    registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
  });
}
