/* Helpers communs pour ventiler une transaction sans la compter plusieurs fois. */
(() => {
  "use strict";

  const toCents = (value) => {
    if (typeof value === "number" && Number.isFinite(value)) return Math.round(value * 100);
    const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
    if (!text) return 0;
    const valueNumber = Number(text);
    return Number.isFinite(valueNumber) ? Math.round(valueNumber * 100) : 0;
  };

  const getBreakdown = (transaction = {}) => {
    const totalCents = toCents(transaction.total_encaisse_ttc ?? transaction.total_encaisse ?? transaction.total_catalogue_ttc ?? 0);
    const explicit = ["montant_esp", "montant_cb", "montant_chq"];
    if (explicit.some((key) => transaction[key] !== "" && transaction[key] != null)) {
      return {
        ESP: toCents(transaction.montant_esp),
        CB: toCents(transaction.montant_cb),
        CHQ: toCents(transaction.montant_chq)
      };
    }
    const mode = String(transaction.mode_paiement || transaction.paiement_provider || transaction.source || "").trim().toUpperCase();
    if (["ESP", "ESPECES", "WEBAPP_ESPECES"].includes(mode)) return { ESP: totalCents, CB: 0, CHQ: 0 };
    if (["CB", "SUMUP", "WEBAPP_CB_MANUEL", "EXTERNE"].includes(mode)) return { ESP: 0, CB: totalCents, CHQ: 0 };
    if (["CHQ", "CHEQUE", "WEBAPP_CHEQUE"].includes(mode)) return { ESP: 0, CB: 0, CHQ: totalCents };
    return { ESP: 0, CB: 0, CHQ: 0 };
  };

  const getAmountFor = (transaction, key) => getBreakdown(transaction)[key] / 100;
  const validateSplit = (totalCents, cashCents, chequeCents) => {
    const validInputs = [totalCents, cashCents, chequeCents].every(Number.isSafeInteger) &&
      totalCents >= 0 && cashCents >= 0 && chequeCents >= 0;
    const cbCents = validInputs ? totalCents - cashCents - chequeCents : -1;
    const methods = validInputs ? [cashCents, chequeCents, cbCents].filter((amount) => amount > 0).length : 0;
    return { valid: validInputs && cbCents >= 0 && methods >= 2, cbCents, remainingCents: validInputs ? totalCents - cashCents - chequeCents - Math.max(0, cbCents) : totalCents, methods };
  };
  const isPartial = (transaction = {}) => {
    const status = String(transaction.paiement_statut || "").trim().toUpperCase();
    const b = getBreakdown(transaction);
    const paid = b.ESP + b.CB + b.CHQ;
    return status === "PARTIELLEMENT_PAYE" || (String(transaction.mode_paiement || "").toUpperCase() === "MIXTE" && paid > 0 && paid < toCents(transaction.total_encaisse_ttc ?? transaction.total_catalogue_ttc));
  };

  window.LugdurumPayment = Object.freeze({ toCents, getBreakdown, getAmountFor, isPartial, validateSplit });
})();
