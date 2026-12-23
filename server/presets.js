import { randomUUID } from 'node:crypto';
import { InputError } from './protocol.js';

// Mitgelieferte Gargüter, Temperaturen in °C. Richtwerte, in der App unter „Gargut“ änderbar.
// icon: Schlüssel aus public/js/icons.js, leer = Symbol der Kategorie.
// tone: Anschnittfarbe im Ring. carry: Grad, die der Kern beim Ruhen noch steigt. rest: Ruhezeit in Minuten.
// Geflügel, Fisch und Hack haben carry 0: Das Ziel soll sicher auf dem Grill erreicht werden.
export const DEFAULTS = [
  { id: 'rind', name: 'Rind', icon: 'cow', tone: 'red', cuts: [
    { id: 'rind-steak', name: 'Steak', icon: 'steak', carry: 3, rest: 6, levels: [{ name: 'Blutig', temp: 48 }, { name: 'Medium rare', temp: 54 }, { name: 'Medium', temp: 58 }, { name: 'Durch', temp: 68 }] },
    { id: 'rind-roastbeef', name: 'Roastbeef', icon: 'brisket', carry: 4, rest: 15, levels: [{ name: 'Medium rare', temp: 54 }, { name: 'Medium', temp: 58 }, { name: 'Durch', temp: 70 }] },
    { id: 'rind-filet', name: 'Filet', icon: 'beef', carry: 3, rest: 8, levels: [{ name: 'Medium rare', temp: 54 }, { name: 'Medium', temp: 57 }, { name: 'Durch', temp: 68 }] },
    { id: 'rind-brisket', name: 'Brisket', icon: 'brisket', carry: 0, rest: 60, levels: [{ name: 'Zart', temp: 95 }] },
    { id: 'rind-pulled-beef', name: 'Pulled Beef', icon: 'hamburger', carry: 0, rest: 60, levels: [{ name: 'Zupfbar', temp: 96 }] },
    { id: 'rind-short-ribs', name: 'Short Ribs', icon: 'ribs', carry: 0, rest: 20, levels: [{ name: 'Zart', temp: 95 }] },
  ] },
  { id: 'schwein', name: 'Schwein', icon: 'pig', tone: 'pale', cuts: [
    { id: 'schwein-pulled-pork', name: 'Pulled Pork', icon: 'hamburger', carry: 0, rest: 60, levels: [{ name: 'Schneidbar', temp: 88 }, { name: 'Zupfbar', temp: 95 }] },
    { id: 'schwein-nackenbraten', name: 'Nackenbraten', icon: 'brisket', carry: 3, rest: 15, levels: [{ name: 'Saftig', temp: 80 }, { name: 'Zart', temp: 88 }] },
    { id: 'schwein-filet', name: 'Filet', icon: 'beef', carry: 3, rest: 6, levels: [{ name: 'Rosa', temp: 62 }, { name: 'Durch', temp: 70 }] },
    { id: 'schwein-kotelett', name: 'Kotelett', icon: 'steak', carry: 2, rest: 5, levels: [{ name: 'Saftig', temp: 65 }, { name: 'Durch', temp: 72 }] },
    { id: 'schwein-krustenbraten', name: 'Krustenbraten', icon: 'ham', carry: 3, rest: 15, levels: [{ name: 'Durch', temp: 75 }, { name: 'Zart', temp: 82 }] },
  ] },
  { id: 'gefluegel', name: 'Geflügel', icon: 'bird', tone: 'pale', cuts: [
    { id: 'gefluegel-haehnchen-ganz', name: 'Hähnchen ganz', icon: 'chicken', carry: 0, rest: 10, levels: [{ name: 'Durch', temp: 82 }] },
    { id: 'gefluegel-haehnchenbrust', name: 'Hähnchenbrust', icon: '', carry: 0, rest: 5, levels: [{ name: 'Durch', temp: 75 }] },
    { id: 'gefluegel-keulen', name: 'Keulen', icon: 'drumstick', carry: 0, rest: 5, levels: [{ name: 'Durch', temp: 82 }] },
    { id: 'gefluegel-pute', name: 'Pute', icon: '', carry: 0, rest: 20, levels: [{ name: 'Brust', temp: 75 }, { name: 'Keule', temp: 82 }] },
    { id: 'gefluegel-ente-gans', name: 'Ente, Gans', icon: 'duck', carry: 0, rest: 15, levels: [{ name: 'Durch', temp: 82 }, { name: 'Zart', temp: 90 }] },
  ] },
  { id: 'lamm', name: 'Lamm', icon: 'sheep', tone: 'red', cuts: [
    { id: 'lamm-lachse-karree', name: 'Lachse, Karree', icon: 'tomahawk', carry: 3, rest: 6, levels: [{ name: 'Rosa', temp: 58 }, { name: 'Medium', temp: 63 }, { name: 'Durch', temp: 72 }] },
    { id: 'lamm-keule', name: 'Keule', icon: 'meat', carry: 4, rest: 15, levels: [{ name: 'Rosa', temp: 60 }, { name: 'Durch', temp: 72 }, { name: 'Geschmort', temp: 88 }] },
    { id: 'lamm-schulter', name: 'Schulter', icon: '', carry: 0, rest: 20, levels: [{ name: 'Durch', temp: 78 }, { name: 'Zupfbar', temp: 92 }] },
  ] },
  { id: 'wild', name: 'Wild', icon: 'deer', tone: 'red', cuts: [
    { id: 'wild-ruecken', name: 'Rücken', icon: 'beef', carry: 3, rest: 8, levels: [{ name: 'Rosa', temp: 58 }, { name: 'Durch', temp: 72 }] },
    { id: 'wild-keule', name: 'Keule', icon: 'meat', carry: 3, rest: 15, levels: [{ name: 'Durch', temp: 75 }, { name: 'Geschmort', temp: 88 }] },
  ] },
  { id: 'fisch', name: 'Fisch', icon: 'fish', tone: 'pale', cuts: [
    { id: 'fisch-lachs', name: 'Lachs', icon: '', carry: 0, rest: 0, levels: [{ name: 'Glasig', temp: 52 }, { name: 'Durch', temp: 62 }] },
    { id: 'fisch-ganzer-fisch', name: 'Ganzer Fisch', icon: '', carry: 0, rest: 0, levels: [{ name: 'Durch', temp: 65 }] },
    { id: 'fisch-thunfisch', name: 'Thunfisch', icon: '', carry: 0, rest: 0, levels: [{ name: 'Roh im Kern', temp: 45 }, { name: 'Durch', temp: 62 }] },
  ] },
  { id: 'hack-wurst', name: 'Hack, Wurst', icon: 'sausage', tone: 'pale', cuts: [
    { id: 'hack-wurst-hackbraten', name: 'Hackbraten', icon: 'brisket', carry: 0, rest: 0, levels: [{ name: 'Durch', temp: 75 }] },
    { id: 'hack-wurst-burger', name: 'Burger', icon: 'hamburger', carry: 0, rest: 0, levels: [{ name: 'Durch', temp: 72 }] },
    { id: 'hack-wurst-leberkaese', name: 'Leberkäse', icon: '', carry: 0, rest: 0, levels: [{ name: 'Durch', temp: 72 }] },
  ] },
];

const TONES = ['red', 'pale', 'none'];

function name(v, what, max = 40) {
  const s = String(v ?? '').trim();
  if (!s) throw new InputError(`${what}: Bitte einen Namen eingeben`);
  if ([...s].length > max) throw new InputError(`${what}: höchstens ${max} Zeichen`);
  return s;
}
function number(v, lo, hi, what) {
  const n = Number(v);
  if (v === '' || v === null || typeof v === 'boolean' || !Number.isFinite(n) || n < lo || n > hi) throw new InputError(`${what}: Wert zwischen ${lo} und ${hi} angeben`);
  return Math.round(n * 100) / 100;
}
function list(v, max, what) {
  if (!Array.isArray(v)) throw new InputError(`${what}: Liste erwartet`);
  if (v.length > max) throw new InputError(`${what}: höchstens ${max} Einträge`);
  return v;
}
function unique(items, what) {
  const seen = new Set();
  for (const { name: n } of items) {
    const k = n.toLowerCase();
    if (seen.has(k)) throw new InputError(`${what} „${n}“ gibt es doppelt`);
    seen.add(k);
  }
  return items;
}
const icon = (v) => (/^[a-z-]{1,30}$/.test(v ?? '') ? v : '');
const id = (v) => (/^[\w-]{1,64}$/.test(v ?? '') ? v : randomUUID());

export function normalizePresets(input) {
  return unique(list(input, 40, 'Kategorien').map((m) => {
    const label = name(m?.name, 'Kategorie');
    return {
      id: id(m.id),
      name: label,
      icon: icon(m.icon),
      tone: TONES.includes(m.tone) ? m.tone : 'none',
      cuts: unique(list(m.cuts ?? [], 80, label).map((c) => {
        const cut = name(c?.name, 'Gargut');
        const levels = list(c.levels, 8, `${cut}, Garstufen`).map((l) => ({ name: name(l?.name, `${cut}, Garstufe`, 24), temp: number(l.temp, 1, 200, `${cut}, ${l.name}`) }));
        if (!levels.length) throw new InputError(`${cut}: mindestens eine Garstufe angeben`);
        return { id: id(c.id), name: cut, icon: icon(c.icon), carry: number(c.carry ?? 0, 0, 20, `${cut}, Nachgaren`), rest: number(c.rest ?? 0, 0, 480, `${cut}, Ruhezeit`), levels: unique(levels, `${cut}: Garstufe`) };
      }), 'Gargut'),
    };
  }), 'Kategorie');
}

/** Gargüter. Solange nichts geändert wurde, gelten die mitgelieferten und werden mit Updates aktualisiert. */
export class Presets {
  constructor(store) { this.store = store; }

  get own() { return this.store.data.presets ?? null; }
  get rev() { return this.own?.rev ?? 0; }

  view() { return { rev: this.rev, changed: Boolean(this.own?.categories), categories: this.own?.categories ?? DEFAULTS }; }

  /** rev schützt davor, dass zwei Handys sich gegenseitig überschreiben. */
  async save(rev, categories) {
    if (rev !== this.rev) throw new InputError('Die Gargüter wurden inzwischen auf einem anderen Gerät geändert. Bitte noch einmal versuchen', 409);
    this.store.data.presets = { rev: this.rev + 1, categories: normalizePresets(categories) };
    await this.store.save();
    return this.view();
  }

  async reset() {
    this.store.data.presets = { rev: this.rev + 1, categories: null };
    await this.store.save();
    return this.view();
  }

  /** Symbol eines Garguts, ersatzweise das der Kategorie. */
  iconOf(meat, cut) {
    const m = this.view().categories.find((x) => x.name === meat);
    return m?.cuts.find((c) => c.name === cut)?.icon || m?.icon || '';
  }

  toneOf(meat) {
    return (this.view().categories.find((m) => m.name === meat) ?? DEFAULTS.find((m) => m.name === meat))?.tone ?? 'none';
  }
}
