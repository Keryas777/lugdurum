/*
  Lugdurum Service Worker V15_STATIC_NETWORK_ONLY

  Objectif :
  - Ne pas mettre en cache les fichiers statiques HTML/CSS/JS.
  - Mettre en cache uniquement les portraits pour les profils hors ligne.
  - Ne jamais intercepter les appels API Apps Script.
  - Supprimer les anciens caches PWA Lugdurum.
  - Garder le service worker actif pour prise de contrôle / mise à jour,
    mais sans fallback statique susceptible de servir un vieux fichier.
*/

const CACHE_PREFIX = "lugdurum-cache-";
const AVATAR_CACHE_NAME = "lugdurum-avatars-v1";
const AVATAR_PATHS = [
  "assets/avatars/william.webp",
  "assets/avatars/anthony.webp",
  "assets/avatars/jerome.webp"
];
const SW_VERSION = "v18-direct-corrections";
const DIRECT_CACHE_PREFIX = "lugdurum-direct-shell-";
const DIRECT_CACHE = DIRECT_CACHE_PREFIX + "v2";
const DIRECT_ASSETS = [
  "ventes-directes.html",
  "vente-rapide.html",
  "style.css",
  "vente-rapide.css",
  "ventes-directes.css",
  "collective-goal.css",
  "lugdurum-api.js",
  "lugdurum-payment.js",
  "home-cache-optimizer.js",
  "sales-cache-cleanup.js",
  "lugdurum-users.js",
  "lugdurum-day-context.js",
  "collective-goal.js",
  "lugdurum-direct.js",
  "vente-rapide.js",
  "ventes-directes.js",
  "pwa.js",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "assets/parfums/at.webp",
  "assets/parfums/ccv.webp",
  "assets/parfums/cg.webp",
  "assets/parfums/ff.webp",
  "assets/parfums/fp.webp",
  "assets/parfums/lp.webp",
  "assets/parfums/mv.webp",
  "assets/parfums/oc.webp",
  "assets/parfums/occ.webp",
  "assets/parfums/pe.webp",
  "assets/parfums/pr.webp",
  "assets/parfums/vb.webp",
  "assets/parfums/vbio.webp",
  "assets/parfums/vk.webp",
  "assets/parfums/vt.webp"
];
const directAssetUrls = () => DIRECT_ASSETS.map(path => new URL(path, self.registration.scope).href);
const cacheDirectShell = async () => {
  const cache = await caches.open(DIRECT_CACHE);
  await Promise.all(directAssetUrls().map(async url => {
    try {
      const response = await fetch(url, { cache: "reload" });
      if (response.ok) await cache.put(url, response);
    } catch { /* Un nouvel essai aura lieu lors de la prochaine visite en ligne. */ }
  }));
};

const isLugdurumPwaCache = (cacheName) =>
  String(cacheName || "")
    .toLowerCase()
    .startsWith(CACHE_PREFIX);

const isApiRequest = (url) => {
  const href = String(url?.href || "");

  return (
    href.includes("script.google.com/macros/") ||
    href.includes("script.googleusercontent.com/macros/") ||
    href.includes("googleusercontent.com/macros/")
  );
};

const isAvatarRequest = (url) =>
  AVATAR_PATHS.some((path) => url.pathname.endsWith(`/${path}`));

const cacheAvatars = async () => {
  try {
    const cache = await caches.open(AVATAR_CACHE_NAME);
    await Promise.all(AVATAR_PATHS.map(async (path) => {
      const url = new URL(path, self.registration.scope);
      try {
        const response = await fetch(url.href, { cache: "reload" });
        if (response.ok) await cache.put(url.href, response);
      } catch {
        // Un cache déjà présent reste utilisable si une mise à jour est hors ligne.
      }
    }));
  } catch {
    // L’échec du cache d’images ne doit pas empêcher l’application de s’ouvrir.
  }
};

self.addEventListener("install", (event) => {
  self.skipWaiting();

  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter(key => isLugdurumPwaCache(key) || (key.startsWith(DIRECT_CACHE_PREFIX) && key !== DIRECT_CACHE))
            .map((key) => caches.delete(key))
        )
      ),
      cacheAvatars(),
      cacheDirectShell()
    ])
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(key => isLugdurumPwaCache(key) || (key.startsWith(DIRECT_CACHE_PREFIX) && key !== DIRECT_CACHE))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event?.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  /*
    Important :
    - API Apps Script : non interceptée.
    - Fichiers statiques : non mis en cache.
    - Le navigateur fait son fetch normal.
  */
  if (isApiRequest(url)) {
    return;
  }

  const assetUrl = new URL(url.href);
  assetUrl.search = ""; assetUrl.hash = "";
  if (request.method === "GET" && url.origin === self.location.origin &&
      directAssetUrls().includes(assetUrl.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(DIRECT_CACHE);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(assetUrl.href, response.clone()).catch(() => {});
        return response;
      } catch {
        const cached = await cache.match(assetUrl.href);
        if (cached) return cached;
        return new Response("Connexion requise pour le premier chargement.", { status: 503 });
      }
    })());
    return;
  }

  if (request.method !== "GET" || url.origin !== self.location.origin || !isAvatarRequest(url)) {
    return;
  }

  event.respondWith(
    (async () => {
      let cache = null;
      try {
        cache = await caches.open(AVATAR_CACHE_NAME);
        const cached = await cache.match(url.href, { ignoreSearch: true });
        if (cached) return cached;
      } catch {
        // CacheStorage peut être refusé par certains réglages de navigation privée.
      }

      const response = await fetch(request);
      if (cache && response.ok) {
        try {
          await cache.put(url.href, response.clone());
        } catch {
          // Le réseau direct reste utilisable même si la mise en cache échoue.
        }
      }
      return response;
    })()
  );
});
