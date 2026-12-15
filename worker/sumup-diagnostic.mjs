const FOREIGN_TX_ID = /^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const MERCHANT_CODE = /^[a-zA-Z0-9_-]{4,32}$/;
const TRANSACTION_CODE = /^[A-Z0-9]{8,20}$/;
const MAX_BODY_BYTES = 8 * 1024;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const centsFromMajor = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) && Math.abs(amount * 100 - cents) < 0.00001 ? cents : null;
};

function validateDiagnosticInput(input = {}) {
  const transactionCode = String(input.transaction_code || "").trim().toUpperCase();
  const foreignId = String(input.foreign_tx_id || "").trim();
  const expectedAmount = Number(String(input.amount || "").replace(",", "."));
  const expectedCents = centsFromMajor(expectedAmount);
  if (!TRANSACTION_CODE.test(transactionCode) || !FOREIGN_TX_ID.test(foreignId) ||
      expectedCents === null || expectedCents <= 0) return null;
  return { transactionCode, foreignId, expectedCents };
}

async function querySumup(parameter, value, context, fetchImpl) {
  const { apiKey, merchantCode, foreignId, transactionCode, expectedCents } = context;
  const url = new URL(`https://api.sumup.com/v2.1/merchants/${encodeURIComponent(merchantCode)}/transactions`);
  url.searchParams.set(parameter, value);
  let response;
  try {
    const signal = typeof globalThis.AbortSignal?.timeout === "function"
      ? globalThis.AbortSignal.timeout(6000) : undefined;
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      redirect: "manual",
      ...(signal ? { signal } : {})
    });
  } catch {
    return { http_status: 0, found: false, error: "NETWORK_ERROR" };
  }
  if (response.status !== 200) return { http_status: response.status, found: false };

  let transaction;
  try { transaction = await response.json(); }
  catch { return { http_status: 200, found: false, error: "INVALID_JSON" }; }
  if (!transaction || typeof transaction !== "object" || Array.isArray(transaction)) {
    return { http_status: 200, found: false, error: "INVALID_RESPONSE" };
  }

  return {
    http_status: 200,
    found: true,
    code_matches: String(transaction.transaction_code || "").toUpperCase() === transactionCode,
    foreign_id_present: Boolean(String(transaction.foreign_transaction_id || "").trim()),
    foreign_id_matches: String(transaction.foreign_transaction_id || "") === foreignId,
    merchant_matches: String(transaction.merchant_code || "") === merchantCode,
    amount_matches: centsFromMajor(transaction.amount) === expectedCents,
    currency_matches: String(transaction.currency || "").toUpperCase() === "EUR",
    status: String(transaction.status || "").toUpperCase(),
    simple_status: String(transaction.simple_status || "").toUpperCase()
  };
}

export async function diagnoseSumupCorrelation(input, env, fetchImpl = globalThis.fetch) {
  const validated = validateDiagnosticInput(input);
  if (!validated) return { ok: false, error: "invalid_diagnostic_parameters" };
  const apiKey = String(env?.SUMUP_API_KEY || "").trim();
  const merchantCode = String(env?.SUMUP_MERCHANT_CODE || "").trim();
  if (!apiKey || !MERCHANT_CODE.test(merchantCode)) return { ok: false, error: "sumup_not_configured" };
  if (typeof fetchImpl !== "function") return { ok: false, error: "sumup_unavailable" };

  const context = { ...validated, apiKey, merchantCode };
  const byCode = await querySumup("transaction_code", validated.transactionCode, context, fetchImpl);
  const byForeignId = await querySumup("foreign_transaction_id", validated.foreignId, context, fetchImpl);
  return {
    ok: true,
    diagnostic: "SUMUP_CORRELATION_READ_ONLY",
    by_transaction_code: byCode,
    by_foreign_transaction_id: byForeignId
  };
}

export async function handleSumupCorrelationDiagnostic(request, env, authUser,
  fetchImpl = typeof env?.SUMUP_FETCH === "function" ? env.SUMUP_FETCH : globalThis.fetch) {
  if (!["admin", "administrateur", "administrator"].includes(String(authUser?.role || "").trim().toLowerCase())) {
    return json({ ok: false, error: "admin_required" }, 403);
  }
  if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, error: "payload_too_large" }, 413);
  }
  let input;
  try { input = JSON.parse(rawBody); }
  catch { return json({ ok: false, error: "invalid_json" }, 400); }
  const result = await diagnoseSumupCorrelation(input, env, fetchImpl);
  const status = result.error === "invalid_diagnostic_parameters" ? 400 :
    result.error === "sumup_not_configured" ? 503 :
    result.error === "sumup_unavailable" ? 503 : 200;
  return json(result, status);
}
