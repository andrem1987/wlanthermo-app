import { randomUUID } from 'node:crypto';
import { estimate } from './estimate.js';
import { InputError } from './protocol.js';

const KEEP = 3 * 3_600_000;
const text = (v, max) => String(v ?? '').trim().slice(0, max);

/** Garvorgänge samt Kurzzeitpuffer für die Restzeit. */
export class Cooks {
  constructor(store, device) {
    this.store = store;
    this.device = device;
    this.buffer = new Map();
  }

  get all() { return this.store.data.cooks; }
  get active() { return this.all.filter((c) => !c.end); }

  seed(history) {
    for (const [key, values] of Object.entries(history.series)) {
      if (!/^t\d+$/.test(key)) continue;
      this.buffer.set(Number(key.slice(1)), history.time.map((t, i) => [t, values[i]]).filter((p) => p[1] !== null));
    }
  }

  onData(data, now = Date.now()) {
    let dirty = false;
    for (const c of data.channels) {
      if (c.temp === null) continue;
      const buf = this.buffer.get(c.number) ?? this.buffer.set(c.number, []).get(c.number);
      if (!buf.length || now - buf[buf.length - 1][0] >= 5000) buf.push([now, c.temp]);
      while (buf.length && buf[0][0] < now - KEEP) buf.shift();
      const cook = this.active.find((k) => k.channel === c.number);
      if (cook) {
        if (cook.startTemp === null) { cook.startTemp = c.temp; dirty = true; }
        if (!cook.reachedAt && c.temp >= cook.target) { cook.reachedAt = now; dirty = true; }
      }
    }
    if (dirty) this.store.save();
  }

  /** Garraumtemperatur eines Vorgangs: gewählter Kanal, sonst der des ersten Pitmasters. */
  ambientChannel(cook) {
    const d = this.device.data;
    const n = cook.ambientChannel ?? d?.pitmasters[0]?.channel;
    return n === cook.channel ? null : d?.channels.find((c) => c.number === n && c.temp !== null) ?? null;
  }

  view() {
    const now = Date.now();
    return this.active.map((c) => {
      const amb = this.ambientChannel(c);
      const current = this.device.data?.channels.find((x) => x.number === c.channel)?.temp ?? null;
      const eta = current === null
        ? { state: 'none' }
        : estimate(this.buffer.get(c.channel) ?? [], c.target, amb?.temp ?? null, { now, current, unit: this.device.data.system.unit });
      return { ...c, ambient: amb ? { number: amb.number, name: amb.name, temp: amb.temp } : null, eta };
    });
  }

  get(id) {
    const c = this.all.find((x) => x.id === id);
    if (!c) throw new InputError('Garvorgang nicht gefunden', 404);
    return c;
  }

  #target(v) {
    const t = Number(v);
    if (!Number.isFinite(t) || t < 1 || t > 400) throw new InputError('Zieltemperatur: Wert zwischen 1 und 400 angeben');
    return t;
  }

  async create(b) {
    const channel = this.device.data?.channels.find((c) => c.number === Number(b.channel));
    if (!channel) throw new InputError('Kanal nicht vorhanden');
    if (this.active.some((c) => c.channel === channel.number)) throw new InputError('Auf diesem Fühler läuft schon ein Garvorgang', 409);
    const cook = {
      id: randomUUID(),
      name: text(b.name, 60) || channel.name,
      meat: text(b.meat, 40),
      doneness: text(b.doneness, 40),
      channel: channel.number,
      ambientChannel: b.ambientChannel ? Number(b.ambientChannel) : null,
      target: this.#target(b.target),
      unit: this.device.data.system.unit,
      start: Date.now(),
      end: null,
      startTemp: channel.temp,
      reachedAt: null,
      note: '',
    };
    this.all.unshift(cook);
    await this.store.save();
    return cook;
  }

  async update(id, b) {
    const c = this.get(id);
    if (b.target !== undefined) { c.target = this.#target(b.target); c.reachedAt = null; }
    if (b.name !== undefined) c.name = text(b.name, 60) || c.name;
    if (b.doneness !== undefined) c.doneness = text(b.doneness, 40);
    if (b.note !== undefined) c.note = text(b.note, 2000);
    if (b.end === true && !c.end) c.end = Date.now();
    await this.store.save();
    return c;
  }

  async remove(id) {
    this.store.data.cooks = this.all.filter((c) => c !== this.get(id));
    await this.store.save();
  }
}
