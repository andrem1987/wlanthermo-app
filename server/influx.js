// InfluxDB über die v1-kompatiblen Endpunkte /write und /query (InfluxQL).
// Diese gibt es in InfluxDB 1.x, 2.x (Bucket = Datenbankname) und 3 Core.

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
    const { token, user, password } = this.cfg;
    if (token) return { authorization: `Token ${token}` };
    if (user) return { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` };
    return {};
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

  async #write(lines, retry = true) {
    const url = `${this.cfg.url}/write?${new URLSearchParams({ db: this.cfg.database, precision: 'ms' })}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...this.headers(), 'content-type': 'text/plain; charset=utf-8' },
      body: lines.join('\n'),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return void (await res.arrayBuffer());
    const text = (await res.text()).slice(0, 300);
    if (res.status === 404 && retry && /database/i.test(text)) {
      // Nur InfluxDB 1.x legt die Datenbank nicht selbst an.
      await this.#raw(`CREATE DATABASE "${this.cfg.database.replace(/"/g, '')}"`, 'POST');
      return this.#write(lines, false);
    }
    throw new Error(`InfluxDB antwortet mit ${res.status}: ${text}`);
  }

  async #raw(q, method = 'GET') {
    const params = new URLSearchParams({ db: this.cfg.database, q, epoch: 'ms' });
    const res = await fetch(`${this.cfg.url}/query?${params}`, {
      method, headers: { ...this.headers(), accept: 'application/json' }, signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) {
      // Noch nichts geschrieben: Tabelle oder Datenbank existiert nicht.
      if (/not found|does not exist/i.test(text) && res.status !== 401) return [];
      throw new Error(`InfluxDB antwortet mit ${res.status}: ${text.slice(0, 300)}`);
    }
    const result = JSON.parse(text).results?.[0] ?? {};
    if (result.error) {
      if (/not found|does not exist/i.test(result.error)) return [];
      throw new Error(result.error);
    }
    return result.series ?? [];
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
