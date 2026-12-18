// Adaptation du contrat historique VosFactures. Les écritures sont désactivées par défaut.
const BASE = "https://lugdurum.vosfactures.fr";
const VAT_NOTICE = "TVA non applicable, art. 293 B du CGI";
const clean = value => String(value ?? "").trim();
const reply = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const invoiceView = invoice => ({
  id: clean(invoice?.id), number: invoice?.number ?? "", full_number: invoice?.full_number ?? invoice?.number ?? "",
  oid: clean(invoice?.oid), status: invoice?.status ?? "", issue_date: invoice?.issue_date ?? "",
  price_net: invoice?.price_net ?? invoice?.total_price_net ?? "",
  price_tax: invoice?.price_tax ?? "", price_gross: invoice?.price_gross ?? invoice?.total_price_gross ?? "",
  currency: invoice?.currency ?? "EUR", provider: "vosfactures"
});

export function normalizeInvoice(input, seller, documentId) {
  if (!input || typeof input !== "object" || !clean(input.buyer_name) || !clean(documentId) ||
      !seller?.name || !seller?.siret || !seller?.street || !seller?.postCode || !seller?.city || !seller?.country ||
      !Array.isArray(input.positions) || !input.positions.length || input.positions.length > 100) {
    throw new TypeError("invalid_invoice");
  }
  const date = clean(input.issue_date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw new TypeError("invalid_invoice_date");
  const positions = input.positions.map(position => {
    const name = clean(position?.name || position?.nom_produit || position?.libelle || position?.sku_id);
    const quantity = Number(position?.quantity ?? position?.quantite ?? 1);
    const tax = Number(position?.tax ?? position?.taux_tva ?? 0);
    const gross = Number(position?.total_price_gross ?? position?.total_ligne_ttc ?? position?.total_ttc);
    if (!name || !Number.isFinite(quantity) || quantity <= 0 || tax !== 0 || !Number.isFinite(gross) || gross < 0) {
      throw new TypeError("invalid_invoice_position");
    }
    return { name, quantity, tax: 0, total_price_gross: gross };
  });
  const lines = [...new Set(clean(input.description).split("\n").map(clean).filter(Boolean))];
  for (const line of ["SIRET : " + seller.siret, VAT_NOTICE]) if (!lines.includes(line)) lines.push(line);
  return {
    kind: "vat", oid: documentId, issue_date: date, sell_date: clean(input.sell_date || date),
    payment_to: clean(input.payment_to || date), seller_name: clean(seller.name),
    seller_tax_no: clean(seller.vatNo), seller_street: clean(seller.street), seller_post_code: clean(seller.postCode),
    seller_city: clean(seller.city), seller_country: clean(seller.country), buyer_name: clean(input.buyer_name),
    buyer_email: clean(input.buyer_email), buyer_tax_no: clean(input.buyer_tax_no),
    buyer_street: clean(input.buyer_street), buyer_post_code: clean(input.buyer_post_code),
    buyer_city: clean(input.buyer_city), description: lines.join("\n"), positions
  };
}

function sellerConfig(env) {
  return { name: env.LUGDURUM_SELLER_NAME, siret: env.LUGDURUM_SELLER_SIRET, vatNo: env.LUGDURUM_SELLER_VAT_NO,
    street: env.LUGDURUM_SELLER_STREET, postCode: env.LUGDURUM_SELLER_POST_CODE,
    city: env.LUGDURUM_SELLER_CITY, country: env.LUGDURUM_SELLER_COUNTRY };
}
async function fingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, "0")).join("");
}
async function provider(env, path, { method = "GET", body, query = {}, pdf = false } = {}, fetchImpl = fetch) {
  if (!env.VOSFACTURES_API_TOKEN) throw new Error("provider_not_configured");
  const url = new URL(path, BASE);
  if (method === "GET") {
    for (const [key, value] of Object.entries({ ...query, api_token: env.VOSFACTURES_API_TOKEN })) {
      url.searchParams.set(key, String(value));
    }
  }
  const response = await fetchImpl(url.toString(), {
    method, redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Accept: pdf ? "application/pdf" : "application/json", ...(method === "POST" ? { "content-type": "application/json" } : {}) },
    ...(method === "POST" ? { body: JSON.stringify({ ...body, api_token: env.VOSFACTURES_API_TOKEN }) } : {})
  });
  if (!response.ok) throw new Error("provider_unavailable");
  if (pdf) {
    if (!String(response.headers.get("content-type") || "").includes("application/pdf")) throw new Error("invalid_provider_pdf");
    return response;
  }
  return response.json();
}
async function findByOid(env, oid, fetchImpl) {
  const payload = await provider(env, "/invoices.json", { query: { oid } }, fetchImpl);
  const items = Array.isArray(payload) ? payload : payload?.invoices || payload?.data;
  if (!Array.isArray(items)) throw new Error("invalid_provider_response");
  return items.find(item => clean(item.oid) === oid) || null;
}
async function operation(env, id) {
  return env.DB.prepare("SELECT * FROM sync_operations WHERE operation_id = ?").bind(id).first();
}
async function reserve(env, id, type, user, hash) {
  const at = new Date().toISOString();
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO sync_operations(operation_id,operation_type,user_id,payload_json,payload_fingerprint,status,created_at,updated_at) VALUES (?,?,?,'{}',?,'reserved',?,?)"
  ).bind(id, type, user, hash, at, at).run();
  return Number(result.meta?.changes || 0) === 1;
}
async function setState(env, id, status, result) {
  await env.DB.prepare("UPDATE sync_operations SET status=?, result_json=?, updated_at=? WHERE operation_id=?")
    .bind(status, JSON.stringify(result), new Date().toISOString(), id).run();
}
async function confirmDocument(env, document, opId, invoice) {
  const view = invoiceView(invoice);
  if (!view.id || view.oid !== document.commande_id) throw new Error("invalid_provider_reference");
  if (view.price_gross !== "" && document.montant_ttc != null &&
      Math.round(Number(String(view.price_gross).replace(",", ".")) * 100) !==
      Math.round(Number(String(document.montant_ttc).replace(",", ".")) * 100)) throw new Error("provider_amount_mismatch");
  const at = new Date().toISOString();
  const results = await env.DB.batch([
    env.DB.prepare("UPDATE documents SET prestataire='vosfactures', prestataire_document_id=?, numero_document=?, statut='emise', " +
      "updated_at=?, _revision=_revision+1 WHERE document_id=? AND _revision=? AND COALESCE(prestataire_document_id,'')=''")
      .bind(view.id, String(view.full_number), at, document.document_id, document._revision),
    env.DB.prepare("UPDATE sync_operations SET status='confirmed',result_json=?,updated_at=? WHERE operation_id=? " +
      "AND EXISTS (SELECT 1 FROM documents WHERE document_id=? AND prestataire_document_id=?)")
      .bind(JSON.stringify(view), at, opId, document.document_id, view.id)
  ]);
  if (Number(results?.[1]?.meta?.changes || 0) !== 1) {
    await setState(env, opId, "provider_confirmed", view);
    return reply({ ok: false, error: "document_revision_conflict", requires_reconciliation: true }, 409);
  }
  return reply({ ok: true, invoice: view });
}

export async function handleVosFactures(request, env, user, fetchImpl = fetch) {
  if (user?.role !== "admin") return reply({ ok: false, error: "admin_only" }, 403);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v3\/admin\/vosfactures/, "");
  const writeEnabled = env.ENVIRONMENT === "development" && env.VOSFACTURES_WRITE_ENABLED === "true";
  if (!env.VOSFACTURES_API_TOKEN) return reply({ ok: false, error: "provider_not_configured" }, 503);
  try {
    if (request.method === "GET" && path === "/connection") {
      const result = await provider(env, "/invoices.json", { query: { per_page: 1 } }, fetchImpl);
      const items = Array.isArray(result) ? result : result?.invoices || result?.data;
      if (!Array.isArray(items)) throw new Error("invalid_provider_response");
      return reply({ ok: true, connected: true });
    }
    if (request.method === "GET" && path === "/invoices") {
      const page = Math.max(1, Math.min(10000, Number(url.searchParams.get("page")) || 1));
      const data = await provider(env, "/invoices.json", { query: { page } }, fetchImpl);
      const items = Array.isArray(data) ? data : data?.invoices || data?.data;
      if (!Array.isArray(items)) throw new Error("invalid_provider_response");
      return reply({ ok: true, invoices: items.map(invoiceView) });
    }
    const match = path.match(/^\/invoices\/([a-zA-Z0-9_-]+)(?:\/(pdf|send))?$/);
    if (match && request.method === "GET" && match[2] !== "send") {
      const id = match[1];
      if (match[2] === "pdf") {
        const response = await provider(env, "/invoices/" + id + ".pdf", { pdf: true }, fetchImpl);
        return new Response(response.body, { headers: { "content-type": "application/pdf", "cache-control": "no-store",
          "content-disposition": 'inline; filename="facture-' + id + '.pdf"' } });
      }
      const data = await provider(env, "/invoices/" + id + ".json", {}, fetchImpl);
      return reply({ ok: true, invoice: invoiceView(data) });
    }
    const reconcile = path.match(/^\/documents\/([a-zA-Z0-9_-]+)\/reconcile$/);
    if (request.method === "POST" && reconcile) {
      if (!writeEnabled || !env.DB) return reply({ ok: false, error: "invoice_write_disabled" }, 403);
      const input = await request.json().catch(() => null);
      const document = await env.DB.prepare("SELECT document_id,commande_id,statut,prestataire_document_id,montant_ttc,_revision FROM documents WHERE document_id=?")
        .bind(reconcile[1]).first();
      if (!document?.commande_id || !Number.isSafeInteger(input?.expected_revision) || input.expected_revision !== document._revision) {
        return reply({ ok: false, error: "document_revision_conflict" }, 409);
      }
      const id = "vosfactures:create:" + document.commande_id;
      const prior = await operation(env, id);
      if (!prior || !["uncertain", "provider_confirmed", "reserved"].includes(prior.status)) {
        return reply({ ok: false, error: "reconciliation_not_required" }, 409);
      }
      const found = await findByOid(env, document.commande_id, fetchImpl);
      if (!found) return reply({ ok: false, error: "provider_reference_not_found" }, 409);
      return await confirmDocument(env, document, id, found);
    }
    if (request.method !== "POST" || (path !== "/invoices" && !(match && match[2] === "send"))) {
      return reply({ ok: false, error: "route_not_found" }, 404);
    }
    if (!writeEnabled || !env.DB) return reply({ ok: false, error: "invoice_write_disabled" }, 403);
    if (match && match[2] === "send") {
      const invoiceId = match[1];
      const doc = await env.DB.prepare("SELECT document_id,email_envoye_at FROM documents WHERE prestataire='vosfactures' AND prestataire_document_id=?")
        .bind(invoiceId).first();
      if (!doc) return reply({ ok: false, error: "document_not_found" }, 404);
      if (doc.email_envoye_at) return reply({ ok: true, already_sent: true });
      const id = "vosfactures:send:" + doc.document_id;
      if (!await reserve(env, id, "invoice.send", user.user_id, invoiceId)) {
        const prior = await operation(env, id);
        return prior?.status === "confirmed" ? reply({ ok: true, already_sent: true }) :
          reply({ ok: false, error: "send_requires_reconciliation" }, 409);
      }
      try {
        await provider(env, "/invoices/" + invoiceId + "/send_by_email.json", { method: "POST", body: {} }, fetchImpl);
        await env.DB.batch([
          env.DB.prepare("UPDATE documents SET email_envoye_at=?,updated_at=?,_revision=_revision+1 WHERE document_id=?")
            .bind(new Date().toISOString(), new Date().toISOString(), doc.document_id),
          env.DB.prepare("UPDATE sync_operations SET status='confirmed',result_json='{}',updated_at=? WHERE operation_id=?")
            .bind(new Date().toISOString(), id)
        ]);
        return reply({ ok: true, sent: true });
      } catch {
        await setState(env, id, "uncertain", {});
        return reply({ ok: false, error: "send_requires_reconciliation" }, 409);
      }
    }
    const raw = await request.text();
    if (raw.length > 65536) return reply({ ok: false, error: "payload_too_large" }, 413);
    let input, invoice;
    try {
      input = JSON.parse(raw);
      if (!/^[a-zA-Z0-9_-]{1,120}$/.test(clean(input.document_id))) throw new Error();
    } catch { return reply({ ok: false, error: "invalid_invoice" }, 400); }
    const document = await env.DB.prepare("SELECT document_id,commande_id,statut,prestataire_document_id,numero_document,prestataire,montant_ttc,_revision FROM documents WHERE document_id=?")
      .bind(input.document_id).first();
    if (!document?.commande_id || !/^[a-zA-Z0-9_-]{1,120}$/.test(document.commande_id)) {
      return reply({ ok: false, error: "document_not_found" }, 404);
    }
    try {
      invoice = normalizeInvoice(input.invoice, sellerConfig(env), document.commande_id);
      const expectedCents = Math.round(Number(String(document.montant_ttc).replace(",", ".")) * 100);
      const actualCents = invoice.positions.reduce((sum, position) => sum + Math.round(position.total_price_gross * 100), 0);
      if (!Number.isSafeInteger(expectedCents) || expectedCents <= 0 || expectedCents !== actualCents) throw new Error();
    } catch { return reply({ ok: false, error: "invalid_invoice" }, 400); }
    const id = "vosfactures:create:" + document.commande_id;
    const hash = await fingerprint(invoice);
    const claimed = await reserve(env, id, "invoice.create", user.user_id, hash);
    if (!claimed) {
      const prior = await operation(env, id);
      if (prior?.payload_fingerprint !== hash) return reply({ ok: false, error: "invoice_payload_conflict" }, 409);
      if (prior.status === "confirmed") return reply({ ok: true, invoice: JSON.parse(prior.result_json), reused: true });
      return reply({ ok: false, error: "invoice_requires_reconciliation" }, 409);
    }
    const status = clean(document.statut).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (document.prestataire_document_id || document.numero_document ||
        !["brouillon", "projet", "a_emettre", "a emettre"].includes(status) ||
        (document.prestataire && document.prestataire !== "vosfactures")) {
      await setState(env, id, "blocked", {});
      return reply({ ok: false, error: "document_not_eligible_for_issue" }, 409);
    }
    try {
      const existing = await findByOid(env, document.commande_id, fetchImpl);
      const created = existing || await provider(env, "/invoices.json", { method: "POST", body: { invoice } }, fetchImpl);
      return await confirmDocument(env, document, id, created);
    } catch {
      await setState(env, id, "uncertain", {});
      return reply({ ok: false, error: "invoice_requires_reconciliation" }, 409);
    }
  } catch {
    return reply({ ok: false, error: "provider_unavailable" }, 503);
  }
}
