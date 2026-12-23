// Simuliertes WLANThermo (HTTP-API und optional MQTT) zum Ausprobieren ohne Grill.
// Verhält sich bei den Eigenheiten wie die Firmware, z. B. Pitmaster nach Array-Position.
import http from 'node:http';
import mqtt from 'mqtt';

export function startSimulator({ port = 8081, host = 'SIM-Thermo', password = '', mqttUrl = '', speed = 1, interval = 5 } = {}) {
  const NAMES = ['1000K/Maverick', 'Fantast-Neu', 'Fantast', '100K/iGrill2', 'ET-73', 'Perfektion', '50K', 'Inkbird'];
  const COLORS = ['#0C4C88', '#22B14C', '#EF562D', '#FFC100', '#A349A4', '#804000', '#5587A2', '#5C7148'];
  const START = { 1: ['Garraum', 24], 2: ['Nacken', 8], 3: ['Hähnchen', 6] };
  const channels = Array.from({ length: 8 }, (_, i) => ({
    number: i + 1, name: START[i + 1]?.[0] ?? `Kanal ${i + 1}`, typ: 0, temp: START[i + 1]?.[1] ?? 999,
    min: 10, max: 35, alarm: 0, color: COLORS[i], fixed: false, connected: false,
  }));
  const pm = [0, 1].map((id) => ({
    id, channel: id + 1, pid: 1, value: 0, set: id ? 50 : 110, typ: id ? 'off' : 'auto', typ_last: 'auto',
    set_color: '#ff0000', value_color: '#000000',
  }));
  const power = { soc: 82, charge: false };
  const r1 = (v) => Math.round(v * 10) / 10;
  const now = () => String(Math.floor(Date.now() / 1000));
  const data = () => ({
    system: { time: now(), unit: 'C', soc: power.soc, charge: power.charge, rssi: -58, online: 0 },
    channel: channels.map((c) => ({ ...c, temp: r1(c.temp) })),
    pitmaster: { type: ['off', 'manual', 'auto'], pm: pm.map((p) => ({ ...p, value: Math.floor(p.value) })) },
  });
  const settings = () => ({
    device: { device: 'nano', serial: 'simulator', cpu: 'esp32', hw_version: 'v3', sw_version: 'v1.2.8', api_version: '1', language: 'de' },
    system: { time: now(), unit: 'C', ap: 'NANO-AP', host, language: 'de', version: 'v1.2.8', getupdate: 'false', hwversion: 'V3' },
    sensors: [...NAMES.map((name, type) => ({ type, name, fixed: false })), { type: 15, name: 'Typ K', fixed: true }],
    features: { bluetooth: true, pitmaster: true },
    pid: [{ id: 0, name: 'SSR SousVide', aktor: 0 }, { id: 1, name: 'TITAN 50x50', aktor: 1 }, { id: 2, name: 'Kamado 50x50', aktor: 1 }],
    aktor: ['SSR', 'FAN', 'SERVO'],
    iot: { PMQhost: 'x', PMQpass: 'geheim', PMQint: interval, CLtoken: 'geheimes-token', ...iot },
  });

  function setChannels(b) {
    const c = channels[b.number - 1];
    if (!c) return false;
    if (b.name !== undefined && [...b.name].length < 11) c.name = b.name;
    for (const k of ['typ', 'min', 'max', 'alarm', 'color']) if (b[k] !== undefined) c[k] = b[k];
    return true;
  }
  function setPitmaster(list) {
    if (!Array.isArray(list)) return false;
    for (const [i, b] of list.entries()) {
      const p = pm[i]; // wie die Firmware: Position zählt, nicht b.id
      if (!p) continue;
      for (const k of ['id', 'typ', 'channel', 'pid', 'set']) if (b[k] === undefined) return false;
      Object.assign(p, { channel: b.channel, pid: b.pid, set: b.set, typ: b.typ });
      if (b.typ === 'manual') p.value = Math.min(100, Math.max(0, b.value ?? 0));
      if (b.typ === 'off') p.value = 0;
    }
    return true;
  }

  const iot = { CLon: true, CCLon: false, CCLurl: '', CCLint: 30 };
  function setIot(b) { Object.assign(iot, b); return true; }
  const pushCloud = async () => {
    if (!iot.CCLon || !iot.CCLurl.startsWith('http://')) return null; // Firmware kann kein https
    const channel = data().channel.map((c) => ({ ...c, unit: 'C', temp: c.temp === 999 ? null : c.temp }));
    const r = await fetch(iot.CCLurl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, interval: iot.CCLint, channel }) }).catch(() => null);
    return r && { status: r.status, body: await r.text() };
  };

  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain') => res.writeHead(code, { 'content-type': type }).end(body);
    if (req.url === '/data') return send(200, JSON.stringify(data()), 'application/json');
    if (req.url === '/settings') return send(200, JSON.stringify(settings()), 'application/json');
    const fn = { '/setchannels': setChannels, '/setpitmaster': setPitmaster, '/setIoT': setIot }[req.url];
    if (!fn || req.method !== 'POST') return send(500, 'BAD PATH');
    if (password && req.headers.authorization !== `Basic ${Buffer.from(`admin:${password}`).toString('base64')}`) return send(401, '');
    let body = '';
    for await (const c of req) body += c;
    try { send(200, String(fn(JSON.parse(body)))); } catch { send(200, 'false'); }
  }).listen(port);

  const client = mqttUrl ? mqtt.connect(mqttUrl) : null;
  const pub = (kind, body) => client?.publish(`WLanThermo/${host}/status/${kind}`, JSON.stringify(body));
  client?.on('connect', () => { client.subscribe(`WLanThermo/${host}/#`); pub('settings', settings()); pub('data', data()); });
  client?.on('message', (topic, payload) => {
    const cmd = topic.split('/').slice(2).join('/');
    try {
      if (cmd === 'set/channels') setChannels(JSON.parse(payload));
      if (cmd === 'set/iot') setIot(JSON.parse(payload));
      if (cmd === 'set/pitmaster') setPitmaster(JSON.parse(payload));
    } catch { /* Firmware ignoriert ungültiges JSON ebenfalls */ }
    if (cmd === 'get/data') pub('data', data());
    if (cmd === 'get/settings') pub('settings', settings());
  });

  // Einfaches Wärmemodell: Lüfter heizt den Garraum, Fleisch folgt träge.
  const tick = (dt) => {
    const p = pm[0];
    const pit = channels[p.channel - 1];
    if (pit.temp !== 999) {
      if (p.typ === 'auto') p.value = Math.min(100, Math.max(0, (p.set - pit.temp) * 5 + 30));
      pit.temp += dt * (p.value * 0.0024 - (pit.temp - 15) * 0.00076) + (Math.random() - 0.5) * 0.25;
    }
    for (const [i, k] of [[2, 1 / 9500], [3, 1 / 5200]]) {
      const c = channels[i - 1];
      if (c.temp !== 999 && channels[0].temp > c.temp) c.temp += dt * k * (channels[0].temp - c.temp);
    }
  };
  const timers = [setInterval(pushCloud, 30_000), setInterval(() => tick(speed), 1000), setInterval(() => pub('data', data()), interval * 1000)];
  return {
    channels, pm, power, tick, iot, pushCloud,
    close: async () => { timers.forEach(clearInterval); server.closeAllConnections(); server.close(); await client?.endAsync(true); },
  };
}

if (process.argv[1]?.endsWith('simulator.js')) {
  startSimulator({
    port: Number(process.env.SIM_PORT ?? 8081), password: process.env.SIM_PASSWORD ?? '',
    mqttUrl: process.env.SIM_MQTT_URL ?? '', speed: Number(process.env.SIM_SPEED ?? 20),
  });
  console.log('Simulator läuft');
}
