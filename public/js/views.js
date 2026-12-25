import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { HistoryChart, useHistory } from './chart.js';
import { AddAlert, EditChannel, EditCook, RepeatCook, ShareCook, StartCook, alertText } from './cook.js';
import { api, chime, clock, command, day, deg, duration, etaText, readable, toast, unlockAudio, useBusy, useTick } from './lib.js';
import { FoodIcon, ICONS } from './icons.js';
import { ProbeScheme, SCHEMES } from './probe.js';
import { Dial, PIT_TEXT, PitBar, PitDial, Segments, Slot, Stepper, pitState } from './parts.js';

const HOUR = 3_600_000;
const pitNames = (s) => Object.fromEntries(s.channels.filter((c) => c.pit).map((c) => [c.number, c.name]));
const colorMap = (s) => Object.fromEntries(s.channels.map((c) => [c.number, c.color]));
const outOfRange = (c) => c.alarm > 0 && c.temp !== null && (c.temp >= c.max || c.temp <= c.min);
const MODES = { off: 'Aus', manual: 'Manuell', auto: 'Automatik' };

// ---------- Übersicht ----------
/** Garraumfühler und laufende Pitmaster oben auf der Startseite. */
function PitStrip({ state }) {
  const pmOf = (c) => state.pitmasters.find((p) => p.typ !== 'off' && p.channel === c.number);
  return state.channels.filter((c) => (c.pit && c.temp !== null) || pmOf(c)).map((c) => {
    const pm = pmOf(c);
    const st = pitState(c);
    return html`<a key=${c.number} class="pitstrip" style=${{ borderColor: readable(c.color) }} href=${c.pit ? `#/fuehler/${c.number}` : '#/pitmaster'}>
      <span class="pit-name">${c.name}</span>
      <span class="pit-temp">${deg(c.temp)}</span>
      ${c.pit && c.temp !== null && html`<${PitBar} c=${c} /><span class="pit-set">Min ${deg(c.min)}, Max ${deg(c.max)}</span><span class=${`pit-word pit-${st}`}>${PIT_TEXT[st]}</span>`}
      ${pm && html`<span class="pit-set">${pm.typ === 'auto' ? `Soll ${deg(pm.set)}` : 'Manuell'}</span>
        <span class="pit-out"><span class="meter"><i style=${{ width: `${pm.value}%` }}></i></span>${Math.round(pm.value)} %</span>`}
    </a>`;
  });
}

// Startet eingeklappt, bleibt beim Zurückkommen aus einem Kanal aber so, wie man es verlassen hat.
let freeOpen = false;
function FreeChannels({ channels }) {
  const [open, setOpen] = useState(freeOpen);
  const ref = useRef();
  const toggle = () => { freeOpen = !open; setOpen(freeOpen); };
  useEffect(() => { if (open) ref.current.scrollIntoView({ block: 'nearest' }); }, [open]);
  return html`<section class="free" ref=${ref}>
    <button type="button" class="free-head" aria-expanded=${open} onClick=${toggle}>
      <span>Nicht gesteckt</span><b>${channels.length}</b><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg></button>
    ${open && html`<ul class="slots">${channels.map((c) => html`<li key=${c.number}><a class="slot" href=${`#/fuehler/${c.number}`}>
      <${Slot} number=${c.number} color=${readable(c.color)} />
      <span class="slot-name">${c.name}</span></a></li>`)}</ul>`}</section>`;
}

export function Grill({ state }) {
  const on = state.channels.filter((c) => c.temp !== null);
  const off = state.channels.filter((c) => c.temp === null);
  const pit = new Set(state.pitmasters.filter((p) => p.typ === 'auto').map((p) => p.channel));
  const cookOf = (c) => state.cooks.find((k) => k.channel === c.number);
  const list = on.filter((c) => (!pit.has(c.number) && !c.pit) || cookOf(c)).sort((a, b) => Boolean(cookOf(b)) - Boolean(cookOf(a)) || a.number - b.number);
  return html`<div class="home"><${PitStrip} state=${state} />
    ${!on.length && html`<div class="empty"><p>Kein Fühler gesteckt.</p><p>Sobald ein Fühler am WLANThermo Werte liefert, erscheint er hier.</p></div>`}
    <ul class="probes">${list.map((c) => {
      const k = cookOf(c);
      const eta = k && etaText(k);
      return html`<li key=${c.number}><a class="probe" href=${`#/fuehler/${c.number}`}>
        <${Dial} temp=${c.temp} target=${k?.target} start=${k?.startTemp} pull=${k?.pull} tone=${k?.tone} done=${k?.phase === 'ready'} unit=${state.system.unit} />
        <span class="probe-text">
          <span class="probe-name">${ICONS[k?.icon] ? html`<${FoodIcon} name=${k.icon} color=${readable(c.color)} />` : html`<i class="dot" style=${{ background: readable(c.color) }}></i>`}${k ? k.name : c.name}</span>
          ${k ? html`<strong class=${`ph-${k.phase}`}>${eta.main}</strong><span>${eta.sub}</span><span>Ziel ${deg(k.target)}${k.doneness ? `, ${k.doneness}` : ''}</span>`
            : html`<span>Kein Garvorgang</span><span>Kanal ${c.number}</span>`}
          ${outOfRange(c) && !(k && !state.controllable) && (!k || k.phase === 'cook') && html`<span class="warn">${c.temp >= c.max ? `Über ${deg(c.max)}` : `Unter ${deg(c.min)}`}</span>`}
        </span></a></li>`;
    })}</ul>
    ${off.length > 0 && html`<${FreeChannels} channels=${off} />`}</div>`;
}

// ---------- Einzelner Fühler ----------
export function Probe({ state, number }) {
  const [sheet, setSheet] = useState(null);
  const [busy, run] = useBusy();
  const c = state.channels.find((x) => x.number === number);
  const cook = state.cooks.find((k) => k.channel === number);
  const tick = useTick();
  const [from, to] = useMemo(() => {
    const now = Date.now();
    return [Math.max(cook ? cook.start - 5 * 60_000 : 0, now - 12 * HOUR, cook ? 0 : now - 2 * HOUR), now];
  }, [cook?.id, tick]);
  const hist = useHistory(from, null, tick);
  if (!c) return html`<p class="empty">Diesen Kanal gibt es nicht. <a href="#/">Zur Übersicht</a></p>`;

  const pm = state.pitmasters.find((p) => p.typ === 'auto' && p.channel === number);
  const eta = cook && etaText(cook);
  const amb = cook?.ambient;
  const finish = () => confirm('Garvorgang beenden? Du findest ihn danach im Verlauf.') && run(async () => {
    await api('PATCH', `/cooks/${cook.id}`, { end: true });
    toast('Garvorgang beendet');
    location.hash = `#/verlauf/${cook.id}`;
  });
  const act = (what, msg) => run(async () => { await api('POST', `/cooks/${cook.id}/${what}`); toast(msg); });
  const main = !cook ? null : cook.phase === 'pull' || (cook.phase === 'ready' && !cook.restAt && cook.restMin > 0)
    ? html`<button class="btn" type="button" disabled=${busy} onClick=${() => act('rest', 'Ruhezeit läuft')}>Liegt jetzt zum Ruhen</button>`
    : cook.phase === 'short' ? html`<button class="btn" type="button" disabled=${busy} onClick=${() => act('resume', 'Gart weiter bis zum Ziel')}>Zurück auf den Grill</button>` : null;
  return html`<section class="detail">
    <div class="detail-top">
      ${c.pit ? html`<${PitDial} c=${c} />` : html`<${Dial} large temp=${c.temp} target=${cook?.target ?? pm?.set} pull=${cook?.pull} start=${cook?.startTemp} ambient=${amb?.temp ?? null} tone=${cook?.tone} done=${cook?.phase === 'ready'} unit=${state.system.unit} />`}
      ${c.pit && c.temp !== null && html`<p class=${`eta pit-${pitState(c)}`}><strong>${PIT_TEXT[pitState(c)]}</strong>${pm ? `Pitmaster regelt auf ${deg(pm.set)}` : 'Garraum'}</p>`}
      ${cook && html`<p class=${`eta ph-${cook.phase}`}><strong>${eta.main}</strong>${eta.sub}</p>`}
      ${c.temp === null && !cook && html`<p class="eta"><strong>Kein Fühler gesteckt</strong>Einstecken, dann erscheinen hier die Messwerte</p>`}
      ${pm && !cook && !c.pit && c.temp !== null && html`<p class="eta"><strong>Garraum</strong>Pitmaster regelt auf ${deg(pm.set)}</p>`}
      <div class="actions">
        ${main && html`<div class="action-main">${main}</div>`}
        ${cook ? html`<button class=${`btn ${main ? 'btn-second' : ''}`} type="button" onClick=${() => setSheet('cook')}>Ziel ändern</button>
            <button class="btn btn-second" type="button" onClick=${() => setSheet('share')}>Teilen</button>
            <button class="btn btn-second" type="button" disabled=${busy} onClick=${finish}>Beenden</button>`
          : c.temp !== null && !c.pit && html`<button class="btn" type="button" disabled=${!state.online} onClick=${() => setSheet('start')}>Garvorgang starten</button>`}
        <button class=${`btn ${c.pit ? '' : 'btn-second'}`} type="button" onClick=${() => setSheet('channel')}>${c.pit ? 'Name, Min und Max ändern' : 'Fühler einstellen'}</button>
      </div>
    </div>
    <div class="detail-side">
      ${SCHEMES[cook?.probe] && html`<details><summary>So sitzt die Sonde richtig</summary><${ProbeScheme} name=${cook.probe} tone=${cook.tone} /></details>`}
      ${cook && html`<section class="alerts"><header><h2>Hinweise</h2><button class="btn-text" type="button" onClick=${() => setSheet('alert')}>Hinzufügen</button></header>
        ${!cook.alerts.length && html`<p class="hint">Lass dich zum Beispiel erinnern, das Fleisch einzusprühen oder Kohle nachzulegen.</p>`}
        <ul>${cook.alerts.map((a) => html`<li key=${a.id}><span><b>${a.label || alertText(a)}</b>${a.label ? alertText(a) : ''}${a.firedAt && a.firedAt > cook.start ? `${a.label ? ', ' : ''}zuletzt ${clock(a.firedAt)}` : ''}</span>
          <button type="button" class="btn-quiet" aria-label=${`Hinweis ${a.label || alertText(a)} entfernen`} onClick=${() => run(() => api('DELETE', `/cooks/${cook.id}/alerts/${a.id}`))}>Entfernen</button></li>`)}</ul></section>`}
      <dl class="facts">
        ${cook && html`<div><dt>Läuft seit</dt><dd>${duration(state.now - cook.start)}</dd></div>`}
        ${cook?.eta.perHour !== undefined && html`<div><dt>Anstieg</dt><dd>${deg(cook.eta.perHour, 1)} pro Std</dd></div>`}
        ${cook?.carry > 0 && html`<div><dt>Vom Grill bei</dt><dd>${deg(cook.pull)}</dd></div>`}
        <div><dt>${c.pit?.local ? 'Grenzen, nur in der App' : 'Alarmgrenzen'}</dt><dd>${deg(c.min)} bis ${deg(c.max)}</dd></div>
        <div><dt>Alarm am Gerät</dt><dd>${['Aus', 'Push', 'Summer', 'Push und Summer'][c.alarm]}</dd></div>
      </dl>
      ${hist.data && html`<${HistoryChart} history=${hist.data} from=${from} to=${to} colors=${colorMap(state)} names=${pitNames(state)} compact target=${cook?.target}
        band=${c.pit ? [c.min, c.max] : null} only=${[`t${number}`, ...(amb ? [`t${amb.number}`] : []), ...(pm ? [`set${pm.id}`] : [])]} />`}
      ${hist.error && html`<p class="empty">${hist.error}</p>`}
    </div>
    ${sheet === 'start' && html`<${StartCook} state=${state} channel=${c} onClose=${() => setSheet(null)} />`}
    ${sheet === 'cook' && cook && html`<${EditCook} state=${state} cook=${cook} unit=${state.system.unit} onClose=${() => setSheet(null)} />`}
    ${sheet === 'alert' && cook && html`<${AddAlert} cook=${cook} unit=${state.system.unit} onClose=${() => setSheet(null)} />`}
    ${sheet === 'share' && cook && html`<${ShareCook} cook=${cook} onClose=${() => setSheet(null)} />`}
    ${sheet === 'channel' && html`<${EditChannel} remote=${!state.controllable} channel=${c} unit=${state.system.unit} busyCook=${Boolean(cook)} sensors=${state.info?.sensors ?? []} onClose=${() => setSheet(null)} />`}
  </section>`;
}

// ---------- Pitmaster ----------
function PitCard({ state, pm, many }) {
  const [draft, setDraft] = useState({});
  const [busy, run] = useBusy();
  const d = { ...pm, ...draft };
  const set = (k, v) => setDraft((o) => { const n = { ...o, [k]: v }; if (v === pm[k]) delete n[k]; return n; });
  const dirty = Object.keys(draft).length > 0;
  const cur = state.channels.find((c) => c.number === pm.channel);
  const send = () => run(async () => {
    const patch = d.typ === 'off' ? { typ: 'off' } : { typ: d.typ, channel: d.channel, pid: d.pid, ...(d.typ === 'auto' ? { set: d.set } : { value: d.value }) };
    await command(`/pitmasters/${pm.id}`, patch, draft.typ === 'off' ? 'Pitmaster ausgeschaltet' : 'Pitmaster eingestellt');
    setDraft({});
  });
  const action = draft.typ === 'off' ? 'Pitmaster ausschalten' : draft.typ ? `${MODES[draft.typ]} starten` : 'Änderungen übernehmen';
  const pids = state.info?.pids ?? [];
  return html`<section class="panel">
    <header class="pm-head"><h2>${many ? `Pitmaster ${pm.id + 1}` : 'Pitmaster'}</h2><span>${MODES[pm.typ]}</span></header>
    <div class="pm-live">
      <div><b>${deg(cur?.temp ?? null, 1)}</b>${cur?.name ?? 'Garraum'}</div>
      <div><b>${pm.typ === 'auto' ? deg(pm.set) : '–'}</b>Soll</div>
      <div><b>${Math.round(pm.value)} %</b>Leistung</div>
    </div>
    <span class="meter meter-l"><i style=${{ width: `${pm.value}%` }}></i></span>
    <${Segments} label="Betriebsart" value=${d.typ} options=${Object.entries(MODES)} onChange=${(v) => set('typ', v)} />
    ${d.typ === 'auto' && html`<h3>Solltemperatur</h3>
      <${Stepper} label="Solltemperatur" value=${d.set} min=${0} max=${state.system.unit === 'F' ? 750 : 400} onChange=${(v) => set('set', v)} />
      <label class="field">Garraumfühler<select value=${d.channel} onChange=${(e) => set('channel', Number(e.target.value))}>
        ${state.channels.map((c) => html`<option key=${c.number} value=${c.number} disabled=${c.temp === null}>${c.name}${c.temp === null ? ' (nicht gesteckt)' : ''}</option>`)}</select></label>`}
    ${d.typ === 'manual' && html`<label class="field slider">Leistung <output>${Math.round(d.value)} %</output>
      <input type="range" min="0" max="100" value=${Math.round(d.value)} onInput=${(e) => set('value', Number(e.target.value))} /></label>`}
    ${d.typ !== 'off' && pids.length > 0 && html`<label class="field">Regelprofil<select value=${d.pid} onChange=${(e) => set('pid', Number(e.target.value))}>
      ${pids.map((p) => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}</select></label>`}
    ${dirty && html`<div class="actions"><button class="btn" type="button" disabled=${busy || !state.controllable} onClick=${send}>${busy ? 'Wird gesendet …' : action}</button>
      <button class="btn btn-second" type="button" disabled=${busy} onClick=${() => setDraft({})}>Verwerfen</button></div>`}
  </section>`;
}
export function Pitmaster({ state }) {
  if (!state.pitmasters.length && state.via === 'cloud') {
    return html`<div class="empty"><p>Über den Cloud-Weg schickt das WLANThermo nur Temperaturen, keinen Pitmaster.</p><p>Steuern geht unterwegs nur über einen VPN-Tunnel, weil das WLANThermo selbst nicht verschlüsseln kann. Mehr dazu in der Anleitung unter „Von unterwegs“.</p></div>`;
  }
  if (!state.pitmasters.length) return html`<p class="empty">Dieses WLANThermo meldet keinen Pitmaster.</p>`;
  return html`<div class="panels">${state.pitmasters.map((p) => html`<${PitCard} key=${p.id} state=${state} pm=${p} many=${state.pitmasters.length > 1} />`)}</div>`;
}

// ---------- Verlauf ----------
const RANGES = [[1, '1 Std'], [6, '6 Std'], [24, '24 Std'], [72, '3 Tage']];
export function History({ state }) {
  const [hours, setHours] = useState(6);
  const tick = useTick();
  const [cooks, setCooks] = useState(null);
  useEffect(() => { api('GET', '/cooks').then(setCooks).catch((e) => toast(e.message, 'error')); }, [state.cooks.length, tick]);
  const [from, to] = useMemo(() => [Date.now() - hours * HOUR, Date.now()], [hours, tick]);
  const h = useHistory(from, null, tick);
  return html`<div class="history">
    <section>
      <${Segments} label="Zeitraum" value=${hours} options=${RANGES} onChange=${setHours} />
      ${h.error && html`<p class="empty">${h.error}</p>`}
      ${h.data ? html`<${HistoryChart} history=${h.data} from=${from} to=${to} colors=${colorMap(state)} names=${pitNames(state)} />` : h.loading && html`<p class="empty">Verlauf wird geladen …</p>`}
      ${h.data?.time.length > 0 && html`<p><a class="link" href=${`/api/history.csv?from=${from}`} download>Zeitraum als CSV herunterladen</a></p>`}
    </section>
    <section><h2>Garvorgänge</h2>
      ${cooks && !cooks.length && html`<p class="empty">Noch keine. Starte einen Garvorgang auf einem Fühler, dann kannst du ihn hier später vergleichen.</p>`}
      <ul class="cooks">${cooks?.map((c) => html`<li key=${c.id}><a href=${`#/verlauf/${c.id}`}>
        <${FoodIcon} name=${ICONS[c.icon] ? c.icon : 'barbecue'} /><span><b>${c.name}</b>${day(c.start)}, ${clock(c.start)}</span>
        <span class="cook-right"><b>${deg(c.target)}</b>${c.end ? duration(c.end - c.start) : 'läuft'}</span></a></li>`)}</ul>
    </section></div>`;
}

const range = (values) => {
  const v = values?.filter((x) => x !== null) ?? [];
  return v.length ? { min: Math.min(...v), max: Math.max(...v), avg: v.reduce((a, b) => a + b, 0) / v.length } : null;
};
export function CookDetail({ state, id }) {
  const [cook, setCook] = useState(null);
  const [error, setError] = useState(null);
  const [busy, run] = useBusy();
  useEffect(() => { api('GET', '/cooks').then((l) => { const c = l.find((x) => x.id === id); if (c) setCook(c); else setError('Diesen Garvorgang gibt es nicht mehr.'); }).catch((e) => setError(e.message)); }, [id]);
  if (error) return html`<p class="empty">${error} <a href="#/verlauf">Zum Verlauf</a></p>`;
  if (!cook) return html`<p class="empty">Wird geladen …</p>`;
  return html`<${CookReport} key=${id} ...${{ state, cook, setCook, busy, run }} />`;
}
function CookReport({ state, cook, setCook, busy, run }) {
  const tick = useTick();
  const now = useMemo(() => Date.now(), [tick]);
  const [sheet, setSheet] = useState(null);
  const from = cook.start, to = cook.end ?? now;
  const h = useHistory(from, to, cook.end ? 0 : tick);
  const amb = cook.ambientChannel;
  const core = range(h.data?.series[`t${cook.channel}`]);
  const pit = amb ? range(h.data?.series[`t${amb}`]) : null;
  const patch = (b, msg) => run(async () => { setCook(await api('PATCH', `/cooks/${cook.id}`, b)); if (msg) toast(msg); });
  const remove = () => confirm(`„${cook.name}“ aus der Liste löschen? Die Messwerte bleiben in der InfluxDB.`) && run(async () => {
    await api('DELETE', `/cooks/${cook.id}`); toast('Garvorgang gelöscht'); location.hash = '#/verlauf';
  });
  return html`<div class="report">
    <h2>${cook.name}</h2>
    <p class="report-sub">${[cook.meat, cook.doneness].filter(Boolean).join(', ')}${cook.meat ? '. ' : ''}${day(cook.start)}, ${clock(cook.start)} bis ${cook.end ? clock(cook.end) : 'jetzt'}</p>
    <dl class="facts">
      <div><dt>Dauer</dt><dd>${duration(to - from)}</dd></div>
      <div><dt>Ziel ${deg(cook.target)}</dt><dd>${cook.reachedAt ? `nach ${duration(cook.reachedAt - cook.start)}` : 'nicht erreicht'}</dd></div>
      ${cook.restAt && html`<div><dt>Geruht</dt><dd>${duration(to - cook.restAt)}</dd></div>`}
      <div><dt>Kern</dt><dd>${core ? `${deg(cook.startTemp ?? core.min)} auf ${deg(core.max)}` : '–'}</dd></div>
      ${pit && html`<div><dt>Garraum im Mittel</dt><dd>${deg(pit.avg)}</dd></div><div><dt>Garraum von bis</dt><dd>${deg(pit.min)} bis ${deg(pit.max)}</dd></div>`}
    </dl>
    ${h.error && html`<p class="empty">${h.error}</p>`}
    ${h.data && html`<${HistoryChart} history=${h.data} from=${from} to=${to} colors=${colorMap(state)} names=${pitNames(state)} target=${cook.target} />`}
    <label class="field">Notizen<textarea rows="4" maxlength="2000" placeholder="Holz, Rub, Ruhezeit, was beim nächsten Mal anders wird" onChange=${(e) => patch({ note: e.target.value }, 'Notiz gespeichert')}>${cook.note}</textarea></label>
    <div class="actions">
      ${cook.end && html`<div class="action-main"><button class="btn" type="button" disabled=${!state.online} onClick=${() => setSheet('repeat')}>Nochmal garen</button></div>
        <button class="btn btn-second" type="button" onClick=${() => setSheet('share')}>Teilen</button>`}
      <a class="btn btn-second" href=${`/api/history.csv?from=${from}&to=${to}`} download>Als CSV herunterladen</a>
      ${!cook.end && html`<button class="btn btn-second" type="button" disabled=${busy} onClick=${() => patch({ end: true }, 'Garvorgang beendet')}>Beenden</button>`}
      <button class="btn btn-danger" type="button" disabled=${busy} onClick=${remove}>Löschen</button>
    </div>
    ${sheet === 'repeat' && html`<${RepeatCook} state=${state} cook=${cook} onClose=${(done, ch) => { setSheet(null); if (done) location.hash = `#/fuehler/${ch.number}`; }} />`}
    ${sheet === 'share' && html`<${ShareCook} cook=${cook} onClose=${() => { setSheet(null); patch({}); }} />`}</div>`;
}

// ---------- Gerät ----------
function CloudPanel({ state }) {
  const c = state.settings.cloud;
  const { lastMessage, interval } = state.links.cloud;
  const [busy, run] = useBusy();
  const [addr, setAddr] = useState((state.cloud.publicUrl || '').replace('http://', ''));
  const base = state.cloud.publicUrl || `http://${location.hostname}:${state.cloud.port}`;
  const url = `${base}/cloud/${c.token}`;
  const dev = state.info?.cloud;
  const installed = dev?.on && dev.url === url && !dev.official;
  const put = (b, msg) => run(async () => { const r = await api('PUT', '/cloud', b); toast(msg); return r; });
  const saveAddr = async () => { const r = await put({ publicUrl: addr }, 'Adresse gespeichert'); if (r) setAddr(r.publicUrl.replace('http://', '')); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Adresse kopiert'); } catch { toast('Bitte die Adresse markieren und von Hand kopieren', 'error'); }
  };
  const fresh = lastMessage && state.now - lastMessage < Math.max(3 * interval * 1000, 90_000);
  return html`<section class="panel"><h2>Eigene Cloud</h2>
    <label class="check"><input type="checkbox" checked=${c.enabled} disabled=${busy} onChange=${(e) => put({ enabled: e.target.checked }, e.target.checked ? 'Eigene Cloud eingeschaltet' : 'Eigene Cloud ausgeschaltet')} />
      <span>Eigene Cloud verwenden<small>Das WLANThermo schickt seine Temperaturen aus jedem WLAN hierher statt an die offizielle Cloud.</small></span></label>
    ${c.enabled && html`
      <ul class="links"><${Link} name="Messwerte" on=${Boolean(lastMessage)} ok=${fresh} text=${lastMessage ? `Zuletzt empfangen ${clock(lastMessage)}` : 'Noch nichts angekommen'} /></ul>
      <label class="field">Deine Adresse im Internet<input value=${addr} inputmode="url" autocapitalize="none" autocorrect="off" placeholder=${`grill.example.de:${state.cloud.port}`} onInput=${(e) => setAddr(e.target.value)} /></label>
      ${addr !== (state.cloud.publicUrl || '').replace('http://', '') && html`<button class="btn" type="button" disabled=${busy} onClick=${saveAddr}>Adresse speichern</button>`}
      <p class="hint">${state.cloud.publicUrl ? `Test: Handy ins Mobilfunknetz, dann ${base} öffnen.` : 'Ohne Adresse funktioniert der Empfang nur im Heimnetz.'} Port ${state.cloud.port} muss im Router auf den Server weitergeleitet sein.</p>
      <button class="btn" type="button" disabled=${busy || installed || !state.controllable} onClick=${() => run(() => command('/cloud/connect', { base }, 'WLANThermo ist eingerichtet'))}>${busy ? 'Bitte warten …' : installed ? 'WLANThermo ist eingerichtet' : 'Am WLANThermo einrichten'}</button>
      ${!installed && html`<p class="hint">Trägt die Url unter „Benutzerdefiniert“ ein und schaltet die offizielle Cloud ab. ${state.controllable ? '' : 'Geht nur, wenn die App das WLANThermo gerade erreicht.'}</p>`}
      <details><summary>Von Hand eintragen</summary>
        <label class="field">Url für „Benutzerdefiniert“<textarea rows="3" readonly onFocus=${(e) => e.target.select()} value=${url}></textarea></label>
        <div class="actions"><button class="btn btn-second" type="button" onClick=${copy}>Kopieren</button>
          <button class="btn btn-second" type="button" disabled=${busy} onClick=${() => confirm('Neues Token erzeugen? Die bisherige Url gilt dann nicht mehr und das WLANThermo muss neu eingerichtet werden.') && put({ renew: true }, 'Neues Token erzeugt')}>Token erneuern</button></div></details>
      <p class="hint">Unterwegs funktionieren Gargut, Ziel, Restzeit, Hinweise und Verlauf. Pitmaster und Alarm am Gerät brauchen einen VPN-Tunnel, siehe Anleitung.</p>`}
  </section>`;
}
function Link({ name, on, ok, text }) {
  return html`<li class=${on ? (ok ? 'ok' : 'bad') : 'idle'}><b>${name}</b><span>${text}</span></li>`;
}
export function DeviceView({ state }) {
  const { http, mqtt, influx } = state.links;
  const s = state.system, i = state.info;
  const [busy, run] = useBusy();
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const pick = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* nur für diese Sitzung */ } setTheme(t); };
  return html`<div class="panels">
    <section class="panel"><h2>Verbindungen</h2>
      <ul class="links">
        <${Link} name="HTTP-API" on=${http.enabled} ok=${http.ok} text=${!http.enabled ? 'Nicht eingerichtet (WLANTHERMO_URL)' : http.ok ? 'Verbunden' : http.error || 'Wird geprüft …'} />
        <${Link} name="MQTT" on=${mqtt.enabled} ok=${mqtt.connected} text=${!mqtt.enabled ? 'Nicht eingerichtet (MQTT_URL)' : !mqtt.connected ? mqtt.error || 'Wird verbunden …' : mqtt.lastMessage ? `Verbunden, letzte Nachricht ${clock(mqtt.lastMessage)}` : 'Verbunden, noch keine Nachricht vom WLANThermo'} />
        <${Link} name="InfluxDB" on=${influx.enabled} ok=${influx.ok} text=${!influx.enabled ? 'Nicht eingerichtet (INFLUX_URL)' : influx.ok ? 'Schreibt Messwerte' : influx.error ? `${influx.error}. ${influx.queued} Werte warten` : 'Wartet auf Messwerte'} />
      </ul>
      ${!state.protected && html`<p class="hint">Diese App ist ohne Passwort offen. Setze APP_PASSWORD, bevor du sie aus dem Internet erreichbar machst.</p>`}
      ${state.connection === 'cloud' && html`<p class="note">HTTP-API und MQTT antworten nicht, deshalb nutzt die App gerade die eigene Cloud. Temperaturen und Garvorgänge laufen weiter, Pitmaster und Einstellungen am Gerät gehen erst wieder, wenn ein direkter Weg antwortet. Die App wechselt dann von selbst zurück.</p>`}
      <h3>Steuerbefehle senden über</h3>
      <${Segments} label="Steuerweg" value=${state.settings.transport} options=${[['auto', 'Automatisch'], ['http', 'HTTP-API', !http.enabled], ['mqtt', 'MQTT', !mqtt.enabled]]}
        onChange=${(t) => !busy && run(async () => { await api('PUT', '/settings', { transport: t }); toast('Steuerweg gespeichert'); })} />
      <p class="hint">Automatisch nimmt die HTTP-API und weicht auf MQTT aus, wenn sie nicht antwortet.</p>
    </section>
    <${CloudPanel} state=${state} />
    <section class="panel"><h2>${state.host || 'WLANThermo'}</h2>
      <dl class="facts facts-list">
        ${i && html`<div><dt>Modell</dt><dd>${i.model} ${i.hardware}</dd></div><div><dt>Firmware</dt><dd>${i.firmware}${i.update ? `, Update ${i.update} verfügbar` : ''}</dd></div>`}
        ${state.online && s?.soc !== null && s?.soc !== undefined && html`<div><dt>Akku</dt><dd>${s.soc} %${s.charge ? ', wird geladen' : ''}</dd></div>`}
        ${state.online && s?.rssi !== null && s?.rssi !== undefined && html`<div><dt>WLAN</dt><dd>${s.rssi} dBm</dd></div>`}
        <div><dt>Zustand</dt><dd>${state.online ? { http: 'Online über HTTP-API', mqtt: 'Online über MQTT', cloud: 'Online über eigene Cloud' }[state.connection] ?? 'Online' : state.presence.state === 'waiting' ? 'Wird gesucht' : 'Aus oder offline'}</dd></div>
        <div><dt>Letzte Messwerte</dt><dd>${state.lastData ? `${state.now - state.lastData > 72_000_000 ? `${day(state.lastData)}, ` : ''}${clock(state.lastData)}` : 'noch keine'}</dd></div>
      </dl>
      ${http.enabled && html`<p class="hint">PID-Werte, WLAN und Updates stellst du in der Weboberfläche des WLANThermo ein.</p>`}
    </section>
    <section class="panel"><h2>Diese App</h2>
      <p class="hint">Version ${state.release}, Stand ${state.version}</p>
      <h3>Darstellung</h3>
      <${Segments} label="Darstellung" value=${theme} options=${[['dark', 'Dunkel'], ['light', 'Hell für draußen']]} onChange=${pick} />
      <h3>Signalton</h3>
      <button class="btn btn-second" type="button" onClick=${() => { unlockAudio(); chime(); }}>Ton testen</button>
      <p class="hint">Der Ton kommt nur, solange die App im Vordergrund offen ist. Für Meldungen aufs gesperrte Handy den Alarm am WLANThermo nutzen.</p>
    </section></div>`;
}
