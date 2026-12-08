// Intelligenza artificiale dei bot: restituisce UNA azione alla volta per il giocatore i.
'use strict';
const { trisValue } = require('./game');

const enemyOf = (g, i, t) => !g.ally(g.owner[t], i) && !(g.allied && g.allied(i, g.owner[t]));
const mineT = (g, i) => g.owner.map((o, t) => (o === i ? t : -1)).filter(t => t >= 0);

function desiredContinents(g, i) {
  const o = g.players[i].objective;
  const want = new Set();
  if (o && o.type === 'continents') o.list.forEach(c => want.add(c));
  // più il regno dove si possiede la quota maggiore (e non ancora completo)
  let best = null, bestScore = -1;
  for (const c of g.M.MAP.continents) {
    const n = c.territories.length, have = c.territories.filter(t => g.owner[t] === i).length;
    if (have === n) continue;
    const score = have / n + c.bonus / 40 - (n - have) / 60;
    if (score > bestScore) { bestScore = score; best = c.id; }
  }
  if (best) want.add(best);
  return want;
}

function destroyTarget(g, i) {
  const o = g.players[i].objective;
  if (!o || o.type !== 'destroy' || o.converted) return -1;
  return g.players.findIndex(p => p.color === o.color);
}

function placementTarget(g, i) {
  const want = desiredContinents(g, i);
  const front = g.frontier(i);
  let best = front[0], bs = -1e9;
  for (const t of front) {
    const foes = [...g.M.ADJ[t]].filter(u => enemyOf(g, i, u));
    const pressure = foes.reduce((s, u) => s + g.armies[u], 0);
    const weakFoe = foes.length ? Math.min(...foes.map(u => g.armies[u])) : 99;
    let s = (want.has(g.M.MAP.territories[t].continent) ? 6 : 0) + Math.min(pressure, 12) * 0.3 - weakFoe * 0.5 + g.armies[t] * 0.15;
    if (s > bs) { bs = s; best = t; }
  }
  return best;
}

function bestTrade(cards, force) {
  let best = null, bv = 0;
  for (let a = 0; a < cards.length; a++) for (let b = a + 1; b < cards.length; b++) for (let c = b + 1; c < cards.length; c++) {
    const v = trisValue([cards[a], cards[b], cards[c]]);
    if (v > bv) { bv = v; best = [a, b, c]; }
  }
  if (!best) return null;
  return (force || bv >= 8 || cards.length >= 5) ? best : null;
}

function attackChoice(g, i) {
  const want = desiredContinents(g, i);
  const dt = destroyTarget(g, i);
  let best = null, bs = -1e9;
  for (const f of mineT(g, i)) {
    if (g.armies[f] < 2) continue;
    for (const t of g.M.ADJ[f]) {
      if (!enemyOf(g, i, t)) continue;
      const a = g.armies[f] - 1, d = g.armies[t];
      const ok = (a >= 3 && a >= d + 1) || (a >= 1 && d === 1 && a >= 2) || (a >= 2 * d + 1) || (g.turnNo > 20 && a >= 4 && a >= d);
      if (!ok) continue;
      let s = a - d * 1.2;
      const c = g.M.MAP.territories[t].continent;
      if (want.has(c)) s += 3;
      const left = g.M.CONT[c].territories.filter(u => g.owner[u] !== i).length;
      if (left === 1) s += 4;
      const owner = g.owner[t];
      if (owner === dt) s += 4;
      if (g.terrCount(owner) <= 2) s += 3;
      if (s > bs) { bs = s; best = { from: f, to: t }; }
    }
  }
  return best;
}

function dragonChoice(g, i) {
  if (!g.players[i].dragons) return null;
  let best = null, bs = 0;
  for (const f of mineT(g, i)) for (const t of g.M.ADJ[f]) {
    if (!enemyOf(g, i, t) || g.armies[t] < 6) continue;
    const s = g.armies[t] - g.armies[f] * 0.3;
    if (s > bs) { bs = s; best = t; }
  }
  // il drago si usa quando c'è un nemico grosso al confine, oppure a fine partita
  return bs >= 6 || (best !== null && g.turnNo > 15) ? best : null;
}

function fortifyChoice(g, i) {
  const long = g.canLongMove(i);
  const isFront = t => [...g.M.ADJ[t]].some(u => enemyOf(g, i, u));
  let best = null, bn = 1;
  for (const f of mineT(g, i)) {
    if (isFront(f) || g.armies[f] <= bn) continue;
    // destinazione: territorio di frontiera raggiungibile
    let dest = null;
    if (long) dest = g.frontier(i).filter(t => t !== f && g.connected(i, f, t)).sort((a, b) => g.armies[a] - g.armies[b])[0];
    else dest = [...g.M.ADJ[f]].filter(u => g.owner[u] === i).sort((a, b) => (isFront(b) - isFront(a)) || (g.armies[a] - g.armies[b]))[0];
    if (dest !== undefined && dest !== null) { best = { from: f, to: dest, n: g.armies[f] - 1 }; bn = g.armies[f]; }
  }
  return best;
}

function botAction(g, i) {
  const p = g.players[i];
  if (!p || !p.alive) return null;
  const ph = g.phase;
  // risponde alle proposte di alleanza (dopo qualche secondo)
  const pr = (g.proposals || []).find(x => x.to === i && Date.now() - x.at > 2500);
  if (pr) {
    const terr = k => g.owner ? g.terrCount(k) : 0;
    const alive = g.players.map((_, k) => k).filter(k => g.players[k].alive);
    const avg = alive.reduce((s2, k) => s2 + terr(k), 0) / Math.max(1, alive.length);
    const leader = terr(pr.from) > avg * 1.3 ? pr.from : -1;   // non si allea con chi sta dominando
    const o = p.objective;
    const target = o && o.type === 'destroy' && !o.converted ? g.players.findIndex(q => q.color === o.color) : -1;
    const accept = pr.from !== leader && pr.from !== target && g.rnd() < 0.75;
    return { type: 'respond', proposal: pr.id, accept };
  }
  if (ph === 'setup') {
    if (g.settings.placement === 'turni') {
      if (g.current !== i) return null;
      return { type: 'placeSetup', t: placementTarget(g, i), n: Math.max(1, g.view(p.id).setupCap || 1) };
    }
    if (g.setupReady[i]) return null;
    if (g.pending[i] > 0) return { type: 'placeSetup', t: placementTarget(g, i), n: Math.min(g.pending[i], Math.max(2, Math.ceil(g.pending[i] / 3))) };
    return { type: 'confirmSetup' };
  }
  const myBattle = (g.battles || []).find(b => b.attacker === i);

  if (ph === 'muster') {
    const m = g.muster && g.muster[i];
    if (!m || m.ready) return null;
    const tr = bestTrade(p.cards, p.cards.length >= 5);
    if (tr) return { type: 'trade', cards: tr };
    if (m.pending > 0) return { type: 'reinforce', t: placementTarget(g, i), n: m.pending };
    return { type: 'confirmMuster' };
  }
  if (ph !== 'turn') return null;
  const st = g.tp[i];
  if (!st || st.phase === 'done') return null;
  if (st.phase === 'battle') return myBattle && myBattle.stage === 'roll' ? { type: 'roll' } : null;
  if (st.phase === 'reinforce' && g.settings.shop && (p.items || {}).mago) return { type: 'mago', t: placementTarget(g, i) };
  if (st.phase === 'attack' && g.settings.shop && (p.items || {}).ladro && !st.thiefUsed) {
    let best = null, bs = -1;
    g.owner.forEach((o, t) => {
      if (o === i || o === undefined || g.ally(o, i) || g.allied(i, o)) return;
      if (![...g.M.ADJ[t]].some(u => g.owner[u] === i)) return;
      const s = (g.players[o].gold || 0) * 0.3 + (g.armies[t] === 1 && g.terrCount(o) > 1 ? 25 : 0) + (g.golems[t] !== undefined ? -10 : 0);
      if (s > bs) { bs = s; best = t; }
    });
    if (best !== null && bs >= 12) return { type: 'thief', to: best };
  }
  if (st.phase === 'reinforce' && g.settings.shop && (p.gold || 0) >= 110 && !(p.items || {}).ladro && g.rnd() < 0.35) return { type: 'buy', item: 'ladro' };
  if (st.phase === 'reinforce' && g.settings.shop && (p.gold || 0) >= 70) return { type: 'buy', item: 'mago' };
  if (st.phase === 'reinforce') {
    const tr = bestTrade(p.cards, p.cards.length >= 5);
    if (tr) return { type: 'trade', cards: tr };
    return { type: 'reinforce', t: placementTarget(g, i), n: st.reinforce };
  }
  if (st.phase === 'attack' && g.event && (st.evFights || 0) < 3) {
    const t = g.event.area.filter(u => g.owner[u] === i && g.armies[u] >= 4).sort((a, b) => g.armies[b] - g.armies[a])[0];
    if (t !== undefined) { st.evFights = (st.evFights || 0) + 1; return { type: 'fightEvent', from: t }; }
  }
  if (st.phase === 'attack') {
    const dr = dragonChoice(g, i);
    if (dr !== null) return { type: 'dragon', to: dr };
    if (st.attacks < 60) {
      const a = attackChoice(g, i);
      if (a && !(g.battles || []).some(x => x.to === a.to)) return { type: 'attack', from: a.from, to: a.to, dice: 3, blitz: g.armies[a.from] - 1 >= g.armies[a.to] + 3 };
    }
    return { type: 'endAttack' };
  }
  if (st.phase === 'conquer') {
    const c = st.conquer;
    const stillFront = [...g.M.ADJ[c.from]].some(u => enemyOf(g, i, u));
    return { type: 'moveIn', n: stillFront ? Math.max(c.min, Math.ceil((c.max + c.min) / 2)) : c.max };
  }
  if (st.phase === 'fortify') {
    const f = fortifyChoice(g, i);
    if (f) return { type: 'fortify', ...f };
    return { type: 'endTurn' };
  }
  return null;
}

module.exports = { botAction };
