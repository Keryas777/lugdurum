const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HOST = 'v3-preprod.lugdurum-v3-preprod.pages.dev';
const ROOT = path.resolve(__dirname, '..');
const guardSource = fs.readFileSync(
  path.join(ROOT, 'docs/lugdurum-v3-preprod-host.js'),
  'utf8'
);
const v3Pages = [
  'clients-v3.html',
  'cloture-v3.html',
  'cuvees-v3.html',
  'dashboard-v3.html',
  'factures-pro.html',
  'frais.html',
  'index.html',
  'inscriptions-evenements.html',
  'materials-v3.html',
  'preparation-stock-v3.html',
  'pro-orders-v3.html',
  'production-dashboard-v3.html',
  'recipes-v3.html',
  'vente-rapide-v3.html'
];

function runGuard(hostname, href) {
  let replacedUrl = null;
  const window = {
    location: new URL(href),
    history: {
      state: { preview: true },
      replaceState(_state, _title, url) { replacedUrl = String(url); }
    }
  };
  vm.runInNewContext(guardSource, { window, URL });
  return replacedUrl;
}

test('l’hôte Pages exact active backend=v3 en conservant les autres paramètres', () => {
  const next = runGuard(HOST, `https://${HOST}/frais.html?jour=J_TEST#resume`);
  assert.ok(next);
  const parsed = new URL(next);
  assert.equal(parsed.hostname, HOST);
  assert.equal(parsed.searchParams.get('backend'), 'v3');
  assert.equal(parsed.searchParams.get('jour'), 'J_TEST');
  assert.equal(parsed.hash, '#resume');
});

test('les autres hôtes, y compris les sous-domaines, ne sont pas réécrits', () => {
  assert.equal(runGuard('lugdurum.github.io', 'https://lugdurum.github.io/index.html'), null);
  assert.equal(runGuard(`test.${HOST}`, `https://test.${HOST}/index.html`), null);
  assert.equal(runGuard('localhost', 'http://localhost:4173/index.html'), null);
});

test('toutes les pages V3 chargent la garde avant leur configuration métier', () => {
  for (const filename of v3Pages) {
    const html = fs.readFileSync(path.join(ROOT, 'docs', filename), 'utf8');
    const guardIndex = html.indexOf('lugdurum-v3-preprod-host.js');
    const configIndex = html.indexOf('LugdurumV3Config');
    assert.ok(guardIndex >= 0, `${filename}: garde absente`);
    assert.ok(configIndex > guardIndex, `${filename}: garde après la configuration V3`);
    assert.ok(html.includes(HOST), `${filename}: hôte exact absent du gate`);
  }
});

test('le service worker précache la garde dans chaque shell V3', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'docs/sw.js'), 'utf8');
  const count = sw.split('"lugdurum-v3-preprod-host.js"').length - 1;
  assert.equal(count, 10);
});


test('la page neutre reste autonome et ne charge aucun script ou hôte externe', () => {
  const html = fs.readFileSync(path.join(ROOT, 'docs/v3-preprod-landing.html'), 'utf8');
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /(?:src|href)=["']https?:\/\//i);
  assert.match(html, /background:\s*#f6f1e8/i);
  assert.match(html, /href="\.\/index\.html\?backend=v3"/);
});
