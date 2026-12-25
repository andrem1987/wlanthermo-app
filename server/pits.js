import { InputError } from './protocol.js';

const OUTSIDE_MS = 60_000; // kurzes Deckelöffnen soll nichts auslösen

/**
 * Kanäle, die den Garraum messen. Min und Max liegen am WLANThermo (Kanalgrenzen). Aus der Ferne ist
 * das Gerät nicht erreichbar, dann gelten sie als "limits" nur in der App. Kennzeichnung, freier Name und App-Meldung in der App.
 */
export class Pits {
  constructor(store) {
    this.store = store;
    this.watch = new Map();
  }

  get all() { return (this.store.data.settings.pits ??= {}); }
  has(number) { return Object.hasOwn(this.all, number); }
  nameOf(channel) { return this.all[channel.number]?.name || channel.name; }

  /** Kanäle fürs Frontend: freier Name statt des kurzen Gerätenamens. */
  decorate(channels) {
    return channels.map((c) => ({
      ...c, ...this.limitsOf(c), name: this.nameOf(c), deviceName: c.name, deviceMin: c.min, deviceMax: c.max,
      pit: this.has(c.number) ? { notify: this.all[c.number].notify, local: Boolean(this.all[c.number].limits) } : null,
    }));
  }

  limitsOf(c) { return this.all[c.number]?.limits ?? { min: c.min, max: c.max }; }

  async set(number, b) {
    const name = String(b.name ?? this.all[number]?.name ?? '').trim();
    if ([...name].length > 30) throw new InputError('Name: höchstens 30 Zeichen');
    let limits = this.all[number]?.limits ?? null;
    if (b.limits === null) limits = null;
    else if (b.limits !== undefined) {
      const [min, max] = [b.limits?.min, b.limits?.max];
      if (![min, max].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= -30 && v <= 998)) throw new InputError('Min und Max: Wert zwischen -30 und 998 angeben');
      if (min >= max) throw new InputError('Min muss unter Max liegen');
      limits = { min, max };
    }
    this.all[number] = { name, notify: b.notify !== false, ...(limits ? { limits } : {}) };
    this.watch.delete(number);
    await this.store.save();
  }

  async remove(number) {
    delete this.all[number];
    this.watch.delete(number);
    await this.store.save();
  }

  /**
   * Meldungen, wenn ein Garraum Min oder Max verlässt. Scharf wird das erst,
   * wenn die Temperatur einmal im Bereich war, Anheizen löst also nichts aus.
   */
  check(channels, now) {
    const out = [];
    for (const raw of channels) {
      if (!this.has(raw.number) || !this.all[raw.number].notify) continue;
      const c = { ...raw, ...this.limitsOf(raw) };
      const limits = `${c.min}/${c.max}`;
      let w = this.watch.get(c.number);
      if (w?.limits !== limits) this.watch.set(c.number, (w = { limits, armed: false, since: null }));
      if (c.temp === null) { w.since = null; continue; }
      const margin = Math.min(2, (c.max - c.min) / 10);
      if (c.temp >= c.min && c.temp <= c.max) {
        w.since = null;
        if (c.temp >= c.min + margin && c.temp <= c.max - margin) w.armed = true;
        continue;
      }
      if (!w.armed) continue;
      w.since ??= now;
      if (now - w.since < OUTSIDE_MS) continue;
      w.armed = false;
      const hot = c.temp > c.max;
      out.push({ channel: c.number, text: `${this.nameOf(c)} zu ${hot ? 'heiß' : 'kalt'}: ${Math.round(c.temp)}°, ${hot ? `Max ${c.max}` : `Min ${c.min}`}°` });
    }
    return out;
  }
}
