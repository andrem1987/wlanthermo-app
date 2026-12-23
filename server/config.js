const env = process.env;
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const str = (v, d = '') => (v === undefined ? d : v.trim());

function httpUrl(v) {
  const s = str(v).replace(/\/+$/, '');
  if (!s) return '';
  return /^https?:\/\//.test(s) ? s : `http://${s}`;
}

export function loadConfig(e = env) {
  return {
    port: num(e.PORT, 8080),
    dataDir: str(e.DATA_DIR, './data') || './data',
    app: { user: str(e.APP_USER, 'grill') || 'grill', password: str(e.APP_PASSWORD) },
    http: {
      // Mehrere Adressen durch Komma getrennt, z. B. Heimnetz und Reiserouter im VPN
      urls: str(e.WLANTHERMO_URL).split(',').map(httpUrl).filter(Boolean),
      user: str(e.WLANTHERMO_USER, 'admin') || 'admin',
      password: str(e.WLANTHERMO_PASSWORD),
      pollMs: Math.max(2, num(e.WLANTHERMO_POLL_SECONDS, 5)) * 1000,
    },
    mqtt: {
      url: str(e.MQTT_URL),
      user: str(e.MQTT_USER),
      password: str(e.MQTT_PASSWORD),
      // Hostname des WLANThermo = zweites Element im Topic WLanThermo/<hostname>/...
      device: str(e.MQTT_DEVICE),
    },
    cloud: {
      port: num(e.CLOUD_PORT, 8090),
      // Außen veröffentlichter Port, falls er im Container anders heißt
      displayPort: num(e.CLOUD_DISPLAY_PORT, num(e.CLOUD_PORT, 8090)),
      // Adresse, unter der das WLANThermo den Cloud-Port aus dem Internet erreicht (nur http://)
      publicUrl: httpUrl(e.CLOUD_PUBLIC_URL),
    },
    influx: {
      url: httpUrl(e.INFLUX_URL),
      database: str(e.INFLUX_DATABASE, 'wlanthermo') || 'wlanthermo',
      token: str(e.INFLUX_TOKEN),
      deviceTag: str(e.INFLUX_DEVICE_TAG, 'wlanthermo') || 'wlanthermo',
      writeMs: Math.max(5, num(e.INFLUX_WRITE_SECONDS, 10)) * 1000,
    },
  };
}
