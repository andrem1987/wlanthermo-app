import { html, useEffect, useRef, useState } from '../vendor/preact.js';

const TRIGGER = 64; // so weit muss gezogen werden
const MAX = 96;

/** Scrollbereich mit „Herunterziehen und loslassen zum Aktualisieren“. */
export function PullArea({ onRefresh, className, children }) {
  const ref = useRef();
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const el = ref.current;
    let start = null, dist = 0, running = false;
    const reset = () => { start = null; dist = 0; setPull(0); };
    const down = (e) => {
      const ok = !running && e.touches.length === 1 && el.scrollTop <= 0 && !e.target.closest('input, textarea, select');
      start = ok ? { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false } : null;
    };
    const move = (e) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
      if (e.touches.length > 1 || (!start.on && (dy <= 0 || Math.abs(dx) > dy))) return reset();
      start.on = true;
      e.preventDefault();
      // Je weiter gezogen wird, desto zäher
      dist = Math.max(0, MAX * (1 - Math.exp(-dy / 110)));
      setPull(dist);
    };
    const up = async () => {
      if (!start?.on) return reset();
      const go = dist >= TRIGGER;
      reset();
      if (!go) return;
      running = true;
      setBusy(true);
      try { await latest.current(); } finally { running = false; setBusy(false); }
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', reset);
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', reset); };
  }, []);
  const f = Math.min(1, pull / TRIGGER);
  const text = busy ? 'Wird aktualisiert' : f >= 1 ? 'Loslassen zum Aktualisieren' : 'Herunterziehen zum Aktualisieren';
  return html`<main ref=${ref} class=${`scroll ${className}`}>
    <div class=${`pull ${busy ? 'is-busy' : pull ? 'is-pulling' : ''}`} style=${{ height: `${busy ? 56 : pull}px` }} role="status">
      ${(busy || pull > 8) && html`<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" class="pull-track" /><circle cx="20" cy="20" r="15" class="pull-ring" pathLength="100" stroke-dasharray=${`${busy ? 30 : f * 100} 100`} /></svg><span>${text}</span>`}
    </div>
    ${children}
  </main>`;
}
