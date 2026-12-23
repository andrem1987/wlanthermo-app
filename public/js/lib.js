import { useEffect, useState } from '../vendor/preact.js';

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'x-wlanthermo-app': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Der Server der App ist nicht erreichbar');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Fehler ${res.status}`);
  return data;
}

// ---- Meldungen ----
const toastSubs = new Set();
export const toast = (text, kind = 'ok') => toastSubs.forEach((f) => f({ text, kind, id: Math.random() }));
export function useToast() {
  const [t, set] = useState(null);
  useEffect(() => { toastSubs.add(set); return () => toastSubs.delete(set); }, []);
  useEffect(() => {
    if (!t) return undefined;
    const h = setTimeout(() => set(null), t.kind === 'error' ? 7000 : 3000);
    return () => clearTimeout(h);
  }, [t]);
  return [t, () => set(null)];
}

/** Steuerbefehl senden und das Ergebnis der Rückprüfung melden. */
export async function command(path, body, done) {
  const r = await api('POST', path, body);
  if (r.confirmed) toast(done);
  else toast('Gesendet, aber das WLANThermo hat die Änderung noch nicht bestätigt', 'error');
  return r;
}

/** Zählt jede Minute und beim Herunterziehen hoch, damit Verläufe neu geladen werden. */
export function useTick() {
  const [tick, set] = useState(0);
  useEffect(() => {
    const up = () => set((x) => x + 1);
    const t = setInterval(up, 60_000);
    addEventListener('app-refresh', up);
    return () => { clearInterval(t); removeEventListener('app-refresh', up); };
  }, []);
  return tick;
}

export function useBusy() {
  const [busy, set] = useState(false);
  const run = async (fn) => {
    set(true);
    try { return await fn(); } catch (e) { toast(e.message, 'error'); return undefined; } finally { set(false); }
  };
  return [busy, run];
}

// ---- Zahlen und Zeiten ----
export const deg = (v, digits = 0) => (v === null || v === undefined ? '–' : `${v.toFixed(digits).replace('.', ',')}°`);
export const clock = (ms) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const day = (ms) => new Date(ms).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
export function duration(ms) {
  const m = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(m / 60);
  if (h >= 48) return `${Math.floor(h / 24)} T ${h % 24} Std`;
  return h ? `${h} Std ${m % 60} Min` : `${m} Min`;
}
/** Eingabe in Geräteeinheit zurück nach °C, so werden Gargüter gespeichert. */
export const fromUnit = (v, unit) => (unit === 'F' ? Math.round(((v - 32) / 1.8) * 100) / 100 : v);
export const fromUnitDiff = (d, unit) => (unit === 'F' ? Math.round((d / 1.8) * 100) / 100 : d);
/** Temperaturunterschied, z. B. Nachgaren, in die Geräteeinheit umrechnen. */
export const toUnitDiff = (d, unit) => (unit === 'F' ? Math.round(d * 1.8) : d);
export const toUnit = (c, unit) => (unit === 'F' ? Math.round(c * 1.8 + 32) : c);

export function etaText(cook) {
  const e = cook.eta;
  const rested = cook.restAt ? cook.now - cook.restAt : 0;
  const left = (cook.restMin ?? 0) * 60_000 - rested;
  if (cook.phase === 'ready') {
    if (cook.restAt && left > 0) return { main: 'Fertig gegart', sub: `ruht noch ${duration(Math.max(left, 60_000))}` };
    return { main: 'Fertig', sub: cook.restAt ? `hat ${duration(rested)} geruht` : `Ziel erreicht um ${clock(cook.reachedAt)}` };
  }
  if (cook.phase === 'pull') return { main: 'Vom Grill nehmen', sub: `Beim Ruhen steigt der Kern noch auf ${deg(cook.target)}` };
  if (cook.phase === 'rest') return { main: 'Ruht', sub: left > 0 ? `noch ${duration(Math.max(left, 60_000))}, bisher höchstens ${deg(cook.peak, 1)}` : `seit ${duration(rested)}, bisher höchstens ${deg(cook.peak, 1)}` };
  if (cook.phase === 'short') return { main: 'Ziel nicht erreicht', sub: `Kern kam nur auf ${deg(cook.peak, 1)}` };
  switch (e.state) {
    case 'ok': return { main: `noch ${duration(e.minutes * 60_000)}`, sub: `${cook.carry ? 'vom Grill' : 'fertig'} gegen ${clock(e.readyAt)}` };
    case 'measuring': return { main: 'Restzeit folgt', sub: 'braucht etwa 5 Minuten Messwerte' };
    case 'plateau': return { main: 'Plateau', sub: 'Temperatur steigt gerade kaum' };
    case 'falling': return { main: 'Kühlt ab', sub: 'Temperatur fällt' };
    case 'tooCold': return { main: 'Garraum zu kühl', sub: 'Ziel ist so nicht erreichbar' };
    case 'offline': return { main: 'Keine Messwerte', sub: 'WLANThermo ist offline' };
    default: return { main: 'Fühler fehlt', sub: 'keine Messwerte' };
  }
}

// ---- Farben ----
/** Kanalfarbe vom Gerät übernehmen, aber auf dem jeweiligen Grund lesbar halten. */
export function readable(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0;
  if (d) h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  l = document.documentElement.dataset.theme === 'light' ? Math.min(l, 0.4) : Math.max(l, 0.62);
  return `hsl(${Math.round(h)} ${Math.round(Math.min(s, 0.85) * 100)}% ${Math.round(l * 100)}%)`;
}

const STOPS = {
  red: [[0, 96, 24, 36], [48, 128, 32, 46], [54, 142, 52, 54], [60, 140, 74, 66], [68, 122, 78, 64], [80, 98, 64, 48], [96, 74, 46, 34]],
  pale: [[0, 134, 74, 78], [50, 142, 88, 82], [62, 146, 98, 80], [74, 136, 98, 70], [96, 100, 66, 42]],
};
/** Anschnittfarbe bei einer Kerntemperatur in °C. */
export function meatColor(tone, t) {
  const s = STOPS[tone];
  if (!s) return null;
  const x = Math.min(Math.max(t, s[0][0]), s[s.length - 1][0]);
  const i = Math.max(1, s.findIndex((p) => p[0] >= x));
  const [a, b] = [s[i - 1], s[i]];
  const f = (x - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)).join(' ')})`;
}

// ---- Ton ----
let audio;
export function unlockAudio() {
  audio ??= new (window.AudioContext ?? window.webkitAudioContext)();
  audio.resume();
}
export function chime() {
  navigator.vibrate?.([300, 120, 300, 120, 600]);
  if (!audio || audio.state !== 'running') return;
  for (let i = 0; i < 6; i++) {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.28;
    o.frequency.value = i % 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.26);
  }
}
