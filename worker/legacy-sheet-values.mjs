// Généré par ops/generate-v3-legacy-sheet-values.cjs.
function getSpreadsheetTimezone_() { return "Europe/Paris"; }
const Utilities = {
  formatDate(date, timeZone, pattern) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric",
      month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
      hourCycle: "h23", timeZoneName: "longOffset" }).formatToParts(date).map(p => [p.type, p.value]));
    const day = parts.year + "-" + parts.month + "-" + parts.day;
    if (pattern === "yyyy-MM-dd") return day;
    if (pattern !== "yyyy-MM-dd'T'HH:mm:ssXXX") throw new TypeError("unsupported_date_pattern");
    const offset = parts.timeZoneName === "GMT" ? "Z" : parts.timeZoneName.replace(/^GMT/, "");
    return day + "T" + parts.hour + ":" + parts.minute + ":" + parts.second + offset;
  }
};
export function normalizeBatchOperation_(operation) {
  if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
    throw new Error("Opération batch invalide.");
  }

  const row =
    operation.row ||
    operation.data ||
    operation.item ||
    null;

  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error("Ligne absente dans une opération batch.");
  }

  const tableKeyOrSheetName = String(
    operation.tableKey ||
    operation.sheetKey ||
    operation.table_key ||
    operation.sheet_key ||
    operation.sheet ||
    operation.sheetName ||
    operation.sheet_name ||
    ""
  ).trim();

  if (!tableKeyOrSheetName) {
    throw new Error("Onglet / table manquant dans une opération batch.");
  }

  const keyField = String(
    operation.keyField ||
    operation.key_field ||
    operation.key ||
    ""
  ).trim();

  return {
    action: String(operation.action || operation.type || "upsert").trim(),
    tableKeyOrSheetName,
    keyField,
    row
  };
}

export function buildSheetRowValues_(headers, row) {
  return headers.map((header) => {
    if (!header) return "";

    if (!Object.prototype.hasOwnProperty.call(row, header)) {
      return "";
    }

    return normalizeWriteValue_(row[header]);
  });
}

export function mergeExistingRowWithPatch_(headers, existingValues, patch) {
  const merged = {};

  headers.forEach((header, index) => {
    if (!header) return;

    merged[header] = existingValues[index];
  });

  Object.keys(patch || {}).forEach((key) => {
    if (String(key || "").startsWith("__")) return;

    const value = patch[key];

    if (value === undefined) return;

    merged[key] = value;
  });

  return merged;
}

export function normalizeReadValue_(value, header) {
  if (value === null || value === undefined) return "";

  if (value instanceof Date) {
    return formatDateForHeader_(value, header);
  }

  return value;
}

export function normalizeWriteValue_(value) {
  if (value === undefined || value === null) return "";

  if (value instanceof Date) return value;

  if (Array.isArray(value)) {
    return JSON.stringify(value);
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return value;
}

export function formatDateForHeader_(date, header) {
  const safeHeader = normalizeLookupKey_(header);
  const timezone = getSpreadsheetTimezone_();

  const looksLikeDateOnly =
    safeHeader === "date" ||
    safeHeader === "date_debut" ||
    safeHeader === "date_fin" ||
    safeHeader.startsWith("date_") &&
      !safeHeader.includes("heure") &&
      !safeHeader.endsWith("_at");

  if (looksLikeDateOnly) {
    return Utilities.formatDate(date, timezone, "yyyy-MM-dd");
  }

  return Utilities.formatDate(date, timezone, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

export function normalizeTableList_(tables) {
  if (Array.isArray(tables)) {
    return tables
      .map((item) => String(item || "").trim())
      .filter(Boolean);
  }

  return String(tables || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeLookupKey_(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-\s]+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}

export function findValueByNormalizedKey_(object, normalizedKey) {
  const keys = Object.keys(object || {});

  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];

    if (normalizeLookupKey_(key) === normalizedKey) {
      return object[key];
    }

    if (normalizeLookupKey_(object[key]) === normalizedKey) {
      return object[key];
    }
  }

  return "";
}
