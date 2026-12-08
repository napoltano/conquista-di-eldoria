// Esegue un'azione di gioco per conto di un giocatore (umano o bot).
'use strict';
const ALWAYS = new Set(['pause', 'resume', 'forfeit']);
function applyAction(g, me, a) {
  if (g.paused && !ALWAYS.has(a.type)) return { ok: false, error: '⏸️ La partita è in pausa.' };
  switch (a.type) {
    case 'pause': return g.pause(me);
    case 'resume': return g.resume(me);
    case 'fightEvent': return g.fightEvent(me, a.from);
    case 'placeSetup': return g.placeSetup(me, a.t, a.n);
    case 'unplaceSetup': return g.unplaceSetup(me, a.t);
    case 'confirmSetup': return g.confirmSetup(me);
    case 'trade': return g.tradeCards(me, a.cards);
    case 'reinforce': return g.placeReinforcement(me, a.t, a.n);
    case 'attack': return g.attack(me, a.from, a.to, a.dice, !!a.blitz, !!a.naval);
    case 'roll': return g.roll(me);
    case 'cancelBattle': return g.cancelBattle(me);
    case 'passBet': return g.passBet(me, a.battle);
    case 'buy': return g.buy(me, a.item);
    case 'mago': return g.useMago(me, a.t);
    case 'golem': return g.useGolem(me, a.t);
    case 'thief': return g.thief(me, a.to);
    case 'air': return g.airStrike(me, a.from, a.to);
    case 'autoPlace': return g.autoPlace(me);
    case 'propose': return g.propose(me, a.to, a.pact);
    case 'respond': return g.respond(me, a.proposal, !!a.accept);
    case 'makePublic': return g.makePublic(me, a.with);
    case 'dissolve': return g.dissolve(me, a.with);
    case 'defend': return g.defend(me, a.n);
    case 'confirmMuster': return g.confirmMuster(me);
    case 'dragon': return g.dragon(me, a.to);
    case 'moveIn': return g.moveIn(me, a.n);
    case 'endAttack': return g.endAttack(me);
    case 'fortify': return g.fortify(me, a.from, a.to, a.n);
    case 'endTurn': return g.endTurn(me);
    case 'forfeit': return g.forfeit(me);
    case 'bet': return g.placeBet(me, a.battle, a.yes, a.stake);
    default: return null;
  }
}
module.exports = { applyAction };
