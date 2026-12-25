import { html, render, useEffect, useRef, useState } from '../vendor/preact.js';
import { api, chime, clock, toast, unlockAudio, useToast } from './lib.js';
import { Battery, CloudPill, Icon, OfflineCard, OfflinePill } from './parts.js';
import { PresetsView } from './presets.js';
import { PullArea } from './pull.js';
import { CookDetail, DeviceView, Grill, History, Pitmaster, Probe } from './views.js';

const TABS = [['', 'grill', 'Grill'], ['pitmaster', 'pit', 'Pitmaster'], ['gargut', 'gargut', 'Gargut'], ['verlauf', 'verlauf', 'Verlauf'], ['geraet', 'geraet', 'Gerät']];
const parse = () => location.hash.replace(/^#\/?/, '').split('/');

function useLive() {
  const [state, set] = useState(null);
  const [link, setLink] = useState(true);
  const take = (d) => { set({ ...d, cooks: d.cooks.map((c) => ({ ...c, now: d.now })) }); setLink(true); };
  const connect = useRef(null);
  useEffect(() => {
    let es;
    const open = () => {
      es?.close();
      es = new EventSource('/api/events');
      es.onmessage = (e) => take(JSON.parse(e.data));
      es.onerror = () => { setLink(false); if (es.readyState === 2) setTimeout(open, 5000); };
    };
    connect.current = open;
    open();
    // Handys frieren Tabs ein; beim Zurückkehren frisch verbinden.
    const back = () => document.visibilityState === 'visible' && open();
    document.addEventListener('visibilitychange', back);
    return () => { es.close(); document.removeEventListener('visibilitychange', back); };
  }, []);
  /** Frische Werte direkt vom WLANThermo holen. */
  const refresh = async () => {
    const pause = new Promise((r) => { setTimeout(r, 600); }); // sonst blitzt die Anzeige nur auf
    try {
      const d = await api('POST', '/refresh');
      // Neue Version auf dem Server: gleich ganz neu laden.
      if (loaded && d.version !== loaded) { location.reload(); return; }
      take(d);
      if (!link) connect.current();
      dispatchEvent(new Event('app-refresh'));
      if (!d.online) toast('Das WLANThermo antwortet nicht');
    } catch (e) { toast(e.message, 'error'); }
    await pause;
  };
  return [state, link, refresh];
}

const loaded = document.querySelector('meta[name=app-version]')?.content;
function reload(version) {
  // Höchstens ein automatischer Versuch je Version, falls ein Proxy die alte Startseite festhält.
  try {
    if (sessionStorage.getItem('reloaded') === version) return;
    sessionStorage.setItem('reloaded', version);
  } catch { return; }
  location.reload();
}
/** Läuft auf dem Server eine neuere Oberfläche? Lädt beim nächsten Seitenwechsel oder Zurückkehren neu. */
function useUpdate(state) {
  const version = state?.version;
  const stale = Boolean(version && loaded && version !== loaded);
  useEffect(() => {
    if (!stale) return undefined;
    const go = () => document.visibilityState === 'visible' && !document.querySelector('dialog[open]') && reload(version);
    addEventListener('hashchange', go);
    document.addEventListener('visibilitychange', go);
    return () => { removeEventListener('hashchange', go); document.removeEventListener('visibilitychange', go); };
  }, [stale, version]);
  return stale;
}

/** Meldungen vom Server, bis sie bestätigt sind. Was am Handy schon weggetippt wurde, bleibt weg. */
function useEvents(state) {
  const [seen, setSeen] = useState(() => { try { return JSON.parse(localStorage.getItem('seen')) ?? []; } catch { return []; } });
  const rung = useRef(new Set());
  const open = (state?.events ?? []).filter((e) => !seen.includes(e.id));
  const key = open.map((e) => e.id).join();
  useEffect(() => {
    const fresh = open.filter((e) => !rung.current.has(e.id));
    fresh.forEach((e) => rung.current.add(e.id));
    if (fresh.length) chime();
  }, [key]);
  const dismiss = (id) => setSeen((s) => {
    const n = [...s, id].slice(-60);
    try { localStorage.setItem('seen', JSON.stringify(n)); } catch { /* gilt dann nur für diese Sitzung */ }
    return n;
  });
  return [open.slice(-4), dismiss];
}

function App() {
  const [live, link, refresh] = useLive();
  const [presets, setPresets] = useState(null);
  const rev = live?.presetsRev;
  useEffect(() => {
    if (rev === undefined || rev === presets?.rev) return;
    api('GET', '/presets').then(setPresets).catch((e) => toast(e.message, 'error'));
  }, [rev]);
  const state = live && { ...live, presets };
  const [route, setRoute] = useState(parse);
  const [note, closeNote] = useToast();
  const [events, dismiss] = useEvents(state);
  const stale = useUpdate(state);
  useEffect(() => {
    const go = () => { setRoute(parse()); document.querySelector('.scroll')?.scrollTo(0, 0); };
    addEventListener('hashchange', go);
    addEventListener('pointerdown', unlockAudio, { once: true });
    return () => removeEventListener('hashchange', go);
  }, []);

  const [page, arg] = route;
  const tab = page === 'fuehler' ? '' : page;
  const probe = page === 'fuehler' && state?.channels.find((c) => c.number === Number(arg));
  const title = probe ? (state.cooks.find((c) => c.channel === probe.number)?.name ?? probe.name) : (TABS.find(([p]) => p === tab)?.[2] ?? 'wlanthermo-app');
  const parent = page === 'fuehler' ? '#/' : page === 'verlauf' && arg ? '#/verlauf' : null;

  const offline = state?.presence.state === 'offline';
  let view;
  if (!state) view = html`<p class="empty">Verbindung wird aufgebaut …</p>`;
  else if (page === 'gargut') view = html`<${PresetsView} data=${presets} unit=${state.system?.unit ?? 'C'} onSaved=${setPresets} />`;
  else if (page === 'geraet') view = html`<${DeviceView} state=${state} />`;
  else if (page === 'verlauf') view = arg ? html`<${CookDetail} state=${state} id=${arg} />` : html`<${History} state=${state} />`;
  else if (state.presence.state === 'waiting') view = html`<p class="empty">Das WLANThermo wird gesucht …</p>`;
  else if (offline && (!state.system || (page !== 'fuehler' && !state.cooks.length))) view = html`<${OfflineCard} presence=${state.presence} now=${state.now} onCheck=${refresh} />`;
  else if (page === 'fuehler') view = html`<${Probe} key=${arg} state=${state} number=${Number(arg)} />`;
  else if (page === 'pitmaster') view = html`<${Pitmaster} state=${state} />`;
  else view = html`<${Grill} state=${state} />`;

  const problem = !link ? 'Keine Verbindung zum Server der App. Die Anzeige ist nicht aktuell.'
    : offline && state.system && (page === 'fuehler' || (state.cooks.length > 0 && ['', 'pitmaster'].includes(page))) ? `WLANThermo ist aus oder offline. Werte von ${clock(state.lastData)}.` : null;
  return html`
    <header class="top">${parent && html`<a class="back" href=${parent} aria-label="Zurück"><svg class="icon" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg></a>`}<h1>${title}</h1>
      <span class="top-state">${offline ? html`<${OfflinePill} />` : html`${state?.connection === 'cloud' && html`<${CloudPill} />`}
        ${state?.system && state.system.soc !== null && html`<${Battery} soc=${state.system.soc} charging=${state.system.charge} />`}`}</span></header>
    <div class="notices">
    ${stale && html`<div class="updatebar" role="status"><span>Neue Version verfügbar</span><button type="button" onClick=${() => location.reload()}>Aktualisieren</button></div>`}
    ${problem && !(link && events.some((e) => e.kind === 'offline')) && html`<p class="problem" role="alert">${problem}</p>`}
    ${events.map((e) => html`<div key=${e.id} class=${`eventbar ev-${e.kind}`} role="alert"><a href=${e.channel ? `#/fuehler/${e.channel}` : '#/'}>${e.text}<small>${clock(e.at)}</small></a><button type="button" onClick=${() => dismiss(e.id)}>Verstanden</button></div>`)}
    </div>
    <${PullArea} className=${problem ? 'stale' : ''} onRefresh=${refresh}>${view}</${PullArea}>
    <nav class="tabs" aria-label="Bereiche">${TABS.map(([p, icon, text]) => html`<a key=${p} href=${`#/${p}`} aria-current=${p === tab ? 'page' : null}><${Icon} name=${icon} />${text}</a>`)}</nav>
    ${note && html`<div class=${`toast ${note.kind}`} role="status" onClick=${closeNote}>${note.text}</div>`}`;
}

// iOS beachtet user-scalable=no nicht, deshalb die Zoom-Geste dort abfangen.
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });

render(html`<${App} />`, document.getElementById('app'));
