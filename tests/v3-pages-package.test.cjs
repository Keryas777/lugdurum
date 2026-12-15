const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist", "v3-preprod");

test("le paquet Pages V3 est reproductible, autonome et sans données internes statiques", () => {
  const build = spawnSync(process.execPath, [path.join(root, "ops/build-v3-pages.cjs")], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(build.status, 0, build.stderr || build.stdout);
  assert.match(build.stdout, /Paquet V3 préproduction construit/);
  assert.ok(fs.existsSync(path.join(output, "index.html")));
  assert.ok(fs.existsSync(path.join(output, "sw-v3-preprod.js")));

  const generalPlaywrightConfig = fs.readFileSync(path.join(root, "playwright.config.cjs"), "utf8");
  const packagePlaywrightConfig = fs.readFileSync(path.join(root, "playwright.v3-package.config.cjs"), "utf8");
  const deployWorkflow = fs.readFileSync(path.join(root, ".github/workflows/v3-preprod-pages-deploy.yml"), "utf8");
  const accessChecker = fs.readFileSync(path.join(root, "ops/check-v3-preprod-access.cjs"), "utf8");
  assert.match(generalPlaywrightConfig, /testIgnore:\s*['"]v3-preprod-package\.spec\.cjs['"]/);
  assert.match(packagePlaywrightConfig, /testMatch:\s*['"]v3-preprod-package\.spec\.cjs['"]/);
  const workflowTriggers = deployWorkflow.match(/^on:\s*\n([\s\S]*?)^permissions:/m)?.[1] || "";
  assert.match(workflowTriggers, /^\s+push:\s*$/m, "le déploiement doit répondre à un push dédié");
  assert.match(workflowTriggers, /^\s+branches:\s*\n\s+- work\/lugdurum-v3-indexeddb-d1\s*$/m);
  for (const requiredPath of ["docs/**", "ops/build-v3-pages.cjs", "package-lock.json", ".github/v3-preprod-deploy.trigger"]) {
    assert.ok(workflowTriggers.includes(requiredPath), `déploiement Pages déclenché par ${requiredPath}`);
  }
  assert.doesNotMatch(workflowTriggers, /^\s+(?:workflow_dispatch|pull_request|schedule):/m);
  assert.match(deployWorkflow, /if:\s*github\.ref\s*==\s*'refs\/heads\/work\/lugdurum-v3-indexeddb-d1'/);
  assert.match(deployWorkflow, /environment:\s*\n\s+name:\s*lugdurum-v3-preprod/);
  const deployStepIndex = deployWorkflow.indexOf("      - name: Déployer uniquement l’aperçu v3-preprod");
  assert.ok(deployStepIndex > 0);
  const beforeDeploy = deployWorkflow.slice(0, deployStepIndex);
  const deployStepAndAfter = deployWorkflow.slice(deployStepIndex);
  assert.doesNotMatch(beforeDeploy, /CLOUDFLARE_API_TOKEN|secrets\.CLOUDFLARE_API_TOKEN/,
    "le secret ne doit pas être accessible à npm ci, au build ou aux tests");
  assert.match(deployStepAndAfter, /CLOUDFLARE_API_TOKEN:\s*\$\{\{\s*secrets\.CLOUDFLARE_API_TOKEN\s*\}\}/);
  assert.equal((deployWorkflow.match(/secrets\.CLOUDFLARE_API_TOKEN/g) || []).length, 1,
    "le secret d’environnement ne doit être injecté que dans l’étape de déploiement");
  assert.match(beforeDeploy, /npm run build:v3:preprod[\s\S]*npm run test:v3:pages/);
  assert.match(beforeDeploy, /npm install --global wrangler@4\.172\.1[\s\S]*wrangler --version[\s\S]*4\.172\.1/);
  assert.match(deployStepAndAfter, /wrangler pages deploy dist\/v3-preprod[\s\S]*--project-name=lugdurum-v3-preprod[\s\S]*--branch=v3-preprod/);
  assert.doesNotMatch(deployWorkflow, /npx\s+--yes\s+wrangler/);
  assert.doesNotMatch(deployWorkflow, /--branch(?:=|\s+)main\b/);
  assert.match(deployWorkflow, /Vérifier le challenge Access sur toutes les ressources statiques/);
  assert.match(deployStepAndAfter, /run: node ops\/check-v3-preprod-access\.cjs/);
  assert.match(deployWorkflow, /DEPLOYMENT_URLS/);
  assert.match(accessChecker, /const REQUIRED_ORIGINS = \[/);

  const allFiles = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else allFiles.push(absolute);
    }
  };
  visit(output);
  const apiPreviewSource = fs.readFileSync(path.join(output, "lugdurum-api.js"), "utf8");
  const homeSource = fs.readFileSync(path.join(output, "home.js"), "utf8");
  const pwaSource = fs.readFileSync(path.join(output, "pwa.js"), "utf8");
  const usersSource = fs.readFileSync(path.join(output, "lugdurum-users.js"), "utf8");
  assert.match(apiPreviewSource, /window\.LugdurumV3PreprodHost\s*===\s*true/,
    "la préproduction désactive les files V2 dans localStorage");
  assert.match(apiPreviewSource, /La file métier V3 doit être écrite dans IndexedDB/);
  assert.match(homeSource, /cacheRemoteData = \(data\) => \{\s*if \(V3_HOME_PREVIEW\) return;/,
    "l’accueil V3 ne réécrit pas les caches métier locaux V2");
  assert.match(pwaSource, /IS_V3_PREVIEW[\s\S]*?getPendingWriteCountFromStorage = \(\) => \{\s*if \(IS_V3_PREVIEW\) return 0/);
  assert.match(usersSource, /const fromCache = \(\(\) => \{\s*if \(V3_PREVIEW\) return null/);

  const textFiles = allFiles.filter((file) => !/\.(?:png|webp|ico)$/i.test(file));
  const text = textFiles.map((file) => fs.readFileSync(file, "utf8")).join("\n");

  for (const forbidden of [
    "U_JEROME", "U_ANTHONY", "U_WILL", "U_ANTHO",
    "Anthony", "Antho", "William", "Jérôme", "Jay",
    "noel-2026", "J_NOEL_2026"
  ]) assert.equal(text.includes(forbidden), false, `Donnée interne statique détectée : ${forbidden}`);
  assert.doesNotMatch(text, /\[(?:\s*15000\s*,\s*16000\s*,\s*17500|\s*15000\s*,\s*16000\s*,\s*17500)\]/);
  assert.doesNotMatch(text, /(?:vendeur|utilisateur)[_-]?(?:id|nom|role|capabilit(?:y|ies))\s*[:=]\s*["'][^"']+["']/i);
  assert.doesNotMatch(text, /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i, "Adresse e-mail embarquée dans le paquet V3");
  assert.doesNotMatch(text, /(?:api[_-]?key|access[_-]?token|client[_-]?secret|auth[_-]?secret|password)\s*[:=]\s*["'][^"']{8,}["']/i,
    "Identifiant ou secret codé en dur dans le paquet V3");
  assert.doesNotMatch(text, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    "Clé privée embarquée dans le paquet V3");
  assert.doesNotMatch(text, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    "Jeton JWT embarqué dans le paquet V3");

  for (const page of ["index.html", ...allFiles.filter((file) => file.endsWith(".html")).map((file) => path.relative(output, file))]) {
    const html = fs.readFileSync(path.join(output, page), "utf8");
    assert.doesNotMatch(html, /(?:\.\/)?sw\.js\?/);
  }
  for (const name of ["index.html", "admin-data-v3.html", "clients-v3.html", "cloture-v3.html", "dashboard-v3.html", "stats-horaires-v3.html", "ventes-site-v3.html", "wix-csv-import-v3.html", "vente-rapide-v3.html"]) {
    assert.ok(fs.existsSync(path.join(output, name)), `${name} absent du paquet`);
  }
  const hourlyPage = fs.readFileSync(path.join(output, "stats-horaires-v3.html"), "utf8");
  const hourlyScript = fs.readFileSync(path.join(output, "stats-horaires-v3.js"), "utf8");
  assert.match(hourlyPage, /Stats horaires/);
  assert.match(hourlyPage, /stats-horaires-v3\.js/);
  assert.match(hourlyScript, /api\/v3\/hourly-sales-stats/);
  assert.match(hourlyScript, /LugdurumStorageV3/);
  assert.doesNotMatch(hourlyScript, /localStorage\.(?:get|set|remove)Item/);
  const adminPage = fs.readFileSync(path.join(output, "admin-data-v3.html"), "utf8");
  const adminScript = fs.readFileSync(path.join(output, "admin-data-v3.js"), "utf8");
  assert.match(adminPage, /Administration des données/);
  assert.match(adminPage, /admin-data-v3\.js/);
  assert.match(adminScript, /api\/v3\/admin\/data\/tables/);
  assert.doesNotMatch(adminScript, /localStorage\.(?:get|set|remove)Item/);
  assert.match(adminScript, /current\.user\?\.role !== "admin"/);
  assert.match(adminScript, /navigator\.onLine/);
  const wixPage = fs.readFileSync(path.join(output, "ventes-site-v3.html"), "utf8");
  assert.doesNotMatch(wixPage, /type=["']file["']/i, "l’import technique CSV ne doit pas revenir dans l’interface V3");
  assert.match(wixPage, /href=["']\.\/wix-csv-import-v3\.html\?backend=v3["']/);
  const wixImportPage = fs.readFileSync(path.join(output, "wix-csv-import-v3.html"), "utf8");
  assert.match(wixImportPage, /type=["']file["']/i, "le préflight CSV reste sur sa page admin dédiée");
  assert.match(wixImportPage, /lugdurum-wix-csv-core\.js/);
  assert.match(wixImportPage, /v3WixCsvRequiredMapping/);
  assert.match(wixImportPage, /v3WixCsvOptionalMapping/);
  for (const pageFile of allFiles.filter((file) => file.endsWith(".html"))) {
    const html = fs.readFileSync(pageFile, "utf8");
    for (const [, reference] of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
      if (/^(?:https?:|data:|#|mailto:|tel:)/i.test(reference)) continue;
      const localPath = reference.split(/[?#]/, 1)[0];
      if (!localPath) continue;
      assert.ok(fs.existsSync(path.join(output, localPath)), `${path.relative(output, pageFile)} référence un fichier absent : ${reference}`);
    }
  }
  assert.equal(allFiles.some((file) => /(?:^|\/)(?:home\.js|inscriptions-evenements\.js|frais\.js|vente-rapide\.js)$/.test(file)), false);

  const hashTree = () => Object.fromEntries(allFiles.map((file) => [
    path.relative(output, file),
    crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
  ]).sort(([a], [b]) => a.localeCompare(b)));
  const firstBuild = hashTree();
  const secondBuild = spawnSync(process.execPath, [path.join(root, "ops/build-v3-pages.cjs")], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(secondBuild.status, 0, secondBuild.stderr || secondBuild.stdout);
  const filesAfterRebuild = [];
  const visitAgain = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) visitAgain(absolute);
      else filesAfterRebuild.push(absolute);
    }
  };
  visitAgain(output);
  const secondHashTree = Object.fromEntries(filesAfterRebuild.map((file) => [
    path.relative(output, file),
    crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")
  ]).sort(([a], [b]) => a.localeCompare(b)));
  assert.deepEqual(secondHashTree, firstBuild, "deux constructions produisent des octets différents");
});

test("les validations CI se déclenchent sur les pushes filtrés de la seule branche V3", () => {
  const foundation = fs.readFileSync(path.join(root, ".github/workflows/lugdurum-v3-check.yml"), "utf8");
  const browser = fs.readFileSync(path.join(root, ".github/workflows/home-playwright.yml"), "utf8");
  for (const [name, workflow] of [["fondations", foundation], ["navigateur", browser]]) {
    const push = workflow.split("\n  pull_request:", 1)[0];
    assert.match(push, /^  push:\s*\n\s+branches:\s*\n\s+- work\/lugdurum-v3-indexeddb-d1\s*$/m, `${name}: branche push restreinte`);
    assert.match(push, /^\s+paths:\s*\n/m, `${name}: filtres de chemins requis`);
  }
});

test("le CI épingle explicitement le schéma D1 appliqué sans le déduire du dernier fichier local", () => {
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/lugdurum-v3-check.yml"), "utf8");
  const migrations = fs.readdirSync(path.join(root, "db/migrations"))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name)).sort();
  const latestMigration = migrations.at(-1)?.match(/^(\d{4})_/)?.[1];
  const expectedRemote = workflow.match(/const expectedSchemaVersion = '(\d{4})';/)?.[1];
  assert.equal(expectedRemote, "0011");
  assert.equal(latestMigration, "0011");
  assert.equal(expectedRemote, latestMigration,
    "le workflow doit épingler explicitement la migration D1 cible");
  assert.doesNotMatch(workflow, /migrationFiles\.at\(-1\)/,
    "le schéma distant ne doit pas être déduit du dernier fichier SQL du checkout");
});


test("les déploiements API et D1 sont indépendants, isolés et traçables en préproduction", () => {
  const api = fs.readFileSync(path.join(root, ".github/workflows/v3-preprod-worker-deploy.yml"), "utf8");
  const d1 = fs.readFileSync(path.join(root, ".github/workflows/v3-preprod-d1-migrations.yml"), "utf8");
  const branch = "- work/lugdurum-v3-indexeddb-d1";
  for (const [name, workflow] of [["API", api], ["D1", d1]]) {
    assert.ok(workflow.includes(branch), name + ": branche autorisée");
    assert.ok(workflow.includes("if: github.ref == 'refs/heads/work/lugdurum-v3-indexeddb-d1'"), name + ": garde de branche");
    assert.ok(workflow.includes("name: lugdurum-v3-preprod"), name + ": environnement dédié");
    assert.ok(workflow.includes("e2d01eb15dd9753c10ea381c46421cb6"), name + ": compte Cloudflare Lugdurum épinglé");
    assert.equal(workflow.includes("--env=production"), false, name + ": aucune cible de production");
    assert.equal(workflow.includes("--env production"), false, name + ": aucune cible de production");
  }
  assert.ok(api.includes("worker/**"));
  assert.equal(api.includes("db/migrations/**"), false);
  assert.ok(api.includes("CLOUDFLARE_API_TOKEN"));
  assert.ok(api.includes("wrangler deploy --config worker/wrangler.toml"));
  assert.ok(api.includes("Vérifier la compatibilité du schéma déjà publié"));
  assert.ok(api.includes("version_id"));
  assert.ok(api.includes("GITHUB_STEP_SUMMARY"));
  assert.ok(d1.includes("db/migrations/**"));
  assert.ok(d1.includes("worker/**"), "les changements Worker vérifient la compatibilité D1 avant le déploiement API");
  assert.ok(d1.includes("CLOUDFLARE_API_TOKEN"));
  assert.ok(d1.includes("wrangler d1 migrations list"));
  assert.ok(d1.includes("wrangler d1 migrations apply"));
  assert.ok(d1.includes("potentiellement destructive ou corrective refusée"));
  assert.ok(d1.includes("PRAGMA integrity_check"));
  assert.ok(d1.includes("GITHUB_STEP_SUMMARY"));
  assert.equal(d1.includes("wrangler deploy"), false);
});
