// Reine Funktionen rund um das JSON-Format der WLANThermo-ESP32-Firmware.
// Quelle: WLANThermo_ESP32_Software (API.cpp, WebHandler.cpp) und das zugehörige Wiki.

export const NO_PROBE = 999; // Firmware meldet 999, wenn kein Fühler steckt

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function parseData(raw) {
  if (!raw || !Array.isArray(raw.channel)) throw new Error('Unerwartetes Datenformat (channel fehlt)');
  const s = raw.system ?? {};
  return {
    system: {
      time: n(s.time),
      unit: s.unit === 'F' ? 'F' : 'C',
      soc: s.soc === undefined ? null : n(s.soc),
      charge: Boolean(s.charge),
      rssi: s.rssi === undefined ? null : n(s.rssi),
    },
    channels: raw.channel.map((c) => ({
      number: Number(c.number),
      name: String(c.name ?? `Kanal ${c.number}`),
      typ: Number(c.typ),
      temp: n(c.temp) === null || n(c.temp) >= NO_PROBE ? null : n(c.temp),
      min: n(c.min),
      max: n(c.max),
      alarm: Number(c.alarm) || 0,
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#5587A2',
      fixed: Boolean(c.fixed),
    })),
    pitmasters: (raw.pitmaster?.pm ?? []).map((p) => ({
      id: Number(p.id),
      channel: Number(p.channel),
      pid: Number(p.pid),
      value: n(p.value) ?? 0,
      set: n(p.set) ?? 0,
      typ: ['off', 'manual', 'auto'].includes(p.typ) ? p.typ : 'off',
    })),
  };
}

// Nur unkritische Felder übernehmen: /settings enthält auch MQTT-Passwort und Cloud-Token.
export function parseSettings(raw) {
  const sys = raw?.system ?? {};
  const dev = raw?.device ?? {};
  return {
    host: String(sys.host ?? ''),
    model: String(dev.device ?? ''),
    serial: String(dev.serial ?? ''),
    hardware: String(sys.hwversion ?? dev.hw_version ?? ''),
    firmware: String(sys.version ?? dev.sw_version ?? ''),
    update: sys.getupdate && sys.getupdate !== 'false' ? String(sys.getupdate) : '',
    mqttInterval: n(raw?.iot?.PMQint),
    // undefined bei älterer Firmware ohne „Benutzerdefinierter Cloud Service“
    cloud: raw?.iot?.CCLurl === undefined ? null : { on: Boolean(raw.iot.CCLon), url: String(raw.iot.CCLurl), official: Boolean(raw.iot.CLon) },
    sensors: (raw?.sensors ?? []).map((x) => ({ type: Number(x.type), name: String(x.name), fixed: Boolean(x.fixed) })),
    pids: (raw?.pid ?? []).map((x) => ({ id: Number(x.id), name: String(x.name), aktor: Number(x.aktor) })),
    aktors: (raw?.aktor ?? []).map(String),
  };
}

function numberIn(v, min, max, label) {
  const x = Number(v);
  if (v === '' || v === null || typeof v === 'boolean' || !Number.isFinite(x) || x < min || x > max) {
    throw new InputError(`${label}: Wert muss zwischen ${min} und ${max} liegen`);
  }
  return x;
}

export function buildChannelCommand(channel, patch, sensors = []) {
  const out = { number: channel.number };
  if (patch.name !== undefined) {
    const name = String(patch.name).trim();
    if (!name || [...name].length > 10) throw new InputError('Name: 1 bis 10 Zeichen erlaubt');
    // Die Firmware zählt nur Umlaute als ein Zeichen und verwirft zu lange Namen stillschweigend.
    if ([...name].some((c) => c.codePointAt(0) > 0xff || c.codePointAt(0) < 0x20)) {
      throw new InputError('Name: keine Emojis oder Sonderzeichen');
    }
    out.name = name;
  }
  if (patch.typ !== undefined) {
    if (channel.fixed) throw new InputError('Der Fühlertyp dieses Kanals ist fest vorgegeben');
    const typ = Number(patch.typ);
    const sensor = sensors.find((s) => s.type === typ);
    if (!Number.isInteger(typ) || typ < 0 || (sensors.length && (!sensor || sensor.fixed))) {
      throw new InputError('Unbekannter Fühlertyp');
    }
    out.typ = typ;
  }
  if (patch.min !== undefined) out.min = numberIn(patch.min, -30, 998, 'Untergrenze');
  if (patch.max !== undefined) out.max = numberIn(patch.max, -30, 998, 'Obergrenze');
  if ((out.min ?? channel.min) >= (out.max ?? channel.max) && (out.min !== undefined || out.max !== undefined)) {
    throw new InputError('Die Untergrenze muss unter der Obergrenze liegen');
  }
  if (patch.alarm !== undefined) {
    const a = numberIn(patch.alarm, 0, 3, 'Alarm');
    if (!Number.isInteger(a)) throw new InputError('Alarm: ungültiger Wert');
    out.alarm = a;
  }
  if (patch.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(patch.color)) throw new InputError('Farbe: Format #RRGGBB erwartet');
    out.color = patch.color;
  }
  if (Object.keys(out).length === 1) throw new InputError('Keine Änderung angegeben');
  return out;
}

// Die Firmware wertet beim Setzen die POSITION im Array aus, nicht das Feld "id".
// Wer nur Pitmaster 1 schickt, verstellt Pitmaster 0. Deshalb immer die ganze Liste senden.
export function buildPitmasterCommand(pitmasters, id, patch, channels, pids = []) {
  const sorted = [...pitmasters].sort((a, b) => a.id - b.id);
  if (!sorted.some((p) => p.id === id)) throw new InputError('Pitmaster nicht vorhanden', 404);
  return sorted.map((p) => {
    const next = { id: p.id, channel: p.channel, pid: p.pid, value: Math.round(p.value), set: p.set, typ: p.typ };
    if (p.id !== id) return next;
    if (patch.typ !== undefined) {
      if (!['off', 'manual', 'auto'].includes(patch.typ)) throw new InputError('Unbekannte Betriebsart');
      next.typ = patch.typ;
    }
    if (patch.channel !== undefined) {
      if (!channels.some((c) => c.number === Number(patch.channel))) throw new InputError('Kanal nicht vorhanden');
      next.channel = Number(patch.channel);
    }
    if (patch.pid !== undefined) {
      if (pids.length && !pids.some((x) => x.id === Number(patch.pid))) throw new InputError('Profil nicht vorhanden');
      next.pid = numberIn(patch.pid, 0, 255, 'Profil');
    }
    if (patch.set !== undefined) next.set = numberIn(patch.set, 0, 998, 'Solltemperatur');
    if (patch.value !== undefined) next.value = Math.round(numberIn(patch.value, 0, 100, 'Leistung'));
    if (next.typ === 'auto') {
      const c = channels.find((x) => x.number === next.channel);
      if (!c || c.temp === null) {
        throw new InputError(`Automatik braucht einen Garraumfühler: ${c?.name ?? 'Kanal'} liefert keine Temperatur`, 409);
      }
    }
    return next;
  });
}
