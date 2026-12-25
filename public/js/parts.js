import { html, useEffect, useRef, useState } from '../vendor/preact.js';
import { clock, day, deg, duration, meatColor } from './lib.js';

const R = 90, A0 = 220, SWEEP = 280; // Öffnung unten
const pt = (a, r = R) => [100 + r * Math.sin((a * Math.PI) / 180), 100 - r * Math.cos((a * Math.PI) / 180)];
const arc = (f, from = 0) => {
  const [x1, y1] = pt(A0 + SWEEP * from), [x2, y2] = pt(A0 + SWEEP * f);
  return `M${x1} ${y1}A${R} ${R} 0 ${SWEEP * (f - from) > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};
/** Lage auf der Garraum-Skala: Min liegt bei einem Viertel, Max bei drei Vierteln. */
const place = (c) => Math.min(0.99, Math.max(0.01, 0.25 + (0.5 * (c.temp - c.min)) / (c.max - c.min || 1)));
export const pitState = (c) => (c.temp === null ? 'none' : c.temp > c.max ? 'hot' : c.temp < c.min ? 'cold' : 'in');
export const PIT_TEXT = { none: 'Kein Fühler gesteckt', hot: 'Zu heiß', cold: 'Zu kalt', in: 'Im Bereich' };

/** Temperaturring. Der Kreis innen zeigt die Anschnittfarbe beim aktuellen Garpunkt. */
export function Dial({ temp, target, pull, start, ambient, tone, done, unit, large }) {
  const from = Math.min(start ?? 0, temp ?? 0);
  const f = temp === null || !target ? 0 : done || temp >= target ? 1 : Math.min(1, Math.max(0, (temp - from) / (target - from || 1)));
  const mark = pull && pull < target ? A0 + SWEEP * Math.min(1, Math.max(0, (pull - from) / (target - from || 1))) : null;
  const core = temp === null ? null : meatColor(tone, unit === 'F' ? (temp - 32) / 1.8 : temp);
  const label = `Kern ${deg(temp, 1)}${target ? `, Ziel ${deg(target)}` : ''}${ambient !== undefined && ambient !== null ? `, Garraum ${deg(ambient)}` : ''}`;
  return html`<div class=${`dial ${large ? 'dial-l' : ''} ${done ? 'is-done' : ''}`} role="img" aria-label=${label}>
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r="78" class="dial-disc" style=${core ? { fill: core } : null} />
      <path d=${arc(1)} class="dial-track" />
      ${f > 0.004 && html`<path d=${arc(f)} class="dial-fill" />`}
      ${mark !== null && html`<line class="dial-mark" x1=${pt(mark, 83)[0]} y1=${pt(mark, 83)[1]} x2=${pt(mark, 98)[0]} y2=${pt(mark, 98)[1]} />`}
    </svg>
    <div class=${`dial-text ${core ? 'on-meat' : ''}`} aria-hidden="true">
      <span class=${`dial-temp ${temp >= 99.95 ? 'three' : ''}`}>${temp === null ? '–' : temp.toFixed(large ? 1 : 0).replace('.', ',')}${temp !== null && html`<i>°</i>`}</span>
      ${large && target && html`<span class="dial-pair">
        <span><b>${deg(target)}</b>Ziel</span>
        ${ambient !== null && ambient !== undefined && html`<span><b>${deg(ambient)}</b>Garraum</span>`}
      </span>`}
    </div>
  </div>`;
}

/** Freier Kanal: leerer Ring in der Kanalfarbe mit der Kanalnummer. */
export const Slot = ({ number, color }) => html`<svg class="slot-ring" viewBox="0 0 200 200" role="img" aria-label=${`Kanal ${number}`}>
  <path d=${arc(1)} style=${{ stroke: color }} /><text x="100" y="104" aria-hidden="true">${number}</text></svg>`;

/** Garraum-Ring: grüner Bereich zwischen Min und Max, Zeiger auf der aktuellen Temperatur. */
export function PitDial({ c }) {
  const a = c.temp === null ? null : A0 + SWEEP * place(c);
  return html`<div class="dial dial-l" role="img" aria-label=${`${c.name} ${deg(c.temp, 1)}, Min ${deg(c.min)}, Max ${deg(c.max)}`}>
    <svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="78" class="dial-disc" />
      <path d=${arc(1)} class="dial-track" /><path d=${arc(0.75, 0.25)} class="dial-band" />
      ${a !== null && html`<line class=${`dial-needle pit-${pitState(c)}`} x1=${pt(a, 80)[0]} y1=${pt(a, 80)[1]} x2=${pt(a, 98)[0]} y2=${pt(a, 98)[1]} />`}</svg>
    <div class="dial-text" aria-hidden="true"><span class=${`dial-temp ${c.temp >= 99.95 ? 'three' : ''}`}>${c.temp === null ? '–' : c.temp.toFixed(1).replace('.', ',')}${c.temp !== null && html`<i>°</i>`}</span>
      <span class="dial-pair"><span><b>${deg(c.min)}</b>Min</span><span><b>${deg(c.max)}</b>Max</span></span></div>
  </div>`;
}

export const PitBar = ({ c }) => html`<span class="pitbar" aria-hidden="true"><i class="band"></i><i class=${`pos pit-${pitState(c)}`} style=${{ left: `${place(c) * 100}%` }}></i></span>`;

export function Sheet({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return html`<dialog ref=${ref} class="sheet" aria-label=${title} onClose=${onClose}
    onClick=${(e) => e.target === ref.current && ref.current.close()}>
    <div class="sheet-in">
      <header class="sheet-head"><h2>${title}</h2>
        <button class="btn-quiet" type="button" onClick=${() => ref.current.close()}>Schließen</button></header>
      ${children}
    </div>
  </dialog>`;
}

export function Segments({ label, value, options, onChange }) {
  return html`<div class="segments" role="radiogroup" aria-label=${label}>
    ${options.map(([v, text, disabled]) => html`<button key=${v} type="button" role="radio" aria-checked=${v === value} disabled=${disabled} onClick=${() => onChange(v)}>${text}</button>`)}
  </div>`;
}

export function Stepper({ label, value, min, max, onChange, unit = '°', steps = [1, 5] }) {
  const set = (v) => onChange(Math.min(max, Math.max(min, Math.round(v * 10) / 10)));
  const [s, l] = steps;
  return html`<div class="stepper" role="group" aria-label=${label}>
    <button type="button" aria-label=${`${label} ${l} weniger`} onClick=${() => set(value - l)}>−${l}</button>
    <button type="button" aria-label=${`${label} ${s} weniger`} onClick=${() => set(value - s)}>−${s}</button>
    <label><input type="number" inputmode="decimal" aria-label=${label} value=${value} min=${min} max=${max}
      onChange=${(e) => { const v = e.target.valueAsNumber; if (Number.isFinite(v)) set(v); e.target.value = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : value; }} /><span class=${unit === '°' ? '' : 'stepper-word'}>${unit.trim()}</span></label>
    <button type="button" aria-label=${`${label} ${s} mehr`} onClick=${() => set(value + s)}>+${s}</button>
    <button type="button" aria-label=${`${label} ${l} mehr`} onClick=${() => set(value + l)}>+${l}</button>
  </div>`;
}

/** Akkustand als Batterie: Füllung nach Ladung, beim Laden grün mit Blitz. */
export function Battery({ soc, charging }) {
  const v = Math.min(100, Math.max(0, Math.round(soc)));
  const label = `Akku ${v} %${charging ? ', wird geladen' : v <= 20 ? ', bald leer' : ''}`;
  return html`<span class=${`battery ${charging ? 'is-charging' : v <= 20 ? 'is-low' : ''}`} role="img" aria-label=${label} title=${label}>
    <span class="battery-case" aria-hidden="true"><i style=${{ width: `${v}%` }}></i>
      <span>${charging && html`<svg viewBox="0 0 10 16"><path d="M6 0 0 9h4l-1 7 7-10H5.5z" /></svg>`}${v} %</span></span></span>`;
}

const OFF_ICON = html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v8M7.200 6.200a8 8 0 1 0 9.600 0" /></svg>`;
export const OfflinePill = () => html`<span class="off-pill" role="status">${OFF_ICON}Offline</span>`;

/** Hinweis in der Kopfzeile: Das Gerät ist nur über die eigene Cloud verbunden. */
export const CloudPill = () => html`<a class="cloud-pill" href="#/geraet" aria-label="Verbunden über die eigene Cloud, Gerät nicht steuerbar">
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18.500h10a4.200 4.200 0 0 0 .600-8.350A6 6 0 0 0 6.100 9.600 4.500 4.500 0 0 0 7 18.500z" /></svg>Cloud</a>`;

const CAUSES = {
  off: ['WLANThermo ist aus oder offline', 'Es ist ausgeschaltet oder hat keine WLAN-Verbindung. Sobald es sich meldet, geht es hier von selbst weiter.'],
  battery: ['Akku vermutlich leer', 'Schließ das WLANThermo ans Ladekabel an. Sobald es sich meldet, geht es hier von selbst weiter.'],
  broker: ['MQTT-Broker nicht erreichbar', 'Die App erreicht den Broker nicht. Ob das WLANThermo läuft, ist deshalb unbekannt.'],
  setup: ['Noch kein WLANThermo eingerichtet', 'Trage WLANTHERMO_URL oder MQTT_URL in der .env ein.'],
};
/** Statt alter Temperaturen: Zustand, zuletzt gesehen und eine Schaltfläche zum Prüfen. */
export function OfflineCard({ presence, now, onCheck }) {
  const [title, text] = CAUSES[presence.cause] ?? CAUSES.off;
  const [busy, setBusy] = useState(false);
  const check = async () => { setBusy(true); try { await onCheck(); } finally { setBusy(false); } };
  return html`<section class="offline"><span class="offline-sign">${OFF_ICON}</span><h2>${title}</h2><p>${text}</p>
    ${presence.since && html`<p class="offline-seen">Zuletzt gesehen ${now - presence.since > 72_000_000 ? `${day(presence.since)}, ` : ''}${clock(presence.since)}, vor ${duration(now - presence.since)}${presence.soc !== null ? `, Akku ${presence.soc} %` : ''}</p>`}
    ${presence.cause !== 'setup' && html`<button class="btn btn-second" type="button" disabled=${busy} onClick=${check}>${busy ? 'Wird geprüft …' : 'Jetzt prüfen'}</button>`}
  </section>`;
}

const PATHS = {
  grill: 'M12 3v9M12 12l5-4M5.6 18.4a9 9 0 1 1 12.8 0',
  pit: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5',
  gargut: 'M14.5 4.5c3.6 0 6 2.4 6 5.8 0 4.6-4.4 9.2-9.6 9.2-4 0-7.4-2-7.4-4.8 0-2.3 2.2-2.9 3.8-4 2-1.400 2.700-6.200 7.200-6.200zM15.500 8.200a1.900 1.900 0 1 0 0 3.800 1.900 1.900 0 0 0 0-3.800z',
  verlauf: 'M4 4v16h16M7.5 15l4-5 3 2.5L20 6',
  geraet: 'M7 3h10v18H7zM10 7h4M10 11h4M11.5 17.5h1',
};
export const Icon = ({ name }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
