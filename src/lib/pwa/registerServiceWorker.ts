// Registro do Service Worker do FocoFinanceiro.
//
// Filosofia: atualização 100% automática — o usuário nunca vê "nova versão
// disponível" nem precisa clicar em nada. O SW ativa a versão nova sozinho
// (skipWaiting no próprio arquivo sw.js) e a aba recarrega automaticamente
// assim que o navegador troca de controller.
//
// Única proteção: se o usuário estiver no meio de um campo de texto (ex.
// digitando um lançamento), o reload espera ele terminar (perder o foco do
// campo) em vez de apagar o que ele estava escrevendo no meio da digitação.

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1h

export function registerServiceWorker(): void {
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
      })
      .catch((err) => {
        console.error("[PWA] Falha ao registrar service worker:", err);
      });
  });

  let hasReloaded = false;

  function reloadNow() {
    if (hasReloaded) return;
    hasReloaded = true;
    window.location.reload();
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const activeTag = document.activeElement?.tagName;
    const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA";

    if (isTyping) {
      document.addEventListener("focusout", reloadNow, { once: true });
      return;
    }

    reloadNow();
  });
}
