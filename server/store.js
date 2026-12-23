import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { newToken } from './cloud.js';

/** Kleine JSON-Ablage für Garvorgänge und App-Einstellungen, atomar geschrieben. */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = join(dir, 'glutpilot.json');
    this.data = { settings: { transport: 'auto', cloud: { enabled: false, token: newToken() } }, cooks: [] };
    this.chain = Promise.resolve();
  }

  async load() {
    await mkdir(this.dir, { recursive: true });
    try {
      const d = JSON.parse(await readFile(this.file, 'utf8'));
      this.data = { settings: { ...this.data.settings, ...d.settings }, cooks: d.cooks ?? [] };
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`${this.file} ist nicht lesbar: ${e.message}`);
    }
    await this.save(); // legt fehlende Vorgaben wie das Cloud-Token dauerhaft ab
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
