import { EventEmitter } from 'node:events';
import mqtt from 'mqtt';
import { InputError, buildChannelCommand, buildPitmasterCommand, parseData, parseSettings } from './protocol.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b) => (typeof a === 'number' ? Math.abs(a - Number(b)) < 0.11 : String(a).toLowerCase() === String(b).toLowerCase());

/** Verbindung zum WLANThermo über HTTP-API und/oder MQTT. Beide Wege liefern dasselbe JSON. */
export class Device extends EventEmitter {
  constructor(cfg, log) {
    super();
    this.cfg = cfg;
    this.log = log;
    this.data = null;
    this.info = null;
    this.lastData = 0;
    this.host = cfg.mqtt.device;
    this.lock = Promise.resolve();
    this.route = 0;
    this.http = { enabled: cfg.http.urls.length > 0, ok: null, error: '', lastOk: 0 };
    this.cloud = { lastMessage: 0, interval: 30 };
    this.mqtt = { enabled: Boolean(cfg.mqtt.url), connected: false, lastMessage: 0, error: '' };
  }

  start() {
    if (this.http.enabled) this.#poll();
    if (this.mqtt.enabled) this.#connectMqtt();
    this.staleTimer = setInterval(() => {
      const on = this.online;
      if (on !== this.wasOnline) { this.wasOnline = on; this.emit('status'); }
    }, 2000);
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    clearInterval(this.staleTimer);
    await this.client?.endAsync(true);
  }

  /** Steuern geht nur über HTTP oder MQTT, der Cloud-Weg liefert ausschließlich Messwerte. */
  get controllable() {
    return this.http.ok === true || (this.mqtt.connected && Date.now() - this.mqtt.lastMessage < this.#mqttStale);
  }

  get #httpDown() { return this.http.ok === false && this.mqtt.connected; }

  get #mqttStale() { return Math.max(3 * (this.info?.mqttInterval ?? 30) * 1000, 90_000); }

  get staleMs() {
    if (this.via === 'cloud') return Math.max(3 * this.cloud.interval * 1000, 90_000);
    if (this.http.enabled && this.http.ok) return Math.max(6 * this.cfg.http.pollMs, 30_000);
    return this.#mqttStale;
  }

  get online() {
    return this.data !== null && Date.now() - this.lastData < this.staleMs;
  }

  // ---- Lesen ----

  #setData(raw, via) {
    this.data = parseData(raw);
    this.lastData = Date.now();
    this.via = via;
    this.wasOnline = true;
    this.emit('data', this.data, via);
  }

  /** Messwerte vom Cloud-Empfang. HTTP und MQTT haben Vorrang, weil sie auch den Pitmaster melden. */
  pushCloud(raw, interval) {
    parseData(raw); // wirft bei unbrauchbaren Daten
    this.cloud.lastMessage = Date.now();
    if (interval) this.cloud.interval = Math.min(3600, Math.max(5, interval));
    if (this.controllable) this.emit('status');
    else this.#setData(raw, 'cloud');
  }

  get #base() { return this.cfg.http.urls[this.route]; }

  async #get(path) {
    const res = await fetch(this.#base + path, { headers: this.#auth(), signal: AbortSignal.timeout(6000) });
    if (!res.ok) { await res.arrayBuffer(); throw new Error(`HTTP ${res.status}`); }
    return res.json();
  }

  #auth() {
    const { user, password } = this.cfg.http;
    return password ? { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` } : {};
  }

  /** Erreichbare Adresse suchen: zuerst die zuletzt funktionierende, dann die übrigen. */
  async #readHttp() {
    for (let i = 1; i < this.cfg.http.urls.length; i++) {
      if (await this.#tryHttp(false)) return true;
      this.route = (this.route + 1) % this.cfg.http.urls.length;
    }
    return this.#tryHttp(true);
  }

  async #tryHttp(last) {
    const was = this.http.ok;
    try {
      this.#setData(await this.#get('/data'), 'http');
      Object.assign(this.http, { ok: true, error: '', lastOk: Date.now() });
      if (!this.info || Date.now() - (this.infoAt ?? 0) > 300_000) await this.#readInfoHttp();
    } catch (e) {
      if (!last) return false;
      const why = e.cause?.code ?? (e.name === 'TimeoutError' ? 'keine Antwort' : e.message);
      Object.assign(this.http, { ok: false, error: `HTTP-API nicht erreichbar (${why})` });
      if (was !== false) this.log.warn(this.http.error);
    }
    if (was !== this.http.ok) this.emit('status');
    return this.http.ok;
  }

  async #readInfoHttp() {
    this.#setInfo(await this.#get('/settings'));
  }

  #setInfo(raw) {
    this.info = parseSettings(raw);
    this.infoAt = Date.now();
    if (!this.cfg.mqtt.device && this.info.host) this.host = this.info.host;
    this.emit('status');
  }

  async #poll() {
    await this.#readHttp();
    if (!this.stopped) this.pollTimer = setTimeout(() => this.#poll(), this.cfg.http.pollMs);
  }

  #connectMqtt() {
    const { url, user, password } = this.cfg.mqtt;
    this.client = mqtt.connect(/^\w+:\/\//.test(url) ? url : `mqtt://${url}`, {
      username: user || undefined, password: password || undefined, reconnectPeriod: 5000, connectTimeout: 10_000,
    });
    this.client.on('connect', async () => {
      Object.assign(this.mqtt, { connected: true, error: '' });
      this.log.info('MQTT verbunden');
      this.emit('status');
      await this.client.subscribeAsync(`WLanThermo/${this.cfg.mqtt.device || '+'}/status/#`).catch((e) => { this.mqtt.error = e.message; });
      this.#requestMqtt('data');
      this.#requestMqtt('settings');
    });
    this.client.on('close', () => {
      if (this.mqtt.connected) { this.mqtt.connected = false; this.emit('status'); }
    });
    this.client.on('error', (e) => {
      const msg = `MQTT: ${e.code ?? e.message}`;
      if (this.mqtt.error !== msg) { this.mqtt.error = msg; this.log.warn(msg); this.emit('status'); }
    });
    this.client.on('message', (topic, payload) => {
      const [, host, , kind] = topic.split('/');
      if (this.host && host !== this.host) return;
      try {
        const raw = JSON.parse(payload.toString());
        if (!this.host) {
          this.host = host;
          this.log.info(`WLANThermo über MQTT gefunden: ${host}`);
          this.#requestMqtt('settings');
        }
        this.mqtt.lastMessage = Date.now();
        if (kind === 'data') this.#setData(raw, 'mqtt');
        if (kind === 'settings') this.#setInfo(raw);
      } catch (e) {
        this.log.warn(`MQTT-Nachricht auf ${topic} nicht lesbar: ${e.message}`);
      }
    });
  }

  #requestMqtt(what) {
    if (this.host && this.client?.connected) this.client.publish(`WLanThermo/${this.host}/get/${what}`, '1');
  }

  /** Frische Daten holen. false, wenn nichts ankam. */
  async refresh() {
    // Unterwegs ist die HTTP-API nicht erreichbar: dann nicht erst auf ihren Timeout warten.
    if (this.http.enabled && !this.#httpDown && (await this.#readHttp())) return true;
    if (!this.client?.connected || !this.host) return false;
    return new Promise((resolve) => {
      const done = (_, via) => { if (via === 'mqtt') { clearTimeout(t); this.off('data', done); resolve(true); } };
      const t = setTimeout(() => { this.off('data', done); resolve(false); }, 3000);
      this.on('data', done);
      this.#requestMqtt('data');
    });
  }

  // ---- Steuern ----

  setChannel(number, patch, transport) {
    return this.#exclusive(async () => {
      const ch = this.data.channels.find((c) => c.number === number);
      if (!ch) throw new InputError('Kanal nicht vorhanden', 404);
      const cmd = buildChannelCommand(ch, patch, this.info?.sensors);
      const via = await this.#send('/setchannels', 'channels', cmd, transport);
      return this.#confirm(via, () => {
        const now = this.data.channels.find((c) => c.number === number);
        return Object.entries(cmd).every(([k, v]) => near(now[k], v));
      });
    });
  }

  setPitmaster(id, patch, transport) {
    return this.#exclusive(async () => {
      const list = buildPitmasterCommand(this.data.pitmasters, id, patch, this.data.channels, this.info?.pids);
      const want = list.find((p) => p.id === id);
      const via = await this.#send('/setpitmaster', 'pitmaster', list, transport);
      return this.#confirm(via, () => {
        const now = this.data.pitmasters.find((p) => p.id === id);
        const keys = ['typ', 'channel', 'pid', 'set', ...(want.typ === 'manual' ? ['value'] : [])];
        return keys.every((k) => near(now[k], want[k]));
      });
    });
  }

  /** Trägt die eigene Cloud am WLANThermo unter „Benutzerdefiniert“ ein und schaltet die offizielle ab. */
  connectCloud(url, transport) {
    return this.#exclusive(async () => {
      if (this.info && !this.info.cloud) throw new InputError('Diese Firmware kennt keinen benutzerdefinierten Cloud Service. Bitte das WLANThermo aktualisieren', 409);
      const via = await this.#send('/setIoT', 'iot', { CLon: false, CCLon: true, CCLurl: url, CCLint: 30 }, transport);
      return this.#confirm(via, () => this.info?.cloud?.on && this.info.cloud.url === url && !this.info.cloud.official, true);
    });
  }

  // Befehle nacheinander und immer auf Basis frischer Gerätedaten ausführen.
  #exclusive(fn) {
    const run = this.lock.then(async () => {
      if (!(await this.refresh())) throw new InputError('WLANThermo ist nicht erreichbar, es wurde nichts geändert', 503);
      return fn();
    });
    this.lock = run.catch(() => {});
    return run;
  }

  async #send(path, topic, body, transport) {
    const useHttp = this.http.enabled && transport !== 'mqtt' && !(transport === 'auto' && this.#httpDown);
    const useMqtt = this.mqtt.enabled && transport !== 'http';
    const errors = [];
    if (useHttp) {
      try {
        await this.#sendHttp(path, body);
        return 'http';
      } catch (e) {
        if (e.status === 422) throw e;
        errors.push(e.message);
      }
    }
    if (useMqtt) {
      if (this.client?.connected && this.host) {
        await this.client.publishAsync(`WLanThermo/${this.host}/set/${topic}`, JSON.stringify(body), { qos: 1 });
        return 'mqtt';
      }
      errors.push('MQTT ist nicht verbunden');
    }
    throw new InputError(errors.join('. ') || 'Der gewählte Steuerweg ist nicht eingerichtet', 503);
  }

  async #sendHttp(path, body) {
    let res;
    try {
      res = await fetch(this.#base + path, {
        method: 'POST', headers: { ...this.#auth(), 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(6000),
      });
    } catch (e) {
      throw new Error(`HTTP-API nicht erreichbar (${e.cause?.code ?? e.name})`);
    }
    const text = await res.text();
    if (res.status === 401) throw new Error('WLANThermo lehnt die Anmeldung ab. WLANTHERMO_USER und WLANTHERMO_PASSWORD prüfen');
    if (!res.ok) throw new Error(`HTTP-API antwortet mit ${res.status}`);
    if (text.trim() !== 'true') throw new InputError('Das WLANThermo hat die Einstellung abgelehnt', 422);
  }

  async #confirm(via, check, settings = false) {
    for (let i = 0; i < 4; i++) {
      await sleep(i ? 700 : 250);
      if (settings && this.http.ok) await this.#readInfoHttp().catch(() => {});
      else if (settings) this.#requestMqtt('settings');
      if ((await this.refresh()) && check()) return { via, confirmed: true };
    }
    return { via, confirmed: false };
  }
}
