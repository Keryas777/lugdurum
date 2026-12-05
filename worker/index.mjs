const API_VERSION = "lugdurum-api-v3-dev.1";
const MAX_PAGE_SIZE = 500;
const TABLE_NAMES = Object.freeze([
  "utilisateurs", "catalogue", "offres_vente", "inscriptions_evenements",
  "missions_vente", "missions_stock", "journees_vente", "mouvements_stock",
  "transactions", "ventes_lignes", "frais", "clotures_journees", "clients",
  "commandes_pro", "commandes_pro_lignes", "documents", "listes", "referentiel",
  "recettes", "recettes_ingredients", "ingredients", "cuvees",
  "cuvees_ingredients_reels", "matieres_premieres", "matieres_lots",
  "cuvees_matieres_consommees", "mouvements_matieres"
]);

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", ...headers }
});

function allowedOrigins(env) {
  return String(env.CORS_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function withCors(request, env, response) {
  const origin = request.headers.get("Origin");
  if (!origin) return response;
  if (!allowedOrigins(env).includes(origin)) {
    return json({ ok: false, error: "origin_not_allowed" }, 403, { "vary": "Origin" });
  }
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "authorization, content-type, x-request-id");
  headers.set("access-control-max-age", "600");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function authenticate(request, env) {
  if (!env.AUTH_SECRET) return { ok: false, status: 503, code: "auth_not_configured" };
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
  if (!match) return { ok: false, status: 401, code: "authentication_required" };
  const token = match[1];
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, status: 401, code: "invalid_token" };

  try {
    const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    if (header.alg !== "HS256" || claims.aud !== "lugdurum-v3" ||
      !String(claims.sub || "").trim() || !["admin", "vendeur"].includes(String(claims.role || "")) ||
      !Number.isFinite(Number(claims.exp)) || Number(claims.exp) <= Math.floor(Date.now() / 1000)) {
      return { ok: false, status: 401, code: "invalid_token_claims" };
    }
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(env.AUTH_SECRET),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC", key, decodeBase64Url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    if (!valid) return { ok: false, status: 401, code: "invalid_token_signature" };
    return { ok: true, user: { user_id: String(claims.sub), role: String(claims.role) } };
  } catch {
    return { ok: false, status: 401, code: "invalid_token" };
  }
}

async function health(env) {
  if (!env.DB) return json({ ok: false, environment: env.ENVIRONMENT || "development", api_version: API_VERSION, error: "d1_binding_missing" }, 503);
  try {
    const migration = await env.DB.prepare(
      "SELECT version, applied_at FROM schema_versions ORDER BY version DESC LIMIT 1"
    ).first();
    await env.DB.prepare("SELECT 1 AS ready").first();
    return json({
      ok: true,
      environment: env.ENVIRONMENT || "development",
      api_version: API_VERSION,
      schema_version: migration?.version || null,
      database: "ready"
    });
  } catch {
    return json({ ok: false, environment: env.ENVIRONMENT || "development", api_version: API_VERSION, error: "d1_not_ready" }, 503);
  }
}

async function getChanges(url, env) {
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  const cursor = Math.max(0, Number(url.searchParams.get("cursor")) || 0);
  const limit = Math.max(1, Math.min(MAX_PAGE_SIZE, Number(url.searchParams.get("limit")) || 100));
  const result = await env.DB.prepare(
    "SELECT cursor, entity_type, record_id, change_type, revision, changed_at FROM change_log WHERE cursor > ? ORDER BY cursor LIMIT ?"
  ).bind(cursor, limit + 1).all();
  const rows = result.results || [];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  return json({
    ok: true,
    changes: page,
    next_cursor: page.length ? Number(page[page.length - 1].cursor) : cursor,
    has_more: hasMore
  });
}

export async function handleRequest(request, env = {}) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return withCors(request, env, new Response(null, { status: 204 }));
  }
  if (request.method === "GET" && url.pathname === "/api/v3/health") {
    return withCors(request, env, await health(env));
  }
  if (!url.pathname.startsWith("/api/v3/")) {
    return withCors(request, env, json({ ok: false, error: "not_found" }, 404));
  }

  const auth = await authenticate(request, env);
  if (!auth.ok) {
    return withCors(request, env, json({ ok: false, error: auth.code }, auth.status));
  }

  let response;
  if (request.method === "GET" && url.pathname === "/api/v3/bootstrap") {
    response = json({
      ok: true,
      environment: env.ENVIRONMENT || "development",
      api_version: API_VERSION,
      authenticated_user: auth.user,
      entities: TABLE_NAMES
    });
  } else if (request.method === "GET" && url.pathname === "/api/v3/changes") {
    try { response = await getChanges(url, env); }
    catch { response = json({ ok: false, error: "change_feed_unavailable" }, 503); }
  } else {
    response = json({ ok: false, error: "route_not_migrated" }, 501);
  }
  return withCors(request, env, response);
}

export default { fetch: handleRequest };
