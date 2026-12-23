import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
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
