// Profili dei giocatori (senza registrazione): corone guadagnate tra le partite e personalizzazioni.
'use strict';
const crypto = require('crypto');
const store = require('./storage');

const COSMETICS = {
  shape: {
    cerchio: { name: 'Cerchio', price: 0 },
    scudo: { name: 'Scudo', price: 60 },
    rombo: { name: 'Rombo', price: 60 },
    esagono: { name: 'Esagono', price: 80 },
    stella: { name: 'Stella', price: 120 },
    torre: { name: 'Torre', price: 150 },
    corona: { name: 'Corona', price: 250 },
  },
  pattern: {
    nessuno: { name: 'Tinta unita', price: 0 },
    righe: { name: 'Righe', price: 80 },
    puntini: { name: 'Puntini', price: 80 },
    scacchi: { name: 'Scacchi', price: 100 },
    onde: { name: 'Onde', price: 120 },
    rune: { name: 'Rune antiche', price: 150 },
    stelle: { name: 'Cielo stellato', price: 200 },
  },
  emblem: {
    '⚔️': { name: 'Spade', price: 0 }, '🦁': { name: 'Leone', price: 40 }, '🐺': { name: 'Lupo', price: 40 },
    '🦅': { name: 'Aquila', price: 40 }, '🌹': { name: 'Rosa', price: 60 }, '💀': { name: 'Teschio', price: 60 },
    '🌙': { name: 'Luna', price: 60 }, '❄️': { name: 'Gelo', price: 60 }, '🔥': { name: 'Fiamma', price: 80 },
    '🐉': { name: 'Drago', price: 100 }, '🦄': { name: 'Unicorno', price: 100 }, '👑': { name: 'Corona', price: 200 },
  },
};
const DEFAULT_EQUIP = { shape: 'cerchio', pattern: 'nessuno', emblem: '⚔️' };
const START_CROWNS = 50;
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const cache = new Map();

function fresh(id, name) {
  return { id, name: String(name || 'Giocatore').slice(0, 18), crowns: START_CROWNS, owned: Object.values(COSMETICS).flatMap((cat, k) => Object.entries(cat).filter(([, v]) => !v.price).map(([key]) => Object.keys(COSMETICS)[k] + ':' + key)),
    equip: { ...DEFAULT_EQUIP }, stats: { games: 0, wins: 0, crownsEarned: 0 }, created: Date.now() };
}
function pub(p) { if (!p) return null; const { secretHash, ...rest } = p; return rest; }

async function load(id) {
  if (cache.has(id)) return cache.get(id);
  const p = await store.getMeta('profile:' + id).catch(() => null);
  if (p) cache.set(id, p);
  return p;
}
async function save(p) { cache.set(p.id, p); await store.setMeta('profile:' + p.id, p).catch(e => console.error('profilo non salvato', e.message)); }

// apre o crea un profilo; restituisce { profile, secret? }
async function open({ id, secret, name } = {}) {
  if (id && secret) {
    const p = await load(id);
    if (p && p.secretHash === hash(secret)) {
      if (name && name !== p.name) { p.name = String(name).slice(0, 18); save(p); }
      return { profile: p };
    }
  }
  const nid = crypto.randomBytes(8).toString('hex'), nsecret = crypto.randomBytes(16).toString('hex');
  const p = fresh(nid, name); p.secretHash = hash(nsecret);
  await save(p);
  return { profile: p, secret: nsecret, created: true };
}

async function buy(p, cat, key) {
  const c = COSMETICS[cat] && COSMETICS[cat][key];
  if (!c) return { ok: false, error: 'Oggetto sconosciuto.' };
  const tag = cat + ':' + key;
  if (p.owned.includes(tag)) return { ok: false, error: 'Ce l\'hai già.' };
  if (p.crowns < c.price) return { ok: false, error: `Servono ${c.price} corone.` };
  p.crowns -= c.price; p.owned.push(tag); p.equip[cat] = key;
  await save(p);
  return { ok: true };
}
async function equip(p, cat, key) {
  if (!COSMETICS[cat] || !COSMETICS[cat][key]) return { ok: false, error: 'Oggetto sconosciuto.' };
  if (!p.owned.includes(cat + ':' + key)) return { ok: false, error: 'Prima devi sbloccarlo.' };
  p.equip[cat] = key; await save(p);
  return { ok: true };
}
function validEquip(p) {
  const e = { ...DEFAULT_EQUIP };
  if (p) for (const cat of Object.keys(COSMETICS)) if (p.equip && p.owned.includes(cat + ':' + p.equip[cat])) e[cat] = p.equip[cat];
  return e;
}
// premio di fine partita
async function reward(p, { won, gold, eliminated }) {
  const crowns = 20 + (won ? 60 : 0) + Math.min(30, Math.floor((gold || 0) / 10)) + 10 * (eliminated || 0);
  p.crowns += crowns; p.stats.games++; if (won) p.stats.wins++; p.stats.crownsEarned += crowns;
  await save(p);
  return crowns;
}

module.exports = { COSMETICS, DEFAULT_EQUIP, open, load, buy, equip, validEquip, reward, pub };
