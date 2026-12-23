import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import uPlot from '../vendor/uplot.js';
import { api, readable } from './lib.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

export function useHistory(from, to, reload) {
  const [s, set] = useState({ loading: true });
  useEffect(() => {
    let live = true;
    set((o) => ({ ...o, loading: true, error: null }));
    api('GET', `/history?from=${from}${to ? `&to=${to}` : ''}`)
      .then((data) => live && set({ data, loading: false }))
      .catch((e) => live && set({ error: e.message, loading: false }));
    return () => { live = false; };
  }, [from, to, reload]);
  return s;
}

/** Kurze Lücken verbinden, echte Messpausen offen lassen. uPlot: undefined = verbinden, null = Lücke. */
function bridge(time, values, step) {
  const out = values.slice(), max = Math.max(180_000, step * 3000);
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === null) continue;
    if (last >= 0 && time[i] - time[last] <= max) for (let k = last + 1; k < i; k++) out[k] = undefined;
    // Ohne Zwischenwert im Raster wäre die Pause unsichtbar, deshalb wird das Zeitraster vorher aufgefüllt.
    last = i;
  }
  return out;
}

function withGaps(h) {
  const time = [], idx = [];
  const max = Math.max(180_000, h.step * 3000);
  h.time.forEach((t, i) => {
    if (i && t - h.time[i - 1] > max) { time.push(h.time[i - 1] + h.step * 1000); idx.push(-1); }
    time.push(t); idx.push(i);
  });
  const col = (k) => bridge(time, idx.map((i) => (i < 0 ? null : h.series[k][i])), h.step);
  return { time, col };
}

function Plot({ time, from, to, lines, height, max, unit, onCursor, target, band }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    const axis = { stroke: css('--muted'), font: '12px Archivo, sans-serif', grid: { stroke: css('--line'), width: 1 }, ticks: { show: false } };
    const span = to - from;
    const fmt = (s) => {
      const d = new Date(s * 1000);
      const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      return span > 86_400_000 && hm === '00:00' ? d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }) : hm;
    };
    const u = new uPlot({
      width: el.clientWidth, height,
      legend: { show: false },
      cursor: { y: false, drag: { x: false, y: false }, points: { size: 9 } },
      scales: {
        x: { time: true, range: [from / 1000, to / 1000] },
        y: { range: max ? [0, max] : (_, lo, hi) => {
          if (lo === null) return [0, 100];
          const top = target ? Math.max(hi, target) : hi;
          const pad = Math.max(3, (top - lo) * 0.08);
          return [Math.floor(lo - pad), Math.ceil(top + pad)];
        } },
      },
      axes: [{ ...axis, space: 64, values: (_, v) => v.map(fmt) }, { ...axis, size: 42, space: max ? 30 : 44, values: (_, v) => v.map((x) => `${x}${unit}`) }],
      series: [{}, ...lines.map((l) => ({
        label: l.name, stroke: l.color, width: 2, dash: l.dash, points: { show: false }, fill: l.fill,
      }))],
      hooks: {
        setCursor: [(p) => onCursor?.(p.cursor.idx ?? null)],
        draw: [(p) => {
          if (band) {
            const c = p.ctx, [lo, hi] = band.map((v) => p.valToPos(v, 'y', true));
            const top = Math.max(hi, p.bbox.top), bottom = Math.min(lo, p.bbox.top + p.bbox.height);
            if (bottom > top) { c.save(); c.globalAlpha = 0.13; c.fillStyle = css('--ready'); c.fillRect(p.bbox.left, top, p.bbox.width, bottom - top); c.restore(); }
          }
          if (!target) return;
          const y = p.valToPos(target, 'y', true), c = p.ctx;
          c.save(); c.strokeStyle = css('--ember-ink'); c.lineWidth = devicePixelRatio; c.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio]);
          c.beginPath(); c.moveTo(p.bbox.left, y); c.lineTo(p.bbox.left + p.bbox.width, y); c.stroke();
          c.fillStyle = css('--ember-ink'); c.font = `${12 * devicePixelRatio}px Archivo, sans-serif`; c.textAlign = 'right';
          c.fillText(`Ziel ${target}°`, p.bbox.left + p.bbox.width - 4, y - 5 * devicePixelRatio); c.restore();
        }],
      },
    }, [time.map((t) => t / 1000), ...lines.map((l) => l.values)], el);
    const touch = (e) => {
      const r = u.over.getBoundingClientRect();
      u.setCursor({ left: Math.min(r.width, Math.max(0, e.touches[0].clientX - r.left)), top: 10 });
    };
    u.over.addEventListener('touchstart', touch, { passive: true });
    u.over.addEventListener('touchmove', touch, { passive: true });
    const ro = new ResizeObserver(() => u.setSize({ width: el.clientWidth, height }));
    ro.observe(el);
    return () => { ro.disconnect(); u.destroy(); };
  }, [time, from, to, lines, height, target, band?.join()]);
  return html`<div class="plot" ref=${ref}></div>`;
}

/** Temperaturen in einem Diagramm, Pitmaster-Leistung getrennt darunter (eigene Einheit). */
export function HistoryChart({ history, from, to, colors, names = {}, only, target, band, compact }) {
  const [off, setOff] = useState(() => new Set());
  const [cursor, setCursor] = useState(null);
  const theme = document.documentElement.dataset.theme;
  const { time, temps, outs } = useMemo(() => {
    const g = withGaps(history);
    const keep = (k) => !only || only.includes(k);
    const temps = [], outs = [];
    for (const k of Object.keys(history.series).filter(keep)) {
      const id = k.replace(/\D/g, '');
      if (k[0] === 't') temps.push({ key: k, order: Number(id), name: names[id] ?? history.names[id] ?? `Kanal ${id}`, color: readable(colors[id] ?? '#5587A2'), values: g.col(k) });
      if (k.startsWith('set')) temps.push({ key: k, order: 90 + Number(id), name: id === '0' ? 'Soll' : `Soll ${Number(id) + 1}`, color: css('--muted'), dash: [5, 5], values: g.col(k) });
      if (k.startsWith('out')) outs.push({ key: k, name: `Leistung${id === '0' ? '' : ` ${Number(id) + 1}`}`, color: css('--ember-ink'), dash: id === '0' ? undefined : [5, 5], values: g.col(k) });
    }
    return { time: g.time, temps: temps.sort((a, b) => a.order - b.order), outs };
  }, [history, theme, only?.join(), JSON.stringify(names)]);
  const shown = useMemo(() => temps.filter((l) => !off.has(l.key)), [temps, off]);
  if (!time.length || !temps.length) return html`<p class="empty">Für diesen Zeitraum gibt es keine Messwerte.</p>`;
  const at = (l) => {
    if (cursor !== null) return l.values[cursor] ?? null;
    for (let i = l.values.length - 1; i >= 0; i--) if (l.values[i] !== null && l.values[i] !== undefined) return l.values[i];
    return null;
  };
  const show = (v, u) => (v === null ? '–' : `${v.toFixed(u === '°' ? 1 : 0).replace('.', ',')}${u === '%' ? ' %' : u}`);
  const toggle = (k) => setOff((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return html`<div class="chart">
    <p class="chart-when">${cursor !== null && time[cursor]
      ? new Date(time[cursor]).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Letzte Werte'}</p>
    <ul class="legend">${temps.map((l) => html`<li key=${l.key}><button type="button" aria-pressed=${!off.has(l.key)} onClick=${() => toggle(l.key)}>
      <span class=${l.dash ? 'key dashed' : 'key'} style=${{ '--c': l.color }}></span><span class="legend-name">${l.name}</span><b>${show(at(l), '°')}</b></button></li>`)}</ul>
    <${Plot} time=${time} from=${from} to=${to} lines=${shown} height=${compact ? 190 : 270} unit="°" onCursor=${setCursor} target=${target} band=${band} />
    ${!compact && outs.length > 0 && html`<h3 class="chart-sub">Pitmaster-Leistung${outs.map((l) => html` <b>${show(at(l), '%')}</b>`)}</h3>
      <${Plot} time=${time} from=${from} to=${to} lines=${outs} height=${110} max=${100} unit="%" onCursor=${setCursor} />`}
  </div>`;
}
