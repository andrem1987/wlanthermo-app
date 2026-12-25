import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Cooks, phaseOf } from '../server/cooks.js';

const M = 60_000;
function setup(temp = 10, pit = 20) {
  const store = { data: { settings: {}, cooks: [] }, save: async () => {} };
  const device = { online: true, data: { system: { unit: 'C' }, pitmasters: [{ id: 0, channel: 1 }], channels: [{ number: 1, name: 'Garraum', temp: pit }, { number: 2, name: 'F2', temp }] } };
  const cooks = new Cooks(store, device);
  const feed = (t, at, p = device.data.channels[0].temp) => { device.data.channels[1].temp = t; device.data.channels[0].temp = p; cooks.onData(device.data, at); };
  return { cooks, feed, kinds: () => cooks.events.map((e) => e.kind) };
}

test('Nachgaren: vom Grill nehmen, ruhen, fertig', async () => {
  const { cooks, feed, kinds } = setup();
  const c = await cooks.create({ channel: 2, target: 54, carry: 3, restMin: 5 });
  feed(50, c.start + M); assert.equal(phaseOf(c), 'cook');
  feed(51, c.start + 2 * M); assert.equal(phaseOf(c), 'pull');
  await cooks.rest(c.id); assert.equal(phaseOf(c), 'rest');
  feed(54.1, c.start + 5 * M); assert.equal(phaseOf(c), 'ready');
  cooks.tick(c.restAt + 6 * M);
  assert.deepEqual(kinds(), ['pull', 'ready', 'alert']);
  assert.equal(c.peak, 54.1);
});

test('Ziel beim Ruhen verfehlt: Warnung, dann zurück auf den Grill ohne Nachgaren', async () => {
  const { cooks, feed, kinds } = setup();
  const c = await cooks.create({ channel: 2, target: 75, carry: 3 });
  feed(72, c.start + M);
  await cooks.rest(c.id);
  feed(73.5, c.start + 2 * M); assert.equal(phaseOf(c), 'rest');
  feed(72.4, c.start + 3 * M); assert.equal(phaseOf(c), 'short');
  await cooks.resume(c.id);
  feed(73, c.start + 4 * M); assert.equal(phaseOf(c), 'cook');
  feed(75, c.start + 5 * M); assert.equal(phaseOf(c), 'ready');
  assert.deepEqual(kinds(), ['pull', 'short', 'ready']);
});

test('Ohne Nachgaren direkt fertig, keine doppelten Meldungen', async () => {
  const { cooks, feed, kinds } = setup();
  const c = await cooks.create({ channel: 2, target: 60 });
  feed(60, c.start + M); feed(59, c.start + 2 * M); feed(61, c.start + 3 * M);
  assert.deepEqual(kinds(), ['ready']);
});

test('Garraum-Hinweis schlägt beim Anheizen nicht an, danach bei jedem Abfall einmal', async () => {
  const { cooks, feed, kinds } = setup();
  const c = await cooks.create({ channel: 2, target: 90, alerts: [{ type: 'ambientBelow', value: 100 }] });
  let t = c.start;
  for (const p of [20, 60, 99]) feed(20, t += M, p);
  assert.equal(kinds().length, 0);
  for (const p of [110, 99, 95, 101, 99, 110, 98]) feed(20, t += M, p);
  assert.equal(kinds().length, 2);
});

test('Zeit- und Kernhinweise', async () => {
  const { cooks, feed } = setup();
  const c = await cooks.create({ channel: 2, target: 90, alerts: [{ type: 'every', value: 30, label: 'Wasser sprühen' }, { type: 'after', value: 45 }, { type: 'core', value: 40 }] });
  for (let m = 0; m <= 95; m++) cooks.tick(c.start + m * M);
  assert.equal(cooks.events.filter((e) => /Wasser/.test(e.text)).length, 1, 'ältere Ereignisse laufen nach 30 Minuten aus');
  assert.ok(c.alerts[1].firedAt);
  const t = Date.now();
  feed(30, t); feed(41, t + M); feed(39, t + 2 * M); feed(41, t + 3 * M);
  assert.equal(cooks.events.filter((e) => /Kern hat 40°/.test(e.text)).length, 1);
  await assert.rejects(cooks.addAlert(c.id, { type: 'constructor', value: 1 }));
  await assert.rejects(cooks.addAlert(c.id, { type: 'core', value: 'x' }));
});

test('Teilen: nur mit gültigem Link, widerrufbar, ohne Kennungen', async () => {
  const { cooks } = setup(33);
  const c = await cooks.create({ channel: 2, target: 90 });
  const { share } = await cooks.share(c.id, true);
  const s = cooks.shared(share);
  assert.equal(s.temp, 33);
  assert.ok(!('id' in s) && !('note' in s) && !('share' in s));
  await cooks.share(c.id, false);
  assert.throws(() => cooks.shared(share), /gilt nicht mehr/);
  assert.throws(() => cooks.shared('null'), /gilt nicht mehr/);
});

test('Garraumfühler: Meldung erst nach dem Anheizen und nach einer Minute, mit freiem Namen', async () => {
  const { cooks, feed, kinds } = setup();
  await cooks.pits.set(1, { name: 'Smoker links oben' });
  const ch = cooks.device.data.channels;
  Object.assign(ch[0], { min: 100, max: 130 });
  let t = 1e12;
  const go = (p, min = 1) => { feed(20, t += min * M, p); };
  go(20); go(60); go(98); assert.equal(kinds().length, 0);
  go(115); go(96, 0.5); go(112, 0.4); assert.equal(kinds().length, 0, 'Deckel kurz offen');
  go(140); go(141); go(142); assert.deepEqual(kinds(), ['pit']);
  assert.match(cooks.events[0].text, /Smoker links oben zu heiß: 141°, Max 130°/);
  go(115); go(90); go(89); assert.equal(kinds().length, 2);
  await assert.rejects(cooks.create({ channel: 1, target: 60 }), /Garraum/);
  await assert.rejects(cooks.pits.set(1, { name: 'x'.repeat(31) }));
});

test('Garraum für die Restzeit: erster Garraumfühler, "Keiner" gilt wirklich', async () => {
  const { cooks } = setup();
  cooks.device.data.pitmasters[0].channel = 2;
  await cooks.pits.set(1, { name: 'Ofen' });
  const c = await cooks.create({ channel: 2, target: 90 });
  assert.equal(cooks.viewOf(c).ambient.name, 'Ofen');
  await cooks.update(c.id, { ambientChannel: 0 });
  assert.equal(cooks.viewOf(c).ambient, null);
});

test('Ausfall wird nur bei laufendem Garvorgang gemeldet, erst nach zwei Minuten und nur einmal', async () => {
  const { cooks, kinds } = setup();
  const off = { state: 'offline', since: 1e12 };
  assert.equal(cooks.watchPresence(off, 1e12 + 5 * M), false, 'niemand grillt');
  await cooks.create({ channel: 2, target: 90, name: 'Brisket' });
  assert.equal(cooks.watchPresence(off, 1e12 + M), false, 'kurzer Aussetzer');
  assert.equal(cooks.watchPresence(off, 1e12 + 3 * M), true);
  assert.equal(cooks.watchPresence(off, 1e12 + 4 * M), false);
  assert.match(cooks.events[0].text, /Brisket wird nicht mehr/);
  assert.equal(cooks.watchPresence({ state: 'online' }, 1e12 + 12 * M), true);
  assert.deepEqual(kinds(), ['alert']);
  assert.match(cooks.events[0].text, /etwa 12 Min/);
});

test('älterer Garvorgang ohne Schema bekommt eins aus dem Namen', async () => {
  const { cooks } = setup();
  const c = await cooks.create({ channel: 2, target: 82, name: 'Gänsekeule', meat: 'Geflügel' });
  delete c.probe;
  assert.equal(cooks.viewOf(c).probe, 'leg');
  c.probe = 'none';
  assert.equal(cooks.viewOf(c).probe, '');
});
