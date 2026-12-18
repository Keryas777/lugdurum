(() => {
  "use strict";

  const MAX_RETRY_MS = 5 * 60 * 1000;
  const RETRYABLE_STATUSES = new Set([408, 425, 429]);
  const CONFIGURATION_ERRORS = new Set([
    "auth_not_configured", "sale_write_disabled", "business_write_disabled", "payment_cancellation_write_disabled", "user_not_authorized",
    "authentication_required", "invalid_token", "invalid_token_signature", "client_write_disabled", "pro_order_write_disabled", "pro_order_activity_write_disabled", "production_write_disabled", "historical_write_disabled"
  ]);

  function createSync(options = {}) {
    const storage = options.storage;
    const baseUrl = String(options.baseUrl || "").trim().replace(/\/+$/, "");
    const getAccessToken = options.getAccessToken;
    const fetchImpl = options.fetch || globalThis.fetch;
    const now = typeof options.now === "function" ? options.now : () => new Date();
    const ownerId = String(options.ownerId || globalThis.crypto?.randomUUID?.() ||
      `sync-${Math.random().toString(36).slice(2)}-${Date.now()}`);
    if (!storage || typeof storage.listPendingOperations !== "function" ||
      typeof storage.updateOperation !== "function" || typeof storage.claimOperation !== "function" ||
      typeof storage.confirmOperation !== "function") {
      throw new TypeError("LugdurumStorage V3 avec file et confirmation atomique requis.");
    }
    if (!baseUrl || typeof getAccessToken !== "function" || typeof fetchImpl !== "function") {
      throw new TypeError("URL API, fournisseur de jeton et fetch requis.");
    }

    const currentTime = () => {
      const value = now();
      return value instanceof Date ? value : new Date(value);
    };

    async function recordRetry(operation, errorCode) {
      const attempts = (Number(operation.attempts) || 0) + 1;
      const delay = Math.min(MAX_RETRY_MS, 1000 * (2 ** Math.min(attempts - 1, 16)));
      const nextAttempt = new Date(currentTime().getTime() + delay).toISOString();
      await storage.updateOperation(operation.operation_id, {
        state: "retry",
        attempts,
        last_error: errorCode,
        claimed_by: "",
        lease_until: "",
        next_attempt_at: nextAttempt
      });
      return { state: "retry", operation_id: operation.operation_id, attempts, next_attempt_at: nextAttempt };
    }

    async function recordIntervention(operation, errorCode, state = "needs_intervention", conflictDetails = {}) {
      const changes = {
        state,
        attempts: Number(operation.attempts) || 0,
        last_error: errorCode,
        claimed_by: "",
        lease_until: "",
        needs_intervention_at: currentTime().toISOString()
      };
      const safeRevision = Number(conflictDetails?.current_revision);
      if (state === "conflict" && conflictDetails?.current_revision != null &&
          Number.isSafeInteger(safeRevision) && safeRevision >= 0) {
        changes.conflict_details = { current_revision: safeRevision };
      }
      await storage.updateOperation(operation.operation_id, changes);
      return {
        state,
        operation_id: operation.operation_id,
        error: errorCode,
        ...(changes.conflict_details || {})
      };
    }

    async function syncOnce(optionsForRun = {}) {
      let accessToken;
      try { accessToken = String(await getAccessToken() || "").trim(); }
      catch { accessToken = ""; }
      if (!accessToken) return { ok: false, blocked: "authentication_required", processed: 0, results: [] };

      const limit = Math.max(1, Math.min(100, Number(optionsForRun.limit) || 25));
      const requestedIds = Array.isArray(optionsForRun.operationIds)
        ? optionsForRun.operationIds : optionsForRun.operationId ? [optionsForRun.operationId] : [];
      const operationIds = new Set(requestedIds.map((value) => String(value || "").trim()).filter(Boolean));
      const requestedTypes = Array.isArray(optionsForRun.operationTypes)
        ? optionsForRun.operationTypes : optionsForRun.operationType ? [optionsForRun.operationType] : [];
      const operationTypes = new Set(requestedTypes.map((value) => String(value || "").trim()).filter(Boolean));
      const filters = { operationIds: [...operationIds], operationTypes: [...operationTypes] };
      const listed = await storage.listPendingOperations(limit, currentTime().toISOString(), filters);
      const queued = listed
        .filter((operation) => !operationIds.size || operationIds.has(String(operation.operation_id || "")))
        .filter((operation) => !operationTypes.size || operationTypes.has(String(operation.type || "")))
        .slice(0, limit);
      const results = [];
      for (const operation of queued) {
        const dueAt = Date.parse(operation.next_attempt_at || "");
        if (Number.isFinite(dueAt) && dueAt > currentTime().getTime()) {
          results.push({ state: "deferred", operation_id: operation.operation_id });
          continue;
        }
        const claim = await storage.claimOperation(operation.operation_id, ownerId, {
          now: currentTime(),
          leaseMs: 60 * 1000
        });
        if (!claim.claimed) {
          results.push({
            state: claim.reason === "lease_active" ? "in_progress" :
              claim.reason === "retry_not_due" ? "deferred" : "skipped",
            operation_id: operation.operation_id
          });
          continue;
        }
        const operationType = String(operation.type || "");
        if (!["sale.create", "fee.upsert", "closure.save", "stock-preparation.save", "event-plan.save", "payment.cancel", "client.upsert", "pro-order.save", "pro-order.activity", "production.save", "historical-day.save"].includes(operationType)) {
          results.push(await recordIntervention(operation, "operation_type_not_supported"));
          continue;
        }
        let requestPath;
        let requestBody;
        if (operationType === "sale.create") {
          const transaction = operation.payload?.transaction;
          const lines = operation.payload?.lines;
          if (!transaction?.transaction_id || !Array.isArray(lines) || !lines.length) {
            results.push(await recordIntervention(operation, "sale_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/sales";
          requestBody = { operation_id: operation.operation_id, transaction, lines,
            ...(operation.payload?.payment_attempt_id
              ? { payment_attempt_id: String(operation.payload.payment_attempt_id) } : {}) };
        } else if (operationType === "fee.upsert") {
          const fee = operation.payload?.frais;
          const expectedRevision = Number(operation.payload?.expected_revision);
          if (!fee?.frais_id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
            results.push(await recordIntervention(operation, "fee_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/fees";
          requestBody = { operation_id: operation.operation_id, frais: fee, expected_revision: expectedRevision };
        } else if (operationType === "closure.save") {
          const closure = operation.payload?.cloture;
          const movements = operation.payload?.movements;
          if (!closure?.cloture_id || !closure?.salon_id || !Array.isArray(movements)) {
            results.push(await recordIntervention(operation, "closure_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/closures";
          requestBody = {
            operation_id: operation.operation_id,
            cloture: closure,
            movements,
            journee: operation.payload?.journee || null,
            mission_stock: operation.payload?.mission_stock || null,
            expected_revisions: operation.payload?.expected_revisions || {}
          };
        } else if (operationType === "stock-preparation.save") {
          const missionStock = operation.payload?.mission_stock;
          const movements = operation.payload?.mouvements;
          const days = operation.payload?.journees;
          if (!missionStock?.mission_id || !Array.isArray(movements) || !Array.isArray(days)) {
            results.push(await recordIntervention(operation, "stock_preparation_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/stock-preparation";
          requestBody = {
            operation_id: operation.operation_id,
            mission_stock: missionStock,
            journees: days,
            mouvements: movements,
            expected_revisions: operation.payload?.expected_revisions || {}
          };
        } else if (["production.save", "historical-day.save"].includes(operationType)) {
          const bundleType = String(operation.payload?.bundle_type || "");
          const rows = operation.payload?.rows;
          if (!(operationType === "historical-day.save" ? bundleType === "historical" : ["recipe", "cuvee", "materials"].includes(bundleType)) ||
              !Array.isArray(rows) || !rows.length || rows.length > 40) {
            results.push(await recordIntervention(operation, "production_payload_incomplete"));
            continue;
          }
          requestPath = operationType === "historical-day.save" ? "/api/v3/sync/historical-days" : "/api/v3/sync/production";
          requestBody = {
            operation_id: operation.operation_id,
            bundle_type: bundleType,
            rows: rows.map((item) => ({
              table: String(item.table || ""),
              row: item.row,
              expected_revision: Number(item.expected_revision)
            }))
          };
        } else if (operationType === "payment.cancel") {
          const cancellation = operation.payload?.cancellation;
          if (!cancellation?.cancellation_id || !cancellation?.attempt_id ||
              cancellation.refund_confirmed !== true || cancellation.payment_mode !== "MIXTE") {
            results.push(await recordIntervention(operation, "payment_cancellation_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/payments/cancellations";
          requestBody = {
            operation_id: operation.operation_id,
            cancellation_id: String(cancellation.cancellation_id),
            attempt_id: String(cancellation.attempt_id),
            refund_confirmed: true
          };
        } else if (operationType === "client.upsert") {
          const client = operation.payload?.client;
          const expectedRevision = Number(operation.payload?.expected_revision);
          if (!client?.client_id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
            results.push(await recordIntervention(operation, "client_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/clients";
          requestBody = { operation_id: operation.operation_id, client, expected_revision: expectedRevision };
        } else if (operationType === "pro-order.save") {
          const commande = operation.payload?.commande;
          const lignes = operation.payload?.lignes;
          const document = operation.payload?.document;
          if (!commande?.commande_id || !Array.isArray(lignes) || !lignes.length || !document?.document_id) {
            results.push(await recordIntervention(operation, "pro_order_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/pro-orders";
          requestBody = {
            operation_id: operation.operation_id,
            commande,
            lignes,
            document,
            expected_revisions: operation.payload?.expected_revisions || {}
          };
        } else if (operationType === "pro-order.activity") {
          const commande = operation.payload?.commande;
          const lignes = operation.payload?.lignes;
          if (!commande?.commande_id || !Array.isArray(lignes) || !lignes.length) {
            results.push(await recordIntervention(operation, "pro_order_activity_payload_incomplete"));
            continue;
          }
          const client = typeof storage.get === "function"
            ? await storage.get("clients", String(commande.client_id || "")) : null;
          const clientRevision = Number(client?._server_revision || 0);
          if (!client || clientRevision < 1 || client._v3_sync_state === "pending") {
            results.push(await recordIntervention(operation, "pro_order_client_not_synced"));
            continue;
          }
          requestPath = "/api/v3/sync/pro-order-activities";
          requestBody = {
            operation_id: operation.operation_id,
            commande,
            lignes,
            document: operation.payload?.document || null,
            expected_revisions: {
              ...(operation.payload?.expected_revisions || {}),
              client: clientRevision
            }
          };
        } else {
          const inscription = operation.payload?.inscription;
          const event = operation.payload?.event || null;
          const days = operation.payload?.journees;
          if (!inscription?.inscription_id || !Array.isArray(days) || (event && !event.mission_id)) {
            results.push(await recordIntervention(operation, "event_plan_payload_incomplete"));
            continue;
          }
          requestPath = "/api/v3/sync/event-plans";
          requestBody = {
            operation_id: operation.operation_id,
            inscription,
            event,
            journees: days,
            expected_revisions: operation.payload?.expected_revisions || {}
          };
        }

        let response;
        try {
          response = await fetchImpl(`${baseUrl}${requestPath}`, {
            method: "POST",
            credentials: "omit",
            headers: {
              authorization: `Bearer ${accessToken}`,
              "content-type": "application/json"
            },
            body: JSON.stringify(requestBody)
          });
        } catch {
          results.push(await recordRetry(operation, "network_unavailable"));
          continue;
        }

        let body;
        try { body = await response.json(); }
        catch { body = null; }
        const errorCode = String(body?.error || "api_response_invalid");
        if (response.ok && body?.ok === true && body.status === "confirmed") {
          try {
            if (operationType === "fee.upsert") {
              await storage.confirmFeeOperation(operation.operation_id, body);
            } else if (operationType === "closure.save") {
              await storage.confirmClosureOperation(operation.operation_id, body);
            } else if (operationType === "stock-preparation.save") {
              await storage.confirmStockPreparationOperation(operation.operation_id, body);
            } else if (operationType === "event-plan.save") {
              await storage.confirmEventPlanOperation(operation.operation_id, body);
            } else if (["production.save", "historical-day.save"].includes(operationType)) {
              await storage.confirmProductionOperation(operation.operation_id, body);
            } else if (operationType === "payment.cancel") {
              await storage.confirmPaymentCancellation(operation.operation_id, body);
            } else if (operationType === "client.upsert") {
              await storage.confirmClientOperation(operation.operation_id, body);
            } else if (operationType === "pro-order.save") {
              await storage.confirmProOrderOperation(operation.operation_id, body);
            } else if (operationType === "pro-order.activity") {
              await storage.confirmProOrderActivityOperation(operation.operation_id, body);
            } else {
              await storage.confirmOperation(operation.operation_id, body);
            }
            results.push({ state: "confirmed", operation_id: operation.operation_id, idempotent: Boolean(body.idempotent) });
          } catch {
            // Keep the queue item retryable. Server idempotence makes a replay safe.
            results.push({ state: "local_ack_pending", operation_id: operation.operation_id });
            break;
          }
          continue;
        }
        if (CONFIGURATION_ERRORS.has(errorCode)) {
          results.push(await recordIntervention(operation, errorCode));
          continue;
        }
        if (response.status === 409) {
          results.push(await recordIntervention(operation, errorCode, "conflict", {
            current_revision: body?.current_revision
          }));
          continue;
        }
        if (RETRYABLE_STATUSES.has(response.status) || response.status >= 500) {
          results.push(await recordRetry(operation, errorCode));
          continue;
        }
        results.push(await recordIntervention(operation, errorCode));
      }

      return {
        ok: true,
        processed: results.filter((item) => item.state === "confirmed").length,
        retried: results.filter((item) => item.state === "retry").length,
        conflicts: results.filter((item) => item.state === "conflict").length,
        needs_intervention: results.filter((item) => item.state === "needs_intervention").length,
        deferred: results.filter((item) => item.state === "deferred").length,
        results
      };
    }

    return Object.freeze({ syncOnce });
  }

  const api = Object.freeze({ create: createSync });
  globalThis.LugdurumSyncV3 = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})();
