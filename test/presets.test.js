import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { guessProbe, schemeOf } from '../public/js/probe-guess.js';
import { DEFAULTS, Presets, normalizePresets } from '../server/presets.js';

const make = () => new Presets({ data: {}, save: async () => {} });
const cut = (o) => ({ name: 'Tomahawk', carry: 3, rest: 8, levels: [{ name: 'Medium', temp: 56 }], ...o });

test('mitgelieferte Gargüter sind selbst gültig', () => {
  assert.deepEqual(normalizePresets(DEFAULTS), DEFAULTS);
});
test('ändern, ergänzen, zurücksetzen, ohne die Vorgaben zu verändern', async () => {
  const p = make();
  const before = JSON.stringify(DEFAULTS);
  const r = await p.save(0, [...DEFAULTS, { name: 'Gemüse', tone: 'none', cuts: [cut({ name: 'Kartoffel', levels: [{ name: 'Gar', temp: 96 }] })] }]);
  assert.equal(r.rev, 1);
  assert.ok(r.categories.at(-1).id && r.categories.at(-1).cuts[0].id);
  await assert.rejects(p.save(0, []), /anderen Gerät/);
  const z = await p.reset();
  assert.deepEqual([z.rev, z.changed, z.categories.length], [2, false, DEFAULTS.length]);
  assert.equal(JSON.stringify(DEFAULTS), before);
});
test('ungültige Eingaben werden mit Namen des Garguts abgelehnt', () => {
  const bad = (c) => () => normalizePresets([{ name: 'Rind', tone: 'red', cuts: [c].flat() }]);
  assert.throws(bad(cut({ name: ' ' })), /Namen/);
  assert.throws(bad(cut({ levels: [] })), /Tomahawk: mindestens eine/);
  assert.throws(bad(cut({ levels: [{ name: 'A', temp: 'x' }] })), /Tomahawk/);
  assert.throws(bad(cut({ levels: [{ name: 'A', temp: 50 }, { name: 'a', temp: 60 }] })), /doppelt/);
  assert.throws(bad([cut(), cut()]), /doppelt/);
  assert.throws(() => normalizePresets('x'));
});
test('Farbe laufender Garvorgänge bleibt nach dem Löschen der Kategorie bekannt', async () => {
  const p = make();
  await p.save(0, [{ name: 'Strauß', tone: 'red', cuts: [] }]);
  assert.equal(p.toneOf('Strauß'), 'red');
  assert.equal(p.toneOf('Geflügel'), 'pale');
  assert.equal(p.toneOf('Unbekannt'), 'none');
});
test('jedes verwendete Symbol gibt es, unbekannte Eingaben werden geleert', () => {
  const known = new Set([...readFileSync(new URL('../public/js/icons.js', import.meta.url), 'utf8').matchAll(/^ {2}"([a-z-]+)": \[/gm)].map((m) => m[1]));
  assert.ok(known.size > 40);
  for (const m of DEFAULTS) for (const x of [m, ...m.cuts]) if (x.icon) assert.ok(known.has(x.icon), x.icon);
  assert.equal(normalizePresets([{ name: 'A', icon: '<svg>', cuts: [] }])[0].icon, '');
});

test('eigene Listen bekommen neue Gargüter einmalig, Gelöschtes kommt nicht zurück', async () => {
  const old = structuredClone(DEFAULTS).map((m) => ({ ...m, cuts: m.cuts.filter((c) => !/gaense|pute/.test(c.id)).map(({ probe, ...c }) => c) }));
  old[0].cuts[0].levels[0].temp = 47;
  const store = { data: { presets: { rev: 3, categories: old } }, save: async () => {} };
  const p = new Presets(store);
  const names = (x) => x.view().categories.find((m) => m.id === 'gefluegel').cuts.map((c) => c.name);
  assert.ok(names(p).includes('Gänsebrust') && names(p).includes('Gänsekeule'));
  assert.ok(!names(p).includes('Pute'), 'vom Nutzer gelöscht');
  assert.equal(p.view().categories[0].cuts[0].levels[0].temp, 47);
  assert.equal(p.view().categories[0].cuts[0].probe, 'steak');
  assert.equal(p.rev, 4);
  await p.save(4, p.view().categories.map((m) => ({ ...m, cuts: m.cuts.filter((c) => c.name !== 'Gänsebrust') })));
  assert.ok(!names(new Presets(store)).includes('Gänsebrust'));
  assert.equal(new Presets(store).rev, 5);
});
test('jedes mitgelieferte Gargut hat ein vorhandenes Schema', () => {
  const known = new Set([...readFileSync(new URL('../public/js/probe.js', import.meta.url), 'utf8').matchAll(/^ {2}'?([a-z-]+)'?: \['/gm)].map((m) => m[1]));
  for (const m of DEFAULTS) for (const c of m.cuts) assert.ok(known.has(c.probe), c.name);
});

test('Schema wird für eigene Gargüter erkannt und passt zu den mitgelieferten', () => {
  const known = new Set([...readFileSync(new URL('../public/js/probe.js', import.meta.url), 'utf8').matchAll(/^ {2}'?([a-z-]+)'?: \['/gm)].map((m) => m[1]));
  const want = {
    'Entenbrust|Geflügel': 'breast', 'Hähnchenschenkel|Geflügel': 'leg', 'Weihnachtsgans|Festtage': 'bird', 'Chicken Wings|Geflügel': 'leg',
    'Tomahawk|Rind': 'steak', 'Rib-Eye|Rind': 'steak', 'Spareribs|Schwein': 'ribs', 'Tafelspitz|Rind': 'roast', 'Schweinshaxe|Schwein': 'roast-bone',
    'Forelle|Fisch': 'fish', 'Lachsfilet|Fisch': 'fillet', 'Lammlachse|Lamm': 'roast', 'Bratwurst|Hack, Wurst': 'sausage', 'Putenburger|Geflügel': 'patty',
    'Ofenkartoffel|Gemüse': 'general', '|Eigenes': 'general', 'Hähnchen ganz Kopie|Geflügel': 'bird',
  };
  for (const [k, v] of Object.entries(want)) { const [n, c] = k.split('|'); assert.equal(guessProbe(n, c), v, k); assert.ok(known.has(v)); }
  for (const m of DEFAULTS) for (const c of m.cuts) assert.equal(guessProbe(c.name, m.name), c.probe, c.name);
  assert.equal(schemeOf({ name: 'Steak', probe: 'none' }, 'Rind'), '');
});
