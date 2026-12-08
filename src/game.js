// Motore di gioco "Conquista di Eldoria" — regole Risiko (edizione italiana) adattate fino a 12 giocatori,
// con regole della casa opzionali (squadre, fazioni, carte crescenti, spostamento lungo, dadi del difensore).
'use strict';
const MAP = require('./map.json');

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

const N_TERR = MAP.territories.length;
const ADJ = Array.from({ length: N_TERR }, () => new Set());
for (const [a, b] of MAP.adjacency) { ADJ[a].add(b); ADJ[b].add(a); }
const SEA = new Set(MAP.seaLinks.flatMap(l => [`${l.a}-${l.b}`, `${l.b}-${l.a}`]));
const CONT = Object.fromEntries(MAP.continents.map(c => [c.id, c]));
const BOT_NAMES = ['Re Aldric', 'Strega Morwen', 'Gorbag l\'Orco', 'Lady Isolde', 'Thrain Barbaferro', 'Sylas Lunargento', 'Capitano Brann', 'Zahra del Deserto', 'Ignis il Rosso', 'Frida del Gelo', 'Lord Vexmoor', 'Elowen'];

function shuffle(arr, rnd) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Armate iniziali: in Risiko il totale sul tavolo è ~2,5–2,9 volte i territori (es. 3 gioc. × 35 su 42).
function initialArmies(n) { return Math.max(Math.ceil(N_TERR / n) + 6, Math.round((N_TERR * 2.7) / n)); }

// Obiettivi territoriali: Risiko chiede 24/42 e 18/42 (con 2 armate). Con più di 6 giocatori la soglia scende.
function territoryTargets(n) {
  const k = n <= 6 ? 1 : 1 - 0.055 * (n - 6);
  const start = Math.ceil(N_TERR / n);
  return { big: Math.max(start + 10, Math.round(N_TERR * (24 / 42) * k)), small: Math.max(start + 6, Math.round(N_TERR * (18 / 42) * k)) };
}

function buildObjectives(players, rnd) {
  const { big, small } = territoryTargets(players.length);
  const conts = MAP.continents;
  const pool = [];
  pool.push({ type: 'territories', count: big, min: 1 }, { type: 'territories', count: big, min: 1 });
  pool.push({ type: 'territories', count: small, min: 2 }, { type: 'territories', count: small, min: 2 });
  const pairs = [];
  for (let i = 0; i < conts.length; i++) for (let j = i + 1; j < conts.length; j++) {
    const tot = conts[i].territories.length + conts[j].territories.length;
    if (tot >= 16 && tot <= 21) pairs.push([conts[i].id, conts[j].id, tot]);
  }
  shuffle(pairs, rnd);
  for (const [a, b, tot] of pairs.slice(0, 8)) pool.push({ type: 'continents', list: [a, b], plusOne: tot <= 17 });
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

function objectiveText(o, colorsById) {
  const cn = id => CONT[id].name.split(',')[0];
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

const DEFAULT_SETTINGS = { mode: 'obiettivi', placement: 'turni', turnSeconds: 0, defenderDice: false, escalating: false, longFortify: false, teams: 0, factions: false };

class Game {
  constructor(opts = {}) {
    this.rnd = opts.rnd || Math.random;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, opts.settings || {});
    this.players = [];
    this.phase = 'lobby';   // lobby | setup | reinforce | attack | defend | conquer | fortify | over
    this.log = [];
    this.version = 0;
    this.turnStartedAt = Date.now();
  }

  // ------------- lobby -------------
  addPlayer(id, name, bot = false) {
    if (this.phase !== 'lobby') return this.err('La partita è già iniziata.');
    if (this.players.length >= 12) return this.err('La stanza è piena (12 giocatori).');
    const used = new Set(this.players.map(p => p.color));
    const color = COLORS.find(c => !used.has(c.id)).id;
    const usedF = new Set(this.players.map(p => p.faction));
    const faction = FACTION_IDS.find(f => !usedF.has(f)) || FACTION_IDS[this.players.length % FACTION_IDS.length];
    this.players.push({ id, name: String(name).slice(0, 18) || 'Giocatore', color, faction, team: 0, bot, alive: true, cards: [], objective: null, connected: true });
    this.autoTeams();
    this.bump();
    return { ok: true };
  }
  addBot() {
    const used = new Set(this.players.map(p => p.name));
    const name = BOT_NAMES.find(n => !used.has(n)) || 'Bot ' + (this.players.length + 1);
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
    this.p(id).team = team; this.bump(); return { ok: true };
  }
  autoTeams() {
    const n = this.settings.teams;
    if (!n) { this.players.forEach(p => { p.team = 0; }); return; }
    // conserva le scelte valide, poi bilancia i nuovi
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
    if (s.turnSeconds !== undefined) this.settings.turnSeconds = Math.max(0, Math.min(600, Number(s.turnSeconds) || 0));
    for (const k of ['defenderDice', 'escalating', 'longFortify', 'factions']) if (s[k] !== undefined) this.settings[k] = !!s[k];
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
    const T = this.settings.teams;
    if (T) {
      const sizes = new Set();
      for (let k = 1; k <= T; k++) sizes.add(this.players.filter(p => p.team === k).length);
      if (sizes.has(0)) return this.err('Ogni squadra deve avere almeno un giocatore.');
    }
    shuffle(this.players, this.rnd);
    if (T) { // alterna le squadre nell'ordine di gioco
      const groups = Array.from({ length: T }, (_, k) => this.players.filter(p => p.team === k + 1));
      const order = [];
      while (groups.some(g => g.length)) for (const g of groups) if (g.length) order.push(g.shift());
      this.players = order;
    }
    this.owner = new Array(N_TERR).fill(-1);
    this.armies = new Array(N_TERR).fill(0);
    const order = shuffle([...Array(N_TERR).keys()], this.rnd);
    order.forEach((t, i) => { this.owner[t] = i % n; this.armies[t] = 1; });
    const start = initialArmies(n);
    this.pending = this.players.map((_, i) => start - this.owner.filter(o => o === i).length);
    const deck = [...Array(N_TERR).keys()].map(t => ({ t, s: SYMBOLS[t % 3] }));
    deck.push({ t: -1, s: 'jolly' }, { t: -1, s: 'jolly' });
    this.deck = shuffle(deck, this.rnd);
    this.discard = [];
    this.tradesDone = 0;
    this.colorsById = Object.fromEntries(COLORS.map(c => [c.id, c]));
    if (n === 2 && !T) this.settings.mode = 'mondo';
    if (T) this.players.forEach(p => { p.objective = { type: 'team' }; });
    else if (this.settings.mode === 'obiettivi') {
      const objs = buildObjectives(this.players, this.rnd);
      this.players.forEach((p, i) => { p.objective = objs[i]; this.convertDestroyIfNeeded(i); });
    } else this.players.forEach(p => { p.objective = { type: 'world' }; });
    this.players.forEach(p => {
      p.alive = true; p.cards = [];
      if (!this.settings.factions) p.faction = null;
      p.dragons = this.settings.factions ? (p.faction === 'fuoco' ? 2 : 1) : 0;
    });
    this.phase = 'setup';
    this.current = 0;
    this.setupReady = this.players.map(() => false);
    this.placedThisRound = 0;
    this.pendingAtRoundStart = this.pending[0];
    this.turnNo = 0;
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
  terrCount(i) { let c = 0; for (const o of this.owner) if (o === i) c++; return c; }
  ownsContinent(i, cid) { return CONT[cid].territories.every(t => this.owner[t] === i); }
  nameOf(i) { return this.players[i] ? this.players[i].name : '?'; }
  tn(t) { return MAP.territories[t].name; }
  ally(i, j) { return i === j || (!!this.settings.teams && this.players[i] && this.players[j] && this.players[i].team === this.players[j].team); }
  fac(i) { return this.players[i] && this.players[i].faction; }
  isAuto(i) { const p = this.players[i]; return !!(p && (p.bot || p.left || p.autopilot)); }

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
    for (const c of MAP.continents) if (this.ownsContinent(i, c.id)) { base += c.bonus; bonuses.push(c.id); }
    if (this.fac(i) === 'umani') base += 2;
    return { total: base, territories: terr, continents: bonuses };
  }

  nextTradeValue() { return this.tradesDone < ESCALATE.length ? ESCALATE[this.tradesDone] : 15 + 5 * (this.tradesDone - ESCALATE.length + 1); }

  isTurn(id) { return this.players[this.current] && this.players[this.current].id === id; }

  canLongMove(i) { return this.settings.longFortify || this.fac(i) === 'elfi'; }
  connected(i, from, to) {
    if (ADJ[from].has(to)) return true;
    if (!this.canLongMove(i)) return false;
    const seen = new Set([from]), q = [from];
    while (q.length) { const u = q.shift(); for (const v of ADJ[u]) if (!seen.has(v) && this.owner[v] === i) { if (v === to) return true; seen.add(v); q.push(v); } }
    return false;
  }

  // ------------- setup -------------
  placeSetup(id, t, n = 1) {
    if (this.phase !== 'setup') return this.err('Non è la fase di schieramento.');
    const i = this.idx(id);
    if (i < 0) return this.err('Giocatore sconosciuto.');
    n = Math.max(1, Math.floor(n));
    if (this.owner[t] !== i) return this.err('Puoi schierare solo nei tuoi territori.');
    if (this.settings.placement === 'turni') {
      if (i !== this.current) return this.err('Aspetta il tuo turno di schieramento.');
      const cap = Math.min(3, this.pendingAtRoundStart);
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
    const mine = this.frontier(i);
    if (this.settings.placement === 'turni') {
      const cap = Math.min(3, this.pendingAtRoundStart) - this.placedThisRound;
      for (let k = 0; k < cap; k++) { const t = mine[Math.floor(this.rnd() * mine.length)]; this.armies[t]++; this.pending[i]--; }
      this.nextSetupTurn();
    } else {
      while (this.pending[i] > 0) { const t = mine[Math.floor(this.rnd() * mine.length)]; this.armies[t]++; this.pending[i]--; }
      this.setupReady[i] = true;
      if (this.setupReady.every(Boolean)) this.beginPlay();
    }
    this.bump();
  }
  frontier(i) {
    const f = this.owner.map((o, t) => (o === i && [...ADJ[t]].some(u => !this.ally(this.owner[u], i)) ? t : -1)).filter(t => t >= 0);
    return f.length ? f : this.owner.map((o, t) => (o === i ? t : -1)).filter(t => t >= 0);
  }

  beginPlay() {
    this.current = 0;
    this.turnNo = 1;
    this.addLog('Schieramento completato. Si combatte!');
    this.startTurn();
  }

  // ------------- turno -------------
  startTurn() {
    const i = this.current;
    const r = this.reinforcementsFor(i);
    this.reinforce = r.total;
    this.reinforceInfo = r;
    this.players[i].conqueredThisTurn = 0;
    this.lastAttack = null;
    this.conquer = null;
    this.pendingAttack = null;
    this.attacksThisTurn = 0;
    this.phase = 'reinforce';
    this.addLog(`Turno di ${this.nameOf(i)}: +${r.total} armate (${r.territories} territori${r.continents.length ? ', bonus ' + r.continents.map(c => CONT[c].name.split(',')[0]).join(', ') : ''}).`);
    this.bump(true);
  }

  tradeCards(id, cardIdx) {
    if (!this.isTurn(id) || this.phase !== 'reinforce') return this.err('Puoi giocare un tris solo nella fase di rinforzo del tuo turno.');
    const i = this.current, pl = this.players[i];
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
    this.reinforce += val;
    pl.cards = pl.cards.filter((_, k) => !cardIdx.includes(k));
    this.discard.push(...cards);
    this.addLog(`${pl.name} gioca un tris: +${val} armate${extra ? ` (+${extra} sui territori delle carte: ${bonusT.map(t => this.tn(t)).join(', ')})` : ''}.`);
    this.bump();
    return { ok: true };
  }

  placeReinforcement(id, t, n = 1) {
    if (!this.isTurn(id) || this.phase !== 'reinforce') return this.err('Non puoi schierare ora.');
    const i = this.current;
    if (this.owner[t] !== i) return this.err('Puoi schierare solo nei tuoi territori.');
    n = Math.max(1, Math.min(Math.floor(n), this.reinforce));
    this.armies[t] += n; this.reinforce -= n;
    if (this.reinforce === 0) this.phase = 'attack';
    this.bump();
    this.checkWin(i);
    return { ok: true };
  }

  attack(id, from, to, dice, blitz = false) {
    if (!this.isTurn(id) || this.phase !== 'attack') return this.err('Non puoi attaccare ora.');
    const i = this.current;
    if (this.owner[from] !== i) return this.err('Devi attaccare da un tuo territorio.');
    if (this.ally(this.owner[to], i)) return this.err(this.owner[to] === i ? 'Non puoi attaccare un tuo territorio.' : 'Non puoi attaccare un alleato.');
    if (!ADJ[from].has(to)) return this.err('I territori non sono confinanti.');
    if (this.armies[from] < 2) return this.err('Servono almeno 2 armate per attaccare.');
    const defender = this.owner[to];
    const ad = Math.max(1, Math.min(3, this.armies[from] - 1, blitz ? 3 : (dice || 3)));
    this.attacksThisTurn++;
    if (this.settings.defenderDice && !blitz && !this.isAuto(defender) && this.players[defender].connected !== false && this.armies[to] > 1) {
      this.pendingAttack = { from, to, dice: ad, attacker: i, defender, at: Date.now() };
      this.phase = 'defend';
      this.bump();
      return { ok: true, waiting: true };
    }
    return this.resolveAttack(from, to, ad, blitz, null);
  }

  defend(id, n) {
    if (this.phase !== 'defend' || !this.pendingAttack) return this.err('Nessun attacco in corso.');
    const pa = this.pendingAttack;
    if (this.players[pa.defender].id !== id) return this.err('Non sei tu a difenderti.');
    return this.resolveAttack(pa.from, pa.to, pa.dice, false, Math.max(1, Math.min(3, Math.floor(n) || 3)));
  }

  rollOnce(from, to, ad, ddChoice) {
    const i = this.owner[from], defender = this.owner[to];
    const dd = Math.min(3, this.armies[to], ddChoice || 3);
    const A = rollN(ad, this.rnd), D = rollN(dd, this.rnd);
    const mods = { a: false, d: false };
    const fa = this.fac(i), fd = this.fac(defender);
    if ((fa === 'orchi' && ad === 3) || (fa === 'pirati' && SEA.has(`${from}-${to}`))) { if (A[0] < 6) { A[0]++; mods.a = true; } }
    if (fd === 'nani' && D[0] < 6) { D[0]++; mods.d = true; }
    A.sort((x, y) => y - x); D.sort((x, y) => y - x);
    let la = 0, ld = 0;
    for (let k = 0; k < Math.min(ad, dd); k++) { if (A[k] > D[k]) ld++; else la++; }
    this.armies[from] -= la; this.armies[to] -= ld;
    return { a: A, d: D, la, ld, mods };
  }

  resolveAttack(from, to, ad, blitz, ddChoice) {
    const i = this.current, defender = this.owner[to];
    this.pendingAttack = null;
    this.phase = 'attack';
    const rolls = [];
    let lostA = 0, lostD = 0, usedDice = ad;
    do {
      const a = Math.max(1, Math.min(3, this.armies[from] - 1, ad));
      const r = this.rollOnce(from, to, a, ddChoice);
      lostA += r.la; lostD += r.ld; usedDice = a;
      rolls.push(r);
    } while (blitz && this.armies[to] > 0 && this.armies[from] > 1);
    const conquered = this.armies[to] === 0;
    this.lastAttack = { from, to, attacker: i, defender, rolls: rolls.slice(-6), nRolls: rolls.length, lostA, lostD, conquered, at: Date.now() };
    this.addLog(`${this.nameOf(i)} attacca ${this.tn(to)} (${this.nameOf(defender)}) da ${this.tn(from)}: perde ${lostA}, il difensore perde ${lostD}${conquered ? ' — CONQUISTATO!' : '.'}`);
    if (conquered) this.takeTerritory(from, to, usedDice, defender);
    this.bump();
    return { ok: true };
  }

  takeTerritory(from, to, usedDice, defender) {
    const i = this.current;
    this.owner[to] = i;
    this.players[i].conqueredThisTurn++;
    const minMove = Math.max(1, Math.min(usedDice, this.armies[from] - 1));
    this.armies[from] -= minMove; this.armies[to] += minMove;
    this.lastMove = { from, to, n: minMove, at: Date.now(), owner: i };
    this.conquer = { from, to, min: minMove, max: minMove + this.armies[from] - 1 };
    this.phase = 'conquer';
    if (this.terrCount(defender) === 0) this.eliminate(defender, i);
    if (this.phase === 'over') { this.conquer = null; return; }
    if (this.conquer.min === this.conquer.max) { this.conquer = null; this.phase = 'attack'; this.checkWin(i); }
  }

  // Potere leggendario (modalità fazioni): il drago brucia metà delle armate di un territorio nemico confinante
  dragon(id, to) {
    if (!this.isTurn(id) || this.phase !== 'attack') return this.err('Il drago si usa nella fase di attacco del tuo turno.');
    const i = this.current, pl = this.players[i];
    if (!pl.dragons) return this.err('Non hai più draghi.');
    if (this.ally(this.owner[to], i)) return this.err('Scegli un territorio nemico.');
    if (![...ADJ[to]].some(u => this.owner[u] === i)) return this.err('Il drago può colpire solo territori confinanti con i tuoi.');
    if (this.armies[to] < 2) return this.err('Lì c\'è una sola armata: il drago non serve.');
    const kill = Math.min(5, Math.floor(this.armies[to] / 2));
    this.armies[to] -= kill; pl.dragons--;
    this.lastDragon = { to, kill, by: i, at: Date.now() };
    this.addLog(`🐉 Il drago di ${pl.name} incendia ${this.tn(to)}: ${kill} armate di ${this.nameOf(this.owner[to])} distrutte!`);
    this.bump();
    return { ok: true };
  }

  // n = totale di armate nel territorio conquistato dopo lo spostamento (tra min e max)
  moveIn(id, n) {
    if (!this.isTurn(id) || this.phase !== 'conquer') return this.err('Niente da spostare.');
    const c = this.conquer;
    n = Math.max(c.min, Math.min(c.max, Math.floor(n)));
    const extra = n - c.min;
    this.armies[c.from] -= extra; this.armies[c.to] += extra;
    if (extra) this.lastMove = { from: c.from, to: c.to, n: extra, at: Date.now(), owner: this.current };
    this.conquer = null;
    this.phase = 'attack';
    this.bump();
    this.checkWin(this.current);
    return { ok: true };
  }

  eliminate(def, by) {
    const dp = this.players[def];
    dp.alive = false;
    const got = dp.cards.length;
    this.players[by].cards.push(...dp.cards);
    dp.cards = [];
    this.addLog(`☠ ${dp.name} è stato eliminato da ${this.nameOf(by)}${got ? ` (che riceve ${got} carte)` : ''}.`);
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
    if (!this.isTurn(id) || this.phase !== 'attack') return this.err('Non sei in fase di attacco.');
    this.phase = 'fortify';
    this.bump();
    return { ok: true };
  }

  fortify(id, from, to, n) {
    if (!this.isTurn(id) || this.phase !== 'fortify') return this.err('Non puoi spostare ora.');
    const i = this.current;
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

  endTurn(id, force = false) {
    if (!force && !this.isTurn(id)) return this.err('Non è il tuo turno.');
    if (this.phase === 'over') return this.err('Partita finita.');
    const i = this.current;
    if (this.phase === 'reinforce' && this.reinforce > 0) {
      if (!force) return this.err(`Devi ancora schierare ${this.reinforce} armate.`);
      this.autoReinforce(i);
    }
    if (this.phase === 'defend' && this.pendingAttack) { const pa = this.pendingAttack; this.resolveAttack(pa.from, pa.to, pa.dice, false, null); if (this.phase === 'over') return { ok: true }; }
    if (this.phase === 'conquer') this.moveIn(this.players[i].id, this.conquer.min);
    if (this.checkWin(i)) return { ok: true };
    const cq = this.players[i].conqueredThisTurn;
    if (cq) { this.drawCard(i); if (this.fac(i) === 'nomadi' && cq >= 3) this.drawCard(i); }
    let k = i;
    do { k = (k + 1) % this.players.length; if (k === 0) this.turnNo++; } while (!this.players[k].alive);
    this.current = k;
    this.startTurn();
    return { ok: true };
  }

  autoReinforce(i) {
    const mine = this.frontier(i);
    while (this.reinforce > 0) { const t = mine[Math.floor(this.rnd() * mine.length)]; this.armies[t]++; this.reinforce--; }
    this.phase = 'attack';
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
    if (o.type === 'world') done = mine.length === N_TERR;
    else if (o.type === 'team') done = this.owner.every(ow => this.ally(ow, i));
    else if (o.type === 'territories') done = mine.filter(t => this.armies[t] >= o.min).length >= o.count;
    else if (o.type === 'destroy') { if (o.converted) done = mine.length >= o.fallback; }
    else if (o.type === 'continents') {
      const owned = MAP.continents.filter(c => this.ownsContinent(i, c.id)).map(c => c.id);
      done = o.list.every(c => owned.includes(c)) && (!o.plusOne || owned.length >= o.list.length + 1);
    }
    if (done) this.win(i);
    return done;
  }

  win(i) {
    this.phase = 'over';
    this.winner = i;
    const T = this.settings.teams;
    this.winnerTeam = T ? this.players[i].team : null;
    this.addLog(T
      ? `🏆 Vince la Squadra ${this.players[i].team}: ${this.players.filter(p => p.team === this.players[i].team).map(p => p.name).join(', ')}!`
      : `🏆 ${this.nameOf(i)} ha vinto! Obiettivo: ${objectiveText(this.players[i].objective, this.colorsById)}`);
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

  // ------------- timer -------------
  timeLeft() {
    if (this.phase === 'defend' && this.pendingAttack) return Math.max(0, DEFEND_MS - (Date.now() - this.pendingAttack.at));
    const s = this.settings.turnSeconds;
    if (!s || ['lobby', 'over'].includes(this.phase)) return null;
    if (this.phase === 'setup' && this.settings.placement === 'simultaneo') return null;
    return Math.max(0, s * 1000 - (Date.now() - this.turnStartedAt));
  }
  tick() {
    if (this.phase === 'defend' && this.pendingAttack) {
      const pa = this.pendingAttack;
      if (Date.now() - pa.at > DEFEND_MS || this.isAuto(pa.defender)) { this.resolveAttack(pa.from, pa.to, pa.dice, false, null); return true; }
      return false;
    }
    const left = this.timeLeft();
    if (left !== null && left <= 0) {
      const cur = this.players[this.current];
      if (this.phase === 'setup') this.autoSetup(this.current);
      else { this.addLog(`⏱ Tempo scaduto per ${this.nameOf(this.current)}.`); this.endTurn(cur.id, true); }
      return true;
    }
    return false;
  }

  // ------------- viste -------------
  view(forId) {
    const me = this.idx(forId);
    const T = this.settings.teams;
    const pub = {
      phase: this.phase, version: this.version, settings: this.settings,
      players: this.players.map((p, i) => ({
        id: p.id, name: p.name, color: p.color, faction: p.faction, team: p.team, bot: !!p.bot, autopilot: !!p.autopilot,
        alive: p.alive, left: !!p.left, connected: p.connected !== false, dragons: p.dragons || 0,
        cards: p.cards.length, territories: this.owner ? this.terrCount(i) : 0,
        armies: this.owner ? this.armies.reduce((s, a, t) => s + (this.owner[t] === i ? a : 0), 0) : 0,
        pending: this.pending ? this.pending[i] : 0, ready: this.setupReady ? this.setupReady[i] : false,
      })),
      log: this.log.slice(-60),
      current: this.current, turnNo: this.turnNo,
      owner: this.owner, armies: this.armies,
      reinforce: this.reinforce, reinforceInfo: this.reinforceInfo,
      conquer: this.conquer, lastAttack: this.lastAttack, lastMove: this.lastMove, lastDragon: this.lastDragon,
      pendingAttack: this.pendingAttack, timeLeft: this.timeLeft(),
      setupCap: this.phase === 'setup' && this.settings.placement === 'turni' ? Math.min(3, this.pendingAtRoundStart) - this.placedThisRound : null,
      winner: this.winner ?? null, winnerTeam: this.winnerTeam ?? null,
      targets: territoryTargets(Math.max(2, this.players.length)),
      nextTrade: this.settings.escalating && this.owner ? this.nextTradeValue() : null,
    };
    if (me >= 0) {
      const p = this.players[me];
      pub.me = me;
      pub.myCards = p.cards;
      pub.myObjective = p.objective ? objectiveText(p.objective, this.colorsById || {}) : null;
      // in squadra si vedono le carte dei compagni (numero) — l'obiettivo è comune
    }
    if (this.phase === 'over') pub.objectives = this.players.map(p => objectiveText(p.objective, this.colorsById));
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

module.exports = { Game, COLORS, FACTIONS, MAP, ADJ, SEA, CONT, trisValue, initialArmies, territoryTargets, objectiveText, DEFAULT_SETTINGS };
