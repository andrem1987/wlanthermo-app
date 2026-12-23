// Externe InfluxDB 2 oder 3 über die Endpunkte /write und /query (InfluxQL), die beide Versionen haben.
// Version 2: Datenbank = Bucket. Die Zuordnung (DBRP) legt InfluxDB beim Erstellen des Buckets selbst an.

const HOUR = 3_600_000;
const MAX_QUEUE = 20_000;
// InfluxDB 3 Core erlaubt pro Abfrage höchstens 432 Dateien, das sind bis zu 72 h.
const CHUNK = 48 * HOUR;

const escTag = (s) => String(s).replace(/([,= \\])/g, '\\$1');
const escStr = (s) => `"${String(s).replace(/(["\\])/g, '\\$1')}"`;
const num = (v) => (Number.isFinite(v) ? v : null);

export function toLines(data, deviceTag, ts) {
  const dev = escTag(deviceTag);
  const lines = [];
  for (const c of data.channels) {
    if (c.temp === null) continue;
    lines.push(`wlanthermo_temperature,channel=${c.number},device=${dev} temp=${c.temp},name=${escStr(c.name)} ${ts}`);
  }
  for (const p of data.pitmasters) {
    const f = [`value=${p.value}`, `set=${p.set}`, `mode=${escStr(p.typ)}`, `active=${p.typ === 'off' ? 0 : 1}`];
    lines.push(`wlanthermo_pitmaster,device=${dev},pitmaster=${p.id} ${f.join(',')} ${ts}`);
  }
  const sys = [];
  if (num(data.system.rssi) !== null) sys.push(`rssi=${data.system.rssi}`);
  if (num(data.system.soc) !== null) sys.push(`soc=${data.system.soc}`);
  if (sys.length) lines.push(`wlanthermo_system,device=${dev} ${sys.join(',')} ${ts}`);
  return lines;
}

export function stepSeconds(from, to, writeMs) {
  const raw = Math.max((to - from) / 1000 / 500, (writeMs / 1000) * 2);
  return [10, 20, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600].find((s) => s >= raw) ?? 86400;
}

export class Influx {
  constructor(cfg, log) {
    this.cfg = cfg;
    this.log = log;
    this.queue = [];
    this.lastWrite = 0;
    this.status = { enabled: Boolean(cfg.url), ok: null, queued: 0, error: '' };
    this.flushing = null;
  }

  headers() {
    return this.cfg.token ? { authorization: `Token ${this.cfg.token}` } : {};
  }

  record(data, now = Date.now()) {
    if (!this.cfg.url || now - this.lastWrite < this.cfg.writeMs - 200) return;
    this.lastWrite = now;
    this.queue.push(...toLines(data, this.cfg.deviceTag, now));
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    this.flush();
  }

  flush() {
    this.flushing ??= this.#flush().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  async #flush() {
    while (this.queue.length) {
      const batch = this.queue.slice(0, 2000);
      try {
        await this.#write(batch);
        // Während des Schreibens kann die Warteschlange vorne gekürzt worden sein.
        const last = this.queue.indexOf(batch[batch.length - 1]);
        this.queue.splice(0, last + 1);
        this.#ok();
      } catch (e) {
        this.#fail(e);
        break;
      }
    }
    this.status.queued = this.queue.length;
  }

  #explain(status, text) {
    if (status === 401 || status === 403) return 'InfluxDB lehnt den Zugriff ab. INFLUX_TOKEN und seine Rechte prüfen';
    if (/bucket|dbrp|database/i.test(text) && /not found|could not find|no .*mapping/i.test(text)) {
      return `InfluxDB kennt „${this.cfg.database}“ nicht. Bei Version 2 muss der Bucket angelegt sein (INFLUX_DATABASE)`;
    }
    return `InfluxDB antwortet mit ${status}: ${text}`;
  }

  async #write(lines) {
    const url = `${this.cfg.url}/write?${new URLSearchParams({ db: this.cfg.database, precision: 'ms' })}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...this.headers(), 'content-type': 'text/plain; charset=utf-8' },
      body: lines.join('\n'),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return void (await res.arrayBuffer());
    const text = (await res.text()).slice(0, 300);
    throw new Error(this.#explain(res.status, text));
  }

  async #raw(q) {
    const params = new URLSearchParams({ db: this.cfg.database, q, epoch: 'ms' });
    const res = await fetch(`${this.cfg.url}/query?${params}`, {
      headers: { ...this.headers(), accept: 'application/json' }, signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) {
      if (this.#nothingYet(text)) return [];
      throw new Error(this.#explain(res.status, text.slice(0, 300)));
    }
    const result = JSON.parse(text).results?.[0] ?? {};
    if (result.error) {
      if (this.#nothingYet(result.error)) return [];
      throw new Error(this.#explain(res.status, result.error));
    }
    return result.series ?? [];
  }

  /** Version 3 meldet Tabelle oder Datenbank als unbekannt, solange noch nichts geschrieben wurde. */
  #nothingYet(text) {
    return /(table|measurement|database)\b.*(not found|does not exist)/i.test(text) && !/bucket|dbrp|mapping/i.test(text);
  }

  #ok() { this.status.ok = true; this.status.error = ''; }
  #fail(e) {
    const msg = e.cause?.code ? `InfluxDB nicht erreichbar (${e.cause.code})` : e.message;
    if (this.status.error !== msg) this.log.warn(msg);
    this.status.ok = false;
    this.status.error = msg;
  }

  /** Verlauf auf einem gemeinsamen Zeitraster, spaltenweise. */
  async history(from, to) {
    const step = stepSeconds(from, to, this.cfg.writeMs);
    const cols = new Map();
    if (!this.cfg.url) return { step, time: [], series: {}, names: {} };
    const dev = this.cfg.deviceTag.replace(/'/g, "\\'");
    const put = (key, rows, idx) => {
      const m = cols.get(key) ?? cols.set(key, new Map()).get(key);
      for (const r of rows) if (r[idx] !== null && r[idx] !== undefined) m.set(r[0], Math.round(r[idx] * 10) / 10);
    };
    const names = {};
    try {
      for (let a = from; a < to; a += CHUNK) {
        const b = Math.min(to, a + CHUNK);
        const where = `WHERE time >= '${new Date(a).toISOString()}' AND time < '${new Date(b).toISOString()}' AND "device" = '${dev}'`;
        const [temps, pits, labels] = await Promise.all([
          this.#raw(`SELECT mean("temp") AS "temp" FROM "wlanthermo_temperature" ${where} GROUP BY time(${step}s), "channel" fill(none)`),
          this.#raw(`SELECT mean("set") AS "set", mean("value") AS "value", max("active") AS "active" FROM "wlanthermo_pitmaster" ${where} GROUP BY time(${step}s), "pitmaster" fill(none)`),
          this.#raw(`SELECT last("name") AS "name" FROM "wlanthermo_temperature" ${where} GROUP BY "channel"`),
        ]);
        for (const s of temps) put(`t${s.tags.channel}`, s.values, s.columns.indexOf('temp'));
        for (const s of labels) names[s.tags.channel] = s.values[0][s.columns.indexOf('name')];
        for (const s of pits) {
          const active = s.columns.indexOf('active');
          const rows = s.values.filter((r) => r[active] > 0);
          put(`set${s.tags.pitmaster}`, rows, s.columns.indexOf('set'));
          put(`out${s.tags.pitmaster}`, rows, s.columns.indexOf('value'));
        }
      }
      this.#ok();
    } catch (e) {
      this.#fail(e);
      throw new Error(this.status.error);
    }
    const time = [...new Set([...cols.values()].flatMap((m) => [...m.keys()]))].sort((x, y) => x - y);
    const series = {};
    for (const [k, m] of cols) if (m.size) series[k] = time.map((t) => m.get(t) ?? null);
    return { step, time, series, names };
  }
}
