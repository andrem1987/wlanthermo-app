import { html, useState } from '../vendor/preact.js';
import { api, command, toast, toUnit, useBusy } from './lib.js';
import { MEATS } from './meats.js';
import { Segments, Sheet, Stepper } from './parts.js';

export function StartCook({ state, channel, onClose }) {
  const unit = state.system.unit;
  const [meat, setMeat] = useState(null);
  const [cut, setCut] = useState(null);
  const [level, setLevel] = useState(null);
  const [name, setName] = useState('');
  const [target, setTarget] = useState(toUnit(70, unit));
  const [alarm, setAlarm] = useState(true);
  const others = state.channels.filter((c) => c.temp !== null && c.number !== channel.number);
  const pit = state.pitmasters[0]?.channel;
  const [ambient, setAmbient] = useState(others.some((c) => c.number === pit) ? pit : '');
  const [busy, run] = useBusy();

  const pickLevel = (l) => { setLevel(l); setTarget(toUnit(l.temp, unit)); };
  const pickMeat = (m) => { setMeat(m); setCut(null); setLevel(null); setName(''); };
  const pickCut = (c) => { setCut(c); setName(c.name); pickLevel(c.levels[0]); };
  const ready = meat && (cut || !meat.cuts.length);
  const raw = unit === 'F' ? 158 : 70;

  const start = () => run(async () => {
    await api('POST', '/cooks', {
      channel: channel.number, target, name: name || channel.name, meat: meat.name,
      doneness: level && toUnit(level.temp, unit) === target ? level.name : '', ambientChannel: ambient || null,
    });
    if (alarm) {
      const patch = { max: target, alarm: channel.alarm || 3 };
      // Sonst meldet das WLANThermo bei kaltem Fleisch sofort die Untergrenze.
      if (channel.min >= Math.min(channel.temp, target)) patch.min = -20;
      try {
        await command(`/channels/${channel.number}`, patch, 'Garvorgang gestartet, Alarm gesetzt');
      } catch (e) { toast(`Garvorgang läuft, aber der Alarm wurde nicht gesetzt: ${e.message}`, 'error'); }
    } else toast('Garvorgang gestartet');
    onClose();
  });

  return html`<${Sheet} title=${`Garvorgang auf ${channel.name}`} onClose=${onClose}>
    <h3>Was liegt auf dem Grill?</h3>
    <div class="choices">${MEATS.map((m) => html`<button key=${m.name} type="button" aria-pressed=${m === meat} onClick=${() => pickMeat(m)}>${m.name}</button>`)}</div>
    ${meat?.cuts.length > 0 && html`<h3>Stück</h3>
      <div class="choices">${meat.cuts.map((c) => html`<button key=${c.name} type="button" aria-pressed=${c === cut} onClick=${() => pickCut(c)}>${c.name}</button>`)}</div>`}
    ${ready && html`
      <h3>Zieltemperatur im Kern</h3>
      ${cut?.levels.length > 1 && html`<${Segments} label="Garstufe" value=${toUnit(level.temp, unit) === target ? level.name : ''}
        options=${cut.levels.map((l) => [l.name, l.name])} onChange=${(n) => pickLevel(cut.levels.find((l) => l.name === n))} />`}
      <${Stepper} label="Zieltemperatur" value=${target} min=${20} max=${unit === 'F' ? 300 : 150} onChange=${setTarget} />
      ${meat.tone !== 'none' && target < raw && html`<p class="hint">Unter ${raw}° im Kern bleiben Keime möglich. Für Schwangere, kleine Kinder und Ältere besser durchgaren.</p>`}
      <label class="field">Name<input value=${name} maxlength="60" placeholder=${channel.name} onInput=${(e) => setName(e.target.value)} /></label>
      <label class="field">Garraumfühler für die Restzeit<select value=${ambient} onChange=${(e) => setAmbient(Number(e.target.value) || '')}>
        <option value="">Keiner</option>${others.map((c) => html`<option key=${c.number} value=${c.number}>${c.name}</option>`)}</select></label>
      <label class="check"><input type="checkbox" checked=${alarm} onChange=${(e) => setAlarm(e.target.checked)} />
        <span>Alarm am WLANThermo setzen<small>Stellt die Obergrenze von ${channel.name} auf ${target}°. Das Gerät meldet sich dann auch ohne diese App.</small></span></label>
      <button class="btn" type="button" disabled=${busy} onClick=${start}>${busy ? 'Wird gestartet …' : 'Garvorgang starten'}</button>`}
  </${Sheet}>`;
}

export function EditCook({ cook, unit, onClose }) {
  const [target, setTarget] = useState(cook.target);
  const [name, setName] = useState(cook.name);
  const [alarm, setAlarm] = useState(true);
  const [busy, run] = useBusy();
  const save = () => run(async () => {
    await api('PATCH', `/cooks/${cook.id}`, { name, ...(target !== cook.target ? { target, doneness: '' } : {}) });
    if (alarm && target !== cook.target) await command(`/channels/${cook.channel}`, { max: target }, 'Ziel und Alarm geändert');
    else toast('Gespeichert');
    onClose();
  });
  return html`<${Sheet} title="Garvorgang ändern" onClose=${onClose}>
    <h3>Zieltemperatur im Kern</h3>
    <${Stepper} label="Zieltemperatur" value=${target} min=${20} max=${unit === 'F' ? 300 : 150} onChange=${setTarget} />
    <label class="field">Name<input value=${name} maxlength="60" onInput=${(e) => setName(e.target.value)} /></label>
    <label class="check"><input type="checkbox" checked=${alarm} onChange=${(e) => setAlarm(e.target.checked)} /><span>Obergrenze am WLANThermo mitändern</span></label>
    <button class="btn" type="button" disabled=${busy} onClick=${save}>${busy ? 'Wird gespeichert …' : 'Speichern'}</button>
  </${Sheet}>`;
}

export function EditChannel({ channel, sensors, onClose }) {
  const [f, setF] = useState({ name: channel.name, min: channel.min, max: channel.max, alarm: channel.alarm, color: channel.color.toLowerCase(), typ: channel.typ });
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const [busy, run] = useBusy();
  const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== (k === 'color' ? channel.color.toLowerCase() : channel[k])));
  const save = () => run(async () => { await command(`/channels/${channel.number}`, changed, 'Fühler gespeichert'); onClose(); });
  const flag = (bit) => (e) => set('alarm', e.target.checked ? f.alarm | bit : f.alarm & ~bit);
  return html`<${Sheet} title=${`Kanal ${channel.number} einstellen`} onClose=${onClose}>
    <label class="field">Name, höchstens 10 Zeichen<input value=${f.name} maxlength="10" onInput=${(e) => set('name', e.target.value)} /></label>
    <h3>Obergrenze</h3>
    <${Stepper} label="Obergrenze" value=${f.max} min=${-30} max=${500} onChange=${(v) => set('max', v)} />
    <h3>Untergrenze</h3>
    <${Stepper} label="Untergrenze" value=${f.min} min=${-30} max=${500} onChange=${(v) => set('min', v)} />
    <h3>Alarm beim Verlassen der Grenzen</h3>
    <label class="check"><input type="checkbox" checked=${Boolean(f.alarm & 1)} onChange=${flag(1)} /><span>Push über das WLANThermo</span></label>
    <label class="check"><input type="checkbox" checked=${Boolean(f.alarm & 2)} onChange=${flag(2)} /><span>Summer am Gerät</span></label>
    ${!channel.fixed && sensors.length > 0 && html`<label class="field">Fühlertyp<select value=${f.typ} onChange=${(e) => set('typ', Number(e.target.value))}>
      ${sensors.filter((s) => !s.fixed).map((s) => html`<option key=${s.type} value=${s.type}>${s.name}</option>`)}</select></label>`}
    <label class="field field-color">Farbe<input type="color" value=${f.color} onInput=${(e) => set('color', e.target.value)} /></label>
    <button class="btn" type="button" disabled=${busy || !Object.keys(changed).length} onClick=${save}>${busy ? 'Wird gesendet …' : 'Speichern'}</button>
  </${Sheet}>`;
}
