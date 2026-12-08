// Motore di gioco "Conquista di Eldoria" — regole Risiko (edizione italiana) adattate fino a 12 giocatori,
// con regole della casa opzionali (squadre, fazioni, carte crescenti, spostamento lungo, dadi del difensore).
'use strict';
const { getMap, MAP_LIST } = require('./maps');

const COLORS = [
  { id: 'rosso', name: 'Rosso', hex: '#d7263d' },
  { id: 'blu', name: 'Blu', hex: '#1b5fd1' },
  { id: 'verde', name: 'Verde', hex: '#1f9e4a' },
  { id: 'giallo', name: 'Giallo', hex: '#f2c500' },
  { id: 'nero', name: 'Nero', hex: '#2b2b2b' },
  { id: 'viola', name: 'Viola', hex: '#8a3ffc' },
  { id: 'arancio', name: 'Arancio', hex: '#ff7a00' },
  { id: 'azzurro', name: 'Azzurro', hex: '#18c3e0' },
  { id: 'rosa', name: 'Rosa', hex: '#ff5fb2' },
  { id: 'marrone', name: 'Marrone', hex: '#8b5a2b' },
  { id: 'bianco', name: 'Bianco', hex: '#f4f4f4' },
  { id: 'lime', name: 'Lime', hex: '#9be22d' },
];

const FACTIONS = {
  umani:  { name: 'Umani di Valdoria',  icon: '👑', desc: '+2 armate di rinforzo ogni turno.' },
  nani:   { name: 'Nani di Khazdur',    icon: '⚒️', desc: 'In difesa il tuo dado più alto vale +1.' },
  elfi:   { name: 'Elfi di Sylvaren',   icon: '🏹', desc: 'Spostamento lungo: puoi muovere tra territori tuoi collegati, anche lontani.' },
  orchi:  { name: 'Orchi di Morvath',   icon: '👹', desc: 'Quando attacchi con 3 dadi il tuo dado più alto vale +1.' },
  nomadi: { name: 'Nomadi di Sharrak',  icon: '🐪', desc: 'Se conquisti almeno 3 territori in un turno peschi 2 carte.' },
  pirati: { name: 'Pirati di Smeraldo', icon: '🏴‍☠️', desc: 'Attaccando lungo una rotta marittima il tuo dado più alto vale +1.' },
  gelo:   { name: 'Popolo di Gelidia',  icon: '❄️', desc: 'Ricevi sempre almeno 5 armate di rinforzo.' },
  fuoco:  { name: 'Signori di Pyrrhos', icon: '🔥', desc: 'Hai 2 Draghi invece di 1.' },
};
const FACTION_IDS = Object.keys(FACTIONS);

const SYMBOLS = ['fante', 'cavaliere', 'cannone'];
// Valori tris (Risiko): 3 cannoni(draghi) 4, 3 fanti 6, 3 cavalieri 8, uno per tipo 10, jolly + 2 uguali 12
const TRIS = { cannone: 4, fante: 6, cavaliere: 8, misto: 10, jolly: 12 };
const ESCALATE = [4, 6, 8, 10, 12, 15];
const DEFEND_MS = 15000;

const BOT_NAMES = ['Re Aldric', 'Strega Morwen', 'Gorbag l\'Orco', 'Lady Isolde', 'Thrain Barbaferro', 'Sylas Lunargento', 'Capitano Brann', 'Zahra del Deserto', 'Ignis il Rosso', 'Frida del Gelo', 'Lord Vexmoor', 'Elowen'];

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Armate iniziali: in Risiko il totale sul tavolo è ~2,5–2,9 volte i territori (es. 3 gioc. × 35 su 42).
function initialArmies(n, N_TERR = 72) { return Math.max(Math.ceil(N_TERR / n) + 6, Math.round((N_TERR * 2.7) / n)); }

// Obiettivi territoriali: Risiko chiede 24/42 e 18/42 (con 2 armate). Con più di 6 giocatori la soglia scende.
function territoryTargets(n, N_TERR = 72) {
  const k = n <= 6 ? 1 : 1 - 0.055 * (n - 6);
  const start = Math.ceil(N_TERR / n);
  return { big: Math.max(start + 10, Math.round(N_TERR * (24 / 42) * k)), small: Math.max(start + 6, Math.round(N_TERR * (18 / 42) * k)) };
}

function buildObjectives(players, rnd, M) {
  const { big, small } = territoryTargets(players.length, M.N);
  const conts = M.MAP.continents;
  const pool = [];
  pool.push({ type: 'territories', count: big, min: 1 }, { type: 'territories', count: big, min: 1 });
  pool.push({ type: 'territories', count: small, min: 2 }, { type: 'territories', count: small, min: 2 });
  const pairs = [];
  for (let i = 0; i < conts.length; i++) for (let j = i + 1; j < conts.length; j++) {
    const tot = conts[i].territories.length + conts[j].territories.length;
    const lo = Math.round(M.N * 16 / 72), hi = Math.round(M.N * 21 / 72);
    if (tot >= lo && tot <= hi) pairs.push([conts[i].id, conts[j].id, tot]);
  }
  shuffle(pairs, rnd);
  for (const [a, b, tot] of pairs.slice(0, 8)) pool.push({ type: 'continents', list: [a, b], plusOne: tot <= Math.round(M.N * 17 / 72) && conts.length > 2 });
  for (const p of players) pool.push({ type: 'destroy', color: p.color, fallback: big });
  shuffle(pool, rnd);
  const out = [], remaining = pool.slice();
  for (const p of players) {
    let idx = remaining.findIndex(o => !(o.type === 'destroy' && o.color === p.color));
    if (idx < 0) idx = 0;
    out.push(remaining.splice(idx, 1)[0]);
  }
  return out;
}

function objectiveText(o, colorsById, M) {
  const cn = id => (M ? M.CONT[id].name : id).split(',')[0];
  if (!o) return '';
  if (o.type === 'world') return 'Conquista tutti i territori di Eldoria.';
  if (o.type === 'team') return 'Conquista tutta Eldoria insieme alla tua squadra.';
  if (o.type === 'territories') return o.min > 1
    ? `Conquista ${o.count} territori a tua scelta e occupa ciascuno con almeno ${o.min} armate.`
    : `Conquista ${o.count} territori a tua scelta.`;
  if (o.type === 'continents') return `Conquista ${o.list.map(cn).join(' e ')}${o.plusOne ? ' più un terzo regno a tua scelta' : ''}.`;
  if (o.type === 'destroy') {
    const c = colorsById[o.color];
    return o.converted
      ? `Conquista ${o.fallback} territori a tua scelta (le armate ${c ? c.name.toLowerCase() : ''} non sono più in gioco).`
      : `Distruggi completamente le armate ${c ? c.name.toUpperCase() : ''}. Se sono eliminate da un altro giocatore, o se sono le tue, conquista ${o.fallback} territori.`;
  }
  return '';
}

const DEFAULT_SETTINGS = {
  mode: 'obiettivi', placement: 'turni', turnSeconds: 0, defenderDice: false, escalating: false, longFortify: false,
  teams: 0, factions: false,
  simReinforce: false,   // rinforzi simultanei: a inizio giro tutti schierano insieme
  map: 'eldoria',
  teamTurns: true,       // in squadra i compagni giocano il turno contemporaneamente
  peace: '3-3',          // Pace di Eldoria: 'minGiocatori-giri' oppure 'off'
  startArmies: 'abbondanti', // classico | abbondanti (+50%) | massicce (x2)
  income: true,          // tributo d'oro a ogni giro
  shop: true,            // bottega con truppe speciali comprate con l'oro
  betSeconds: 30,        // finestra di scommesse prima di ogni nuova battaglia
  events: true,          // eventi straordinari (5% a ogni turno)
};
const EVENT_CHANCE = Number(process.env.EVENT_CHANCE || 0.05), EVENT_ROUNDS = 3;
const EVENTS = {
  kraken:   { name: 'Il Kraken', icon: '🐙', desc: 'Un mostro degli abissi assale le coste e trascina in fondo al mare soldati e galeoni.', strike: 2, final: 'Il Kraken affonda tutti i galeoni dei difensori e divora altre 3 armate per territorio.', sound: 'kraken' },
  eruzione: { name: 'Eruzione vulcanica', icon: '🌋', desc: 'Il vulcano si risveglia: lava e cenere si abbattono sui territori vicini.', strike: 2, final: 'L\'esplosione finale lascia una sola armata nel cuore dell\'eruzione.', sound: 'eruption' },
  maremoto: { name: 'Maremoto', icon: '🌊', desc: 'Onde gigantesche si abbattono sulle coste di un regno.', strike: 1, final: 'L\'ultima onda spazza via altre 3 armate per territorio.', sound: 'tsunami' },
  peste:    { name: 'La Peste Nera', icon: '☠️', desc: 'Un morbo misterioso decima le armate di un intero regno.', strike: 1, final: 'Il morbo si estende al regno vicino e colpisce anche lì.', sound: 'plague' },
  drago:    { name: 'Drago selvaggio', icon: '🐲', desc: 'Un drago antico, senza padrone, brucia i territori più ricchi.', strike: 2, final: 'Il drago incendia il territorio più forte della zona, lasciandogli una sola armata.', sound: 'wilddragon' },
};
const SHOP = {
  grifoni: { name: 'Squadriglia di Grifoni', icon: '🦅', price: 60, desc: 'Attacco aereo fino a gittata 340: 3 dadi, ogni 4+ distrugge un\'armata. Un 1 abbatte la squadriglia. Non conquista.' },
  galeone: { name: 'Galeone da sbarco', icon: '⛵', price: 50, desc: 'Sbarco da un tuo territorio costiero su una costa nemica fino a gittata 420, anche non confinante. +1 al dado più alto dell\'attacco.' },
  drago:   { name: 'Drago', icon: '🐉', price: 90, desc: 'Brucia metà delle armate (max 5) di un territorio nemico confinante.' },
  golem:   { name: 'Golem di pietra', icon: '🗿', price: 40, desc: 'Piazzalo su un tuo territorio: in difesa il dado più alto vale +1 finché non viene conquistato.' },
  mago:    { name: 'Mago', icon: '🧙', price: 30, desc: '+4 armate subito su un tuo territorio.' },
  ladro:   { name: 'Carta Ladro', icon: '🦹', price: 45, desc: 'Infiltra un ladro in un territorio nemico confinante: ruba il 30% dell\'oro del proprietario e una sua proprietà (carta, truppa o golem). Se il territorio ha 1 sola armata, a volte il ladro si prende anche quello. Riesce 2 volte su 3 (meno se c\'è un golem); se viene preso, la vittima incassa la taglia.' },
};
const AIR_RANGE = 340, NAVAL_RANGE = 420;
const PACTS = {
  public: { name: 'Patto pubblico', icon: '📜',
    bonus: ['+1 armata di rinforzo per ogni alleato pubblico (massimo +2)', 'Sostegno: in difesa +1 al dado più alto se il territorio confina con un tuo alleato'],
    malus: ['Tassa del patto: −10 oro a ogni giro', 'Tutti sanno della vostra alleanza'],
    betray: 'Chi tradisce subisce l\'Infamia: −3 rinforzi per 2 giri e −50 oro. La vittima riceve 3 armate di vendetta.' },
  secret: { name: 'Patto segreto', icon: '🕯️',
    bonus: ['Contrabbando: +10 oro a ogni giro', 'Spie: vedete l\'obiettivo segreto l\'uno dell\'altro'],
    malus: ['Nessun aiuto militare', 'A ogni giro le spie nemiche possono scoprirlo (12%)'],
    betray: 'Chi tradisce svela a tutti il complotto e perde 25 oro.' },
};
const PROPOSAL_MS = 60000, PEACE_ROUNDS = 2;

// ---------- cronaca epica ----------
const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];
const NEWS = {
  continent: [
    '👑 {p} conquista l\'intero regno di {c}! I bardi già cantano la sua gloria.',
    '👑 Le bandiere di {p} sventolano su tutto {c}.',
    '👑 {c} si inginocchia: ora è interamente di {p}.',
  ],
  lostContinent: ['🏚️ {c} sfugge al controllo di {p}: il regno è di nuovo conteso.', '🏚️ Crepe nel dominio di {p}: {c} non è più suo.'],
  thief: ['🦹 Colpo grosso a {t}: il ladro di {p} svuota i forzieri di {d}!', '🦹 Nella notte, a {t}, un\'ombra di {p} deruba {d}. Le guardie dormivano.'],
  eliminated: ['☠️ La casata di {d} è caduta per mano di {p}. Eldoria non la dimenticherà.', '☠️ L\'ultimo vessillo di {d} brucia: {p} ha spazzato via un rivale.'],
  bigBattle: ['⚔️ Battaglia epica a {t}: {n} soldati caduti sul campo!', '⚔️ Il sangue scorre a fiumi a {t}: {n} caduti in un solo assalto.'],
  underdog: ['😱 Impresa leggendaria! {p} strappa {t} a {d} contro ogni pronostico.', '😱 Davide batte Golia: {p} conquista {t} con un pugno di uomini.'],
  heroicDefense: ['🛡️ Difesa eroica a {t}: le armate di {d} respingono {p} e infliggono {n} perdite!', '🛡️ {t} non cade! {d} resiste all\'assalto di {p}.'],
  streak: ['🔥 {p} travolge tutto: {n} territori conquistati in un solo turno!', '🔥 Nessuno ferma {p}: già {n} conquiste in questo turno.'],
  dragon: ['🐉 Il drago di {p} oscura il cielo di {t}: {n} armate ridotte in cenere!'],
  bigTrade: ['💰 {p} riceve rinforzi colossali: +{n} armate dal tesoro reale.'],
};
function fmt(s, v) { return s.replace(/\{(\w)\}/g, (_, k) => v[k] ?? ''); }

class Game {
  constructor(opts = {}) {
    this.rnd = opts.rnd || Math.random;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, opts.settings || {});
    this.rebind();
    this.players = [];
    this.phase = 'lobby';   // lobby | setup | muster | turn | over
    this.log = [];
    this.news = [];
    this.version = 0;
    this.turnStartedAt = Date.now();
    this.active = [];
    this.tp = {};
    this.battles = [];
  }

  // collega la mappa scelta (non viene salvata: si ricava da settings.map)
  rebind() { Object.defineProperty(this, 'M', { value: getMap(this.settings.map), writable: true, configurable: true, enumerable: false }); }

  // ------------- lobby -------------
  addPlayer(id, name, bot = false) {
    if (this.phase !== 'lobby') return this.err('La partita è già iniziata.');
    if (this.players.length >= 12) return this.err('La stanza è piena (12 giocatori).');
    const used = new Set(this.players.map(p => p.color));
    const color = COLORS.find(c => !used.has(c.id)).id;
    const usedF = new Set(this.players.map(p => p.faction));
    const faction = FACTION_IDS.find(f => !usedF.has(f)) || FACTION_IDS[this.players.length % FACTION_IDS.length];
    this.players.push({ id, name: String(name).slice(0, 18) || 'Giocatore', color, faction, team: 0, bot, alive: true, cards: [], objective: null, connected: true, look: bot ? { shape: 'scudo', pattern: 'nessuno', emblem: '' } : null, kills: 0 });
    this.autoTeams();
    // con tanti giocatori proponi un timer, se l'host non l'ha mai toccato
    if (this.players.length >= 7 && !this.settings.timerTouched && !this.settings.turnSeconds) this.settings.turnSeconds = 90;
    if (this.players.length >= 7 && !this.settings.simTouched) this.settings.simReinforce = true;
    this.bump();
    return { ok: true };
  }
  addBot() {
    const used = new Set(this.players.map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has('🤖 ' + n)) || 'Bot ' + (this.players.length + 1);
    return this.addPlayer('bot-' + Math.floor(this.rnd() * 1e9).toString(36), '🤖 ' + name, true);
  }
  removePlayer(id) {
    if (this.phase !== 'lobby') return this.err('Partita in corso.');
    this.players = this.players.filter(p => p.id !== id);
    this.autoTeams();
    this.bump();
    return { ok: true };
  }
  setColor(id, color) {
    if (this.phase !== 'lobby') return this.err('Partita in corso.');
    if (!COLORS.find(c => c.id === color)) return this.err('Colore non valido.');
    if (this.players.some(p => p.color === color && p.id !== id)) return this.err('Colore già preso.');
    this.p(id).color = color; this.bump();
    return { ok: true };
  }
  setFaction(id, f) {
    if (this.phase !== 'lobby' || !FACTIONS[f]) return this.err('Fazione non valida.');
    this.p(id).faction = f; this.bump(); return { ok: true };
  }
  setTeam(id, team) {
    const n = this.settings.teams;
    team = Math.floor(team);
    if (this.phase !== 'lobby' || !n || team < 1 || team > n) return this.err('Squadra non valida.');
    const p = this.p(id); if (!p) return this.err('Giocatore sconosciuto.');
    p.team = team; this.bump(); return { ok: true };
  }
  autoTeams() {
    const n = this.settings.teams;
    if (!n) { this.players.forEach(p => { p.team = 0; }); return; }
    const counts = Array(n + 1).fill(0);
    this.players.forEach(p => { if (p.team >= 1 && p.team <= n) counts[p.team]++; else p.team = 0; });
    this.players.forEach(p => {
      if (!p.team) { let best = 1; for (let k = 2; k <= n; k++) if (counts[k] < counts[best]) best = k; p.team = best; counts[best]++; }
    });
  }
  updateSettings(s) {
    if (this.phase !== 'lobby') return this.err('Partita in corso.');
    if (s.mode && ['obiettivi', 'mondo'].includes(s.mode)) this.settings.mode = s.mode;
    if (s.placement && ['turni', 'simultaneo'].includes(s.placement)) this.settings.placement = s.placement;
    if (s.map && MAP_LIST.some(m => m.id === s.map)) { this.settings.map = s.map; this.rebind(); }
    if (s.turnSeconds !== undefined) { this.settings.turnSeconds = Math.max(0, Math.min(600, Number(s.turnSeconds) || 0)); this.settings.timerTouched = true; }
    for (const k of ['defenderDice', 'escalating', 'longFortify', 'factions', 'teamTurns', 'shop', 'events', 'income']) if (s[k] !== undefined) this.settings[k] = !!s[k];
    if (s.peace !== undefined && ['2-2', '3-3', '4-5', 'off'].includes(s.peace)) this.settings.peace = s.peace;
    if (s.startArmies && ['classico', 'abbondanti', 'massicce'].includes(s.startArmies)) this.settings.startArmies = s.startArmies;
    if (s.betSeconds !== undefined && [0, 10, 20, 30].includes(Number(s.betSeconds))) this.settings.betSeconds = Number(s.betSeconds);
    if (s.simReinforce !== undefined) { this.settings.simReinforce = !!s.simReinforce; this.settings.simTouched = true; }
    if (s.teams !== undefined) {
      const t = Number(s.teams) || 0;
      if ([0, 2, 3, 4, 6].includes(t)) { this.settings.teams = t; this.players.forEach(p => { p.team = 0; }); this.autoTeams(); }
    }
    this.bump();
    return { ok: true };
  }

  start() {
    if (this.phase !== 'lobby') return this.err('Già iniziata.');
    const n = this.players.length;
    if (n < 2) return this.err('Servono almeno 2 giocatori.');
    const maxP = this.M.MAP.players ? this.M.MAP.players[1] : 12;
    if (n > maxP) return this.err(`La mappa ${this.M.MAP.name} è per al massimo ${maxP} giocatori: scegline un'altra.`);
    const T = this.settings.teams;
    if (T) for (let k = 1; k <= T; k++) if (!this.players.some(p => p.team === k)) return this.err('Ogni squadra deve avere almeno un giocatore.');
    shuffle(this.players, this.rnd);
    if (T) {
      const groups = Array.from({ length: T }, (_, k) => this.players.filter(p => p.team === k + 1));
      shuffle(groups, this.rnd);
      const order = [];
      while (groups.some(g => g.length)) for (const g of groups) if (g.length) order.push(g.shift());
      this.players = order;
    }
    this.owner = new Array(this.M.N).fill(-1);
    this.armies = new Array(this.M.N).fill(0);
    const order = shuffle([...Array(this.M.N).keys()], this.rnd);
    order.forEach((t, i) => { this.owner[t] = i % n; this.armies[t] = 1; });
    const mult = { classico: 1, abbondanti: 1.5, massicce: 2 }[this.settings.startArmies] || 1;
    const start = Math.round(initialArmies(n, this.M.N) * mult);
    this.pending = this.players.map((_, i) => start - this.owner.filter(o => o === i).length);
    const deck = [...Array(this.M.N).keys()].map(t => ({ t, s: SYMBOLS[t % 3] }));
    deck.push({ t: -1, s: 'jolly' }, { t: -1, s: 'jolly' });
    this.deck = shuffle(deck, this.rnd);
    this.discard = [];
    this.tradesDone = 0;
    this.colorsById = Object.fromEntries(COLORS.map(c => [c.id, c]));
    if (n === 2 && !T) this.settings.mode = 'mondo';
    if (T) this.players.forEach(p => { p.objective = { type: 'team' }; });
    else if (this.settings.mode === 'obiettivi') {
      const objs = buildObjectives(this.players, this.rnd, this.M);
      this.players.forEach((p, i) => { p.objective = objs[i]; this.convertDestroyIfNeeded(i); });
    } else this.players.forEach(p => { p.objective = { type: 'world' }; });
    this.players.forEach(p => {
      p.alive = true; p.cards = [];
      if (!this.settings.factions) p.faction = null;
      p.dragons = this.settings.factions ? (p.faction === 'fuoco' ? 2 : 1) : 0;
      p.gold = 100;
      p.items = { grifoni: 0, galeone: 0, golem: 0, mago: 0 };
    });
    this.golems = {};
    this.bets = []; this.betResults = [];
    this.alliances = []; this.proposals = []; this.infamy = {}; this.allyEvents = []; this.peace = null;
    this.event = null; this.paused = null;
    // ordine dei turni: per giocatore, oppure per squadra se i compagni giocano insieme
    this.teamSim = !!(T && this.settings.teamTurns);
    this.units = this.teamSim ? [...new Set(this.players.map(p => p.team))] : this.players.map((_, i) => i);
    this.unitIdx = 0;
    this.phase = 'setup';
    this.current = 0;
    this.setupReady = this.players.map(() => false);
    this.placedThisRound = 0;
    this.pendingAtRoundStart = this.pending[0];
    this.turnNo = 0;
    this.continentOwner = {};
    this.addLog(`La partita inizia! ${n} giocatori${T ? ` in ${T} squadre` : ''}, ${start} armate a testa.`);
    this.bump(true);
    return { ok: true };
  }

  // ------------- helpers -------------
  err(msg) { return { ok: false, error: msg }; }
  p(id) { return this.players.find(p => p.id === id); }
  idx(id) { return this.players.findIndex(p => p.id === id); }
  bump(turnChanged) { this.version++; if (turnChanged) this.turnStartedAt = Date.now(); }
  addLog(msg) { this.log.push({ t: Date.now(), msg }); if (this.log.length > 250) this.log.shift(); }
  addNews(kind, vars) {
    const msg = fmt(pick(NEWS[kind], this.rnd), vars);
    const n = { t: Date.now(), msg, kind, id: (this.news.length ? this.news[this.news.length - 1].id : 0) + 1 };
    this.news.push(n); if (this.news.length > 80) this.news.shift();
  }
  terrCount(i) { let c = 0; for (const o of this.owner) if (o === i) c++; return c; }
  ownsContinent(i, cid) { return this.M.CONT[cid].territories.every(t => this.owner[t] === i); }
  nameOf(i) { return this.players[i] ? this.players[i].name : '?'; }
  tn(t) { return this.M.MAP.territories[t].name; }
  cn(c) { return this.M.CONT[c].name.split(',')[0]; }
  ally(i, j) { return i === j || (!!this.settings.teams && this.players[i] && this.players[j] && this.players[i].team === this.players[j].team); }
  fac(i) { return this.players[i] && this.players[i].faction; }
  isAuto(i) { const p = this.players[i]; return !!(p && (p.bot || p.left || p.autopilot)); }
  myTp(id) {
    const i = this.idx(id);
    if (i < 0 || this.phase !== 'turn' || !this.tp[i]) return [i, null];
    return [i, this.tp[i]];
  }
  isActive(i) { return this.phase === 'turn' && !!this.tp[i] && this.tp[i].phase !== 'done'; }
  isTurn(id) { const i = this.idx(id); return this.isActive(i); }

  convertDestroyIfNeeded(i) {
    const o = this.players[i].objective;
    if (!o || o.type !== 'destroy' || o.converted) return;
    const target = this.players.findIndex(p => p.color === o.color);
    if (target < 0 || target === i || !this.players[target].alive) o.converted = true;
  }

  reinforcementsFor(i) {
    const terr = this.terrCount(i);
    const min = this.fac(i) === 'gelo' ? 5 : 1;
    let base = Math.max(min, Math.floor(terr / 3));
    const bonuses = [];
    for (const c of this.M.MAP.continents) if (this.ownsContinent(i, c.id)) { base += c.bonus; bonuses.push(c.id); }
    if (this.fac(i) === 'umani') base += 2;
    const pub = Math.min(2, this.alliesOf(i, 'public').length);
    let pact = 0, infamy = 0;
    if (pub) { base += pub; pact = pub; }
    if (this.infamy && this.infamy[i] >= this.turnNo) { infamy = Math.min(3, base - 1); base -= infamy; }
    return { total: base, territories: terr, continents: bonuses, pact, infamy };
  }

  nextTradeValue() { return this.tradesDone < ESCALATE.length ? ESCALATE[this.tradesDone] : 15 + 5 * (this.tradesDone - ESCALATE.length + 1); }

  canLongMove(i) { return this.settings.longFortify || this.fac(i) === 'elfi'; }
  connected(i, from, to) {
    if (this.M.ADJ[from].has(to)) return true;
    if (!this.canLongMove(i)) return false;
    const seen = new Set([from]), q = [from];
    while (q.length) { const u = q.shift(); for (const v of this.M.ADJ[u]) if (!seen.has(v) && this.owner[v] === i) { if (v === to) return true; seen.add(v); q.push(v); } }
    return false;
  }
  frontier(i) {
    const f = this.owner.map((o, t) => (o === i && [...this.M.ADJ[t]].some(u => !this.ally(this.owner[u], i)) ? t : -1)).filter(t => t >= 0);
    return f.length ? f : this.owner.map((o, t) => (o === i ? t : -1)).filter(t => t >= 0);
  }

  // ------------- schieramento iniziale -------------
  placeSetup(id, t, n = 1) {
    if (this.phase !== 'setup') return this.err('Non è la fase di schieramento.');
    const i = this.idx(id);
    if (i < 0) return this.err('Giocatore sconosciuto.');
    n = Math.max(1, Math.floor(n));
    if (this.owner[t] !== i) return this.err('Puoi schierare solo nei tuoi territori.');
    if (this.settings.placement === 'turni') {
      if (i !== this.current) return this.err('Aspetta il tuo turno di schieramento.');
      const cap = Math.min(this.setupStep(), this.pendingAtRoundStart);
      if (this.placedThisRound + n > cap) n = cap - this.placedThisRound;
      if (n <= 0) return this.err('Hai già piazzato le armate di questo giro.');
      this.armies[t] += n; this.pending[i] -= n; this.placedThisRound += n;
      this.bump();
      if (this.placedThisRound >= cap) this.nextSetupTurn();
      return { ok: true };
    }
    if (this.setupReady[i]) return this.err('Hai già confermato.');
    if (this.pending[i] <= 0) return this.err('Non hai più armate da schierare.');
    n = Math.min(n, this.pending[i]);
    this.armies[t] += n; this.pending[i] -= n;
    this.bump();
    return { ok: true };
  }
  unplaceSetup(id, t) {
    if (this.phase !== 'setup' || this.settings.placement !== 'simultaneo') return this.err('Non disponibile.');
    const i = this.idx(id);
    if (this.setupReady[i] || this.owner[t] !== i || this.armies[t] <= 1) return this.err('Non puoi togliere armate qui.');
    this.armies[t]--; this.pending[i]++; this.bump();
    return { ok: true };
  }
  confirmSetup(id) {
    if (this.phase !== 'setup' || this.settings.placement !== 'simultaneo') return this.err('Non disponibile.');
    const i = this.idx(id);
    if (this.pending[i] > 0) return this.err(`Devi ancora schierare ${this.pending[i]} armate.`);
    this.setupReady[i] = true; this.bump();
    if (this.setupReady.every(Boolean)) this.beginPlay();
    return { ok: true };
  }
  nextSetupTurn() {
    this.placedThisRound = 0;
    if (this.pending.every(x => x <= 0)) return this.beginPlay();
    let k = this.current;
    for (let s = 0; s < this.players.length; s++) { k = (k + 1) % this.players.length; if (this.pending[k] > 0) break; }
    this.current = k;
    this.pendingAtRoundStart = this.pending[k];
    this.bump(true);
  }
  autoSetup(i) {
    if (this.settings.placement === 'turni') {
      const cap = Math.min(this.setupStep(), this.pendingAtRoundStart) - this.placedThisRound;
      for (const [t, k] of Object.entries(this.distribute(i, cap))) { this.armies[t] += k; this.pending[i] -= k; }
      this.nextSetupTurn();
    } else {
      for (const [t, k] of Object.entries(this.distribute(i, this.pending[i]))) { this.armies[t] += k; this.pending[i] -= k; }
      this.setupReady[i] = true;
      if (this.setupReady.every(Boolean)) this.beginPlay();
    }
    this.bump();
  }

  beginPlay() {
    this.turnNo = 1;
    this.unitIdx = 0;
    this.addLog('Schieramento completato. Si combatte!');
    this.snapshotContinents();
    this.startRound();
  }

  // ------------- giri e turni -------------
  // armate per turno nello schieramento a turni: 3 nel Risiko classico, di più con truppe abbondanti
  setupStep() { return { classico: 3, abbondanti: 5, massicce: 6 }[this.settings.startArmies] || 3; }
  // Tributo: a ogni giro un po' d'oro a tutti, di più a chi ha continenti; chi è povero riceve l'aiuto del re
  payIncome() {
    const pay = {};
    this.players.forEach((p, i) => {
      if (!p.alive) return;
      let g = 0, conts = 0, help = 0;
      if (this.settings.income !== false) {
        conts = this.M.MAP.continents.filter(c => c.territories.every(t => this.owner[t] === i)).length;
        g = 10 + Math.floor(this.terrCount(i) / 6) + conts * 5;
        if ((p.gold || 0) < 40) help = 15;
      } else if ((p.gold ?? 100) < 10) help = 10;
      if (!g && !help) return;
      p.gold = (p.gold || 0) + g + help;
      pay[i] = { g, help, conts };
    });
    this.lastIncome = { at: Date.now(), turn: this.turnNo, pay };
  }
  startRound() {
    this.payIncome();
    this.allianceRound();
    if (this.phase === 'over') return;
    this.eventRound();
    if (this.settings.simReinforce) return this.startMuster();
    this.startUnit();
  }

  // Rinforzi simultanei: tutti i vivi schierano insieme
  startMuster() {
    this.muster = {};
    this.players.forEach((p, i) => {
      if (!p.alive) return;
      const r = this.reinforcementsFor(i);
      this.muster[i] = { pending: r.total, info: r, ready: false };
    });
    this.phase = 'muster';
    this.active = []; this.tp = {};
    this.addLog(`Giro ${this.turnNo}: tutti schierano i rinforzi insieme.`);
    this.bump(true);
  }
  placeMuster(i, t, n) {
    const m = this.muster[i];
    if (!m || m.ready) return this.err('Hai già confermato i rinforzi.');
    if (this.owner[t] !== i) return this.err('Puoi schierare solo nei tuoi territori.');
    n = Math.max(1, Math.min(Math.floor(n), m.pending));
    if (!m.pending) return this.err('Non hai più armate da schierare.');
    this.armies[t] += n; m.pending -= n;
    if (!m.pending) m.ready = true;
    this.bump();
    this.checkMusterDone();
    return { ok: true };
  }
  autoMuster(i) {
    const m = this.muster[i]; if (!m) return;
    for (const [t, k] of Object.entries(this.distribute(i, m.pending))) { this.armies[t] += k; m.pending -= k; }
    m.ready = true;
    this.bump();
    this.checkMusterDone();
  }
  checkMusterDone() {
    if (this.phase !== 'muster') return;
    if (Object.values(this.muster).every(m => m.ready)) {
      this.muster = null;
      this.phase = 'turn';
      this.unitIdx = 0;
      this.startUnit();
    }
  }

  unitMembers(u) {
    return this.teamSim ? this.players.map((p, i) => i).filter(i => this.players[i].team === u && this.players[i].alive) : (this.players[u].alive ? [u] : []);
  }

  startUnit() {
    // salta le unità senza giocatori vivi (a fine elenco inizia un nuovo giro)
    if (!this.unitMembers(this.units[this.unitIdx]).length) return this.nextUnit();
    const members = this.unitMembers(this.units[this.unitIdx]);
    this.maybeSpawnEvent();
    this.phase = 'turn';
    this.active = members;
    this.current = members[0];
    this.tp = {};
    this.battles = [];
    const parts = [];
    for (const i of members) {
      const sim = this.settings.simReinforce;
      const r = sim ? { total: 0, territories: this.terrCount(i), continents: [] } : this.reinforcementsFor(i);
      this.tp[i] = { phase: r.total > 0 ? 'reinforce' : 'attack', reinforce: r.total, reinforceInfo: r, conquer: null, conquered: 0, attacks: 0, battled: [], airUsed: 0 };
      parts.push(sim ? this.nameOf(i) : `${this.nameOf(i)} (+${r.total})`);
    }
    this.addLog(this.teamSim ? `Turno della Squadra ${this.players[members[0]].team}: ${parts.join(', ')}.` : `Turno di ${parts[0]}${this.tp[members[0]].reinforceInfo.continents.length ? ', bonus ' + this.tp[members[0]].reinforceInfo.continents.map(c => this.cn(c)).join(', ') : ''}.`);
    this.bump(true);
  }

  finishPlayer(i) {
    const st = this.tp[i];
    if (!st || st.phase === 'done') return;
    if (st.conquered) { this.drawCard(i); if (this.fac(i) === 'nomadi' && st.conquered >= 3) this.drawCard(i); }
    this.settleBets(b => b.attacker === i, false);
    st.phase = 'done';
    this.bump();
    if (this.phase !== 'turn') return;
    if (this.active.every(k => !this.tp[k] || this.tp[k].phase === 'done' || !this.players[k].alive)) this.nextUnit();
  }

  nextUnit() {
    this.unitIdx++;
    if (this.unitIdx >= this.units.length) { this.unitIdx = 0; this.turnNo++; this.active = []; this.tp = {}; return this.startRound(); }
    this.startUnit();
  }

  // ------------- azioni del turno -------------
  tradeCards(id, cardIdx) {
    const i = this.idx(id);
    let target;
    if (this.phase === 'muster' && this.muster && this.muster[i] && !this.muster[i].ready) target = this.muster[i];
    else if (this.phase === 'turn' && this.tp[i] && this.tp[i].phase === 'reinforce') target = this.tp[i];
    else return this.err('Puoi giocare un tris solo mentre schieri i rinforzi.');
    const pl = this.players[i];
    if (!Array.isArray(cardIdx) || cardIdx.length !== 3 || new Set(cardIdx).size !== 3) return this.err('Seleziona 3 carte.');
    const cards = cardIdx.map(k => pl.cards[k]);
    if (cards.some(c => !c)) return this.err('Carte non valide.');
    let val = trisValue(cards);
    if (!val) return this.err('Queste 3 carte non formano un tris valido.');
    if (this.settings.escalating) val = this.nextTradeValue();
    this.tradesDone++;
    let extra = 0;
    const bonusT = [];
    for (const c of cards) if (c.t >= 0 && this.owner[c.t] === i) { this.armies[c.t] += 2; extra += 2; bonusT.push(c.t); }
    if (target.pending !== undefined) target.pending += val; else target.reinforce += val;
    pl.cards = pl.cards.filter((_, k) => !cardIdx.includes(k));
    this.discard.push(...cards);
    this.addLog(`${pl.name} gioca un tris: +${val} armate${extra ? ` (+${extra} sui territori delle carte: ${bonusT.map(t => this.tn(t)).join(', ')})` : ''}.`);
    if (val + extra >= 14) this.addNews('bigTrade', { p: pl.name, n: val + extra });
    this.bump();
    return { ok: true };
  }

  placeReinforcement(id, t, n = 1) {
    const i = this.idx(id);
    if (this.phase === 'muster') return this.placeMuster(i, t, n);
    const st = this.tp[i];
    if (this.phase !== 'turn' || !st || st.phase !== 'reinforce') return this.err('Non puoi schierare ora.');
    if (this.owner[t] !== i) return this.err('Puoi schierare solo nei tuoi territori.');
    n = Math.max(1, Math.min(Math.floor(n), st.reinforce));
    this.armies[t] += n; st.reinforce -= n;
    if (st.reinforce === 0) st.phase = 'attack';
    this.bump();
    this.checkWin(i);
    return { ok: true };
  }
  confirmMuster(id) {
    const i = this.idx(id);
    if (this.phase !== 'muster' || !this.muster[i]) return this.err('Non disponibile.');
    if (this.muster[i].pending) return this.err(`Devi ancora schierare ${this.muster[i].pending} armate.`);
    this.muster[i].ready = true; this.bump(); this.checkMusterDone();
    return { ok: true };
  }

  // Un attacco apre una "battaglia": finestra di scommesse (e scelta dei dadi del difensore),
  // poi l'attaccante tocca per lanciare i dadi.
  attack(id, from, to, dice, blitz = false, naval = false) {
    const [i, st] = this.myTp(id);
    if (!st || st.phase !== 'attack') return this.err('Non puoi attaccare ora.');
    if (this.owner[from] !== i) return this.err('Devi attaccare da un tuo territorio.');
    if (this.ally(this.owner[to], i)) return this.err(this.owner[to] === i ? 'Non puoi attaccare un tuo territorio.' : 'Non puoi attaccare un alleato.');
    if (this.armies[from] < 2) return this.err('Servono almeno 2 armate per attaccare.');
    const pl = this.players[i];
    if (naval && (!pl.items || !pl.items.galeone)) return this.err('Non hai galeoni: comprane uno in bottega.');
    if (this.allied(i, this.owner[to])) this.betray(i, this.owner[to]);
    if (naval) {
      if (!pl.items || !pl.items.galeone) return this.err('Non hai galeoni: comprane uno in bottega.');
      if (!this.M.MAP.territories[from].coastal || !this.M.MAP.territories[to].coastal) return this.err('Lo sbarco parte e arriva su territori costieri.');
      if (this.M.dist(from, to) > NAVAL_RANGE) return this.err('Troppo lontano per il galeone.');
    } else if (!this.M.ADJ[from].has(to)) return this.err('I territori non sono confinanti.');
    if (this.battles.some(bt => bt.to === to)) return this.err('Su quel territorio c\'è già una battaglia in corso.');
    const defender = this.owner[to];
    const ad = Math.max(1, Math.min(3, this.armies[from] - 1, blitz ? 3 : (dice || 3)));
    if (naval) pl.items.galeone--;
    st.attacks++;
    const now = Date.now();
    const first = !st.battled.includes(to);
    st.battled.push(to);
    const watchers = this.players.map((p, k) => k).filter(k => k !== i && !this.players[k].bot && !this.players[k].left && this.players[k].connected !== false);
    const needDef = this.settings.defenderDice && !this.isAuto(defender) && this.players[defender].connected !== false && this.armies[to] > 1;
    const betMs = first && watchers.length ? (this.settings.betSeconds || 0) * 1000 : 0;
    const winMs = Math.max(betMs, needDef ? 15000 : 0);
    const o = winMs && betMs ? this.odds(from, to) : null;
    const bt = { id: (this.btSeq = (this.btSeq || 0) + 1), attacker: i, defender, from, to, dice: ad, blitz: !!blitz, naval: !!naval,
      stage: winMs ? 'betting' : 'roll', at: now, closesAt: now + winMs, rollSince: winMs ? null : now,
      watchers: betMs ? watchers : [], ready: [], needDef, defDice: null, odds: o };
    this.battles.push(bt);
    st.phase = 'battle';
    this.bump();
    return { ok: true, battle: bt.id };
  }

  battleOf(i) { return this.battles.find(b => b.attacker === i); }
  // il difensore sceglie i dadi durante la finestra
  defend(id, n) {
    const i = this.idx(id);
    const bt = this.battles.find(b => b.defender === i && b.stage === 'betting' && b.needDef);
    if (!bt) return this.err('Nessun attacco da respingere.');
    bt.defDice = Math.max(1, Math.min(3, Math.floor(n) || 3));
    if (!bt.ready.includes(i)) bt.ready.push(i);
    this.maybeCloseWindow(bt);
    this.bump();
    return { ok: true };
  }
  passBet(id, btId) {
    const i = this.idx(id);
    const bt = this.battles.find(b => b.id === btId && b.stage === 'betting');
    if (!bt) return this.err('Le scommesse sono chiuse.');
    if (!bt.ready.includes(i)) bt.ready.push(i);
    this.maybeCloseWindow(bt);
    this.bump();
    return { ok: true };
  }
  maybeCloseWindow(bt) {
    if (bt.stage !== 'betting') return;
    const allWatch = bt.watchers.every(k => bt.ready.includes(k) || !this.players[k].alive && false);
    const defOk = !bt.needDef || bt.defDice !== null;
    if ((allWatch && defOk) || Date.now() >= bt.closesAt) { bt.stage = 'roll'; bt.rollSince = Date.now(); }
  }
  cancelBattle(id) {
    const i = this.idx(id);
    const bt = this.battleOf(i);
    if (!bt || bt.stage !== 'betting') return this.err('Non puoi più annullare: i dadi sono pronti.');
    this.battles = this.battles.filter(b => b !== bt);
    if (bt.naval) this.players[i].items.galeone++;
    // rimborsa le scommesse di questa battaglia
    this.bets = (this.bets || []).filter(x => { if (x.battle === bt.id) { this.players[x.bettor].gold += x.stake; return false; } return true; });
    const st = this.tp[i]; if (st) { st.phase = 'attack'; st.battled = st.battled.filter(t => t !== bt.to); }
    this.bump();
    return { ok: true };
  }
  // l'attaccante lancia i dadi
  roll(id) {
    const i = this.idx(id);
    const bt = this.battleOf(i);
    if (!bt) return this.err('Nessuna battaglia da combattere.');
    if (bt.stage !== 'roll') return this.err('Aspetta: le scommesse sono ancora aperte.');
    return this.fight(bt);
  }
  fight(bt) {
    this.battles = this.battles.filter(b => b !== bt);
    const st = this.tp[bt.attacker];
    if (st && st.phase === 'battle') st.phase = 'attack';
    if (!st || this.owner[bt.from] !== bt.attacker || this.armies[bt.from] < 2 || this.ally(this.owner[bt.to], bt.attacker)) { this.bump(); return { ok: true }; }
    return this.resolveAttack(bt.attacker, bt.from, bt.to, Math.min(bt.dice, this.armies[bt.from] - 1), bt.blitz, bt.defDice, bt.naval);
  }

  // ------------- truppe speciali -------------
  buy(id, item) {
    const i = this.idx(id);
    if (!this.settings.shop) return this.err('La bottega non è attiva in questa partita.');
    if (i < 0 || !['setup', 'muster', 'turn'].includes(this.phase)) return this.err('La bottega è chiusa.');
    const it = SHOP[item]; if (!it) return this.err('Articolo sconosciuto.');
    const p = this.players[i];
    if (!p.alive) return this.err('Sei fuori dai giochi.');
    if ((p.gold || 0) < it.price) return this.err(`Servono ${it.price} oro.`);
    p.gold -= it.price;
    if (item === 'drago') p.dragons = (p.dragons || 0) + 1; else p.items[item] = (p.items[item] || 0) + 1;
    this.addLog(`🏪 ${p.name} compra: ${it.icon} ${it.name}.`);
    this.bump();
    return { ok: true };
  }
  canUseNow(i) { return (this.phase === 'turn' && this.isActive(i) && this.tp[i].phase !== 'battle') || (this.phase === 'muster' && this.muster && this.muster[i] && !this.muster[i].ready); }
  useMago(id, t) {
    const i = this.idx(id); const p = this.players[i];
    if (!this.canUseNow(i)) return this.err('Il mago si usa durante il tuo turno.');
    if (!p.items.mago) return this.err('Non hai maghi.');
    if (this.owner[t] !== i) return this.err('Scegli un tuo territorio.');
    p.items.mago--; this.armies[t] += 4;
    this.lastSpecial = { kind: 'mago', to: t, by: i, at: Date.now() };
    this.addLog(`🧙 Il mago di ${p.name} evoca 4 armate a ${this.tn(t)}.`);
    this.bump(); return { ok: true };
  }
  useGolem(id, t) {
    const i = this.idx(id); const p = this.players[i];
    if (!this.canUseNow(i)) return this.err('Il golem si piazza durante il tuo turno.');
    if (!p.items.golem) return this.err('Non hai golem.');
    if (this.owner[t] !== i) return this.err('Scegli un tuo territorio.');
    if (this.golems[t] !== undefined) return this.err('Lì c\'è già un golem.');
    p.items.golem--; this.golems[t] = i;
    this.lastSpecial = { kind: 'golem', to: t, by: i, at: Date.now() };
    this.addLog(`🗿 ${p.name} piazza un golem di pietra a ${this.tn(t)}.`);
    this.bump(); return { ok: true };
  }
  thief(id, to) {
    const [i, st] = this.myTp(id);
    if (!st || !['reinforce', 'attack', 'fortify'].includes(st.phase)) return this.err('Il ladro agisce durante il tuo turno.');
    const p = this.players[i];
    if (!p.items.ladro) return this.err('Non hai carte Ladro: comprale in bottega.');
    if (st.thiefUsed) return this.err('Hai già mandato un ladro in questo turno.');
    const v = this.owner[to];
    if (v === undefined || v === i || this.ally(v, i) && this.settings.teams) return this.err('Scegli un territorio nemico.');
    if (![...this.M.ADJ[to]].some(u => this.owner[u] === i)) return this.err('Il ladro parte da un tuo territorio confinante.');
    if (this.allied(i, v)) this.betray(i, v);
    p.items.ladro--; st.thiefUsed = true;
    const vp = this.players[v];
    const guarded = this.golems && this.golems[to] !== undefined;
    const ok = this.rnd() < (guarded ? 0.45 : 0.67);
    const res = { by: i, victim: v, to, ok, gold: 0, loot: null, territory: false, at: Date.now() };
    if (!ok) {
      vp.gold = (vp.gold || 0) + 15; res.bounty = 15;
      this.addLog(`🚨 Il ladro di ${p.name} viene catturato a ${this.tn(to)}! ${vp.name} incassa la taglia di 15 oro.`);
    } else {
      const g = Math.min(80, Math.floor((vp.gold || 0) * 0.3));
      vp.gold = (vp.gold || 0) - g; p.gold = (p.gold || 0) + g; res.gold = g;
      // una proprietà a caso: carta, truppa della bottega, drago o il golem del territorio
      const pool = [];
      if (vp.cards.length) pool.push('card');
      for (const [k, n] of Object.entries(vp.items || {})) if (n > 0) pool.push('item:' + k);
      if (vp.dragons) pool.push('drago');
      if (guarded) pool.push('golem');
      if (pool.length) {
        const pick = pool[Math.floor(this.rnd() * pool.length)];
        if (pick === 'card') { const c = vp.cards.splice(Math.floor(this.rnd() * vp.cards.length), 1)[0]; p.cards.push(c); res.loot = { kind: 'card', icon: '🃏', name: 'una carta territorio' }; }
        else if (pick === 'drago') { vp.dragons--; p.dragons = (p.dragons || 0) + 1; res.loot = { kind: 'drago', icon: '🐉', name: 'un drago' }; }
        else if (pick === 'golem') { delete this.golems[to]; p.items.golem = (p.items.golem || 0) + 1; res.loot = { kind: 'golem', icon: '🗿', name: 'il golem di guardia' }; }
        else { const k = pick.slice(5); vp.items[k]--; p.items[k] = (p.items[k] || 0) + 1; res.loot = { kind: k, icon: SHOP[k].icon, name: SHOP[k].name }; }
      }
      // territorio sguarnito: il ladro alza la tua bandiera
      if (this.armies[to] === 1 && this.terrCount(v) > 1 && this.rnd() < 0.4) {
        this.owner[to] = i; res.territory = true;
        if (this.golems && this.golems[to] !== undefined) delete this.golems[to];
      }
      this.addLog(`🦹 Il ladro di ${p.name} colpisce ${vp.name} a ${this.tn(to)}: ${g} oro${res.loot ? ' e ' + res.loot.name : ''}${res.territory ? ', e si prende pure il territorio!' : '.'}`);
      if (g >= 40 || res.territory) this.addNews('thief', { p: p.name, d: vp.name, t: this.tn(to), g });
    }
    this.lastThief = res;
    if (res.territory) this.checkWin(i);
    this.bump(); return { ok: true, thief: res };
  }
  airStrike(id, from, to) {
    const [i, st] = this.myTp(id);
    if (!st || st.phase !== 'attack') return this.err('Gli attacchi aerei si fanno nella fase di attacco.');
    const p = this.players[i];
    if ((p.items.grifoni || 0) - st.airUsed <= 0) return this.err(p.items.grifoni ? 'Le tue squadriglie hanno già volato in questo turno.' : 'Non hai grifoni: comprali in bottega.');
    if (this.owner[from] !== i) return this.err('Decolla da un tuo territorio.');
    if (this.ally(this.owner[to], i)) return this.err('Scegli un bersaglio nemico.');
    if (this.M.dist(from, to) > AIR_RANGE) return this.err('Bersaglio fuori gittata.');
    if (this.allied(i, this.owner[to])) this.betray(i, this.owner[to]);
    st.airUsed++;
    const dice = rollN(3, this.rnd);
    if (this.golems[to] !== undefined) { /* il golem non ferma gli aerei */ }
    let kills = dice.filter(d => d >= 4).length;
    kills = Math.min(kills, this.armies[to] - 1);
    const shot = dice.includes(1);
    this.armies[to] -= kills;
    if (shot) p.items.grifoni--;
    this.lastAir = { from, to, dice, kills, shot, by: i, defender: this.owner[to], at: Date.now() };
    this.addLog(`🦅 Attacco aereo di ${p.name} su ${this.tn(to)}: ${kills} armate distrutte${shot ? ', ma una squadriglia viene abbattuta!' : '.'}`);
    if (kills >= 3) this.addNews('bigBattle', { t: this.tn(to), n: kills });
    this.bump(); return { ok: true };
  }

  // distribuzione "intelligente" delle armate sui confini più minacciati
  distribute(i, n) {
    const front = this.frontier(i);
    const out = {};
    const score = t => {
      const foes = [...this.M.ADJ[t]].filter(u => !this.ally(this.owner[u], i));
      const threat = foes.reduce((s, u) => s + this.armies[u], 0);
      const weak = foes.length ? Math.min(...foes.map(u => this.armies[u])) : 99;
      const cur = this.armies[t] + (out[t] || 0);
      return Math.min(threat, 14) * 0.6 + (weak <= 2 ? 3 : 0) - cur * 0.9 - Math.max(0, cur - 8) * 0.6;
    };
    for (let k = 0; k < n; k++) {
      let best = front[0], bs = -1e9;
      for (const t of front) { const v = score(t); if (v > bs) { bs = v; best = t; } }
      out[best] = (out[best] || 0) + 1;
    }
    return out;
  }
  autoPlace(id) {
    const i = this.idx(id);
    let n = 0, apply;
    if (this.phase === 'setup' && this.settings.placement === 'simultaneo' && !this.setupReady[i]) { n = this.pending[i]; apply = (t, k) => { this.armies[t] += k; this.pending[i] -= k; }; }
    else if (this.phase === 'setup' && this.settings.placement === 'turni' && this.current === i) { n = Math.min(this.setupStep(), this.pendingAtRoundStart) - this.placedThisRound; apply = (t, k) => { this.armies[t] += k; this.pending[i] -= k; this.placedThisRound += k; }; }
    else if (this.phase === 'muster' && this.muster[i] && !this.muster[i].ready) { n = this.muster[i].pending; apply = (t, k) => { this.armies[t] += k; this.muster[i].pending -= k; }; }
    else if (this.phase === 'turn' && this.tp[i] && this.tp[i].phase === 'reinforce') { n = this.tp[i].reinforce; apply = (t, k) => { this.armies[t] += k; this.tp[i].reinforce -= k; }; }
    else return this.err('Non hai armate da schierare ora.');
    if (n <= 0) return this.err('Non hai armate da schierare.');
    const d = this.distribute(i, n);
    for (const [t, k] of Object.entries(d)) apply(+t, k);
    this.lastAutoPlace = { by: i, at: Date.now(), map: d };
    // avanza la fase
    if (this.phase === 'setup' && this.settings.placement === 'turni') this.nextSetupTurn();
    else if (this.phase === 'muster') { this.muster[i].ready = true; this.checkMusterDone(); }
    else if (this.phase === 'turn') this.tp[i].phase = 'attack';
    this.bump();
    return { ok: true, placed: d };
  }

  rollOnce(from, to, ad, ddChoice, naval) {
    const i = this.owner[from], defender = this.owner[to];
    const dd = Math.min(3, this.armies[to], ddChoice || 3);
    const A = rollN(ad, this.rnd), D = rollN(dd, this.rnd);
    const mods = { a: false, d: false };
    const fa = this.fac(i), fd = this.fac(defender);
    if ((fa === 'orchi' && ad === 3) || (fa === 'pirati' && this.M.SEA.has(`${from}-${to}`))) { if (A[0] < 6) { A[0]++; mods.a = true; } }
    if (naval && !mods.a && A[0] < 6) { A[0]++; mods.a = true; }
    if ((fd === 'nani' || (this.golems && this.golems[to] !== undefined)) && D[0] < 6) { D[0]++; mods.d = true; }
    if (!mods.d && D[0] < 6 && this.alliesOf(defender, 'public').some(k => k !== i && [...this.M.ADJ[to]].some(u => this.owner[u] === k))) { D[0]++; mods.d = true; mods.support = true; }
    A.sort((x, y) => y - x); D.sort((x, y) => y - x);
    let la = 0, ld = 0;
    for (let k = 0; k < Math.min(ad, dd); k++) { if (A[k] > D[k]) ld++; else la++; }
    this.armies[from] -= la; this.armies[to] -= ld;
    return { a: A, d: D, la, ld, mods };
  }

  resolveAttack(i, from, to, ad, blitz, ddChoice, naval) {
    const defender = this.owner[to];
    const st = this.tp[i];
    const startA = this.armies[from], startD = this.armies[to];
    const rolls = [];
    let lostA = 0, lostD = 0, usedDice = ad;
    do {
      const a = Math.max(1, Math.min(3, this.armies[from] - 1, ad));
      const r = this.rollOnce(from, to, a, ddChoice, naval);
      lostA += r.la; lostD += r.ld; usedDice = a;
      rolls.push(r);
    } while (blitz && this.armies[to] > 0 && this.armies[from] > 1);
    const conquered = this.armies[to] === 0;
    this.lastAttack = { from, to, attacker: i, defender, rolls: rolls.slice(-6), nRolls: rolls.length, lostA, lostD, conquered, naval: !!naval, at: Date.now(), seq: (this.lastAttack ? this.lastAttack.seq || 0 : 0) + 1 };
    this.addLog(`${this.nameOf(i)} attacca ${this.tn(to)} (${this.nameOf(defender)}) da ${this.tn(from)}: perde ${lostA}, il difensore perde ${lostD}${conquered ? ' — CONQUISTATO!' : '.'}`);
    if (lostA + lostD >= 8) this.addNews('bigBattle', { t: this.tn(to), n: lostA + lostD });
    if (conquered && startA - 1 < startD) this.addNews('underdog', { p: this.nameOf(i), d: this.nameOf(defender), t: this.tn(to) });
    if (!conquered && blitz && lostA >= 5 && lostA >= 2 * lostD) this.addNews('heroicDefense', { t: this.tn(to), d: this.nameOf(defender), p: this.nameOf(i), n: lostA });
    if (conquered) this.takeTerritory(i, from, to, usedDice, defender);
    this.bump();
    return { ok: true, conquered };
  }

  takeTerritory(i, from, to, usedDice, defender) {
    const st = this.tp[i];
    this.owner[to] = i;
    st.conquered++;
    if (this.golems && this.golems[to] !== undefined) { delete this.golems[to]; this.addLog(`🗿 Il golem di ${this.tn(to)} crolla.`); }
    this.players[i].gold = (this.players[i].gold || 0) + 5;
    if (st.conquered === 4 || st.conquered === 7) this.addNews('streak', { p: this.nameOf(i), n: st.conquered });
    const minMove = Math.max(1, Math.min(usedDice, this.armies[from] - 1));
    this.armies[from] -= minMove; this.armies[to] += minMove;
    this.lastMove = { from, to, n: minMove, at: Date.now(), owner: i };
    this.conquests = (this.conquests || []).concat([{ t: to, from: defender, by: i, at: Date.now() }]).slice(-30);
    this.settleBets(b => b.attacker === i && b.to === to, true);
    st.conquer = { from, to, min: minMove, max: minMove + this.armies[from] - 1 };
    st.phase = 'conquer';
    this.continentNews();
    if (this.terrCount(defender) === 0) this.eliminate(defender, i);
    if (this.phase === 'over') { st.conquer = null; return; }
    if (st.conquer.min === st.conquer.max) { st.conquer = null; st.phase = 'attack'; this.checkWin(i); }
  }

  snapshotContinents() {
    this.continentOwner = {};
    for (const c of this.M.MAP.continents) {
      const o = this.owner[c.territories[0]];
      this.continentOwner[c.id] = c.territories.every(t => this.owner[t] === o) ? o : -1;
    }
  }
  continentNews() {
    const prev = this.continentOwner || {};
    this.snapshotContinents();
    for (const c of this.M.MAP.continents) {
      const a = prev[c.id] ?? -1, b = this.continentOwner[c.id];
      if (a === b) continue;
      if (b >= 0) this.addNews('continent', { p: this.nameOf(b), c: this.cn(c.id) });
      else if (a >= 0) this.addNews('lostContinent', { p: this.nameOf(a), c: this.cn(c.id) });
    }
  }

  dragon(id, to) {
    const [i, st] = this.myTp(id);
    if (!st || st.phase !== 'attack') return this.err('Il drago si usa nella fase di attacco del tuo turno.');
    const pl = this.players[i];
    if (!pl.dragons) return this.err('Non hai più draghi.');
    if (this.ally(this.owner[to], i)) return this.err('Scegli un territorio nemico.');
    if (![...this.M.ADJ[to]].some(u => this.owner[u] === i)) return this.err('Il drago può colpire solo territori confinanti con i tuoi.');
    if (this.armies[to] < 2) return this.err('Lì c\'è una sola armata: il drago non serve.');
    if (this.allied(i, this.owner[to])) this.betray(i, this.owner[to]);
    const kill = Math.min(5, Math.floor(this.armies[to] / 2));
    this.armies[to] -= kill; pl.dragons--;
    this.lastDragon = { to, kill, by: i, at: Date.now() };
    this.addLog(`🐉 Il drago di ${pl.name} incendia ${this.tn(to)}: ${kill} armate di ${this.nameOf(this.owner[to])} distrutte!`);
    this.addNews('dragon', { p: pl.name, t: this.tn(to), n: kill });
    this.bump();
    return { ok: true };
  }

  moveIn(id, n) {
    const [i, st] = this.myTp(id);
    if (!st || st.phase !== 'conquer') return this.err('Niente da spostare.');
    const c = st.conquer;
    n = Math.max(c.min, Math.min(c.max, Math.floor(n)));
    const extra = Math.min(n - c.min, this.armies[c.from] - 1);
    this.armies[c.from] -= extra; this.armies[c.to] += extra;
    if (extra) this.lastMove = { from: c.from, to: c.to, n: extra, at: Date.now(), owner: i };
    st.conquer = null;
    st.phase = 'attack';
    this.bump();
    this.checkWin(i);
    return { ok: true };
  }

  eliminate(def, by) {
    const dp = this.players[def];
    dp.alive = false;
    const got = dp.cards.length;
    this.players[by].cards.push(...dp.cards);
    dp.cards = [];
    this.players[by].gold = (this.players[by].gold || 0) + 50;
    this.players[by].kills = (this.players[by].kills || 0) + 1;
    for (const bt of this.battles.filter(b => b.defender === def || b.attacker === def)) { if (this.tp[bt.attacker] && this.tp[bt.attacker].phase === 'battle') this.tp[bt.attacker].phase = 'attack'; }
    this.battles = this.battles.filter(b => b.defender !== def && b.attacker !== def);
    if (this.tp[def]) this.tp[def].phase = 'done';
    this.addLog(`☠ ${dp.name} è stato eliminato da ${this.nameOf(by)}${got ? ` (che riceve ${got} carte)` : ''}.`);
    this.addNews('eliminated', { d: dp.name, p: this.nameOf(by) });
    const byObj = this.players[by].objective;
    if (byObj && byObj.type === 'destroy' && !byObj.converted && byObj.color === dp.color) return this.win(by);
    this.players.forEach((p, k) => {
      const o = p.objective;
      if (o && o.type === 'destroy' && !o.converted && o.color === dp.color && k !== by) o.converted = true;
    });
    this.checkLastStanding(by);
  }

  checkLastStanding(by) {
    const alive = this.players.map((p, k) => k).filter(k => this.players[k].alive);
    if (alive.every(k => this.ally(k, by))) this.win(by);
  }

  endAttack(id) {
    const [, st] = this.myTp(id);
    if (!st || st.phase !== 'attack') return this.err('Non sei in fase di attacco.');
    st.phase = 'fortify';
    this.bump();
    return { ok: true };
  }

  fortify(id, from, to, n) {
    const [i, st] = this.myTp(id);
    if (!st || st.phase !== 'fortify') return this.err('Non puoi spostare ora.');
    if (this.owner[from] !== i || this.owner[to] !== i) return this.err('Entrambi i territori devono essere tuoi.');
    if (from === to) return this.err('Scegli due territori diversi.');
    if (!this.connected(i, from, to)) return this.err(this.canLongMove(i) ? 'I territori devono essere collegati da territori tuoi.' : 'Lo spostamento è possibile solo tra territori confinanti.');
    n = Math.floor(n);
    if (n < 1 || n > this.armies[from] - 1) return this.err('Numero di armate non valido (almeno 1 deve restare).');
    this.armies[from] -= n; this.armies[to] += n;
    this.lastMove = { from, to, n, at: Date.now(), owner: i };
    this.addLog(`${this.nameOf(i)} sposta ${n} armate da ${this.tn(from)} a ${this.tn(to)}.`);
    this.bump();
    return this.endTurn(id);
  }

  // termina il turno del giocatore (force: anche se non ha finito, es. timer)
  endTurn(id, force = false) {
    const i = this.idx(id);
    if (this.phase === 'over') return this.err('Partita finita.');
    const st = this.tp[i];
    if (this.phase !== 'turn' || !st || st.phase === 'done') return this.err('Non è il tuo turno.');
    if (st.phase === 'reinforce' && st.reinforce > 0) {
      if (!force) return this.err(`Devi ancora schierare ${st.reinforce} armate.`);
      this.autoReinforce(i);
    }
    for (const bt of this.battles.filter(b => b.attacker === i)) {
      if (bt.stage === 'betting' && !force) return this.err('Prima finisci (o annulla) la battaglia in corso.');
      if (bt.stage === 'betting') { this.cancelBattle(id); continue; }
      this.fight(bt); if (this.phase === 'over') return { ok: true };
    }
    if (st.phase === 'battle') st.phase = 'attack';
    if (st.phase === 'conquer') this.moveIn(id, st.conquer.min);
    if (this.phase === 'over') return { ok: true };
    if (this.checkWin(i)) return { ok: true };
    this.finishPlayer(i);
    return { ok: true };
  }

  autoReinforce(i) {
    const st = this.tp[i];
    for (const [t, k] of Object.entries(this.distribute(i, st.reinforce))) { this.armies[t] += k; st.reinforce -= k; }
    st.phase = 'attack';
  }

  drawCard(i) {
    if (!this.deck.length) { this.deck = shuffle(this.discard, this.rnd); this.discard = []; }
    if (!this.deck.length) return;
    this.players[i].cards.push(this.deck.pop());
    this.addLog(`${this.nameOf(i)} pesca una carta.`);
  }

  checkWin(i) {
    if (this.phase === 'over') return true;
    const o = this.players[i].objective;
    if (!o) return false;
    let done = false;
    const mine = this.owner.map((ow, t) => (ow === i ? t : -1)).filter(t => t >= 0);
    if (o.type === 'world') done = mine.length === this.M.N;
    else if (o.type === 'team') done = this.owner.every(ow => this.ally(ow, i));
    else if (o.type === 'territories') done = mine.filter(t => this.armies[t] >= o.min).length >= o.count;
    else if (o.type === 'destroy') { if (o.converted) done = mine.length >= o.fallback; }
    else if (o.type === 'continents') {
      const owned = this.M.MAP.continents.filter(c => this.ownsContinent(i, c.id)).map(c => c.id);
      done = o.list.every(c => owned.includes(c)) && (!o.plusOne || owned.length >= o.list.length + 1);
    }
    if (done) this.win(i);
    return done;
  }

  win(i) {
    this.phase = 'over';
    this.winner = i;
    this.battles = [];
    const T = this.settings.teams;
    this.winnerTeam = T ? this.players[i].team : null;
    if (this.peace) {
      this.addLog(`🕊️ Pace di Eldoria! Vincono insieme: ${this.peace.map(k => this.nameOf(k)).join(', ')}.`);
      this.addNews('continent', { p: 'l\'alleanza di ' + this.peace.map(k => this.nameOf(k)).join(' e '), c: 'Eldoria in pace' });
      this.bump(true); return true;
    }
    if (this.final) {
      const top = T ? this.final.teams[0] : this.final.players[0];
      this.addLog(T ? `🏁 Classifica finale: vince la Squadra ${top.team} con ${top.terr} territori.` : `🏁 Classifica finale: vince ${top.name} con ${top.terr} territori e ${top.armies} armate.`);
      this.bump(true); return true;
    }
    this.addLog(T
      ? `🏆 Vince la Squadra ${this.players[i].team}: ${this.players.filter(p => p.team === this.players[i].team).map(p => p.name).join(', ')}!`
      : `🏆 ${this.nameOf(i)} ha vinto! Obiettivo: ${objectiveText(this.players[i].objective, this.colorsById, this.M)}`);
    this.addNews('continent', { p: T ? `la Squadra ${this.players[i].team}` : this.nameOf(i), c: 'Eldoria' });
    this.bump(true);
    return true;
  }

  forfeit(id) {
    const i = this.idx(id);
    if (i < 0 || this.phase === 'lobby' || this.phase === 'over') return this.err('Non disponibile.');
    this.players[i].left = true;
    this.addLog(`${this.players[i].name} ha abbandonato: ora gioca un bot al suo posto.`);
    this.bump();
    return { ok: true };
  }

  // ------------- pausa e fine anticipata -------------
  pause(id) {
    const i = this.idx(id);
    if (!['setup', 'muster', 'turn'].includes(this.phase)) return this.err('Non c\'è nessuna partita in corso.');
    if (this.paused) return this.err('La partita è già in pausa.');
    this.paused = { by: i, at: Date.now() };
    this.addLog(`⏸️ ${this.nameOf(i)} mette in pausa la partita.`);
    this.bump(); return { ok: true };
  }
  resume(id) {
    const i = this.idx(id);
    if (!this.paused) return this.err('La partita non è in pausa.');
    const d = Date.now() - this.paused.at;
    this.turnStartedAt += d;
    for (const b of this.battles || []) { b.at += d; b.closesAt += d; if (b.rollSince) b.rollSince += d; }
    for (const p of this.proposals || []) p.at += d;
    this.paused = null;
    this.addLog(`▶️ ${this.nameOf(i)} riprende la partita.`);
    this.bump(); return { ok: true };
  }
  standings() {
    const T = this.settings.teams;
    const rows = this.players.map((p, i) => ({ i, name: p.name, team: p.team, alive: p.alive, terr: this.owner ? this.terrCount(i) : 0, armies: this.owner ? this.armies.reduce((s, a, t) => s + (this.owner[t] === i ? a : 0), 0) : 0 }));
    rows.forEach(r => { r.score = r.terr * 10 + r.armies; });
    if (T) {
      const teams = {};
      for (const r of rows) { const t = teams[r.team] ||= { team: r.team, terr: 0, armies: 0, score: 0, members: [] }; t.terr += r.terr; t.armies += r.armies; t.score += r.score; t.members.push(r.i); }
      return { players: rows.sort((a, b) => b.score - a.score), teams: Object.values(teams).sort((a, b) => b.score - a.score) };
    }
    return { players: rows.sort((a, b) => b.score - a.score) };
  }
  endNow(id) {
    const i = this.idx(id);
    if (!['setup', 'muster', 'turn'].includes(this.phase)) return this.err('Non c\'è nessuna partita in corso.');
    const st = this.standings();
    this.final = st;
    this.paused = null;
    this.addLog(`🏁 ${this.nameOf(i)} termina la partita. Vince chi controlla più territori.`);
    if (this.settings.teams) this.win(st.teams[0].members[0]); else this.win(st.players[0].i);
    this.bump && this.bump();
    return { ok: true };
  }

  // ------------- eventi straordinari -------------
  maybeSpawnEvent() {
    if (!this.settings.events || this.event || (this.turnNo || 0) < 2 || this.phase === 'over') return;
    if (this.rnd() >= EVENT_CHANCE) return;
    this.spawnEvent();
  }
  spawnEvent(kind) {
    const M = this.M, T = M.MAP.territories;
    const galleons = this.players.some(p => p.alive && p.items && p.items.galeone > 0);
    const kinds = ['eruzione', 'maremoto', 'peste', 'drago'];
    if (M.MAP.seaLinks.length) { kinds.push('kraken'); if (galleons) kinds.push('kraken', 'kraken'); }
    kind = kind || kinds[Math.floor(this.rnd() * kinds.length)];
    let area = [], center;
    const near = (x, y, r) => T.filter(t => Math.hypot(t.x - x, t.y - y) <= r).map(t => t.id);
    if (kind === 'kraken') {
      // vicino ai galeoni, se ci sono; altrimenti su una rotta a caso
      let links = M.MAP.seaLinks;
      if (galleons) { const owners = new Set(this.players.map((p, k) => (p.alive && p.items && p.items.galeone ? k : -1))); const pref = links.filter(l => owners.has(this.owner[l.a]) || owners.has(this.owner[l.b])); if (pref.length) links = pref; }
      const l = links[Math.floor(this.rnd() * links.length)];
      center = { x: (l.x1 + l.x2) / 2, y: (l.y1 + l.y2) / 2 };
      area = near(center.x, center.y, 260).filter(t => T[t].coastal);
    } else if (kind === 'maremoto' || kind === 'peste') {
      const c = M.MAP.continents[Math.floor(this.rnd() * M.MAP.continents.length)];
      area = c.territories.filter(t => kind === 'peste' || T[t].coastal);
      center = { x: area.reduce((s, t) => s + T[t].x, 0) / area.length, y: area.reduce((s, t) => s + T[t].y, 0) / area.length };
      if (kind === 'maremoto') { const k = c.territories.find(t => T[t].coastal); center = k !== undefined ? { x: T[k].x, y: T[k].y } : center; }
    } else {
      const t0 = Math.floor(this.rnd() * M.N);
      center = { x: T[t0].x, y: T[t0].y };
      area = near(center.x, center.y, kind === 'drago' ? 260 : 200);
    }
    if (!area.length) return;
    const owners = new Set(area.map(t => this.owner[t]));
    const hp = Math.round(6 + area.length * 0.8 + owners.size);
    const E = EVENTS[kind];
    this.event = { id: (this.evSeq = (this.evSeq || 0) + 1), kind, name: E.name, icon: E.icon, desc: E.desc, final: E.final, area, center, hp, maxHp: hp, roundsLeft: EVENT_ROUNDS, contrib: {}, startedAt: Date.now() };
    this.lastEventNote = { kind: 'start', at: Date.now(), id: this.event.id };
    this.addLog(`${E.icon} EVENTO STRAORDINARIO: ${E.name}! ${E.desc} Colpisce ${area.length} territori per ${EVENT_ROUNDS} giri: combattilo per difenderti.`);
    this.news.push({ t: Date.now(), kind: 'event', msg: `${E.icon} ${E.name}! ${E.desc} Avete ${EVENT_ROUNDS} giri per fermarlo.`, id: (this.news.length ? this.news[this.news.length - 1].id : 0) + 1 });
    this.strikeEvent();
    this.bump();
  }
  strikeEvent(mult = 1) {
    const ev = this.event; if (!ev) return;
    const E = EVENTS[ev.kind], losses = {};
    let targets = ev.area;
    if (ev.kind === 'drago') targets = ev.area.slice().sort((a, b) => this.armies[b] - this.armies[a]).slice(0, 3);
    for (const t of targets) {
      const k = Math.min(E.strike * mult, this.armies[t] - 1);
      if (k > 0) { this.armies[t] -= k; losses[t] = k; }
    }
    if (ev.kind === 'kraken') {
      for (const k of new Set(ev.area.map(t => this.owner[t]))) { const p = this.players[k]; if (p && p.items && p.items.galeone && this.rnd() < 0.3 * mult) { p.items.galeone--; losses['g' + k] = 1; this.addLog(`🐙 Il Kraken affonda un galeone di ${p.name}!`); } }
    }
    this.lastEventStrike = { at: Date.now(), id: ev.id, kind: ev.kind, losses };
  }
  eventRound() {
    const ev = this.event; if (!ev) return;
    ev.roundsLeft--;
    if (ev.roundsLeft <= 0) return this.finishEvent(false);
    this.strikeEvent();
    this.addLog(`${ev.icon} ${ev.name} colpisce ancora! Restano ${ev.roundsLeft} giri per fermarlo.`);
  }
  finishEvent(defeated) {
    const ev = this.event; if (!ev) return;
    if (defeated) {
      const tot = Object.values(ev.contrib).reduce((a, b) => a + b, 0) || 1;
      for (const [k, v] of Object.entries(ev.contrib)) { const p = this.players[k]; if (p) p.gold = (p.gold || 0) + Math.round(80 * v / tot) + 10; }
      const hero = Object.entries(ev.contrib).sort((a, b) => b[1] - a[1])[0];
      this.addLog(`🏆 ${ev.name} è stato sconfitto${hero ? `! Eroe del giorno: ${this.nameOf(+hero[0])}` : ''}. Oro ai combattenti.`);
      this.news.push({ t: Date.now(), kind: 'event', msg: `🏆 ${ev.name} è sconfitto! ${hero ? this.nameOf(+hero[0]) + ' è l\'eroe di Eldoria.' : ''}`, id: (this.news.length ? this.news[this.news.length - 1].id : 0) + 1 });
    } else {
      // colpo finale
      if (ev.kind === 'kraken') { this.strikeEvent(1.5); for (const k of new Set(ev.area.map(t => this.owner[t]))) { const p = this.players[k]; if (p && p.items) p.items.galeone = 0; } }
      else if (ev.kind === 'maremoto') this.strikeEvent(3);
      else if (ev.kind === 'eruzione' || ev.kind === 'drago') {
        const t = ev.area.slice().sort((a, b) => this.armies[b] - this.armies[a])[0];
        if (t !== undefined) { const k = this.armies[t] - 1; this.armies[t] = 1; this.lastEventStrike = { at: Date.now(), id: ev.id, kind: ev.kind, losses: { [t]: k } }; }
      } else if (ev.kind === 'peste') {
        const c = this.M.MAP.territories[ev.area[0]].continent;
        const nb = this.M.MAP.continents.find(cc => cc.id !== c && cc.territories.some(t => ev.area.some(u => this.M.ADJ[u].has(t))));
        const area2 = nb ? nb.territories : ev.area;
        ev.area = area2; this.strikeEvent(2);
      }
      this.addLog(`${ev.icon} ${ev.name} non è stato fermato: ${ev.final}`);
      this.news.push({ t: Date.now(), kind: 'event', msg: `${ev.icon} Nessuno ha fermato ${ev.name}: ${ev.final}`, id: (this.news.length ? this.news[this.news.length - 1].id : 0) + 1 });
    }
    this.lastEventNote = { kind: defeated ? 'defeated' : 'final', at: Date.now(), id: ev.id, ev: { ...ev } };
    this.event = null;
  }
  // combattere l'evento con i dadi da un proprio territorio colpito
  fightEvent(id, from) {
    const [i, st] = this.myTp(id);
    const ev = this.event;
    if (!ev) return this.err('Non c\'è nessun evento da combattere.');
    if (!st || !['attack', 'reinforce'].includes(st.phase)) return this.err('Puoi combattere l\'evento durante il tuo turno.');
    if (!ev.area.includes(from) || this.owner[from] !== i) return this.err('Scegli un tuo territorio colpito dall\'evento.');
    if (this.armies[from] < 2) return this.err('Servono almeno 2 armate.');
    const ad = Math.min(3, this.armies[from] - 1), dd = 2;
    const A = rollN(ad, this.rnd), D = rollN(dd, this.rnd);
    let dealt = 0, lost = 0;
    for (let k = 0; k < Math.min(ad, dd); k++) { if (A[k] > D[k]) dealt++; else lost++; }
    if (ad === 3 && A[2] >= 5) dealt++;   // il terzo dado alto colpisce comunque
    this.armies[from] -= lost; ev.hp = Math.max(0, ev.hp - dealt);
    ev.contrib[i] = (ev.contrib[i] || 0) + dealt;
    this.lastEventFight = { at: Date.now(), id: ev.id, by: i, from, a: A, d: D, dealt, lost, hp: ev.hp };
    this.addLog(`${ev.icon} ${this.nameOf(i)} combatte ${ev.name} da ${this.tn(from)}: ${dealt} colpi a segno, perde ${lost} armate.`);
    if (ev.hp <= 0) this.finishEvent(true);
    this.bump();
    return { ok: true, dealt, lost };
  }

  // ------------- diplomazia: alleanze pubbliche e segrete -------------
  allianceOf(i, j) { return (this.alliances || []).find(a => (a.a === i && a.b === j) || (a.a === j && a.b === i)); }
  allied(i, j) { return i !== j && !!this.allianceOf(i, j); }
  alliesOf(i, type) { return (this.alliances || []).filter(a => (a.a === i || a.b === i) && (!type || a.type === type)).map(a => (a.a === i ? a.b : a.a)); }
  allyEvent(kind, a, b, extra = {}) {
    const al = this.allianceOf(a, b);
    const ev = { id: (this.aeSeq = (this.aeSeq || 0) + 1), kind, a, b, at: Date.now(), ...extra };
    this.allyEvents.push(ev); if (this.allyEvents.length > 20) this.allyEvents.shift();
    return ev;
  }
  propose(id, toId, type) {
    const i = this.idx(id), j = this.idx(toId);
    if (this.settings.teams) return this.err('In modalità squadre le alleanze sono già decise.');
    if (!['setup', 'muster', 'turn'].includes(this.phase)) return this.err('Le alleanze si stringono durante la partita.');
    if (i < 0 || j < 0 || i === j) return this.err('Giocatore non valido.');
    if (!this.players[i].alive || !this.players[j].alive) return this.err('Quel giocatore non è più in gioco.');
    if (!PACTS[type]) return this.err('Tipo di patto non valido.');
    if (this.allied(i, j)) return this.err('Siete già alleati.');
    if (this.infamy[i] >= this.turnNo) return this.err('Sei coperto d\'infamia: nessuno si fida di te per ora.');
    this.proposals = (this.proposals || []).filter(p => !(p.from === i && p.to === j));
    if (this.proposals.some(p => p.from === j && p.to === i)) return this.err(`${this.nameOf(j)} ti ha già proposto un patto: rispondi a quello.`);
    this.proposals.push({ id: (this.prSeq = (this.prSeq || 0) + 1), from: i, to: j, type, at: Date.now() });
    this.bump();
    return { ok: true };
  }
  respond(id, prId, accept) {
    const j = this.idx(id);
    const pr = (this.proposals || []).find(p => p.id === prId && p.to === j);
    if (!pr) return this.err('Proposta scaduta.');
    this.proposals = this.proposals.filter(p => p !== pr);
    if (!accept) { this.allyEvent('declined', pr.from, pr.to, { type: pr.type, secret: true }); this.bump(); return { ok: true }; }
    if (!this.players[pr.from].alive || !this.players[pr.to].alive || this.allied(pr.from, pr.to)) { this.bump(); return { ok: true }; }
    this.alliances.push({ id: (this.alSeq = (this.alSeq || 0) + 1), a: pr.from, b: pr.to, type: pr.type, since: this.turnNo || 0, exposed: false });
    this.allyEvent('formed', pr.from, pr.to, { type: pr.type, secret: pr.type === 'secret' });
    if (pr.type === 'public') this.addLog(`📜 ${this.nameOf(pr.from)} e ${this.nameOf(pr.to)} stringono un patto di alleanza pubblico!`);
    this.bump();
    return { ok: true };
  }
  makePublic(id, otherId) {
    const i = this.idx(id), j = this.idx(otherId);
    const al = this.allianceOf(i, j);
    if (!al) return this.err('Non siete alleati.');
    if (al.type === 'public') return this.err('Il patto è già pubblico.');
    al.type = 'public'; al.exposed = false;
    this.allyEvent('public', al.a, al.b, { type: 'public', by: i });
    this.addLog(`📜 ${this.nameOf(i)} rende pubblico il patto con ${this.nameOf(j)}!`);
    this.bump();
    return { ok: true };
  }
  dissolve(id, otherId) {
    const i = this.idx(id), j = this.idx(otherId);
    const al = this.allianceOf(i, j);
    if (!al) return this.err('Non siete alleati.');
    this.alliances = this.alliances.filter(x => x !== al);
    const secret = al.type === 'secret' && !al.exposed;
    this.allyEvent('dissolved', i, j, { type: al.type, secret, by: i });
    if (!secret) this.addLog(`✂️ ${this.nameOf(i)} scioglie l'alleanza con ${this.nameOf(j)}.`);
    this.bump();
    return { ok: true };
  }
  betray(i, j) {
    const al = this.allianceOf(i, j); if (!al) return;
    this.alliances = this.alliances.filter(x => x !== al);
    const p = this.players[i];
    if (al.type === 'public') {
      this.infamy[i] = (this.turnNo || 0) + 2;
      p.gold = Math.max(0, (p.gold || 0) - 50);
      const ts = this.owner.map((o, t) => (o === j ? t : -1)).filter(t => t >= 0);
      if (ts.length) { const t = ts.sort((x, y) => this.armies[y] - this.armies[x])[0]; this.armies[t] += 3; }
    } else p.gold = Math.max(0, (p.gold || 0) - 25);
    this.allyEvent('betrayal', i, j, { type: al.type, by: i });
    this.addLog(`🗡️ TRADIMENTO! ${this.nameOf(i)} attacca il suo alleato ${this.nameOf(j)}: il patto ${al.type === 'public' ? 'pubblico' : 'segreto'} è rotto!`);
    this.addNews('heroicDefense', { t: 'il patto', d: this.nameOf(j), p: this.nameOf(i), n: 0 });
    this.news[this.news.length - 1].msg = `🗡️ Tradimento! ${this.nameOf(i)} pugnala alle spalle ${this.nameOf(j)}${al.type === 'secret' ? ' e svela il loro patto segreto' : ''}!`;
  }
  // effetti di inizio giro: oro, tasse, spie, scadenze, pace
  allianceRound() {
    this.proposals = (this.proposals || []).filter(p => Date.now() - p.at < PROPOSAL_MS && this.players[p.from].alive && this.players[p.to].alive);
    for (const al of this.alliances || []) {
      if (!this.players[al.a].alive || !this.players[al.b].alive) continue;
      for (const k of [al.a, al.b]) {
        const p = this.players[k];
        if (al.type === 'secret') p.gold = (p.gold || 0) + 10;
        else p.gold = Math.max(0, (p.gold || 0) - 10);
      }
      if (al.type === 'secret' && !al.exposed && this.rnd() < 0.12) {
        al.exposed = true;
        this.allyEvent('exposed', al.a, al.b, { type: 'secret' });
        this.addLog(`🔍 Le spie scoprono un patto segreto tra ${this.nameOf(al.a)} e ${this.nameOf(al.b)}!`);
      }
    }
    this.alliances = (this.alliances || []).filter(al => this.players[al.a].alive && this.players[al.b].alive);
    // pace: tutti i sopravvissuti alleati tra loro da almeno PEACE_ROUNDS giri
    const alive = this.players.map((p, k) => k).filter(k => this.players[k].alive);
    const [pMin, pRounds] = this.peaceRule();
    if (pMin && alive.length >= pMin && !this.settings.teams) {
      let ok = true;
      for (let x = 0; x < alive.length && ok; x++) for (let y = x + 1; y < alive.length && ok; y++) {
        const al = this.allianceOf(alive[x], alive[y]);
        if (!al || (this.turnNo || 0) - al.since < pRounds) ok = false;
      }
      if (ok) { this.peace = alive; this.win(alive[0]); }
    }
  }
  peaceRule() {
    const v = this.settings.peace || '3-3';
    if (v === 'off') return [0, 0];
    const [a, b] = v.split('-').map(Number);
    return [a || 3, b || PEACE_ROUNDS];
  }
  pactsView(me) {
    const vis = al => al.type === 'public' || al.exposed || al.a === me || al.b === me;
    return (this.alliances || []).filter(vis).map(al => ({ a: al.a, b: al.b, type: al.type, since: al.since, exposed: al.exposed, mine: al.a === me || al.b === me }));
  }

  // ------------- scommesse degli spettatori -------------
  // probabilità che un attacco "fino in fondo" da from conquisti to (simulazione rapida)
  winProb(from, to) {
    const A = this.armies[from], D = this.armies[to];
    if (A < 2) return 0;
    let wins = 0; const N = 400;
    for (let k = 0; k < N; k++) {
      let a = A, d = D;
      while (a > 1 && d > 0) {
        const ad = Math.min(3, a - 1), dd = Math.min(3, d);
        const x = rollN(ad, Math.random), y = rollN(dd, Math.random);
        for (let j = 0; j < Math.min(ad, dd); j++) { if (x[j] > y[j]) d--; else a--; }
      }
      if (d === 0) wins++;
    }
    return Math.min(0.97, Math.max(0.03, wins / N));
  }
  odds(from, to) {
    const p = this.winProb(from, to);
    const r = v => Math.round(Math.min(8, Math.max(1.1, v)) * 10) / 10;
    return { p, yes: r(0.92 / p), no: r(0.92 / (1 - p)) };
  }
  placeBet(id, btId, yes, stake) {
    const b = this.idx(id);
    const bt = this.battles.find(x => x.id === btId);
    if (!bt || bt.stage !== 'betting' || !bt.odds) return this.err('Le scommesse su questa battaglia sono chiuse.');
    if (b < 0 || b === bt.attacker) return this.err('Non puoi scommettere sul tuo attacco.');
    const attacker = bt.attacker, to = bt.to;
    stake = Math.floor(stake);
    const pl = this.players[b];
    if (![10, 25, 50].includes(stake)) return this.err('Puntata non valida.');
    if ((pl.gold || 0) < stake) return this.err('Non hai abbastanza oro.');
    if (this.bets.some(x => x.bettor === b && x.attacker === attacker && x.to === to)) return this.err('Hai già scommesso su questa battaglia.');
    const mult = yes ? bt.odds.yes : bt.odds.no;
    pl.gold -= stake;
    this.bets.push({ id: (this.betSeq = (this.betSeq || 0) + 1), battle: bt.id, bettor: b, attacker, to, yes: !!yes, stake, mult, at: Date.now() });
    if (!bt.ready.includes(b)) bt.ready.push(b);
    this.maybeCloseWindow(bt);
    this.bump();
    return { ok: true, mult };
  }
  settleBets(filter, conquered) {
    const rest = [];
    for (const bt of this.bets || []) {
      if (!filter(bt)) { rest.push(bt); continue; }
      const win = bt.yes === conquered;
      const amount = win ? Math.floor(bt.stake * bt.mult) : 0;
      if (win) this.players[bt.bettor].gold += amount;
      this.betResults.push({ bettor: bt.bettor, win, amount, stake: bt.stake, to: bt.to, at: Date.now() });
    }
    this.bets = rest;
    if (this.betResults.length > 40) this.betResults = this.betResults.slice(-40);
  }

  // ------------- timer -------------
  timeLeft() {
    if (this.paused) return null;
    const s = this.settings.turnSeconds;
    if (!s || ['lobby', 'over'].includes(this.phase)) return null;
    if (this.phase === 'setup' && this.settings.placement === 'simultaneo') return null;
    return Math.max(0, s * 1000 - (Date.now() - this.turnStartedAt));
  }
  tick() {
    if (this.paused) return false;
    let changed = false;
    for (const bt of this.battles.slice()) {
      if (bt.stage === 'betting') {
        // chi si scollega non blocca la finestra
        bt.watchers = bt.watchers.filter(k => this.players[k].connected !== false);
        if (bt.needDef && this.players[bt.defender].connected === false) bt.needDef = false;
        const before = bt.stage; this.maybeCloseWindow(bt); if (bt.stage !== before) changed = true;
      } else if (bt.stage === 'roll' && (this.isAuto(bt.attacker) ? false : Date.now() - bt.rollSince > 25000)) {
        this.fight(bt); changed = true; if (this.phase === 'over') return true;
      }
    }
    const left = this.timeLeft();
    if (left !== null && left <= 0) {
      if (this.phase === 'setup') this.autoSetup(this.current);
      else if (this.phase === 'muster') { for (const k of Object.keys(this.muster || {})) if (this.muster && !this.muster[k].ready) this.autoMuster(+k); }
      else if (this.phase === 'turn') {
        this.addLog(`⏱ Tempo scaduto per ${this.active.filter(k => this.isActive(k)).map(k => this.nameOf(k)).join(', ')}.`);
        for (const k of this.active.slice()) if (this.phase === 'turn' && this.isActive(k) && this.active.includes(k)) this.endTurn(this.players[k].id, true);
      }
      return true;
    }
    return changed;
  }

  // ------------- viste -------------
  view(forId) {
    const me = this.idx(forId);
    const tpPub = {};
    for (const [k, v] of Object.entries(this.tp || {})) tpPub[k] = { phase: v.phase, reinforce: v.reinforce, reinforceInfo: v.reinforceInfo, conquer: v.conquer, conquered: v.conquered, airUsed: v.airUsed || 0 };
    const pub = {
      phase: this.phase, version: this.version, settings: this.settings, mapId: this.M.id,
      players: this.players.map((p, i) => ({
        id: p.id, name: p.name, color: p.color, faction: p.faction, team: p.team, bot: !!p.bot, autopilot: !!p.autopilot,
        alive: p.alive, left: !!p.left, connected: p.connected !== false, dragons: p.dragons || 0,
        cards: p.cards.length, territories: this.owner ? this.terrCount(i) : 0,
        armies: this.owner ? this.armies.reduce((s, a, t) => s + (this.owner[t] === i ? a : 0), 0) : 0,
        pending: this.pending ? this.pending[i] : 0, ready: this.setupReady ? this.setupReady[i] : false,
        gold: p.gold ?? 100, items: p.items || {}, look: p.look || null, profileId: p.profileId || null,
      })),
      bets: this.bets || [], betResults: (this.betResults || []).slice(-10),
      peace: this.peace || null, pactRounds: this.peaceRule()[1], peaceMin: this.peaceRule()[0],
      paused: this.paused || null, final: this.final || null,
      event: this.event, lastEventStrike: this.lastEventStrike, lastEventFight: this.lastEventFight, lastEventNote: this.lastEventNote,
      log: this.log.slice(-60), news: this.news.slice(-30),
      current: this.current, active: this.active, tp: tpPub, turnNo: this.turnNo, teamSim: !!this.teamSim,
      muster: this.muster ? Object.fromEntries(Object.entries(this.muster).map(([k, v]) => [k, { pending: v.pending, ready: v.ready, info: v.info }])) : null,
      owner: this.owner, armies: this.armies,
      lastAttack: this.lastAttack, lastMove: this.lastMove, lastDragon: this.lastDragon, conquests: this.conquests || [],
      battles: this.battles || [], timeLeft: this.timeLeft(), golems: this.golems || {},
      lastAir: this.lastAir, lastIncome: this.lastIncome, lastThief: this.lastThief, lastSpecial: this.lastSpecial, lastAutoPlace: this.lastAutoPlace,
      setupCap: this.phase === 'setup' && this.settings.placement === 'turni' ? Math.min(this.setupStep(), this.pendingAtRoundStart) - this.placedThisRound : null,
      winner: this.winner ?? null, winnerTeam: this.winnerTeam ?? null,
      targets: territoryTargets(Math.max(2, this.players.length), this.M.N),
      nextTrade: this.settings.escalating && this.owner ? this.nextTradeValue() : null,
    };
    if (me < 0) { pub.pacts = this.pactsView(-1); pub.allyEvents = (this.allyEvents || []).filter(ev => !ev.secret).slice(-6); }
    if (me >= 0) {
      const p = this.players[me];
      pub.me = me;
      pub.myCards = p.cards;
      pub.myObjective = p.objective ? objectiveText(p.objective, this.colorsById || {}, this.M) : null;
      pub.pacts = this.pactsView(me);
      pub.proposals = (this.proposals || []).filter(pr => pr.to === me || pr.from === me);
      pub.infamy = this.infamy && this.infamy[me] >= this.turnNo ? this.infamy[me] : null;
      pub.allyEvents = (this.allyEvents || []).filter(ev => !ev.secret || ev.a === me || ev.b === me).slice(-6);
      pub.allyObjectives = {};
      for (const k of this.alliesOf(me, 'secret')) pub.allyObjectives[k] = objectiveText(this.players[k].objective, this.colorsById || {}, this.M);
    }
    if (this.phase === 'over') pub.objectives = this.players.map(p => objectiveText(p.objective, this.colorsById, this.M));
    return pub;
  }
}

function rollN(n, rnd) { const r = []; for (let k = 0; k < n; k++) r.push(1 + Math.floor(rnd() * 6)); return r.sort((a, b) => b - a); }

function trisValue(cards) {
  const s = cards.map(c => c.s);
  const j = s.filter(x => x === 'jolly').length;
  if (j > 1) return 0;
  if (j === 1) { const o = s.filter(x => x !== 'jolly'); return o[0] === o[1] ? TRIS.jolly : 0; }
  if (s[0] === s[1] && s[1] === s[2]) return TRIS[s[0]];
  if (new Set(s).size === 3) return TRIS.misto;
  return 0;
}

module.exports = { Game, EVENTS, PACTS, SHOP, AIR_RANGE, NAVAL_RANGE, COLORS, FACTIONS, getMap, MAP_LIST, trisValue, initialArmies, territoryTargets, objectiveText, DEFAULT_SETTINGS };
