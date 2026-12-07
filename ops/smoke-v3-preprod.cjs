#!/usr/bin/env node
"use strict";

const WORKER_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
const ALLOWED_LOCAL_ORIGIN = "http://localhost:4173";
const SYNTHETIC_STOCK_MISSION_ID = "TEST_STOCK_20261205";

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
  assert(health.response.status === 200 && health.payload?.environment === "development" && health.payload?.database === "ready" &&
    health.payload?.api_version === "lugdurum-api-v3-dev.29" && health.payload?.schema_version === "0005",
    "Santé Worker/D1 incorrecte");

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

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
});
