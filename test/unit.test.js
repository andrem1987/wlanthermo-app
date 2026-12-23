import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estimate } from '../server/estimate.js';
import { stepSeconds, toLines } from '../server/influx.js';
import { buildChannelCommand, buildPitmasterCommand, parseData, parseSettings } from '../server/protocol.js';

const channels = [{ number: 1, name: 'Garraum', temp: 110, min: 10, max: 35, fixed: false }, { number: 2, name: 'Leer', temp: null, min: 10, max: 35, fixed: true }];
const pms = [{ id: 1, channel: 2, pid: 1, value: 0, set: 50, typ: 'off' }, { id: 0, channel: 1, pid: 1, value: 40, set: 110, typ: 'auto' }];

test('Pitmaster-Befehl enthält immer alle Pitmaster in id-Reihenfolge', () => {
  const cmd = buildPitmasterCommand(pms, 1, { typ: 'manual', value: 30 }, channels);
  assert.deepEqual(cmd.map((p) => p.id), [0, 1]);
  assert.equal(cmd[0].typ, 'auto');
  assert.equal(cmd[0].set, 110);
  assert.equal(cmd[1].value, 30);
});

test('Automatik ohne Garraumtemperatur wird abgelehnt', () => {
  assert.throws(() => buildPitmasterCommand(pms, 0, { typ: 'auto', channel: 2 }, channels), /keine Temperatur/);
});

test('Kanal-Eingaben werden geprüft', () => {
  const c = channels[0];
  assert.deepEqual(buildChannelCommand(c, { max: 95, alarm: 3 }), { number: 1, max: 95, alarm: 3 });
  assert.throws(() => buildChannelCommand(c, { name: 'Viel zu langer Name' }));
  assert.throws(() => buildChannelCommand(c, { max: 5 }), /Untergrenze/);
  assert.throws(() => buildChannelCommand(c, { max: '' }));
  assert.throws(() => buildChannelCommand(c, { color: 'red' }));
  assert.throws(() => buildChannelCommand(channels[1], { typ: 1 }), /fest/);
  assert.throws(() => buildChannelCommand(c, {}));
});

test('999 gilt als nicht gesteckt, Geheimnisse bleiben draußen', () => {
  const d = parseData({ system: { unit: 'C' }, channel: [{ number: 1, name: 'A', typ: 0, temp: 999, min: 1, max: 2 }], pitmaster: { pm: [] } });
  assert.equal(d.channels[0].temp, null);
  assert.equal(d.system.soc, null);
  const s = JSON.stringify(parseSettings({ iot: { PMQpass: 'geheim', CLtoken: 'tok', PMQint: 30 } }));
  assert.ok(!/geheim|tok/.test(s));
});

test('Restzeit folgt der Newton-Kurve', () => {
  const now = 1e12, A = 120, T0 = 60, k = 0.004; // je Minute
  const T = (m) => A - (A - T0) * Math.exp(-k * m);
  const pts = Array.from({ length: 121 }, (_, i) => [now - (120 - i) * 10_000, T(i / 6)]);
  const want = Math.log((A - T(20)) / (A - 90)) / k;
  const e = estimate(pts, 90, A, { now });
  assert.equal(e.state, 'ok');
  assert.ok(Math.abs(e.minutes - want) / want < 0.06, `${e.minutes} statt ${want}`);
  assert.equal(estimate(pts, 90, 85, { now }).state, 'tooCold');
  assert.equal(estimate(pts, 60, A, { now }).state, 'reached');
  assert.equal(estimate(pts.map(([t]) => [t, 68]), 90, A, { now }).state, 'plateau');
  assert.equal(estimate(pts.slice(-6), 90, A, { now }).state, 'measuring');
});

test('Line Protocol maskiert Sonderzeichen und lässt leere Kanäle aus', () => {
  const l = toLines({ system: { rssi: -50, soc: null }, channels: [{ number: 1, name: 'A "b" \\', temp: 20.5 }, { number: 2, name: 'x', temp: null }], pitmasters: [] }, 'mein grill', 5);
  assert.deepEqual(l, [
    'wlanthermo_temperature,channel=1,device=mein\\ grill temp=20.5,name="A \\"b\\" \\\\" 5',
    'wlanthermo_system,device=mein\\ grill rssi=-50 5',
  ]);
});

test('Zeitraster bleibt grob genug', () => {
  assert.equal(stepSeconds(0, 3_600_000, 10_000), 20);
  assert.equal(stepSeconds(0, 86_400_000, 10_000), 300);
});
