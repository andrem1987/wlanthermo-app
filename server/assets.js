// Oberfläche mit Versionskennung in der Adresse: /v/<version>/js/app.js
// Die Startseite wird nie zwischengespeichert und verweist immer auf die aktuelle Version.
// Ändert sich eine Datei, ändern sich alle Adressen, und kein Handy kann alte Dateien weiterverwenden.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

const TYPES = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const VENDOR = {
  'vendor/preact.js': 'htm/preact/standalone.module.js',
  'vendor/uplot.js': 'uplot/dist/uPlot.esm.js',
  'vendor/uplot.css': 'uplot/dist/uPlot.min.css',
  'vendor/archivo.woff2': '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2',
};

export function loadAssets(root) {
  const files = new Map();
  for (const e of readdirSync(join(root, 'public'), { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const full = join(e.parentPath, e.name);
    files.set(full.slice(join(root, 'public').length + 1).replaceAll('\\', '/'), readFileSync(full));
  }
  for (const [name, src] of Object.entries(VENDOR)) files.set(name, readFileSync(join(root, 'node_modules', src)));

  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) hash.update(name).update('\0').update(files.get(name)).update('\0');
  const version = hash.digest('hex').slice(0, 10);
  const page = (name) => {
    const html = files.get(name).toString().replaceAll('__VERSION__', version);
    files.delete(name);
    return html;
  };
  return { version, index: page('index.html'), share: page('share.html'), files };
}

export function serveAssets(app, { version, index, share, files }) {
  const page = (html) => (_req, reply) => reply.header('cache-control', 'no-store').type(TYPES['.html']).send(html);
  const send = (reply, name, cache) => {
    const body = files.get(name);
    if (!body) return reply.code(404).header('cache-control', 'no-store').send({ error: 'Nicht gefunden' });
    return reply.header('cache-control', cache).type(TYPES[extname(name)] ?? 'application/octet-stream').send(body);
  };
  app.get('/', page(index));
  app.get('/index.html', page(index));
  app.get('/s/:token', page(share));
  // Eine noch offene alte Seite bekommt die aktuellen Dateien, darf sie aber nicht behalten.
  app.get('/v/:version/*', (req, reply) => send(reply, req.params['*'], req.params.version === version ? 'public, max-age=31536000, immutable' : 'no-store'));
  // Symbole und Manifest haben feste Adressen
  app.get('/*', (req, reply) => send(reply, req.params['*'], 'no-cache'));
}
