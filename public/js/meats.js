// Kerntemperaturen in °C. Richtwerte für die Auswahl, alles bleibt frei einstellbar.
// carry: Grad, die der Kern beim Ruhen noch steigt. rest: Ruhezeit in Minuten.
// Geflügel, Fisch und Hack bleiben bei carry 0: Das Ziel soll sicher auf dem Grill erreicht werden.
const L = (name, temp) => ({ name, temp });
export const MEATS = [
  { name: 'Rind', tone: 'red', cuts: [
    { name: 'Steak', carry: 3, rest: 6, levels: [L('Blutig', 48), L('Medium rare', 54), L('Medium', 58), L('Durch', 68)] },
    { name: 'Roastbeef', carry: 4, rest: 15, levels: [L('Medium rare', 54), L('Medium', 58), L('Durch', 70)] },
    { name: 'Filet', carry: 3, rest: 8, levels: [L('Medium rare', 54), L('Medium', 57), L('Durch', 68)] },
    { name: 'Brisket', carry: 0, rest: 60, levels: [L('Zart', 95)] },
    { name: 'Pulled Beef', carry: 0, rest: 60, levels: [L('Zupfbar', 96)] },
    { name: 'Short Ribs', carry: 0, rest: 20, levels: [L('Zart', 95)] },
  ] },
  { name: 'Schwein', tone: 'pale', cuts: [
    { name: 'Pulled Pork', carry: 0, rest: 60, levels: [L('Schneidbar', 88), L('Zupfbar', 95)] },
    { name: 'Nackenbraten', carry: 3, rest: 15, levels: [L('Saftig', 80), L('Zart', 88)] },
    { name: 'Filet', carry: 3, rest: 6, levels: [L('Rosa', 62), L('Durch', 70)] },
    { name: 'Kotelett', carry: 2, rest: 5, levels: [L('Saftig', 65), L('Durch', 72)] },
    { name: 'Krustenbraten', carry: 3, rest: 15, levels: [L('Durch', 75), L('Zart', 82)] },
  ] },
  { name: 'Geflügel', tone: 'pale', cuts: [
    { name: 'Hähnchen ganz', carry: 0, rest: 10, levels: [L('Durch', 82)] },
    { name: 'Hähnchenbrust', carry: 0, rest: 5, levels: [L('Durch', 75)] },
    { name: 'Keulen', carry: 0, rest: 5, levels: [L('Durch', 82)] },
    { name: 'Pute', carry: 0, rest: 20, levels: [L('Brust', 75), L('Keule', 82)] },
    { name: 'Ente, Gans', carry: 0, rest: 15, levels: [L('Durch', 82), L('Zart', 90)] },
  ] },
  { name: 'Lamm', tone: 'red', cuts: [
    { name: 'Lachse, Karree', carry: 3, rest: 6, levels: [L('Rosa', 58), L('Medium', 63), L('Durch', 72)] },
    { name: 'Keule', carry: 4, rest: 15, levels: [L('Rosa', 60), L('Durch', 72), L('Geschmort', 88)] },
    { name: 'Schulter', carry: 0, rest: 20, levels: [L('Durch', 78), L('Zupfbar', 92)] },
  ] },
  { name: 'Wild', tone: 'red', cuts: [
    { name: 'Rücken', carry: 3, rest: 8, levels: [L('Rosa', 58), L('Durch', 72)] },
    { name: 'Keule', carry: 3, rest: 15, levels: [L('Durch', 75), L('Geschmort', 88)] },
  ] },
  { name: 'Fisch', tone: 'pale', cuts: [
    { name: 'Lachs', carry: 0, rest: 0, levels: [L('Glasig', 52), L('Durch', 62)] },
    { name: 'Ganzer Fisch', carry: 0, rest: 0, levels: [L('Durch', 65)] },
    { name: 'Thunfisch', carry: 0, rest: 0, levels: [L('Roh im Kern', 45), L('Durch', 62)] },
  ] },
  { name: 'Hack, Wurst', tone: 'pale', cuts: [
    { name: 'Hackbraten', carry: 0, rest: 0, levels: [L('Durch', 75)] },
    { name: 'Burger', carry: 0, rest: 0, levels: [L('Durch', 72)] },
    { name: 'Leberkäse', carry: 0, rest: 0, levels: [L('Durch', 72)] },
  ] },
  { name: 'Eigenes', tone: 'none', cuts: [] },
];
export const toneOf = (meat) => MEATS.find((m) => m.name === meat)?.tone ?? 'none';
