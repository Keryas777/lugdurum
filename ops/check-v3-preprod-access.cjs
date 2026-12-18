#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const PROJECT_HOST = "lugdurum-v3-preprod.pages.dev";
const REQUIRED_ORIGINS = [
  `https://v3-preprod.${PROJECT_HOST}`,
  `https://${PROJECT_HOST}`
];

function collectStaticPaths(root) {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error("Le répertoire statique de préproduction est absent.");
  }

  const paths = new Set(["/"]);
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error("Le paquet statique contient un lien symbolique inattendu.");
      }
      if (entry.isDirectory()) {
        visit(absolute);
      } else if (entry.isFile()) {
        const relative = path.relative(root, absolute).split(path.sep).join("/");
        paths.add(`/${relative}`);
      }
    }
  }
  visit(root);
  return [...paths].sort();
}

function normalizeOrigins(raw) {
  const candidates = [
    ...String(raw || "").split(",").map((value) => value.trim()).filter(Boolean),
    ...REQUIRED_ORIGINS
  ];
  const origins = [...new Set(candidates)];
  for (const origin of origins) {
    let parsed;
    try { parsed = new URL(origin); } catch { throw new Error("Une URL Pages émise est invalide."); }
    const validProjectHost = parsed.hostname === PROJECT_HOST ||
      /^[a-z0-9-]+\.lugdurum-v3-preprod\.pages\.dev$/i.test(parsed.hostname);
    if (parsed.protocol !== "https:" || !validProjectHost || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new Error("Une URL de déploiement sort des origines Pages V3 autorisées.");
    }
  }
  return origins;
}

function isAccessChallenge(status, location = "") {
  return status === 401 || status === 403 ||
    (status >= 300 && status < 400 && /access|login/i.test(location));
}

async function verifyStaticProtection(origins, paths, fetcher = fetch) {
  const batchSize = 12;
  let checked = 0;
  for (const origin of origins) {
    for (let start = 0; start < paths.length; start += batchSize) {
      const batch = paths.slice(start, start + batchSize);
      const results = await Promise.all(batch.map(async (resourcePath) => {
        const encodedPath = resourcePath.split("/").map(encodeURIComponent).join("/");
        const url = new URL(encodedPath, `${origin}/`);
        const response = await fetcher(url, {
          redirect: "manual",
          signal: AbortSignal.timeout(15000)
        });
        const location = response.headers?.get?.("location") || "";
        if (!isAccessChallenge(response.status, location)) {
          throw new Error(`Ressource non protégée par Access : ${resourcePath} (HTTP ${response.status}).`);
        }
        return true;
      }));
      checked += results.length;
    }
  }
  return checked;
}

async function main() {
  const root = path.resolve(__dirname, "../dist/v3-preprod");
  const paths = collectStaticPaths(root);
  const origins = normalizeOrigins(process.env.DEPLOYMENT_URLS);
  const checked = await verifyStaticProtection(origins, paths);
  console.log(`Challenge Access anonyme confirmé sur ${origins.length} origines et ${paths.length} chemins (${checked} requêtes).`);
}

module.exports = { collectStaticPaths, normalizeOrigins, isAccessChallenge, verifyStaticProtection };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
