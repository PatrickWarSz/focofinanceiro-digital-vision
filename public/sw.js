// FocoFinanceiro — Service Worker
// VEXO | software & solutions
//
// Regra de negócio inegociável: este SW NUNCA cacheia respostas de domínios
// externos (Supabase, Auth Hub, Asaas). Dado financeiro tem que ser sempre
// fresco — cachear saldo/lançamento seria um bug de confiança, não só técnico.
//
// Para forçar a limpeza de cache em um novo deploy, basta incrementar CACHE_VERSION.
const CACHE_VERSION = "v2";
const SHELL_CACHE = `focofin-shell-${CACHE_VERSION}`;
const ASSET_CACHE = `focofin-assets-${CACHE_VERSION}`;
const FONT_CACHE = `focofin-fonts-${CACHE_VERSION}`;

const OFFLINE_URL = "/offline.html";

// Precache mínimo — só o essencial para o fallback offline nunca falhar,
// mesmo na primeira visita. Bundles com hash (JS/CSS) são cacheados em
// runtime (cache-first) conforme o usuário navega.
const APP_SHELL_URL = "/";

const PRECACHE_URLS = [
  OFFLINE_URL,
  APP_SHELL_URL,
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

const FONT_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch((err) => console.error("[SW] Falha no precache:", err)),
  );
});

self.addEventListener("activate", (event) => {
  const currentCaches = new Set([SHELL_CACHE, ASSET_CACHE, FONT_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("focofin-") && !currentCaches.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isStaticAsset(url) {
  return /\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|svg|webp|ico)$/i.test(url.pathname);
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    // 1) a própria página já visitada; 2) o shell do app (o roteador do
    // cliente assume a rota); 3) por último, a tela de "sem conexão".
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const shell = await cache.match(APP_SHELL_URL);
    if (shell) return shell;
    const offline = await cache.match(OFFLINE_URL);
    return offline ?? Response.error();
  }
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    return cached ?? Response.error();
  }
}

async function staleWhileRevalidateFont(request) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(request);
  const networkFetch = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached ?? networkFetch;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Só interceptamos GET. POST/PUT/DELETE (mutações financeiras, auth, etc.)
  // seguem direto pro navegador tratar — nunca passam pelo cache.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Qualquer origem externa que não seja fonte conhecida (Supabase, Auth Hub,
  // Asaas, analytics, etc.) passa direto — SW não intercepta.
  if (url.origin !== self.location.origin) {
    if (FONT_HOSTS.has(url.hostname)) {
      event.respondWith(staleWhileRevalidateFont(request));
    }
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirstAsset(request));
  }
});
