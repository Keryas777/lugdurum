/*
  Lugdurum Service Worker V31_V3_CALENDAR_WINDOW

  - Tous les shells V3 et les portraits sont préchargés à l’installation.
  - Les pages et leurs dépendances restent disponibles après un premier chargement, même hors connexion.
  - Les caches V3 précédents sont conservés jusqu’à l’activation réussie
    du nouveau service worker.
  - Les portraits gardent leur cache séparé.
  - Les appels API Apps Script et Worker ne sont jamais mis en cache.
*/

const AVATAR_CACHE_NAME = "lugdurum-avatars-v1";
const AVATAR_PATHS = [
  "assets/avatars/william.webp",
  "assets/avatars/anthony.webp",
  "assets/avatars/jerome.webp"
];
const V3_CLOSURE_CACHE_PREFIX = "lugdurum-cache-v3-closure-";
const V3_CLOSURE_CACHE_NAME = "lugdurum-cache-v3-closure-v2";
const V3_CLOSURE_SHELL_PATHS = [
  "cloture-v3.html",
  "style.css",
  "vente-rapide-v3.css",
  "cloture-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "lugdurum-payment.js",
  "cloture-v3.js"
];

const V3_CLIENTS_CACHE_PREFIX = "lugdurum-cache-v3-clients-";
const V3_CLIENTS_CACHE_NAME = "lugdurum-cache-v3-clients-v3";
const V3_CLIENTS_SHELL_PATHS = [
  "clients-v3.html",
  "style.css",
  "vente-rapide-v3.css",
  "clients-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "lugdurum-sync-v3.js",
  "clients-v3.js"
];

const V3_PRO_ORDERS_CACHE_PREFIX = "lugdurum-cache-v3-pro-orders-";
const V3_PRO_ORDERS_CACHE_NAME = "lugdurum-cache-v3-pro-orders-v7";
const V3_DASHBOARD_CACHE_PREFIX = "lugdurum-cache-v3-dashboard-";
const V3_DASHBOARD_CACHE_NAME = "lugdurum-cache-v3-dashboard-v3";
const V3_DASHBOARD_SHELL_PATHS = [
  "dashboard-v3.html",
  "style.css",
  "dashboard.css",
  "dashboard-v3.css",
  "stats-horaires-v3.html",
  "stats-horaires-v3.css",
  "stats-horaires-v3.js",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "dashboard-v3.js",
  "pwa.js"
];

const V3_HOME_CACHE_PREFIX = "lugdurum-cache-v3-home-";
const V3_HOME_CACHE_NAME = "lugdurum-cache-v3-home-v3";
const V3_HOME_SHELL_PATHS = [
  "index.html",
  "style.css",
  "collective-goal.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "assets/avatars/william.webp",
  "assets/avatars/anthony.webp",
  "assets/avatars/jerome.webp",
  "lugdurum-api.js",
  "home-cache-optimizer.js",
  "sales-cache-cleanup.js",
  "lugdurum-users.js",
  "lugdurum-day-context.js",
  "lugdurum-payment.js",
  "lugdurum-storage-v3.js",
  "lugdurum-sync-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "collective-goal.js",
  "home.js",
  "pwa.js"
];

const V3_SALES_CACHE_PREFIX = "lugdurum-cache-v3-sales-";
const V3_SALES_CACHE_NAME = "lugdurum-cache-v3-sales-v2";
const V3_SALES_SHELL_PATHS = [
  "vente-rapide-v3.html",
  "style.css",
  "vente-rapide-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-sync-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "vente-rapide-v3.js",
  "pwa.js"
];

const V3_FEES_CACHE_PREFIX = "lugdurum-cache-v3-fees-";
const V3_FEES_CACHE_NAME = "lugdurum-cache-v3-fees-v2";
const V3_FEES_SHELL_PATHS = [
  "frais.html",
  "style.css",
  "frais.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-sync-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "lugdurum-users.js",
  "frais.js",
  "pwa.js"
];

const V3_EVENTS_CACHE_PREFIX = "lugdurum-cache-v3-events-";
const V3_EVENTS_CACHE_NAME = "lugdurum-cache-v3-events-v3";
const V3_EVENTS_SHELL_PATHS = [
  "inscriptions-evenements.html",
  "style.css",
  "inscriptions-evenements.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-sync-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "inscriptions-evenements.js",
  "pwa.js"
];

const V3_STOCK_PREP_CACHE_PREFIX = "lugdurum-cache-v3-stock-prep-";
const V3_STOCK_PREP_CACHE_NAME = "lugdurum-cache-v3-stock-prep-v2";
const V3_STOCK_PREP_SHELL_PATHS = [
  "preparation-stock-v3.html",
  "style.css",
  "vente-rapide-v3.css",
  "clients-v3.css",
  "stock-preparation-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "preparation-stock-v3.js"
];

const V3_PRODUCTION_CACHE_PREFIX = "lugdurum-cache-v3-production-";
const V3_PRODUCTION_CACHE_NAME = "lugdurum-cache-v3-production-v4";
const V3_PRODUCTION_SHELL_PATHS = [
  "production-dashboard-v3.html",
  "recipes-v3.html",
  "cuvees-v3.html",
  "materials-v3.html",
  "style.css",
  "vente-rapide-v3.css",
  "clients-v3.css",
  "production-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "lugdurum-sync-v3.js",
  "production-v3.js"
];

const V3_PRO_ORDERS_SHELL_PATHS = [
  "pro-orders-v3.html",
  "factures-pro.html",
  "factures-pro.css",
  "factures-pro.js",
  "pwa.js",
  "style.css",
  "vente-rapide-v3.css",
  "pro-orders-v3.css",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "lugdurum-storage-v3.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-api.js",
  "lugdurum-sync-v3.js",
  "pro-orders-v3.js",
  "pro-deposit-v3.js"
];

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

const getV3ShellConfig = (url) => {
  const shells = [
    { cacheName: V3_CLOSURE_CACHE_NAME, paths: V3_CLOSURE_SHELL_PATHS },
    { cacheName: V3_CLIENTS_CACHE_NAME, paths: V3_CLIENTS_SHELL_PATHS },
    { cacheName: V3_PRO_ORDERS_CACHE_NAME, paths: V3_PRO_ORDERS_SHELL_PATHS },
    { cacheName: V3_PRODUCTION_CACHE_NAME, paths: V3_PRODUCTION_SHELL_PATHS },
    { cacheName: V3_STOCK_PREP_CACHE_NAME, paths: V3_STOCK_PREP_SHELL_PATHS },
    { cacheName: V3_EVENTS_CACHE_NAME, paths: V3_EVENTS_SHELL_PATHS },
    { cacheName: V3_SALES_CACHE_NAME, paths: V3_SALES_SHELL_PATHS },
    { cacheName: V3_FEES_CACHE_NAME, paths: V3_FEES_SHELL_PATHS },
    { cacheName: V3_DASHBOARD_CACHE_NAME, paths: V3_DASHBOARD_SHELL_PATHS },
    { cacheName: V3_HOME_CACHE_NAME, paths: V3_HOME_SHELL_PATHS }
  ];
  return shells.find((shell) => shell.paths.some(
    (path) => url.pathname === new URL(path, self.registration.scope).pathname
  )) || null;
};

const closureCacheKey = (url) => {
  const key = new URL(url.pathname, self.location.origin);
  return key.href;
};

const cacheV3ClosureShell = async () => {
  const cache = await caches.open(V3_CLOSURE_CACHE_NAME);
  const requests = V3_CLOSURE_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3ClientsShell = async () => {
  const cache = await caches.open(V3_CLIENTS_CACHE_NAME);
  const requests = V3_CLIENTS_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3ProOrdersShell = async () => {
  const cache = await caches.open(V3_PRO_ORDERS_CACHE_NAME);
  const requests = V3_PRO_ORDERS_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3ProductionShell = async () => {
  const cache = await caches.open(V3_PRODUCTION_CACHE_NAME);
  const requests = V3_PRODUCTION_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3StockPreparationShell = async () => {
  const cache = await caches.open(V3_STOCK_PREP_CACHE_NAME);
  const requests = V3_STOCK_PREP_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3EventsShell = async () => {
  const cache = await caches.open(V3_EVENTS_CACHE_NAME);
  const requests = V3_EVENTS_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3HomeShell = async () => {
  const cache = await caches.open(V3_HOME_CACHE_NAME);
  const requests = V3_HOME_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3DashboardShell = async () => {
  const cache = await caches.open(V3_DASHBOARD_CACHE_NAME);
  const requests = V3_DASHBOARD_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3SalesShell = async () => {
  const cache = await caches.open(V3_SALES_CACHE_NAME);
  const requests = V3_SALES_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

const cacheV3FeesShell = async () => {
  const cache = await caches.open(V3_FEES_CACHE_NAME);
  const requests = V3_FEES_SHELL_PATHS.map(
    (path) => new Request(new URL(path, self.registration.scope).href, { cache: "reload" })
  );
  await cache.addAll(requests);
};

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

  event.waitUntil((async () => {
    // Limit simultaneous precache downloads on iOS. An unsuccessful install
    // leaves the previous worker and its versioned caches intact.
    const shells = [cacheV3ClosureShell, cacheV3ClientsShell, cacheV3ProOrdersShell,
      cacheV3ProductionShell, cacheV3StockPreparationShell, cacheV3EventsShell,
      cacheV3SalesShell, cacheV3FeesShell, cacheV3DashboardShell, cacheV3HomeShell];
    for (let index = 0; index < shells.length; index += 2) {
      await Promise.all(shells.slice(index, index + 2).map(async (load) => {
        for (let attempt = 0; ; attempt += 1) {
          try { await load(); return; }
          catch (error) {
            if (attempt >= 2) throw error;
            await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
          }
        }
      }));
    }
    await cacheAvatars();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) =>
              (key.startsWith(V3_CLOSURE_CACHE_PREFIX) && key !== V3_CLOSURE_CACHE_NAME) ||
              (key.startsWith(V3_CLIENTS_CACHE_PREFIX) && key !== V3_CLIENTS_CACHE_NAME) ||
              (key.startsWith(V3_PRO_ORDERS_CACHE_PREFIX) && key !== V3_PRO_ORDERS_CACHE_NAME) ||
              (key.startsWith(V3_PRODUCTION_CACHE_PREFIX) && key !== V3_PRODUCTION_CACHE_NAME) ||
              (key.startsWith(V3_STOCK_PREP_CACHE_PREFIX) && key !== V3_STOCK_PREP_CACHE_NAME) ||
              (key.startsWith(V3_EVENTS_CACHE_PREFIX) && key !== V3_EVENTS_CACHE_NAME) ||
              (key.startsWith(V3_SALES_CACHE_PREFIX) && key !== V3_SALES_CACHE_NAME) ||
              (key.startsWith(V3_FEES_CACHE_PREFIX) && key !== V3_FEES_CACHE_NAME) ||
              (key.startsWith(V3_DASHBOARD_CACHE_PREFIX) && key !== V3_DASHBOARD_CACHE_NAME) ||
              (key.startsWith(V3_HOME_CACHE_PREFIX) && key !== V3_HOME_CACHE_NAME)
            )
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
  const shell = getV3ShellConfig(url);

  /*
    Les appels API restent réseau uniquement. Le shell V3 ne contient aucune
    donnée utilisateur et peut revenir au dernier fichier public en cache.
  */
  if (isApiRequest(url)) {
    return;
  }

  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  if (shell) {
    event.respondWith(
      (async () => {
        let cache;
        try {
          cache = await caches.open(shell.cacheName);
        } catch {
          return fetch(request);
        }

        const cacheKey = closureCacheKey(url);
        const readCached = async () => {
          try {
            return await cache.match(cacheKey);
          } catch {
            return null;
          }
        };

        try {
          const response = await fetch(request);
          if (response.ok) {
            try {
              await cache.put(cacheKey, response.clone());
            } catch {
              // Une limite de stockage ne bloque pas le chargement réseau.
            }
            return response;
          }
          return (await readCached()) || response;
        } catch {
          const cached = await readCached();
          if (cached) return cached;
          throw new Error("Ressource V3 indisponible hors ligne");
        }
      })()
    );
    return;
  }

  if (!isAvatarRequest(url)) {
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
