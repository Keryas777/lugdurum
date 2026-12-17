const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('adaptation HTTP, dates et réponses historiques', async () => {
  const port = await import('../worker/legacy-http-utils.mjs');
  const ctx = vm.createContext({ Date, Session: { getScriptTimeZone: () => 'Europe/Paris' }, Utilities: {
    formatDate(date) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris',
        year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map(p => [p.type, p.value]));
      return parts.year + '-' + parts.month + '-' + parts.day;
    }
  } });
  vm.runInContext(fs.readFileSync('apps-script/09_utils.js', 'utf8'), ctx);
  const event = await port.legacyEventFromRequest(new Request('https://example.test/api?action=save&tags=a,b', {
    method: 'POST', body: JSON.stringify({ action: 'other', data: 2 })
  }));
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const [name, args] of Object.entries({
    getRequestParams: [event], getRequestAction: [event], getRequestCallback: [event],
    parsePostBody: [event, {}], parsePostPayload: [event], getParam: [event, 'missing', 4],
    getParamArray: [event, 'tags'], splitCsv: [' a, b ,, '],
    makeSuccessResponse: [null, { count: 2 }], makeErrorResponse: ['Erreur', { code: 2 }],
    formatDateIso: [new Date('2026-12-17T23:30:00Z')], formatDateTimeIso: ['2026-12-17T23:30:00Z'],
    getDateRangeIso: ['2026-03-28', '2026-03-30'], isIsoDate: ['2026-12-17'],
    sanitizeJsonpCallback: ['x);alert(1)//']
  })) assert.deepEqual(plain(port[name](...args)), plain(ctx[name](...args)), name);
  assert.equal(port.formatDateIso(new Date('2026-12-17T23:30:00Z')), '2026-12-18');
  assert.match(port.generateId('test', ['été']), /^TEST_ETE_[0-9A-F]{10}$/);
  assert.equal(await port.outputJsonp('bad();', { ok: true }).text(), '{"ok":true}');
  assert.equal(await port.outputJsonp('safe.callback', { ok: true }).text(), 'safe.callback({"ok":true});');
  await assert.rejects(port.legacyEventFromRequest(new Request('https://example.test', {
    method: 'POST', body: '12345'
  }), 4), /request_body_too_large/);
});
