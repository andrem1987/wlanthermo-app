import { randomBytes, randomUUID } from 'node:crypto';
import { estimate } from './estimate.js';
import { Pits } from './pits.js';
import { schemeOf } from '../public/js/probe-guess.js';
import { Presets } from './presets.js';
import { InputError } from './protocol.js';

const KEEP = 3 * 3_600_000;
const MIN = 60_000;
const MAX_ALERTS = 8;
const EVENT_KEEP = 30 * MIN;
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const grad = (v) => `${Math.round(v * 10) / 10}°`.replace('.', ',');

/** Temperatur, bei der das Fleisch vom Grill soll. Der Rest kommt beim Ruhen durch Nachgaren. */
export const pullTemp = (c) => c.target - (c.carry ?? 0);

/**
 * cook  gart auf dem Grill          pull   jetzt vom Grill nehmen
 * rest  ruht, Kern steigt noch      short  ruht, erreicht das Ziel aber nicht
 * ready Ziel erreicht
 */
export function phaseOf(c) {
  if (c.reachedAt) return 'ready';
  if (c.restAt) return c.shortAt ? 'short' : 'rest';
  return c.pullAt ? 'pull' : 'cook';
}

const ALERT_TYPES = {
  core: { range: [1, 400], text: (a) => `Kern hat ${grad(a.value)} erreicht` },
  ambientAbove: { range: [1, 500], text: (a) => `Garraum über ${grad(a.value)}` },
  ambientBelow: { range: [1, 500], text: (a) => `Garraum unter ${grad(a.value)}` },
  before: { range: [1, 600], text: (a) => `In etwa ${a.value} Min so weit` },
  after: { range: [1, 2880], text: (a) => `${a.value} Min seit dem Start` },
  every: { range: [1, 720], text: (a) => `Erinnerung alle ${a.value} Min` },
};

function buildAlert(b) {
  const type = ALERT_TYPES[b?.type];
  if (!Object.hasOwn(ALERT_TYPES, String(b?.type))) throw new InputError('Unbekannter Hinweis');
  const value = Number(b.value);
  const [lo, hi] = type.range;
  if (!Number.isFinite(value) || value < lo || value > hi) throw new InputError(`Hinweis: Wert muss zwischen ${lo} und ${hi} liegen`);
  return { id: randomUUID(), type: b.type, value, label: text(b.label, 60), armed: false, firedAt: null };
}

/** Garvorgänge mit Phasen, Hinweisen und Kurzzeitpuffer für die Restzeit. */
export class Cooks {
  constructor(store, device, pits = new Pits(store), presets = new Presets(store)) {
    this.presets = presets;
    this.pits = pits;
    this.store = store;
    this.device = device;
    this.buffer = new Map();
    this.events = [];
  }

  get all() { return this.store.data.cooks; }
  get active() { return this.all.filter((c) => !c.end); }

  seed(history) {
    for (const [key, values] of Object.entries(history.series)) {
      if (!/^t\d+$/.test(key)) continue;
      this.buffer.set(Number(key.slice(1)), history.time.map((t, i) => [t, values[i]]).filter((p) => p[1] !== null));
    }
  }

  #emit({ id = null, channel }, kind, message, now) {
    this.events = [...this.events.filter((e) => e.at > now - EVENT_KEEP), { id: randomUUID(), at: now, kind, cookId: id, channel, text: message }];
  }

  onData(data, now = Date.now()) {
    let dirty = false;
    for (const c of data.channels) {
      if (c.temp === null) continue;
      const buf = this.buffer.get(c.number) ?? this.buffer.set(c.number, []).get(c.number);
      if (!buf.length || now - buf[buf.length - 1][0] >= 5000) buf.push([now, c.temp]);
      while (buf.length && buf[0][0] < now - KEEP) buf.shift();
      const cook = this.active.find((k) => k.channel === c.number);
      if (cook) dirty = this.#advance(cook, c.temp, now) || dirty;
    }
    dirty = this.#alerts(now, true) || dirty;
    for (const e of this.pits.check(data.channels, now)) this.#emit({ channel: e.channel }, 'pit', e.text, now);
    if (dirty) this.store.save();
  }

  /**
   * Meldet einen Ausfall nur, wenn gerade etwas gart: Wer nach dem Grillen ausschaltet, will nichts hören.
   * Kurze Aussetzer unter zwei Minuten bleiben still.
   */
  watchPresence(presence, now = Date.now()) {
    if (presence.state === 'online') {
      if (!this.outage) return false;
      const min = Math.max(1, Math.round((now - this.outage) / MIN));
      this.outage = null;
      this.events = this.events.filter((e) => e.kind !== 'offline');
      this.#emit({ channel: null }, 'alert', `WLANThermo ist wieder da, es fehlen etwa ${min} Min Messwerte`, now);
      return true;
    }
    if (presence.state !== 'offline' || this.outage || !this.active.length || !presence.since || now - presence.since < 2 * MIN) return false;
    this.outage = presence.since;
    const n = this.active.length;
    this.#emit({ channel: null }, 'offline', `WLANThermo ist offline, ${n === 1 ? `${this.active[0].name} wird` : `${n} Garvorgänge werden`} nicht mehr überwacht`, now);
    return true;
  }

  /** Zeitgesteuertes auch dann prüfen, wenn gerade keine Messwerte kommen. true = etwas ist passiert. */
  tick(now = Date.now()) {
    const dirty = this.#alerts(now, false);
    if (dirty) this.store.save();
    return dirty;
  }

  #advance(cook, temp, now) {
    const before = JSON.stringify([cook.startTemp, cook.peak, cook.pullAt, cook.reachedAt, cook.shortAt]);
    cook.startTemp ??= temp;
    cook.peak = Math.max(cook.peak ?? temp, temp);
    if (!cook.reachedAt && temp >= cook.target) {
      cook.reachedAt = now;
      cook.shortAt = null;
      this.#emit(cook, 'ready', `${cook.name} ist fertig: ${grad(cook.target)} erreicht`, now);
    } else if (!cook.reachedAt && !cook.restAt && !cook.pullAt && temp >= pullTemp(cook)) {
      cook.pullAt = now;
      this.#emit(cook, 'pull', `${cook.name} vom Grill nehmen und ruhen lassen`, now);
    } else if (cook.restAt && !cook.reachedAt && !cook.shortAt && temp <= cook.peak - 1) {
      // Kern fällt wieder, ohne dass das Ziel erreicht wurde.
      cook.shortAt = now;
      this.#emit(cook, 'short', `${cook.name} hat beim Ruhen nur ${grad(cook.peak)} erreicht, Ziel ${grad(cook.target)}`, now);
    }
    return before !== JSON.stringify([cook.startTemp, cook.peak, cook.pullAt, cook.reachedAt, cook.shortAt]);
  }

  #alerts(now, fresh) {
    let dirty = false;
    for (const cook of this.active) {
      if (cook.restAt && cook.restMin && !cook.restDoneAt && now >= cook.restAt + cook.restMin * MIN) {
        cook.restDoneAt = now;
        this.#emit(cook, 'alert', `${cook.name}: ${cook.restMin} Min Ruhezeit vorbei`, now);
        dirty = true;
      }
      const core = this.#temp(cook.channel);
      const amb = this.ambientChannel(cook)?.temp ?? null;
      for (const a of cook.alerts ?? []) {
        const fire = () => {
          a.firedAt = now;
          this.#emit(cook, 'alert', `${cook.name}: ${a.label || ALERT_TYPES[a.type].text(a)}`, now);
          dirty = true;
        };
        if (a.type === 'after') {
          if (!a.firedAt && now >= cook.start + a.value * MIN) fire();
        } else if (a.type === 'every') {
          const n = Math.floor((now - cook.start) / (a.value * MIN));
          if (n > Math.floor(((a.firedAt ?? cook.start) - cook.start) / (a.value * MIN))) fire();
        } else if (!fresh) {
          continue;
        } else if (a.type === 'before') {
          if (a.firedAt || phaseOf(cook) !== 'cook') continue;
          const eta = this.#eta(cook, now);
          if (eta.state === 'ok' && eta.minutes <= a.value) fire();
        } else {
          // Grenzwerte: erst scharf, wenn der Wert auf der unkritischen Seite war (kalter Grill beim Anheizen).
          const v = a.type === 'core' ? core : amb;
          if (v === null || (cook.restAt && a.type !== 'core')) continue;
          const hit = a.type === 'ambientBelow' ? v <= a.value : v >= a.value;
          const clear = a.type === 'ambientBelow' ? v >= a.value + 3 : v <= a.value - (a.type === 'core' ? 0.1 : 3);
          if (hit && a.armed) { a.armed = false; fire(); }
          else if (clear && !a.armed && !(a.type === 'core' && a.firedAt)) { a.armed = true; dirty = true; }
        }
      }
    }
    return dirty;
  }

  #temp(number) { return this.device.data?.channels.find((x) => x.number === number)?.temp ?? null; }

  /** Garraumtemperatur eines Vorgangs: gewählter Kanal (0 = keiner), sonst erster Garraumfühler, sonst der des Pitmasters. */
  ambientChannel(cook) {
    const d = this.device.data;
    const n = cook.ambientChannel ?? d?.channels.find((c) => this.pits.has(c.number) && c.temp !== null)?.number ?? d?.pitmasters[0]?.channel;
    return n === cook.channel ? null : d?.channels.find((c) => c.number === n && c.temp !== null) ?? null;
  }

  #eta(cook, now) {
    if (!this.device.online) return { state: 'offline' };
    const current = this.#temp(cook.channel);
    if (current === null) return { state: 'none' };
    return estimate(this.buffer.get(cook.channel) ?? [], pullTemp(cook), this.ambientChannel(cook)?.temp ?? null, { now, current, unit: this.device.data.system.unit });
  }

  viewOf(c, now = Date.now()) {
    const amb = this.ambientChannel(c);
    return {
      ...c,
      carry: c.carry ?? 0,
      alerts: c.alerts ?? [],
      pull: pullTemp(c),
      phase: phaseOf(c),
      tone: c.tone ?? this.presets.toneOf(c.meat),
      // Vor 1.8 gestartete Garvorgänge haben noch kein Schema: aus Gargut oder Name ableiten.
      probe: schemeOf(c.probe ? c : this.presets.cutOf(c.meat, c.name) ?? { name: c.name }, c.meat),
      ambient: amb ? { number: amb.number, name: this.pits.nameOf(amb), temp: amb.temp } : null,
      eta: this.#eta(c, now),
    };
  }

  view() { return this.active.map((c) => this.viewOf(c)); }

  recentEvents(now = Date.now()) { return this.events.filter((e) => e.at > now - EVENT_KEEP); }

  get(id) {
    const c = this.all.find((x) => x.id === id);
    if (!c) throw new InputError('Garvorgang nicht gefunden', 404);
    return c;
  }

  #running(id) {
    const c = this.get(id);
    if (c.end) throw new InputError('Dieser Garvorgang ist schon beendet', 409);
    return c;
  }

  #number(v, lo, hi, label) {
    const t = Number(v);
    if (v === null || v === '' || !Number.isFinite(t) || t < lo || t > hi) throw new InputError(`${label}: Wert zwischen ${lo} und ${hi} angeben`);
    return t;
  }

  async create(b) {
    const channel = this.device.data?.channels.find((c) => c.number === Number(b.channel));
    if (!channel) throw new InputError('Kanal nicht vorhanden');
    if (this.pits.has(channel.number)) throw new InputError('Dieser Kanal misst den Garraum', 409);
    if (this.active.some((c) => c.channel === channel.number)) throw new InputError('Auf diesem Fühler läuft schon ein Garvorgang', 409);
    const alerts = Array.isArray(b.alerts) ? b.alerts : [];
    if (alerts.length > MAX_ALERTS) throw new InputError(`Höchstens ${MAX_ALERTS} Hinweise je Garvorgang`);
    const cook = {
      id: randomUUID(),
      name: text(b.name, 60) || channel.name,
      meat: text(b.meat, 40),
      tone: this.presets.toneOf(text(b.meat, 40)),
      icon: /^[a-z-]{1,30}$/.test(b.icon ?? '') ? b.icon : this.presets.iconOf(text(b.meat, 40), text(b.name, 60)),
      probe: /^[a-z-]{1,30}$/.test(b.probe ?? '') ? b.probe : '',
      doneness: text(b.doneness, 40),
      channel: channel.number,
      ambientChannel: b.ambientChannel === undefined || b.ambientChannel === null ? null : Number(b.ambientChannel) || 0,
      target: this.#number(b.target, 1, 400, 'Zieltemperatur'),
      carry: this.#number(b.carry ?? 0, 0, 20, 'Nachgaren'),
      restMin: this.#number(b.restMin ?? 0, 0, 480, 'Ruhezeit'),
      alerts: alerts.map(buildAlert),
      unit: this.device.data.system.unit,
      start: Date.now(),
      end: null,
      startTemp: channel.temp,
      peak: channel.temp,
      pullAt: null, restAt: null, restDoneAt: null, shortAt: null, reachedAt: null,
      share: null,
      note: '',
    };
    this.all.unshift(cook);
    await this.store.save();
    return cook;
  }

  async update(id, b) {
    const c = this.get(id);
    if (b.target !== undefined || b.carry !== undefined) {
      const target = b.target === undefined ? c.target : this.#number(b.target, 1, 400, 'Zieltemperatur');
      const carry = b.carry === undefined ? c.carry ?? 0 : this.#number(b.carry, 0, 20, 'Nachgaren');
      Object.assign(c, { target, carry, reachedAt: null, pullAt: null, shortAt: null });
    }
    if (b.restMin !== undefined) Object.assign(c, { restMin: this.#number(b.restMin, 0, 480, 'Ruhezeit'), restDoneAt: null });
    if (b.ambientChannel !== undefined) c.ambientChannel = Number(b.ambientChannel) || 0;
    if (b.name !== undefined) c.name = text(b.name, 60) || c.name;
    if (b.doneness !== undefined) c.doneness = text(b.doneness, 40);
    if (b.note !== undefined) c.note = text(b.note, 2000);
    if (b.end === true && !c.end) c.end = Date.now();
    await this.store.save();
    return c;
  }

  /** Fleisch liegt neben dem Grill. */
  async rest(id) {
    const c = this.#running(id);
    if (!c.restAt) Object.assign(c, { restAt: Date.now(), restDoneAt: null, shortAt: null, peak: this.#temp(c.channel) ?? c.peak });
    await this.store.save();
    return c;
  }

  /** Zurück auf den Grill, jetzt ohne Nachgaren bis zum Ziel. */
  async resume(id) {
    const c = this.#running(id);
    Object.assign(c, { restAt: null, restDoneAt: null, shortAt: null, pullAt: null, carry: 0 });
    await this.store.save();
    return c;
  }

  async addAlert(id, b) {
    const c = this.#running(id);
    c.alerts ??= [];
    if (c.alerts.length >= MAX_ALERTS) throw new InputError(`Höchstens ${MAX_ALERTS} Hinweise je Garvorgang`);
    const a = buildAlert(b);
    // Sonst würde eine Erinnerung alle X Minuten beim Anlegen sofort die vergangene Zeit nachholen.
    if (a.type === 'every') a.firedAt = Date.now();
    if (a.type === 'after' && Date.now() >= c.start + a.value * MIN) throw new InputError('Dieser Zeitpunkt ist schon vorbei');
    c.alerts.push(a);
    await this.store.save();
    return a;
  }

  async removeAlert(id, alertId) {
    const c = this.get(id);
    c.alerts = (c.alerts ?? []).filter((a) => a.id !== alertId);
    await this.store.save();
  }

  async share(id, on) {
    const c = this.get(id);
    c.share = on ? c.share ?? randomBytes(16).toString('hex') : null;
    await this.store.save();
    return { share: c.share };
  }

  /** Was Gäste über den geteilten Link sehen, bewusst knapp und ohne Kennungen. */
  shared(token) {
    const c = /^[0-9a-f]{32}$/.test(token) ? this.all.find((x) => x.share === token) : null;
    if (!c) throw new InputError('Dieser Link gilt nicht mehr', 404);
    const v = this.viewOf(c);
    return {
      name: c.name, meat: c.meat, tone: v.tone, doneness: c.doneness, unit: c.unit, target: c.target, pull: v.pull, startTemp: c.startTemp,
      start: c.start, end: c.end, phase: v.phase, reachedAt: c.reachedAt, restAt: c.restAt, restMin: c.restMin ?? 0, peak: c.peak ?? null,
      temp: c.end ? null : this.#temp(c.channel), ambient: c.end || !v.ambient ? null : { temp: v.ambient.temp }, eta: c.end ? { state: 'none' } : v.eta,
      now: Date.now(), online: this.device.online,
    };
  }

  async remove(id) {
    const gone = this.get(id);
    this.store.data.cooks = this.all.filter((c) => c !== gone);
    await this.store.save();
  }
}
