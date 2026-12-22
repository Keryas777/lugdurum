/* Contrat commun du point d'entrée direct et des vues de consultation. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LugdurumDirect = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const cents = (v) => {
    const s = String(v ?? "").trim().replace(",", ".");
    if (!/^\d+(?:\.\d{0,2})?$/.test(s)) throw new Error("Montant invalide.");
    const n = Math.round(Number(s) * 100);
    if (!Number.isSafeInteger(n)) throw new Error("Montant invalide.");
    return n;
  };
  const parisDate = (date = new Date()) => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type).value;
    return get("year") + "-" + get("month") + "-" + get("day");
  };
  const payment = (id, saleId, date, mode, parts, actor, provider = "", reference = "") => {
    const total = Object.values(parts).reduce((sum, value) => sum + cents(value), 0);
    if (!total) throw new Error("Le règlement doit être supérieur à zéro.");
    return { paiement_id: id, transaction_id: saleId, date_paiement: date, mode_paiement: mode,
      montant: total / 100, repartition_json: JSON.stringify(parts), provider, reference,
      recorded_by: actor, created_at: new Date().toISOString() };
  };
  const bundle = (tx, meta) => {
    const total = cents(tx.total_encaisse_ttc);
    const catalog = cents(tx.total_catalogue_ttc);
    if (total > catalog) throw new Error("Le montant de vente dépasse le total du panier.");
    let parts = {};
    if (meta.recording === "partial") {
      const paid = cents(meta.partialAmount);
      if (!paid || paid >= total) throw new Error("Le règlement partiel doit être compris entre zéro et le total.");
      parts[meta.partialMode] = paid / 100;
    } else if (meta.recording !== "unpaid" && total > 0) {
      if (tx.mode_paiement === "MIXTE") {
        parts = { ESP: Number(tx.montant_esp || 0), CB: Number(tx.montant_cb || 0), CHQ: Number(tx.montant_chq || 0) };
      } else parts[tx.mode_paiement] = total / 100;
    }
    const now = tx.created_at;
    const sale = { transaction_id: tx.transaction_id, date_vente: meta.date, date_heure: tx.date_heure,
      user_id: meta.seller, recorded_by: meta.actor, canal: "DIRECT", client: meta.client || "",
      note: meta.note || "", total_catalogue_ttc: catalog / 100, remise_totale: (catalog-total)/100,
      total_vente_ttc: total / 100, detail_ticket: tx.detail_ticket, statut: "validee", revision: 1,
      created_at: now, updated_at: tx.updated_at, source: "VENTE_DIRECTE" };
    const lines = (tx.lignes || []).map((line) => ({
      ligne_id: line.ligne_id, transaction_id: tx.transaction_id, revision: 1, sku_id: line.sku_id,
      parfum_code: line.parfum_code, parfum_nom: line.parfum_nom, format_cl: line.format_cl,
      quantite: line.quantite, prix_unitaire_ttc: line.prix_unitaire_ttc, prix_unitaire_ht: line.prix_unitaire_ht,
      taux_tva: line.taux_tva, total_catalogue_ligne_ttc: line.total_catalogue_ligne_ttc,
      total_catalogue_ligne_ht: line.total_catalogue_ligne_ht, cout_unitaire: line.cout_unitaire,
      marge_brute_ligne: line.marge_brute_ligne, note: line.note, created_at: line.created_at
    }));
    const payments = Object.values(parts).some(v => cents(v) > 0)
      ? [payment(tx.transaction_id + "_P01", tx.transaction_id, (meta.paymentDate || meta.date), meta.recording === "partial" ? meta.partialMode : tx.mode_paiement,
          parts, meta.actor, tx.paiement_provider || "", tx.sumup_foreign_tx_id || "")] : [];
    payments.forEach(p => { p.created_at = now; });
    return { sale, lines, payments };
  };
  const summarize = (data) => (data?.ventes || []).map(sale => {
    const payments = (data.reglements || []).filter(p => p.transaction_id === sale.transaction_id);
    const paid = payments.reduce((sum, p) => sum + cents(p.montant), 0);
    const total = cents(sale.total_vente_ttc);
    return { ...sale, payments, lines: (data.lignes || []).filter(l => l.transaction_id === sale.transaction_id),
      paid: paid / 100, due: (total-paid)/100, paymentStatus: paid === total ? "Réglée" : paid ? "Partielle" : "À régler" };
  });
  return { cents, parisDate, payment, bundle, summarize };
});
