import { html, useState } from '../vendor/preact.js';
import { api, command, deg, toast, toUnit, toUnitDiff, useBusy } from './lib.js';
import { FoodIcon } from './icons.js';
import { schemeOf } from './probe-guess.js';
import { ProbeScheme } from './probe.js';
import { Segments, Sheet, Stepper } from './parts.js';

const candidates = (state, channel) => state.channels.filter((c) => c.temp !== null && c.number !== channel).sort((a, b) => Boolean(b.pit) - Boolean(a.pit) || a.number - b.number);
function defaultAmbient(state, channel) {
  const list = candidates(state, channel);
  const pm = state.pitmasters.find((p) => p.typ === 'auto') ?? state.pitmasters[0];
  const own = list.find((c) => c.number === pm?.channel);
  const pits = list.filter((c) => c.pit);
  return (pits.length ? (own?.pit ? own : pits[0]) : own)?.number ?? 0;
}
function AmbientField({ state, channel, value, onChange }) {
  return html`<label class="field">Garraumfühler für die Restzeit<select value=${value} onChange=${(e) => onChange(Number(e.target.value))}>
    <option value=${0}>Keiner</option>${candidates(state, channel).map((c) => html`<option key=${c.number} value=${c.number}>${c.name}</option>`)}</select></label>`;
}

function Resting({ target, carry, setCarry, restMin, setRestMin }) {
  return html`<h3>Früher vom Grill nehmen</h3>
    <${Stepper} label="Nachgaren" value=${carry} min=${0} max=${20} steps=${[1, 5]} onChange=${setCarry} />
    <p class="hint">${carry ? `Du wirst bei ${deg(target - carry)} gerufen. Beim Ruhen steigt der Kern dann noch auf etwa ${deg(target)}. Fühler stecken lassen.` : `Du wirst erst bei ${deg(target)} gerufen.`}</p>
    <h3>Ruhezeit</h3>
    <${Stepper} label="Ruhezeit" value=${restMin} min=${0} max=${240} steps=${[1, 5]} unit=" Min" onChange=${setRestMin} />`;
}

const FREE = { id: 'eigenes', name: 'Eigenes', icon: 'barbecue', tone: 'none', cuts: [] };

export function StartCook({ state, channel, preset, onClose }) {
  const meats = [...(state.presets?.categories ?? []), FREE];
  const unit = state.system.unit;
  const [meat, setMeat] = useState(preset ? meats.find((m) => m.name === preset.meat) ?? { ...FREE, name: preset.meat || FREE.name } : null);
  const [cut, setCut] = useState(null);
  const [level, setLevel] = useState(null);
  const [name, setName] = useState(preset?.name ?? '');
  const [target, setTarget] = useState(preset?.target ?? toUnit(70, unit));
  const [carry, setCarry] = useState(preset?.carry ?? 0);
  const [restMin, setRestMin] = useState(preset?.restMin ?? 0);
  const [early, setEarly] = useState(!preset || (preset.alerts ?? []).some((a) => a.type === 'before' && a.value === 5));
  const [wantAlarm, setAlarm] = useState(true);
  const alarm = wantAlarm && state.controllable;
  const [ambient, setAmbient] = useState(defaultAmbient(state, channel.number));
  const [busy, run] = useBusy();

  const pickLevel = (l) => { setLevel(l); setTarget(toUnit(l.temp, unit)); };
  const pickMeat = (m) => { setMeat(m); setCut(null); setLevel(null); setName(''); setCarry(0); setRestMin(0); };
  const pickCut = (c) => { setCut(c); setName(c.name); setCarry(toUnitDiff(c.carry, unit)); setRestMin(c.rest); pickLevel(c.levels[0]); };
  const ready = meat && (cut || preset || !meat.cuts.length);
  const pull = target - carry;
  const scheme = !ready ? '' : cut ? schemeOf(cut, meat.name) : schemeOf({ name, probe: preset?.probe ?? '' }, meat.name);
  const alerts = [
    ...(preset?.alerts ?? []).map(({ type, value, label }) => ({ type, value, label })).filter((a) => !(a.type === 'before' && a.value === 5)),
    ...(early ? [{ type: 'before', value: 5 }] : []),
  ];
  const raw = unit === 'F' ? 158 : 70;

  const start = () => run(async () => {
    await api('POST', '/cooks', {
      channel: channel.number, target, name: name || channel.name, meat: meat.name, icon: cut?.icon || (cut || !preset ? meat.icon : preset.icon) || '',
      carry, restMin, alerts, probe: scheme || 'none',
      doneness: level ? (toUnit(level.temp, unit) === target ? level.name : '') : preset?.target === target ? preset.doneness : '', ambientChannel: ambient,
    });
    if (alarm) {
      const patch = { max: pull, alarm: channel.alarm || 3 };
      // Sonst meldet das WLANThermo bei kaltem Fleisch sofort die Untergrenze.
      if (channel.min >= Math.min(channel.temp, pull)) patch.min = -20;
      try {
        await command(`/channels/${channel.number}`, patch, 'Garvorgang gestartet, Alarm gesetzt');
      } catch (e) { toast(`Garvorgang läuft, aber der Alarm wurde nicht gesetzt: ${e.message}`, 'error'); }
    } else toast('Garvorgang gestartet');
    onClose(true);
  });

  return html`<${Sheet} title=${`Garvorgang auf ${channel.name}`} onClose=${onClose}>
    ${!preset && html`<h3>Was liegt auf dem Grill?</h3>
    <div class="choices">${meats.map((m) => html`<button key=${m.id} type="button" aria-pressed=${m.id === meat?.id} onClick=${() => pickMeat(m)}><${FoodIcon} name=${m.icon} />${m.name}</button>`)}</div>`}
    ${!preset && meat?.cuts.length > 0 && html`<h3>Stück</h3>
      <div class="choices">${meat.cuts.map((c) => html`<button key=${c.id} type="button" aria-pressed=${c.id === cut?.id} onClick=${() => pickCut(c)}><${FoodIcon} name=${c.icon || meat.icon} />${c.name}</button>`)}</div>`}
    ${ready && html`
      ${scheme && html`<h3>So sitzt die Sonde richtig</h3><${ProbeScheme} name=${scheme} tone=${meat.tone ?? preset?.tone} />`}
      <h3>Zieltemperatur im Kern</h3>
      ${cut?.levels.length > 1 && html`<${Segments} label="Garstufe" value=${toUnit(level.temp, unit) === target ? level.name : ''}
        options=${cut.levels.map((l) => [l.name, l.name])} onChange=${(n) => pickLevel(cut.levels.find((l) => l.name === n))} />`}
      <${Stepper} label="Zieltemperatur" value=${target} min=${20} max=${unit === 'F' ? 300 : 150} onChange=${setTarget} />
      ${meat.tone !== 'none' && target < raw && html`<p class="hint">Unter ${raw}° im Kern bleiben Keime möglich. Für Schwangere, kleine Kinder und Ältere besser durchgaren.</p>`}
      <${Resting} ...${{ target, carry, setCarry, restMin, setRestMin }} />
      <label class="field">Name<input value=${name} maxlength="60" placeholder=${channel.name} onInput=${(e) => setName(e.target.value)} /></label>
      <${AmbientField} ...${{ state, channel: channel.number, value: ambient, onChange: setAmbient }} />
      <label class="check"><input type="checkbox" checked=${early} onChange=${(e) => setEarly(e.target.checked)} /><span>5 Minuten vorher Bescheid geben</span></label>
      ${!state.controllable && html`<p class="hint">Das WLANThermo ist gerade nur über die eigene Cloud verbunden. Ziel, Restzeit und Meldungen laufen in der App, am Gerät selbst wird nichts eingestellt.</p>`}
      ${state.controllable && html`<label class="check"><input type="checkbox" checked=${alarm} onChange=${(e) => setAlarm(e.target.checked)} />
        <span>Alarm am WLANThermo setzen<small>Stellt die Obergrenze von ${channel.name} auf ${deg(pull)}. Das Gerät meldet sich dann auch ohne diese App.</small></span></label>`}
      <button class="btn" type="button" disabled=${busy} onClick=${start}>${busy ? 'Wird gestartet …' : 'Garvorgang starten'}</button>`}
  </${Sheet}>`;
}

export function EditCook({ state, cook, unit, onClose }) {
  const [ambient, setAmbient] = useState(cook.ambient?.number ?? 0);
  const [target, setTarget] = useState(cook.target);
  const [carry, setCarry] = useState(cook.carry);
  const [restMin, setRestMin] = useState(cook.restMin ?? 0);
  const [name, setName] = useState(cook.name);
  const [wantAlarm, setAlarm] = useState(true);
  const alarm = wantAlarm && state.controllable;
  const [busy, run] = useBusy();
  const save = () => run(async () => {
    await api('PATCH', `/cooks/${cook.id}`, {
      name, ...(ambient !== (cook.ambient?.number ?? 0) ? { ambientChannel: ambient } : {}), ...(restMin !== (cook.restMin ?? 0) ? { restMin } : {}), ...(target !== cook.target ? { target, doneness: '' } : {}), ...(carry !== cook.carry ? { carry } : {}),
    });
    if (alarm && target - carry !== cook.pull) await command(`/channels/${cook.channel}`, { max: target - carry }, 'Ziel und Alarm geändert');
    else toast('Gespeichert');
    onClose();
  });
  return html`<${Sheet} title="Garvorgang ändern" onClose=${onClose}>
    <h3>Zieltemperatur im Kern</h3>
    <${Stepper} label="Zieltemperatur" value=${target} min=${20} max=${unit === 'F' ? 300 : 150} onChange=${setTarget} />
    <${Resting} ...${{ target, carry, setCarry, restMin, setRestMin }} />
    <${AmbientField} ...${{ state, channel: cook.channel, value: ambient, onChange: setAmbient }} />
    <label class="field">Name<input value=${name} maxlength="60" onInput=${(e) => setName(e.target.value)} /></label>
    ${state.controllable && html`<label class="check"><input type="checkbox" checked=${alarm} onChange=${(e) => setAlarm(e.target.checked)} /><span>Obergrenze am WLANThermo mitändern</span></label>`}
    <button class="btn" type="button" disabled=${busy} onClick=${save}>${busy ? 'Wird gespeichert …' : 'Speichern'}</button>
  </${Sheet}>`;
}

export function EditChannel({ channel, sensors, unit, busyCook, remote, onClose }) {
  const [f, setF] = useState({ name: channel.name, min: channel.min, max: channel.max, alarm: channel.alarm, color: channel.color.toLowerCase(), typ: channel.typ });
  const [pit, setPit] = useState(Boolean(channel.pit));
  const [notify, setNotify] = useState(channel.pit?.notify ?? true);
  const set = (k, v) => setF((o) => ({ ...o, [k]: v }));
  const [busy, run] = useBusy();
  const togglePit = (on) => {
    setPit(on);
    // Werkseinstellung (10 bis 35°) passt für keinen Garraum: sinnvollen Bereich vorschlagen.
    if (on && !channel.pit && f.max <= toUnit(60, unit)) setF((o) => ({ ...o, min: toUnit(100, unit), max: toUnit(130, unit) }));
    if (!on && [...f.name].length > 10) set('name', channel.deviceName);
  };
  const name = f.name.trim();
  const orig = { ...channel, name: channel.deviceName, color: channel.color.toLowerCase(), min: channel.deviceMin, max: channel.deviceMax };
  // Aus der Ferne ist das Gerät nicht einstellbar, dann bleibt alles in der App.
  const device = remote ? {} : Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== 'name' && v !== orig[k]));
  // Das Gerät kann nur 10 einfache Zeichen, längere Garraum-Namen bleiben in der App.
  const fits = name && [...name].length <= 10 && /^[\x20-\xff]*$/.test(name);
  if (!remote && name !== orig.name && (fits || !pit)) device.name = name;
  const app = pit ? !channel.pit || name !== channel.name || notify !== channel.pit.notify || (remote ? f.min !== channel.min || f.max !== channel.max : channel.pit.local) : Boolean(channel.pit);
  const save = () => run(async () => {
    if (Object.keys(device).length) await command(`/channels/${channel.number}`, device, 'Fühler gespeichert');
    if (app) await api('PUT', `/pits/${channel.number}`, pit ? { pit, name, notify, limits: remote ? { min: f.min, max: f.max } : null } : { pit });
    if (!Object.keys(device).length) toast('Fühler gespeichert');
    onClose();
  });
  const flag = (bit) => (e) => set('alarm', e.target.checked ? f.alarm | bit : f.alarm & ~bit);
  return html`<${Sheet} title=${`Kanal ${channel.number} einstellen`} onClose=${onClose}>
    <label class="check"><input type="checkbox" checked=${pit} disabled=${busyCook} onChange=${(e) => togglePit(e.target.checked)} />
      <span>Misst den Garraum<small>${busyCook ? 'Geht erst, wenn der Garvorgang auf diesem Fühler beendet ist.' : 'Steht dann oben auf der Startseite. Du kannst mehrere Garraumfühler haben.'}</small></span></label>
    ${remote && html`<p class="hint">Die App erreicht das WLANThermo gerade nicht direkt. ${pit ? 'Name, Min und Max gelten deshalb nur in der App. Zu Hause kannst du sie mit „Speichern“ ans Gerät übertragen.' : 'Name, Grenzen und Alarm dieses Fühlers lassen sich nur ändern, wenn die App das Gerät direkt erreicht.'}</p>`}
    ${(!remote || pit) && html`<label class="field">${pit ? 'Name, frei wählbar' : 'Name, höchstens 10 Zeichen'}<input value=${f.name} maxlength=${pit ? 30 : 10} placeholder=${pit ? 'z. B. Smoker links oben' : ''} onInput=${(e) => set('name', e.target.value)} /></label>
    ${!remote && pit && name && !fits && html`<p class="hint">Am WLANThermo selbst bleibt „${channel.deviceName}“ stehen, dort passen nur 10 einfache Zeichen.</p>`}
    <h3>${pit ? 'Max' : 'Obergrenze'}</h3>
    <${Stepper} label=${pit ? 'Max' : 'Obergrenze'} value=${f.max} min=${-30} max=${500} onChange=${(v) => set('max', v)} />
    <h3>${pit ? 'Min' : 'Untergrenze'}</h3>
    <${Stepper} label=${pit ? 'Min' : 'Untergrenze'} value=${f.min} min=${-30} max=${500} onChange=${(v) => set('min', v)} />
    <h3>Meldung beim Verlassen der Grenzen</h3>`}
    ${pit && html`<label class="check"><input type="checkbox" checked=${notify} onChange=${(e) => setNotify(e.target.checked)} />
      <span>In dieser App<small>Erst nach dem Anheizen und wenn es länger als eine Minute dauert.</small></span></label>`}
    ${!remote && html`<label class="check"><input type="checkbox" checked=${Boolean(f.alarm & 1)} onChange=${flag(1)} /><span>Push über das WLANThermo</span></label>
    <label class="check"><input type="checkbox" checked=${Boolean(f.alarm & 2)} onChange=${flag(2)} /><span>Summer am Gerät</span></label>
    ${pit && f.alarm > 0 && html`<p class="hint">Push und Summer melden sich auch schon beim Anheizen, solange es kälter als Min ist.</p>`}
    ${!channel.fixed && sensors.length > 0 && html`<label class="field">Fühlertyp<select value=${f.typ} onChange=${(e) => set('typ', Number(e.target.value))}>
      ${sensors.filter((s) => !s.fixed).map((s) => html`<option key=${s.type} value=${s.type}>${s.name}</option>`)}</select></label>`}
    <label class="field field-color">Farbe<input type="color" value=${f.color} onInput=${(e) => set('color', e.target.value)} /></label>`}
    <button class="btn" type="button" disabled=${busy || !name || (!app && !Object.keys(device).length)} onClick=${save}>${busy ? 'Wird gesendet …' : 'Speichern'}</button>
  </${Sheet}>`;
}

// ---------- Hinweise ----------
const TYPES = [
  ['before', 'Vor dem Fertigwerden', (a) => `${a.value} Min vorher`],
  ['core', 'Kern erreicht', (a) => `Kern ab ${deg(a.value)}`],
  ['ambientAbove', 'Garraum zu heiß', (a) => `Garraum über ${deg(a.value)}`],
  ['ambientBelow', 'Garraum zu kalt', (a) => `Garraum unter ${deg(a.value)}`],
  ['every', 'Regelmäßig erinnern', (a) => `Alle ${a.value} Min`],
  ['after', 'Einmal nach Zeit', (a) => `${a.value} Min nach dem Start`],
];
export const alertText = (a) => TYPES.find(([t]) => t === a.type)?.[2](a) ?? '';

export function AddAlert({ cook, unit, onClose }) {
  const amb = cook.ambient?.temp;
  const DEFAULTS = {
    before: 10, core: Math.round((cook.target + (cook.startTemp ?? 0)) / 2), every: 30,
    after: Math.ceil(((cook.now - cook.start) / 60_000 + 30) / 5) * 5,
    ambientAbove: amb ? Math.round(amb + toUnitDiff(20, unit)) : toUnit(130, unit), ambientBelow: amb ? Math.round(amb - toUnitDiff(15, unit)) : toUnit(90, unit),
  };
  const [type, setType] = useState('before');
  const [value, setValue] = useState(DEFAULTS.before);
  const [label, setLabel] = useState('');
  const [busy, run] = useBusy();
  const time = ['before', 'every', 'after'].includes(type);
  const save = () => run(async () => { await api('POST', `/cooks/${cook.id}/alerts`, { type, value, label }); toast('Hinweis hinzugefügt'); onClose(); });
  return html`<${Sheet} title="Hinweis hinzufügen" onClose=${onClose}>
    <div class="choices">${TYPES.map(([t, n]) => html`<button key=${t} type="button" aria-pressed=${t === type} onClick=${() => { setType(t); setValue(DEFAULTS[t]); }}>${n}</button>`)}</div>
    <h3>${time ? 'Zeit' : 'Temperatur'}</h3>
    <${Stepper} label="Wert" value=${value} min=${1} max=${time ? 720 : 400} unit=${time ? ' Min' : '°'} onChange=${setValue} />
    ${type.startsWith('ambient') && !cook.ambient && html`<p class="hint">Dieser Garvorgang hat keinen Garraumfühler, der Hinweis bliebe stumm.</p>`}
    <label class="field">Text, wenn du magst<input value=${label} maxlength="60" placeholder="z. B. Mit Apfelsaft einsprühen" onInput=${(e) => setLabel(e.target.value)} /></label>
    <button class="btn" type="button" disabled=${busy} onClick=${save}>Hinweis hinzufügen</button>
  </${Sheet}>`;
}

// ---------- Teilen ----------
export function ShareCook({ cook, onClose }) {
  const [token, setToken] = useState(cook.share ?? null);
  const [busy, run] = useBusy();
  const url = `${location.origin}/s/${token}`;
  const set = (on) => run(async () => { setToken((await api('POST', `/cooks/${cook.id}/share`, { on })).share); if (!on) toast('Link gilt nicht mehr'); });
  const send = async () => {
    try {
      if (navigator.share) await navigator.share({ title: cook.name, url });
      else { await navigator.clipboard.writeText(url); toast('Link kopiert'); }
    } catch (e) { if (e.name !== 'AbortError') toast('Bitte den Link markieren und von Hand kopieren', 'error'); }
  };
  return html`<${Sheet} title="Garvorgang teilen" onClose=${onClose}>
    <p>Gäste sehen Temperatur, Ziel und Restzeit live. Ändern können sie nichts, eine Anmeldung brauchen sie nicht.</p>
    ${token ? html`<label class="field">Link<textarea rows="3" readonly onFocus=${(e) => e.target.select()} value=${url}></textarea></label>
        <button class="btn" type="button" onClick=${send}>${navigator.share ? 'Link senden' : 'Link kopieren'}</button>
        <button class="btn btn-second" type="button" disabled=${busy} onClick=${() => set(false)}>Teilen beenden</button>`
      : html`<button class="btn" type="button" disabled=${busy} onClick=${() => set(true)}>Link erstellen</button>`}
    <p class="hint">Der Link funktioniert überall dort, wo diese App erreichbar ist. Läuft sie nur im Heimnetz, müssen Gäste in deinem WLAN sein.</p>
  </${Sheet}>`;
}

// ---------- Nochmal garen ----------
export function RepeatCook({ state, cook, onClose }) {
  const [channel, setChannel] = useState(null);
  if (channel) return html`<${StartCook} state=${state} channel=${channel} preset=${cook} onClose=${(done) => onClose(done, channel)} />`;
  const free = state.channels.filter((c) => c.temp !== null && !c.pit && !state.cooks.some((k) => k.channel === c.number) && !state.pitmasters.some((p) => p.typ === 'auto' && p.channel === c.number));
  return html`<${Sheet} title=${`${cook.name} nochmal garen`} onClose=${() => channel || onClose()}>
    <h3>In welchem Fühler steckt es?</h3>
    ${free.length ? html`<div class="choices">${free.map((c) => html`<button key=${c.number} type="button" onClick=${() => setChannel(c)}>${c.name} <b>${deg(c.temp)}</b></button>`)}</div>`
      : html`<p class="empty">Gerade ist kein freier Fühler gesteckt.</p>`}
  </${Sheet}>`;
}
