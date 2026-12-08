// Server multigiocatore di "Conquista di Eldoria"
'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const webpush = require('web-push');
const compression = require('compression');
const { Game, EVENTS, PACTS, FACTIONS, SHOP, AIR_RANGE, NAVAL_RANGE, getMap, MAP_LIST } = require('./src/game');
const { botAction } = require('./src/bot');
const { applyAction } = require('./src/actions');
const store = require('./src/storage');
const profiles = require('./src/profiles');

const PORT = process.env.PORT || 3000;
const AUTOPILOT_MS = 30000; // dopo 30 s offline durante il proprio turno gioca il bot

const app = express();
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('sw.js') || p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
app.get('/maps.json', (_req, res) => res.json(MAP_LIST));
app.get('/pacts.json', (_req, res) => res.json(PACTS));
app.get('/events.json', (_req, res) => res.json(EVENTS));
app.get('/cosmetics.json', (_req, res) => res.json(profiles.COSMETICS));
app.get('/maps/:id.json', (req, res) => res.json(getMap(req.params.id).MAP));
app.get('/map.json', (_req, res) => res.json(getMap('eldoria').MAP));
app.get('/factions.json', (_req, res) => res.json(FACTIONS));
app.get('/shop.json', (_req, res) => res.json({ items: SHOP, air: AIR_RANGE, naval: NAVAL_RANGE }));
app.get('/health', (_req, res) => res.send('ok'));
let VAPID_PUBLIC = null;
app.get('/vapid', (_req, res) => res.json({ key: VAPID_PUBLIC }));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// rooms: code -> { code, game, hostId, tokens, chat, subs, visible, lastActive, nextBotAt, lastActor }
const rooms = new Map();

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[crypto.randomInt(A.length)]).join(''); } while (rooms.has(c));
  return c;
}
const newId = () => crypto.randomBytes(6).toString('hex');

// ---------- persistenza ----------
function serializeRoom(r) {
  const g = Object.assign({}, r.game); delete g.rnd;
  return { hostId: r.hostId, tokens: r.tokens, chat: r.chat.slice(-100), subs: r.subs, lastActive: r.lastActive, rewarded: !!r.rewarded, game: g };
}
const saveTimers = new Map();
function scheduleSave(code) {
  clearTimeout(saveTimers.get(code));
  saveTimers.set(code, setTimeout(() => {
    const r = rooms.get(code); if (!r) return;
    store.save(code, serializeRoom(r)).catch(e => console.error('salvataggio fallito', e.message));
  }, 2000));
}
function restoreRoom(code, r) {
  const g = Object.assign(new Game(), r.game); g.rnd = Math.random; g.rebind();
  g.players.forEach(p => { p.connected = !!p.bot; });
  return { code, game: g, hostId: r.hostId, tokens: r.tokens || {}, chat: r.chat || [], subs: r.subs || {}, visible: {}, lastActive: r.lastActive || Date.now(), nextBotAt: 0, rewarded: !!r.rewarded };
}

// ---------- notifiche push ----------
async function setupPush() {
  let keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY } : null;
  if (!keys) keys = await store.getMeta('vapid').catch(() => null);
  if (!keys) { keys = webpush.generateVAPIDKeys(); await store.setMeta('vapid', keys).catch(() => {}); }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', keys.publicKey, keys.privateKey);
  VAPID_PUBLIC = keys.publicKey;
}
function notify(room, playerId, body) {
  const sub = room.subs[playerId];
  if (!sub) return;
  const p = room.game.players.find(x => x.id === playerId);
  if (p && p.connected && room.visible[playerId]) return; // sta già guardando
  webpush.sendNotification(sub, JSON.stringify({ title: 'Conquista di Eldoria', body, url: '/?r=' + room.code, tag: 'eld-' + room.code }))
    .catch(e => { if (e.statusCode === 404 || e.statusCode === 410) { delete room.subs[playerId]; scheduleSave(room.code); } });
}
// chi deve agire adesso: [{ i, why, key }]
function mustAct(g) {
  if (['lobby', 'over'].includes(g.phase)) return [];
  const out = [];
  for (const bt of g.battles || []) if (bt.stage === 'betting') out.push({ i: bt.defender, why: 'defend', key: 'b' + bt.id, bt });
  if (g.phase === 'setup') {
    if (g.settings.placement === 'simultaneo') g.players.forEach((p, i) => !g.setupReady[i] && out.push({ i, why: 'setupAll', key: 'setup' }));
    else out.push({ i: g.current, why: 'setup', key: 'setup:' + g.current + ':' + g.pending[g.current] });
  } else if (g.phase === 'muster') {
    Object.entries(g.muster || {}).forEach(([k, m]) => !m.ready && out.push({ i: +k, why: 'muster', key: 'm' + g.turnNo }));
  } else if (g.phase === 'turn') {
    for (const i of g.active) if (g.isActive(i)) out.push({ i, why: 'turn', key: `t${g.turnNo}:${g.unitIdx}` });
  }
  return out;
}
function pushIfNeeded(room) {
  const g = room.game;
  room.notified ||= {};
  if (g.phase === 'over' && !room.notified.over) {
    room.notified.over = true;
    g.players.forEach(p => !p.bot && notify(room, p.id, `La partita ${room.code} è finita: ${g.peace ? 'pace in Eldoria!' : g.winnerTeam ? 'vince la Squadra ' + g.winnerTeam : g.players[g.winner]?.name + ' ha vinto'}!`));
    return;
  }
  for (const w of mustAct(g)) {
    const p = g.players[w.i];
    if (!p || p.bot) continue;
    const k = p.id + ':' + w.key;
    if (room.notified[k]) continue;
    room.notified[k] = Date.now();
    if (w.why === 'defend') notify(room, p.id, `⚔️ ${g.players[w.bt.attacker].name} sta attaccando ${g.M.MAP.territories[w.bt.to].name}!`);
    else if (w.why === 'setupAll') notify(room, p.id, 'La partita è iniziata: schiera le tue armate!');
    else if (w.why === 'setup') notify(room, p.id, 'Tocca a te schierare le armate.');
    else if (w.why === 'muster') notify(room, p.id, `Giro ${g.turnNo}: schiera i tuoi rinforzi!`);
    else notify(room, p.id, g.teamSim ? `Tocca alla tua squadra! (giro ${g.turnNo})` : `È il tuo turno! (giro ${g.turnNo})`);
  }
  // eventi straordinari: avvisa chi è colpito
  if (g.event && !room.notified['ev' + g.event.id]) {
    room.notified['ev' + g.event.id] = Date.now();
    const hit = new Set(g.event.area.map(t => g.owner[t]));
    for (const k of hit) { const p = g.players[k]; if (p && !p.bot) notify(room, p.id, `${g.event.icon} ${g.event.name} colpisce i tuoi territori! Difenditi nel tuo turno.`); }
  }
  // proposte di alleanza
  for (const pr of g.proposals || []) {
    const p = g.players[pr.to]; if (!p || p.bot) continue;
    const k = p.id + ':pr' + pr.id; if (room.notified[k]) continue;
    room.notified[k] = Date.now();
    notify(room, p.id, `🤝 ${g.players[pr.from].name} ti propone un ${pr.type === 'secret' ? 'patto segreto' : 'patto pubblico'}!`);
  }
  // territori persi mentre non guardi (al massimo un avviso al minuto)
  const since = room.lastConqCheck || 0;
  room.lastConqCheck = Date.now();
  const lost = {};
  for (const c of g.conquests || []) if (c.at > since && g.players[c.from] && !g.players[c.from].bot) (lost[c.from] ||= []).push(c);
  for (const [k, list] of Object.entries(lost)) {
    const p = g.players[k]; const lk = 'lost:' + p.id;
    if (Date.now() - (room.notified[lk] || 0) < 60000) continue;
    room.notified[lk] = Date.now();
    const by = g.players[list[list.length - 1].by].name;
    notify(room, p.id, list.length === 1 ? `🏴 ${by} ti ha conquistato ${g.M.MAP.territories[list[0].t].name}!` : `🏴 Hai perso ${list.length} territori (ultimo: ${g.M.MAP.territories[list[list.length - 1].t].name}, preso da ${by}).`);
  }
  // pulizia
  const keys = Object.keys(room.notified); if (keys.length > 400) room.notified = {};
}

// ---------- broadcast ----------
async function broadcast(code) {
  const room = rooms.get(code);
  if (!room) return;
  room.lastActive = Date.now();
  const sockets = await io.in(code).fetchSockets();
  for (const s of sockets) {
    const v = room.game.view(s.data.playerId);
    v.code = code; v.hostId = room.hostId; v.serverNow = Date.now(); v.hasPush = !!room.subs[s.data.playerId];
    s.emit('state', v);
  }
  pushIfNeeded(room);
  scheduleSave(code);
  if (room.game.phase === 'over' && !room.rewarded) giveRewards(room);
}

async function giveRewards(room) {
  room.rewarded = true;
  const g = room.game;
  for (const [i, p] of g.players.entries()) {
    if (!p.profileId || p.bot) continue;
    const prof = await profiles.load(p.profileId); if (!prof) continue;
    const won = g.peace ? g.peace.includes(i) : g.winnerTeam ? p.team === g.winnerTeam : g.winner === i;
    const crowns = await profiles.reward(prof, { won, gold: p.gold, eliminated: p.kills });
    for (const s of await io.in(room.code).fetchSockets()) if (s.data.playerId === p.id) s.emit('reward', { crowns, profile: profiles.pub(prof) });
  }
  scheduleSave(room.code);
}
async function attachLook(room, playerId, profileId) {
  const p = room.game.p(playerId); if (!p || !profileId) return;
  const prof = await profiles.load(profileId);
  p.profileId = profileId; p.look = profiles.validEquip(prof);
}

function refreshConnected(room) {
  const ids = new Set();
  for (const sid of io.sockets.adapter.rooms.get(room.code) || []) { const s = io.sockets.sockets.get(sid); if (s) ids.add(s.data.playerId); }
  room.game.players.forEach(p => {
    if (p.bot) { p.connected = true; return; }
    p.connected = ids.has(p.id);
    if (p.connected && p.autopilot && !p.left) { p.autopilot = false; room.game.addLog(`${p.name} è tornato e riprende il comando.`); }
  });
}

io.on('connection', socket => {
  const reply = (cb, r) => { if (typeof cb === 'function') cb(r); };
  let lastChat = 0;

  function attach(code, playerId) {
    socket.data.code = code; socket.data.playerId = playerId;
    socket.join(code);
    const room = rooms.get(code);
    room.visible[playerId] = true;
    refreshConnected(room);
    socket.emit('chatHistory', room.chat.filter(m => !m.to || m.to === playerId || m.from === playerId).slice(-80));
  }

  socket.on('profile', async (d = {}, cb) => {
    try {
      const r = await profiles.open(d);
      socket.data.profileId = r.profile.id;
      reply(cb, { ok: true, profile: profiles.pub(r.profile), secret: r.secret || null });
    } catch (e) { console.error(e); reply(cb, { ok: false, error: 'Profilo non disponibile.' }); }
  });
  socket.on('cosmetic', async ({ op, cat, key } = {}, cb) => {
    const prof = socket.data.profileId && await profiles.load(socket.data.profileId);
    if (!prof) return reply(cb, { ok: false, error: 'Profilo non trovato.' });
    const r = op === 'buy' ? await profiles.buy(prof, cat, key) : await profiles.equip(prof, cat, key);
    if (r.ok) {
      const room = rooms.get(socket.data.code);
      if (room) { await attachLook(room, socket.data.playerId, prof.id); room.game.bump(); broadcast(room.code); }
    }
    reply(cb, { ...r, profile: profiles.pub(prof) });
  });

  socket.on('create', ({ name } = {}, cb) => {
    const code = newCode();
    const game = new Game();
    const playerId = newId(), token = newId();
    const r = game.addPlayer(playerId, name);
    if (!r.ok) return reply(cb, r);
    rooms.set(code, { code, game, hostId: playerId, tokens: { [playerId]: token }, chat: [], subs: {}, visible: {}, lastActive: Date.now(), nextBotAt: 0 });
    attach(code, playerId);
    reply(cb, { ok: true, code, playerId, token });
    attachLook(rooms.get(code), playerId, socket.data.profileId).finally(() => broadcast(code));
  });

  socket.on('join', ({ code, name, playerId, token } = {}, cb) => {
    code = String(code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return reply(cb, { ok: false, error: 'Stanza non trovata. Controlla il codice.' });
    if (playerId && token && room.tokens[playerId] === token && room.game.players.some(p => p.id === playerId)) {
      attach(code, playerId);
      reply(cb, { ok: true, code, playerId, token, rejoined: true });
      return attachLook(room, playerId, socket.data.profileId).finally(() => broadcast(code));
    }
    if (room.game.phase !== 'lobby') return reply(cb, { ok: false, error: 'La partita è già iniziata.' });
    const id = newId(), tok = newId();
    const r = room.game.addPlayer(id, name);
    if (!r.ok) return reply(cb, r);
    room.tokens[id] = tok;
    attach(code, id);
    reply(cb, { ok: true, code, playerId: id, token: tok });
    attachLook(room, id, socket.data.profileId).finally(() => broadcast(code));
  });

  socket.on('action', (a = {}, cb) => {
    const code = socket.data.code, me = socket.data.playerId;
    const room = rooms.get(code);
    if (!room) return reply(cb, { ok: false, error: 'Non sei in una stanza.' });
    const g = room.game;
    const isHost = room.hostId === me;
    const hostOnly = () => ({ ok: false, error: 'Solo chi ha creato la stanza può farlo.' });
    let r;
    try {
      switch (a.type) {
        case 'color': r = g.setColor(me, a.color); break;
        case 'faction': r = g.setFaction(me, a.faction); break;
        case 'team': r = g.setTeam(a.playerId && isHost ? a.playerId : me, a.team); break;
        case 'settings': r = isHost ? g.updateSettings(a.settings || {}) : hostOnly(); break;
        case 'addBot': r = isHost ? g.addBot() : hostOnly(); break;
        case 'endGame': r = isHost ? g.endNow(me) : hostOnly(); break;
        case 'start': r = isHost ? g.start() : hostOnly(); break;
        case 'kick': r = isHost && a.playerId !== me ? g.removePlayer(a.playerId) : hostOnly(); break;
        case 'leaveLobby': r = g.removePlayer(me);
          if (r.ok && room.hostId === me) { const h = g.players.find(p => !p.bot); if (h) room.hostId = h.id; }
          break;
        case 'skip':
          if (!isHost) { r = hostOnly(); break; }
          {
            const ids = g.phase === 'turn' ? g.active : [g.current];
            for (const k of ids) { const p = g.players[k]; if (p && !p.bot && !p.connected && !p.autopilot) { p.autopilot = true; g.addLog(`🤖 Il bot gioca il turno di ${p.name}.`); } }
            g.bump(); r = { ok: true };
          }
          break;
        case 'rematch':
          if (!isHost || g.phase !== 'over') { r = { ok: false, error: 'Non disponibile.' }; break; }
          {
            const ng = new Game({ settings: g.settings });
            g.players.filter(p => !p.left || p.bot).forEach(p => { ng.addPlayer(p.id, p.name, p.bot); Object.assign(ng.p(p.id), { color: p.color, faction: p.faction || ng.p(p.id).faction, team: p.team, look: p.look, profileId: p.profileId }); });
            ng.autoTeams();
            room.game = ng; room.rewarded = false; refreshConnected(room); r = { ok: true };
          }
          break;
        case 'pushSub':
          if (a.sub && a.sub.endpoint) { room.subs[me] = a.sub; r = { ok: true }; } else r = { ok: false, error: 'Iscrizione non valida.' };
          break;
        default:
          r = applyAction(g, me, a) || { ok: false, error: 'Azione sconosciuta.' };
      }
    } catch (e) { console.error(e); r = { ok: false, error: 'Errore del server.' }; }
    reply(cb, r);
    if (r && r.ok) broadcast(code);
  });

  socket.on('chat', (m = {}, cb) => {
    const room = rooms.get(socket.data.code);
    if (!room) return;
    const now = Date.now();
    if (now - lastChat < 600) return reply(cb, { ok: false, error: 'Piano con i messaggi!' });
    lastChat = now;
    const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    if (!text) return;
    const to = m.to && room.game.players.some(p => p.id === m.to && p.id !== socket.data.playerId) ? m.to : null;
    const msg = { id: newId(), from: socket.data.playerId, text, t: now, ...(to ? { to } : {}) };
    room.chat.push(msg); if (room.chat.length > 300) room.chat.shift();
    if (!to) io.to(room.code).emit('chat', msg);
    else {
      for (const sid of io.sockets.adapter.rooms.get(room.code) || []) {
        const s2 = io.sockets.sockets.get(sid);
        if (s2 && (s2.data.playerId === to || s2.data.playerId === socket.data.playerId)) s2.emit('chat', msg);
      }
      const tp = room.game.players.find(p => p.id === to);
      if (tp && !tp.bot) notify(room, to, `🔒 Messaggio privato da ${room.game.p(socket.data.playerId)?.name}: ${text.slice(0, 80)}`);
    }
    reply(cb, { ok: true });
    scheduleSave(room.code);
  });

  let lastCursor = 0;
  socket.on('cursor', (c = {}) => {
    const room = rooms.get(socket.data.code);
    if (!room || room.game.phase !== 'turn') return;
    const now = Date.now(); if (now - lastCursor < 120) return; lastCursor = now;
    const i = room.game.idx(socket.data.playerId);
    if (!room.game.isActive(i)) return;
    const num = v => (Number.isInteger(v) && v >= 0 && v < room.game.M.N ? v : null);
    socket.to(room.code).volatile.emit('cursor', { i, src: num(c.src), tgt: num(c.tgt), mode: String(c.mode || '').slice(0, 12) });
  });

  socket.on('visible', v => {
    const room = rooms.get(socket.data.code);
    if (room) room.visible[socket.data.playerId] = !!v;
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.code);
    if (!room) return;
    refreshConnected(room);
    broadcast(socket.data.code);
  });
});

// ---------- motore dei bot, timer e pulizia ----------
function botDelay(a, g) {
  if ((g.phase === 'setup' && g.settings.placement === 'simultaneo') || g.phase === 'muster') return 150;
  if (!a) return 400;
  return { roll: 900, air: 1500, mago: 900, buy: 600, attack: 650, dragon: 1400, trade: 900, reinforce: 700, placeSetup: 450, moveIn: 500, fortify: 700, endTurn: 500, endAttack: 400, defend: 300 }[a.type] || 500;
}
function botStep(room) {
  const g = room.game;
  if (['lobby', 'over'].includes(g.phase) || g.paused) return false;
  const now = Date.now();
  // pilota automatico per chi è offline quando deve agire
  if (now - g.turnStartedAt > AUTOPILOT_MS) {
    let changed = false;
    for (const w of mustAct(g)) {
      const p = g.players[w.i];
      if (p && !p.bot && !p.autopilot && !p.connected && w.why !== 'defend') { p.autopilot = true; g.addLog(`🤖 ${p.name} è offline: per ora gioca il bot al suo posto.`); changed = true; }
    }
    if (changed) { g.bump(); return true; }
  }
  if (now < room.nextBotAt) return false;
  const actors = [...new Set(mustAct(g).filter(w => w.why !== 'defend').map(w => w.i).concat((g.proposals || []).map(p => p.to)))].filter(i => g.isAuto(i));
  if (!actors.length) return false;
  room.botRR = ((room.botRR || 0) + 1) % actors.length;
  const order = actors.slice(room.botRR).concat(actors.slice(0, room.botRR));
  for (const i of order) {
    const a = botAction(g, i);
    if (!a) continue;
    const r = applyAction(g, g.players[i].id, a);
    room.nextBotAt = now + botDelay(a, g) / Math.max(1, Math.min(actors.length, 3) * 0.75);
    if (!r || !r.ok) {
      console.error('bot', a, r && r.error);
      if (g.phase === 'turn' && g.isActive(i)) g.endTurn(g.players[i].id, true);
      else if (g.phase === 'muster') g.autoMuster(i);
      else if (g.phase === 'setup') g.autoSetup(i);
    }
    return true;
  }
  return false;
}
setInterval(() => {
  for (const [code, room] of rooms) {
    // i bot giocano solo quando almeno un umano è collegato alla stanza
    if (!(io.sockets.adapter.rooms.get(code) || new Set()).size) continue;
    try { if (botStep(room)) broadcast(code); } catch (e) { console.error(e); }
  }
}, 150);
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    try { if (room.game.tick()) broadcast(code); } catch (e) { console.error(e); }
    const empty = !(io.sockets.adapter.rooms.get(code) || new Set()).size;
    const allBots = room.game.players.every(p => p.bot || !p.connected);
    if (empty && allBots && now - room.lastActive > 1000 * 60 * 60 * 24 * 21) { rooms.delete(code); store.remove(code).catch(() => {}); }
  }
}, 1000);

(async () => {
  try {
    const saved = await Promise.race([store.loadAll(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout del database')), 8000))]);
    for (const [c, r] of Object.entries(saved)) rooms.set(c, restoreRoom(c, r));
    console.log(`Archivio: ${store.kind} — ripristinate ${rooms.size} stanze`);
  } catch (e) { console.error('Impossibile leggere l\'archivio:', e.message); }
  await Promise.race([setupPush(), new Promise(r => setTimeout(r, 6000))]).catch(e => console.error('Push non disponibili:', e.message));
  server.listen(PORT, () => console.log(`Conquista di Eldoria in ascolto su http://localhost:${PORT}`));
})();
