#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '..');
const migrationsPath = path.join(root, 'db/migrations');
const MAX_DUMP_BYTES = 128 * 1024 * 1024;

function maskSqlLiteralsAndComments(sql) {
  let state = 'plain';
  let output = '';
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];
    const next = sql[index + 1];
    if (state === 'line-comment') {
      output += character === '\n' ? '\n' : ' ';
      if (character === '\n') state = 'plain';
      continue;
    }
    if (state === 'block-comment') {
      output += ' ';
      if (character === '*' && next === '/') { output += ' '; index += 1; state = 'plain'; }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'backtick' || state === 'bracket') {
      output += ' ';
      const closing = state === 'single' ? "'" : state === 'double' ? '"' : state === 'backtick' ? '`' : ']';
      if (character === closing) {
        if (next === closing && state !== 'bracket') { output += ' '; index += 1; }
        else state = 'plain';
      }
      continue;
    }
    if (character === '-' && next === '-') { output += '  '; index += 1; state = 'line-comment'; continue; }
    if (character === '/' && next === '*') { output += '  '; index += 1; state = 'block-comment'; continue; }
    if (character === "'") { output += ' '; state = 'single'; continue; }
    if (character === '"') { output += ' '; state = 'double'; continue; }
    if (character === '`') { output += ' '; state = 'backtick'; continue; }
    if (character === '[') { output += ' '; state = 'bracket'; continue; }
    output += character;
  }
  return output;
}

function assertMemoryOnlySql(sql) {
  for (const statement of maskSqlLiteralsAndComments(sql).split(';')) {
    const normalized = statement.trim().toUpperCase();
    if (/^(?:ATTACH|DETACH|VACUUM)\b/.test(normalized) ||
        /^PRAGMA\s+(?:MAIN\s*\.\s*)?WRITABLE_SCHEMA\b/.test(normalized) ||
        /^CREATE\s+VIRTUAL\s+TABLE\b/.test(normalized)) {
      throw new Error('Le dump contient une instruction incompatible avec la restitution isolée en mémoire.');
    }
  }
}

function latestSchemaVersion() {
  const versions = fs.readdirSync(migrationsPath)
    .map((name) => name.match(/^(\d{4})_.+\.sql$/)?.[1])
    .filter(Boolean)
    .sort();
  if (!versions.length) throw new Error('Aucune migration D1 versionnée.');
  return versions.at(-1);
}

function parseArgs(argv) {
  const args = { expectedVersion: latestSchemaVersion() };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--help') args.help = true;
    else if (argv[index] === '--expected-version') args.expectedVersion = argv[++index];
    else if (argv[index].startsWith('-')) throw new Error('Option inconnue.');
    else if (!args.inputPath) args.inputPath = argv[index];
    else throw new Error('Un seul fichier SQL est accepté.');
  }
  if (!args.help && !args.inputPath) throw new Error('Indique le fichier SQL exporté par Wrangler.');
  if (!/^\d{4}$/.test(String(args.expectedVersion || ''))) throw new Error('Version de schéma attendue invalide.');
  return args;
}

function openBackupInMemory(inputPath, expectedVersion = latestSchemaVersion()) {
  const absolutePath = path.resolve(inputPath);
  const info = fs.statSync(absolutePath);
  if (!info.isFile() || info.size === 0 || info.size > MAX_DUMP_BYTES) {
    throw new Error('Taille de sauvegarde invalide ou supérieure à 128 Mio.');
  }
  const sql = fs.readFileSync(absolutePath, 'utf8');
  if (sql.includes('\u0000')) throw new Error('Le fichier de sauvegarde n’est pas un export SQL texte.');
  assertMemoryOnlySql(sql);

  const database = new DatabaseSync(':memory:');
  try {
    database.exec('PRAGMA trusted_schema = OFF;');
    database.exec(sql);
    const integrity = database.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
      throw new Error('Échec de PRAGMA integrity_check.');
    }
    const foreignKeyViolations = database.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeyViolations.length) throw new Error('La sauvegarde contient des relations D1 invalides.');
    const version = database.prepare('SELECT MAX(version) AS version FROM schema_versions').get()?.version;
    if (String(version || '') !== String(expectedVersion)) {
      throw new Error('La version de schéma de la sauvegarde ne correspond pas à la version attendue.');
    }
    const tableCount = Number(database.prepare(
      "SELECT count(*) AS count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).get()?.count);
    return {
      database,
      metadata: {
        ok: true,
        schema_version: String(version),
        table_count: tableCount,
        integrity_check: 'ok',
        foreign_key_violations: 0,
        dump_bytes: info.size
      }
    };
  } catch (error) {
    database.close();
    if (/^(?:Échec de PRAGMA|La sauvegarde contient|La version de schéma|Le dump contient)/.test(String(error?.message || ''))) throw error;
    throw new Error('Le dump ne peut pas être restitué dans SQLite mémoire. Vérifie qu’il vient de Wrangler D1.');
  }
}

function verifyBackup(inputPath, expectedVersion = latestSchemaVersion()) {
  const restored = openBackupInMemory(inputPath, expectedVersion);
  try { return restored.metadata; }
  finally { restored.database.close(); }
}

function run(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write('Usage: node ops/verify-v3-d1-backup.cjs <export.sql> [--expected-version 0008]\n');
    process.stdout.write('Restitue le dump uniquement dans SQLite en mémoire; aucun appel Cloudflare ou fichier de base n’est créé.\n');
    return;
  }
  process.stdout.write(JSON.stringify(verifyBackup(args.inputPath, args.expectedVersion), null, 2) + '\n');
}

if (require.main === module) {
  try { run(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { latestSchemaVersion, openBackupInMemory, parseArgs, verifyBackup };
