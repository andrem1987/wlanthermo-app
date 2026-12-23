# wlanthermo-app

Mobile Web-App für das WLANThermo (ESP32-Firmware). Zeigt Fühler und Restzeit, steuert Pitmaster und Alarme über **HTTP-API und MQTT**, schreibt alle Werte in deine **InfluxDB** (Version 2 oder 3) und nimmt Messwerte über den **benutzerdefinierten Cloud Service** aus jedem WLAN an.

![Übersicht, Garvorgang, Garstufe wählen, Verlauf](docs/screens.png)

## Starten

```bash
git clone https://github.com/andrem1987/wlanthermo-app.git && cd wlanthermo-app
cp .env.example .env             # Adressen eintragen
docker compose up -d --build
```

Der Ordner `data` entsteht beim ersten Start mit den passenden Rechten.

Danach `http://<server>:8080` am Handy öffnen und „Zum Startbildschirm hinzufügen“.

Ohne Grill ausprobieren, mit simuliertem WLANThermo im Zeitraffer:

```bash
docker compose -f compose.yml -f compose.demo.yml up -d --build
```

Die Demo schreibt nach `wlanthermo_demo`, damit deine echten Daten sauber bleiben. Bei InfluxDB 2 diesen Bucket vorher anlegen.

## Garvorgang

1. Fleisch, Stück und Garstufe wählen oder eine eigene Zieltemperatur einstellen.
2. **Restzeit** und voraussichtliche Uhrzeit erscheinen nach etwa fünf Minuten, 5 Minuten vorher kommt eine Meldung.
3. **Vom Grill nehmen:** Bei Stücken, die nachgaren, meldet sich die App einige Grad vor dem Ziel. Markierung im Ring.
4. **Ruhen:** Fühler stecken lassen. Die App zählt die Ruhezeit und warnt, falls der Kern das Ziel nicht mehr erreicht.

Dazu kommen eigene **Hinweise** (Kern, Garraum zu heiß oder zu kalt, Zeit, regelmäßig), ein **Link zum Teilen** nur zum Ansehen und **Nochmal garen** mit allen Einstellungen aus dem Verlauf.

Meldungen erscheinen und klingen nur bei geöffneter App. Bei gesperrtem Handy meldet sich das WLANThermo selbst, wenn beim Start „Alarm am WLANThermo setzen“ aktiv ist. Eigene Hinweise kennt es nicht.

Geteilte Links (`/s/...`) und die Dateien der Oberfläche sind auch bei gesetztem `APP_PASSWORD` ohne Anmeldung lesbar, alles andere nicht.

## Garraumfühler

Kanal öffnen, „Fühler einstellen“, „Misst den Garraum“. Beliebig viele Kanäle sind möglich, jeder mit freiem Namen (bis 30 Zeichen), Min und Max. Sie stehen oben auf der Startseite und sind bei Garvorgängen für die Restzeit wählbar.

Min und Max sind die Kanalgrenzen des WLANThermo. Die App meldet sich erst, wenn der Garraum einmal im Bereich war und ihn länger als eine Minute verlässt.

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

Die App bringt keine eigene Datenbank mit, sondern nutzt eine vorhandene InfluxDB. Ohne `INFLUX_URL` läuft sie auch, dann aber ohne Verlauf.

| | InfluxDB 2 | InfluxDB 3 |
| --- | --- | --- |
| `INFLUX_URL` | z. B. `http://192.168.1.10:8086` | z. B. `http://192.168.1.10:8181` |
| `INFLUX_DATABASE` | Name des Buckets, vorher anlegen | Name der Datenbank, entsteht beim ersten Schreiben |
| `INFLUX_TOKEN` | API-Token mit Lese- und Schreibrecht für den Bucket | Token mit Zugriff auf die Datenbank |

Die Adresse muss aus dem Container erreichbar sein, `localhost` geht nicht. Ob es klappt, zeigt die App unter „Gerät“.

Findet Version 2 einen vorhandenen Bucket nicht, fehlt bei ihm die DBRP-Zuordnung (möglich bei Buckets aus alten Versionen). Anlegen mit `influx v1 dbrp create --db wlanthermo --rp autogen --bucket-id <id> --default`.

Messreihen: `wlanthermo_temperature` (Tag `channel`, Felder `temp`, `name`), `wlanthermo_pitmaster` (Tag `pitmaster`, Felder `value`, `set`, `mode`, `active`), `wlanthermo_system` (`rssi`, `soc`). Geschrieben wird alle 10 Sekunden. Fällt die InfluxDB aus, warten bis zu 20.000 Einträge im Speicher.

InfluxDB 3 Core begrenzt eine Abfrage auf etwa 72 Stunden. Die App teilt längere Zeiträume deshalb auf.

Garvorgänge, Notizen und Cloud-Token liegen in `data/wlanthermo-app.json`.

## Entwicklung

```bash
npm ci
npm test
# zusätzlich gegen echten Broker und echte InfluxDB:
TEST_MQTT_URL=mqtt://127.0.0.1:1883 TEST_INFLUX_URL=http://127.0.0.1:8086 TEST_INFLUX_DATABASE=test TEST_INFLUX_TOKEN=... npm test
```

Die Oberfläche braucht keinen Build-Schritt. Der Server bildet beim Start eine Prüfsumme über alle Dateien und setzt sie in deren Adressen ein (`server/assets.js`). Offene Seiten erkennen daran eine neue Version und laden neu.

`server/protocol.js` beschreibt das Datenformat der Firmware. Wichtig: `setpitmaster` wertet die Position in der Liste aus, nicht die `id`. Deshalb schickt die App immer alle Pitmaster mit.

Kein offizielles Projekt von WLANThermo oder MEATER.
