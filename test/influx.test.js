// Verhalten gegenüber InfluxDB 2 und 3 anhand nachgestellter Antworten.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { Influx } from '../server/influx.js';

let server, url, reply, seen;
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ method: req.method, url: new URL(req.url, 'http://x'), auth: req.headers.authorization, body });
    const [code, data] = reply(req);
    res.writeHead(code, { 'content-type': 'application/json' }).end(data && JSON.stringify(data));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
const make = (fn) => {
  reply = fn; seen = [];
  return new Influx({ url, database: 'grill', token: 'abc', deviceTag: 'w', writeMs: 10_000 }, { warn() {} });
};
const data = { system: { rssi: -50, soc: null }, channels: [{ number: 1, name: 'Garraum', temp: 100 }], pitmasters: [] };

test('schreibt mit Token in die angegebene Datenbank', async () => {
  const i = make(() => [204]);
  i.record(data);
  await i.flush();
  assert.equal(seen[0].url.pathname, '/write');
  assert.equal(seen[0].url.searchParams.get('db'), 'grill');
  assert.equal(seen[0].auth, 'Token abc');
  assert.match(seen[0].body, /temp=100/);
  assert.equal(i.status.ok, true);
});
test('v2: fehlender Bucket ergibt beim Lesen und Schreiben eine klare Meldung', async () => {
  const i = make(() => [404, { code: 'not found', message: 'no dbrp mapping found' }]);
  i.record(data);
  await i.flush();
  assert.match(i.status.error, /„grill“ nicht/);
  assert.equal(i.status.queued, 2);
  await assert.rejects(i.history(0, 3_600_000), /Bucket/);
});
test('v3: Tabelle oder Datenbank noch nicht vorhanden heißt leerer Verlauf', async () => {
  for (const r of [[404, { error: 'database not found: grill' }], [500, { error: "table 'public.iox.wlanthermo_temperature' not found" }]]) {
    assert.deepEqual((await make(() => r).history(0, 3_600_000)).time, []);
  }
});
test('falsches Token wird erklärt', async () => {
  await assert.rejects(make(() => [401, { message: 'unauthorized access' }]).history(0, 3_600_000), /INFLUX_TOKEN/);
});
test('lange Zeiträume werden für v3 unter 72 Stunden aufgeteilt', async () => {
  await make(() => [200, { results: [{ statement_id: 0 }] }]).history(0, 5 * 86_400_000);
  for (const s of seen) {
    const [a, b] = [...s.url.searchParams.get('q').matchAll(/'(\d{4}-[^']+Z)'/g)].map((m) => Date.parse(m[1]));
    assert.ok(b - a <= 72 * 3_600_000);
  }
  assert.equal(seen.length, 9);
});
