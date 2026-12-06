const FOREIGN_TX_ID = /^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const MERCHANT_CODE = /^[a-zA-Z0-9_-]{4,32}$/;
const TERMINAL_FAILURES = new Set([
  "REFUNDED", "CHARGEBACK", "CHARGE_BACK", "CANCELLED", "FAILED", "NON_COLLECTION"
]);
const REVERSAL_EVENTS = new Set([...TERMINAL_FAILURES, "REFUND"]);

const centsFromMajor = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round(amount * 100);
  return Math.abs(amount * 100 - cents) < 0.00001 ? cents : null;
};

function result(verified, status, extra = {}) {
  return { verified, status, ...extra };
}

export async function verifySumupTransaction(attempt, env, fetchImpl = globalThis.fetch) {
  const id = String(attempt?.foreign_tx_id || "");
  const cents = Number(attempt?.amount_cents);
  if (!FOREIGN_TX_ID.test(id) || !Number.isSafeInteger(cents) || cents <= 0 || cents > 1000000 ||
      String(attempt?.currency || "").toUpperCase() !== "EUR") {
    return result(false, "INVALID_REQUEST");
  }

  const apiKey = String(env?.SUMUP_API_KEY || "").trim();
  const merchantCode = String(env?.SUMUP_MERCHANT_CODE || "").trim();
  if (!apiKey || !MERCHANT_CODE.test(merchantCode)) return result(false, "NOT_CONFIGURED");
  if (typeof fetchImpl !== "function") return result(false, "UNAVAILABLE", { retryable: true });

  const url = new URL(`https://api.sumup.com/v2.1/merchants/${encodeURIComponent(merchantCode)}/transactions`);
  url.searchParams.set("foreign_transaction_id", id);
  let response;
  try {
    const signal = typeof globalThis.AbortSignal?.timeout === "function" ? globalThis.AbortSignal.timeout(6000) : undefined;
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      redirect: "manual",
      ...(signal ? { signal } : {})
    });
  } catch {
    return result(false, "UNAVAILABLE", { retryable: true });
  }

  if (response.status === 404) return result(false, "NOT_FOUND", { retryable: true });
  if (response.status === 401 || response.status === 403) return result(false, "NOT_AUTHORIZED");
  if (response.status !== 200) return result(false, "UNAVAILABLE", { retryable: response.status >= 500 });

  let transaction;
  try { transaction = await response.json(); }
  catch { return result(false, "UNAVAILABLE", { retryable: true }); }
  if (!transaction || typeof transaction !== "object" || Array.isArray(transaction)) {
    return result(false, "UNAVAILABLE", { retryable: true });
  }

  const returnedCents = centsFromMajor(transaction.amount);
  if (String(transaction.foreign_transaction_id || "") !== id ||
      String(transaction.merchant_code || "") !== merchantCode ||
      String(transaction.currency || "").toUpperCase() !== "EUR" || returnedCents !== cents) {
    return result(false, "MISMATCH");
  }

  const paymentStatus = String(transaction.status || "").toUpperCase();
  const simpleStatus = String(transaction.simple_status || "").toUpperCase();
  const hasRefundedAmount = transaction.refunded_amount !== undefined && transaction.refunded_amount !== null && transaction.refunded_amount !== "";
  const refundedCents = centsFromMajor(transaction.refunded_amount ?? 0);
  const events = Array.isArray(transaction.events) ? transaction.events :
    Array.isArray(transaction.transaction_events) ? transaction.transaction_events : [];
  const hasReversalEvent = events.some((event) => REVERSAL_EVENTS.has(
    String(event?.type || event?.event_type || event?.status || "").toUpperCase()
  ));

  if (TERMINAL_FAILURES.has(paymentStatus) || TERMINAL_FAILURES.has(simpleStatus) ||
      (hasRefundedAmount && refundedCents === null) || (refundedCents !== null && refundedCents > 0) || hasReversalEvent) {
    if (hasRefundedAmount && refundedCents === null) return result(false, "UNAVAILABLE", { retryable: true });
    const failure = TERMINAL_FAILURES.has(simpleStatus) ? simpleStatus :
      TERMINAL_FAILURES.has(paymentStatus) ? paymentStatus : "REFUNDED";
    return result(false, failure);
  }

  if (paymentStatus === "SUCCESSFUL" && ["", "SUCCESSFUL", "PAID_OUT"].includes(simpleStatus)) {
    return result(true, "SUCCESSFUL", {
      foreign_tx_id: id,
      transaction_code: String(transaction.transaction_code || "").slice(0, 32)
    });
  }

  return result(false, paymentStatus || simpleStatus || "PENDING", {
    retryable: paymentStatus === "PENDING" || simpleStatus === "PENDING" || !paymentStatus
  });
}
