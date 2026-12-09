#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const WORKER_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
const ALLOWED_LOCAL_ORIGIN = "http://localhost:4173";
const SYNTHETIC_STOCK_MISSION_ID = "TEST_STOCK_20261205";

function readExpectedWorkerHealth(repoRoot = path.resolve(__dirname, "..")) {
  const workerPath = path.join(repoRoot, "worker", "index.mjs");
  const migrationsPath = path.join(repoRoot, "db", "migrations");
  const workerSource = fs.readFileSync(workerPath, "utf8");
  const apiVersion = workerSource.match(/^const API_VERSION = "([^"]+)";$/m)?.[1];
  const migrationFiles = fs.readdirSync(migrationsPath)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
  const schemaVersion = migrationFiles.at(-1)?.match(/^(\d{4})_/)?.[1];

  if (!apiVersion || !schemaVersion) {
    throw new Error("Version Worker ou schéma V3 introuvable dans le dépôt.");
  }
  return Object.freeze({ api_version: apiVersion, schema_version: schemaVersion });
}

function matchesExpectedWorkerHealth(payload, expected) {
  return payload?.environment === "development" &&
    payload?.database === "ready" &&
    payload?.api_version === expected?.api_version &&
    payload?.schema_version === expected?.schema_version;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const response = await fetch(`${WORKER_ORIGIN}${path}`, options);
  let payload = null;
  try { payload = await response.json(); } catch { /* réponse non JSON */ }
  return { response, payload };
}

async function main() {
  const userId = String(process.env.V3_PREPROD_USER_ID || "").trim();
  const accessKey = String(process.env.V3_PREPROD_ACCESS_KEY || "").trim();
  assert(userId && userId.length <= 128, "V3_PREPROD_USER_ID manquant ou invalide");
  assert(/^[A-Za-z0-9_-]{43}$/.test(accessKey), "V3_PREPROD_ACCESS_KEY doit contenir 43 caractères base64url");

  const health = await request("/api/v3/health");
  const expectedHealth = readExpectedWorkerHealth();
  assert(health.response.status === 200 && matchesExpectedWorkerHealth(health.payload, expectedHealth),
    "Santé Worker/D1 incorrecte : le Worker doit correspondre au code et à la dernière migration de cette branche.");

  const allowedPreflight = await request("/api/v3/auth/login", {
    method: "OPTIONS",
    headers: {
      origin: ALLOWED_LOCAL_ORIGIN,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type"
    }
  });
  assert(allowedPreflight.response.status === 204 &&
    allowedPreflight.response.headers.get("access-control-allow-origin") === ALLOWED_LOCAL_ORIGIN,
  "CORS localhost n'est pas autorisé");

  const deniedPreflight = await request("/api/v3/auth/login", {
    method: "OPTIONS",
    headers: {
      origin: "https://example.invalid",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type"
    }
  });
  assert(!deniedPreflight.response.headers.has("access-control-allow-origin"),
    "CORS autorise une origine inattendue");

  const login = await request("/api/v3/auth/login", {
    method: "POST",
    headers: { origin: ALLOWED_LOCAL_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ user_id: userId, access_key: accessKey })
  });
  const accessToken = String(login.payload?.access_token || "");
  assert(login.response.status === 200 && login.payload?.ok === true &&
    login.payload?.authenticated_user?.user_id === userId &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken),
  "Connexion V3 refusée ou réponse invalide");

  const authHeaders = { origin: ALLOWED_LOCAL_ORIGIN, authorization: `Bearer ${accessToken}` };
  const [bootstrap, home, fees, goal] = await Promise.all([
    request("/api/v3/bootstrap", { headers: authHeaders }),
    request("/api/v3/home-data", { headers: authHeaders }),
    request(`/api/v3/frais-data?stock_mission_id=${encodeURIComponent(SYNTHETIC_STOCK_MISSION_ID)}`, { headers: authHeaders }),
    request("/api/v3/collective-goal?goal_id=noel-2026", { headers: authHeaders })
  ]);
  assert(bootstrap.response.status === 200 && bootstrap.payload?.authenticated_user?.user_id === userId,
    "Bootstrap authentifié incorrect");
  assert(home.response.status === 200 && home.payload?.ok === true && home.payload?.tables,
    "Lecture V3 de l'accueil incorrecte");
  assert(fees.response.status === 200 && fees.payload?.ok === true && Array.isArray(fees.payload?.frais),
    "Lecture V3 des frais incorrecte");
  assert(goal.response.status === 200 && goal.payload?.ok === true,
    "Lecture V3 de l'objectif collectif incorrecte");

  const [feeGate, salesGate] = await Promise.all([
    request("/api/v3/sync/fees", {
      method: "POST", headers: { ...authHeaders, "content-type": "application/json" }, body: "{}"
    }),
    request("/api/v3/sync/sales", {
      method: "POST", headers: { ...authHeaders, "content-type": "application/json" }, body: "{}"
    })
  ]);
  assert(feeGate.response.status === 503 && feeGate.payload?.error === "business_write_disabled",
    "La barrière des écritures métier est ouverte");
  assert(salesGate.response.status === 503 && salesGate.payload?.error === "sale_write_disabled",
    "La barrière des écritures de vente est ouverte");

  console.log(JSON.stringify({
    ok: true,
    environment: health.payload.environment,
    api_version: health.payload.api_version,
    schema_version: health.payload.schema_version,
    expected_api_version: expectedHealth.api_version,
    expected_schema_version: expectedHealth.schema_version,
    login_status: login.response.status,
    authenticated_role: login.payload.authenticated_user.role,
    read_statuses: [bootstrap.response.status, home.response.status, fees.response.status, goal.response.status],
    cors_localhost: "allowed",
    cors_other_origin: "denied",
    fee_write_gate: feeGate.payload.error,
    sales_write_gate: salesGate.payload.error,
    fee_rows_in_scope: fees.payload.frais.length,
    access_key_or_token_printed: false
  }));
}

module.exports = { readExpectedWorkerHealth, matchesExpectedWorkerHealth };

if (require.main === module) {
  main().catch((error) => {
    console.error(JSON.stringify({ ok: false, error: error.message }));
    process.exitCode = 1;
  });
}
