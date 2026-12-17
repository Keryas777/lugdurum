// Généré par ops/generate-v3-legacy-utilities.cjs depuis 09_utils.js.
import { utilsString, utilsNumber, utilsBoolean, utilsArray, utilsObject, hasOwn, isBlank, coalesce, parseJson, parseJsonArray, parseJsonObject, stringifyJsonCell, normalizeText, normalizeKey, slugify, indexBy, groupBy, uniqueBy, mergeByKey, chunkArray, sumBy, cleanObject, removeEmptyKeys, pickKeys, omitKeys, shallowClone, toArray_, toObject_, toString_, toNumber_, toBoolean_, parseJson_, parseJsonArray_, parseJsonObject_, normalizeKey_, slugify_, chunkArray_, indexBy_, groupBy_, uniqueBy_, cleanObject_, removeEmptyKeys_ } from "./legacy-utils.mjs";
const UTILS_VERSION = "V16_UTILS_SPLIT";
const Session = { getScriptTimeZone: () => "Europe/Paris" };
const Utilities = {
  getUuid: () => crypto.randomUUID(),
  formatDate(date, zone, pattern) {
    if (pattern !== "yyyy-MM-dd") throw new TypeError("unsupported_date_pattern");
    const parts = Object.fromEntries(new Intl.DateTimeFormat("fr-CA", { timeZone: zone,
      year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date).map(p => [p.type, p.value]));
    return parts.year + "-" + parts.month + "-" + parts.day;
  }
};
const ContentService = {
  MimeType: { JSON: "application/json", TEXT: "text/plain", JAVASCRIPT: "application/javascript" },
  createTextOutput(text) {
    return { setMimeType(type) { return new Response(text, { headers: {
      "content-type": type + "; charset=utf-8", "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    } }); } };
  }
};
export function makeSuccessResponse(data, meta) {
  var payload = {
    ok: true,
    data: data === undefined ? null : data
  };

  if (meta && typeof meta === "object") {
    Object.keys(meta).forEach(function(key) {
      payload[key] = meta[key];
    });
  }

  return payload;
}

export function makeErrorResponse(error, extra) {
  var message =
    error && error.message
      ? error.message
      : String(error || "Erreur inconnue");

  var payload = {
    ok: false,
    error: message
  };

  if (error && error.stack) {
    payload.stack = String(error.stack);
  }

  if (extra && typeof extra === "object") {
    Object.keys(extra).forEach(function(key) {
      payload[key] = extra[key];
    });
  }

  return payload;
}

export function outputJson(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

export function outputText(text) {
  return ContentService
    .createTextOutput(String(text || ""))
    .setMimeType(ContentService.MimeType.TEXT);
}

export function outputJsonp(callback, payload) {
  var safeCallback = sanitizeJsonpCallback(callback);

  if (!safeCallback) {
    return outputJson(payload);
  }

  return ContentService
    .createTextOutput(
      safeCallback + "(" + JSON.stringify(payload) + ");"
    )
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

export function sanitizeJsonpCallback(callback) {
  var value = String(callback || "").trim();

  if (!value) return "";

  if (!/^[A-Za-z_$][0-9A-Za-z_$]*(\.[A-Za-z_$][0-9A-Za-z_$]*)*$/.test(value)) {
    return "";
  }

  return value;
}

export function respondSuccess(data, meta, callback) {
  var payload = makeSuccessResponse(data, meta);

  return callback
    ? outputJsonp(callback, payload)
    : outputJson(payload);
}

export function respondError(error, extra, callback) {
  var payload = makeErrorResponse(error, extra);

  return callback
    ? outputJsonp(callback, payload)
    : outputJson(payload);
}

export function getRequestParams(e) {
  if (!e) return {};

  var params = {};

  if (e.parameter && typeof e.parameter === "object") {
    Object.keys(e.parameter).forEach(function(key) {
      params[key] = e.parameter[key];
    });
  }

  return params;
}

export function getRequestAction(e) {
  var params = getRequestParams(e);
  var body = parsePostBody(e, {});

  return utilsString(
    params.action ||
    body.action ||
    ""
  );
}

export function getRequestCallback(e) {
  var params = getRequestParams(e);

  return utilsString(
    params.callback ||
    params.jsonp ||
    ""
  );
}

export function parsePostBody(e, fallback) {
  var safeFallback = fallback === undefined ? {} : fallback;

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return safeFallback;
    }

    var raw = String(e.postData.contents || "").trim();

    if (!raw) return safeFallback;

    return JSON.parse(raw);
  } catch (error) {
    return safeFallback;
  }
}

export function parsePostPayload(e) {
  return parsePostBody(e, {});
}

export function getParam(e, key, fallback) {
  var params = getRequestParams(e);

  if (params[key] === undefined || params[key] === null || params[key] === "") {
    return fallback === undefined ? "" : fallback;
  }

  return params[key];
}

export function getParamArray(e, key) {
  var value = getParam(e, key, "");

  if (Array.isArray(value)) return value;

  return splitCsv(value);
}

export function splitCsv(value) {
  if (Array.isArray(value)) return value;

  return String(value || "")
    .split(",")
    .map(function(item) {
      return utilsString(item);
    })
    .filter(Boolean);
}

export function nowIso() {
  return new Date().toISOString();
}

export function todayIso() {
  return formatDateIso(new Date());
}

export function formatDateIso(value) {
  var date = toDate(value);

  if (!date) return "";

  return Utilities.formatDate(
    date,
    Session.getScriptTimeZone(),
    "yyyy-MM-dd"
  );
}

export function formatDateTimeIso(value) {
  var date = toDate(value);

  if (!date) return "";

  return date.toISOString();
}

export function toDate(value) {
  if (!value) return null;

  if (value instanceof Date && !isNaN(value.getTime())) {
    return value;
  }

  var raw = String(value || "").trim();

  if (!raw) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    var parts = raw.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  }

  var date = new Date(raw);

  return isNaN(date.getTime()) ? null : date;
}

export function addDays(dateValue, days) {
  var date = toDate(dateValue);

  if (!date) return null;

  var copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + Number(days || 0));

  return copy;
}

export function getDateRangeIso(startIso, endIso, maxDays) {
  var start = toDate(startIso);
  var end = toDate(endIso || startIso);
  var limit = Number(maxDays || 31);

  if (!start || !end || end < start) return [];

  var dates = [];
  var cursor = new Date(start.getTime());

  while (cursor <= end && dates.length < limit) {
    dates.push(formatDateIso(cursor));
    cursor = addDays(cursor, 1);
  }

  return dates;
}

export function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim());
}

export function generateId(prefix, parts) {
  var safePrefix = slugify(prefix || "ID", "ID", 16);
  var safeParts = utilsArray(parts)
    .map(function(part) {
      return slugify(part, "", 28);
    })
    .filter(Boolean);

  safeParts.push(
    Utilities.getUuid()
      .replace(/-/g, "")
      .slice(0, 10)
      .toUpperCase()
  );

  return [safePrefix].concat(safeParts).join("_");
}

export function generateTimestampId(prefix, parts) {
  var safePrefix = slugify(prefix || "ID", "ID", 16);
  var safeParts = utilsArray(parts)
    .map(function(part) {
      return slugify(part, "", 28);
    })
    .filter(Boolean);

  safeParts.push(String(Date.now()));

  return [safePrefix].concat(safeParts).join("_");
}

export function logInfo(label, data) {
  try {
    console.log(
      "[LUGDURUM]",
      label,
      data === undefined ? "" : JSON.stringify(data)
    );
  } catch (error) {
    console.log("[LUGDURUM]", label);
  }
}

export function logError(label, error) {
  try {
    console.error(
      "[LUGDURUM ERROR]",
      label,
      error && error.stack ? error.stack : error
    );
  } catch (ignored) {
    console.error("[LUGDURUM ERROR]", label);
  }
}

export function buildDebugInfo(extra) {
  var info = {
    ok: true,
    generated_at: nowIso(),
    script_timezone: Session.getScriptTimeZone(),
    utils_version: UTILS_VERSION
  };

  if (typeof CONFIG_VERSION !== "undefined") {
    info.config_version = CONFIG_VERSION;
  }

  if (typeof HTTP_ROUTER_VERSION !== "undefined") {
    info.http_router_version = HTTP_ROUTER_VERSION;
  }

  if (typeof SHEETS_CORE_VERSION !== "undefined") {
    info.sheets_core_version = SHEETS_CORE_VERSION;
  }

  if (typeof GET_DATA_VERSION !== "undefined") {
    info.get_data_version = GET_DATA_VERSION;
  }

  if (typeof HOME_DATA_VERSION !== "undefined") {
    info.home_data_version = HOME_DATA_VERSION;
  }

  if (typeof RECETTES_DATA_VERSION !== "undefined") {
    info.recettes_data_version = RECETTES_DATA_VERSION;
  }

  if (typeof WRITE_BUNDLES_VENTE_VERSION !== "undefined") {
    info.write_bundles_vente_version = WRITE_BUNDLES_VENTE_VERSION;
  }

  if (typeof WRITE_BUNDLES_METIER_VERSION !== "undefined") {
    info.write_bundles_metier_version = WRITE_BUNDLES_METIER_VERSION;
  }

  if (typeof NORMALIZERS_VERSION !== "undefined") {
    info.normalizers_version = NORMALIZERS_VERSION;
  }

  if (extra && typeof extra === "object") {
    Object.keys(extra).forEach(function(key) {
      info[key] = extra[key];
    });
  }

  return info;
}

export function ok_(data, meta) {
  return makeSuccessResponse(data, meta);
}

export function error_(error, extra) {
  return makeErrorResponse(error, extra);
}

export function json_(payload) {
  return outputJson(payload);
}

export function jsonp_(callback, payload) {
  return outputJsonp(callback, payload);
}

export function successResponse_(data, meta) {
  return makeSuccessResponse(data, meta);
}

export function errorResponse_(error, extra) {
  return makeErrorResponse(error, extra);
}

export function nowIso_() {
  return nowIso();
}

export function todayIso_() {
  return todayIso();
}

export function formatDateIso_(value) {
  return formatDateIso(value);
}

export function formatDateTimeIso_(value) {
  return formatDateTimeIso(value);
}

export function generateId_(prefix, parts) {
  return generateId(prefix, parts);
}
// Adaptation préalable d’une requête HTTP à l’évènement synchrone historique.
export async function legacyEventFromRequest(request, maxBytes = 65536) {
  const parameter = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method === "GET" || request.method === "HEAD") return { parameter };
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new RangeError("request_body_too_large");
  const reader = request.body?.getReader();
  if (!reader) return { parameter };
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new RangeError("request_body_too_large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { parameter, postData: { contents: new TextDecoder().decode(bytes) } };
}
