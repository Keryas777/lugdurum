const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function expectedVersions(directory) {
  const files = fs.readdirSync(directory).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();
  if (!files.length || files.some((file, i) => Number(file.slice(0, 4)) !== i + 1)) {
    throw new Error('Versions SQL absentes, dupliquées ou non contiguës.');
  }
  const database = new DatabaseSync(':memory:');
  try {
    return files.map(file => {
      database.exec(fs.readFileSync(path.join(directory, file), 'utf8'));
      const row = database.prepare('SELECT version, checksum FROM schema_versions WHERE version = ?').get(file.slice(0, 4));
      if (!row?.checksum) throw new Error('Marqueur de version absent pour ' + file);
      return { file, version: row.version, checksum: row.checksum };
    });
  } finally { database.close(); }
}

function pendingMigrations(expected, remote) {
  if (!Array.isArray(remote) || remote.length > expected.length) throw new Error('Registre D1 invalide.');
  for (let i = 0; i < remote.length; i++) {
    if (remote[i].version !== expected[i].version || remote[i].checksum !== expected[i].checksum) {
      throw new Error('Version ou somme de contrôle D1 divergente à la position ' + i);
    }
  }
  return expected.slice(remote.length).map(row => row.file);
}

function checkAdditiveSql(sql) {
  const statements = sql.replace(/^\s*--.*$/gm, '').replace(/'(?:''|[^'])*'/g, "''").split(';').map(s => s.trim()).filter(Boolean);
  return statements.length > 0 && statements.every(statement =>
    !/\b(?:DROP|TRUNCATE|DELETE|UPDATE|REPLACE)\b/i.test(statement) &&
    (!/\bALTER\s+TABLE\b/i.test(statement) || /\bALTER\s+TABLE\b[\s\S]*?\bADD\s+COLUMN\b/i.test(statement)) &&
    /^(?:CREATE\s+(?:TABLE|INDEX|UNIQUE\s+INDEX)\b|ALTER\s+TABLE\b|INSERT\s+OR\s+IGNORE\s+INTO\s+schema_versions\b)/i.test(statement));
}

module.exports = { expectedVersions, pendingMigrations, checkAdditiveSql };
