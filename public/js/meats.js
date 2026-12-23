// Kerntemperaturen in °C. Richtwerte für die Auswahl, das Ziel bleibt frei einstellbar.
const L = (name, temp) => ({ name, temp });
export const MEATS = [
  { name: 'Rind', tone: 'red', cuts: [
    { name: 'Steak', levels: [L('Blutig', 48), L('Medium rare', 54), L('Medium', 58), L('Durch', 68)] },
    { name: 'Roastbeef', levels: [L('Medium rare', 54), L('Medium', 58), L('Durch', 70)] },
    { name: 'Filet', levels: [L('Medium rare', 54), L('Medium', 57), L('Durch', 68)] },
    { name: 'Brisket', levels: [L('Zart', 95)] },
    { name: 'Pulled Beef', levels: [L('Zupfbar', 96)] },
    { name: 'Short Ribs', levels: [L('Zart', 95)] },
  ] },
  { name: 'Schwein', tone: 'pale', cuts: [
    { name: 'Pulled Pork', levels: [L('Schneidbar', 88), L('Zupfbar', 95)] },
    { name: 'Nackenbraten', levels: [L('Saftig', 80), L('Zart', 88)] },
    { name: 'Filet', levels: [L('Rosa', 62), L('Durch', 70)] },
    { name: 'Kotelett', levels: [L('Saftig', 65), L('Durch', 72)] },
    { name: 'Krustenbraten', levels: [L('Durch', 75), L('Zart', 82)] },
  ] },
  { name: 'Geflügel', tone: 'pale', cuts: [
    { name: 'Hähnchen ganz', levels: [L('Durch', 82)] },
    { name: 'Hähnchenbrust', levels: [L('Durch', 75)] },
    { name: 'Keulen', levels: [L('Durch', 82)] },
    { name: 'Pute', levels: [L('Brust', 75), L('Keule', 82)] },
    { name: 'Ente, Gans', levels: [L('Durch', 82), L('Zart', 90)] },
  ] },
  { name: 'Lamm', tone: 'red', cuts: [
    { name: 'Lachse, Karree', levels: [L('Rosa', 58), L('Medium', 63), L('Durch', 72)] },
    { name: 'Keule', levels: [L('Rosa', 60), L('Durch', 72), L('Geschmort', 88)] },
    { name: 'Schulter', levels: [L('Durch', 78), L('Zupfbar', 92)] },
  ] },
  { name: 'Wild', tone: 'red', cuts: [
    { name: 'Rücken', levels: [L('Rosa', 58), L('Durch', 72)] },
    { name: 'Keule', levels: [L('Durch', 75), L('Geschmort', 88)] },
  ] },
  { name: 'Fisch', tone: 'pale', cuts: [
    { name: 'Lachs', levels: [L('Glasig', 52), L('Durch', 62)] },
    { name: 'Ganzer Fisch', levels: [L('Durch', 65)] },
    { name: 'Thunfisch', levels: [L('Roh im Kern', 45), L('Durch', 62)] },
  ] },
  { name: 'Hack, Wurst', tone: 'pale', cuts: [
    { name: 'Hackbraten', levels: [L('Durch', 75)] },
    { name: 'Burger', levels: [L('Durch', 72)] },
    { name: 'Leberkäse', levels: [L('Durch', 72)] },
  ] },
  { name: 'Eigenes', tone: 'none', cuts: [] },
];
export const toneOf = (meat) => MEATS.find((m) => m.name === meat)?.tone ?? 'none';
