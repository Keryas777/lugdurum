const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('adaptations de valeurs Sheets et sélection de tables', async () => {
  const port = await import('../worker/legacy-sheet-values.mjs');
  const ctx = vm.createContext({ Date, SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSpreadsheetTimeZone: () => 'Europe/Paris' }) },
    Utilities: { formatDate(date, zone, pattern) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric',
        month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23', timeZoneName: 'longOffset' }).formatToParts(date).map(p => [p.type, p.value]));
      const day = parts.year + '-' + parts.month + '-' + parts.day;
      return pattern === 'yyyy-MM-dd' ? day : day + 'T' + parts.hour + ':' + parts.minute + ':' + parts.second +
        (parts.timeZoneName === 'GMT' ? 'Z' : parts.timeZoneName.replace(/^GMT/, ''));
    } } });
  vm.runInContext(fs.readFileSync('apps-script/02_sheets_core.js', 'utf8'), ctx);
  const date = new Date('2026-12-17T23:30:00Z');
  const cases = { normalizeBatchOperation_: [{ action: 'upsert', tableKey: 'clients', row: { client_id: 'C1' } }],
    buildSheetRowValues_: [['a', 'b', 'c'], { a: 2, b: [1, 2] }],
    mergeExistingRowWithPatch_: [['a', 'b'], [1, 2], { b: 3, __internal: 9, c: null }],
    normalizeReadValue_: [date, 'date'], normalizeWriteValue_: [{ x: 2 }],
    formatDateForHeader_: [date, 'date_heure'], normalizeTableList_: [' clients, catalogue ,, '],
    normalizeLookupKey_: ['Été - Test'], findValueByNormalizedKey_: [{ A: 'B', C: 'Été' }, 'ete'] };
  const plain = value => JSON.parse(JSON.stringify(value));
  for (const [name, args] of Object.entries(cases)) assert.deepEqual(plain(port[name](...args)), plain(ctx[name](...args)), name);
  assert.equal(port.formatDateForHeader_(date, 'date_heure'), '2026-12-18T00:30:00+01:00');
});
