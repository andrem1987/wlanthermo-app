import { chownSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Als root gestartet: Datenordner dem App-Benutzer übergeben und root-Rechte ablegen.
 * So funktioniert auch ein Bind-Mount, den Docker selbst als root angelegt hat.
 */
export function dropPrivileges(dir, env = process.env) {
  if (process.getuid?.() !== 0) return;
  const uid = Number(env.PUID) || 1000;
  const gid = Number(env.PGID) || 1000;
  mkdirSync(dir, { recursive: true });
  try {
    for (const p of [dir, ...readdirSync(dir).filter((f) => f.startsWith('wlanthermo-app.json')).map((f) => join(dir, f))]) chownSync(p, uid, gid);
  } catch (e) {
    // z. B. Netzlaufwerke: Ob Schreiben klappt, zeigt sich beim Laden der Daten.
    console.warn(`Rechte von ${dir} nicht änderbar: ${e.message}`);
  }
  process.setgroups([gid]);
  process.setgid(gid);
  process.setuid(uid);
}
