// Nachbau des Cloud-Empfangs für die Option „Benutzerdefinierter Cloud Service“ des WLANThermo.
// Eigener Port, der ausschließlich Messwerte annimmt. So muss die App selbst nicht über
// unverschlüsseltes HTTP erreichbar sein (die Firmware beherrscht hier kein HTTPS).
import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';

const MAX_BODY = 64 * 1024;
export const newToken = () => randomBytes(16).toString('hex');

const same = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Beide Firmware-Formate auf das Format von /data bringen. */
export function normalize(body) {
  // Offizielle Cloud: { device, cloud: { api_token, data: [{ system, channel, pitmaster: [...] }] } }
  const full = body?.cloud?.data?.[0];
  if (full) return { raw: { ...full, pitmaster: { pm: full.pitmaster ?? [] } }, interval: null };
  // Benutzerdefiniert: { version, interval, channel: [{ ..., unit }] }, nicht gesteckt = null
  return {
    raw: { system: { unit: body?.channel?.[0]?.unit }, channel: body?.channel, pitmaster: { pm: [] } },
    interval: Number(body?.interval) || null,
  };
}

export function createCloudServer({ settings, onData, log }) {
  const server = http.createServer((req, res) => {
    // Nie mehr als {} antworten: Die Firmware wertet Felder wie "url" oder "update" aus der Antwort aus.
    const send = (code) => res.writeHead(code, { 'content-type': 'application/json', connection: 'close' }).end('{}');
    if (req.method === 'GET' && req.url === '/') {
      return res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end('Die eigene WLANThermo-Cloud ist von hier aus erreichbar.\n');
    }
    const token = /^\/cloud\/([0-9a-f]{32})\/?$/.exec(req.url)?.[1];
    if (req.method !== 'POST' || !token || !settings().enabled || !same(token, settings().token)) {
      req.resume();
      return send(404);
    }
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_BODY) return parts.push(c);
      if (!res.headersSent) send(413);
      return req.destroy();
    });
    req.on('end', () => {
      if (res.headersSent) return;
      try {
        const { raw, interval } = normalize(JSON.parse(Buffer.concat(parts).toString()));
        onData(raw, interval);
        send(200);
      } catch (e) {
        log.warn(`Cloud-Daten nicht lesbar: ${e.message}`);
        send(400);
      }
    });
    req.on('error', () => {});
    return undefined;
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxConnections = 100;
  return server;
}
