// Ganze App gegen den Simulator. MQTT und InfluxDB nur, wenn TEST_MQTT_URL / TEST_INFLUX_URL gesetzt sind
// (dazu TEST_INFLUX_DATABASE = vorhandener Bucket oder Datenbank und TEST_INFLUX_TOKEN).
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/index.js';
import { startSimulator } from '../simulator/simulator.js';

process.env.LOG_LEVEL ??= 'silent';
const wait = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('Zeit abgelaufen');
};
const { TEST_MQTT_URL: MQTT, TEST_INFLUX_URL: INFLUX } = process.env;
const boot = async (env) => createApp(loadConfig({ DATA_DIR: await mkdtemp(join(tmpdir(), 'glut-')), ...env }));
const call = (app, method, url, payload, headers = { 'x-wlanthermo-app': '1' }) => app.inject({ method, url, payload, headers });

function suite(name, { sim: simOpts, env, via, skip }) {
  describe(name, { skip }, () => {
    let sim, ctx;
    before(async () => {
      sim = startSimulator(simOpts);
      ctx = await boot(env);
      await wait(() => ctx.device.online && ctx.device.info);
    });
    after(async () => { await ctx?.app.close(); await sim?.close(); });

    test('zweiter Pitmaster lässt den ersten unberührt', async () => {
      const r = await call(ctx.app, 'POST', '/api/pitmasters/1', { typ: 'manual', value: 35 });
      assert.deepEqual(r.json(), { via, confirmed: true });
      assert.equal(sim.pm[1].typ, 'manual');
      assert.equal(sim.pm[1].value, 35);
      assert.equal(sim.pm[0].typ, 'auto');
      assert.equal(sim.pm[0].set, 110);
    });
    test('Solltemperatur und Alarmgrenze kommen an', async () => {
      assert.equal((await call(ctx.app, 'POST', '/api/pitmasters/0', { set: 125 })).json().confirmed, true);
      assert.equal(sim.pm[0].set, 125);
      assert.equal((await call(ctx.app, 'POST', '/api/channels/2', { max: 93.5, alarm: 3, name: 'Schäufele' })).json().confirmed, true);
      assert.equal(sim.channels[1].max, 93.5);
      assert.equal(sim.channels[1].name, 'Schäufele');
    });
  });
}

suite('HTTP-API', { via: 'http', sim: { port: 18081, password: 'pw' }, env: { WLANTHERMO_URL: '127.0.0.1:18081', WLANTHERMO_PASSWORD: 'pw', WLANTHERMO_POLL_SECONDS: '2' } });
suite('Zweite Adresse, z. B. Reiserouter im VPN', { via: 'http', sim: { port: 18091 }, env: { WLANTHERMO_URL: '127.0.0.1:9, 127.0.0.1:18091', WLANTHERMO_POLL_SECONDS: '2' } });
suite('MQTT', { via: 'mqtt', skip: !MQTT, sim: { port: 18082, host: 'SIM-A', mqttUrl: MQTT }, env: { MQTT_URL: MQTT, MQTT_DEVICE: 'SIM-A' } });
suite('Beides: MQTT springt ein, wenn HTTP die Anmeldung ablehnt', {
  via: 'mqtt', skip: !MQTT, sim: { port: 18083, host: 'SIM-B', password: 'pw', mqttUrl: MQTT },
  env: { WLANTHERMO_URL: '127.0.0.1:18083', MQTT_URL: MQTT },
});

describe('Eigene Cloud', () => {
  let sim, ctx, base;
  before(async () => {
    sim = startSimulator({ port: 18085 });
    ctx = await boot({ WLANTHERMO_URL: '127.0.0.1:18085', WLANTHERMO_POLL_SECONDS: '2' });
    await wait(() => ctx.device.online && ctx.device.info);
    await new Promise((r) => ctx.cloud.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${ctx.cloud.address().port}`;
  });
  after(async () => { await ctx.app.close(); await sim.close(); });
  const post = (path, body) => fetch(base + path, { method: 'POST', body: JSON.stringify(body) });
  const token = () => ctx.store.data.settings.cloud.token;

  test('ausgeschaltet oder mit falschem Token wird abgelehnt', async () => {
    assert.equal((await post(`/cloud/${token()}`, {})).status, 404);
    await call(ctx.app, 'PUT', '/api/cloud', { enabled: true });
    assert.equal((await post(`/cloud/${'0'.repeat(32)}`, {})).status, 404);
    assert.equal((await post(`/cloud/${token()}`, { x: 1 })).status, 400);
    assert.equal((await fetch(`${base}/api/state`)).status, 404);
  });
  test('trägt sich im WLANThermo ein, https wird abgelehnt', async () => {
    const url = `${base}/cloud/${token()}`;
    for (const bad of ['', base.replace('http:', 'https:'), 'x/pfad', 'a b']) assert.equal((await call(ctx.app, 'POST', '/api/cloud/connect', { base: bad })).statusCode, 400, bad);
    assert.equal((await call(ctx.app, 'PUT', '/api/cloud', { publicUrl: 'grill.example.de' })).json().publicUrl, 'http://grill.example.de:8090');
    await call(ctx.app, 'PUT', '/api/cloud', { publicUrl: '' });
    assert.equal((await call(ctx.app, 'POST', '/api/cloud/connect', { base })).json().confirmed, true);
    assert.equal(sim.iot.CLon, false, 'offizielle Cloud aus');
    assert.equal(sim.iot.CCLurl, url);
  });
  test('Heimnetz hat Vorrang, ein einzelner Aussetzer schaltet nicht auf Cloud um', async () => {
    assert.equal(ctx.device.connection, 'http');
    ctx.device.http.fails = 1;
    ctx.device.http.ok = false;
    await sim.pushCloud();
    assert.notEqual(ctx.device.via, 'cloud');
    assert.equal(ctx.device.data.pitmasters.length, 2);
    await wait(() => ctx.device.http.ok);
    assert.equal(ctx.device.connection, 'http');
  });
  test('ohne Heimnetz kommen Werte weiter an, Steuern ist gesperrt', async () => {
    const push = sim.pushCloud;
    await sim.close();
    await wait(() => ctx.device.http.fails >= 3, 20_000);
    sim.channels[1].temp = 77;
    assert.deepEqual(await push(), { status: 200, body: '{}' });
    const s = (await call(ctx.app, 'GET', '/api/state')).json();
    assert.equal(s.connection, 'cloud');
    assert.equal(s.online, true);
    assert.equal(s.controllable, false);
    assert.equal(s.channels[1].temp, 77);
    assert.equal(s.channels[5].temp, null);
    assert.equal((await call(ctx.app, 'POST', '/api/pitmasters/0', { typ: 'off' })).statusCode, 503);
  });
  test('nur über Cloud: Garvorgang mit Ziel, Meldung und Garraumgrenzen in der App', async () => {
    const put = await call(ctx.app, 'PUT', '/api/pits/1', { pit: true, name: 'Smoker', limits: { min: 100, max: 130 } });
    assert.equal(put.statusCode, 200);
    assert.equal((await call(ctx.app, 'PUT', '/api/pits/1', { pit: true, limits: { min: 130, max: 100 } })).statusCode, 400);
    const c = (await call(ctx.app, 'POST', '/api/cooks', { channel: 2, target: 82, name: 'Gänsekeule', meat: 'Geflügel' })).json();
    const send = (temp) => { const ch = [[1, 118], [2, temp]].map(([number, t]) => ({ number, name: `K${number}`, typ: 0, temp: t, min: 10, max: 35, alarm: 0, color: '#112233', unit: 'C' })); return post(`/cloud/${token()}`, { version: 1, interval: 30, channel: ch }); };
    await send(81);
    let s = (await call(ctx.app, 'GET', '/api/state')).json();
    assert.equal(s.controllable, false);
    assert.equal(s.cooks[0].ambient.name, 'Smoker');
    assert.deepEqual([s.channels[0].min, s.channels[0].max, s.channels[0].deviceMax, s.channels[0].pit.local], [100, 130, 35, true]);
    await send(82.2);
    s = (await call(ctx.app, 'GET', '/api/state')).json();
    assert.equal(s.cooks[0].phase, 'ready');
    assert.ok(s.events.some((e) => /Gänsekeule ist fertig/.test(e.text)));
    await call(ctx.app, 'DELETE', `/api/cooks/${c.id}`);
    await call(ctx.app, 'PUT', '/api/pits/1', { pit: true, limits: null });
    assert.equal((await call(ctx.app, 'GET', '/api/state')).json().channels[0].max, 35);
  });
  test('Format der offiziellen Cloud wird ebenfalls verstanden', async () => {
    const ch = [{ number: 1, name: 'A', typ: 0, temp: 50, min: 1, max: 99, alarm: 0, color: '#112233' }];
    const pm = [{ id: 0, channel: 1, pid: 0, value: 20, set: 110, typ: 'auto' }];
    assert.equal((await post(`/cloud/${token()}`, { cloud: { data: [{ system: { unit: 'C', soc: 50 }, channel: ch, pitmaster: pm }] } })).status, 200);
    assert.equal(ctx.device.data.pitmasters[0].set, 110);
  });
});

describe('App', () => {
  let sim, ctx;
  before(async () => {
    sim = startSimulator({ port: 18084, password: 'pw' });
    ctx = await boot({ WLANTHERMO_URL: '127.0.0.1:18084', WLANTHERMO_POLL_SECONDS: '2', INFLUX_URL: INFLUX, INFLUX_DATABASE: process.env.TEST_INFLUX_DATABASE, INFLUX_TOKEN: process.env.TEST_INFLUX_TOKEN, INFLUX_DEVICE_TAG: `test${Date.now()}`, INFLUX_WRITE_SECONDS: '5' });
    await wait(() => ctx.device.online);
  });
  after(async () => { await ctx.app.close(); await sim.close(); });

  test('falsches Passwort ergibt eine klare Meldung', async () => {
    const r = await call(ctx.app, 'POST', '/api/pitmasters/0', { typ: 'off' });
    assert.equal(r.statusCode, 503);
    assert.match(r.json().error, /Anmeldung/);
    assert.equal(sim.pm[0].typ, 'auto');
  });
  test('Oberfläche: Startseite nie zwischengespeichert, Dateien mit Version in der Adresse', async () => {
    const get = (u) => call(ctx.app, 'GET', u);
    const page = await get('/');
    assert.equal(page.headers['cache-control'], 'no-store');
    const { version } = (await get('/api/state')).json();
    assert.ok(!page.body.includes('__VERSION__'));
    for (const [, u] of page.body.matchAll(/(?:src|href)="(\/[^"]+)"/g)) assert.equal((await get(u)).statusCode, 200, u);
    assert.match((await get(`/v/${version}/js/app.js`)).headers['cache-control'], /immutable/);
    assert.equal((await get('/v/alt/js/app.js')).headers['cache-control'], 'no-store');
    assert.equal((await get('/v/x/../../package.json')).statusCode, 404);
    assert.equal((await get('/%2e%2e/package.json')).statusCode, 404);
  });
  test('ohne Schutzkopf keine Änderung', async () => {
    assert.equal((await call(ctx.app, 'POST', '/api/pitmasters/0', { typ: 'off' }, {})).statusCode, 403);
  });
  test('Garvorgang: anlegen, Ziel erreichen, beenden, löschen', async () => {
    const c = (await call(ctx.app, 'POST', '/api/cooks', { channel: 2, target: 60, name: 'Test' })).json();
    assert.equal((await call(ctx.app, 'POST', '/api/cooks', { channel: 2, target: 60 })).statusCode, 409);
    assert.equal((await call(ctx.app, 'POST', '/api/cooks', { channel: 3, target: 'x' })).statusCode, 400);
    sim.channels[1].temp = 61;
    await wait(async () => (await call(ctx.app, 'GET', '/api/state')).json().cooks[0].reachedAt);
    assert.equal((await call(ctx.app, 'GET', '/api/state')).json().cooks[0].eta.state, 'reached');
    assert.ok((await call(ctx.app, 'PATCH', `/api/cooks/${c.id}`, { end: true })).json().end);
    assert.equal((await call(ctx.app, 'DELETE', `/api/cooks/${c.id}`)).statusCode, 204);
    assert.equal((await call(ctx.app, 'GET', '/api/cooks')).json().length, 0);
  });
  test('Verlauf aus InfluxDB und CSV', { skip: !INFLUX }, async () => {
    await wait(() => ctx.influx.status.ok);
    await new Promise((r) => setTimeout(r, 6000));
    const h = (await call(ctx.app, 'GET', `/api/history?from=${Date.now() - 3_600_000}`)).json();
    assert.ok(h.series.t1.some((v) => v > 20));
    assert.equal(h.names['1'], 'Garraum');
    assert.ok(h.series.set0 && !h.series.set1);
    assert.equal(h.series.t4, undefined);
    assert.match((await call(ctx.app, 'GET', '/api/history.csv')).body, /"Garraum".*"Pitmaster 1 Soll"/);
  });
  test('ausgefallene InfluxDB: Werte bleiben in der Warteschlange', async () => {
    const b = await boot({ WLANTHERMO_URL: '127.0.0.1:18084', INFLUX_URL: '127.0.0.1:1' });
    await wait(() => b.influx.status.ok === false && b.influx.status.queued > 0);
    assert.equal((await call(b.app, 'GET', '/api/history')).statusCode, 502);
    await b.app.close();
  });
  test('App-Passwort', async () => {
    const b = await boot({ WLANTHERMO_URL: '127.0.0.1:18084', APP_PASSWORD: 'geheim' });
    assert.equal((await call(b.app, 'GET', '/api/state')).statusCode, 401);
    const authorization = `Basic ${Buffer.from('grill:geheim').toString('base64')}`;
    assert.equal((await call(b.app, 'GET', '/api/state', undefined, { authorization })).statusCode, 200);
    assert.equal((await call(b.app, 'GET', '/healthz')).statusCode, 200);
    await b.app.close();
  });
  test('ist das Gerät weg, wird nichts gesendet', async () => {
    await sim.close();
    await wait(() => ctx.device.http.ok === false);
    const r = await call(ctx.app, 'POST', '/api/pitmasters/0', { typ: 'off' });
    assert.equal(r.statusCode, 503);
  });
  test('ausgeschaltetes Gerät wird erkannt, auch nach einem Neustart der App', async () => {
    await wait(() => ctx.device.presence.state === 'offline', 20_000);
    const s = (await call(ctx.app, 'GET', '/api/state')).json();
    assert.equal(s.presence.cause, 'off');
    assert.equal(s.presence.soc, 82);
    assert.equal(s.controllable, false);
    await wait(() => ctx.store.data.lastSeen);
    assert.equal(ctx.store.data.lastSeen.soc, 82);
  });
});
