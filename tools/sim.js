// Simulazione: partite complete giocate solo da bot, con varie combinazioni di regole.
const { Game } = require('../src/game');
const { botAction } = require('../src/bot');
const { applyAction } = require('../src/actions');
let seed = Number(process.argv[3] || 1);
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
function play(n, settings) {
  const g = new Game({ rnd, settings: Object.assign({ betSeconds: 0, map: process.argv[4] || 'eldoria' }, settings) });
  for (let k = 0; k < n; k++) g.addBot();
  g.players.forEach(p => { p.bot = false; }); // per testare anche la fase di difesa manuale
  const r0 = g.start(); if (!r0.ok) throw new Error(r0.error);
  let guard = 0;
  while (g.phase !== 'over') {
    if (++guard > 400000) throw new Error('loop in fase ' + g.phase + ' giro ' + g.turnNo);
    let acted = false;
    // la finestra della difesa: il difensore sceglie subito i dadi
    for (const bt of g.battles || []) if (bt.stage === 'betting' && bt.needDef && bt.defDice === null) g.defend(g.players[bt.defender].id, 3);
    const order = g.players.map((_, i) => i);
    for (const i of order) {
      const a = botAction(g, i);
      if (!a) continue;
      const r = applyAction(g, g.players[i].id, a);
      if (!r || !r.ok) throw new Error(`azione ${JSON.stringify(a)} fallita: ${r && r.error} (fase ${g.phase})`);
      acted = true; break;
    }
    if (!acted) throw new Error('nessuna azione in fase ' + g.phase);
    if (g.armies && g.armies.some(a => a < 1)) throw new Error('territorio vuoto');
    if (g.turnNo > 400) return { rounds: g.turnNo, stalled: true };
  }
  return { rounds: g.turnNo, winner: g.winner, team: g.winnerTeam, obj: g.view(g.players[g.winner].id).myObjective };
}
const n = Number(process.argv[2] || 12);
const combos = [
  {}, { placement: 'simultaneo' }, { mode: 'mondo' }, { defenderDice: true }, { escalating: true },
  { longFortify: true }, { factions: true }, { simReinforce: true }, { simReinforce: true, defenderDice: true },
  { teams: 2 }, { teams: 3, factions: true, escalating: true, defenderDice: true }, { teams: 4, teamTurns: false }, { teams: 6, simReinforce: true },
];
const out = [];
for (const s of combos) {
  if (s.teams && s.teams > n) continue;
  const res = []; for (let k = 0; k < 5; k++) res.push(play(n, s));
  if (s.simReinforce || s.teams) { /* ok */ }
  out.push(`${JSON.stringify(s).padEnd(55)} giri medi ${(res.reduce((a, r) => a + r.rounds, 0) / res.length).toFixed(1)}  bloccate ${res.filter(r => r.stalled).length}`);
}
console.log(`== ${n} giocatori\n` + out.join('\n'));
