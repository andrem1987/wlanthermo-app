import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { newToken } from './cloud.js';

/** Kleine JSON-Ablage für Garvorgänge und App-Einstellungen, atomar geschrieben. */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'wlanthermo-app.json');
    this.data = { settings: { transport: 'auto', cloud: { enabled: false, token: newToken(), publicUrl: '' } }, cooks: [] };
    this.chain = Promise.resolve();
  }

  async load() {
    await mkdir(this.dir, { recursive: true });
    try {
      const d = JSON.parse(await readFile(this.file, 'utf8'));
      this.data = { settings: { ...this.data.settings, ...d.settings, cloud: { ...this.data.settings.cloud, ...d.settings?.cloud } }, cooks: d.cooks ?? [], presets: d.presets ?? null, lastSeen: d.lastSeen ?? null };
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`${this.file} ist nicht lesbar: ${e.message}`);
    }
    try {
      await this.save(); // legt fehlende Vorgaben wie das Cloud-Token dauerhaft ab
    } catch (e) {
      if (!['EACCES', 'EPERM', 'EROFS'].includes(e.code)) throw e;
      throw new Error(`Kein Schreibrecht im Datenordner ${this.dir} (Benutzer ${process.getuid?.()}). Auf dem Server: sudo chown -R ${process.getuid?.()}:${process.getgid?.()} <Datenordner>`);
    }
    return this;
  }

  save() {
    const run = async () => {
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, JSON.stringify(this.data, null, 2));
      await rename(tmp, this.file);
    };
    const p = this.chain.then(run);
    this.chain = p.catch(() => {});
    return p;
  }
}
