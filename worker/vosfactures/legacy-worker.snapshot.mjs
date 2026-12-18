export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);

    try {
      if (request.method === "OPTIONS") {
        return handleOptions(request, env);
      }

      const url = new URL(request.url);
      const pathname = normalizePath(url.pathname);

      if (request.method === "GET" && pathname === "/health") {
        return jsonResponse(
          {
            ok: true,
            service: "lugdurum-facturation-worker",
            provider: "vosfactures",
            version: "2",
            timestamp: new Date().toISOString()
          },
          200,
          corsHeaders
        );
      }

      const authError = checkAuth(request, env);

      if (authError) {
        return errorResponse(authError, 401, corsHeaders);
      }

      if (request.method === "POST" && pathname === "/invoices") {
        return await handleCreateInvoice(request, env, corsHeaders);
      }

      if (request.method === "GET" && pathname === "/invoices") {
        return await handleListInvoices(request, env, corsHeaders);
      }

      const pdfMatch = pathname.match(/^\/invoices\/([^/]+)\/pdf$/);

      if (request.method === "GET" && pdfMatch) {
        return await handleGetInvoicePdf(pdfMatch[1], env, corsHeaders);
      }

      const sendMatch = pathname.match(/^\/invoices\/([^/]+)\/send$/);

      if (request.method === "POST" && sendMatch) {
        return await handleSendInvoiceByEmail(sendMatch[1], env, corsHeaders);
      }

      const invoiceMatch = pathname.match(/^\/invoices\/([^/]+)$/);

      if (request.method === "GET" && invoiceMatch) {
        return await handleGetInvoice(invoiceMatch[1], env, corsHeaders);
      }

      return errorResponse("Route facturation inconnue.", 404, corsHeaders);
    } catch (error) {
      return errorResponse(
        error?.message || "Erreur interne du Worker facturation.",
        error?.status || 500,
        corsHeaders,
        {
          provider_payload: error?.provider_payload || null
        }
      );
    }
  }
};

const DEFAULT_BASE_URL = "https://lugdurum.vosfactures.fr";
const DEFAULT_ALLOWED_ORIGIN = "https://keryas777.github.io";

const TVA_FRANCHISE_MENTION = "TVA non applicable, art. 293 B du CGI";

const DEFAULT_SELLER = {
  name: "BOURBON ANTHONY (LUGDURUM)",
  siret: "89045177600011",
  vat_no: "FR75890451776",
  street: "18 ALLEE DES MONTS D'OR",
  post_code: "69410",
  city: "CHAMPAGNE-AU-MONT-D'OR",
  country: "France"
};

const normalizePath = (pathname) => {
  const clean = String(pathname || "/").replace(/\/+$/, "");
  return clean || "/";
};

const cleanString = (value) => String(value ?? "").trim();

const cleanIdentifier = (value) => cleanString(value).replace(/\s+/g, "");

const toArray = (value) => (Array.isArray(value) ? value : []);

const todayIso = () => new Date().toISOString().slice(0, 10);

const getBaseUrl = (env) =>
  cleanString(env.VOSFACTURES_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");

const getAllowedOrigin = (env) =>
  cleanString(env.ALLOWED_ORIGIN || DEFAULT_ALLOWED_ORIGIN);

const isAllowedOrigin = (origin, env) => {
  if (!origin) return true;

  const allowedOrigin = getAllowedOrigin(env);

  return (
    origin === allowedOrigin ||
    origin === "http://localhost:8787" ||
    origin.startsWith("http://127.0.0.1:")
  );
};

const buildCorsHeaders = (request, env) => {
  const origin = request.headers.get("Origin") || "";
  const allowedOrigin = getAllowedOrigin(env);

  return {
    "Access-Control-Allow-Origin": isAllowedOrigin(origin, env)
      ? origin || allowedOrigin
      : allowedOrigin,
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Accept,X-Lugdurum-Key",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
};

const handleOptions = (request, env) => {
  const origin = request.headers.get("Origin") || "";

  if (!isAllowedOrigin(origin, env)) {
    return new Response(null, {
      status: 403,
      headers: buildCorsHeaders(request, env)
    });
  }

  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(request, env)
  });
};

const jsonResponse = (payload, status = 200, corsHeaders = {}) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json;charset=utf-8",
      "Cache-Control": "no-store"
    }
  });

const errorResponse = (message, status = 500, corsHeaders = {}, extra = {}) =>
  jsonResponse(
    {
      ok: false,
      error: message,
      ...extra
    },
    status,
    corsHeaders
  );

const checkAuth = (request, env) => {
  const expected = cleanString(env.LUGDURUM_FACTURATION_KEY);
  const received = cleanString(request.headers.get("X-Lugdurum-Key"));

  if (!expected) {
    return "Secret LUGDURUM_FACTURATION_KEY manquant côté Cloudflare.";
  }

  if (!received || received !== expected) {
    return "Accès facturation refusé.";
  }

  return "";
};

const assertVosFacturesConfig = (env) => {
  if (!cleanString(env.VOSFACTURES_API_TOKEN)) {
    const error = new Error("Secret VOSFACTURES_API_TOKEN manquant côté Cloudflare.");
    error.status = 500;
    throw error;
  }
};

const getSellerConfig = (env = {}) => ({
  name: cleanString(env.LUGDURUM_SELLER_NAME || DEFAULT_SELLER.name),
  siret: cleanIdentifier(env.LUGDURUM_SELLER_SIRET || DEFAULT_SELLER.siret),
  vat_no: cleanIdentifier(env.LUGDURUM_SELLER_VAT_NO || DEFAULT_SELLER.vat_no),
  street: cleanString(env.LUGDURUM_SELLER_STREET || DEFAULT_SELLER.street),
  post_code: cleanString(env.LUGDURUM_SELLER_POST_CODE || DEFAULT_SELLER.post_code),
  city: cleanString(env.LUGDURUM_SELLER_CITY || DEFAULT_SELLER.city),
  country: cleanString(env.LUGDURUM_SELLER_COUNTRY || DEFAULT_SELLER.country)
});

const appendUniqueLine = (lines, value) => {
  const clean = cleanString(value);

  if (!clean) return;

  const alreadyExists = lines.some(
    (line) => cleanString(line).toLowerCase() === clean.toLowerCase()
  );

  if (!alreadyExists) {
    lines.push(clean);
  }
};

const buildInvoiceDescription = (currentDescription, seller) => {
  const lines = [];

  cleanString(currentDescription)
    .split("\n")
    .map(cleanString)
    .filter(Boolean)
    .forEach((line) => appendUniqueLine(lines, line));

  if (seller.siret) {
    appendUniqueLine(lines, `SIRET : ${seller.siret}`);
  }

  appendUniqueLine(lines, TVA_FRANCHISE_MENTION);

  return lines.join("\n");
};

const parseRequestJson = async (request) => {
  try {
    return await request.json();
  } catch {
    const error = new Error("Corps JSON invalide.");
    error.status = 400;
    throw error;
  }
};

const buildVosFacturesUrl = (env, path, query = {}) => {
  const url = new URL(path, `${getBaseUrl(env)}/`);

  Object.entries(query || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    url.searchParams.set(key, String(value));
  });

  return url;
};

const readVosFacturesResponse = async (response, action) => {
  const rawText = await response.text();

  let payload = rawText;

  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    payload = rawText;
  }

  if (!response.ok) {
    const message =
      payload?.message ||
      payload?.error ||
      payload?.errors ||
      `Erreur VosFactures HTTP ${response.status} sur ${action}.`;

    const error = new Error(
      typeof message === "string" ? message : JSON.stringify(message)
    );

    error.status = response.status;
    error.provider_payload = payload;
    throw error;
  }

  return payload;
};

const vosGetJson = async (env, path, query = {}, action = "vosGetJson") => {
  assertVosFacturesConfig(env);

  const url = buildVosFacturesUrl(env, path, {
    ...query,
    api_token: env.VOSFACTURES_API_TOKEN
  });

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: {
      "Accept": "application/json"
    }
  });

  return readVosFacturesResponse(response, action);
};

const vosPostJson = async (env, path, body = {}, action = "vosPostJson") => {
  assertVosFacturesConfig(env);

  const url = buildVosFacturesUrl(env, path);

  const response = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      api_token: env.VOSFACTURES_API_TOKEN,
      ...body
    })
  });

  return readVosFacturesResponse(response, action);
};

const getInvoicesArray = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.invoices)) return payload.invoices;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

const pickInvoice = (invoice = {}) => {
  const id = cleanString(invoice.id);

  return {
    id,
    number: invoice.number ?? "",
    full_number: invoice.full_number ?? invoice.number ?? "",
    oid: invoice.oid ?? "",
    kind: invoice.kind ?? "",
    status: invoice.status ?? "",
    issue_date: invoice.issue_date ?? "",
    sell_date: invoice.sell_date ?? "",
    payment_to: invoice.payment_to ?? "",

    seller_name: invoice.seller_name ?? "",
    seller_tax_no: invoice.seller_tax_no ?? "",
    seller_city: invoice.seller_city ?? "",

    buyer_name: invoice.buyer_name ?? "",
    buyer_tax_no: invoice.buyer_tax_no ?? "",
    buyer_email: invoice.buyer_email ?? "",

    price_net: invoice.price_net ?? invoice.total_price_net ?? "",
    price_tax: invoice.price_tax ?? "",
    price_gross: invoice.price_gross ?? invoice.total_price_gross ?? "",
    currency: invoice.currency ?? "EUR",

    pdf_path: id ? `/invoices/${encodeURIComponent(id)}/pdf` : "",
    provider: "vosfactures"
  };
};

const findInvoiceByOid = async (env, oid) => {
  const cleanOid = cleanString(oid);

  if (!cleanOid) return null;

  const result = await vosGetJson(
    env,
    "/invoices.json",
    {
      oid: cleanOid
    },
    "findInvoiceByOid"
  );

  return (
    getInvoicesArray(result).find((invoice) => cleanString(invoice.oid) === cleanOid) ||
    null
  );
};

const normalizePosition = (position, index) => {
  const source = position || {};
  const copy = {
    ...source
  };

  delete copy.api_token;
  delete copy.id;

  copy.name = cleanString(
    source.name ||
      source.nom_produit ||
      source.produit_nom ||
      source.libelle ||
      source.sku_id
  );

  if (!copy.name) {
    const error = new Error(`Nom manquant sur la ligne ${index + 1}.`);
    error.status = 400;
    throw error;
  }

  copy.quantity = Number(source.quantity ?? source.quantite ?? 1);

  if (!Number.isFinite(copy.quantity) || copy.quantity <= 0) {
    const error = new Error(`Quantité invalide sur la ligne ${index + 1}.`);
    error.status = 400;
    throw error;
  }

  copy.tax = Number(source.tax ?? source.taux_tva ?? 0);

  if (!Number.isFinite(copy.tax)) {
    copy.tax = 0;
  }

  const grossValue =
    source.total_price_gross ??
    source.total_ligne_ttc ??
    source.total_ttc ??
    source.price_gross;

  const netValue =
    source.total_price_net ??
    source.total_ligne_ht ??
    source.total_ht ??
    source.price_net;

  if (grossValue !== undefined && grossValue !== null && grossValue !== "") {
    copy.total_price_gross = Number(grossValue);

    if (!Number.isFinite(copy.total_price_gross)) {
      const error = new Error(`Montant TTC invalide sur la ligne ${index + 1}.`);
      error.status = 400;
      throw error;
    }
  } else if (netValue !== undefined && netValue !== null && netValue !== "") {
    copy.total_price_net = Number(netValue);

    if (!Number.isFinite(copy.total_price_net)) {
      const error = new Error(`Montant HT invalide sur la ligne ${index + 1}.`);
      error.status = 400;
      throw error;
    }
  } else {
    const error = new Error(`Prix manquant sur la ligne ${index + 1}.`);
    error.status = 400;
    throw error;
  }

  return copy;
};

const normalizeInvoice = (payload = {}, env = {}) => {
  const source = payload.invoice || payload;

  if (!source || typeof source !== "object") {
    const error = new Error("Payload facture invalide.");
    error.status = 400;
    throw error;
  }

  const seller = getSellerConfig(env);

  const invoice = {
    ...source
  };

  delete invoice.api_token;
  delete invoice.id;
  delete invoice.user_id;
  delete invoice.token;

  const issueDate = cleanString(invoice.issue_date || todayIso());

  invoice.kind = cleanString(invoice.kind || "vat");
  invoice.number = invoice.number ?? null;

  invoice.seller_name = cleanString(invoice.seller_name || seller.name);
  invoice.seller_tax_no = cleanString(invoice.seller_tax_no || seller.vat_no);
  invoice.seller_street = cleanString(invoice.seller_street || seller.street);
  invoice.seller_post_code = cleanString(invoice.seller_post_code || seller.post_code);
  invoice.seller_city = cleanString(invoice.seller_city || seller.city);
  invoice.seller_country = cleanString(invoice.seller_country || seller.country);

  invoice.issue_date = issueDate;
  invoice.sell_date = cleanString(invoice.sell_date || issueDate);
  invoice.payment_to = cleanString(invoice.payment_to || issueDate);

  invoice.buyer_name = cleanString(invoice.buyer_name);

  if (!invoice.buyer_name) {
    const error = new Error("Le nom du client est obligatoire.");
    error.status = 400;
    throw error;
  }

  invoice.buyer_email = cleanString(invoice.buyer_email);
  invoice.buyer_tax_no = cleanString(invoice.buyer_tax_no);
  invoice.buyer_street = cleanString(invoice.buyer_street);
  invoice.buyer_post_code = cleanString(invoice.buyer_post_code);
  invoice.buyer_city = cleanString(invoice.buyer_city);
  invoice.oid = cleanString(invoice.oid);

  invoice.description = buildInvoiceDescription(invoice.description, seller);

  invoice.positions = toArray(invoice.positions).map(normalizePosition);

  if (invoice.positions.length === 0) {
    const error = new Error("La facture doit contenir au moins une ligne.");
    error.status = 400;
    throw error;
  }

  return invoice;
};

const handleCreateInvoice = async (request, env, corsHeaders) => {
  const payload = await parseRequestJson(request);
  const invoice = normalizeInvoice(payload, env);

  if (invoice.oid) {
    const existing = await findInvoiceByOid(env, invoice.oid);

    if (existing) {
      return jsonResponse(
        {
          ok: true,
          reused: true,
          data: {
            ...pickInvoice(existing),
            reused: true
          }
        },
        200,
        corsHeaders
      );
    }
  }

  const created = await vosPostJson(
    env,
    "/invoices.json",
    {
      invoice
    },
    "createInvoice"
  );

  return jsonResponse(
    {
      ok: true,
      reused: false,
      data: {
        ...pickInvoice(created),
        reused: false
      }
    },
    201,
    corsHeaders
  );
};

const handleListInvoices = async (request, env, corsHeaders) => {
  const url = new URL(request.url);
  const oid = cleanString(url.searchParams.get("oid"));

  const result = await vosGetJson(
    env,
    "/invoices.json",
    oid ? { oid } : {},
    "listInvoices"
  );

  const invoices = getInvoicesArray(result)
    .filter((invoice) => !oid || cleanString(invoice.oid) === oid)
    .map(pickInvoice);

  return jsonResponse(
    {
      ok: true,
      data: invoices
    },
    200,
    corsHeaders
  );
};

const handleGetInvoice = async (invoiceId, env, corsHeaders) => {
  const id = cleanString(invoiceId);

  if (!id) {
    return errorResponse("ID facture manquant.", 400, corsHeaders);
  }

  const invoice = await vosGetJson(
    env,
    `/invoices/${encodeURIComponent(id)}.json`,
    {},
    "getInvoice"
  );

  return jsonResponse(
    {
      ok: true,
      data: pickInvoice(invoice)
    },
    200,
    corsHeaders
  );
};

const handleGetInvoicePdf = async (invoiceId, env, corsHeaders) => {
  assertVosFacturesConfig(env);

  const id = cleanString(invoiceId);

  if (!id) {
    return errorResponse("ID facture manquant.", 400, corsHeaders);
  }

  const url = buildVosFacturesUrl(
    env,
    `/invoices/${encodeURIComponent(id)}.pdf`,
    {
      api_token: env.VOSFACTURES_API_TOKEN
    }
  );

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: {
      "Accept": "application/pdf"
    }
  });

  if (!response.ok) {
    let message = `Téléchargement PDF impossible : HTTP ${response.status}.`;

    try {
      const text = await response.text();
      if (text) message = text.slice(0, 500);
    } catch {
      // Réponse illisible.
    }

    return errorResponse(message, response.status, corsHeaders);
  }

  const pdf = await response.arrayBuffer();

  return new Response(pdf, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="facture-${id}.pdf"`,
      "Cache-Control": "no-store"
    }
  });
};

const handleSendInvoiceByEmail = async (invoiceId, env, corsHeaders) => {
  const id = cleanString(invoiceId);

  if (!id) {
    return errorResponse("ID facture manquant.", 400, corsHeaders);
  }

  const result = await vosPostJson(
    env,
    `/invoices/${encodeURIComponent(id)}/send_by_email.json`,
    {},
    "sendInvoiceByEmail"
  );

  return jsonResponse(
    {
      ok: true,
      data: result || {
        sent: true
      }
    },
    200,
    corsHeaders
  );
};