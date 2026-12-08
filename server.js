// Server multigiocatore di "Conquista di Eldoria"
'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const webpush = require('web-push');
const compression = require('compression');
const { Game, MAP, FACTIONS } = require('./src/game');
const { botAction } = require('./src/bot');
const { applyAction } = require('./src/actions');
const store = require('./src/storage');

const PORT = process.env.PORT || 3000;
const AUTOPILOT_MS = 30000; // dopo 30 s offline durante il proprio turno gioca il bot

const app = express();
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', setHeaders: (res, p) => { if (p.endsWith('sw.js') || p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
app.get('/map.json', (_req, res) => res.json(MAP));
app.get('/factions.json', (_req, res) => res.json(FACTIONS));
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
  return { hostId: r.hostId, tokens: r.tokens, chat: r.chat.slice(-100), subs: r.subs, lastActive: r.lastActive, game: g };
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
  const g = Object.assign(new Game(), r.game); g.rnd = Math.random;
  g.players.forEach(p => { p.connected = !!p.bot; });
  return { code, game: g, hostId: r.hostId, tokens: r.tokens || {}, chat: r.chat || [], subs: r.subs || {}, visible: {}, lastActive: r.lastActive || Date.now(), nextBotAt: 0 };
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
function whoMustAct(g) {
  if (['lobby', 'over'].includes(g.phase)) return null;
  if (g.phase === 'defend' && g.pendingAttack) return { i: g.pendingAttack.defender, why: 'defend' };
  if (g.phase === 'setup' && g.settings.placement === 'simultaneo') return { i: -1, why: 'setup' };
  return { i: g.current, why: g.phase === 'setup' ? 'setup' : 'turn' };
}
function pushIfNeeded(room) {
  const g = room.game;
  const w = whoMustAct(g);
  const key = w ? `${w.i}:${w.why}:${g.turnNo}:${w.why === 'defend' ? g.pendingAttack.at : ''}` : null;
  if (key === room.lastActor) return;
  room.lastActor = key;
  if (!w) {
    if (g.phase === 'over') g.players.forEach(p => !p.bot && notify(room, p.id, `La partita ${room.code} è finita: ${g.players[g.winner]?.name} ha vinto!`));
    return;
  }
  if (w.i === -1) { g.players.forEach(p => !p.bot && notify(room, p.id, 'La partita è iniziata: schiera le tue armate!')); return; }
  const p = g.players[w.i];
  if (!p || p.bot) return;
  if (w.why === 'defend') {
    const a = g.pendingAttack;
    notify(room, p.id, `⚔️ ${g.players[a.attacker].name} attacca ${MAP.territories[a.to].name}! Hai 15 secondi per scegliere i dadi.`);
  } else notify(room, p.id, w.why === 'setup' ? 'Tocca a te schierare le armate.' : `È il tuo turno! (giro ${g.turnNo})`);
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
    socket.emit('chatHistory', room.chat.slice(-60));
  }

  socket.on('create', ({ name } = {}, cb) => {
    const code = newCode();
    const game = new Game();
    const playerId = newId(), token = newId();
    const r = game.addPlayer(playerId, name);
    if (!r.ok) return reply(cb, r);
    rooms.set(code, { code, game, hostId: playerId, tokens: { [playerId]: token }, chat: [], subs: {}, visible: {}, lastActive: Date.now(), nextBotAt: 0 });
    attach(code, playerId);
    reply(cb, { ok: true, code, playerId, token });
    broadcast(code);
  });

  socket.on('join', ({ code, name, playerId, token } = {}, cb) => {
    code = String(code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return reply(cb, { ok: false, error: 'Stanza non trovata. Controlla il codice.' });
    if (playerId && token && room.tokens[playerId] === token && room.game.players.some(p => p.id === playerId)) {
      attach(code, playerId);
      reply(cb, { ok: true, code, playerId, token, rejoined: true });
      return broadcast(code);
    }
    if (room.game.phase !== 'lobby') return reply(cb, { ok: false, error: 'La partita è già iniziata.' });
    const id = newId(), tok = newId();
    const r = room.game.addPlayer(id, name);
    if (!r.ok) return reply(cb, r);
    room.tokens[id] = tok;
    attach(code, id);
    reply(cb, { ok: true, code, playerId: id, token: tok });
    broadcast(code);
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
        case 'start': r = isHost ? g.start() : hostOnly(); break;
        case 'kick': r = isHost && a.playerId !== me ? g.removePlayer(a.playerId) : hostOnly(); break;
        case 'leaveLobby': r = g.removePlayer(me);
          if (r.ok && room.hostId === me) { const h = g.players.find(p => !p.bot); if (h) room.hostId = h.id; }
          break;
        case 'skip':
          if (!isHost) { r = hostOnly(); break; }
          { const cur = g.players[g.current]; if (cur && !cur.bot) { cur.autopilot = true; g.addLog(`🤖 Il bot gioca il turno di ${cur.name}.`); g.bump(); } r = { ok: true }; }
          break;
        case 'rematch':
          if (!isHost || g.phase !== 'over') { r = { ok: false, error: 'Non disponibile.' }; break; }
          {
            const ng = new Game({ settings: g.settings });
            g.players.filter(p => !p.left || p.bot).forEach(p => { ng.addPlayer(p.id, p.name, p.bot); Object.assign(ng.p(p.id), { color: p.color, faction: p.faction || ng.p(p.id).faction, team: p.team }); });
            ng.autoTeams();
            room.game = ng; refreshConnected(room); r = { ok: true };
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
    const msg = { id: newId(), from: socket.data.playerId, text, t: now };
    room.chat.push(msg); if (room.chat.length > 200) room.chat.shift();
    io.to(room.code).emit('chat', msg);
    reply(cb, { ok: true });
    scheduleSave(room.code);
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
  if (g.phase === 'setup' && g.settings.placement === 'simultaneo') return 120;
  if (!a) return 400;
  return { attack: 650, dragon: 1400, trade: 900, reinforce: 700, placeSetup: 450, moveIn: 500, fortify: 700, endTurn: 500, endAttack: 400, defend: 300 }[a.type] || 500;
}
function botStep(room) {
  const g = room.game;
  if (['lobby', 'over'].includes(g.phase)) return false;
  const now = Date.now();
  // pilota automatico per chi è offline durante il proprio turno
  const cur = g.players[g.current];
  if (cur && !cur.bot && !cur.autopilot && !cur.connected && now - g.turnStartedAt > AUTOPILOT_MS && g.phase !== 'defend') {
    cur.autopilot = true; g.addLog(`🤖 ${cur.name} è offline: per ora gioca il bot al suo posto.`); g.bump(); return true;
  }
  if (now < room.nextBotAt) return false;
  let actors;
  if (g.phase === 'defend') actors = g.pendingAttack && g.isAuto(g.pendingAttack.defender) ? [g.pendingAttack.defender] : [];
  else if (g.phase === 'setup' && g.settings.placement === 'simultaneo') actors = g.players.map((_, i) => i).filter(i => g.isAuto(i) || (!g.players[i].connected && now - g.turnStartedAt > AUTOPILOT_MS));
  else actors = g.isAuto(g.current) ? [g.current] : [];
  for (const i of actors) {
    const a = botAction(g, i);
    if (!a) continue;
    const r = applyAction(g, g.players[i].id, a);
    room.nextBotAt = now + botDelay(a, g);
    if (!r || !r.ok) { console.error('bot', a, r); g.endTurn(g.players[g.current].id, true); }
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
    const saved = await store.loadAll();
    for (const [c, r] of Object.entries(saved)) rooms.set(c, restoreRoom(c, r));
    console.log(`Archivio: ${store.kind} — ripristinate ${rooms.size} stanze`);
  } catch (e) { console.error('Impossibile leggere l\'archivio:', e.message); }
  await setupPush().catch(e => console.error('Push non disponibili:', e.message));
  server.listen(PORT, () => console.log(`Conquista di Eldoria in ascolto su http://localhost:${PORT}`));
})();
