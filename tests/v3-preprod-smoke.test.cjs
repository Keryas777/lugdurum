"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  matchesExpectedWorkerHealth,
  readExpectedWorkerHealth
} = require("../ops/smoke-v3-preprod.cjs");

test("le smoke prend ses versions attendues dans le Worker et les migrations de la branche", () => {
  const expected = readExpectedWorkerHealth(path.resolve(__dirname, ".."));

  assert.match(expected.api_version, /^lugdurum-api-v3-dev\.\d+$/);
  assert.match(expected.schema_version, /^\d{4}$/);
  assert.equal(matchesExpectedWorkerHealth({
    environment: "development",
    database: "ready",
    api_version: expected.api_version,
    schema_version: expected.schema_version
  }, expected), true);
});

test("le smoke refuse un Worker ou un schéma qui ne correspondent pas à la branche", () => {
  const expected = readExpectedWorkerHealth(path.resolve(__dirname, ".."));

  assert.equal(matchesExpectedWorkerHealth({
    environment: "development",
    database: "ready",
    api_version: expected.api_version + "-stale",
    schema_version: expected.schema_version
  }, expected), false);
  assert.equal(matchesExpectedWorkerHealth({
    environment: "development",
    database: "ready",
    api_version: expected.api_version,
    schema_version: expected.schema_version === "0000" ? "0001" : "0000"
  }, expected), false);
  assert.equal(matchesExpectedWorkerHealth({
    environment: "production",
    database: "ready",
    api_version: expected.api_version,
    schema_version: expected.schema_version
  }, expected), false);
});
