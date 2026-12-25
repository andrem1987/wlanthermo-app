import { html, useState } from '../vendor/preact.js';
import { api, deg, fromUnit, fromUnitDiff, toUnit, toUnitDiff, toast, useBusy } from './lib.js';
import { FoodIcon, ICONS } from './icons.js';
import { guessProbe, schemeOf } from './probe-guess.js';
import { ProbeScheme, SCHEMES } from './probe.js';
import { Segments, Sheet, Stepper } from './parts.js';

const TONES = [['red', 'Rot'], ['pale', 'Hell'], ['none', 'Keine']];

function summary(cut, unit) {
  const t = cut.levels.map((l) => toUnit(l.temp, unit));
  const lo = Math.min(...t), hi = Math.max(...t);
  const range = cut.levels.length === 1 ? `${cut.levels[0].name} ${deg(lo)}` : `${cut.levels.length} Garstufen, ${deg(lo)} bis ${deg(hi)}`;
  return cut.rest ? `${range}, ${cut.rest} Min ruhen` : range;
}

const move = (list, i, by) => { const n = [...list]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n; };

function Order({ index, count, onMove, busy }) {
  if (count < 2) return null;
  return html`<div class="actions"><button class="btn btn-second" type="button" disabled=${busy || index === 0} onClick=${() => onMove(-1)}>Nach oben</button>
    <button class="btn btn-second" type="button" disabled=${busy || index === count - 1} onClick=${() => onMove(1)}>Nach unten</button></div>`;
}

/** Symbolwahl, zugeklappt nur das aktuelle. fallback = Symbol der Kategorie, wenn keins gewählt ist. */
function IconPicker({ value, fallback, onChange }) {
  const [open, setOpen] = useState(false);
  const pick = (v) => { onChange(v); setOpen(false); };
  return html`<div class="field">Symbol
    <button type="button" class="icon-current" aria-expanded=${open} onClick=${() => setOpen(!open)}><${FoodIcon} name=${value || fallback} />
      <span>${value ? ICONS[value]?.[0] : fallback ? 'Wie Kategorie' : 'Keins'}</span><b>${open ? 'Zuklappen' : 'Ändern'}</b></button>
    ${open && html`<div class="icon-grid" role="radiogroup" aria-label="Symbol">
      <button type="button" role="radio" aria-checked=${!value} onClick=${() => pick('')}>${fallback ? html`<${FoodIcon} name=${fallback} />` : html`<i class="none"></i>`}<span>${fallback ? 'Wie Kategorie' : 'Keins'}</span></button>
      ${Object.entries(ICONS).map(([k, [label]]) => html`<button key=${k} type="button" role="radio" aria-checked=${k === value} onClick=${() => pick(k)}><${FoodIcon} name=${k} /><span>${label}</span></button>`)}</div>`}
  </div>`;
}

function CutSheet({ categories, category, cut, unit, save, busy, onClose }) {
  const [name, setName] = useState(cut?.name ?? '');
  const [home, setHome] = useState(category.id);
  const [icon, setIcon] = useState(cut?.icon ?? '');
  const [probe, setProbe] = useState(cut?.probe ?? '');
  const [carry, setCarry] = useState(toUnitDiff(cut?.carry ?? 0, unit));
  const [rest, setRest] = useState(cut?.rest ?? 0);
  const [levels, setLevels] = useState(() => (cut?.levels ?? [{ name: 'Durch', temp: 70 }]).map((l, i) => ({ key: i, name: l.name, temp: toUnit(l.temp, unit), raw: l.temp })));
  const edit = (key, patch) => setLevels((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const place = categories.find((m) => m.id === home);
  const index = cut ? category.cuts.findIndex((c) => c.id === cut.id) : -1;

  const store = async (copy) => {
    const next = {
      id: copy ? undefined : cut?.id, name: copy ? `${name.trim()} Kopie` : name, icon, probe, rest,
      carry: cut && carry === toUnitDiff(cut.carry, unit) ? cut.carry : fromUnitDiff(carry, unit),
      // Unveränderte Werte nicht durch Hin- und Herrechnen verfälschen
      levels: [...levels].sort((a, b) => a.temp - b.temp).map((l) => ({ name: l.name, temp: l.raw !== undefined && l.temp === toUnit(l.raw, unit) ? l.raw : fromUnit(l.temp, unit) })),
    };
    const ok = await save(categories.map((m) => {
      const stays = m.id === home && index >= 0 && home === category.id && !copy;
      if (stays) return { ...m, cuts: m.cuts.map((c) => (c.id === cut.id ? next : c)) };
      const cuts = copy || !cut ? m.cuts : m.cuts.filter((c) => c.id !== cut.id);
      return { ...m, cuts: m.id === home ? [...cuts, next] : cuts };
    }), copy ? 'Kopie angelegt' : cut ? 'Gargut gespeichert' : 'Gargut angelegt');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!confirm(`„${cut.name}“ löschen? Laufende und frühere Garvorgänge bleiben erhalten.`)) return;
    if (await save(categories.map((m) => ({ ...m, cuts: m.cuts.filter((c) => c.id !== cut.id) })), 'Gargut gelöscht')) onClose();
  };
  const shift = (by) => save(categories.map((m) => (m.id === category.id ? { ...m, cuts: move(m.cuts, index, by) } : m)), 'Reihenfolge geändert');

  return html`<${Sheet} title=${cut ? 'Gargut bearbeiten' : 'Neues Gargut'} onClose=${onClose}>
    <label class="field">Name<input value=${name} maxlength="40" placeholder="z. B. Tomahawk" onInput=${(e) => setName(e.target.value)} /></label>
    <label class="field">Kategorie<select value=${home} onChange=${(e) => setHome(e.target.value)}>${categories.map((m) => html`<option key=${m.id} value=${m.id}>${m.name}</option>`)}</select></label>
    <${IconPicker} value=${icon} fallback=${categories.find((m) => m.id === home)?.icon} onChange=${setIcon} />
    <label class="field">Position der Sonde<select value=${probe} onChange=${(e) => setProbe(e.target.value)}><option value="">Automatisch: ${SCHEMES[guessProbe(name, place?.name)][0]}</option><option value="none">Kein Schema</option>${Object.entries(SCHEMES).map(([k, [label]]) => html`<option key=${k} value=${k}>${label}</option>`)}</select></label>
    <${ProbeScheme} name=${schemeOf({ name, probe }, place?.name)} tone=${place?.tone} />
    <h3>Garstufen mit Kerntemperatur</h3>
    <ul class="levels">${levels.map((l) => html`<li key=${l.key}>
      <div class="level-head"><input aria-label="Name der Garstufe" value=${l.name} maxlength="24" placeholder="z. B. Medium" onInput=${(e) => edit(l.key, { name: e.target.value })} />
        <button type="button" class="btn-quiet" disabled=${levels.length === 1} onClick=${() => setLevels((x) => x.filter((y) => y.key !== l.key))}>Entfernen</button></div>
      <${Stepper} label=${`Kerntemperatur ${l.name}`} value=${l.temp} min=${toUnit(20, unit)} max=${toUnit(150, unit)} onChange=${(v) => edit(l.key, { temp: v })} /></li>`)}</ul>
    ${levels.length < 8 && html`<button class="btn btn-second" type="button" onClick=${() => setLevels((l) => [...l, { key: Math.max(...l.map((x) => x.key)) + 1, name: '', temp: l[l.length - 1].temp + toUnitDiff(5, unit) }])}>Garstufe hinzufügen</button>`}
    <h3>Früher vom Grill nehmen</h3>
    <${Stepper} label="Nachgaren" value=${carry} min=${0} max=${toUnitDiff(20, unit)} onChange=${setCarry} />
    <p class="hint">Um so viel steigt der Kern beim Ruhen noch.</p>
    <h3>Ruhezeit</h3>
    <${Stepper} label="Ruhezeit" value=${rest} min=${0} max=${240} unit=" Min" onChange=${setRest} />
    <button class="btn" type="button" disabled=${busy || !name.trim() || levels.some((l) => !l.name.trim())} onClick=${() => store(false)}>${busy ? 'Wird gespeichert …' : cut ? 'Speichern' : 'Gargut anlegen'}</button>
    ${cut && html`<${Order} index=${index} count=${category.cuts.length} onMove=${shift} busy=${busy} />
      <div class="actions"><button class="btn btn-second" type="button" disabled=${busy} onClick=${() => store(true)}>Als Kopie anlegen</button>
        <button class="btn btn-danger" type="button" disabled=${busy} onClick=${remove}>Löschen</button></div>`}
  </${Sheet}>`;
}

function CategorySheet({ categories, category, save, busy, onClose }) {
  const [name, setName] = useState(category?.name ?? '');
  const [tone, setTone] = useState(category?.tone ?? 'red');
  const [icon, setIcon] = useState(category?.icon ?? '');
  const index = category ? categories.findIndex((m) => m.id === category.id) : -1;
  const store = async () => {
    const next = { ...(category ?? { cuts: [] }), name, icon, tone };
    if (await save(category ? categories.map((m) => (m.id === category.id ? next : m)) : [...categories, next], category ? 'Kategorie gespeichert' : 'Kategorie angelegt')) onClose();
  };
  const remove = async () => {
    const n = category.cuts.length;
    if (!confirm(`Kategorie „${category.name}“${n ? ` mit ${n === 1 ? 'einem Gargut' : `${n} Gargütern`}` : ''} löschen?`)) return;
    if (await save(categories.filter((m) => m.id !== category.id), 'Kategorie gelöscht')) onClose();
  };
  return html`<${Sheet} title=${category ? 'Kategorie bearbeiten' : 'Neue Kategorie'} onClose=${onClose}>
    <label class="field">Name<input value=${name} maxlength="40" placeholder="z. B. Gemüse" onInput=${(e) => setName(e.target.value)} /></label>
    <${IconPicker} value=${icon} onChange=${setIcon} />
    <h3>Farbe im Temperaturring</h3>
    <${Segments} label="Farbe im Temperaturring" value=${tone} options=${TONES} onChange=${setTone} />
    <p class="hint">Rot zeigt den Anschnitt wie bei Rind, Hell wie bei Geflügel oder Fisch.</p>
    <button class="btn" type="button" disabled=${busy || !name.trim()} onClick=${store}>${busy ? 'Wird gespeichert …' : category ? 'Speichern' : 'Kategorie anlegen'}</button>
    ${category && html`<${Order} index=${index} count=${categories.length} onMove=${(by) => save(move(categories, index, by), 'Reihenfolge geändert')} busy=${busy} />
      <button class="btn btn-danger" type="button" disabled=${busy} onClick=${remove}>Kategorie löschen</button>`}
  </${Sheet}>`;
}

export function PresetsView({ data, unit, onSaved }) {
  const [sheet, setSheet] = useState(null);
  const [busy, run] = useBusy();
  if (!data) return html`<p class="empty">Gargüter werden geladen …</p>`;
  const { categories, rev, changed } = data;
  const save = async (next, msg) => {
    const r = await run(() => api('PUT', '/presets', { rev, categories: next }));
    if (r) { onSaved(r); toast(msg); }
    return Boolean(r);
  };
  const reset = () => confirm('Alle eigenen Gargüter und Änderungen löschen und die mitgelieferten wiederherstellen?') && run(async () => { onSaved(await api('POST', '/presets/reset')); toast('Mitgelieferte Gargüter wiederhergestellt'); });
  const close = () => setSheet(null);
  const category = sheet && categories.find((m) => m.id === sheet.category);
  const cut = category && category.cuts.find((c) => c.id === sheet.cut);
  return html`<div class="presets">
    ${categories.map((m) => html`<section key=${m.id} class="panel">
      <header class="preset-head"><h2><${FoodIcon} name=${m.icon} />${m.name}</h2><button type="button" class="btn-text" aria-label=${`Kategorie ${m.name} bearbeiten`} onClick=${() => setSheet({ kind: 'category', category: m.id })}>Bearbeiten</button></header>
      <ul>${m.cuts.map((c) => html`<li key=${c.id}><button type="button" class="preset" onClick=${() => setSheet({ kind: 'cut', category: m.id, cut: c.id })}>
        <${FoodIcon} name=${c.icon || m.icon} /><span><b>${c.name}</b>${summary(c, unit)}</span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button></li>`)}</ul>
      <button type="button" class="btn-text preset-add" onClick=${() => setSheet({ kind: 'cut', category: m.id })}>Gargut hinzufügen</button>
    </section>`)}
    <button class="btn" type="button" onClick=${() => setSheet({ kind: 'category' })}>Neue Kategorie</button>
    ${changed && html`<button class="btn btn-second" type="button" disabled=${busy} onClick=${reset}>Mitgelieferte Gargüter wiederherstellen</button>`}
    ${sheet?.kind === 'cut' && category && (cut || !sheet.cut) && html`<${CutSheet} ...${{ categories, category, cut, unit, save, busy, onClose: close }} />`}
    ${sheet?.kind === 'category' && (category || !sheet.category) && html`<${CategorySheet} ...${{ categories, category, save, busy, onClose: close }} />`}
  </div>`;
}
