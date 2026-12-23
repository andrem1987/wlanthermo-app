import { timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { loadConfig } from './config.js';
import { loadAssets, serveAssets } from './assets.js';
import { createCloudServer, newToken } from './cloud.js';
import { Cooks } from './cooks.js';
import { Device } from './device.js';
import { Influx } from './influx.js';
import { Pits } from './pits.js';
import { dropPrivileges } from './privileges.js';
import { InputError } from './protocol.js';
import { Store } from './store.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOUR = 3_600_000;
const release = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

export async function createApp(cfg) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, logController: new Fastify.LogController({ disableRequestLogging: true }), forceCloseConnections: true });
  const store = await new Store(cfg.dataDir).load();
  const device = new Device(cfg, app.log);
  const pits = new Pits(store);
  const influx = new Influx(cfg.influx, app.log);
  const cooks = new Cooks(store, device, pits);
  const clients = new Set();
  const assets = loadAssets(root);

  if (cfg.influx.url) {
    influx.history(Date.now() - 3 * HOUR, Date.now()).then((h) => cooks.seed(h)).catch(() => {});
  }

  const snapshot = () => ({
    now: Date.now(),
    version: assets.version,
    release,
    online: device.online,
    lastData: device.lastData || null,
    via: device.via ?? null,
    controllable: device.controllable,
    protected: Boolean(cfg.app.password),
    links: { http: device.http, mqtt: device.mqtt, influx: influx.status, cloud: device.cloud },
    cloud: { port: cfg.cloud.displayPort, publicUrl: cfg.cloud.publicUrl },
    host: device.host,
    info: device.info,
    system: device.data?.system ?? null,
    channels: pits.decorate(device.data?.channels ?? []),
    pitmasters: device.data?.pitmasters ?? [],
    cooks: cooks.view(),
    events: cooks.recentEvents(),
    settings: store.data.settings,
  });

  // ---- Live-Updates (Server-Sent Events), höchstens eines pro Sekunde ----
  let pending = null;
  const push = () => {
    pending ??= setTimeout(() => {
      pending = null;
      if (!clients.size) return;
      const msg = `data: ${JSON.stringify(snapshot())}\n\n`;
      for (const c of clients) c.write(msg);
    }, 300);
  };
  const timers = setInterval(() => { if (cooks.tick()) push(); }, 5000);
  const beat = setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 20_000);

  device.on('data', (d) => { cooks.onData(d); influx.record(d); push(); });
  device.on('status', push);

  const cloud = createCloudServer({ settings: () => store.data.settings.cloud, onData: (raw, i) => device.pushCloud(raw, i), log: app.log });

  // ---- Schutz ----
  const hash = (s) => createHash('sha256').update(s).digest();
  const expected = cfg.app.password && hash(`Basic ${Buffer.from(`${cfg.app.user}:${cfg.app.password}`).toString('base64')}`);
  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'",
    });
    // Geteilte Garvorgänge sind ohne Anmeldung lesbar, die Oberfläche enthält keine Daten.
    if (['/healthz', '/s/:token', '/api/share/:token', '/v/:version/*'].includes(req.routeOptions.url)) return;
    if (expected && !timingSafeEqual(hash(req.headers.authorization ?? ''), expected)) {
      return reply.code(401).header('www-authenticate', 'Basic realm="wlanthermo-app", charset="UTF-8"').send({ error: 'Anmeldung nötig' });
    }
    // Fremde Webseiten können diesen Kopf nicht ohne CORS-Freigabe setzen (Schutz vor CSRF).
    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-wlanthermo-app'] !== '1') {
      return reply.code(403).send({ error: 'Anfrage abgelehnt' });
    }
  });
  app.setErrorHandler((e, _req, reply) => {
    const status = e.status ?? e.statusCode ?? 500;
    if (status >= 500 && !(e instanceof InputError)) app.log.error(e);
    reply.code(status).send({ error: e.message });
  });

  // ---- API ----
  app.get('/healthz', async () => ({ ok: true }));
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });
  app.get('/api/state', async () => snapshot());
  app.get('/api/events', (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no',
    });
    reply.raw.write(`retry: 3000\ndata: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(reply.raw);
    req.raw.on('close', () => clients.delete(reply.raw));
  });

  app.post('/api/channels/:n', async (req) => {
    const r = await device.setChannel(Number(req.params.n), req.body ?? {}, store.data.settings.transport);
    push();
    return r;
  });
  app.put('/api/pits/:n', async (req) => {
    const n = Number(req.params.n);
    if (!device.data?.channels.some((c) => c.number === n)) throw new InputError('Kanal nicht vorhanden', 404);
    if (req.body?.pit !== false && cooks.active.some((c) => c.channel === n)) throw new InputError('Auf diesem Fühler läuft ein Garvorgang. Beende ihn zuerst', 409);
    if (req.body?.pit === false) await pits.remove(n);
    else await pits.set(n, req.body ?? {});
    push();
    return { ok: true };
  });
  app.post('/api/pitmasters/:id', async (req) => {
    const r = await device.setPitmaster(Number(req.params.id), req.body ?? {}, store.data.settings.transport);
    push();
    return r;
  });

  app.get('/api/cooks', async () => cooks.all);
  app.post('/api/cooks', async (req, reply) => {
    const c = await cooks.create(req.body ?? {});
    push();
    return reply.code(201).send(c);
  });
  app.patch('/api/cooks/:id', async (req) => {
    const c = await cooks.update(req.params.id, req.body ?? {});
    push();
    return c;
  });
  const change = (fn) => async (req) => { const r = await fn(req); push(); return r ?? { ok: true }; };
  app.post('/api/cooks/:id/rest', change((req) => cooks.rest(req.params.id)));
  app.post('/api/cooks/:id/resume', change((req) => cooks.resume(req.params.id)));
  app.post('/api/cooks/:id/alerts', change((req) => cooks.addAlert(req.params.id, req.body)));
  app.delete('/api/cooks/:id/alerts/:alert', change((req) => cooks.removeAlert(req.params.id, req.params.alert)));
  app.post('/api/cooks/:id/share', change((req) => cooks.share(req.params.id, req.body?.on === true)));
  app.get('/api/share/:token', async (req) => cooks.shared(req.params.token));
  app.delete('/api/cooks/:id', async (req, reply) => {
    await cooks.remove(req.params.id);
    push();
    return reply.code(204).send();
  });

  app.put('/api/settings', async (req) => {
    const t = req.body?.transport;
    if (!['auto', 'http', 'mqtt'].includes(t)) throw new InputError('Unbekannter Steuerweg');
    if (t !== 'auto' && !device[t].enabled) throw new InputError('Dieser Weg ist nicht eingerichtet');
    store.data.settings.transport = t;
    await store.save();
    push();
    return store.data.settings;
  });

  app.put('/api/cloud', async (req) => {
    const c = store.data.settings.cloud;
    if (typeof req.body?.enabled === 'boolean') c.enabled = req.body.enabled;
    if (req.body?.renew === true) c.token = newToken();
    await store.save();
    push();
    return c;
  });
  app.post('/api/cloud/install', async (req) => {
    const c = store.data.settings.cloud;
    let url;
    try { url = new URL(req.body?.url); } catch { throw new InputError('Ungültige Adresse'); }
    // Die Firmware verwirft https:// ohne Fehlermeldung.
    if (url.protocol !== 'http:') throw new InputError('Das WLANThermo kann hier nur http://, kein https://');
    if (url.pathname !== `/cloud/${c.token}`) throw new InputError('Die Adresse passt nicht zum aktuellen Token. Seite neu laden');
    const r = await device.setCloudUrl(url.href, store.data.settings.transport);
    push();
    return r;
  });

  const range = (q) => {
    const to = Math.min(Number(q.to) || Date.now(), Date.now());
    const from = Number(q.from) || to - 6 * HOUR;
    if (from >= to || to - from > 31 * 24 * HOUR) throw new InputError('Zeitraum: höchstens 31 Tage');
    return [from, to];
  };
  const history = async (q) => {
    if (!cfg.influx.url) throw new InputError('Keine InfluxDB eingerichtet (INFLUX_URL)', 503);
    try {
      return await influx.history(...range(q));
    } catch (e) {
      throw e instanceof InputError ? e : new InputError(e.message, 502);
    }
  };
  app.get('/api/history', async (req) => history(req.query));
  app.get('/api/history.csv', async (req, reply) => {
    const h = await history(req.query);
    const label = (k) => {
      const m = k.match(/^(t|set|out)(\d+)$/);
      if (m[1] === 't') return pits.all[m[2]]?.name || h.names[m[2]] || `Kanal ${m[2]}`;
      return `Pitmaster ${Number(m[2]) + 1} ${m[1] === 'set' ? 'Soll' : 'Leistung %'}`;
    };
    // Führende Formelzeichen entschärfen, damit Tabellenprogramme nichts ausführen.
    const cell = (s) => `"${String(s).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
    const keys = Object.keys(h.series);
    const rows = h.time.map((t, i) => [new Date(t).toISOString(), ...keys.map((k) => String(h.series[k][i] ?? '').replace('.', ','))].join(';'));
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="wlanthermo-verlauf.csv"');
    return `\ufeff${['Zeit (UTC)', ...keys.map(label)].map(cell).join(';')}\n${rows.join('\n')}\n`;
  });

  // ---- Oberfläche ----
  serveAssets(app, assets);

  app.addHook('onClose', async () => {
    clearInterval(beat);
    clearInterval(timers);
    clearTimeout(pending);
    for (const c of clients) c.end();
    cloud.closeAllConnections();
    if (cloud.listening) await new Promise((r) => { cloud.close(r); });
    await device.stop();
    await influx.flush();
  });
  device.start();
  return { app, cloud, device, influx, cooks, store };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  dropPrivileges(cfg.dataDir);
  const { app, cloud } = await createApp(cfg).catch((e) => {
    console.error(`Start abgebrochen: ${e.message}`);
    process.exit(1);
  });
  if (!cfg.http.url && !cfg.mqtt.url) app.log.warn('Weder WLANTHERMO_URL noch MQTT_URL gesetzt: es kommen keine Daten an');
  await app.listen({ port: cfg.port, host: '0.0.0.0' });
  cloud.listen(cfg.cloud.port, '0.0.0.0');
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.close().then(() => process.exit(0)));
}
