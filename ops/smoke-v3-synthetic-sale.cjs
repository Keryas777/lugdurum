"use strict";

const WORKER_ORIGIN = "https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev";
const ALLOWED_ORIGIN = "http://localhost:4173";
const CONTEXT = Object.freeze({
  eventId: "TEST_EVENT_20261205",
  dayId: "TEST_DAY_PREPROD_20261206_01",
  stockId: "TEST_STOCK_20261205",
  skuId: "TEST_SKU_OC_50"
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const response = await fetch(`${WORKER_ORIGIN}${path}`, options);
  let payload = null;
  try { payload = await response.json(); } catch { /* response may be empty */ }
  return { response, payload };
}

async function main() {
  const userId = String(process.env.V3_PREPROD_USER_ID || "").trim();
  const accessKey = String(process.env.V3_PREPROD_ACCESS_KEY || "").trim();
  if (!userId || !/^[A-Za-z0-9_-]{43}$/.test(accessKey)) {
    console.log(JSON.stringify({ ok: true, skipped: true, reason: "synthetic credential unavailable" }));
    return;
  }

  const health = await request("/api/v3/health");
  assert(health.response.status === 200 &&
    health.payload?.environment === "development" &&
    health.payload?.api_version === "lugdurum-api-v3-dev.26" &&
    health.payload?.schema_version === "0005" &&
    health.payload?.database === "ready", "Worker/D1 preflight failed");

  const login = await request("/api/v3/auth/login", {
    method: "POST",
    headers: { origin: ALLOWED_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ user_id: userId, access_key: accessKey })
  });
  const token = String(login.payload?.access_token || "");
  assert(login.response.status === 200 && login.payload?.ok === true &&
    login.payload?.authenticated_user?.user_id === userId &&
    /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token),
  "Synthetic V3 login failed");

  const runId = String(process.env.GITHUB_RUN_ID || Date.now()).replace(/[^0-9]/g, "");
  const transactionId = `TEST_TX_V3_PREPROD_${runId}`;
  const operationId = `op:v3-preprod-sale-${runId}`;
  const lineId = `${transactionId}_L01`;
  const timestamp = "2026-12-06T11:00:00+01:00";
  const transaction = {
    transaction_id: transactionId,
    date_heure: timestamp,
    mission_id: CONTEXT.eventId,
    evenement_id: CONTEXT.eventId,
    stock_mission_id: CONTEXT.stockId,
    journee_id: CONTEXT.dayId,
    user_id: userId,
    mode_paiement: "ESP",
    paiement_provider: "",
    paiement_statut: "PAYE",
    sumup_foreign_tx_id: "",
    total_catalogue_ttc: 18,
    total_catalogue_ht: 18,
    total_tva: 0,
    total_encaisse_ttc: 18,
    remise_totale: 0,
    montant_esp: 18,
    montant_cb: 0,
    montant_chq: 0,
    motif_remise: "",
    statut: "validee",
    source: "WEBAPP_ESPECES",
    source_id: transactionId,
    note: "TEST SYNTHÉTIQUE PR #78 — aucun paiement réel",
    created_at: timestamp,
    updated_at: timestamp
  };
  const line = {
    ligne_id: lineId,
    transaction_id: transactionId,
    mission_id: CONTEXT.eventId,
    evenement_id: CONTEXT.eventId,
    stock_mission_id: CONTEXT.stockId,
    journee_id: CONTEXT.dayId,
    sku_id: CONTEXT.skuId,
    quantite: 1,
    prix_unitaire_ttc: 18,
    prix_unitaire_ht: 18,
    taux_tva: 0,
    montant_tva_ligne: 0,
    total_catalogue_ligne_ttc: 18,
    total_catalogue_ligne_ht: 18,
    parfum_code: "TEST_OC",
    parfum_nom: "Orange cannelle — fixture",
    format_cl: 50,
    statut: "valide",
    source: "WEBAPP_ESPECES",
    note: "TEST SYNTHÉTIQUE PR #78 — aucun paiement réel",
    created_at: timestamp,
    updated_at: timestamp
  };
  const sale = { operation_id: operationId, transaction, lines: [line] };
  const headers = {
    origin: ALLOWED_ORIGIN,
    authorization: `Bearer ${token}`,
    "content-type": "application/json"
  };
  const first = await request("/api/v3/sync/sales", {
    method: "POST", headers, body: JSON.stringify(sale)
  });
  assert((first.response.status === 201 || first.response.status === 200) &&
    first.payload?.ok === true && first.payload?.status === "confirmed" &&
    first.payload?.transaction_id === transactionId &&
    first.payload?.line_count === 1 && first.payload?.movement_count === 1,
  `Synthetic sale rejected: HTTP ${first.response.status} ${String(first.payload?.error || "")}`);

  const replay = await request("/api/v3/sync/sales", {
    method: "POST", headers, body: JSON.stringify(sale)
  });
  assert(replay.response.status === 200 && replay.payload?.ok === true &&
    replay.payload?.idempotent === true && replay.payload?.transaction_id === transactionId,
  "Synthetic sale idempotent replay failed");

  console.log(JSON.stringify({
    ok: true,
    environment: health.payload.environment,
    api_version: health.payload.api_version,
    schema_version: health.payload.schema_version,
    first_status: first.response.status,
    replay_status: replay.response.status,
    idempotent: replay.payload.idempotent,
    transaction_id: transactionId,
    operation_id: operationId,
    test_only: true,
    real_payment: false,
    secret_or_token_printed: false
  }));
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
});
