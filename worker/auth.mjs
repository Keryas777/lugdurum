const MAX_LOGIN_BYTES = 1024;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encodeJson(value) {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function isActive(value) {
  return ["true", "1", "oui", "yes", "actif"].includes(String(value || "").trim().toLowerCase());
}

function normalizeRole(value) {
  const role = String(value || "").trim().toLowerCase();
  if (["admin", "administrateur", "administrator"].includes(role)) return "admin";
  if (["vendeur", "seller"].includes(role)) return "vendeur";
  return "";
}

async function hashAccessKey(value) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function issueAccessToken(secret, userId, role, nowSeconds) {
  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    aud: "lugdurum-v3",
    sub: userId,
    role,
    iat: nowSeconds,
    exp: nowSeconds + ACCESS_TOKEN_TTL_SECONDS
  });
  const message = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return `${message}.${encodeBase64Url(signature)}`;
}

export async function loginWithAccessKey(request, env = {}) {
  if (!env.DB || !env.AUTH_SECRET) return json({ ok: false, error: "auth_not_configured" }, 503);
  let body;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_LOGIN_BYTES) {
      return json({ ok: false, error: "invalid_credentials" }, 401);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "invalid_credentials" }, 401);
  }

  const userId = String(body?.user_id || "").trim();
  const accessKey = String(body?.access_key || "").trim();
  if (!userId || userId.length > 128 || !/^[A-Za-z0-9_-]{43}$/.test(accessKey)) {
    return json({ ok: false, error: "invalid_credentials" }, 401);
  }

  try {
    const keyHash = await hashAccessKey(accessKey);
    const row = await env.DB.prepare(`SELECT c.credential_id, c.user_id, u.nom, u.role, u.actif
      FROM auth_credentials AS c
      JOIN utilisateurs AS u ON u.user_id = c.user_id
      WHERE c.user_id = ? AND c.secret_hash = ? AND c.revoked_at IS NULL
        AND (c.expires_at IS NULL OR c.expires_at > ?)
      LIMIT 1`).bind(userId, keyHash, new Date().toISOString()).first();
    const role = normalizeRole(row?.role);
    if (!row || !isActive(row.actif) || !role) return json({ ok: false, error: "invalid_credentials" }, 401);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
    await env.DB.prepare("UPDATE auth_credentials SET last_used_at = ? WHERE credential_id = ?")
      .bind(now.toISOString(), row.credential_id).run();
    const accessToken = await issueAccessToken(env.AUTH_SECRET, row.user_id, role, Math.floor(now.getTime() / 1000));
    return json({
      ok: true,
      access_token: accessToken,
      token_type: "Bearer",
      expires_at: expiresAt,
      authenticated_user: { user_id: String(row.user_id), nom: String(row.nom || ""), role }
    });
  } catch {
    return json({ ok: false, error: "authentication_unavailable" }, 503);
  }
}
