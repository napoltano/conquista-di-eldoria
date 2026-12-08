// Caricamento delle mappe e strutture derivate (adiacenze, rotte, regni)
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, 'maps');
const cache = {};
function build(MAP) {
  const N = MAP.territories.length;
  const ADJ = Array.from({ length: N }, () => new Set());
  for (const [a, b] of MAP.adjacency) { ADJ[a].add(b); ADJ[b].add(a); }
  const SEA = new Set(MAP.seaLinks.flatMap(l => [`${l.a}-${l.b}`, `${l.b}-${l.a}`]));
  const CONT = Object.fromEntries(MAP.continents.map(c => [c.id, c]));
  const dist = (a, b) => Math.hypot(MAP.territories[a].x - MAP.territories[b].x, MAP.territories[a].y - MAP.territories[b].y);
  return { id: MAP.id, MAP, N, ADJ, SEA, CONT, dist };
}
const IDS = fs.readdirSync(DIR).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5));
for (const id of IDS) cache[id] = build(JSON.parse(fs.readFileSync(path.join(DIR, id + '.json'), 'utf8')));
const ORDER = ['eldoria', 'arcipelago', 'valle'].filter(id => cache[id]).concat(IDS.filter(id => !['eldoria', 'arcipelago', 'valle'].includes(id)));
function getMap(id) { return cache[id] || cache.eldoria; }
const MAP_LIST = ORDER.map(id => ({ id, name: cache[id].MAP.name, desc: cache[id].MAP.desc, players: cache[id].MAP.players, territories: cache[id].N, continents: cache[id].MAP.continents.length }));
module.exports = { getMap, MAP_LIST };
