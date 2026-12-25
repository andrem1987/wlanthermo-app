// Passendes Sonden-Schema aus Name und Kategorie ableiten. Nutzen App und Server gemeinsam.
// Gespeichert ist je Gargut: '' = automatisch, 'none' = keins, sonst ein Schlüssel aus probe.js.

const RULES = [
  [/burger|patty|frikadelle|bulette|fleischpflanzerl|cevapcici/, 'patty'],
  [/hackbraten|falscher hase|leberk|fleischk[äa]se|terrine|pastete/, 'loaf'],
  [/wurst|würst|krakauer|merguez|chorizo|salsiccia/, 'sausage'],
  [/ribs\b|rippe|rippchen|sparerib/, 'ribs'],
  [/karree|lammkrone|\brack\b/, 'rack'],
  [/steak|entrec|rib.?eye|t-bone|tomahawk|kotelett|schnitzel|medaillon/, 'steak'],
];
const POULTRY = /geflügel|hähn|huhn|hühn|poularde|pute|truthahn|gans\b|gäns|\bente|wachtel|fasan|perlhuhn/;
const FISH = /fisch|forelle|lachs\b|lachsfilet|dorade|makrele|saibling|zander|kabeljau|wolfsbarsch|karpfen|heilbutt/;

export function guessProbe(name, category) {
  const cut = String(name ?? '').toLowerCase(), home = String(category ?? '').toLowerCase();
  const all = `${cut} ${home}`;
  for (const [re, key] of RULES) if (re.test(cut)) return key;
  if (POULTRY.test(all)) {
    if (/brust|filet/.test(cut)) return 'breast';
    return /keule|schenkel|schlegel|flügel|wing/.test(cut) ? 'leg' : 'bird';
  }
  if (FISH.test(all)) {
    if (/ganz|forelle|dorade|makrele|saibling|wolfsbarsch|karpfen/.test(cut) && !/filet/.test(cut)) return 'fish';
    return /thunfisch/.test(cut) ? 'steak' : 'fillet';
  }
  if (/keule|schulter|haxe|hachse|stelze|shank|pulled pork|boston butt|\bbug\b/.test(cut)) return 'roast-bone';
  if (/braten|filet|brisket|brust|nacken|rücken|beef|roast|bauch|lende|lachse|tri.?tip|picanha|tafelspitz|schinken|bäckchen/.test(cut)) return 'roast';
  if (/hack|wurst/.test(home)) return 'loaf';
  return /rind|kalb|schwein|lamm|wild|hirsch|reh|ziege/.test(home) ? 'roast' : 'general';
}

export function schemeOf(cut, category) {
  if (cut?.probe === 'none') return '';
  return cut?.probe || guessProbe(cut?.name, category);
}
