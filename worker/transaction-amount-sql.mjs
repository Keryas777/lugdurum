// Historic headers outside the canonical schema are retained in the import source JSON.
// Identifiers are supplied by Worker code only.
export function legacyTransactionAmountSql(alias = "t", { collectedOnly = false, missing = "'0'" } = {}) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) throw new TypeError("invalid_sql_alias");
  const source = `CASE WHEN json_valid(${alias}._source_values_json) THEN ${alias}._source_values_json ELSE '{}' END`;
  const legacy = header => `(SELECT json_extract(${source}, '$.values[' || h.key || ']')
    FROM json_each(${source}, '$.headers') AS h WHERE h.value = '${header}' LIMIT 1)`;
  const fields = [`${alias}.total_encaisse_ttc`, legacy("total_encaisse")];
  if (!collectedOnly) fields.push(`${alias}.total_catalogue_ttc`, legacy("total_catalogue"));
  return `COALESCE(${fields.map(field => `NULLIF(${field}, '')`).join(", ")}, ${missing})`;
}
