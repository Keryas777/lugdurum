#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = path.join(root, "docs");
const output = path.join(root, "dist", "v3-preprod");

const pages = [
  "saisie-ancienne-journee.html",
  "admin-data-v3.html",
  "clients-v3.html",
  "cloture-v3.html",
  "cuvees-v3.html",
  "dashboard-v3.html",
  "factures-pro.html",
  "materials-v3.html",
  "preparation-stock-v3.html",
  "pro-orders-v3.html",
  "production-dashboard-v3.html",
  "recipes-v3.html",
  "stats-horaires-v3.html",
  "stats-produits-v3.html",
  "ventes-site-v3.html",
  "wix-csv-import-v3.html",
  "vente-rapide-v3.html"
];
const files = [
  ...pages,
  "style.css",
  "saisie-ancienne-journee.css",
  "saisie-ancienne-journee.js",
  "stats-produits.css",
  "stats-horaires-v3.css",
  "stats-produits-v3.css",
  "vente-rapide-v3.css",
  "cloture-v3.css",
  "admin-data-v3.css",
  "clients-v3.css",
  "dashboard.css",
  "dashboard-v3.css",
  "factures-pro.css",
  "pro-orders-v3.css",
  "production-v3.css",
  "stock-preparation-v3.css",
  "stats-produits-v3.css",
  "ventes-site-v3.css",
  "wix-csv-import-v3.css",
  "lugdurum-api.js",
  "lugdurum-storage-v3.js",
  "lugdurum-sync-v3.js",
  "lugdurum-reference-sync-v3.js",
  "lugdurum-payment.js",
  "lugdurum-v3-auth.js",
  "lugdurum-v3-preprod-host.js",
  "lugdurum-wix-csv-core.js",
  "admin-data-v3.js",
  "clients-v3.js",
  "cloture-v3.js",
  "dashboard-v3.js",
  "factures-pro.js",
  "preparation-stock-v3.js",
  "pro-orders-v3.js",
  "pro-deposit-v3.js",
  "production-v3.js",
  "stats-horaires-v3.js",
  "stats-produits-v3.js",
  "vente-rapide-v3.js",
  "ventes-site-v3.js",
  "wix-csv-import-v3.js",
  "pwa.js",
  "manifest.webmanifest",
  "assets/icons/icon-180.png",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable.png",
  "assets/parfums/at.webp",
  "assets/parfums/ccv.webp",
  "assets/parfums/cg.webp",
  "assets/parfums/fp.webp",
  "assets/parfums/ff.webp",
  "assets/parfums/lp.webp",
  "assets/parfums/mv.webp",
  "assets/parfums/occ.webp",
  "assets/parfums/oc.webp",
  "assets/parfums/pe.webp",
  "assets/parfums/pr.webp",
  "assets/parfums/vb.webp",
  "assets/parfums/vbio.webp",
  "assets/parfums/vk.webp",
  "assets/parfums/vt.webp"
];
const cacheFiles = ["index.html", ...pages, ...files.filter((name) => /\.(?:css|js|webmanifest)$/.test(name)), ...files.filter((name) => /^assets\/parfums\/.+\.webp$/.test(name))];

function copy(relativePath) {
  const from = path.join(source, relativePath);
  if (!fs.existsSync(from) || !fs.statSync(from).isFile()) {
    throw new Error(`Fichier V3 requis absent : ${relativePath}`);
  }
  const to = path.join(output, relativePath);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function pageWithIsolatedServiceWorker(relativePath) {
  const file = path.join(output, relativePath);
  let html = fs.readFileSync(file, "utf8");
  html = html.replace(/(?:\.\/)?sw\.js(?=\?)/g, "./sw-v3-preprod.js");
  if (relativePath === "saisie-ancienne-journee.html") {
    html = html.replace(/href="\.\/dashboard\.html"/g, 'href="./index.html"');
  }
  if (relativePath === "factures-pro.html") {
    html = html.replace(/href="\.\/facturation-pro\.html"/g, 'href="./index.html"');
  }
  const registration = `<script id="lugdurum-v3-preprod-service-worker">
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw-v3-preprod.js", { scope: "./" }).catch(() => {});
      }, { once: true });
    }
  </script>`;
  html = html.replace(/<\/head>/i, `${registration}\n  </head>`);
  fs.writeFileSync(file, html);
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(path.join(root, "docs/v3-preprod-hub.html"), path.join(output, "index.html"));
pageWithIsolatedServiceWorker("index.html");
for (const file of files) copy(file);
for (const page of pages) pageWithIsolatedServiceWorker(page);

const serviceWorker = `"use strict";
const CACHE = "lugdurum-v3-preprod-shell-v5";
const SHELL = ${JSON.stringify([...new Set(cacheFiles)])};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("lugdurum-v3-preprod-shell-") && key !== CACHE).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.includes("/api/")) return;
  event.respondWith(caches.match(request, { ignoreSearch: true }).then((cached) => cached || fetch(request).then((response) => {
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      void caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  })));
});
`;
fs.writeFileSync(path.join(output, "sw-v3-preprod.js"), serviceWorker);
console.log(`Paquet V3 préproduction construit : ${output} (${files.length + 2} fichiers source).`);
