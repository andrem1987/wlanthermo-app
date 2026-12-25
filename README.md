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

## Gargut

Unter „Gargut“ lassen sich alle Kategorien und Gargüter ändern, ergänzen, kopieren, sortieren und löschen, jeweils mit Symbol, Schema für die Position der Sonde, Garstufen, Nachgaren und Ruhezeit. Gespeichert wird auf dem Server, die Änderungen gelten also auf allen Geräten. Die mitgelieferten Gargüter lassen sich jederzeit wiederherstellen, eigene gehen dabei verloren.

Das Schema für die Sonde erkennt die App bei eigenen Gargütern aus Name und Kategorie, es lässt sich aber auch fest wählen.

Die Symbole stammen aus [Lucide](https://lucide.dev) (ISC) und [Tabler Icons](https://tabler.io/icons) (MIT), einige sind selbst gezeichnet. Lizenztexte: [docs/ICONS-LICENSES.md](docs/ICONS-LICENSES.md).

## Ausgeschaltet oder offline

Meldet sich das WLANThermo nicht mehr, zeigt die App das nach etwa 10 bis 35 Sekunden an, nur mit MQTT nach gut einer Minute und über die eigene Cloud nach etwa 75 Sekunden. Ausgeschaltet und ohne WLAN lassen sich von außen nicht unterscheiden. War der Akku zuletzt bei höchstens 10 %, vermutet die App einen leeren Akku.

Während eines Garvorgangs kommt nach zwei Minuten Ausfall eine Meldung, sonst nicht.

## Garraumfühler

Kanal öffnen, „Fühler einstellen“, „Misst den Garraum“. Beliebig viele Kanäle sind möglich, jeder mit freiem Namen (bis 30 Zeichen), Min und Max. Sie stehen oben auf der Startseite und sind bei Garvorgängen für die Restzeit wählbar.

Min und Max sind die Kanalgrenzen des WLANThermo. Die App meldet sich erst, wenn der Garraum einmal im Bereich war und ihn länger als eine Minute verlässt.

## Verbindung zum WLANThermo

| Weg | Liest | Steuert | Einstellung |
| --- | --- | --- | --- |
| HTTP-API | alles | ja | `WLANTHERMO_URL`, bei gesetztem Passwort `WLANTHERMO_PASSWORD` |
| MQTT, nur im Heimnetz oder VPN | alles | ja | `MQTT_URL`, Zugangsdaten; am WLANThermo unter IoT denselben Broker eintragen |
| Eigene Cloud | nur Temperaturen und Alarmgrenzen | nein | in der App unter „Gerät“ einschalten |

Die App nimmt immer den besten erreichbaren Weg: zuerst die HTTP-API, dann MQTT, erst danach die eigene Cloud. Auf die Cloud wechselt sie, wenn beide direkten Wege ausbleiben, und zeigt dann oben „Cloud“ an. Antwortet ein direkter Weg wieder, wechselt sie von selbst zurück.

Sind HTTP und MQTT eingerichtet, steuert die App über HTTP und weicht auf MQTT aus. Unter „Gerät“ lässt sich ein Weg fest wählen. Nach jedem Befehl liest die App den Wert zurück und meldet, ob er übernommen wurde.

## Von unterwegs

| | Temperaturen ansehen | Steuern | Verschlüsselt |
| --- | --- | --- | --- |
| Eigene Cloud | ja | nein | nein |
| VPN-Tunnel | ja | ja | ja |

Das WLANThermo selbst kann nicht verschlüsseln: Die Firmware (geprüft: v1.2.4) spricht HTTP und MQTT nur im Klartext, und über den Cloud-Dienst nimmt sie keine Steuerbefehle an. Deshalb steuert die App über das Internet nur durch einen VPN-Tunnel. **Einen MQTT-Broker für das WLANThermo bitte nicht ins Internet stellen**, Passwort und Befehle wären mitlesbar.

### Eigene Cloud: Temperaturen aus jedem WLAN

1. Port `8090` im Router auf den Docker-Server weiterleiten. Nötig sind eine öffentliche IPv4-Adresse und ein fester Name oder DynDNS. An Anschlüssen ohne eigene IPv4-Adresse (DS-Lite, CGNAT) geht das nicht.
2. In der App unter „Gerät“ die eigene Cloud einschalten und die Adresse eintragen, z. B. `grill.example.de:8090`. Alternativ `CLOUD_PUBLIC_URL` in `.env`.
3. „Am WLANThermo einrichten“ drücken, solange das Gerät im Heimnetz ist. Das füllt „Benutzerdefiniert“ aus und schaltet die offizielle Cloud ab.

Das Token in der Adresse ist unterwegs mitlesbar. Wer es kennt, kann falsche Temperaturen einspeisen, aber weder Daten lesen noch etwas steuern. Über diesen Weg funktionieren Gargut, Zieltemperatur, Restzeit, Ruhen, Hinweise und Verlauf wie zu Hause, denn das rechnet die App. Min und Max von Garraumfühlern gelten dann nur in der App. Nicht verfügbar sind Pitmaster, Akkustand und der Alarm am Gerät selbst: Dort bleiben die zuletzt eingestellten Grenzen aktiv.

Port 8090 nimmt nur diese Messwerte an. Die App auf Port 8080 gehört hinter HTTPS (siehe Traefik) mit `APP_PASSWORD` oder ins VPN.

### VPN-Tunnel: vollständig steuern, verschlüsselt

Ein kleiner Reiserouter mit WireGuard verbindet sich mit dem fremden WLAN oder dem Handy-Hotspot und baut den Tunnel nach Hause auf. Das WLANThermo hängt am WLAN des Reiserouters und merkt davon nichts.

1. WireGuard zu Hause einrichten (z. B. in der FRITZ!Box als Netzwerkkopplung oder auf dem Server) und den Reiserouter als Gegenstelle eintragen. Beide Netze brauchen verschiedene Adressbereiche, und der Docker-Server muss das Netz des Reiserouters erreichen.
2. Dem WLANThermo im Reiserouter eine feste Adresse geben, z. B. `192.168.8.50`.
3. Beide Adressen in `.env` eintragen, die App nimmt die erreichbare:

```
WLANTHERMO_URL=http://192.168.1.50,http://192.168.8.50
```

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
