"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  collectStaticPaths,
  normalizeOrigins,
  isAccessChallenge,
  verifyStaticProtection
} = require("../ops/check-v3-preprod-access.cjs");

test("collecte tous les fichiers statiques récursivement et la racine", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lugdurum-pages-") );
  try {
    fs.mkdirSync(path.join(root, "assets"));
    fs.writeFileSync(path.join(root, "index.html"), "home");
    fs.writeFileSync(path.join(root, "assets", "app.js"), "app");
    assert.deepEqual(collectStaticPaths(root), ["/", "/assets/app.js", "/index.html"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("n’accepte que les origines HTTPS Pages du projet, alias et previews inclus", () => {
  assert.deepEqual(normalizeOrigins("https://a9204836.lugdurum-v3-preprod.pages.dev"), [
    "https://a9204836.lugdurum-v3-preprod.pages.dev",
    "https://v3-preprod.lugdurum-v3-preprod.pages.dev",
    "https://lugdurum-v3-preprod.pages.dev"
  ]);
  for (const origin of [
    "http://a9204836.lugdurum-v3-preprod.pages.dev",
    "https://pages.dev.attacker.example",
    "https://nested.a9204836.lugdurum-v3-preprod.pages.dev",
    "https://a9204836.lugdurum-v3-preprod.pages.dev/path"
  ]) {
    assert.throws(() => normalizeOrigins(origin));
  }
});

test("reconnaît les challenges Access et refuse les réponses publiques", () => {
  assert.equal(isAccessChallenge(401), true);
  assert.equal(isAccessChallenge(403), true);
  assert.equal(isAccessChallenge(302, "https://accounts.cloudflareaccess.com/cdn-cgi/access/login"), true);
  assert.equal(isAccessChallenge(302, "/index.html"), false);
  assert.equal(isAccessChallenge(200), false);
});

test("vérifie chaque chemin sur chaque origine et échoue si une seule ressource est publique", async () => {
  const paths = ["/", "/index.html", "/assets/app.js"];
  const origins = ["https://v3-preprod.lugdurum-v3-preprod.pages.dev", "https://lugdurum-v3-preprod.pages.dev"];
  const visited = [];
  const fetcher = async (url) => {
    visited.push(url.toString());
    return { status: 302, headers: { get: () => "https://login.cloudflareaccess.com/cdn-cgi/access/login" } };
  };
  assert.equal(await verifyStaticProtection(origins, paths, fetcher), 6);
  assert.equal(visited.length, 6);

  await assert.rejects(
    verifyStaticProtection(origins, paths, async (url) => ({
      status: url.pathname === "/assets/app.js" ? 200 : 302,
      headers: { get: () => "https://login.cloudflareaccess.com/cdn-cgi/access/login" }
    })),
    /Ressource non protégée par Access/
  );
});
