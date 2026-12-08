// Esegue un'azione di gioco per conto di un giocatore (umano o bot).
'use strict';
const { ADJ } = require('./game');
const ADJ_OK = (g, a) => Number.isInteger(a.from) && Number.isInteger(a.to) && ADJ[a.from] && ADJ[a.from].has(a.to) && !g.ally(g.owner[a.to], a.attacker);
function applyAction(g, me, a) {
  switch (a.type) {
    case 'placeSetup': return g.placeSetup(me, a.t, a.n);
    case 'unplaceSetup': return g.unplaceSetup(me, a.t);
    case 'confirmSetup': return g.confirmSetup(me);
    case 'trade': return g.tradeCards(me, a.cards);
    case 'reinforce': return g.placeReinforcement(me, a.t, a.n);
    case 'attack': return g.attack(me, a.from, a.to, a.dice, !!a.blitz);
    case 'defend': return g.defend(me, a.n, a.pa);
    case 'confirmMuster': return g.confirmMuster(me);
    case 'dragon': return g.dragon(me, a.to);
    case 'moveIn': return g.moveIn(me, a.n);
    case 'endAttack': return g.endAttack(me);
    case 'fortify': return g.fortify(me, a.from, a.to, a.n);
    case 'endTurn': return g.endTurn(me);
    case 'forfeit': return g.forfeit(me);
    case 'bet': return g.placeBet(me, a.attacker, a.from, a.to, a.yes, a.stake);
    case 'odds': return (g.phase === 'turn' && g.isActive(a.attacker) && g.owner[a.from] === a.attacker && ADJ_OK(g, a)) ? { ok: true, ...g.odds(a.from, a.to) } : { ok: false, error: 'Attacco non valido.' };
    default: return null;
  }
}
module.exports = { applyAction };
