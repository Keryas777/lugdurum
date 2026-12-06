#!/usr/bin/env node
'use strict';

const { createHash, randomBytes, randomUUID } = require('node:crypto');

function quoteSql(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

const userId = String(process.argv[2] || '').trim();
const label = String(process.argv[3] || 'appareil de préproduction').trim();
const expiresInput = String(process.argv[4] || '').trim();
if (!/^[A-Za-z0-9._-]{1,128}$/.test(userId)) {
  process.stderr.write('Usage: node ops/create-v3-credential.cjs <user_id> [label] [expiration ISO 8601]\n');
  process.exitCode = 2;
} else {
  const expiresAt = expiresInput ? new Date(expiresInput) : null;
  if (expiresInput && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) {
    process.stderr.write('L’expiration doit être une date future valide.\n');
    process.exitCode = 2;
  } else {
    const now = new Date().toISOString();
    const credentialId = `cred_${randomUUID()}`;
    const accessKey = randomBytes(32).toString('base64url');
    const secretHash = createHash('sha256').update(accessKey, 'utf8').digest('hex');
    const normalizedExpiry = expiresAt ? expiresAt.toISOString() : null;
    const sql = `INSERT INTO auth_credentials (credential_id, user_id, secret_hash, label, created_at, expires_at) VALUES (${quoteSql(credentialId)}, ${quoteSql(userId)}, ${quoteSql(secretHash)}, ${quoteSql(label.slice(0, 100))}, ${quoteSql(now)}, ${normalizedExpiry ? quoteSql(normalizedExpiry) : 'NULL'});`;
    process.stdout.write(JSON.stringify({
      credential_id: credentialId,
      user_id: userId,
      label: label.slice(0, 100),
      access_key: accessKey,
      secret_hash: secretHash,
      created_at: now,
      expires_at: normalizedExpiry,
      sql
    }, null, 2) + '\n');
  }
}
