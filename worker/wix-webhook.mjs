const MAX_BODY_BYTES = 64 * 1024;
const ALLOWED_EVENT_TYPES = new Set([
  "wix.ecom.v1.order_created",
  "wix.ecom.v1.order_updated",
  "wix.ecom.v1.order_canceled",
  "wix.ecom.v1.order_payment_status_updated",
  "wix.ecom.v1.order_transactions_details_updated"
]);

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function decodeBase64Url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function encodeHex(bytes) {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function clean(value, maxLength) {
  return String(value ?? "").trim().slice(0, maxLength);
}

function publicKeyBytes(pem) {
  const source = String(pem || "").trim();
  if (!source.startsWith("-----BEGIN PUBLIC KEY-----") ||
    !source.endsWith("-----END PUBLIC KEY-----")) throw new Error("public_key_invalid");
  const encoded = source.replace("-----BEGIN PUBLIC KEY-----", "")
    .replace("-----END PUBLIC KEY-----", "").replace(/\s/g, "");
  return decodeBase64Url(encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""));
}

async function verifyWebhookToken(rawToken, env) {
  const parts = rawToken.split(".");
  if (parts.length !== 3 || rawToken.length > MAX_BODY_BYTES) throw new Error("token_invalid");
  const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
  if (header?.alg !== "RS256" || !claims?.data || typeof claims.data !== "object") {
    throw new Error("token_invalid");
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(Number(claims.exp)) || Number(claims.exp) <= nowSeconds ||
    !Number.isFinite(Number(claims.iat)) || Number(claims.iat) > nowSeconds + 300) {
    throw new Error("token_expired");
  }
  if (String(claims.data.instanceId || "") !== String(env.WIX_WEBHOOK_INSTANCE_ID || "")) {
    throw new Error("instance_not_allowed");
  }
  const eventType = clean(claims.data.eventType, 120);
  if (!ALLOWED_EVENT_TYPES.has(eventType)) throw new Error("event_not_allowed");
  const inner = typeof claims.data.data === "string"
    ? JSON.parse(claims.data.data)
    : claims.data.data;
  const eventId = clean(inner?.id, 160);
  const orderId = clean(inner?.entityId, 100);
  const entityType = clean(inner?.entityFqdn, 100);
  const expectedEntityType = eventType === "wix.ecom.v1.order_transactions_details_updated"
    ? "wix.ecom.v1.order_transactions" : "wix.ecom.v1.order";
  if (!eventId || !orderId || entityType !== expectedEntityType) {
    throw new Error("event_data_invalid");
  }
  const key = await crypto.subtle.importKey("spki", publicKeyBytes(env.WIX_WEBHOOK_PUBLIC_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) throw new Error("signature_invalid");
  return { eventId, eventType, orderId };
}

export async function receiveWixOrderWebhook(request, env) {
  if (env.ENVIRONMENT !== "development" || env.WIX_WEBHOOK_ENABLED !== "true") {
    return json({ ok: false, error: "wix_webhook_disabled" }, 503);
  }
  if (!env.DB) return json({ ok: false, error: "d1_binding_missing" }, 503);
  if (!env.WIX_WEBHOOK_PUBLIC_KEY || !env.WIX_WEBHOOK_INSTANCE_ID) {
    return json({ ok: false, error: "wix_webhook_not_configured" }, 503);
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return json({ ok: false, error: "webhook_too_large" }, 413);
  let rawBody;
  try { rawBody = new Uint8Array(await request.arrayBuffer()); }
  catch { return json({ ok: false, error: "webhook_invalid" }, 400); }
  if (!rawBody.length || rawBody.byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: rawBody.byteLength > MAX_BODY_BYTES ? "webhook_too_large" : "webhook_invalid" },
      rawBody.byteLength > MAX_BODY_BYTES ? 413 : 400);
  }
  let event;
  let digest;
  try {
    const rawToken = new TextDecoder("utf-8", { fatal: true }).decode(rawBody).trim();
    event = await verifyWebhookToken(rawToken, env);
    digest = encodeHex(await crypto.subtle.digest("SHA-256", rawBody));
  } catch (error) {
    const code = ["token_expired", "instance_not_allowed", "event_not_allowed", "event_data_invalid"].includes(error?.message)
      ? error.message : "webhook_signature_invalid";
    return json({ ok: false, error: code }, 401);
  }
  try {
    const result = await env.DB.prepare(`INSERT OR IGNORE INTO wix_webhook_inbox
      (event_id, event_type, wix_order_id, payload_digest, received_at, state)
      VALUES (?, ?, ?, ?, ?, 'pending')`)
      .bind(event.eventId, event.eventType, event.orderId, digest, new Date().toISOString()).run();
    const changes = Number(result?.meta?.changes ?? result?.changes ?? 0);
    return json({ ok: true, accepted: changes > 0, duplicate: changes === 0 }, 200);
  } catch {
    return json({ ok: false, error: "webhook_store_unavailable" }, 503);
  }
}
