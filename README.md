# Glutpilot

Mobile Web-App für das WLANThermo (ESP32-Firmware). Zeigt Fühler und Restzeit, steuert Pitmaster und Alarme über **HTTP-API und MQTT**, schreibt alle Werte in **InfluxDB** und nimmt Messwerte über den **benutzerdefinierten Cloud Service** aus jedem WLAN an.

![Übersicht, Garvorgang, Garstufe wählen, Verlauf](docs/screens.png)

## Starten

```bash
git clone https://github.com/andrem1987/wlanthermo-app.git && cd wlanthermo-app
cp .env.example .env             # Adressen eintragen
mkdir -p data influx
sudo chown 1000:1000 data        # App
sudo chown 1500:1500 influx      # InfluxDB 3 Core
docker compose up -d --build
```

Danach `http://<server>:8080` am Handy öffnen und „Zum Startbildschirm hinzufügen“.

Ohne Grill ausprobieren, mit simuliertem WLANThermo im Zeitraffer:

```bash
docker compose -f compose.yml -f compose.demo.yml up -d --build
```

## Verbindung zum WLANThermo

| Weg | Liest | Steuert | Einstellung |
| --- | --- | --- | --- |
| HTTP-API | alles | ja | `WLANTHERMO_URL`, bei gesetztem Passwort `WLANTHERMO_PASSWORD` |
| MQTT | alles | ja | `MQTT_URL`, Zugangsdaten; am WLANThermo unter IoT denselben Broker eintragen |
| Eigene Cloud | nur Temperaturen und Alarmgrenzen | nein | in der App unter „Gerät“ einschalten |

Sind HTTP und MQTT eingerichtet, steuert die App über HTTP und weicht auf MQTT aus. Unter „Gerät“ lässt sich ein Weg fest wählen. Nach jedem Befehl liest die App den Wert zurück und meldet, ob er übernommen wurde.

## Von unterwegs

### Messwerte über die eigene Cloud

1. Port `8090` im Router auf den Docker-Server weiterleiten (DynDNS-Name oder feste Adresse nötig).
2. In `.env`: `CLOUD_PUBLIC_URL=http://grill.example.de:8090`, dann `docker compose up -d`.
3. In der App unter „Gerät“ den Cloud-Empfang einschalten und „Im WLANThermo eintragen“ drücken. Von Hand geht es am WLANThermo unter IoT, „Benutzerdefiniert“: Dienst aktivieren, angezeigte Adresse als Url eintragen, speichern.

Grenzen, die die Firmware vorgibt:

- **Nur `http://`.** Eine `https://`-Adresse verwirft das WLANThermo ohne Fehlermeldung. Das Token in der Adresse ist also unterwegs mitlesbar. Wer es kennt, kann falsche Temperaturen einspeisen, aber weder Daten lesen noch etwas steuern. Ein neues Token gibt es per Knopfdruck.
- **Kein Pitmaster, kein Akkustand** in den gesendeten Daten.
- **Keine Steuerung** über diesen Weg.

Port 8090 nimmt nur diese Messwerte an. Die App auf Port 8080 gehört nicht direkt ins Internet, sondern hinter HTTPS (siehe Traefik) mit `APP_PASSWORD`, oder ins VPN.

### Steuern über MQTT

Zum Steuern muss das WLANThermo einen Broker erreichen, der auch aus dem Internet zugänglich ist. Trage dessen öffentliche Adresse am WLANThermo unter IoT ein und verbinde die App mit demselben Broker. Pflicht sind Benutzer und Passwort sowie eine Zugriffsregel, die diesen Benutzer auf `WLanThermo/#` beschränkt. Die Firmware spricht MQTT ohne TLS, Passwort und Befehle sind also ebenfalls mitlesbar. Sicherer ist ein Reiserouter mit VPN nach Hause: dann funktionieren alle Wege wie im Heimnetz.

## Traefik

```bash
docker compose -f compose.yml -f compose.traefik.yml up -d
```

`TRAEFIK_HOST`, `TRAEFIK_NETWORK` und `TRAEFIK_CERTRESOLVER` stehen in `.env`. Der Cloud-Port bleibt direkt veröffentlicht. Braucht Docker Compose ab 2.24.4 (`!override`).

## InfluxDB

Mitgeliefert wird InfluxDB 3 Core, nur im internen Docker-Netz und ohne Token. Für eine eigene Instanz `COMPOSE_PROFILES` leer lassen und setzen:

| Version | Einstellung |
| --- | --- |
| 3 Core | `INFLUX_URL`, `INFLUX_DATABASE`, `INFLUX_TOKEN` |
| 2.x | `INFLUX_URL`, `INFLUX_DATABASE` = Name des vorhandenen Buckets, `INFLUX_TOKEN` |
| 1.x | `INFLUX_URL`, `INFLUX_DATABASE`, bei Bedarf `INFLUX_USER` und `INFLUX_PASSWORD` |

Messreihen: `wlanthermo_temperature` (Tag `channel`, Felder `temp`, `name`), `wlanthermo_pitmaster` (Tag `pitmaster`, Felder `value`, `set`, `mode`, `active`), `wlanthermo_system` (`rssi`, `soc`). Geschrieben wird alle 10 Sekunden. Fällt die InfluxDB aus, warten bis zu 20.000 Einträge im Speicher.

InfluxDB 3 Core begrenzt eine Abfrage auf etwa 72 Stunden. Die App teilt längere Zeiträume deshalb auf.

Garvorgänge, Notizen und Cloud-Token liegen in `data/glutpilot.json`.

## Entwicklung

```bash
npm ci
npm test
# zusätzlich gegen echten Broker und echte InfluxDB:
TEST_MQTT_URL=mqtt://127.0.0.1:1883 TEST_INFLUX_URL=http://127.0.0.1:8086 npm test
```

`server/protocol.js` beschreibt das Datenformat der Firmware. Wichtig: `setpitmaster` wertet die Position in der Liste aus, nicht die `id`. Deshalb schickt die App immer alle Pitmaster mit.

Kein offizielles Projekt von WLANThermo oder MEATER.
