const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGES_ROOT = 'lugdurum-v3-preprod.pages.dev';
const HOST = 'v3-preprod.' + PAGES_ROOT;
const HASH_PREVIEW = 'a1b2c3d4.' + PAGES_ROOT;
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
  return { replacedUrl, preprodHost: window.LugdurumV3PreprodHost === true };
}

test('la racine Pages, l’alias de branche et les previews activent backend=v3', () => {
  for (const hostname of [PAGES_ROOT, HOST, HASH_PREVIEW]) {
    const result = runGuard(hostname, 'https://' + hostname + '/frais.html?jour=J_TEST#resume');
    assert.ok(result.replacedUrl, hostname);
    assert.equal(result.preprodHost, true, hostname);
    const parsed = new URL(result.replacedUrl);
    assert.equal(parsed.hostname, hostname);
    assert.equal(parsed.searchParams.get('backend'), 'v3');
    assert.equal(parsed.searchParams.get('jour'), 'J_TEST');
    assert.equal(parsed.hash, '#resume');
  }
});

test('les autres hôtes, même suffixes ressemblants, ne sont pas réécrits', () => {
  assert.deepEqual(runGuard('lugdurum.github.io', 'https://lugdurum.github.io/index.html'),
    { replacedUrl: null, preprodHost: false });
  const evil = 'test.' + PAGES_ROOT + '.evil.example';
  assert.deepEqual(runGuard(evil, 'https://' + evil + '/index.html'),
    { replacedUrl: null, preprodHost: false });
  const nested = 'a.b.' + PAGES_ROOT;
  assert.deepEqual(runGuard(nested, 'https://' + nested + '/index.html'),
    { replacedUrl: null, preprodHost: false });
  assert.deepEqual(runGuard('localhost', 'http://localhost:4173/index.html'),
    { replacedUrl: null, preprodHost: false });
});

test('toutes les pages V3 chargent la garde avant leur configuration métier', () => {
  for (const filename of v3Pages) {
    const html = fs.readFileSync(path.join(ROOT, 'docs', filename), 'utf8');
    const guardIndex = html.indexOf('lugdurum-v3-preprod-host.js');
    const configIndex = html.indexOf('LugdurumV3Config');
    assert.ok(guardIndex >= 0, `${filename}: garde absente`);
    assert.ok(configIndex > guardIndex, `${filename}: garde après la configuration V3`);
    assert.ok(html.includes('window.LugdurumV3PreprodHost === true'), `${filename}: configuration V3 non activable par la garde Pages`);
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


test('les modules V3 reconnaissent les pages de préproduction Cloudflare', () => {
  const files = [
    'clients-v3.js', 'cloture-v3.js', 'preparation-stock-v3.js',
    'pro-orders-v3.js', 'pro-deposit-v3.js', 'production-v3.js',
    'vente-rapide-v3.js', 'factures-pro.js'
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, 'docs', file), 'utf8');
    assert.match(source, /window\.LugdurumV3PreprodHost\s*===\s*true/, file);
  }
});


test('la prévisualisation V3 neutralise les caches métier V2 en localStorage', () => {
  const apiSource = fs.readFileSync(path.join(ROOT, 'docs/lugdurum-api.js'), 'utf8');
  const homeSource = fs.readFileSync(path.join(ROOT, 'docs/home.js'), 'utf8');
  const pwaSource = fs.readFileSync(path.join(ROOT, 'docs/pwa.js'), 'utf8');
  const usersSource = fs.readFileSync(path.join(ROOT, 'docs/lugdurum-users.js'), 'utf8');
  assert.match(apiSource, /window\.LugdurumV3PreprodHost\s*===\s*true/);
  assert.match(apiSource, /La file métier V3 doit être écrite dans IndexedDB/);
  assert.match(homeSource, /const safeLocalGet = \(key\) => \{\s*if \(V3_HOME_PREVIEW\) return null;/);
  assert.match(homeSource, /const safeLocalSet = \(key, value\) => \{\s*if \(V3_HOME_PREVIEW\) return;/);
  assert.match(homeSource, /cacheRemoteData = \(data\) => \{\s*if \(V3_HOME_PREVIEW\) return;/);
  assert.match(pwaSource, /IS_V3_PREVIEW[\s\S]*?getPendingWriteCountFromStorage = \(\) => \{\s*if \(IS_V3_PREVIEW\) return 0/);
  assert.match(usersSource, /const fromCache = \(\(\) => \{\s*if \(V3_PREVIEW\) return null/);
});
