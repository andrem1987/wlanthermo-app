import { html, render, useEffect, useState } from '../vendor/preact.js';
import { clock, deg, duration, etaText } from './lib.js';
import { toneOf } from './meats.js';
import { Dial } from './parts.js';

const token = location.pathname.split('/').pop();

function Shared() {
  const [c, set] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let timer;
    const load = async () => {
      clearTimeout(timer);
      let next = 10_000;
      try {
        const res = await fetch(`/api/share/${token}`);
        const d = await res.json();
        if (res.ok) { set(d); setError(null); if (d.end) next = 0; } else { set(null); setError(d.error); if (res.status === 404) next = 0; }
      } catch { setError('Gerade keine Verbindung. Die Anzeige ist nicht aktuell.'); }
      if (next) timer = setTimeout(load, next);
    };
    load();
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, []);
  if (!c) return html`<main class="scroll"><p class="empty">${error ?? 'Wird geladen …'}</p></main>`;
  const eta = c.end ? { main: 'Beendet', sub: `um ${clock(c.end)}, höchstens ${deg(c.peak)} im Kern` } : etaText({ ...c, carry: c.target - c.pull });
  return html`<header class="top"><h1>${c.name}</h1></header>
    <div class="notices">${(error || (!c.online && !c.end)) && html`<p class="problem">${error ?? 'Vom Thermometer kommen gerade keine Werte.'}</p>`}</div>
    <main class="scroll guest">
      <${Dial} large temp=${c.temp ?? c.peak} target=${c.target} pull=${c.pull} start=${c.startTemp} ambient=${c.ambient?.temp ?? null} tone=${toneOf(c.meat)} done=${c.phase === 'ready'} unit=${c.unit} />
      <p class=${`eta ph-${c.phase}`}><strong>${eta.main}</strong>${eta.sub}</p>
      <p class="guest-sub">${[c.meat, c.doneness].filter(Boolean).join(', ')}${c.meat ? '. ' : ''}Läuft seit ${duration((c.end ?? c.now) - c.start)}.</p>
    </main>`;
}
render(html`<${Shared} />`, document.getElementById('app'));
