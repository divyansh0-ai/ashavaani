// API tests: start the real server on a free port with a temporary data folder.
// Run with: node --test
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ashavaani-test-'));
const { createServer, VERSION } = require('../server.js');

let server;
let base;
before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => new Promise((resolve) => server.close(resolve)));

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
};

test('health reports the version', async () => {
  const r = await call('GET', '/api/health');
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json, { ok: true, version: VERSION });
});

test('the app page is served', async () => {
  const r = await call('GET', '/');
  assert.strictEqual(r.status, 200);
  assert.ok(r.text.includes('AshaVaani'));
  assert.ok(r.text.includes('/js/care.js') && r.text.includes('/js/parser.js'));
});

test('saving a visit: risk is recomputed on the server, unknown fields dropped', async () => {
  const r = await call('POST', '/api/visits', {
    name: 'Sunita Devi', type: 'anc', monthsPregnant: 7, bp: { systolic: 150, diastolic: 100 }, hb: 6.8,
    symptoms: ['headache', 'made-up'], given: ['iron'], nextVisit: '2026-12-01', nextVisitSource: 'asha',
    risk: { level: 'normal', flags: [] }, admin: true
  });
  assert.strictEqual(r.status, 201);
  assert.ok(r.json.id && r.json.createdAt);
  assert.strictEqual(r.json.risk.level, 'emergency');                        // client said "normal": ignored
  assert.deepStrictEqual(r.json.symptoms, ['headache']);
  assert.strictEqual(r.json.admin, undefined);
  assert.strictEqual(r.json.nextVisitSource, 'asha');
  const list = await call('GET', '/api/visits');
  assert.strictEqual(list.json[0].id, r.json.id);
});

test('invalid input is rejected with a clear error', async () => {
  assert.strictEqual((await call('POST', '/api/visits', { type: 'anc' })).status, 400);              // no name
  assert.strictEqual((await call('POST', '/api/visits', { name: 'X', type: 'cat' })).status, 400);   // bad type
  assert.strictEqual((await call('POST', '/api/visits', [1, 2])).status, 400);                       // not an object
  const bad = await fetch(base + '/api/visits', { method: 'POST', body: '{not json' });
  assert.strictEqual(bad.status, 400);
  const big = await fetch(base + '/api/visits', { method: 'POST', body: JSON.stringify({ name: 'x'.repeat(200000) }) }).catch(() => null);
  assert.ok(!big || big.status === 413);
});

test('changing the next visit date by voice (PATCH)', async () => {
  const created = await call('POST', '/api/visits', { name: 'Pooja', type: 'newborn', babyAgeDays: 5, weightKg: 2.8 });
  const ok = await call('PATCH', '/api/visits/' + created.json.id, { nextVisit: '2026-12-02' });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.nextVisit, '2026-12-02');
  assert.strictEqual(ok.json.nextVisitSource, 'asha');
  assert.strictEqual((await call('PATCH', '/api/visits/' + created.json.id, { nextVisit: '2026-02-30' })).status, 400);
  assert.strictEqual((await call('PATCH', '/api/visits/does-not-exist', { nextVisit: '2026-12-02' })).status, 404);
});

test('CSV export neutralises spreadsheet formulas', async () => {
  await call('POST', '/api/visits', { name: '=HYPERLINK("x")', type: 'anc', bpNormal: true });
  const r = await call('GET', '/api/export.csv');
  assert.strictEqual(r.status, 200);
  assert.ok(r.headers.get('content-type').startsWith('text/csv'));
  assert.ok(r.text.includes(`"'=HYPERLINK(""x"")"`));
});

test('malformed or escaping paths never crash the server', async () => {
  assert.strictEqual((await call('GET', '/%E0%A4%A')).status, 400);
  assert.notStrictEqual((await call('GET', '/../server.js')).status, 200);
  assert.strictEqual((await call('GET', '/api/health')).status, 200);   // still alive
});
