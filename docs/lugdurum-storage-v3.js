(() => {
  "use strict";

  const DEFAULT_DATABASE_NAME = "lugdurum-v3";
  const DATABASE_VERSION = 3;

  const ENTITY_STORES = Object.freeze({
    utilisateurs: { keyPath: "user_id", indexes: [] },
    catalogue: { keyPath: "sku_id", indexes: ["parfum_code"] },
    offres_vente: { keyPath: "offre_id", indexes: ["type_offre"] },
    inscriptions_evenements: { keyPath: "inscription_id", indexes: ["evenement_id", "statut"] },
    missions_vente: { keyPath: "mission_id", indexes: ["inscription_id", "statut"] },
    missions_stock: { keyPath: "mission_id", indexes: ["statut"] },
    journees_vente: { keyPath: "journee_id", indexes: ["mission_id", "stock_mission_id", "date", "statut"] },
    mouvements_stock: { keyPath: "mouvement_stock_id", indexes: ["stock_mission_id", "journee_id", "transaction_id", "ligne_id", "sku_id", "date_heure"] },
    transactions: { keyPath: "transaction_id", indexes: ["mission_id", "stock_mission_id", "journee_id", "user_id", "date_heure", "sumup_foreign_tx_id", "paiement_statut"] },
    ventes_lignes: { keyPath: "ligne_id", indexes: ["transaction_id", "mission_id", "stock_mission_id", "journee_id", "sku_id", "offre_id"] },
    frais: { keyPath: "frais_id", indexes: ["mission_id", "stock_mission_id", "journee_id", "date", "user_id"] },
    clotures_journees: { keyPath: "salon_id", indexes: ["cloture_id", "mission_id", "stock_mission_id", "journee_id", "date"] },
    clients: { keyPath: "client_id", indexes: ["type_client", "statut"] },
    commandes_pro: { keyPath: "commande_id", indexes: ["client_id", "statut", "date_commande"] },
    commandes_pro_lignes: { keyPath: "commande_ligne_id", indexes: ["commande_id", "sku_id"] },
    documents: { keyPath: "document_id", indexes: ["client_id", "commande_id", "statut", "date_document"] },
    listes: { keyPath: "_local_id", indexes: ["liste_type", "code"] },
    referentiel: { keyPath: "key", indexes: [] },
    recettes: { keyPath: "recette_id", indexes: ["parfum_code", "statut"] },
    recettes_ingredients: { keyPath: "recette_ingredient_id", indexes: ["recette_id", "ingredient_id"] },
    ingredients: { keyPath: "ingredient_id", indexes: ["categorie", "actif"] },
    cuvees: { keyPath: "cuvee_id", indexes: ["recette_id", "statut", "date_lancement"] },
    cuvees_ingredients_reels: { keyPath: "cuvee_ingredient_id", indexes: ["cuvee_id", "ingredient_id"] },
    matieres_premieres: { keyPath: "matiere_id", indexes: ["categorie", "actif"] },
    matieres_lots: { keyPath: "lot_id", indexes: ["matiere_id", "statut", "date_achat"] },
    cuvees_matieres_consommees: { keyPath: "conso_id", indexes: ["cuvee_id", "lot_id", "matiere_id"] },
    mouvements_matieres: { keyPath: "mouvement_matiere_id", indexes: ["lot_id", "matiere_id", "source_id", "created_at"] }
  });

  const TECHNICAL_STORES = Object.freeze({
    pending_operations: { keyPath: "operation_id", indexes: ["state", "created_at", "next_attempt_at", "type"] },
    payment_attempts: { keyPath: "attempt_id", indexes: ["transaction_id", "state", "created_at"] },
    payment_cancellations: { keyPath: "cancellation_id", indexes: ["attempt_id", "state", "created_at"] },
    legacy_imports: { keyPath: "storage_key", indexes: ["state", "imported_at"] },
    migration_state: { keyPath: "key", indexes: ["state"] },
    sync_meta: { keyPath: "key", indexes: [] }
  });

  const INDEXES = Object.freeze({ ...ENTITY_STORES, ...TECHNICAL_STORES });
  const PRODUCTION_BUNDLE_TABLES = Object.freeze({
    historical: Object.freeze(["missions_vente", "missions_stock", "journees_vente", "transactions", "ventes_lignes", "frais"]),
    recipe: Object.freeze(["recettes", "recettes_ingredients", "ingredients"]),
    cuvee: Object.freeze(["cuvees", "cuvees_ingredients_reels", "cuvees_matieres_consommees", "mouvements_matieres", "matieres_lots"]),
    materials: Object.freeze(["matieres_premieres", "matieres_lots", "mouvements_matieres"])
  });
  const nowIso = () => new Date().toISOString();

  function makeError(name, message) {
    if (typeof DOMException === "function") return new DOMException(message, name);
    const error = new Error(message);
    error.name = name;
    return error;
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Échec d'une requête IndexedDB."));
    });
  }

  function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== "object") return value;
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = canonicalize(value[key]);
      return result;
    }, {});
  }

  function stableJson(value) {
    return JSON.stringify(canonicalize(value));
  }

  function isIsoCalendarDate(value) {
    const date = String(value || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  }

  function normalizedEntity(storeName, value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError(`Un enregistrement ${storeName} doit être un objet.`);
    }
    if (storeName === "listes") {
      const composite = [value.liste_type, value.valeur, value.code]
        .map((part) => String(part ?? "").trim())
        .join("\u001f");
      if (composite === "\u001f\u001f") throw new TypeError("Une ligne listes doit avoir une valeur de référence.");
      return { ...value, _local_id: composite };
    }
    if (storeName === "referentiel") {
      const key = String(value.key || "").trim();
      if (!key || !Array.isArray(value.values)) {
        throw new TypeError("referentiel doit être stocké sous la forme { key, values }.");
      }
      return { ...value, key };
    }
    return value;
  }

  function createStorage(options = {}) {
    const databaseName = String(options.name || DEFAULT_DATABASE_NAME);
    const indexedDBImpl = options.indexedDB || globalThis.indexedDB;
    const localStorageImpl = options.localStorage || globalThis.localStorage;
    if (!indexedDBImpl || typeof indexedDBImpl.open !== "function") {
      throw new Error("IndexedDB est indisponible dans ce navigateur.");
    }

    let databasePromise;
    let database;

    function open() {
      if (databasePromise) return databasePromise;
      databasePromise = new Promise((resolve, reject) => {
        let request;
        try {
          request = indexedDBImpl.open(databaseName, DATABASE_VERSION);
        } catch (error) {
          reject(error);
          return;
        }

        request.onupgradeneeded = () => {
          const db = request.result;
          for (const [storeName, definition] of Object.entries(INDEXES)) {
            const store = db.objectStoreNames.contains(storeName)
              ? request.transaction.objectStore(storeName)
              : db.createObjectStore(storeName, { keyPath: definition.keyPath });
            for (const indexName of definition.indexes) {
              if (!store.indexNames.contains(indexName)) store.createIndex(indexName, indexName, { unique: false });
            }
          }
        };
        request.onblocked = () => reject(new Error("Mise à jour IndexedDB bloquée par un autre onglet Lugdurum."));
        request.onerror = () => reject(request.error || new Error("Impossible d'ouvrir IndexedDB."));
        request.onsuccess = () => {
          database = request.result;
          database.onversionchange = () => database.close();
          resolve(database);
        };
      });
      return databasePromise;
    }

    function get(storeName, key) {
      if (!INDEXES[storeName]) return Promise.reject(new Error(`Object store inconnu : ${storeName}`));
      return open().then((db) => requestResult(db.transaction(storeName, "readonly").objectStore(storeName).get(key)));
    }

    function getAll(storeName, options = {}) {
      if (!INDEXES[storeName]) return Promise.reject(new Error(`Object store inconnu : ${storeName}`));
      const limit = Math.max(0, Math.min(5000, Number(options.limit) || 1000));
      return open().then((db) => {
        const transaction = db.transaction(storeName, "readonly");
        const store = options.index
          ? transaction.objectStore(storeName).index(options.index)
          : transaction.objectStore(storeName);
        return requestResult(store.getAll(options.query, limit));
      });
    }

    async function putMeta(key, value) {
      const safeKey = String(key || "").trim();
      if (!safeKey || safeKey.length > 256) throw new TypeError("Clé meta IndexedDB invalide.");
      const db = await open();
      const record = { key: safeKey, value, updated_at: nowIso() };
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("sync_meta", "readwrite");
        transaction.objectStore("sync_meta").put(record);
        transaction.oncomplete = () => resolve(record);
        transaction.onabort = () => reject(transaction.error || new Error("Écriture meta IndexedDB annulée."));
        transaction.onerror = () => {};
      });
    }

    async function deleteMeta(key) {
      const safeKey = String(key || "").trim();
      if (!safeKey) return false;
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("sync_meta", "readwrite");
        transaction.objectStore("sync_meta").delete(safeKey);
        transaction.oncomplete = () => resolve(true);
        transaction.onabort = () => reject(transaction.error || new Error("Suppression meta IndexedDB annulée."));
        transaction.onerror = () => {};
      });
    }

    async function putEntities(recordsByStore, options = {}) {
      const entries = [];
      for (const [storeName, rows] of Object.entries(recordsByStore || {})) {
        if (!ENTITY_STORES[storeName]) throw new Error(`Object store métier inconnu : ${storeName}`);
        if (!Array.isArray(rows)) throw new TypeError(`Les lignes ${storeName} doivent être un tableau.`);
        const keyPath = ENTITY_STORES[storeName].keyPath;
        for (const value of rows) {
          const record = normalizedEntity(storeName, value);
          const key = String(record[keyPath] || "").trim();
          if (!key) throw new TypeError(`Identifiant ${keyPath} manquant pour ${storeName}.`);
          entries.push({ storeName, key, record });
        }
      }
      if (!entries.length) return { written: 0, skipped: 0 };

      const storeNames = [...new Set(entries.map((entry) => entry.storeName))];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        let written = 0;
        let skipped = 0;
        let pendingSkipped = 0;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };

        for (const entry of entries) {
          const store = transaction.objectStore(entry.storeName);
          const request = store.get(entry.key);
          request.onsuccess = () => {
            const previous = request.result;
            if (options.preservePending && previous?._v3_sync_state === "pending") {
              pendingSkipped += 1;
              skipped += 1;
              return;
            }
            if ((options.preserveExisting && previous) ||
                (options.newerRevisionOnly && previous &&
                  Number(previous._server_revision || 0) >= Number(entry.record._server_revision || 0))) {
              skipped += 1;
              return;
            }
            const record = { ...entry.record };
            if (options.syncState) record._v3_sync_state = String(options.syncState);
            else if (!record._v3_sync_state) record._v3_sync_state = "synced";
            if (options.syncState === "legacy") delete record._server_revision;
            try {
              store.put(record);
              written += 1;
            } catch (error) { abort(error); }
          };
          request.onerror = () => abort(request.error || new Error(`Lecture locale impossible pour ${entry.storeName}:${entry.key}.`));
        }

        transaction.oncomplete = () => resolve({ written, skipped, ...(options.newerRevisionOnly ? { pendingSkipped } : {}) });
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture groupée IndexedDB annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function putEntity(storeName, value) {
      if (!ENTITY_STORES[storeName]) throw new Error(`Object store métier inconnu : ${storeName}`);
      const record = normalizedEntity(storeName, value);
      const keyPath = ENTITY_STORES[storeName].keyPath;
      if (storeName !== "referentiel" && !String(record[keyPath] || "").trim()) {
        throw new TypeError(`Identifiant ${keyPath} manquant pour ${storeName}.`);
      }
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        transaction.objectStore(storeName).put(record);
        transaction.oncomplete = () => resolve(record);
        transaction.onabort = () => reject(transaction.error || new Error(`Écriture ${storeName} annulée.`));
        transaction.onerror = () => {};
      });
    }

    async function deleteEntity(storeName, key) {
      if (!ENTITY_STORES[storeName]) throw new Error(`Object store métier inconnu : ${storeName}`);
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, "readwrite");
        transaction.objectStore(storeName).delete(key);
        transaction.oncomplete = () => resolve(true);
        transaction.onabort = () => reject(transaction.error || new Error(`Suppression ${storeName} annulée.`));
        transaction.onerror = () => {};
      });
    }

    function validateSaleBundle(bundle) {
      const transaction = bundle?.transaction;
      const lines = bundle?.lines;
      const movements = bundle?.movements;
      const operation = bundle?.operation;
      const paymentAttemptId = String(bundle?.payment_attempt_id || operation?.payload?.payment_attempt_id || "").trim();
      if (!transaction || !String(transaction.transaction_id || "").trim()) {
        throw new TypeError("La vente doit posséder un transaction_id stable.");
      }
      if (!Array.isArray(lines) || !Array.isArray(movements) || !operation || !String(operation.operation_id || "").trim()) {
        throw new TypeError("La vente doit contenir ses lignes, mouvements et opération de synchronisation.");
      }
      if (lines.some((line) => !line?.ligne_id || line.transaction_id !== transaction.transaction_id)) {
        throw new TypeError("Chaque ligne doit avoir un ligne_id stable et référencer la transaction.");
      }
      if (movements.some((movement) => !movement?.mouvement_stock_id ||
        (movement.transaction_id && movement.transaction_id !== transaction.transaction_id))) {
        throw new TypeError("Chaque mouvement doit avoir un mouvement_stock_id stable et référencer la vente.");
      }
      const lineIds = lines.map((line) => String(line.ligne_id));
      const movementIds = movements.map((movement) => String(movement.mouvement_stock_id));
      if (new Set(lineIds).size !== lineIds.length || new Set(movementIds).size !== movementIds.length) {
        throw new TypeError("Les identifiants de lignes et de mouvements doivent être uniques dans la vente.");
      }
      const provider = String(transaction.paiement_provider || "").trim().toUpperCase();
      const foreignTxId = String(transaction.sumup_foreign_tx_id || "").trim();
      const usesSumup = provider === "SUMUP" || Boolean(foreignTxId);
      if (usesSumup && (!paymentAttemptId || provider !== "SUMUP" || !foreignTxId ||
          !["CB", "MIXTE"].includes(String(transaction.mode_paiement || "").trim().toUpperCase()))) {
        throw new TypeError("Une vente SumUp requiert sa tentative vérifiée.");
      }
      if (!usesSumup && paymentAttemptId) throw new TypeError("Tentative SumUp sans paiement correspondant.");
      return { transaction, lines, movements, operation, paymentAttemptId, foreignTxId };
    }

    async function persistSaleBundle(bundle) {
      const { transaction: sale, lines, movements, operation, paymentAttemptId, foreignTxId } = validateSaleBundle(bundle);
      const fingerprint = stableJson({ transaction: sale, lines, movements, ...(paymentAttemptId ? { payment_attempt_id: paymentAttemptId } : {}) });
      const operationRecord = {
        operation_id: String(operation.operation_id),
        type: String(operation.type || "sale.create"),
        payload: { transaction: sale, lines, movements, ...(paymentAttemptId ? { payment_attempt_id: paymentAttemptId } : {}) },
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || sale.user_id || ""),
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso()),
        state: "pending",
        attempts: 0,
        last_error: ""
      };
      const db = await open();
      return new Promise((resolve, reject) => {
        const storeNames = ["transactions", "ventes_lignes", "mouvements_stock", "pending_operations",
          ...(paymentAttemptId ? ["payment_attempts"] : [])];
        const idbTransaction = db.transaction(storeNames, "readwrite");
        const salesStore = idbTransaction.objectStore("transactions");
        const operationsStore = idbTransaction.objectStore("pending_operations");
        const saleRequest = salesStore.get(sale.transaction_id);
        const operationRequest = operationsStore.get(operationRecord.operation_id);
        const attemptRequest = paymentAttemptId
          ? idbTransaction.objectStore("payment_attempts").get(paymentAttemptId) : null;
        const requestCount = paymentAttemptId ? 3 : 2;
        let ready = 0;
        let priorSale;
        let priorOperation;
        let priorAttempt;
        let answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
        let failure;

        const decide = () => {
          ready += 1;
          if (ready !== requestCount) return;
          if (priorOperation || priorSale) {
            if (priorOperation?.payload_fingerprint === fingerprint && priorSale &&
                (!paymentAttemptId || priorAttempt?.state === "consumed")) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            failure = makeError("ConflictError", "Une vente ou opération avec cet identifiant existe déjà avec un contenu différent.");
            try { idbTransaction.abort(); } catch {}
            return;
          }

          if (paymentAttemptId) {
            const saleCents = (value) => {
              const amount = Number(String(value ?? "").trim().replace(",", "."));
              if (!Number.isFinite(amount)) return null;
              const cents = Math.round(amount * 100);
              return Math.abs(amount * 100 - cents) < 0.00001 ? cents : null;
            };
            const mode = String(sale.mode_paiement || "").trim().toUpperCase();
            const expectedCents = mode === "CB" ? saleCents(sale.total_encaisse_ttc)
              : mode === "MIXTE" ? saleCents(sale.montant_cb) : null;
            const matchingAttempt = priorAttempt && priorAttempt.state === "verified" &&
              priorAttempt.transaction_id === sale.transaction_id && priorAttempt.foreign_tx_id === foreignTxId &&
              priorAttempt.user_id === String(sale.user_id || "") && priorAttempt.mission_id === String(sale.mission_id || "") &&
              priorAttempt.journee_id === String(sale.journee_id || "") &&
              priorAttempt.stock_mission_id === String(sale.stock_mission_id || "") &&
              Number(priorAttempt.amount_cents) === expectedCents && priorAttempt.currency === "EUR" &&
              priorAttempt.payment_mode === mode &&
              Number(priorAttempt.cash_cents || 0) === saleCents(sale.montant_esp) &&
              Number(priorAttempt.cheque_cents || 0) === saleCents(sale.montant_chq) &&
              Number(priorAttempt.sale_total_cents || priorAttempt.amount_cents) === saleCents(sale.total_encaisse_ttc);
            if (!matchingAttempt) {
              failure = makeError("InvalidStateError", "La tentative vérifiée ne correspond pas au montant ou au contexte de la vente.");
              try { idbTransaction.abort(); } catch {}
              return;
            }
            idbTransaction.objectStore("payment_attempts").put({
              ...priorAttempt, state: "consumed", consumed_operation_id: operationRecord.operation_id, updated_at: nowIso()
            });
          }

          try {
            salesStore.add(sale);
            const linesStore = idbTransaction.objectStore("ventes_lignes");
            const movementsStore = idbTransaction.objectStore("mouvements_stock");
            for (const line of lines) linesStore.add(line);
            for (const movement of movements) movementsStore.add(movement);
            operationsStore.add(operationRecord);
          } catch (error) {
            failure = error;
            try { idbTransaction.abort(); } catch {}
          }
        };
        saleRequest.onsuccess = () => { priorSale = saleRequest.result; decide(); };
        operationRequest.onsuccess = () => { priorOperation = operationRequest.result; decide(); };
        if (attemptRequest) attemptRequest.onsuccess = () => { priorAttempt = attemptRequest.result; decide(); };
        saleRequest.onerror = () => { failure = saleRequest.error; };
        operationRequest.onerror = () => { failure = operationRequest.error; };
        if (attemptRequest) attemptRequest.onerror = () => { failure = attemptRequest.error; try { idbTransaction.abort(); } catch {} };
        idbTransaction.oncomplete = () => resolve(answer);
        idbTransaction.onabort = () => reject(failure || idbTransaction.error || new Error("La sauvegarde locale de la vente a échoué."));
        idbTransaction.onerror = () => { failure = failure || idbTransaction.error; };
      });
    }

    function validatePaymentAttempt(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new TypeError("Une tentative de paiement doit être un objet.");
      }
      const attempt = { ...value };
      for (const field of ["attempt_id", "transaction_id", "foreign_tx_id", "user_id", "mission_id", "journee_id", "stock_mission_id"]) {
        attempt[field] = String(attempt[field] || "").trim();
        if (!attempt[field] || attempt[field].length > 160) throw new TypeError(`Champ ${field} invalide pour la tentative.`);
      }
      if (!/^LUG_[0-9]{13}_[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(attempt.foreign_tx_id)) {
        throw new TypeError("Référence SumUp de tentative invalide.");
      }
      attempt.amount_cents = Number(attempt.amount_cents);
      if (!Number.isSafeInteger(attempt.amount_cents) || attempt.amount_cents < 1 || attempt.amount_cents > 1000000) {
        throw new TypeError("Montant de tentative invalide.");
      }
      attempt.payment_mode = String(attempt.payment_mode || "CB").trim().toUpperCase();
      if (!["CB", "MIXTE"].includes(attempt.payment_mode)) throw new TypeError("Mode de paiement SumUp invalide.");
      attempt.cash_cents = Number(attempt.cash_cents || 0);
      attempt.cheque_cents = Number(attempt.cheque_cents || 0);
      attempt.sale_total_cents = Number(attempt.sale_total_cents || attempt.amount_cents);
      if (![attempt.cash_cents, attempt.cheque_cents, attempt.sale_total_cents].every(Number.isSafeInteger) ||
          attempt.cash_cents < 0 || attempt.cheque_cents < 0 || attempt.sale_total_cents < 1 ||
          attempt.sale_total_cents > 1000000) throw new TypeError("Répartition de tentative SumUp invalide.");
      if (attempt.payment_mode === "CB" &&
          (attempt.cash_cents !== 0 || attempt.cheque_cents !== 0 || attempt.sale_total_cents !== attempt.amount_cents)) {
        throw new TypeError("Répartition CB SumUp incohérente.");
      }
      if (attempt.payment_mode === "MIXTE" &&
          (attempt.cash_cents + attempt.cheque_cents + attempt.amount_cents !== attempt.sale_total_cents ||
           attempt.cash_cents + attempt.cheque_cents <= 0)) {
        throw new TypeError("Répartition mixte SumUp incohérente.");
      }
      attempt.currency = String(attempt.currency || "").toUpperCase();
      if (attempt.currency !== "EUR") throw new TypeError("La devise de la tentative doit être EUR.");
      attempt.state = String(attempt.state || "pending");
      if (!["pending", "verified", "rejected", "consumed"].includes(attempt.state)) {
        throw new TypeError("État de tentative invalide.");
      }
      attempt.created_at = String(attempt.created_at || nowIso());
      attempt.updated_at = String(attempt.updated_at || attempt.created_at);
      if (!Number.isFinite(Date.parse(attempt.created_at)) || !Number.isFinite(Date.parse(attempt.updated_at))) {
        throw new TypeError("Dates de tentative invalides.");
      }
      return attempt;
    }

    async function persistPaymentAttempt(value) {
      const attempt = validatePaymentAttempt(value);
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("payment_attempts", "readwrite");
        const store = transaction.objectStore("payment_attempts");
        const request = store.getAll();
        let answer = { saved: true, local: true, attempt_id: attempt.attempt_id };
        let failure;
        request.onsuccess = () => {
          const rows = request.result || [];
          const sameId = rows.find((row) => row.attempt_id === attempt.attempt_id);
          if (sameId) {
            const identityFields = ["attempt_id", "transaction_id", "foreign_tx_id", "user_id", "mission_id",
              "journee_id", "stock_mission_id", "amount_cents", "currency", "payment_mode",
              "cash_cents", "cheque_cents", "sale_total_cents", "created_at"];
            if (identityFields.every((field) => sameId[field] === attempt[field])) {
              answer = { saved: false, idempotent: true, local: true, attempt_id: attempt.attempt_id };
            } else {
              failure = makeError("ConflictError", "Cette tentative existe déjà avec des données différentes.");
              try { transaction.abort(); } catch {}
            }
            return;
          }
          if (rows.some((row) => row.transaction_id === attempt.transaction_id || row.foreign_tx_id === attempt.foreign_tx_id)) {
            failure = makeError("ConflictError", "Une autre tentative utilise déjà la transaction ou la référence SumUp.");
            try { transaction.abort(); } catch {}
            return;
          }
          try { store.add(attempt); }
          catch (error) {
            failure = error;
            try { transaction.abort(); } catch {}
          }
        };
        request.onerror = () => {
          failure = request.error || new Error("Lecture des tentatives de paiement impossible.");
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Enregistrement de la tentative annulé."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function updatePaymentAttempt(attemptId, changes = {}) {
      const safeId = String(attemptId || "").trim();
      if (!safeId || !changes || typeof changes !== "object" || Array.isArray(changes)) {
        throw new TypeError("Identifiant et changements de tentative requis.");
      }
      const immutable = new Set(["attempt_id", "transaction_id", "foreign_tx_id", "user_id", "mission_id",
        "journee_id", "stock_mission_id", "amount_cents", "currency", "payment_mode",
        "cash_cents", "cheque_cents", "sale_total_cents", "created_at"]);
      if (Object.keys(changes).some((key) => immutable.has(key))) throw new TypeError("Les champs d'identité d'une tentative sont immuables.");
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("payment_attempts", "readwrite");
        const store = transaction.objectStore("payment_attempts");
        const request = store.get(safeId);
        let answer;
        let failure;
        request.onsuccess = () => {
          const current = request.result;
          if (!current) {
            failure = new Error(`Tentative inconnue : ${safeId}`);
            try { transaction.abort(); } catch {}
            return;
          }
          const nextState = String(changes.state ?? current.state);
          const allowed = {
            pending: new Set(["pending", "verified", "rejected"]),
            verified: new Set(["verified", "rejected", "consumed"]),
            rejected: new Set(["rejected"]),
            consumed: new Set(["consumed"])
          };
          if (!allowed[current.state]?.has(nextState)) {
            failure = makeError("InvalidStateError", `Transition de tentative interdite : ${current.state} → ${nextState}.`);
            try { transaction.abort(); } catch {}
            return;
          }
          answer = { ...current, ...changes, state: nextState, updated_at: nowIso() };
          store.put(answer);
        };
        request.onerror = () => {
          failure = request.error || new Error("Lecture de la tentative impossible.");
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Mise à jour de la tentative annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function persistPaymentCancellation(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Journal d'annulation invalide.");
      const cancellationId = String(value.cancellation_id || "").trim();
      const operationId = String(value.operation_id || "").trim();
      const attemptId = String(value.attempt_id || "").trim();
      const userId = String(value.user_id || "").trim();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(cancellationId) ||
          !/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) ||
          !/^[A-Za-z0-9._:-]{8,128}$/.test(attemptId) || !userId) {
        throw new TypeError("Identifiants du journal d'annulation invalides.");
      }
      if (value.refund_confirmed !== true) throw new TypeError("Le remboursement espèces/chèque doit être confirmé explicitement.");
      const createdAt = String(value.created_at || nowIso());
      if (!Number.isFinite(Date.parse(createdAt))) throw new TypeError("Date du journal d'annulation invalide.");
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["payment_attempts", "payment_cancellations", "pending_operations"], "readwrite");
        const attempts = transaction.objectStore("payment_attempts");
        const cancellations = transaction.objectStore("payment_cancellations");
        const operations = transaction.objectStore("pending_operations");
        const attemptRequest = attempts.get(attemptId);
        const cancellationIdRequest = cancellations.get(cancellationId);
        const cancellationAttemptRequest = cancellations.index("attempt_id").get(attemptId);
        const operationRequest = operations.get(operationId);
        const requests = [attemptRequest, cancellationIdRequest, cancellationAttemptRequest, operationRequest];
        let ready = 0;
        let attempt;
        let existingById;
        let existingByAttempt;
        let existingOperation;
        let answer;
        let failure;
        const decide = () => {
          ready += 1;
          if (ready !== requests.length) return;
          if (!attempt || attempt.user_id !== userId || attempt.state !== "rejected" ||
              attempt.payment_mode !== "MIXTE" || attempt.server_registered !== true ||
              !["FAILED", "CANCELLED", "NON_COLLECTION"].includes(String(attempt.sumup_status || "").toUpperCase())) {
            failure = makeError("InvalidStateError", "Seule une tentative mixte refusée par le Worker peut être annulée.");
            try { transaction.abort(); } catch {}
            return;
          }
          const cashCents = Number(attempt.cash_cents || 0);
          const chequeCents = Number(attempt.cheque_cents || 0);
          if (!Number.isSafeInteger(cashCents) || !Number.isSafeInteger(chequeCents) ||
              cashCents < 0 || chequeCents < 0 || cashCents + chequeCents <= 0) {
            failure = new TypeError("Montants espèces/chèque absents du paiement mixte.");
            try { transaction.abort(); } catch {}
            return;
          }
          const matches = (row) => row && row.cancellation_id === cancellationId &&
            row.operation_id === operationId && row.attempt_id === attemptId &&
            row.user_id === userId && row.refunded_cash_cents === cashCents &&
            row.refunded_cheque_cents === chequeCents && row.refund_confirmed === true;
          if (existingById || existingByAttempt) {
            const existing = existingById || existingByAttempt;
            if (matches(existing)) {
              answer = { saved: false, idempotent: true, local: true, cancellation_id: cancellationId,
                operation_id: operationId, state: existing.state };
              return;
            }
            failure = makeError("ConflictError", "Cette tentative possède déjà un journal d'annulation différent.");
            try { transaction.abort(); } catch {}
            return;
          }
          const cancellation = {
            cancellation_id: cancellationId, operation_id: operationId, attempt_id: attemptId,
            transaction_id: attempt.transaction_id, user_id: userId, mission_id: attempt.mission_id,
            journee_id: attempt.journee_id, stock_mission_id: attempt.stock_mission_id,
            payment_mode: "MIXTE", sumup_status: String(attempt.sumup_status || "").toUpperCase(),
            sumup_amount_cents: Number(attempt.amount_cents),
            refunded_cash_cents: cashCents, refunded_cheque_cents: chequeCents,
            refund_confirmed: true, status: "ANNULATION_APRES_ENCAISSEMENT",
            state: "pending", created_at: createdAt, updated_at: createdAt
          };
          const payload = { cancellation };
          const fingerprint = stableJson(payload);
          if (existingOperation) {
            if (existingOperation.type === "payment.cancel" && existingOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, cancellation_id: cancellationId,
                operation_id: operationId, state: existingOperation.state };
              return;
            }
            failure = makeError("ConflictError", "operation_id réutilisé avec un autre journal d'annulation.");
            try { transaction.abort(); } catch {}
            return;
          }
          const operation = {
            operation_id: operationId, type: "payment.cancel", payload, payload_fingerprint: fingerprint,
            user_id: userId, created_at: createdAt, next_attempt_at: createdAt,
            state: "pending", attempts: 0, last_error: ""
          };
          cancellations.add(cancellation);
          operations.add(operation);
          answer = { saved: true, local: true, cancellation_id: cancellationId, operation_id: operationId, state: "pending" };
        };
        attemptRequest.onsuccess = () => { attempt = attemptRequest.result; decide(); };
        cancellationIdRequest.onsuccess = () => { existingById = cancellationIdRequest.result; decide(); };
        cancellationAttemptRequest.onsuccess = () => { existingByAttempt = cancellationAttemptRequest.result; decide(); };
        operationRequest.onsuccess = () => { existingOperation = operationRequest.result; decide(); };
        for (const request of requests) request.onerror = () => {
          failure = request.error || new Error("Lecture du journal d'annulation impossible.");
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture du journal d'annulation annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function persistEntityOperation(storeName, value, operation) {
      if (!ENTITY_STORES[storeName]) throw new Error(`Object store métier inconnu : ${storeName}`);
      if (!operation || !String(operation.operation_id || "").trim() || !String(operation.type || "").trim()) {
        throw new TypeError("Une opération métier doit avoir un operation_id et un type stables.");
      }
      const definition = ENTITY_STORES[storeName];
      const entity = normalizedEntity(storeName, value);
      const entityId = String(entity[definition.keyPath] || "").trim();
      if (!entityId) throw new TypeError(`Identifiant ${definition.keyPath} manquant pour ${storeName}.`);
      const expectedRevision = Number(operation.payload?.expected_revision ?? 0);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
        throw new TypeError("expected_revision doit être un entier positif ou nul.");
      }
      const payload = operation.payload ?? { [storeName]: entity, expected_revision: expectedRevision };
      const fingerprint = String(operation.payload_fingerprint || stableJson(payload));
      const operationRecord = {
        ...operation,
        operation_id: String(operation.operation_id),
        type: String(operation.type),
        payload,
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || entity.user_id || ""),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso())
      };
      const localEntity = { ...entity, _server_revision: expectedRevision, _v3_sync_state: "pending" };
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction([storeName, "pending_operations"], "readwrite");
        const entityStore = transaction.objectStore(storeName);
        const operationsStore = transaction.objectStore("pending_operations");
        const entityRequest = entityStore.get(entityId);
        const operationRequest = operationsStore.get(operationRecord.operation_id);
        let ready = 0;
        let priorEntity;
        let priorOperation;
        let answer;
        let failure;

        const decide = () => {
          ready += 1;
          if (ready !== 2) return;
          if (priorOperation) {
            if (priorOperation.payload_fingerprint === fingerprint && priorOperation.type === operationRecord.type) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            failure = makeError("ConflictError", "operation_id réutilisé avec un payload différent.");
            try { transaction.abort(); } catch {}
            return;
          }
          if ((expectedRevision === 0 && priorEntity) ||
              (expectedRevision > 0 && (!priorEntity || Number(priorEntity._server_revision) !== expectedRevision))) {
            failure = makeError("ConflictError", "La version locale de l'enregistrement ne correspond pas à expected_revision.");
            try { transaction.abort(); } catch {}
            return;
          }
          try {
            entityStore.put(localEntity);
            operationsStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
          } catch (error) {
            failure = error;
            try { transaction.abort(); } catch {}
          }
        };
        entityRequest.onsuccess = () => { priorEntity = entityRequest.result; decide(); };
        operationRequest.onsuccess = () => { priorOperation = operationRequest.result; decide(); };
        entityRequest.onerror = () => { failure = entityRequest.error; try { transaction.abort(); } catch {} };
        operationRequest.onerror = () => { failure = operationRequest.error; try { transaction.abort(); } catch {} };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture métier locale annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function persistProductionBundle(bundle, operation) {
      const bundleType = String(bundle?.bundle_type || "");
      const allowedTables = PRODUCTION_BUNDLE_TABLES[bundleType];
      const operationId = String(operation?.operation_id || "").trim();
      const operationType = bundleType === "historical" ? "historical-day.save" : "production.save";
      if (!allowedTables) throw new TypeError("Type de bundle production invalide.");
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) || String(operation?.type || "") !== operationType) {
        throw new TypeError("Identifiant et type d'opération production invalides.");
      }
      if (!Array.isArray(bundle?.rows) || bundle.rows.length < 1 || bundle.rows.length > 40) {
        throw new TypeError("Le bundle production doit contenir entre 1 et 40 lignes.");
      }
      const ids = new Set();
      const rows = bundle.rows.map((item) => {
        const table = String(item?.table || "");
        if (!allowedTables.includes(table) || !ENTITY_STORES[table]) throw new TypeError("Table production non autorisée.");
        const raw = item?.row;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("Ligne production invalide.");
        const keyPath = ENTITY_STORES[table].keyPath;
        const id = String(raw[keyPath] || "").trim();
        if (!id || id.length > 128) throw new TypeError("Identifiant production manquant.");
        const compound = table + ":" + id;
        if (ids.has(compound)) throw new TypeError("Ligne production dupliquée.");
        ids.add(compound);
        const expectedRevision = Number(item.expected_revision ?? raw._server_revision ?? 0);
        if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > 1000000000) {
          throw new TypeError("Révision production invalide.");
        }
        const sourceRow = Object.fromEntries(Object.entries(raw)
          .filter(([field]) => field !== "_server_revision" && field !== "_v3_sync_state"));
        return { table, id, expected_revision: expectedRevision, row: normalizedEntity(table, sourceRow) };
      });
      const byTable = (table) => rows.filter((item) => item.table === table);
      if (bundleType === "historical") {
        const events = byTable("missions_vente"), stocks = byTable("missions_stock"), days = byTable("journees_vente");
        if (events.length !== 1 || stocks.length !== 1 || days.length !== 1 ||
            rows.some(item => item.row.source !== "SAISIE_HISTORIQUE") ||
            String(stocks[0].row.evenement_id || "") !== events[0].id ||
            String(days[0].row.mission_id || "") !== events[0].id ||
            String(days[0].row.stock_mission_id || "") !== stocks[0].id) {
          throw new TypeError("Le contexte de la journée historique est incohérent.");
        }
      } else if (bundleType === "recipe") {
        const recipes = byTable("recettes");
        if (recipes.length !== 1) throw new TypeError("Le bundle recette doit contenir une recette.");
        const recipeId = recipes[0].id;
        if (byTable("recettes_ingredients").some((item) => String(item.row.recette_id || "") !== recipeId)) {
          throw new TypeError("Un ingrédient du bundle référence une autre recette.");
        }
      } else if (bundleType === "cuvee") {
        const cuvees = byTable("cuvees");
        if (cuvees.length !== 1) throw new TypeError("Le bundle cuvée doit contenir une cuvée.");
        const cuveeId = cuvees[0].id;
        if (byTable("cuvees_ingredients_reels").some((item) => String(item.row.cuvee_id || "") !== cuveeId) ||
            byTable("cuvees_matieres_consommees").some((item) => String(item.row.cuvee_id || "") !== cuveeId)) {
          throw new TypeError("Une ligne du bundle référence une autre cuvée.");
        }
        if (byTable("mouvements_matieres").some((item) =>
          String(item.row.source_type || "") !== "cuvee" || String(item.row.source_id || "") !== cuveeId)) {
          throw new TypeError("Un mouvement du bundle ne référence pas la cuvée.");
        }
      }
      const payload = { bundle_type: bundleType, rows };
      const fingerprint = stableJson(payload);
      const now = nowIso();
      const operationRecord = {
        ...operation,
        operation_id: operationId,
        type: operationType,
        payload,
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || ""),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || now),
        next_attempt_at: String(operation.next_attempt_at || now)
      };
      const localRows = rows.map((item) => ({
        ...item,
        localRow: { ...item.row, _server_revision: item.expected_revision, _v3_sync_state: "pending" }
      }));
      const db = await open();
      const storeNames = [...new Set(["pending_operations", ...rows.map((item) => item.table)])];
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const requests = [operationStore.get(operationId),
          ...localRows.map((item) => transaction.objectStore(item.table).get(item.id))];
        const results = new Array(requests.length);
        let remaining = requests.length;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const [priorOperation, ...priorRows] = results;
          if (priorOperation) {
            if (priorOperation.type === operationType && priorOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationId };
              return;
            }
            abort(makeError("ConflictError", "operation_id réutilisé avec un payload différent."));
            return;
          }
          for (let index = 0; index < localRows.length; index += 1) {
            const item = localRows[index];
            const prior = priorRows[index];
            if (item.expected_revision === 0 ? Boolean(prior) :
                (!prior || Number(prior._server_revision ?? 0) !== item.expected_revision ||
                 prior._v3_sync_state === "pending")) {
              abort(makeError("ConflictError", "La révision locale ne correspond pas à la révision serveur de production."));
              return;
            }
          }
          try {
            for (const item of localRows) transaction.objectStore(item.table).put(item.localRow);
            operationStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationId };
          } catch (error) { abort(error); }
        };
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture locale du bundle production impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale du bundle production annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmProductionOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer la production.");
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || !["production.save", "historical-day.save"].includes(queued.type)) throw new Error("Opération production locale inconnue.");
      const payload = queued.payload || {};
      const allowedTables = PRODUCTION_BUNDLE_TABLES[String(payload.bundle_type || "")];
      if ((payload.bundle_type === "historical") !== (queued.type === "historical-day.save")) throw new Error("Type de bundle local incohérent.");
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (!allowedTables || !rows.length || rows.some((item) => !allowedTables.includes(String(item.table || "")))) {
        throw new Error("Bundle production local invalide à la confirmation.");
      }
      const revisionMap = serverReceipt.revisions || {};
      const localRows = rows.map((item) => {
        const table = String(item.table || "");
        const keyPath = ENTITY_STORES[table]?.keyPath;
        const row = item.row;
        const id = String(row?.[keyPath] || "").trim();
        const expectedRevision = Number(item.expected_revision);
        const revision = Number(revisionMap[table + ":" + id]);
        if (!keyPath || !id || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
            !Number.isSafeInteger(revision) || revision !== expectedRevision + 1) {
          throw new TypeError("L'accusé serveur contient une révision production invalide.");
        }
        return { table, id, expectedRevision, revision };
      });
      const storeNames = [...new Set(["pending_operations", ...localRows.map((item) => item.table)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(safeOperationId);
        const requests = localRows.map((item) => transaction.objectStore(item.table).get(item.id));
        const results = new Array(requests.length);
        let remaining = requests.length + 1;
        let operation;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          if (!operation || operation.type !== queued.type) {
            abort(new Error("Opération production locale absente."));
            return;
          }
          if (operation.state === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          for (let index = 0; index < localRows.length; index += 1) {
            const item = localRows[index];
            const saved = results[index];
            if (!saved || Number(saved._server_revision ?? 0) !== item.expectedRevision ||
                saved._v3_sync_state !== "pending") {
              abort(new Error("La ligne locale a changé avant la confirmation du bundle production."));
              return;
            }
            const updatedAt = String(serverReceipt.updated_at || "");
            transaction.objectStore(item.table).put({
              ...saved,
              ...(updatedAt && Object.hasOwn(saved, "updated_at") ? { updated_at: updatedAt } : {}),
              _server_revision: item.revision, _v3_sync_state: "synced"
            });
          }
          const cursor = Number(serverReceipt.server_cursor) || 0;
          const revisions = serverReceipt.revisions || {};
          operationStore.put({
            ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: nowIso(), server_cursor: cursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent), revisions, server_cursor: cursor },
            last_error: ""
          });
          answer = { confirmed: true, idempotent: Boolean(serverReceipt.idempotent),
            operation_id: safeOperationId, server_cursor: cursor };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération production impossible."));
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture des lignes production impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale du bundle production annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function persistClosureBundle(bundle, operation) {
      const closure = normalizedEntity("clotures_journees", bundle?.cloture);
      const closureId = String(closure.cloture_id || "").trim();
      const dayId = String(closure.journee_id || "").trim();
      const stockId = String(closure.stock_mission_id || "").trim();
      if (!closureId || !dayId || !stockId || String(closure.salon_id || "") !== dayId) {
        throw new TypeError("La clôture locale doit avoir des identifiants journée, stock et clé salon cohérents.");
      }
      if (!operation || String(operation.type || "") !== "closure.save" || !String(operation.operation_id || "").trim()) {
        throw new TypeError("Une opération de clôture stable est requise.");
      }
      const movements = (Array.isArray(bundle.movements) ? bundle.movements : []).map((movement) => normalizedEntity("mouvements_stock", movement));
      const movementIds = movements.map((movement) => String(movement.mouvement_stock_id || "").trim());
      if (movementIds.some((id) => !id) || new Set(movementIds).size !== movementIds.length) {
        throw new TypeError("Les mouvements de clôture doivent avoir des identifiants stables et uniques.");
      }
      const journee = bundle.journee ? normalizedEntity("journees_vente", bundle.journee) : null;
      const missionStock = bundle.mission_stock ? normalizedEntity("missions_stock", bundle.mission_stock) : null;
      if (Boolean(journee) !== Boolean(missionStock) ||
          (journee && (String(journee.journee_id) !== dayId || String(journee.stock_mission_id) !== stockId)) ||
          (missionStock && String(missionStock.mission_id) !== stockId)) {
        throw new TypeError("Le patch local de clôture ne correspond pas à sa journée et sa mission de stock.");
      }
      const expectedRevisions = operation.payload?.expected_revisions || {};
      const closureRevision = Number(expectedRevisions.closure ?? closure._server_revision ?? 0);
      const dayRevision = journee ? Number(expectedRevisions.journee ?? journee._server_revision ?? 0) : null;
      const stockRevision = missionStock ? Number(expectedRevisions.mission_stock ?? missionStock._server_revision ?? 0) : null;
      if ([closureRevision, ...(journee ? [dayRevision, stockRevision] : [])].some((value) => !Number.isSafeInteger(value) || value < 0)) {
        throw new TypeError("Les révisions locales de la clôture sont invalides.");
      }
      const now = nowIso();
      const payload = operation.payload || {
        cloture: closure, movements, journee, mission_stock: missionStock, expected_revisions: expectedRevisions
      };
      const fingerprint = String(operation.payload_fingerprint || stableJson(payload));
      const operationRecord = {
        ...operation,
        operation_id: String(operation.operation_id),
        type: "closure.save",
        payload,
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || ""),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || now),
        next_attempt_at: String(operation.next_attempt_at || now)
      };
      const localClosure = { ...closure, _server_revision: closureRevision, _v3_sync_state: "pending" };
      const localMovements = movements.map((movement) => {
        const revision = Number(expectedRevisions.movements?.[movement.mouvement_stock_id] ?? movement._server_revision ?? 0);
        if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError("Révision de mouvement de clôture invalide.");
        return { ...movement, _server_revision: revision, _v3_sync_state: "pending" };
      });
      const localJournee = journee && { ...journee, _server_revision: dayRevision, _v3_sync_state: "pending" };
      const localMissionStock = missionStock && { ...missionStock, _server_revision: stockRevision, _v3_sync_state: "pending" };
      const db = await open();
      const storeNames = ["clotures_journees", "mouvements_stock", "pending_operations"];
      if (journee) storeNames.push("journees_vente", "missions_stock");
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const closureStore = transaction.objectStore("clotures_journees");
        const movementStore = transaction.objectStore("mouvements_stock");
        const operationStore = transaction.objectStore("pending_operations");
        const requests = [
          closureStore.get(localClosure.salon_id),
          operationStore.get(operationRecord.operation_id),
          ...localMovements.map((movement) => movementStore.get(movement.mouvement_stock_id))
        ];
        if (journee) {
          requests.push(transaction.objectStore("journees_vente").get(localJournee.journee_id));
          requests.push(transaction.objectStore("missions_stock").get(localMissionStock.mission_id));
        }
        const results = new Array(requests.length);
        let remaining = requests.length;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const [priorClosure, priorOperation, ...rest] = results;
          if (priorOperation) {
            if (priorOperation.payload_fingerprint === fingerprint && priorOperation.type === "closure.save") {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            abort(makeError("ConflictError", "operation_id réutilisé avec un payload différent."));
            return;
          }
          const currentClosureRevision = Number(priorClosure?._server_revision ?? 0);
          if (priorClosure && (priorClosure._v3_sync_state === "pending" || currentClosureRevision !== closureRevision)) {
            abort(makeError("ConflictError", "La clôture locale a changé depuis sa lecture serveur."));
            return;
          }
          let cursor = 0;
          const priorMovements = rest.slice(cursor, cursor + localMovements.length); cursor += localMovements.length;
          for (let index = 0; index < localMovements.length; index += 1) {
            const prior = priorMovements[index];
            const movement = localMovements[index];
            const expected = movement._server_revision;
            if (prior && (prior._v3_sync_state === "pending" || Number(prior._server_revision ?? 0) !== expected)) {
              abort(makeError("ConflictError", "Un mouvement de stock a changé depuis sa lecture serveur."));
              return;
            }
          }
          let priorDay;
          let priorMission;
          if (journee) {
            priorDay = rest[cursor];
            priorMission = rest[cursor + 1];
            if ((priorDay && (priorDay._v3_sync_state === "pending" || Number(priorDay._server_revision ?? 0) !== dayRevision)) ||
                (priorMission && (priorMission._v3_sync_state === "pending" || Number(priorMission._server_revision ?? 0) !== stockRevision))) {
              abort(makeError("ConflictError", "La journée ou la mission de stock a changé depuis sa lecture serveur."));
              return;
            }
          }
          try {
            closureStore.put(localClosure);
            for (const movement of localMovements) movementStore.put(movement);
            if (journee) {
              transaction.objectStore("journees_vente").put(localJournee);
              transaction.objectStore("missions_stock").put(localMissionStock);
            }
            operationStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
          } catch (error) { abort(error); }
        };
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture locale de clôture impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale de clôture annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmClosureOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer la clôture.");
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "closure.save") throw new Error("Opération locale de clôture inconnue.");
      const payload = queued.payload || {};
      const closure = payload.cloture;
      if (!closure?.salon_id || !closure?.cloture_id) throw new Error("Payload de clôture absent de l'opération locale.");
      const movementRows = Array.isArray(payload.movements) ? payload.movements : [];
      const revisionMap = serverReceipt.revision || {};
      const tableStores = ["pending_operations", "clotures_journees", "mouvements_stock"];
      if (payload.journee) tableStores.push("journees_vente", "missions_stock");
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(tableStores, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const closureStore = transaction.objectStore("clotures_journees");
        const movementStore = transaction.objectStore("mouvements_stock");
        const operationRequest = operationStore.get(safeOperationId);
        const closureRequest = closureStore.get(closure.salon_id);
        const movementRequests = movementRows.map((row) => movementStore.get(row.mouvement_stock_id));
        const dayRequest = payload.journee ? transaction.objectStore("journees_vente").get(payload.journee.journee_id) : null;
        const stockRequest = payload.mission_stock ? transaction.objectStore("missions_stock").get(payload.mission_stock.mission_id) : null;
        const requests = [operationRequest, closureRequest, ...movementRequests, ...(dayRequest ? [dayRequest] : []), ...(stockRequest ? [stockRequest] : [])];
        const results = new Array(requests.length);
        let remaining = requests.length;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const [operation, savedClosure, ...rest] = results;
          if (!operation) { abort(new Error("Opération locale de clôture introuvable.")); return; }
          if (operation.state === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          if (!savedClosure) { abort(new Error("Clôture locale absente au retour serveur.")); return; }
          const serverCursor = Number(serverReceipt.server_cursor) || 0;
          const updatedAt = String(serverReceipt.updated_at || savedClosure.updated_at || nowIso());
          const nextClosure = {
            ...savedClosure,
            updated_at: updatedAt,
            _server_revision: Number(revisionMap[`clotures_journees:${closure.salon_id}`]) ||
              Number(savedClosure._server_revision) + 1,
            _v3_sync_state: "synced"
          };
          closureStore.put(nextClosure);
          let offset = 0;
          for (const movement of movementRows) {
            const saved = rest[offset++];
            if (!saved) { abort(new Error("Mouvement de clôture absent au retour serveur.")); return; }
            movementStore.put({
              ...saved,
              updated_at: updatedAt,
              _server_revision: Number(revisionMap[`mouvements_stock:${movement.mouvement_stock_id}`]) ||
                Number(saved._server_revision) + 1,
              _v3_sync_state: "synced"
            });
          }
          let nextDay;
          let nextStock;
          if (payload.journee) {
            nextDay = rest[offset++];
            nextStock = rest[offset++];
            if (!nextDay || !nextStock) { abort(new Error("Patch de journée ou mission absent au retour serveur.")); return; }
            transaction.objectStore("journees_vente").put({ ...nextDay, updated_at: updatedAt,
              _server_revision: Number(revisionMap[`journees_vente:${nextDay.journee_id}`]) || Number(nextDay._server_revision) + 1,
              _v3_sync_state: "synced" });
            transaction.objectStore("missions_stock").put({ ...nextStock, updated_at: updatedAt,
              _server_revision: Number(revisionMap[`missions_stock:${nextStock.mission_id}`]) || Number(nextStock._server_revision) + 1,
              _v3_sync_state: "synced" });
          }
          operationStore.put({
            ...operation,
            state: "confirmed",
            claimed_by: "",
            lease_until: "",
            confirmed_at: nowIso(),
            server_cursor: serverCursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent),
              server_cursor: serverCursor, revision: revisionMap },
            last_error: ""
          });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: serverCursor };
        };
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture de confirmation de clôture impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale de clôture annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function persistStockPreparationBundle(bundle, operation) {
      const missionStock = normalizedEntity("missions_stock", bundle?.mission_stock || bundle?.missionStock);
      const stockId = String(missionStock.mission_id || "").trim();
      if (!stockId) throw new TypeError("Une préparation de stock doit référencer une mission_stock.");
      if (!operation || String(operation.type || "") !== "stock-preparation.save" || !String(operation.operation_id || "").trim()) {
        throw new TypeError("Une opération stable de préparation de stock est requise.");
      }
      const days = (Array.isArray(bundle.journees) ? bundle.journees : []).map((row) => normalizedEntity("journees_vente", row));
      const movements = (Array.isArray(bundle.mouvements) ? bundle.mouvements : []).map((row) => normalizedEntity("mouvements_stock", row));
      const dayIds = days.map((row) => String(row.journee_id || "").trim());
      const movementIds = movements.map((row) => String(row.mouvement_stock_id || "").trim());
      if (dayIds.some((id) => !id) || new Set(dayIds).size !== dayIds.length ||
          days.some((row) => String(row.stock_mission_id || "") !== stockId)) {
        throw new TypeError("Les journées préparées doivent référencer la mission de stock et avoir des identifiants uniques.");
      }
      if (movementIds.some((id) => !id) || new Set(movementIds).size !== movementIds.length ||
          movements.some((row) => String(row.stock_mission_id || "") !== stockId || !String(row.journee_id || "").trim() ||
            (dayIds.length && !dayIds.includes(String(row.journee_id))))) {
        throw new TypeError("Les mouvements préparés doivent référencer la mission de stock et leurs journées.");
      }
      const expected = operation.payload?.expected_revisions || bundle.expected_revisions || {};
      const missionRevision = Number(expected.mission_stock ?? missionStock._server_revision ?? 0);
      const dayRevisions = Object.fromEntries(days.map((row) => [row.journee_id,
        Number(expected.days?.[row.journee_id] ?? row._server_revision ?? 0)]));
      const movementRevisions = Object.fromEntries(movements.map((row) => [row.mouvement_stock_id,
        Number(expected.movements?.[row.mouvement_stock_id] ?? row._server_revision ?? 0)]));
      if (![missionRevision, ...Object.values(dayRevisions), ...Object.values(movementRevisions)]
        .every((revision) => Number.isSafeInteger(revision) && revision >= 0)) {
        throw new TypeError("Révisions serveur invalides dans la préparation de stock.");
      }
      const payload = operation.payload || {
        mission_stock: missionStock, journees: days, mouvements,
        expected_revisions: { mission_stock: missionRevision, days: dayRevisions, movements: movementRevisions }
      };
      const fingerprint = String(operation.payload_fingerprint || stableJson(payload));
      const now = nowIso();
      const operationRecord = {
        ...operation,
        operation_id: String(operation.operation_id),
        type: "stock-preparation.save",
        payload,
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || ""),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || now),
        next_attempt_at: String(operation.next_attempt_at || now)
      };
      const localMission = { ...missionStock, _server_revision: missionRevision, _v3_sync_state: "pending",
        _v3_operation_id: operationRecord.operation_id };
      const localDays = days.map((row) => ({ ...row, _server_revision: dayRevisions[row.journee_id], _v3_sync_state: "pending",
        _v3_operation_id: operationRecord.operation_id }));
      const localMovements = movements.map((row) => ({ ...row, _server_revision: movementRevisions[row.mouvement_stock_id], _v3_sync_state: "pending",
        _v3_operation_id: operationRecord.operation_id }));
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["missions_stock", "journees_vente", "mouvements_stock", "pending_operations"], "readwrite");
        const stockStore = transaction.objectStore("missions_stock");
        const dayStore = transaction.objectStore("journees_vente");
        const movementStore = transaction.objectStore("mouvements_stock");
        const operationStore = transaction.objectStore("pending_operations");
        const requests = [operationStore.get(operationRecord.operation_id), stockStore.get(stockId),
          ...localDays.map((row) => dayStore.get(row.journee_id)),
          ...localMovements.map((row) => movementStore.get(row.mouvement_stock_id))];
        const results = new Array(requests.length);
        let remaining = requests.length;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const [priorOperation, priorMission, ...rest] = results;
          let coalescing = false;
          if (priorOperation) {
            if (priorOperation.type === operationRecord.type && priorOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            const replaceableState = priorOperation.state === "pending" ||
              (priorOperation.state === "needs_intervention" && priorOperation.last_error === "business_write_disabled");
            if (priorOperation.type !== operationRecord.type || !replaceableState) {
              abort(makeError("ConflictError", "operation_id réutilisé avec un payload différent."));
              return;
            }
            coalescing = true;
          }
          const belongsToOperation = (row) => Boolean(coalescing && row &&
            row._v3_sync_state === "pending" && row._v3_operation_id === operationRecord.operation_id);
          if (missionRevision === 0) {
            if (priorMission && (Number(priorMission._server_revision ?? 0) !== 0 || !belongsToOperation(priorMission))) {
              abort(makeError("ConflictError", "La mission de stock locale ne correspond pas à une création serveur."));
              return;
            }
          } else if (!priorMission || Number(priorMission._server_revision ?? 0) !== missionRevision ||
              (priorMission._v3_sync_state === "pending" && !belongsToOperation(priorMission))) {
            abort(makeError("ConflictError", "La mission de stock locale ne correspond pas à la révision serveur lue."));
            return;
          }
          const priorDays = rest.slice(0, localDays.length);
          for (let index = 0; index < localDays.length; index += 1) {
            const prior = priorDays[index];
            if (!prior || Number(prior._server_revision ?? 0) !== dayRevisions[localDays[index].journee_id] ||
                (prior._v3_sync_state === "pending" && !belongsToOperation(prior))) {
              abort(makeError("ConflictError", "Une journée locale ne correspond pas à sa révision serveur."));
              return;
            }
          }
          const priorMovements = rest.slice(localDays.length);
          for (let index = 0; index < localMovements.length; index += 1) {
            const prior = priorMovements[index];
            const expectedRevision = movementRevisions[localMovements[index].mouvement_stock_id];
            if ((expectedRevision === 0 && prior && !belongsToOperation(prior)) || (expectedRevision > 0 &&
                (!prior || Number(prior._server_revision ?? 0) !== expectedRevision ||
                  (prior._v3_sync_state === "pending" && !belongsToOperation(prior))))) {
              abort(makeError("ConflictError", "Un mouvement local ne correspond pas à sa révision serveur."));
              return;
            }
          }
          try {
            stockStore.put(localMission);
            for (const row of localDays) dayStore.put(row);
            for (const row of localMovements) movementStore.put(row);
            if (coalescing) {
              operationStore.put({ ...priorOperation, ...operationRecord, created_at: priorOperation.created_at,
                attempts: 0, next_attempt_at: now, claimed_by: "", lease_until: "", last_error: "" });
            } else {
              operationStore.add(operationRecord);
            }
            answer = { saved: true, local: true, coalesced: coalescing, operation_id: operationRecord.operation_id };
          } catch (error) { abort(error); }
        };
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture locale de préparation de stock impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale de préparation de stock annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmStockPreparationOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer la préparation.");
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "stock-preparation.save") throw new Error("Opération locale de préparation inconnue.");
      const payload = queued.payload || {};
      const mission = payload.mission_stock;
      const days = Array.isArray(payload.journees) ? payload.journees : [];
      const movements = Array.isArray(payload.mouvements) ? payload.mouvements : [];
      if (!mission?.mission_id) throw new Error("Mission de stock absente du payload de préparation.");
      const revisionMap = serverReceipt.revision || {};
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "missions_stock", "journees_vente", "mouvements_stock"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const stockStore = transaction.objectStore("missions_stock");
        const dayStore = transaction.objectStore("journees_vente");
        const movementStore = transaction.objectStore("mouvements_stock");
        const requests = [operationStore.get(safeOperationId), stockStore.get(mission.mission_id),
          ...days.map((row) => dayStore.get(row.journee_id)),
          ...movements.map((row) => movementStore.get(row.mouvement_stock_id))];
        const results = new Array(requests.length);
        let remaining = requests.length;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const [operation, savedMission, ...rest] = results;
          if (!operation) { abort(new Error("Opération locale de préparation introuvable.")); return; }
          if (operation.state === "confirmed") { answer = { confirmed: true, idempotent: true, operation_id: safeOperationId }; return; }
          if (!savedMission) { abort(new Error("Mission de stock locale absente au retour serveur.")); return; }
          const updatedAt = String(serverReceipt.updated_at || savedMission.updated_at || nowIso());
          const cursor = Number(serverReceipt.server_cursor) || 0;
          const revisionFor = (table, key, saved) => Number(revisionMap[`${table}:${key}`]) || Number(saved._server_revision || 0) + 1;
          stockStore.put({ ...savedMission, updated_at: updatedAt,
            _server_revision: revisionFor("missions_stock", mission.mission_id, savedMission), _v3_sync_state: "synced", _v3_operation_id: "" });
          let offset = 0;
          for (const row of days) {
            const saved = rest[offset++];
            if (!saved) { abort(new Error("Journée locale absente au retour serveur.")); return; }
            dayStore.put({ ...saved, updated_at: updatedAt,
              _server_revision: revisionFor("journees_vente", row.journee_id, saved), _v3_sync_state: "synced", _v3_operation_id: "" });
          }
          for (const row of movements) {
            const saved = rest[offset++];
            if (!saved) { abort(new Error("Mouvement local absent au retour serveur.")); return; }
            movementStore.put({ ...saved, updated_at: updatedAt,
              _server_revision: revisionFor("mouvements_stock", row.mouvement_stock_id, saved), _v3_sync_state: "synced", _v3_operation_id: "" });
          }
          operationStore.put({ ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: nowIso(), server_cursor: cursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent),
              server_cursor: cursor, revision: revisionMap }, last_error: "" });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: cursor };
        };
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture locale de confirmation de préparation impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale de préparation annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    function validateEventPlanBundle(bundle, operation) {
      const inscription = normalizedEntity("inscriptions_evenements", bundle?.inscription);
      const mission = bundle?.event || bundle?.mission
        ? normalizedEntity("missions_vente", bundle.event || bundle.mission) : null;
      const days = Array.isArray(bundle?.journees) ? bundle.journees.map((row) => normalizedEntity("journees_vente", row)) : [];
      const operationId = String(operation?.operation_id || "").trim();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) || String(operation?.type || "") !== "event-plan.save") {
        throw new TypeError("Identifiant et type d'opération de plan évènement invalides.");
      }
      const inscriptionId = String(inscription.inscription_id || "").trim();
      if (!inscriptionId) throw new TypeError("L'inscription doit posséder un inscription_id stable.");
      const missionId = String(mission?.mission_id || "").trim();
      if (mission && (!missionId || String(mission.inscription_id || "") !== inscriptionId ||
          String(inscription.evenement_id || inscription.mission_id || "") !== missionId)) {
        throw new TypeError("L'évènement doit être lié à la même inscription.");
      }
      if (mission && (!isIsoCalendarDate(mission.date_debut) || !isIsoCalendarDate(mission.date_fin) ||
          String(mission.date_fin) < String(mission.date_debut))) {
        throw new TypeError("Les dates ISO de l'évènement sont invalides.");
      }
      if (days.length > 100 || (days.length && !mission)) throw new TypeError("Lot de journées invalide ou sans évènement.");
      const expected = bundle.expected_revisions || {};
      const rows = [{ store: "inscriptions_evenements", table: "inscriptions_evenements", key: inscriptionId,
        record: inscription, revision: Number(expected.inscription ?? inscription._server_revision ?? 0) }];
      if (mission) rows.push({ store: "missions_vente", table: "missions_vente", key: missionId,
        record: mission, revision: Number(expected.mission ?? mission._server_revision ?? 0) });
      const dayIds = new Set();
      const activeDates = new Set();
      for (const day of days) {
        const dayId = String(day.journee_id || "").trim();
        const status = String(day.statut || "prevu").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
        if (!dayId || dayIds.has(dayId) || String(day.mission_id || "") !== missionId ||
            String(day.evenement_id || missionId) !== missionId || String(day.stock_mission_id || "").trim() ||
            !["prevu", "annule"].includes(status) || day.started_at || day.closed_at || !isIsoCalendarDate(day.date) ||
            (status === "prevu" && (String(day.date) < String(mission.date_debut) || String(day.date) > String(mission.date_fin) || activeDates.has(String(day.date))))) {
          throw new TypeError("Journée invalide ou déjà utilisée pour modifier un plan évènement.");
        }
        dayIds.add(dayId);
        if (status === "prevu") activeDates.add(String(day.date));
        rows.push({ store: "journees_vente", table: "journees_vente", key: dayId, record: day,
          revision: Number(expected.days?.[dayId] ?? day._server_revision ?? 0) });
      }
      if (rows.some((row) => !Number.isSafeInteger(row.revision) || row.revision < 0)) {
        throw new TypeError("Révisions serveur invalides pour le plan évènement.");
      }
      const payload = { inscription, event: mission, journees: days,
        expected_revisions: { inscription: rows[0].revision, mission: mission ? rows.find((row) => row.table === "missions_vente").revision : null,
          days: Object.fromEntries(rows.filter((row) => row.table === "journees_vente").map((row) => [row.key, row.revision])) } };
      return { operationId, rows, payload };
    }


    function proOrderCents(value) {
      if (typeof value !== "number" && typeof value !== "string") return null;
      let text = String(value).trim().replace(/\s/g, "");
      if (text.includes(",") && !text.includes(".")) text = text.replace(",", ".");
      if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) return null;
      const negative = text.startsWith("-");
      const parts = (negative ? text.slice(1) : text).split(".");
      const cents = Number(parts[0]) * 100 + Number((parts[1] || "").padEnd(2, "0"));
      return Number.isSafeInteger(cents) ? (negative ? -cents : cents) : null;
    }

    function validateProOrderBundle(bundle, operation) {
      const commande = normalizedEntity("commandes_pro", bundle?.commande);
      const lignes = Array.isArray(bundle?.lignes)
        ? bundle.lignes.map((row) => normalizedEntity("commandes_pro_lignes", row)) : [];
      const document = normalizedEntity("documents", bundle?.document);
      const operationId = String(operation?.operation_id || "").trim();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) || String(operation?.type || "") !== "pro-order.save") {
        throw new TypeError("Identifiant et type d'opération de commande professionnelle invalides.");
      }
      const commandeId = String(commande.commande_id || "").trim();
      const clientId = String(commande.client_id || "").trim();
      const documentId = String(document.document_id || "").trim();
      if (!commandeId || !clientId || !documentId || !String(document.numero_document || "").trim() ||
          !lignes.length || lignes.length > 100) {
        throw new TypeError("Commande, client, numéro de facture, document et lignes obligatoires.");
      }
      if (!isIsoCalendarDate(commande.date_commande) ||
          (commande.date_livraison_prevue && !isIsoCalendarDate(commande.date_livraison_prevue))) {
        throw new TypeError("Dates de commande ISO invalides.");
      }
      if (commande.statut !== "facturee" ||
          !["commande_ferme", "depot_initial", "reassort_depot", "regularisation_depot"].includes(String(commande.type_operation || "")) ||
          !["paye", "partiel", "non_paye"].includes(String(commande.paiement_statut || "")) ||
          !["VIR", "CB", "ESP", "CHQ", "AUTRE"].includes(String(commande.mode_paiement || ""))) {
        throw new TypeError("Statut ou type de commande professionnelle invalide.");
      }
      const invoiceCents = proOrderCents(commande.montant_total_ttc);
      const orderHtCents = proOrderCents(commande.montant_total_ht);
      const orderVatCents = proOrderCents(commande.montant_tva);
      if (!Number.isSafeInteger(invoiceCents) || invoiceCents <= 0 ||
          orderHtCents !== invoiceCents || proOrderCents(commande.taux_tva) !== 0 || orderVatCents !== 0) {
        throw new TypeError("Le montant professionnel doit être strictement HT=TTC avec TVA à zéro.");
      }
      if (document.type_document !== "facture" || document.prestataire !== "historique" ||
          !["payee", "facture_creee"].includes(String(document.statut || "")) ||
          String(document.commande_id || "") !== commandeId || String(document.client_id || "") !== clientId ||
          proOrderCents(document.montant_ttc) !== invoiceCents ||
          proOrderCents(document.montant_ht) !== invoiceCents ||
          proOrderCents(document.taux_tva) !== 0 || proOrderCents(document.montant_tva) !== 0) {
        throw new TypeError("La référence documentaire ne correspond pas à la commande historique.");
      }
      const lineIds = new Set();
      let lineTotal = 0;
      for (const line of lignes) {
        const lineId = String(line.commande_ligne_id || "").trim();
        const quantity = Number(line.quantite);
        const total = proOrderCents(line.total_ligne_ttc);
        if (!lineId || lineIds.has(lineId) || String(line.commande_id || "") !== commandeId ||
            !String(line.sku_id || "").trim() || !Number.isSafeInteger(quantity) || quantity <= 0 ||
            Number(line.quantite_facturee) !== quantity || String(line.quantite_deposee || "") !== "" ||
            String(line.quantite_vendue || "") !== "" || String(line.quantite_reprise || "") !== "" ||
            !Number.isSafeInteger(total) || total < 0 || proOrderCents(line.total_ligne_ht) !== total ||
            proOrderCents(line.prix_unitaire_ttc) === null ||
            proOrderCents(line.prix_unitaire_ht) !== proOrderCents(line.prix_unitaire_ttc) ||
            proOrderCents(line.taux_tva) !== 0) {
          throw new TypeError("Ligne de commande professionnelle invalide.");
        }
        lineIds.add(lineId);
        lineTotal += total;
      }
      if (lineTotal !== invoiceCents) throw new TypeError("Le total des lignes ne correspond pas au montant facturé.");
      const expected = bundle.expected_revisions || {};
      const clientRevision = Number(expected.client ?? bundle.client_revision ?? 0);
      const clientOperationId = String(operation?.depends_on_operation_id || "").trim();
      if (!Number.isSafeInteger(clientRevision) || clientRevision < 0 ||
          (clientOperationId && !/^[A-Za-z0-9._:-]{8,128}$/.test(clientOperationId)) ||
          (clientRevision === 0 && !clientOperationId)) {
        throw new TypeError("Un client synchronisé ou une opération client préalable est requis.");
      }
      const rows = [
        { store: "commandes_pro", table: "commandes_pro", key: commandeId, record: commande, revision: 0 },
        ...lignes.map((line) => ({ store: "commandes_pro_lignes", table: "commandes_pro_lignes",
          key: String(line.commande_ligne_id), record: line, revision: 0 })),
        { store: "documents", table: "documents", key: documentId, record: document, revision: 0 }
      ];
      const payload = { commande, lignes, document,
        expected_revisions: { client: clientRevision, commande: 0, document: 0,
          lignes: Object.fromEntries(lignes.map((line) => [String(line.commande_ligne_id), 0])) } };
      return { operationId, commandeId, clientId, documentId, clientRevision, rows, payload };
    }
    async function persistEventPlanBundle(bundle, operation) {
      const validated = validateEventPlanBundle(bundle, operation);
      const fingerprint = stableJson(validated.payload);
      const operationRecord = {
        ...operation,
        operation_id: validated.operationId,
        type: "event-plan.save",
        payload: validated.payload,
        payload_fingerprint: fingerprint,
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso())
      };
      const storeNames = [...new Set([...validated.rows.map((row) => row.store), "pending_operations"])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(operationRecord.operation_id);
        const requests = validated.rows.map((row) => transaction.objectStore(row.store).get(row.key));
        const results = new Array(requests.length);
        let remaining = requests.length + 1;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const priorOperation = results[0];
          const priorRows = results.slice(1);
          if (priorOperation) {
            if (priorOperation.type === operationRecord.type && priorOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            abort(makeError("ConflictError", "operation_id réutilisé avec un contenu différent."));
            return;
          }
          for (let index = 0; index < validated.rows.length; index += 1) {
            const row = validated.rows[index], prior = priorRows[index];
            if ((row.revision === 0 && prior) || (row.revision > 0 && (!prior ||
                Number(prior._server_revision || 0) !== row.revision || prior._v3_sync_state === "pending"))) {
              abort(makeError("ConflictError", `La révision locale de ${row.store}:${row.key} est obsolète.`));
              return;
            }
          }
          try {
            validated.rows.forEach((row) => transaction.objectStore(row.store).put({
              ...row.record, _server_revision: row.revision, _v3_sync_state: "pending"
            }));
            operationStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
          } catch (error) { abort(error); }
        };
        operationRequest.onsuccess = () => { results[0] = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération évènement impossible."));
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index + 1] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture du plan évènement impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale du plan évènement annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmEventPlanOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "event-plan.save") throw new Error("Opération locale de plan évènement inconnue.");
      const payload = queued.payload || {};
      const rows = [
        ...(payload.inscription ? [{ store: "inscriptions_evenements", table: "inscriptions_evenements", row: payload.inscription }] : []),
        ...(payload.event ? [{ store: "missions_vente", table: "missions_vente", row: payload.event }] : []),
        ...(Array.isArray(payload.journees) ? payload.journees.map((row) => ({ store: "journees_vente", table: "journees_vente", row })) : [])
      ];
      if (!rows.length) throw new Error("Le plan évènement local ne contient aucune ligne.");
      const revisionMap = serverReceipt.revision || {};
      const storeNames = [...new Set(["pending_operations", ...rows.map((row) => row.store)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(safeOperationId);
        const requests = rows.map((item) => transaction.objectStore(item.store).get(item.row[item.store === "inscriptions_evenements" ? "inscription_id" : item.store === "missions_vente" ? "mission_id" : "journee_id"]));
        const results = new Array(requests.length);
        let remaining = requests.length + 1;
        let operation;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          if (!operation || operation.type !== "event-plan.save") { abort(new Error("Opération de plan évènement absente.")); return; }
          if (operation.state === "confirmed") { answer = { confirmed: true, idempotent: true, operation_id: safeOperationId }; return; }
          const updatedAt = String(serverReceipt.updated_at || nowIso());
          for (let index = 0; index < rows.length; index += 1) {
            const item = rows[index], saved = results[index];
            const key = item.row[item.store === "inscriptions_evenements" ? "inscription_id" : item.store === "missions_vente" ? "mission_id" : "journee_id"];
            const revision = Number(revisionMap[`${item.table}:${key}`]);
            if (!saved || !Number.isSafeInteger(revision) || revision < 1) { abort(new Error(`Accusé serveur incomplet pour ${item.table}:${key}.`)); return; }
            transaction.objectStore(item.store).put({ ...saved, updated_at: updatedAt, _server_revision: revision, _v3_sync_state: "synced" });
          }
          const cursor = Number(serverReceipt.server_cursor) || 0;
          operationStore.put({ ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: nowIso(), server_cursor: cursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent), revision: revisionMap, server_cursor: cursor }, last_error: "" });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: cursor };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération évènement impossible."));
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture de confirmation évènement impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale du plan évènement annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }



    function validateProOrderActivityBundle(bundle, operation) {
      const commande = normalizedEntity("commandes_pro", bundle?.commande);
      const lignes = Array.isArray(bundle?.lignes)
        ? bundle.lignes.map((row) => normalizedEntity("commandes_pro_lignes", row)) : [];
      const document = bundle?.document ? normalizedEntity("documents", bundle.document) : null;
      const operationId = String(operation?.operation_id || "").trim();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(operationId) || String(operation?.type || "") !== "pro-order.activity") {
        throw new TypeError("Identifiant et type d'opération de dépôt professionnel invalides.");
      }
      const commandeId = String(commande.commande_id || "").trim();
      const clientId = String(commande.client_id || "").trim();
      if (!commandeId || !clientId || !lignes.length || lignes.length > 100) {
        throw new TypeError("Commande, client et lignes de dépôt obligatoires.");
      }
      if (!isIsoCalendarDate(commande.date_commande) ||
          (commande.date_livraison_prevue && !isIsoCalendarDate(commande.date_livraison_prevue))) {
        throw new TypeError("Dates de commande ISO invalides.");
      }
      if (!["depot_vente_complet", "depot_vente_releve", "depot_vente_reappro"].includes(String(commande.type_operation || "")) ||
          !["a_facturer", "stock_mis_a_jour"].includes(String(commande.statut || "")) ||
          !["a_regler", "paye", "attente"].includes(String(commande.paiement_statut || "")) ||
          !["VIR", "CB", "ESP", "CHQ", "AUTRE"].includes(String(commande.mode_paiement || ""))) {
        throw new TypeError("Statut ou type d'opération de dépôt professionnel invalide.");
      }
      const amountCents = proOrderCents(commande.montant_total_ttc);
      if (!Number.isSafeInteger(amountCents) || amountCents < 0 ||
          proOrderCents(commande.montant_total_ht) !== amountCents ||
          proOrderCents(commande.taux_tva) !== 0 || proOrderCents(commande.montant_tva) !== 0) {
        throw new TypeError("Le montant professionnel doit être HT=TTC avec TVA à zéro.");
      }
      const lineIds = new Set();
      const skuIds = new Set();
      let lineTotal = 0, soldTotal = 0, depositTotal = 0, movementTotal = 0;
      for (const line of lignes) {
        const lineId = String(line.commande_ligne_id || "").trim();
        const skuId = String(line.sku_id || "").trim();
        const quantity = Number(line.quantite), deposit = Number(line.quantite_deposee);
        const sold = Number(line.quantite_vendue), returned = Number(line.quantite_reprise);
        const billed = Number(line.quantite_facturee);
        const total = proOrderCents(line.total_ligne_ttc);
        const totalHt = proOrderCents(line.total_ligne_ht);
        const unit = proOrderCents(line.prix_unitaire_ttc), unitHt = proOrderCents(line.prix_unitaire_ht);
        if (!lineId || lineIds.has(lineId) || !skuId || skuIds.has(skuId) ||
            String(line.commande_id || "") !== commandeId ||
            [quantity, deposit, sold, returned, billed].some((n) => !Number.isSafeInteger(n) || n < 0) ||
            quantity <= 0 || deposit + sold + returned !== quantity || billed !== sold ||
            !Number.isSafeInteger(total) || total < 0 || totalHt !== total ||
            !Number.isSafeInteger(unit) || unit < 0 || unitHt !== unit || proOrderCents(line.taux_tva) !== 0 ||
            (sold === 0 && (total !== 0 || unit !== 0)) || (sold > 0 && (total <= 0 || Math.abs(unit * sold - total) > Math.floor(sold / 2)))) {
          throw new TypeError("Ligne de dépôt professionnel invalide.");
        }
        lineIds.add(lineId); skuIds.add(skuId);
        lineTotal += total; soldTotal += sold; depositTotal += deposit; movementTotal += quantity;
      }
      if (movementTotal <= 0 || soldTotal + depositTotal <= 0 ||
          soldTotal === 0 && amountCents !== 0 || soldTotal > 0 && amountCents <= 0 ||
          lineTotal !== amountCents || commande.statut !== (soldTotal > 0 ? "a_facturer" : "stock_mis_a_jour")) {
        throw new TypeError("Les quantités, l'état et le montant du dépôt ne correspondent pas.");
      }
      if (document) {
        if (soldTotal <= 0 || document.type_document !== "facture" || document.statut !== "facture_a_creer" ||
            String(document.prestataire || "") !== "" || String(document.numero_document || "") !== "" ||
            String(document.prestataire_document_id || "") !== "" || String(document.pdf_url || "") !== "" ||
            String(document.commande_id || "") !== commandeId || String(document.client_id || "") !== clientId ||
            !isIsoCalendarDate(document.date_document) ||
            (document.date_echeance && !isIsoCalendarDate(document.date_echeance)) ||
            proOrderCents(document.montant_ttc) !== amountCents ||
            proOrderCents(document.montant_ht) !== amountCents ||
            proOrderCents(document.taux_tva) !== 0 || proOrderCents(document.montant_tva) !== 0) {
          throw new TypeError("Le document à créer doit rester un simple placeholder sans prestataire.");
        }
      } else if (soldTotal > 0) {
        throw new TypeError("Une vente professionnelle doit conserver le placeholder facture_a_creer.");
      }
      const expected = bundle.expected_revisions || {};
      const clientRevision = Number(expected.client ?? bundle.client_revision ?? 0);
      const clientOperationId = String(operation?.depends_on_operation_id || "").trim();
      if (!Number.isSafeInteger(clientRevision) || clientRevision < 0 ||
          (clientOperationId && !/^[A-Za-z0-9._:-]{8,128}$/.test(clientOperationId)) ||
          (clientRevision === 0 && !clientOperationId)) {
        throw new TypeError("Un client synchronisé ou une opération client préalable est requis.");
      }
      const rows = [
        { store: "commandes_pro", table: "commandes_pro", key: commandeId, record: commande, revision: 0 },
        ...lignes.map((line) => ({ store: "commandes_pro_lignes", table: "commandes_pro_lignes",
          key: String(line.commande_ligne_id), record: line, revision: 0 })),
        ...(document ? [{ store: "documents", table: "documents", key: String(document.document_id),
          record: document, revision: 0 }] : [])
      ];
      const payload = { commande, lignes, document,
        expected_revisions: { client: clientRevision, commande: 0,
          ...(document ? { document: 0 } : {}),
          lignes: Object.fromEntries(lignes.map((line) => [String(line.commande_ligne_id), 0])) } };
      return { operationId, commandeId, clientId, clientRevision, clientOperationId,
        documentId: document ? String(document.document_id || "").trim() : "",
        lignes, lineIds: [...lineIds], rows, payload };
    }

    async function persistProOrderBundle(bundle, operation) {
      const validated = validateProOrderBundle(bundle, operation);
      const fingerprint = stableJson(validated.payload);
      const operationRecord = {
        ...operation,
        operation_id: validated.operationId,
        type: "pro-order.save",
        payload: validated.payload,
        payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || ""),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso())
      };
      const storeNames = [...new Set(["clients", "pending_operations", ...validated.rows.map((row) => row.store)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(operationRecord.operation_id);
        const clientRequest = transaction.objectStore("clients").get(validated.clientId);
        const rowRequests = validated.rows.map((row) => transaction.objectStore(row.store).get(row.key));
        const results = new Array(rowRequests.length);
        let remaining = rowRequests.length + 2;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const priorOperation = results[0];
          const priorClient = results[1];
          const priorRows = results.slice(2);
          if (priorOperation) {
            if (priorOperation.type === operationRecord.type && priorOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            abort(makeError("ConflictError", "operation_id réutilisé avec un contenu différent."));
            return;
          }
          if (!priorClient || Number(priorClient._server_revision || 0) !== validated.clientRevision ||
              priorClient._v3_sync_state === "pending") {
            abort(makeError("ConflictError", "Le client doit exister dans le cache D1 avec la révision utilisée."));
            return;
          }
          if (priorRows.some(Boolean)) {
            abort(makeError("ConstraintError", "Une commande, une ligne ou un document portant cet identifiant existe déjà localement."));
            return;
          }
          try {
            validated.rows.forEach((row) => transaction.objectStore(row.store).put({
              ...row.record, _server_revision: 0, _v3_sync_state: "pending"
            }));
            operationStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
          } catch (error) { abort(error); }
        };
        operationRequest.onsuccess = () => { results[0] = operationRequest.result; decide(); };
        clientRequest.onsuccess = () => { results[1] = clientRequest.result; decide(); };
        rowRequests.forEach((request, index) => {
          request.onsuccess = () => { results[index + 2] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture du bundle professionnel impossible."));
        });
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération professionnelle impossible."));
        clientRequest.onerror = () => abort(clientRequest.error || new Error("Lecture du client professionnel impossible."));
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale du bundle professionnel annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }


    async function persistProOrderActivityBundle(bundle, operation) {
      const validated = validateProOrderActivityBundle(bundle, operation);
      const fingerprint = stableJson(validated.payload);
      const operationRecord = {
        ...operation, operation_id: validated.operationId, type: "pro-order.activity",
        payload: validated.payload, payload_fingerprint: fingerprint,
        user_id: String(operation.user_id || ""), state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso())
      };
      const [cachedOrders, cachedLines, cachedProducts] = await Promise.all([
        getAll("commandes_pro", { limit: 10000 }),
        getAll("commandes_pro_lignes", { limit: 20000 }),
        getAll("catalogue", { limit: 5000 })
      ]);
      const validOrderIds = new Set((cachedOrders || []).filter((row) =>
        String(row.client_id) === validated.clientId &&
        !["annule", "annulee", "annulée", "refuse", "refusee", "refusée"].includes(
          String(row.statut || row.paiement_statut || "valide").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        )).map((row) => String(row.commande_id)));
      const stock = new Map();
      (cachedLines || []).filter((row) => validOrderIds.has(String(row.commande_id))).forEach((row) => {
        const sku = String(row.sku_id || "");
        stock.set(sku, (stock.get(sku) || 0) + Number(row.quantite_deposee || 0) -
          Number(row.quantite_vendue || 0) - Number(row.quantite_reprise || 0));
      });
      let global20 = Number(stock.get("VIRT_20CL_MIXTE") || 0);
      (cachedProducts || []).filter((row) => Number(row.format_cl) === 20).forEach((row) => {
        global20 += Number(stock.get(String(row.sku_id)) || 0);
      });
      stock.set("VIRT_20CL_MIXTE", global20);
      for (const line of validated.lignes) {
        const requested = Number(line.quantite_vendue || 0) + Number(line.quantite_reprise || 0);
        if (requested > Math.max(0, stock.get(String(line.sku_id)) || 0)) {
          throw makeError("ConflictError", "Stock client insuffisant pour " + String(line.sku_id) + ".");
        }
      }
      const storeNames = [...new Set(["clients", "pending_operations", ...validated.rows.map((row) => row.store)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(operationRecord.operation_id);
        const clientRequest = transaction.objectStore("clients").get(validated.clientId);
        const rowRequests = validated.rows.map((row) => transaction.objectStore(row.store).get(row.key));
        const dependencyRequest = validated.clientOperationId
          ? operationStore.get(validated.clientOperationId) : null;
        const results = new Array(rowRequests.length + 2 + (dependencyRequest ? 1 : 0));
        let remaining = rowRequests.length + 2 + (dependencyRequest ? 1 : 0), answer, failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          const priorOperation = results[0], priorClient = results[1];
          const priorRows = results.slice(2, 2 + rowRequests.length);
          const dependencyOperation = dependencyRequest ? results[2 + rowRequests.length] : null;
          if (priorOperation) {
            if (priorOperation.type === operationRecord.type && priorOperation.payload_fingerprint === fingerprint) {
              answer = { saved: false, idempotent: true, local: true, operation_id: operationRecord.operation_id };
              return;
            }
            abort(makeError("ConflictError", "operation_id réutilisé avec un contenu différent."));
            return;
          }
          const syncedClientMatches = priorClient &&
            Number(priorClient._server_revision || 0) === validated.clientRevision &&
            priorClient._v3_sync_state !== "pending";
          const linkedPendingClientMatches = validated.clientRevision === 0 && priorClient &&
            Number(priorClient._server_revision || 0) === 0 && priorClient._v3_sync_state === "pending" &&
            dependencyOperation?.type === "client.upsert" &&
            String(dependencyOperation.payload?.client?.client_id || "") === validated.clientId &&
            Number(dependencyOperation.payload?.expected_revision) === 0 &&
            dependencyOperation.state !== "confirmed";
          if (!syncedClientMatches && !linkedPendingClientMatches) {
            abort(makeError("ConflictError", "Le client doit être confirmé dans D1 ou lié à une opération client préalable."));
            return;
          }
          if (priorRows.some(Boolean)) {
            abort(makeError("ConstraintError", "Une commande, une ligne ou un document portant cet identifiant existe déjà localement."));
            return;
          }
          try {
            validated.rows.forEach((row) => transaction.objectStore(row.store).put({
              ...row.record, _server_revision: 0, _v3_sync_state: "pending"
            }));
            operationStore.add(operationRecord);
            answer = { saved: true, local: true, operation_id: operationRecord.operation_id };
          } catch (error) { abort(error); }
        };
        operationRequest.onsuccess = () => { results[0] = operationRequest.result; decide(); };
        clientRequest.onsuccess = () => { results[1] = clientRequest.result; decide(); };
        rowRequests.forEach((request, index) => {
          request.onsuccess = () => { results[index + 2] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture du bundle dépôt impossible."));
        });
        if (dependencyRequest) {
          dependencyRequest.onsuccess = () => { results[2 + rowRequests.length] = dependencyRequest.result; decide(); };
          dependencyRequest.onerror = () => abort(dependencyRequest.error || new Error("Lecture de l'opération client préalable impossible."));
        }
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération dépôt impossible."));
        clientRequest.onerror = () => abort(clientRequest.error || new Error("Lecture du client dépôt impossible."));
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Écriture locale du dépôt annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmProOrderOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "pro-order.save") throw new Error("Opération locale de commande professionnelle inconnue.");
      const payload = queued.payload || {};
      const rows = [
        ...(payload.commande ? [{ store: "commandes_pro", table: "commande", row: payload.commande }] : []),
        ...(Array.isArray(payload.lignes) ? payload.lignes.map((row) => ({ store: "commandes_pro_lignes", table: "lignes", row })) : []),
        ...(payload.document ? [{ store: "documents", table: "document", row: payload.document }] : [])
      ];
      if (rows.length < 3) throw new Error("Le bundle professionnel local est incomplet.");
      const revisions = serverReceipt.revisions || {};
      const revisionFor = (item) => item.table === "commande" ? Number(revisions.commande) :
        item.table === "document" ? Number(revisions.document) :
          Number(revisions.lignes?.[String(item.row.commande_ligne_id)]);
      const storeNames = [...new Set(["pending_operations", ...rows.map((item) => item.store)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(safeOperationId);
        const requests = rows.map((item) => {
          const keyField = item.store === "commandes_pro" ? "commande_id" :
            item.store === "documents" ? "document_id" : "commande_ligne_id";
          return transaction.objectStore(item.store).get(String(item.row[keyField] || ""));
        });
        const results = new Array(requests.length);
        let remaining = requests.length + 1;
        let operation;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          if (!operation || operation.type !== "pro-order.save") { abort(new Error("Opération professionnelle absente.")); return; }
          if (operation.state === "confirmed") { answer = { confirmed: true, idempotent: true, operation_id: safeOperationId }; return; }
          const updatedAt = String(serverReceipt.updated_at || nowIso());
          for (let index = 0; index < rows.length; index += 1) {
            const item = rows[index], saved = results[index];
            const revision = revisionFor(item);
            if (!saved || !Number.isSafeInteger(revision) || revision < 1) {
              abort(new Error("Accusé serveur incomplet pour le bundle professionnel."));
              return;
            }
            transaction.objectStore(item.store).put({
              ...saved, updated_at: updatedAt, _server_revision: revision, _v3_sync_state: "synced"
            });
          }
          const cursor = Number(serverReceipt.server_cursor) || 0;
          operationStore.put({
            ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: nowIso(), server_cursor: cursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent),
              revisions: revisions, server_cursor: cursor }, last_error: ""
          });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: cursor };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération professionnelle impossible."));
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture du bundle professionnel impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale professionnelle annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }


    async function confirmProOrderActivityOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "pro-order.activity") throw new Error("Opération locale de dépôt professionnel inconnue.");
      const payload = queued.payload || {};
      const rows = [
        ...(payload.commande ? [{ store: "commandes_pro", table: "commande", row: payload.commande }] : []),
        ...(Array.isArray(payload.lignes) ? payload.lignes.map((row) => ({ store: "commandes_pro_lignes", table: "lignes", row })) : []),
        ...(payload.document ? [{ store: "documents", table: "document", row: payload.document }] : [])
      ];
      if (rows.length < 2) throw new Error("Le bundle dépôt professionnel local est incomplet.");
      const revisions = serverReceipt.revisions || {};
      const revisionFor = (item) => item.table === "commande" ? Number(revisions.commande) :
        item.table === "document" ? Number(revisions.document) :
          Number(revisions.lignes?.[String(item.row.commande_ligne_id)]);
      const storeNames = [...new Set(["pending_operations", ...rows.map((item) => item.store)])];
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeNames, "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const operationRequest = operationStore.get(safeOperationId);
        const requests = rows.map((item) => {
          const keyField = item.store === "commandes_pro" ? "commande_id" :
            item.store === "documents" ? "document_id" : "commande_ligne_id";
          return transaction.objectStore(item.store).get(String(item.row[keyField] || ""));
        });
        const results = new Array(requests.length);
        let remaining = requests.length + 1, operation, answer, failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          if (!operation || operation.type !== "pro-order.activity") {
            abort(new Error("Opération locale de dépôt absente.")); return;
          }
          if (operation.state === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId }; return;
          }
          const updatedAt = String(serverReceipt.updated_at || nowIso());
          for (let index = 0; index < rows.length; index += 1) {
            const item = rows[index], saved = results[index], revision = revisionFor(item);
            if (!saved || !Number.isSafeInteger(revision) || revision < 1) {
              abort(new Error("Accusé serveur incomplet pour le dépôt professionnel.")); return;
            }
            transaction.objectStore(item.store).put({
              ...saved, updated_at: updatedAt, _server_revision: revision, _v3_sync_state: "synced"
            });
          }
          const cursor = Number(serverReceipt.server_cursor) || 0;
          operationStore.put({ ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: nowIso(), server_cursor: cursor,
            server_receipt: { status: "confirmed", idempotent: Boolean(serverReceipt.idempotent),
              revisions, server_cursor: cursor }, last_error: "" });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: cursor };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture de l'opération dépôt impossible."));
        requests.forEach((request, index) => {
          request.onsuccess = () => { results[index] = request.result; decide(); };
          request.onerror = () => abort(request.error || new Error("Lecture du bundle dépôt impossible."));
        });
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale du dépôt annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function enqueueOperation(operation) {
      if (!operation || !String(operation.operation_id || "").trim() || !String(operation.type || "").trim()) {
        throw new TypeError("Une opération à synchroniser doit avoir un operation_id et un type stables.");
      }
      const record = {
        ...operation,
        operation_id: String(operation.operation_id),
        type: String(operation.type),
        payload_fingerprint: String(operation.payload_fingerprint || stableJson(operation.payload ?? operation)),
        state: operation.state || "pending",
        attempts: Number(operation.attempts) || 0,
        created_at: String(operation.created_at || nowIso()),
        next_attempt_at: String(operation.next_attempt_at || nowIso())
      };
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("pending_operations", "readwrite");
        const store = transaction.objectStore("pending_operations");
        let answer;
        let failure;
        const existingRequest = store.get(record.operation_id);
        existingRequest.onsuccess = () => {
          const existing = existingRequest.result;
          if (existing) {
            if (record.payload_fingerprint && record.payload_fingerprint !== existing.payload_fingerprint) {
              failure = makeError("ConflictError", "operation_id réutilisé avec un payload différent.");
              try { transaction.abort(); } catch {}
              return;
            }
            answer = { inserted: false, operation: existing };
            return;
          }
          try {
            store.add(record);
            answer = { inserted: true, operation: record };
          } catch (error) {
            failure = error;
            try { transaction.abort(); } catch {}
          }
        };
        existingRequest.onerror = () => {
          failure = existingRequest.error;
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Ajout à la file de synchronisation annulé."));
        transaction.onerror = () => {};
      });
    }

    async function updateOperation(operationId, changes) {
      const current = await get("pending_operations", operationId);
      if (!current) throw new Error(`Opération locale inconnue : ${operationId}`);
      const updated = { ...current, ...changes, operation_id: current.operation_id };
      const db = await open();
      await new Promise((resolve, reject) => {
        const transaction = db.transaction("pending_operations", "readwrite");
        transaction.objectStore("pending_operations").put(updated);
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error || new Error("Mise à jour de la file annulée."));
        transaction.onerror = () => {};
      });
      return updated;
    }

    async function claimOperation(operationId, ownerId, options = {}) {
      const safeOperationId = String(operationId || "").trim();
      const safeOwnerId = String(ownerId || "").trim();
      const now = new Date(options.now || nowIso());
      const leaseMs = Math.max(1000, Math.min(5 * 60 * 1000, Number(options.leaseMs) || 60 * 1000));
      if (!safeOperationId || !safeOwnerId || !Number.isFinite(now.getTime())) {
        throw new TypeError("Identifiant d'opération, propriétaire et date valides requis pour le bail.");
      }
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("pending_operations", "readwrite");
        const store = transaction.objectStore("pending_operations");
        const request = store.get(safeOperationId);
        let answer = { claimed: false, reason: "operation_unavailable", operation_id: safeOperationId };
        let failure;
        request.onsuccess = () => {
          const current = request.result;
          if (!current) return;
          const state = String(current.state || "");
          const nextAttempt = Date.parse(current.next_attempt_at || "");
          const leaseUntil = Date.parse(current.lease_until || "");
          if (!["pending", "retry", "syncing"].includes(state)) {
            answer = { claimed: false, reason: "operation_not_pending", operation_id: safeOperationId };
            return;
          }
          if (["pending", "retry"].includes(state) && Number.isFinite(nextAttempt) && nextAttempt > now.getTime()) {
            answer = { claimed: false, reason: "retry_not_due", operation_id: safeOperationId };
            return;
          }
          if (state === "syncing" && Number.isFinite(leaseUntil) && leaseUntil > now.getTime()) {
            answer = { claimed: false, reason: "lease_active", operation_id: safeOperationId };
            return;
          }
          const updated = {
            ...current,
            state: "syncing",
            claimed_by: safeOwnerId,
            claimed_at: now.toISOString(),
            lease_until: new Date(now.getTime() + leaseMs).toISOString()
          };
          try {
            store.put(updated);
            answer = { claimed: true, operation: updated };
          } catch (error) {
            failure = error;
            try { transaction.abort(); } catch {}
          }
        };
        request.onerror = () => {
          failure = request.error;
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Réservation de synchronisation annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer la synchronisation.");
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "transactions"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const salesStore = transaction.objectStore("transactions");
        const operationRequest = operationStore.get(safeOperationId);
        let operation;
        let sale;
        let answer;
        let failure;

        const decide = () => {
          if (!operation) {
            failure = new Error(`Opération locale inconnue : ${safeOperationId}`);
            try { transaction.abort(); } catch {}
            return;
          }
          if (String(operation.state) === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          const transactionId = String(operation.payload?.transaction?.transaction_id || "").trim();
          if (operation.type !== "sale.create" || !transactionId || !sale) {
            failure = new Error("L'accusé local doit retrouver la vente complète liée à l'opération.");
            try { transaction.abort(); } catch {}
            return;
          }

          const serverCursor = Number(serverReceipt.server_cursor) || 0;
          const confirmedAt = nowIso();
          const updatedOperation = {
            ...operation,
            state: "confirmed",
            claimed_by: "",
            lease_until: "",
            confirmed_at: confirmedAt,
            server_cursor: serverCursor,
            server_receipt: {
              status: String(serverReceipt.status || "confirmed"),
              idempotent: Boolean(serverReceipt.idempotent),
              server_cursor: serverCursor
            },
            last_error: ""
          };
          const updatedSale = {
            ...sale,
            sync_status: "confirmed",
            synced_at: confirmedAt,
            server_cursor: serverCursor
          };
          operationStore.put(updatedOperation);
          salesStore.put(updatedSale);
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: serverCursor };
        };

        operationRequest.onsuccess = () => {
          operation = operationRequest.result;
          if (String(operation?.state) === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          const transactionId = String(operation?.payload?.transaction?.transaction_id || "").trim();
          if (!transactionId) {
            failure = new Error("Payload de vente absent de l'opération locale.");
            try { transaction.abort(); } catch {}
            return;
          }
          const saleRequest = salesStore.get(transactionId);
          saleRequest.onsuccess = () => { sale = saleRequest.result; decide(); };
          saleRequest.onerror = () => { failure = saleRequest.error; try { transaction.abort(); } catch {} };
        };
        operationRequest.onerror = () => { failure = operationRequest.error; try { transaction.abort(); } catch {} };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale de synchronisation annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmPaymentCancellation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer l'annulation.");
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "payment_cancellations", "payment_attempts"], "readwrite");
        const operations = transaction.objectStore("pending_operations");
        const cancellations = transaction.objectStore("payment_cancellations");
        const attempts = transaction.objectStore("payment_attempts");
        const operationRequest = operations.get(safeOperationId);
        let operation;
        let cancellation;
        let attempt;
        let ready = 0;
        let answer;
        let failure;
        const decide = () => {
          ready += 1;
          if (ready !== 2) return;
          if (!operation || operation.type !== "payment.cancel" || !cancellation || !attempt) {
            failure = new Error("Le journal local d'annulation lié à l'opération est incomplet.");
            try { transaction.abort(); } catch {}
            return;
          }
          if (String(operation.state) === "confirmed" && cancellation.state === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          if (String(serverReceipt.status || "") !== "confirmed" ||
              String(serverReceipt.cancellation_id || "") !== cancellation.cancellation_id) {
            failure = new Error("L'accusé Worker ne correspond pas au journal d'annulation.");
            try { transaction.abort(); } catch {}
            return;
          }
          const confirmedAt = nowIso();
          operations.put({ ...operation, state: "confirmed", claimed_by: "", lease_until: "",
            confirmed_at: confirmedAt, server_receipt: {
              status: "confirmed", idempotent: Boolean(serverReceipt.idempotent),
              cancellation_id: cancellation.cancellation_id
            }, last_error: "" });
          cancellations.put({ ...cancellation, state: "confirmed", confirmed_at: confirmedAt,
            server_receipt: {
              idempotent: Boolean(serverReceipt.idempotent),
              refunded_cash_cents: Number(serverReceipt.refunded_cash_cents ?? cancellation.refunded_cash_cents),
              refunded_cheque_cents: Number(serverReceipt.refunded_cheque_cents ?? cancellation.refunded_cheque_cents)
            }, updated_at: confirmedAt });
          attempts.put({ ...attempt, cancellation_id: cancellation.cancellation_id,
            cancellation_state: "confirmed", updated_at: confirmedAt });
          answer = { confirmed: true, idempotent: Boolean(serverReceipt.idempotent), operation_id: safeOperationId };
        };
        operationRequest.onsuccess = () => {
          operation = operationRequest.result;
          const cancellationId = String(operation?.payload?.cancellation?.cancellation_id || "");
          const attemptId = String(operation?.payload?.cancellation?.attempt_id || "");
          if (!cancellationId || !attemptId) {
            failure = new Error("Payload de journal absent de l'opération locale.");
            try { transaction.abort(); } catch {}
            return;
          }
          const cancellationRequest = cancellations.get(cancellationId);
          const attemptRequest = attempts.get(attemptId);
          cancellationRequest.onsuccess = () => { cancellation = cancellationRequest.result; decide(); };
          attemptRequest.onsuccess = () => { attempt = attemptRequest.result; decide(); };
          cancellationRequest.onerror = () => { failure = cancellationRequest.error; try { transaction.abort(); } catch {} };
          attemptRequest.onerror = () => { failure = attemptRequest.error; try { transaction.abort(); } catch {} };
        };
        operationRequest.onerror = () => { failure = operationRequest.error; try { transaction.abort(); } catch {} };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale de l'annulation annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function resolveClientConflict(operationId, decision, remoteClient, replacementOperation = null) {
      const safeOperationId = String(operationId || "").trim();
      const action = String(decision || "").trim();
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "client.upsert" || queued.state !== "conflict" ||
          queued.last_error !== "client_revision_conflict") {
        throw new Error("Le conflit client n’est plus disponible pour arbitrage.");
      }
      const clientId = String(queued.payload?.client?.client_id || "").trim();
      if (!clientId) throw new TypeError("Identifiant client manquant dans l’opération en conflit.");

      let remote = null;
      let remoteRevision = 0;
      if (remoteClient != null) {
        remote = normalizedEntity("clients", remoteClient);
        if (String(remote.client_id || "").trim() !== clientId) {
          throw new TypeError("La version D1 ne correspond pas au client en conflit.");
        }
        remoteRevision = Number(remote._server_revision);
        if (!Number.isSafeInteger(remoteRevision) || remoteRevision < 1) {
          throw new TypeError("La version D1 doit contenir une révision serveur valide.");
        }
      }

      if (action !== "use_remote" && action !== "reapply_local") {
        throw new TypeError("Choix d’arbitrage client invalide.");
      }

      let nextOperation = null;
      if (action === "reapply_local") {
        const nextId = String(replacementOperation?.operation_id || "").trim();
        if (!nextId || nextId === safeOperationId) {
          throw new TypeError("Une nouvelle clé d’idempotence est requise pour réappliquer la fiche.");
        }
        const payload = { ...queued.payload, expected_revision: remoteRevision };
        const timestamp = nowIso();
        nextOperation = {
          ...replacementOperation,
          operation_id: nextId,
          type: "client.upsert",
          payload,
          payload_fingerprint: stableJson(payload),
          user_id: String(queued.user_id || replacementOperation.user_id || ""),
          state: "pending",
          attempts: 0,
          last_error: "",
          needs_intervention_at: "",
          claimed_by: "",
          lease_until: "",
          created_at: String(replacementOperation.created_at || timestamp),
          next_attempt_at: String(replacementOperation.next_attempt_at || timestamp)
        };
      }

      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "clients"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const clientStore = transaction.objectStore("clients");
        const operationRequest = operationStore.get(safeOperationId);
        let answer;
        let failure;
        operationRequest.onsuccess = () => {
          const current = operationRequest.result;
          if (!current || current.type !== "client.upsert" || current.state !== "conflict" ||
              current.last_error !== "client_revision_conflict" ||
              current.payload_fingerprint !== queued.payload_fingerprint) {
            failure = new Error("L’opération client a changé depuis le chargement du conflit.");
            try { transaction.abort(); } catch {}
            return;
          }

          const resolvedAt = nowIso();
          if (action === "use_remote") {
            if (remote) {
              const confirmedClient = { ...remote, _server_revision: remoteRevision, _v3_sync_state: "synced" };
              delete confirmedClient._v3_operation_id;
              clientStore.put(confirmedClient);
            } else {
              clientStore.delete(clientId);
            }
            operationStore.put({
              ...current,
              state: "resolved",
              resolved_at: resolvedAt,
              resolution: "use_remote",
              conflict_remote: remote ? { ...remote, _server_revision: remoteRevision } : null,
              conflict_current_revision: remoteRevision,
              claimed_by: "",
              lease_until: ""
            });
            answer = {
              resolved: true,
              decision: action,
              client_id: clientId,
              remote_revision: remoteRevision,
              operation_id: safeOperationId
            };
            return;
          }

          const localClient = normalizedEntity("clients", {
            ...current.payload.client,
            _server_revision: remoteRevision,
            _v3_sync_state: "pending"
          });
          clientStore.put(localClient);
          operationStore.put({
            ...current,
            state: "superseded",
            superseded_at: resolvedAt,
            superseded_by: nextOperation.operation_id,
            resolution: "reapply_local",
            conflict_remote: remote ? { ...remote, _server_revision: remoteRevision } : null,
            conflict_current_revision: remoteRevision,
            claimed_by: "",
            lease_until: ""
          });
          try {
            operationStore.add(nextOperation);
          } catch (error) {
            failure = error;
            try { transaction.abort(); } catch {}
            return;
          }
          answer = {
            resolved: true,
            decision: action,
            client_id: clientId,
            remote_revision: remoteRevision,
            operation_id: nextOperation.operation_id,
            superseded_operation_id: safeOperationId
          };
        };
        operationRequest.onerror = () => {
          failure = operationRequest.error;
          try { transaction.abort(); } catch {}
        };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Arbitrage du conflit client annulé."));
        transaction.onerror = () => {};
      });
    }

    async function resolveProOrderClientConflict(operationId, remoteClient, replacementOperation = {}) {
      const safeOperationId = String(operationId || "").trim();
      const queued = await get("pending_operations", safeOperationId);
      const supportedTypes = new Set(["pro-order.save", "pro-order.activity"]);
      if (!queued || !supportedTypes.has(queued.type) || queued.state !== "conflict" ||
          queued.last_error !== "pro_order_client_revision_conflict") {
        throw new Error("Le conflit de révision de l’opération professionnelle n’est plus disponible.");
      }
      const clientId = String(queued.payload?.commande?.client_id || "").trim();
      const priorRevision = Number(queued.payload?.expected_revisions?.client);
      if (!clientId || !Number.isSafeInteger(priorRevision) || priorRevision < 1) {
        throw new TypeError("Identifiant ou révision client de la commande invalide.");
      }
      const remote = normalizedEntity("clients", remoteClient);
      if (String(remote.client_id || "").trim() !== clientId) {
        throw new TypeError("La version D1 ne correspond pas au client de la commande.");
      }
      const remoteRevision = Number(remote._server_revision);
      if (!Number.isSafeInteger(remoteRevision) || remoteRevision <= priorRevision) {
        throw new TypeError("La révision du client D1 doit avoir avancé.");
      }
      const nextId = String(replacementOperation?.operation_id || "").trim();
      if (!/^[A-Za-z0-9._:-]{8,128}$/.test(nextId) || nextId === safeOperationId) {
        throw new TypeError("Une nouvelle clé d’idempotence est requise pour reprendre la commande.");
      }
      const timestamp = nowIso();
      const payload = {
        ...queued.payload,
        expected_revisions: { ...(queued.payload.expected_revisions || {}), client: remoteRevision }
      };
      const nextOperation = {
        ...replacementOperation,
        operation_id: nextId,
        type: queued.type,
        ...(queued.depends_on_operation_id ? { depends_on_operation_id: queued.depends_on_operation_id } : {}),
        payload,
        payload_fingerprint: stableJson(payload),
        user_id: String(queued.user_id || replacementOperation.user_id || ""),
        state: "pending",
        attempts: 0,
        last_error: "",
        needs_intervention_at: "",
        claimed_by: "",
        lease_until: "",
        created_at: String(replacementOperation.created_at || timestamp),
        next_attempt_at: String(replacementOperation.next_attempt_at || timestamp)
      };
      delete nextOperation.conflict_details;

      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "clients"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const clientStore = transaction.objectStore("clients");
        const operationRequest = operationStore.get(safeOperationId);
        const clientRequest = clientStore.get(clientId);
        let currentOperation;
        let cachedClient;
        let remaining = 2;
        let answer;
        let failure;
        const abort = (error) => { failure = error; try { transaction.abort(); } catch {} };
        const decide = () => {
          if (--remaining > 0) return;
          if (!currentOperation || currentOperation.type !== queued.type ||
              currentOperation.state !== "conflict" ||
              currentOperation.last_error !== "pro_order_client_revision_conflict" ||
              currentOperation.payload_fingerprint !== queued.payload_fingerprint) {
            abort(new Error("L’opération de commande a changé depuis le chargement du conflit."));
            return;
          }
          if (cachedClient?._v3_sync_state === "pending") {
            abort(new Error("Le client possède des changements locaux en attente."));
            return;
          }
          const updatedRemote = {
            ...remote,
            _server_revision: remoteRevision,
            _v3_sync_state: "synced"
          };
          delete updatedRemote._v3_operation_id;
          clientStore.put(updatedRemote);
          operationStore.put({
            ...currentOperation,
            state: "superseded",
            superseded_at: timestamp,
            superseded_by: nextOperation.operation_id,
            resolution: "reapply_with_current_client_revision",
            conflict_current_revision: remoteRevision,
            claimed_by: "",
            lease_until: ""
          });
          const addRequest = operationStore.add(nextOperation);
          addRequest.onerror = () => abort(addRequest.error || new Error("Création de la nouvelle opération impossible."));
          answer = {
            resolved: true,
            remote_revision: remoteRevision,
            operation_id: nextOperation.operation_id,
            superseded_operation_id: safeOperationId
          };
        };
        operationRequest.onsuccess = () => { currentOperation = operationRequest.result; decide(); };
        operationRequest.onerror = () => abort(operationRequest.error || new Error("Lecture du conflit professionnel impossible."));
        clientRequest.onsuccess = () => { cachedClient = clientRequest.result; decide(); };
        clientRequest.onerror = () => abort(clientRequest.error || new Error("Lecture du client local impossible."));
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Arbitrage de l’opération professionnelle annulé."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmClientOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer le client.");
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "client.upsert") throw new Error("Opération client locale inconnue.");
      const clientId = String(queued.payload?.client?.client_id || "").trim();
      const serverRevision = Number(serverReceipt.revision);
      if (!clientId || !Number.isSafeInteger(serverRevision) || serverRevision < 1) {
        throw new TypeError("L'accusé serveur du client doit contenir client_id et revision.");
      }
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "clients"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const clientStore = transaction.objectStore("clients");
        const operationRequest = operationStore.get(safeOperationId);
        const clientRequest = clientStore.get(clientId);
        let operation;
        let client;
        let remaining = 2;
        let answer;
        let failure;
        const decide = () => {
          if (--remaining > 0) return;
          if (!operation || operation.type !== "client.upsert" || !client) {
            failure = new Error("L'accusé local doit retrouver l'opération et le client complet.");
            try { transaction.abort(); } catch {}
            return;
          }
          if (String(operation.state) === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          const confirmedAt = nowIso();
          const serverCursor = Number(serverReceipt.server_cursor) || 0;
          operationStore.put({
            ...operation,
            state: "confirmed",
            claimed_by: "",
            lease_until: "",
            confirmed_at: confirmedAt,
            server_cursor: serverCursor,
            server_receipt: {
              status: String(serverReceipt.status || "confirmed"),
              idempotent: Boolean(serverReceipt.idempotent),
              revision: serverRevision,
              server_cursor: serverCursor
            },
            last_error: ""
          });
          clientStore.put({
            ...client,
            created_at: String(serverReceipt.created_at || client.created_at || ""),
            updated_at: String(serverReceipt.updated_at || client.updated_at || ""),
            _server_revision: serverRevision,
            _v3_sync_state: "confirmed",
            _v3_operation_id: "",
            _server_cursor: serverCursor,
            _synced_at: confirmedAt
          });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId, server_cursor: serverCursor };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        clientRequest.onsuccess = () => { client = clientRequest.result; decide(); };
        operationRequest.onerror = () => { failure = operationRequest.error; try { transaction.abort(); } catch {} };
        clientRequest.onerror = () => { failure = clientRequest.error; try { transaction.abort(); } catch {} };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale du client annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function confirmFeeOperation(operationId, serverReceipt = {}) {
      const safeOperationId = String(operationId || "").trim();
      if (!safeOperationId) throw new TypeError("operation_id manquant pour confirmer la synchronisation.");
      const queued = await get("pending_operations", safeOperationId);
      if (!queued || queued.type !== "fee.upsert") throw new Error("Opération frais locale inconnue.");
      const feeId = String(queued.payload?.frais?.frais_id || "").trim();
      const serverRevision = Number(serverReceipt.revision);
      if (!feeId || !Number.isSafeInteger(serverRevision) || serverRevision < 1) {
        throw new TypeError("L'accusé serveur des frais doit contenir frais_id et revision.");
      }
      const db = await open();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(["pending_operations", "frais"], "readwrite");
        const operationStore = transaction.objectStore("pending_operations");
        const feeStore = transaction.objectStore("frais");
        const operationRequest = operationStore.get(safeOperationId);
        const feeRequest = feeStore.get(feeId);
        let operation;
        let fee;
        let ready = 0;
        let answer;
        let failure;
        const decide = () => {
          ready += 1;
          if (ready !== 2) return;
          if (!operation || operation.type !== "fee.upsert" || !fee) {
            failure = new Error("L'accusé local doit retrouver l'opération et le frais complet.");
            try { transaction.abort(); } catch {}
            return;
          }
          if (String(operation.state) === "confirmed") {
            answer = { confirmed: true, idempotent: true, operation_id: safeOperationId };
            return;
          }
          const confirmedAt = nowIso();
          const serverCursor = Number(serverReceipt.server_cursor) || 0;
          operationStore.put({
            ...operation,
            state: "confirmed",
            claimed_by: "",
            lease_until: "",
            confirmed_at: confirmedAt,
            server_cursor: serverCursor,
            server_receipt: {
              status: String(serverReceipt.status || "confirmed"),
              idempotent: Boolean(serverReceipt.idempotent),
              revision: serverRevision,
              server_cursor: serverCursor
            },
            last_error: ""
          });
          feeStore.put({
            ...fee,
            created_at: String(serverReceipt.created_at || fee.created_at || ""),
            updated_at: String(serverReceipt.updated_at || fee.updated_at || ""),
            _server_revision: serverRevision,
            _v3_sync_state: "synced"
          });
          answer = { confirmed: true, idempotent: false, operation_id: safeOperationId,
            server_cursor: serverCursor, revision: serverRevision };
        };
        operationRequest.onsuccess = () => { operation = operationRequest.result; decide(); };
        feeRequest.onsuccess = () => { fee = feeRequest.result; decide(); };
        operationRequest.onerror = () => { failure = operationRequest.error; try { transaction.abort(); } catch {} };
        feeRequest.onerror = () => { failure = feeRequest.error; try { transaction.abort(); } catch {} };
        transaction.oncomplete = () => resolve(answer);
        transaction.onabort = () => reject(failure || transaction.error || new Error("Confirmation locale des frais annulée."));
        transaction.onerror = () => { failure = failure || transaction.error; };
      });
    }

    async function listPendingOperations(limit = 100, asOf = nowIso(), filters = {}) {
      const rows = await getAll("pending_operations", { limit: 5000 });
      const nowMs = Date.parse(asOf);
      const maxRows = Math.max(0, Math.min(500, Number(limit) || 100));
      const operationIds = new Set((Array.isArray(filters.operationIds) ? filters.operationIds : [])
        .map((value) => String(value || "").trim()).filter(Boolean));
      const operationTypes = new Set((Array.isArray(filters.operationTypes) ? filters.operationTypes : [])
        .map((value) => String(value || "").trim()).filter(Boolean));
      return rows
        .filter((row) => {
          const state = String(row.state);
          const nextAttempt = Date.parse(row.next_attempt_at || "");
          if (["pending", "retry"].includes(state)) {
            return !Number.isFinite(nextAttempt) || !Number.isFinite(nowMs) || nextAttempt <= nowMs;
          }
          const leaseUntil = Date.parse(row.lease_until || "");
          return state === "syncing" && (!Number.isFinite(leaseUntil) || !Number.isFinite(nowMs) || leaseUntil <= nowMs);
        })
        .filter((row) => !operationIds.size || operationIds.has(String(row.operation_id || "")))
        .filter((row) => !operationTypes.size || operationTypes.has(String(row.type || "")))
        .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))
        .slice(0, maxRows);
    }

    async function migrateLegacyStorage(keys, options = {}) {
      if (!localStorageImpl || typeof localStorageImpl.getItem !== "function") {
        throw new Error("localStorage n'est pas accessible pour la migration historique.");
      }
      const results = [];
      const list = [...new Set((Array.isArray(keys) ? keys : []).map((key) => String(key || "").trim()).filter(Boolean))];
      for (const storageKey of list) {
        let rawValue;
        try { rawValue = localStorageImpl.getItem(storageKey); }
        catch (error) {
          results.push({ key: storageKey, state: "read_error", error: String(error?.message || error) });
          continue;
        }
        const existing = await get("legacy_imports", storageKey);
        if (rawValue === null) {
          if (!existing) {
            results.push({ key: storageKey, state: "missing" });
            continue;
          }
          const detectedAt = nowIso();
          const db = await open();
          await new Promise((resolve, reject) => {
            const transaction = db.transaction("migration_state", "readwrite");
            transaction.objectStore("migration_state").put({
              key: `localStorage:${storageKey}`,
              state: "source_missing",
              imported_at: existing.imported_at,
              detected_at: detectedAt,
              snapshot_length: String(existing.raw_value).length
            });
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error || new Error(`Signalement de la source absente ${storageKey} annulé.`));
            transaction.onerror = () => {};
          });
          results.push({
            key: storageKey,
            state: "source_missing",
            snapshot_length: String(existing.raw_value).length
          });
          continue;
        }
        if (existing && existing.raw_value !== String(rawValue)) {
          const detectedAt = nowIso();
          const db = await open();
          await new Promise((resolve, reject) => {
            const transaction = db.transaction("migration_state", "readwrite");
            transaction.objectStore("migration_state").put({
              key: `localStorage:${storageKey}`,
              state: "source_changed",
              imported_at: existing.imported_at,
              detected_at: detectedAt,
              snapshot_length: String(existing.raw_value).length,
              source_length: String(rawValue).length
            });
            transaction.oncomplete = resolve;
            transaction.onabort = () => reject(transaction.error || new Error(`Signalement du conflit ${storageKey} annulé.`));
            transaction.onerror = () => {};
          });
          results.push({
            key: storageKey,
            state: "source_changed",
            snapshot_length: String(existing.raw_value).length,
            source_length: String(rawValue).length
          });
          continue;
        }
        const importedAt = nowIso();
        const imported = {
          storage_key: storageKey,
          raw_value: String(rawValue),
          state: "copied",
          imported_at: importedAt,
          source: String(options.source || "localStorage")
        };
        const db = await open();
        await new Promise((resolve, reject) => {
          const transaction = db.transaction(["legacy_imports", "migration_state"], "readwrite");
          transaction.objectStore("legacy_imports").put(imported);
          transaction.objectStore("migration_state").put({
            key: `localStorage:${storageKey}`,
            state: "copied",
            imported_at: importedAt
          });
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error || new Error(`Copie de ${storageKey} annulée.`));
          transaction.onerror = () => {};
        });
        const verified = await get("legacy_imports", storageKey);
        if (verified?.raw_value !== String(rawValue)) {
          throw new Error(`La vérification de transfert a échoué pour ${storageKey}.`);
        }
        await new Promise((resolve, reject) => {
          const transaction = db.transaction("migration_state", "readwrite");
          transaction.objectStore("migration_state").put({
            key: `localStorage:${storageKey}`,
            state: "verified",
            imported_at: importedAt,
            verified_at: nowIso()
          });
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error || new Error(`Validation de ${storageKey} annulée.`));
          transaction.onerror = () => {};
        });
        results.push({ key: storageKey, state: "verified", bytes: String(rawValue).length });
      }
      return results;
    }

    async function diagnostics() {
      const db = await open();
      const counts = {};
      const names = Array.from(db.objectStoreNames);
      for (const name of names) {
        counts[name] = await open().then((current) => requestResult(current.transaction(name, "readonly").objectStore(name).count()));
      }
      let estimate = null;
      try {
        if (globalThis.navigator?.storage?.estimate) estimate = await globalThis.navigator.storage.estimate();
      } catch {}
      return {
        database_name: databaseName,
        database_version: db.version,
        object_stores: counts,
        storage_estimate: estimate ? { usage: estimate.usage ?? null, quota: estimate.quota ?? null } : null
      };
    }

    function close() {
      if (database) database.close();
      database = null;
      databasePromise = null;
    }

    return Object.freeze({
      name: databaseName,
      version: DATABASE_VERSION,
      stores: Object.freeze(Object.keys(INDEXES)),
      open,
      close,
      get,
      getAll,
      putMeta,
      deleteMeta,
      putEntities,
      putEntity,
      deleteEntity,
      persistSaleBundle,
      persistPaymentAttempt,
      updatePaymentAttempt,
      persistPaymentCancellation,
      persistEntityOperation,
      persistClosureBundle,
      persistStockPreparationBundle,
      persistProductionBundle,
      persistEventPlanBundle,
      persistProOrderBundle,
      persistProOrderActivityBundle,
      confirmProOrderActivityOperation,
      enqueueOperation,
      updateOperation,
      claimOperation,
      confirmOperation,
      confirmPaymentCancellation,
      confirmClientOperation,
      resolveClientConflict,
      resolveProOrderClientConflict,
      confirmFeeOperation,
      confirmProductionOperation,
      confirmClosureOperation,
      confirmStockPreparationOperation,
      confirmEventPlanOperation,
      confirmProOrderOperation,
      listPendingOperations,
      migrateLegacyStorage,
      diagnostics
    });
  }

  const api = Object.freeze({
    create: createStorage,
    databaseName: DEFAULT_DATABASE_NAME,
    databaseVersion: DATABASE_VERSION,
    entityStores: Object.freeze(Object.keys(ENTITY_STORES)),
    technicalStores: Object.freeze(Object.keys(TECHNICAL_STORES))
  });
  globalThis.LugdurumStorageV3 = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})();
