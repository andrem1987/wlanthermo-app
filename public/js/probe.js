// Schemas: Wo gehört die Sonde hin? Eigene Zeichnungen, bewusst vereinfacht.
import { html } from '../vendor/preact.js';

/** Sonde vom Griff (x1, y1) zur Spitze (x2, y2), außen dezent, im Fleisch gut sichtbar. */
function Needle({ from: [x1, y1], to: [x2, y2] }) {
  const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  return html`<g>
    <circle cx=${x2} cy=${y2} r="21" class="ps-core" />
    <line x1=${x1} y1=${y1} x2=${x2} y2=${y2} class="ps-edge" /><line x1=${x1} y1=${y1} x2=${x2} y2=${y2} class="ps-needle" />
    <line x1=${x1} y1=${y1} x2=${x1 + ux * 24} y2=${y1 + uy * 24} class="ps-grip" />
    <circle cx=${x2} cy=${y2} r="6.5" class="ps-tip" />
  </g>`;
}
const Label = ({ at: [x, y], to, anchor = 'middle', children }) => html`<g>${to && html`<line x1=${x} y1=${y - 4 > to[1] ? y - 12 : y + 4} x2=${to[0]} y2=${to[1]} class="ps-lead" />`}<text x=${x} y=${y} text-anchor=${anchor}>${children}</text></g>`;
const Grate = ({ y }) => html`<path d=${`M34 ${y}H286`} class="ps-grate" />`;

export const SCHEMES = {
  steak: ['Steak, flaches Stück', 'Waagerecht von der Seite einstechen. Die Spitze liegt genau in der Mitte der Dicke.', () => html`
    <${Grate} y=${126} /><path class="ps-meat" d="M58 88c0-22 24-31 62-30l92-2c36-1 54 10 54 31 0 23-20 33-52 33H112c-36 0-54-11-54-32z" />
    <path class="ps-fat" d="M62 74c6-11 26-17 58-16l92-2c22 0 38 4 46 12" /><${Needle} from=${[314, 88]} to=${[158, 88]} />
    <${Label} at=${[158, 40]} to=${[158, 76]}>Mitte der Dicke</${Label}>`],
  roast: ['Braten ohne Knochen', 'Von der Seite in die dickste Stelle. Die Spitze liegt in der Mitte, nicht in einer Fettschicht.', () => html`
    <${Grate} y=${146} /><path class="ps-meat" d="M44 96c0-34 44-58 108-58 66 0 122 22 122 56 0 32-50 46-120 46-66 0-110-12-110-44z" />
    <path class="ps-fat" d="M54 74c18-22 54-36 98-36 48 0 90 11 110 32" /><${Needle} from=${[314, 62]} to=${[156, 92]} />
    <${Label} at=${[92, 26]} to=${[98, 50]}>Fettschicht</${Label}>`],
  'roast-bone': ['Keule oder Schulter mit Knochen', 'In die dickste Stelle, mit etwa zwei Zentimetern Abstand zum Knochen. Er leitet Wärme und verfälscht den Wert.', () => html`
    <${Grate} y=${148} /><path class="ps-meat" d="M36 92c0-36 38-58 88-56 42 1 66 22 98 28 22 4 40 4 40 18 0 15-22 17-44 24-34 11-56 36-102 36-48 0-80-18-80-50z" />
    <path class="ps-bone" d="M104 112L270 80" /><circle cx="278" cy="73" r="8" class="ps-knob" /><circle cx="281" cy="85" r="8" class="ps-knob" />
    <${Needle} from=${[68, 12]} to=${[116, 74]} /><${Label} at=${[232, 128]} to=${[210, 96]}>Knochen</${Label}>`],
  rack: ['Karree mit Rippen', 'Vom Ende her längs einstechen, mittig im Muskel und unterhalb der Knochen.', () => html`
    <${Grate} y=${146} />${[82, 118, 154, 190, 226].map((x) => html`<path class="ps-bone" d=${`M${x} 82C${x + 2} 58 ${x + 8} 40 ${x + 16} 24`} />`)}
    <path class="ps-meat" d="M48 108c0-24 18-34 52-34h112c36 0 54 12 54 34 0 23-20 32-54 32H100c-34 0-52-9-52-32z" />
    <${Needle} from=${[314, 110]} to=${[154, 110]} /><${Label} at=${[288, 66]} to=${[238, 44]}>Knochen</${Label}>`],
  ribs: ['Rippen', 'Von der Seite in die dickste Fleischschicht über den Knochen, ohne sie zu berühren.', () => html`
    <${Grate} y=${146} /><path class="ps-meat" d="M46 92c0-32 24-44 66-44h92c42 0 64 12 64 44 0 34-22 48-64 48h-92c-42 0-66-14-66-48z" />
    ${[92, 136, 180, 224].map((x) => html`<ellipse cx=${x} cy="120" rx="15" ry="10" class="ps-knob" />`)}
    <${Needle} from=${[314, 76]} to=${[158, 78]} /><${Label} at=${[52, 164]} to=${[86, 126]}>Knochen</${Label}>`],
  bird: ['Ganzes Geflügel', 'In die dickste Stelle des Oberschenkels, zwischen Keule und Brust, ohne den Knochen zu berühren. Alternativ in die dickste Stelle der Brust.', () => html`
    <${Grate} y=${148} /><path class="ps-meat" d="M40 112c-4-44 40-76 104-76 62 0 104 30 104 74 0 22-20 32-50 32H86c-28 0-44-8-46-30z" />
    <path class="ps-skin" d="M41 100c4-38 46-64 103-64 56 0 96 25 103 62" />
    <path class="ps-limb" d="M144 104c0-24 20-38 44-36 26 2 44 14 62 16 12 2 12 18 0 20-20 3-34 32-64 32-26 0-42-12-42-32z" /><path class="ps-bone" d="M188 112L272 92" /><circle cx="279" cy="85" r="7" class="ps-knob" /><circle cx="282" cy="96" r="7" class="ps-knob" />
    <${Needle} from=${[219, 13]} to=${[176, 90]} /><${Label} at=${[86, 80]}>Brust</${Label}><${Label} at=${[262, 134]} to=${[238, 103]}>Knochen</${Label}>`],
  breast: ['Geflügelbrust', 'Vom dicken Ende her leicht schräg bis in die Mitte der dicksten Stelle. Nicht bis zur Haut oder zum Knochen durchstechen.', () => html`
    <${Grate} y=${140} /><path class="ps-meat" d="M34 116c10-14 38-34 74-50 40-18 90-24 126-10 28 11 38 30 34 48-5 22-30 30-70 30H64c-24 0-38-6-30-18z" />
    <path class="ps-skin" d="M36 113c12-14 38-32 72-47 40-18 90-24 126-10 22 9 33 22 35 36" /><path class="ps-score" d="M104 68l10 12M132 58l10 13M160 52l9 14M188 50l8 14M216 52l6 13" />
    <${Needle} from=${[314, 52]} to=${[186, 94]} /><${Label} at=${[84, 40]} to=${[106, 65]}>Haut</${Label}>`],
  leg: ['Geflügelkeule', 'In die dickste Stelle des Oberschenkels, neben dem Knochen. Berührt die Spitze ihn, etwas zurückziehen.', () => html`
    <${Grate} y=${148} /><path class="ps-meat" d="M36 96c-2-36 28-60 70-60 44 0 64 28 100 36 24 5 42 4 44 16 2 13-18 15-40 24-34 14-54 32-96 32-46 0-76-16-78-48z" />
    <path class="ps-skin" d="M36 90c2-32 30-54 70-54 44 0 64 28 100 36 20 4 36 4 42 11" />
    <path class="ps-bone" d="M94 116L156 104L262 86" /><circle cx="270" cy="79" r="8" class="ps-knob" /><circle cx="273" cy="91" r="8" class="ps-knob" />
    <${Needle} from=${[61, 13]} to=${[112, 76]} /><${Label} at=${[226, 128]} to=${[206, 97]}>Knochen</${Label}>`],
  fillet: ['Fischfilet', 'Vom dicken Ende waagerecht in die Mitte der dicksten Stelle.', () => html`
    <${Grate} y=${132} /><path class="ps-meat" d="M30 122c30-22 78-46 132-54 48-7 92 0 102 22 8 18-2 34-30 34H40c-8 0-14 1-10-2z" /><path class="ps-score" d="M112 86c10 10 14 22 14 36M146 74c12 14 16 30 16 48M184 68c12 16 16 34 16 54M220 70c10 14 14 32 14 50" />
    <path class="ps-skin" d="M36 125H238" /><${Needle} from=${[314, 96]} to=${[190, 98]} /><${Label} at=${[84, 158]} to=${[92, 128]}>Haut</${Label}>`],
  fish: ['Ganzer Fisch', 'Hinter dem Kopf in den dicken Rücken, bis knapp über die Mittelgräte.', () => html`
    <path class="ps-meat" d="M66 92C96 58 142 44 190 48c46 4 80 22 96 44-16 24-50 42-96 46-48 4-94-12-124-46z" /><path class="ps-meat" d="M74 92L30 58c4 22 4 46 0 68z" />
    <path class="ps-score" d="M232 58c-12 20-12 50 0 72" /><circle cx="258" cy="84" r="4" class="ps-eye" /><path class="ps-spine" d="M60 93H226" />
    <${Needle} from=${[215, 11]} to=${[192, 74]} /><${Label} at=${[112, 160]} to=${[128, 95]}>Mittelgräte</${Label}>`],
  patty: ['Burger', 'Waagerecht von der Seite bis in die Mitte. Bei dünnen Pattys erst zum Ende hin messen.', () => html`
    <${Grate} y=${118} /><rect x="56" y="70" width="208" height="42" rx="20" class="ps-meat" /><${Needle} from=${[314, 91]} to=${[160, 91]} /><${Label} at=${[160, 48]} to=${[160, 79]}>Mitte</${Label}>`],
  loaf: ['Hackbraten, Leberkäse', 'Schräg von oben bis genau in die Mitte.', () => html`
    <${Grate} y=${146} /><path class="ps-meat" d="M50 78c0-22 16-32 40-32h140c24 0 40 10 40 32v50c0 8-4 12-12 12H62c-8 0-12-4-12-12z" /><path class="ps-fat" d="M51 72c3-18 18-26 39-26h140c21 0 36 8 39 26" />
    <${Needle} from=${[237, 13]} to=${[160, 94]} />`],
  sausage: ['Wurst', 'Vom Ende her längs bis zur Mitte schieben. So gibt es nur ein Loch in der Pelle, und die Spitze liegt im Kern.', () => html`
    <${Grate} y=${124} /><path class="ps-meat" d="M44 88c0-18 12-27 32-27h168c20 0 32 9 32 27s-12 27-32 27H76c-20 0-32-9-32-27z" /><path class="ps-score" d="M92 70l16 14M132 68l16 14M212 70l14 12" />
    <${Needle} from=${[314, 89]} to=${[160, 89]} /><${Label} at=${[160, 42]} to=${[160, 77]}>Mitte</${Label}>`],
  general: ['Allgemein', 'In die dickste Stelle, die Spitze liegt genau in der Mitte. Knochen, Fett und Hohlräume meiden.', () => html`
    <${Grate} y=${144} /><path class="ps-meat" d="M62 100c-6-34 30-58 82-60 60-2 110 20 112 54 2 32-36 46-98 46-54 0-90-10-96-40z" />
    <${Needle} from=${[306, 46]} to=${[158, 90]} /><${Label} at=${[92, 24]} to=${[148, 82]}>dickste Stelle</${Label}>`],
};

export function ProbeScheme({ name, tone }) {
  const s = SCHEMES[name];
  if (!s) return null;
  return html`<figure class=${`scheme tone-${tone ?? 'pale'}`}><svg viewBox="0 0 320 172" role="img" aria-label=${`Schema ${s[0]}: ${s[1]}`}>${s[2]()}</svg>
    <figcaption>${s[1]}</figcaption></figure>`;
}
