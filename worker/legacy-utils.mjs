// Fonctions pures transposées depuis apps-script/09_utils.js.
function utilsString(value) {
  if (value === null || value === undefined) return "";

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value).trim();
}

function utilsNumber(value, fallback) {
  var safeFallback =
    fallback === undefined || fallback === null
      ? 0
      : fallback;

  if (typeof value === "number" && isFinite(value)) {
    return value;
  }

  var normalized = String(value === null || value === undefined ? "" : value)
    .trim()
    .replace(/\s/g, "")
    .replace(",", ".");

  if (!normalized) return safeFallback;

  var number = Number(normalized);

  return isFinite(number) ? number : safeFallback;
}

function utilsBoolean(value, fallback) {
  var safeFallback =
    fallback === undefined || fallback === null
      ? false
      : fallback;

  if (value === true) return true;
  if (value === false) return false;

  if (typeof value === "number") {
    return value !== 0;
  }

  var normalized = utilsString(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (!normalized) return safeFallback;

  if (
    [
      "true",
      "vrai",
      "oui",
      "yes",
      "1",
      "x",
      "actif",
      "active",
      "valide",
      "validee",
      "ok"
    ].indexOf(normalized) >= 0
  ) {
    return true;
  }

  if (
    [
      "false",
      "faux",
      "non",
      "no",
      "0",
      "inactif",
      "inactive",
      "annule",
      "annulee"
    ].indexOf(normalized) >= 0
  ) {
    return false;
  }

  return safeFallback;
}

function utilsArray(value) {
  return Array.isArray(value) ? value : [];
}

function utilsObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : {};
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === "";
}

function coalesce() {
  for (var i = 0; i < arguments.length; i += 1) {
    var value = arguments[i];

    if (value !== null && value !== undefined && value !== "") {
      return value;
    }
  }

  return "";
}

function parseJson(value, fallback) {
  var safeFallback = fallback === undefined ? null : fallback;

  if (value === null || value === undefined || value === "") {
    return safeFallback;
  }

  if (typeof value === "object") {
    return value;
  }

  try {
    return JSON.parse(String(value));
  } catch (error) {
    return safeFallback;
  }
}

function parseJsonArray(value) {
  var parsed = parseJson(value, []);

  return Array.isArray(parsed) ? parsed : [];
}

function parseJsonObject(value) {
  var parsed = parseJson(value, null);

  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? parsed
    : {};
}

function stringifyJsonCell(value) {
  if (value === null || value === undefined) return "";

  if (typeof value === "string") return value;

  return JSON.stringify(value);
}

function normalizeText(value) {
  return utilsString(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeKey(value) {
  return normalizeText(value)
    .replace(/[-\s]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/^_+|_+$/g, "");
}

function slugify(value, fallback, maxLength) {
  var safeFallback = fallback || "ITEM";
  var limit = maxLength || 40;

  var slug = utilsString(value || safeFallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, limit);

  return slug || safeFallback;
}

function indexBy(items, keyField) {
  var map = {};

  utilsArray(items).forEach(function(item) {
    var key = utilsString(item && item[keyField]);

    if (key) {
      map[key] = item;
    }
  });

  return map;
}

function groupBy(items, getKey) {
  var groups = {};

  utilsArray(items).forEach(function(item) {
    var key =
      typeof getKey === "function"
        ? utilsString(getKey(item))
        : utilsString(item && item[getKey]);

    if (!key) key = "_";

    if (!groups[key]) {
      groups[key] = [];
    }

    groups[key].push(item);
  });

  return groups;
}

function uniqueBy(items, getKey) {
  var map = {};

  utilsArray(items).forEach(function(item, index) {
    var key =
      typeof getKey === "function"
        ? utilsString(getKey(item))
        : utilsString(item && item[getKey]);

    if (!key) {
      key = "__INDEX_" + index;
    }

    map[key] = item;
  });

  return Object.keys(map).map(function(key) {
    return map[key];
  });
}

function mergeByKey(primaryItems, secondaryItems, keyField) {
  var map = {};

  utilsArray(secondaryItems).forEach(function(item) {
    var key = utilsString(item && item[keyField]);
    if (key) map[key] = item;
  });

  utilsArray(primaryItems).forEach(function(item) {
    var key = utilsString(item && item[keyField]);
    if (key) map[key] = item;
  });

  return Object.keys(map).map(function(key) {
    return map[key];
  });
}

function chunkArray(items, size) {
  var list = utilsArray(items);
  var chunkSize = Math.max(1, Number(size || 50));
  var chunks = [];

  for (var i = 0; i < list.length; i += chunkSize) {
    chunks.push(list.slice(i, i + chunkSize));
  }

  return chunks;
}

function sumBy(items, getValue) {
  return utilsArray(items).reduce(function(sum, item) {
    var value =
      typeof getValue === "function"
        ? getValue(item)
        : item && item[getValue];

    return sum + utilsNumber(value, 0);
  }, 0);
}

function cleanObject(object) {
  var output = {};

  Object.keys(object || {}).forEach(function(key) {
    var value = object[key];

    if (value === undefined) return;

    output[key] = value;
  });

  return output;
}

function removeEmptyKeys(object) {
  var output = {};

  Object.keys(object || {}).forEach(function(key) {
    var value = object[key];

    if (value === undefined || value === null || value === "") return;

    output[key] = value;
  });

  return output;
}

function pickKeys(object, keys) {
  var output = {};

  utilsArray(keys).forEach(function(key) {
    if (hasOwn(object, key)) {
      output[key] = object[key];
    }
  });

  return output;
}

function omitKeys(object, keys) {
  var skip = {};

  utilsArray(keys).forEach(function(key) {
    skip[key] = true;
  });

  var output = {};

  Object.keys(object || {}).forEach(function(key) {
    if (!skip[key]) {
      output[key] = object[key];
    }
  });

  return output;
}

function shallowClone(object) {
  var output = {};

  Object.keys(object || {}).forEach(function(key) {
    output[key] = object[key];
  });

  return output;
}

function toArray_(value) {
  return utilsArray(value);
}

function toObject_(value) {
  return utilsObject(value);
}

function toString_(value) {
  return utilsString(value);
}

function toNumber_(value, fallback) {
  return utilsNumber(value, fallback);
}

function toBoolean_(value, fallback) {
  return utilsBoolean(value, fallback);
}

function parseJson_(value, fallback) {
  return parseJson(value, fallback);
}

function parseJsonArray_(value) {
  return parseJsonArray(value);
}

function parseJsonObject_(value) {
  return parseJsonObject(value);
}

function normalizeKey_(value) {
  return normalizeKey(value);
}

function slugify_(value, fallback, maxLength) {
  return slugify(value, fallback, maxLength);
}

function chunkArray_(items, size) {
  return chunkArray(items, size);
}

function indexBy_(items, keyField) {
  return indexBy(items, keyField);
}

function groupBy_(items, getKey) {
  return groupBy(items, getKey);
}

function uniqueBy_(items, getKey) {
  return uniqueBy(items, getKey);
}

function cleanObject_(object) {
  return cleanObject(object);
}

function removeEmptyKeys_(object) {
  return removeEmptyKeys(object);
}

export {
  utilsString,
  utilsNumber,
  utilsBoolean,
  utilsArray,
  utilsObject,
  hasOwn,
  isBlank,
  coalesce,
  parseJson,
  parseJsonArray,
  parseJsonObject,
  stringifyJsonCell,
  normalizeText,
  normalizeKey,
  slugify,
  indexBy,
  groupBy,
  uniqueBy,
  mergeByKey,
  chunkArray,
  sumBy,
  cleanObject,
  removeEmptyKeys,
  pickKeys,
  omitKeys,
  shallowClone,
  toArray_,
  toObject_,
  toString_,
  toNumber_,
  toBoolean_,
  parseJson_,
  parseJsonArray_,
  parseJsonObject_,
  normalizeKey_,
  slugify_,
  chunkArray_,
  indexBy_,
  groupBy_,
  uniqueBy_,
  cleanObject_,
  removeEmptyKeys_
};
