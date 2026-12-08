'use strict';
/* =========================================================================
   Conquista di Eldoria — client
   ========================================================================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = { rosso: '#d7263d', blu: '#1b5fd1', verde: '#1f9e4a', giallo: '#f2c500', nero: '#2b2b2b', viola: '#8a3ffc', arancio: '#ff7a00', azzurro: '#18c3e0', rosa: '#ff5fb2', marrone: '#8b5a2b', bianco: '#f4f4f4', lime: '#9be22d' };
const CNAMES = { rosso: 'Rosso', blu: 'Blu', verde: 'Verde', giallo: 'Giallo', nero: 'Nero', viola: 'Viola', arancio: 'Arancio', azzurro: 'Azzurro', rosa: 'Rosa', marrone: 'Marrone', bianco: 'Bianco', lime: 'Lime' };
const SYM = { fante: '🛡️', cavaliere: '🐎', cannone: '🐉', jolly: '⭐' };
const SYMN = { fante: 'Fante', cavaliere: 'Cavaliere', cannone: 'Drago', jolly: 'Jolly' };
const PHASES = { setup: 'Schieramento iniziale', muster: 'Rinforzi di tutti', turn: 'Turno', reinforce: 'Rinforzi', attack: 'Attacco', waiting: 'Attende la difesa', conquer: 'Conquista', fortify: 'Spostamento', done: 'Ha finito', over: 'Partita finita' };
const lum = h => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const textOn = h => lum(h) > 0.6 ? '#111' : '#fff';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const vib = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

const socket = io();
let MAP = null, ADJ = null, FACTIONS = {};
let S = null;
let sel = { src: null, tgt: null }, qty = 1, diceSel = 3, selCards = [], tab = 'obj', dragonMode = false;
let seen = { attack: 0, move: 0, dragon: 0, log: 0 };
let chat = [], unread = 0, dmTo = null; const dmUnread = {};
let lastPlaced = [];
let plan = {}, planMode = false, planApplying = false;
let betStake = 10, special = null;
const prefs = Object.assign({ sfx: true, music: false }, store.get('eld_prefs') || {});

function toast(m, ms = 2300) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms); }
function show(id) { document.querySelectorAll('.screen').forEach(e => e.classList.toggle('on', e.id === id)); }
function act(type, data = {}) {
  return new Promise(res => socket.emit('action', { type, ...data }, r => {
    if (r && !r.ok) { toast(r.error || 'Errore'); vib(60); }
    res(r || { ok: false });
  }));
}
const me = () => S && S.players[S.me];
const isHost = () => S && me() && S.hostId === me().id;
const MY = () => (S && S.phase === 'turn' && S.tp && S.tp[S.me]) || null;
const myPh = () => !S ? null : S.phase === 'turn' ? (MY() ? MY().phase : 'watch') : S.phase;
const myTurn = () => !!(MY() && MY().phase !== 'done');
const mine = t => S.owner[t] === S.me;
const allyOf = (a, b) => a === b || (!!S.settings.teams && S.players[a] && S.players[b] && S.players[a].team === S.players[b].team);
const enemy = t => !allyOf(S.owner[t], S.me);
const tname = t => MAP.territories[t].name;

/* =========================================================================
   AUDIO: effetti sintetizzati e musica generativa (nessun file esterno)
   ========================================================================= */
const Audio = (() => {
  let ctx = null, master = null, musicGain = null, musicTimer = null, nextNote = 0, step = 0;
  function init() {
    if (ctx) return ctx;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
    master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = 0.0; musicGain.connect(master);
    return ctx;
  }
  function env(node, t, a, d, peak) { node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  function tone(freq, t, dur, type = 'sine', peak = 0.2, dest = master) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.connect(g); g.connect(dest); env(g, t, 0.01, dur, peak); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, freq = 1200, peak = 0.3, q = 1) {
    const len = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    s.buffer = buf; s.connect(f); f.connect(g); g.connect(master); env(g, t, 0.005, dur, peak); s.start(t); s.stop(t + dur + 0.02);
    return f;
  }
  const midi = m => 440 * Math.pow(2, (m - 69) / 12);
  const sfx = {
    dice() { for (let k = 0; k < 7; k++) noise(ctx.currentTime + k * 0.06 + Math.random() * 0.02, 0.05, 2500 + Math.random() * 1500, 0.25, 3); },
    hit() { const t = ctx.currentTime; tone(90, t, 0.25, 'triangle', 0.35); noise(t, 0.15, 400, 0.2); },
    win() { const t = ctx.currentTime; [60, 64, 67, 72].forEach((n, k) => tone(midi(n), t + k * 0.11, 0.35, 'sawtooth', 0.07)); [60, 64, 67, 72].forEach((n, k) => tone(midi(n + 12), t + k * 0.11, 0.3, 'triangle', 0.08)); },
    turn() { const t = ctx.currentTime; tone(880, t, 0.9, 'sine', 0.16); tone(1320, t + 0.02, 0.7, 'sine', 0.08); tone(660, t + 0.18, 0.9, 'sine', 0.1); },
    chat() { const t = ctx.currentTime; tone(1046, t, 0.12, 'sine', 0.08); tone(1568, t + 0.06, 0.12, 'sine', 0.06); },
    place() { tone(520 + Math.random() * 60, ctx.currentTime, 0.08, 'triangle', 0.1); },
    dragon() { const t = ctx.currentTime; const f = noise(t, 1.2, 300, 0.45, 0.7); f.frequency.exponentialRampToValueAtTime(2500, t + 0.9); tone(70, t, 1.0, 'sawtooth', 0.12); },
    fanfare() { const t = ctx.currentTime; [[60, 0], [64, .15], [67, .3], [72, .45], [67, .7], [72, .85]].forEach(([n, d]) => { tone(midi(n), t + d, 0.4, 'sawtooth', 0.06); tone(midi(n - 12), t + d, 0.4, 'triangle', 0.1); }); },
    news() { const t = ctx.currentTime; tone(midi(67), t, 0.25, 'triangle', 0.07); tone(midi(74), t + 0.12, 0.4, 'triangle', 0.07); },
    lose() { const t = ctx.currentTime; [67, 63, 60].forEach((n, k) => tone(midi(n), t + k * 0.2, 0.5, 'triangle', 0.12)); },
    // ---- suoni di battaglia, diversi per tipo di attacco ----
    clash(n = 3) { const t = ctx.currentTime; for (let k = 0; k < n; k++) { const tt = t + k * 0.16 + Math.random() * 0.05; noise(tt, 0.09, 3800 + Math.random() * 1500, 0.32, 6); tone(2400 + Math.random() * 900, tt, 0.35, 'sine', 0.05); tone(3600 + Math.random() * 600, tt + 0.005, 0.25, 'sine', 0.03); } },
    drums(fast) { const t = ctx.currentTime, step = fast ? 0.11 : 0.2, n = fast ? 8 : 5; for (let k = 0; k < n; k++) { const tt = t + k * step; const o = tone(k % 2 ? 95 : 70, tt, 0.22, 'sine', k % 4 === 0 ? 0.5 : 0.32); o.frequency.exponentialRampToValueAtTime(40, tt + 0.2); noise(tt, 0.06, 180, 0.15, 1); } },
    horn(long) { const t = ctx.currentTime, d = long ? 1.4 : 0.8; [[50, 0], [57, 0.02]].forEach(([n, off]) => { const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.setValueAtTime(midi(n) * 0.97, t + off); o.frequency.linearRampToValueAtTime(midi(n), t + off + 0.15);
        lfo.frequency.value = 5; lg.gain.value = 3; lfo.connect(lg); lg.connect(o.frequency);
        f.type = 'lowpass'; f.frequency.setValueAtTime(400, t); f.frequency.linearRampToValueAtTime(1600, t + 0.3); f.frequency.linearRampToValueAtTime(700, t + d);
        o.connect(f); f.connect(g); g.connect(master); g.gain.setValueAtTime(0.0001, t + off); g.gain.exponentialRampToValueAtTime(0.11, t + off + 0.12); g.gain.setValueAtTime(0.11, t + off + d - 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + off + d);
        o.start(t + off); lfo.start(t + off); o.stop(t + off + d + 0.05); lfo.stop(t + off + d + 0.05); }); },
    waves() { const t = ctx.currentTime; for (let k = 0; k < 2; k++) { const len = ctx.sampleRate * 1.6, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'lowpass'; f.frequency.value = 700; src.buffer = buf; src.connect(f); f.connect(g); g.connect(master);
        const tt = t + k * 0.7; g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(0.22, tt + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, tt + 1.5); src.start(tt); src.stop(tt + 1.6); } },
    cannon(n = 2) { const t = ctx.currentTime; for (let k = 0; k < n; k++) { const tt = t + k * 0.35; const o = tone(110, tt, 0.6, 'sine', 0.55); o.frequency.exponentialRampToValueAtTime(35, tt + 0.5); const f = noise(tt, 0.4, 600, 0.45, 0.5); f.type = 'lowpass'; } },
    wings() { const t = ctx.currentTime; for (let k = 0; k < 7; k++) { const f = noise(t + k * 0.13, 0.1, 700, 0.22, 1.2); f.frequency.exponentialRampToValueAtTime(300, t + k * 0.13 + 0.1); } const w = noise(t + 0.5, 0.8, 500, 0.18, 0.6); w.frequency.exponentialRampToValueAtTime(3000, t + 1.2); },
    bomb(n = 1) { const t = ctx.currentTime; for (let k = 0; k < Math.max(1, n); k++) { const tt = t + k * 0.28; const o = tone(1400, tt, 0.45, 'sine', 0.06); o.frequency.exponentialRampToValueAtTime(250, tt + 0.42); const b = tone(80, tt + 0.42, 0.5, 'sine', 0.5); b.frequency.exponentialRampToValueAtTime(30, tt + 0.9); noise(tt + 0.42, 0.45, 900, 0.4, 0.4); } },
    explosion(size = 1) {
      const t = ctx.currentTime, s = Math.min(2, Math.max(0.5, size));
      const b = tone(95, t, 0.9 * s, 'sine', 0.7); b.frequency.exponentialRampToValueAtTime(28, t + 0.8 * s);
      const sub = tone(55, t, 1.1 * s, 'triangle', 0.4); sub.frequency.exponentialRampToValueAtTime(22, t + s);
      const n1 = noise(t, 0.35, 1800, 0.55, 0.4); n1.type = 'lowpass'; n1.frequency.exponentialRampToValueAtTime(200, t + 0.35);
      const tail = noise(t + 0.05, 1.4 * s, 500, 0.32, 0.3); tail.type = 'lowpass'; tail.frequency.exponentialRampToValueAtTime(90, t + 1.4 * s);
      for (let k = 0; k < 6 * s; k++) noise(t + 0.15 + Math.random() * 0.7 * s, 0.03, 2500 + Math.random() * 3000, 0.12, 4);
    },
    blasts(n = 3) { for (let k = 0; k < Math.min(5, n); k++) setTimeout(() => sfx.explosion(0.6 + Math.random() * 0.3), k * 170 + Math.random() * 80); },
    coins(n = 5) { const t = ctx.currentTime; for (let k = 0; k < Math.min(10, n); k++) { const tt = t + k * 0.07; tone(midi(88 + (k % 3) * 2), tt, 0.12, 'square', 0.03); tone(midi(95), tt + 0.02, 0.18, 'sine', 0.04); } },
    heartbeat() { const t = ctx.currentTime; [0, 0.22, 0.9, 1.12].forEach((d, k) => { const o = tone(k % 2 ? 50 : 60, t + d, 0.16, 'sine', k % 2 ? 0.35 : 0.5); o.frequency.exponentialRampToValueAtTime(35, t + d + 0.15); }); },
    crash() { const t = ctx.currentTime; const o = tone(600, t, 0.8, 'sawtooth', 0.06); o.frequency.exponentialRampToValueAtTime(60, t + 0.8); noise(t + 0.75, 0.4, 300, 0.4, 0.5); },
    roar() { const t = ctx.currentTime; const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(70, t + 1.3); lfo.frequency.value = 18; lg.gain.value = 0.5; lfo.connect(lg); lg.connect(g.gain);
      f.type = 'lowpass'; f.frequency.value = 900; o.connect(f); f.connect(g); g.connect(master); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      o.start(t); lfo.start(t); o.stop(t + 1.5); lfo.stop(t + 1.5); const h = noise(t + 0.6, 1.0, 2500, 0.3, 0.5); h.frequency.exponentialRampToValueAtTime(800, t + 1.5); },
    thief() { const t = ctx.currentTime; [0, 0.18, 0.36].forEach((d, k) => { tone(midi(62 - k * 3), t + d, 0.12, 'triangle', 0.08); noise(t + d, 0.06, 3000, 0.05, 2); }); tone(midi(86), t + 0.6, 0.25, 'sine', 0.05); tone(midi(91), t + 0.7, 0.35, 'sine', 0.05); },
    caught() { const t = ctx.currentTime; for (let k = 0; k < 6; k++) tone(k % 2 ? 660 : 880, t + k * 0.16, 0.14, 'square', 0.05); },
    magic() { const t = ctx.currentTime; [72, 76, 79, 84, 88, 91].forEach((n, k) => { tone(midi(n), t + k * 0.07, 0.6, 'sine', 0.06); tone(midi(n) * 1.007, t + k * 0.07, 0.6, 'sine', 0.04); }); noise(t, 0.8, 7000, 0.05, 2); },
    stone() { const t = ctx.currentTime; const o = tone(60, t, 0.5, 'triangle', 0.5); o.frequency.exponentialRampToValueAtTime(30, t + 0.4); noise(t, 0.3, 250, 0.4, 0.8); noise(t + 0.08, 0.25, 1200, 0.15, 1.5); },
    gong() { const t = ctx.currentTime; [[98, .3], [147, .15], [196, .12], [261, .08], [311, .06]].forEach(([f, a]) => tone(f, t, 3.2, 'sine', a)); noise(t, 0.2, 400, 0.15, 1); },
    alarm() { const t = ctx.currentTime; for (let k = 0; k < 2; k++) { tone(660, t + k * 0.35, 0.18, 'square', 0.05); tone(880, t + k * 0.35 + 0.17, 0.18, 'square', 0.05); } },
    kraken() { const t = ctx.currentTime; const o = tone(45, t, 2.2, 'sawtooth', .18); o.frequency.linearRampToValueAtTime(32, t + 2); sfx.waves(); const g = noise(t + .3, 1.5, 180, .35, .5); g.frequency.exponentialRampToValueAtTime(90, t + 1.6); },
    eruption() { const t = ctx.currentTime; const b = tone(70, t, 1.4, 'sine', .6); b.frequency.exponentialRampToValueAtTime(25, t + 1.2); noise(t, 1.6, 200, .5, .4); for (let k = 0; k < 6; k++) noise(t + .3 + k * .15, .1, 1500 + Math.random() * 1000, .15, 3); },
    tsunami() { sfx.waves(); const t = ctx.currentTime; const f = noise(t + .4, 2, 300, .45, .4); f.frequency.exponentialRampToValueAtTime(1400, t + 1.8); },
    plague() { const t = ctx.currentTime; for (let k = 0; k < 3; k++) { [[196, .14], [294, .07], [392, .05], [523, .03]].forEach(([f, a]) => tone(f * 0.98, t + k * 1.0, 2.2, 'sine', a)); } },
    wilddragon() { sfx.roar(); setTimeout(() => sfx.roar(), 700); },
    trumpet() { const t = ctx.currentTime; [[67, 0, .18], [67, .2, .12], [67, .34, .12], [72, .5, .5], [76, 1.05, .25], [79, 1.32, .9]].forEach(([n, d, len]) => {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = midi(n); o2.frequency.value = midi(n) * 1.004;
        f.type = 'lowpass'; f.frequency.setValueAtTime(900, t + d); f.frequency.linearRampToValueAtTime(3200, t + d + .06); f.frequency.linearRampToValueAtTime(1800, t + d + len);
        const g2 = ctx.createGain(); g2.gain.value = .35; o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(master);
        g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.13, t + d + 0.03); g.gain.setValueAtTime(0.12, t + d + len - 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + d + len);
        o.start(t + d); o2.start(t + d); o.stop(t + d + len + .05); o2.stop(t + d + len + .05); });
      tone(midi(48), t + .5, 1.8, 'triangle', .12); },
    seal() { const t = ctx.currentTime; const o = tone(120, t, .25, 'sine', .45); o.frequency.exponentialRampToValueAtTime(50, t + .2); noise(t, .12, 900, .25, 1.2); },
    secret() { const t = ctx.currentTime; [62, 65, 69, 72].forEach((n, k) => tone(midi(n - 12), t + k * .18, 1.2, 'sine', .08)); noise(t, 1.2, 5000, .03, 3); },
    betrayal() { const t = ctx.currentTime; tone(midi(41), t, 1.4, 'sawtooth', .09); tone(midi(42), t, 1.4, 'sawtooth', .09); const c = noise(t + .05, .3, 2500, .4, 2); c.frequency.exponentialRampToValueAtTime(600, t + .3); tone(midi(29), t + .2, 1.6, 'sine', .3); },
    charge() { const t = ctx.currentTime; for (let k = 0; k < 10; k++) noise(t + k * 0.07 + Math.random() * 0.03, 0.05, 250 + Math.random() * 120, 0.18, 1.5); },
  };
  // musica: modo dorico su re, liuto pizzicato + bordone
  const SCALE = [62, 64, 65, 67, 69, 71, 72, 74, 76];
  let deg = 2;
  function pluck(freq, t, peak) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'triangle'; o2.type = 'sawtooth'; o.frequency.value = freq; o2.frequency.value = freq * 1.003;
    f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(500, t + 0.6);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(musicGain);
    env(g, t, 0.005, 1.1, peak); o.start(t); o2.start(t); o.stop(t + 1.2); o2.stop(t + 1.2);
  }
  function schedule() {
    while (nextNote < ctx.currentTime + 0.4) {
      const t = nextNote, beat = step % 16;
      if (beat % 8 === 0) { tone(midi(38), t, 3.6, 'sine', 0.09, musicGain); tone(midi(45), t, 3.6, 'sine', 0.05, musicGain); }
      if (Math.random() < (beat % 2 === 0 ? 0.85 : 0.35)) {
        deg = Math.max(0, Math.min(SCALE.length - 1, deg + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
        pluck(midi(SCALE[deg]), t, beat % 4 === 0 ? 0.12 : 0.07);
        if (beat % 8 === 4 && Math.random() < 0.5) pluck(midi(SCALE[Math.max(0, deg - 2)]), t, 0.05);
      }
      nextNote += 0.32; step++;
    }
  }
  return {
    unlock() { if (init() && ctx.state === 'suspended') ctx.resume(); this.music(prefs.music); },
    play(name, ...args) { if (!prefs.sfx || !init()) return; try { sfx[name] && sfx[name](...args); } catch {} },
    music(on) {
      if (!init()) return;
      if (on && !musicTimer) { nextNote = ctx.currentTime + 0.1; musicGain.gain.setTargetAtTime(0.8, ctx.currentTime, 0.8); musicTimer = setInterval(schedule, 150); }
      if (!on && musicTimer) { clearInterval(musicTimer); musicTimer = null; musicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.3); }
    },
  };
})();
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => Audio.unlock(), { once: true }));

/* =========================================================================
   SESSIONE, HOME, INSTALLAZIONE
   ========================================================================= */
$('#name').value = store.get('eld_name') || '';
const urlCode = new URLSearchParams(location.search).get('r');
if (urlCode) $('#joincode').value = urlCode.toUpperCase();
function saveSession(r) { inRoom = true; store.set('eld_sess', { code: r.code, playerId: r.playerId, token: r.token }); history.replaceState(null, '', '?r=' + r.code); }
function getName() { const n = $('#name').value.trim(); if (!n) { $('#homeErr').textContent = 'Scrivi il tuo nome.'; return null; } store.set('eld_name', n); if (PROFILE && PROFILE.name !== n) openProfile(); return n; }
$('#btnCreate').onclick = () => { const name = getName(); if (!name) return; socket.emit('create', { name }, r => r.ok ? saveSession(r) : ($('#homeErr').textContent = r.error)); };
$('#btnJoin').onclick = () => {
  const name = getName(); if (!name) return;
  const code = $('#joincode').value.trim().toUpperCase();
  const sess = store.get('eld_sess');
  const payload = { code, name };
  if (sess && sess.code === code) Object.assign(payload, { playerId: sess.playerId, token: sess.token });
  socket.emit('join', payload, r => r.ok ? saveSession(r) : ($('#homeErr').textContent = r.error));
};
// Rientro in partita: automatico solo se eri già dentro (ricaricamento/connessione persa)
// o se apri un link/notifica di quella stanza. Altrimenti la home mostra "Riprendi".
let inRoom = false;
function showResume() {
  const sess = store.get('eld_sess'), box = $('#resumeBox');
  if (!box) return;
  if (!sess || inRoom) { box.style.display = 'none'; return; }
  box.style.display = '';
  $('#resumeCode').textContent = sess.code;
}
function resumeGame() {
  const sess = store.get('eld_sess'); if (!sess) return;
  socket.emit('join', sess, r => { if (!r.ok) { store.set('eld_sess', null); showResume(); $('#homeErr').textContent = 'Quella partita non esiste più.'; } else { inRoom = true; history.replaceState(null, '', '?r=' + sess.code); } });
}
$('#btnResume').onclick = resumeGame;
$('#btnForget').onclick = () => { store.set('eld_sess', null); history.replaceState(null, '', location.pathname); showResume(); };
socket.on('connect', () => {
  openProfile();
  const sess = store.get('eld_sess');
  const urlNow = new URLSearchParams(location.search).get('r');
  if (sess && (inRoom || (urlNow && urlNow.toUpperCase() === sess.code))) resumeGame();
  else showResume();
  socket.emit('visible', document.visibilityState === 'visible');
});
document.addEventListener('visibilitychange', () => socket.emit('visible', document.visibilityState === 'visible'));
$('#btnTutHome').onclick = () => openTutorial();

let installEvt = null;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#btnInstall').style.display = ''; });
if (isIOS && !standalone) $('#btnInstall').style.display = '';
async function install() {
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btnInstall').style.display = 'none'; }
  else if (isIOS) toast('Su iPhone: tocca Condividi ⬆️ e poi "Aggiungi alla schermata Home".', 6000);
  else toast('Apri il menu del browser e scegli "Installa app" o "Aggiungi a schermata Home".', 5000);
}
$('#btnInstall').onclick = install;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

/* =========================================================================
   MAPPA
   ========================================================================= */
const DECO_SVG = {
  mountain: '<path d="M-17 12L-5-11 1-1 7-8 18 12Z" fill="#5a4630" fill-opacity=".35" stroke="#2a1a0a" stroke-width="1.5" stroke-linejoin="round"/><path d="M-5-11-9-3-5-5-2-3Z M7-8 4-3 7-4 9-3Z" fill="#fff" fill-opacity=".85"/>',
  peak: '<path d="M-13 12 0-13 13 12Z" fill="#dfe9f2" fill-opacity=".55" stroke="#2a3a4a" stroke-width="1.5" stroke-linejoin="round"/><path d="M0-13-5-3-1-5 2-3 5-4Z" fill="#fff"/>',
  pine: '<path d="M0-14 8 0H4L10 9H-10L-4 0H-8Z" fill="#0b3d1f" fill-opacity=".55" stroke="#08240f" stroke-width="1.2" stroke-linejoin="round"/><path d="M0 9V14" stroke="#3b2410" stroke-width="2"/>',
  tree: '<path d="M0 4V14" stroke="#3b2410" stroke-width="2.4"/><circle cy="-3" r="9" fill="#1d5a2a" fill-opacity=".5" stroke="#0b2a12" stroke-width="1.3"/><circle cx="-4" cy="-5" r="3" fill="#fff" fill-opacity=".15"/>',
  castle: '<path d="M-12 12V-2H-8V-7H-5V-2H-2V-11H2V-2H5V-7H8V-2H12V12Z" fill="#e8dcc0" fill-opacity=".55" stroke="#2a1a0a" stroke-width="1.3" stroke-linejoin="round"/><path d="M-2 12V5Q0 2 2 5V12" fill="#2a1a0a" fill-opacity=".6"/><path d="M0-11V-17L6-15 0-13" fill="#b22" stroke="#2a1a0a" stroke-width=".8"/>',
  wheat: '<g stroke="#6b4b10" stroke-width="1.4" fill="none" stroke-linecap="round"><path d="M-6 12Q-5 0-8-9M0 12V-11M6 12Q5 0 8-9"/><path d="M-8-9-10-6M-8-9-6-6M0-11-2-8M0-11 2-8M8-9 6-6M8-9 10-6"/></g>',
  deadtree: '<g stroke="#1a1020" stroke-width="2" fill="none" stroke-linecap="round"><path d="M0 13V-2M0 2-7-6M0-2 6-10M-7-6-10-5M-7-6-6-11M6-10 10-9"/></g>',
  spire: '<path d="M-4 13-2-12 0-17 2-12 4 13Z" fill="#20142c" fill-opacity=".7" stroke="#0b0610" stroke-width="1"/><circle cy="-6" r="1.4" fill="#ff5050"/>',
  dune: '<g fill="none" stroke="#7a4a12" stroke-width="1.6" stroke-linecap="round" opacity=".8"><path d="M-16 6Q-6-4 4 6M-2 11Q8 2 17 11"/></g>',
  palm: '<path d="M2 14Q-1 2 2-8" stroke="#5a3a14" stroke-width="2.4" fill="none"/><g fill="#1f6b35" fill-opacity=".7" stroke="#0b2a12" stroke-width=".8"><path d="M2-8Q-8-12-13-4Q-6-9 2-8Z"/><path d="M2-8Q12-13 15-4Q8-9 2-8Z"/><path d="M2-8Q0-17-6-16Q1-14 2-8Z"/><path d="M2-8Q8-17 12-14Q5-13 2-8Z"/></g>',
  volcano: '<path d="M-17 12-5-6H5L17 12Z" fill="#3a2020" fill-opacity=".6" stroke="#1a0a0a" stroke-width="1.4" stroke-linejoin="round"/><path d="M-5-6Q0-2 5-6L3 2Q0-1-2 3Z" fill="#ff5a1f"/><circle cx="-2" cy="-12" r="3.5" fill="#555" fill-opacity=".45"/><circle cx="3" cy="-17" r="4.5" fill="#555" fill-opacity=".35"/>',
  rock: '<path d="M-10 8-6-3 2-6 9-1 11 8Z" fill="#3a2a2a" fill-opacity=".45" stroke="#1a0a0a" stroke-width="1.2"/>',
  ship: '<g stroke="#e6eef5" stroke-width="1.4" fill="none" opacity=".75"><path d="M-14 4H14L9 11H-9Z" fill="#e6eef5" fill-opacity=".25"/><path d="M0 4V-16M0-15Q10-8 0-2M0-15Q-9-8 0-3"/><path d="M-20 14Q-15 11-10 14T0 14T10 14T20 14"/></g>',
  serpent: '<g stroke="#d7ebf5" stroke-width="2.2" fill="none" stroke-linecap="round" opacity=".7"><path d="M-22 6Q-17-8-12 6M-6 6Q-1-10 4 6M10 6Q14-4 18 2Q22 0 22-4"/><path d="M-26 9Q-18 6-10 9T6 9T22 9" stroke-width="1.2"/></g><circle cx="20" cy="-3" r="1" fill="#d7ebf5"/>',
  whale: '<g stroke="#d7ebf5" stroke-width="1.6" fill="none" opacity=".7"><path d="M-16 4Q-14-8 4-6Q14-5 16 2Q14 8 0 8Q-10 8-16 4ZM-16 4-22-2M-16 4-22 8"/><path d="M6-7V-13M6-13Q3-17 0-15M6-13Q9-17 12-15"/></g>',
  kraken: '<g stroke="#d7ebf5" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"><path d="M-14 10Q-18 0-12-4Q-8-7-10-12M-4 10Q-6-2 0-6Q4-10 0-16M6 10Q8 0 14-2Q18-4 16-10M14 10Q20 6 22 0"/></g>',
};
let VB = { x: 0, y: 0, w: 1600, h: 1000 };
// ---------- personalizzazioni: forme delle armate, motivi degli stendardi ----------
function shapePath(shape, cx, cy, r) {
  const P = pts => 'M' + pts.map(([x, y]) => `${(cx + x).toFixed(1)},${(cy + y).toFixed(1)}`).join('L') + 'Z';
  const poly = (n, R, rot = -Math.PI / 2, R2) => Array.from({ length: R2 ? n * 2 : n }, (_, k) => { const a = rot + k * Math.PI * 2 / (R2 ? n * 2 : n); const rr = R2 && k % 2 ? R2 : R; return [Math.cos(a) * rr, Math.sin(a) * rr]; });
  switch (shape) {
    case 'scudo': return `M${cx - r},${cy - r * .9}H${cx + r}V${cy}Q${cx + r},${cy + r * .8} ${cx},${cy + r * 1.2}Q${cx - r},${cy + r * .8} ${cx - r},${cy}Z`;
    case 'rombo': return P([[0, -r * 1.25], [r * 1.15, 0], [0, r * 1.25], [-r * 1.15, 0]]);
    case 'esagono': return P(poly(6, r * 1.12, 0));
    case 'stella': return P(poly(5, r * 1.45, -Math.PI / 2, r * .78));
    case 'torre': { const w = r, m = r * .38; return P([[-w, r], [-w, -r * .6], [-w, -r], [-w + m, -r], [-w + m, -r * .6], [-m / 2, -r * .6], [-m / 2, -r], [m / 2, -r], [m / 2, -r * .6], [w - m, -r * .6], [w - m, -r], [w, -r], [w, r]]); }
    case 'corona': return P([[-r * 1.1, r * .85], [-r * 1.1, -r * .5], [-r * .55, 0], [0, -r], [r * .55, 0], [r * 1.1, -r * .5], [r * 1.1, r * .85]]);
    default: return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`;
  }
}
function patternDefs() {
  const P = { righe: (c) => `<pattern id="pat-righe-${c}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="12" fill="${c === 'l' ? '#fff' : '#000'}"/></pattern>`,
    puntini: (c) => `<pattern id="pat-puntini-${c}" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="2.6" fill="${c === 'l' ? '#fff' : '#000'}"/></pattern>`,
    scacchi: (c) => `<pattern id="pat-scacchi-${c}" width="22" height="22" patternUnits="userSpaceOnUse"><rect width="11" height="11" fill="${c === 'l' ? '#fff' : '#000'}"/><rect x="11" y="11" width="11" height="11" fill="${c === 'l' ? '#fff' : '#000'}"/></pattern>`,
    onde: (c) => `<pattern id="pat-onde-${c}" width="30" height="14" patternUnits="userSpaceOnUse"><path d="M0 7Q7.5 0 15 7T30 7" fill="none" stroke="${c === 'l' ? '#fff' : '#000'}" stroke-width="3"/></pattern>`,
    rune: (c) => `<pattern id="pat-rune-${c}" width="44" height="40" patternUnits="userSpaceOnUse"><text x="4" y="16" font-size="14" fill="${c === 'l' ? '#fff' : '#000'}">ᚱ</text><text x="26" y="36" font-size="14" fill="${c === 'l' ? '#fff' : '#000'}">ᛟ</text></pattern>`,
    stelle: (c) => `<pattern id="pat-stelle-${c}" width="40" height="40" patternUnits="userSpaceOnUse"><text x="6" y="16" font-size="12" fill="${c === 'l' ? '#fff' : '#000'}">✦</text><text x="24" y="34" font-size="9" fill="${c === 'l' ? '#fff' : '#000'}">✧</text></pattern>` };
  return Object.values(P).map(f => f('l') + f('d')).join('');
}
const lookOf = i => (S && S.players[i] && S.players[i].look) || { shape: 'cerchio', pattern: 'nessuno', emblem: '' };
const emb = p => p && p.look && p.look.emblem ? p.look.emblem + ' ' : '';

let loadedMap = null, loadingMap = null;
async function ensureMap(id) {
  id = id || 'eldoria';
  if (loadedMap === id) return;
  if (loadingMap === id) return;
  loadingMap = id;
  await loadMap(id);
  loadedMap = id; loadingMap = null;
  if (S) { render(); focusMap(); }
}
async function loadMap(id = 'eldoria') {
  [MAP, FACTIONS] = await Promise.all([fetch('/maps/' + id + '.json').then(r => r.json()), fetch('/factions.json').then(r => r.json()).catch(() => ({}))]);
  ADJ = MAP.territories.map(() => new Set());
  for (const [a, b] of MAP.adjacency) { ADJ[a].add(b); ADJ[b].add(a); }
  const cc = Object.fromEntries(MAP.continents.map(c => [c.id, c.color]));
  let h = `<defs>
    <pattern id="waves" width="46" height="22" patternUnits="userSpaceOnUse"><path d="M0 11 Q11.5 4 23 11 T46 11" fill="none" stroke="#ffffff12" stroke-width="1.4"/></pattern>
    <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V7" stroke="#000" stroke-opacity=".06" stroke-width="2"/></pattern>
    <radialGradient id="vign" cx="50%" cy="50%" r="70%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".35"/></radialGradient>
    <filter id="sh" x="-5%" y="-5%" width="110%" height="110%"><feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="#06121f" flood-opacity=".55"/></filter>
    ${patternDefs()}
    <clipPath id="land">${MAP.coast.map(c => `<path d="${c.d}"/>`).join('')}</clipPath>
    ${Object.entries(DECO_SVG).map(([k, v]) => `<symbol id="d-${k}" viewBox="-24 -20 48 40" overflow="visible">${v}</symbol>`).join('')}
  </defs>
  <rect x="-3000" y="-3000" width="7600" height="7000" fill="url(#waves)"/>
  <g opacity=".55" font-family="Cinzel,serif" fill="#e9dcb8" text-anchor="middle">
    <text x="${(MAP.title?.[0] || 'ELDORIA').length > 9 ? 230 : 150}" y="88" font-size="40" font-weight="800" letter-spacing="6">${esc(MAP.title?.[0] || 'ELDORIA')}</text>
    <text x="${(MAP.title?.[0] || 'ELDORIA').length > 9 ? 230 : 150}" y="112" font-size="12" letter-spacing="4">${esc(MAP.title?.[1] || '')}</text>
    <g transform="translate(78,610)"><circle r="34" fill="none" stroke="#e9dcb8" stroke-width="1.4"/><circle r="26" fill="none" stroke="#e9dcb8" stroke-width=".8" stroke-dasharray="2 3"/>
      <path d="M0-44 7-7 44 0 7 7 0 44-7 7-44 0-7-7Z" fill="#e9dcb8" fill-opacity=".35" stroke="#e9dcb8"/><path d="M0-44 7-7 0 0Z M44 0 7 7 0 0Z M0 44-7 7 0 0Z M-44 0-7-7 0 0Z" fill="#e9dcb8"/>
      <text y="-50" font-size="13" font-weight="800">N</text></g>
  </g>`;
  h += MAP.decorations.filter(d => d.sea).map(d => `<use href="#d-${d.k}" class="deco" x="${d.x - 24 * d.s}" y="${d.y - 20 * d.s}" width="${48 * d.s}" height="${40 * d.s}"/>`).join('');
  h += `<g transform="translate(0,6)" opacity=".35">${MAP.coast.map(c => `<path d="${c.d}" fill="#06121f" stroke="#06121f" stroke-width="14" stroke-linejoin="round"/>`).join('')}</g>`;
  h += `<g>${MAP.coast.map(c => `<path d="${c.d}" fill="${cc[c.continent]}" stroke="${cc[c.continent]}" stroke-width="12" stroke-opacity=".6" stroke-linejoin="round"/>`).join('')}</g>`;
  h += `<g id="sea">${MAP.seaLinks.map(l => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#f3ead7" stroke-width="2.6" stroke-dasharray="7 6" stroke-linecap="round" opacity=".8"/>`).join('')}</g>`;
  h += `<g clip-path="url(#land)"><g id="terrs">${MAP.territories.map(t => `<path class="terr" id="t${t.id}" data-t="${t.id}" d="${t.d}" fill="${cc[t.continent]}"/>`).join('')}</g>
    <g id="pats" pointer-events="none" opacity=".26">${MAP.territories.map(t => `<path id="pt${t.id}" d="${t.d}" fill="none"/>`).join('')}</g></g>`;
  h += `<g opacity=".8">${MAP.decorations.filter(d => !d.sea).map(d => `<use href="#d-${d.k}" class="deco" x="${d.x - 24 * d.s * .8}" y="${d.y - 20 * d.s * .8}" width="${48 * d.s * .8}" height="${40 * d.s * .8}"/>`).join('')}</g>`;
  h += `<g id="names">${MAP.territories.map(t => `<text class="tname" x="${t.x}" y="${t.y + 25}">${esc(t.name)}</text>`).join('')}</g>`;
  h += `<g id="evzone" pointer-events="none"></g><g id="range" pointer-events="none"></g><g id="bmarks" pointer-events="none"></g><g id="ghost" pointer-events="none"></g><g id="plan" pointer-events="none"></g><g id="golems" pointer-events="none"></g>`;
  h += `<g id="badges">${MAP.territories.map(t => `<g class="badge" id="b${t.id}" data-t="${t.id}"><path class="tok" d="${shapePath('cerchio', t.x, t.y, 13)}" fill="#fff"/><text x="${t.x}" y="${t.y + 1}">0</text></g>`).join('')}</g><g id="emblems" pointer-events="none"></g>`;
  h += `<g id="fx" pointer-events="none"></g>`;
  $('#map').innerHTML = h;
  for (const k of Object.keys(battleMarks)) delete battleMarks[k];
  if (S && S.owner) focusMap(); else fitMap();
}
function applyVB() { $('#map').setAttribute('viewBox', `${VB.x} ${VB.y} ${VB.w} ${VB.h}`); }
function wrapRect() { const r = $('#mapwrap').getBoundingClientRect(); return r.width && r.height ? r : null; }
function fitMap() {
  const r = wrapRect(); if (!r) return;
  const ar = r.width / r.height;
  if (ar > 1.6) { VB.h = 1060; VB.w = VB.h * ar; } else { VB.w = 1640; VB.h = VB.w / ar; }
  VB.x = 800 - VB.w / 2; VB.y = 490 - VB.h / 2; applyVB();
}
function zoomToBox(x0, y0, x1, y1) {
  const r = wrapRect(); if (!r) return;
  const ar = r.width / r.height, pad = 60;
  let w = Math.max(420, x1 - x0 + pad * 2), h = Math.max(420 / ar, y1 - y0 + pad * 2);
  if (w / h > ar) h = w / ar; else w = h * ar;
  animateVB({ x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2 - h * 0.03, w, h });
}
// Spostamenti fluidi: durante un'animazione o un gesto la mappa si muove con una trasformazione CSS
// (gestita dalla GPU) e il viewBox si aggiorna una volta sola alla fine.
let animTimer = null;
function vbToTransform(to) {
  const r = wrapRect(); if (!r) return null;
  const s = VB.w / to.w;
  return { s, tx: (VB.x - to.x) * r.width / to.w, ty: (VB.y - to.y) * r.height / to.h };
}
function animateVB(to, ms = 450) {
  const svg = $('#map'); const tr = vbToTransform(to); if (!tr) return;
  clearTimeout(animTimer);
  svg.style.transition = `transform ${ms}ms cubic-bezier(.2,.8,.2,1)`;
  svg.style.transform = `translate(${tr.tx}px,${tr.ty}px) scale(${tr.s})`;
  animTimer = setTimeout(() => { svg.style.transition = 'none'; svg.style.transform = ''; Object.assign(VB, to); applyVB(); }, ms + 20);
}
function focusMap() {
  const r = wrapRect(); if (!r) return;
  if (r.width / r.height >= 0.9 || !S || !S.owner) return fitMap();
  const my = MAP.territories.filter(t => S.owner[t.id] === S.me);
  if (!my.length) return fitMap();
  const cx = my.reduce((a, t) => a + t.x, 0) / my.length, cy = my.reduce((a, t) => a + t.y, 0) / my.length;
  VB.w = 820; VB.h = VB.w / (r.width / r.height); VB.x = Math.max(-40, Math.min(1640 - VB.w, cx - VB.w / 2)); VB.y = cy - VB.h / 2; applyVB();
}
function zoomFront() {
  if (!S || !S.owner) return;
  let ts = MAP.territories.filter(t => mine(t.id) && [...ADJ[t.id]].some(u => enemy(u)));
  if (myTurn() && myPh() === 'attack') { const atk = ts.filter(t => S.armies[t.id] >= 2); if (atk.length) ts = atk; }
  if (!ts.length) return fitMap();
  const all = new Set(ts.map(t => t.id)); ts.forEach(t => ADJ[t.id].forEach(u => enemy(u) && all.add(u)));
  const pts = [...all].map(i => MAP.territories[i]);
  // prendi il gruppo più grande vicino al baricentro per non zoomare troppo largo
  zoomToBox(Math.min(...pts.map(p => p.x)), Math.min(...pts.map(p => p.y)), Math.max(...pts.map(p => p.x)), Math.max(...pts.map(p => p.y)));
}
function zoomAt(f, cx, cy) {
  const nw = Math.min(2800, Math.max(240, VB.w * f)); const k = nw / VB.w;
  VB.x = cx - (cx - VB.x) * k; VB.y = cy - (cy - VB.y) * k; VB.w = nw; VB.h *= k; applyVB();
}
function toSvg(px, py) { const r = $('#map').getBoundingClientRect(); return { x: VB.x + (px - r.left) / r.width * VB.w, y: VB.y + (py - r.top) / r.height * VB.h }; }
function terrAt(x, y) { const n = document.elementsFromPoint(x, y).find(e => e.dataset && e.dataset.t !== undefined) || document.elementFromPoint(x, y)?.closest('[data-t]'); return n ? +n.dataset.t : null; }
(() => {
  const el = $('#mapwrap'), svg = $('#map');
  const pts = new Map();
  let moved = false, lp = null, longPressed = false, g0 = null, cur = { s: 1, tx: 0, ty: 0 }, raf = 0;
  const rel = (x, y) => { const r = el.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };
  function begin() {
    const r = svg.getBoundingClientRect();
    const ps = [...pts.values()].map(p => rel(p.x, p.y));
    const m = ps.length === 2 ? { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 } : ps[0];
    const d = ps.length === 2 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0;
    // la trasformazione corrente diventa la base del nuovo gesto
    g0 = { m, d, base: { ...cur }, rw: r.width, rh: r.height };
  }
  function paint() { raf = 0; svg.style.transform = `translate(${cur.tx}px,${cur.ty}px) scale(${cur.s})`; }
  function commit() {
    if (cur.s === 1 && cur.tx === 0 && cur.ty === 0) return;
    const r = wrapRect(); if (!r) return;
    const k = VB.w / r.width;
    VB.x = VB.x - cur.tx / cur.s * k; VB.y = VB.y - cur.ty / cur.s * (VB.h / r.height);
    VB.w /= cur.s; VB.h /= cur.s;
    // limiti di zoom
    if (VB.w > 2800 || VB.w < 240) { const c = { x: VB.x + VB.w / 2, y: VB.y + VB.h / 2 }; const nw = Math.min(2800, Math.max(240, VB.w)); VB.h *= nw / VB.w; VB.w = nw; VB.x = c.x - VB.w / 2; VB.y = c.y - VB.h / 2; }
    cur = { s: 1, tx: 0, ty: 0 };
    svg.style.transition = 'none'; svg.style.transform = ''; applyVB();
  }
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY });
    clearTimeout(animTimer); svg.style.transition = 'none';
    if (pts.size === 1) { moved = false; longPressed = false; const p0 = { x: e.clientX, y: e.clientY };
      clearTimeout(lp); lp = setTimeout(() => { if (!moved && pts.size === 1) { const t = terrAt(p0.x, p0.y); if (t !== null) { longPressed = true; vib(25); showInfo(t); } } }, 480); }
    else { moved = true; clearTimeout(lp); }
    begin();
  });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (!moved && Math.hypot(p.x - p.sx, p.y - p.sy) > 8) { moved = true; clearTimeout(lp); }
    if (!moved || !g0) return;
    const ps = [...pts.values()].map(q => rel(q.x, q.y));
    const m = ps.length === 2 ? { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 } : ps[0];
    let s = 1;
    if (ps.length === 2 && g0.d) s = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) / g0.d;
    // limita lo zoom totale
    const total = Math.min(VB.w / 240, Math.max(VB.w / 2800, g0.base.s * s)); s = total / g0.base.s;
    cur = { s: total, tx: m.x - (g0.m.x - g0.base.tx) * s, ty: m.y - (g0.m.y - g0.base.ty) * s };
    if (!raf) raf = requestAnimationFrame(paint);
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); clearTimeout(lp);
    if (pts.size) { begin(); return; }
    if (moved) commit();
    else if (!longPressed && e.type === 'pointerup') { const t = terrAt(e.clientX, e.clientY); if (t !== null) onTerr(t); else hideInfo(); }
    g0 = null;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
  let wheelT = null;
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const m = rel(e.clientX, e.clientY), f = e.deltaY > 0 ? 1 / 1.15 : 1.15;
    const total = Math.min(VB.w / 240, Math.max(VB.w / 2800, cur.s * f)); const k = total / cur.s;
    cur = { s: total, tx: m.x - (m.x - cur.tx) * k, ty: m.y - (m.y - cur.ty) * k };
    svg.style.transition = 'none'; if (!raf) raf = requestAnimationFrame(paint);
    clearTimeout(wheelT); wheelT = setTimeout(commit, 160);
  }, { passive: false });
  const zoomBtn = f => { const c = { x: VB.x + VB.w / 2, y: VB.y + VB.h / 2 }; const nw = Math.min(2800, Math.max(240, VB.w * f)); const nh = VB.h * nw / VB.w; animateVB({ x: c.x - nw / 2, y: c.y - nh / 2, w: nw, h: nh }, 250); };
  $('#zin').onclick = () => zoomBtn(1 / 1.4);
  $('#zout').onclick = () => zoomBtn(1.4);
  $('#zfit').onclick = fitMap;
  $('#zfront').onclick = zoomFront;
  addEventListener('resize', () => S && S.phase !== 'lobby' && fitMap());
})();

/* ---------- partita in diretta: cosa stanno selezionando gli altri ---------- */
let ghosts = {};
socket.on('cursor', c => { ghosts[c.i] = { ...c, at: Date.now() }; drawGhosts(); });
function drawGhosts() {
  const g = $('#ghost'); if (!g || !S || !S.owner) return;
  let h = '';
  for (const [k, c] of Object.entries(ghosts)) {
    const i = +k;
    if (i === S.me || Date.now() - c.at > 15000 || !S.tp || !S.tp[i] || S.tp[i].phase === 'done') continue;
    const col = COLORS[S.players[i].color];
    if (c.src !== null && c.src !== undefined) h += `<path d="${MAP.territories[c.src].d}" fill="none" stroke="${col}" stroke-width="5" stroke-dasharray="8 6" class="ghostline"/><path d="${MAP.territories[c.src].d}" fill="none" stroke="#fff" stroke-width="1.5" stroke-dasharray="8 6"/>`;
    if (c.src !== null && c.src !== undefined && c.tgt !== null && c.tgt !== undefined) {
      const A = MAP.territories[c.src], B = MAP.territories[c.tgt];
      const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const ex = B.x - ux * 18, ey = B.y - uy * 18, sx = A.x + ux * 16, sy = A.y + uy * 16;
      const mx = (sx + ex) / 2 - uy * 30, my = (sy + ey) / 2 + ux * 30;
      const tip = `${ex},${ey} ${ex - ux * 14 - uy * 8},${ey - uy * 14 + ux * 8} ${ex - ux * 14 + uy * 8},${ey - uy * 14 - ux * 8}`;
      const icon = c.mode === 'fortify' ? '🚶' : '⚔️';
      h += `<path d="M${sx},${sy} Q${mx},${my} ${ex},${ey}" fill="none" stroke="#000" stroke-width="7" opacity=".35"/><path d="M${sx},${sy} Q${mx},${my} ${ex},${ey}" fill="none" stroke="${col}" stroke-width="4" class="ghostline"/>
        <polygon points="${tip}" fill="${col}" stroke="#000" stroke-width="1"/><text x="${mx}" y="${my}" font-size="18" text-anchor="middle">${icon}</text>`;
    }
  }
  g.innerHTML = h;
}
setInterval(drawGhosts, 3000);

/* ---------- prepara la mossa ---------- */
const planKey = () => 'eld_plan_' + (S && S.code);
function savePlan() { store.set(planKey(), plan); }
function loadPlan() { plan = store.get(planKey()) || {}; }
function estReinforce() {
  const m = me(); if (!m || !S.owner) return 0;
  const terr = S.owner.filter(o => o === S.me).length;
  let n = Math.max(S.settings.factions && m.faction === 'gelo' ? 5 : 1, Math.floor(terr / 3));
  for (const c of MAP.continents) if (c.territories.every(t => S.owner[t] === S.me)) n += c.bonus;
  if (S.settings.factions && m.faction === 'umani') n += 2;
  return n;
}
function renderPlan() {
  const g = $('#plan'); if (!g || !S || !S.owner) return;
  for (const k of Object.keys(plan)) if (S.owner[k] !== S.me) delete plan[k];
  g.innerHTML = Object.entries(plan).map(([t, n]) => { const T = MAP.territories[t]; return `<g><rect x="${T.x + 9}" y="${T.y - 25}" width="26" height="16" rx="8" fill="#e7c26a" stroke="#000" stroke-width="1"/><text x="${T.x + 22}" y="${T.y - 13}" font-size="11" font-weight="800" text-anchor="middle" fill="#2a1d05">+${n}</text></g>`; }).join('');
}
async function applyPlanIfNeeded() {
  if (planApplying || !Object.keys(plan).length || !S) return;
  let avail = 0;
  if (MY() && MY().phase === 'reinforce') avail = MY().reinforce;
  else if (S.phase === 'muster' && S.muster?.[S.me] && !S.muster[S.me].ready) avail = S.muster[S.me].pending;
  if (!avail) return;
  planApplying = true; planMode = false;
  let placed = 0;
  for (const [t, n] of Object.entries(plan)) {
    if (S.owner[t] !== S.me || avail <= 0) continue;
    const k = Math.min(n, avail);
    const r = await act('reinforce', { t: +t, n: k });
    if (r.ok) { avail -= k; placed += k; }
  }
  plan = {}; savePlan(); renderPlan(); planApplying = false;
  if (placed) { toast(`📝 Piano applicato: ${placed} armate schierate${avail > 0 ? `, te ne restano ${avail}` : ''}.`, 3500); Audio.play('place'); }
}

/* ---------- scheda informazioni (tieni premuto) ---------- */
function showInfo(t) {
  if (!S || !S.owner) return;
  const T = MAP.territories[t], o = S.owner[t], p = S.players[o];
  const c = MAP.continents.find(c => c.id === T.continent);
  const f = p && p.faction && FACTIONS[p.faction];
  const contOwn = c.territories.filter(x => S.owner[x] === o).length;
  const nb = [...ADJ[t]].map(u => {
    const q = S.players[S.owner[u]]; const sea = MAP.seaLinks.some(l => (l.a === t && l.b === u) || (l.b === t && l.a === u));
    return `<span class="chip" data-goto="${u}"><span class="dot" style="width:11px;height:11px;background:${COLORS[q.color]}"></span>${esc(tname(u))} · ${S.armies[u]}${sea ? ' ⚓' : ''}</span>`;
  }).join('');
  $('#info').innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h3 style="font-size:17px">${esc(T.name)}</h3><button class="ghost" style="padding:4px 10px" id="infoX">✕</button></div>
    <div class="muted"><span class="dot" style="width:11px;height:11px;background:${c.color}"></span> ${esc(c.name)} · bonus +${c.bonus} · ${esc(p.name)} ne ha ${contOwn}/${c.territories.length}</div>
    <div style="margin-top:6px"><span class="dot" style="background:${COLORS[p.color]}"></span> <b>${esc(p.name)}</b>${f ? ` <span class="tag">${f.icon} ${esc(f.name)}</span>` : ''}${S.settings.teams ? ` <span class="tag">Squadra ${p.team}</span>` : ''} — <b>${S.armies[t]}</b> armate</div>
    <div class="muted" style="margin-top:8px">Confina con (⚓ = rotta marittima):</div><div class="chips">${nb}</div>`;
  $('#info').classList.add('on');
  $('#infoX').onclick = hideInfo;
  $('#info').querySelectorAll('[data-goto]').forEach(ch => ch.onclick = () => { const u = MAP.territories[+ch.dataset.goto]; animateVB({ x: u.x - VB.w / 2, y: u.y - VB.h / 2, w: VB.w, h: VB.h }); flashTerr(+ch.dataset.goto); });
}
function hideInfo() { $('#info').classList.remove('on'); }
function flashTerr(t) { const b = document.getElementById('b' + t); if (!b) return; b.classList.remove('flash'); void b.getBBox(); b.classList.add('flash'); }

/* =========================================================================
   INTERAZIONE CON I TERRITORI
   ========================================================================= */
function clearSel() { sel = { src: null, tgt: null }; dragonMode = false; special = null; }
function reachable(from) {
  const long = S.settings.longFortify || me().faction === 'elfi';
  const out = new Set();
  if (!long) { ADJ[from].forEach(u => mine(u) && out.add(u)); return out; }
  const q = [from], seenB = new Set([from]);
  while (q.length) { const u = q.shift(); for (const v of ADJ[u]) if (!seenB.has(v) && mine(v)) { seenB.add(v); out.add(v); q.push(v); } }
  return out;
}

async function onTerr(t) {
  if (!S || !S.owner) return;
  hideInfo();
  if (planMode) {
    if (!mine(t)) return toast('Pianifica solo sui tuoi territori.');
    const est = estReinforce(), used = Object.values(plan).reduce((a, b) => a + b, 0);
    const add = Math.min(qty === 'all' ? est - used : qty, est - used);
    if (add <= 0) return toast('Hai già pianificato tutte le armate stimate.');
    plan[t] = (plan[t] || 0) + add; savePlan(); Audio.play('place'); renderPlan(); renderPanel(); return;
  }
  if (special) return onSpecial(t);
  if (S.phase === 'muster') {
    const m = S.muster && S.muster[S.me];
    if (!mine(t) || !m || m.ready) return showInfo(t);
    const r = await act('reinforce', { t, n: qty === 'all' ? m.pending : Math.min(qty, m.pending) });
    if (r.ok) Audio.play('place');
    return;
  }
  const ph = myPh();
  if (ph === 'setup') {
    if (!mine(t)) return showInfo(t);
    if (S.settings.placement === 'turni' && S.current !== S.me) return toast('Aspetta il tuo turno di schieramento.');
    if (S.settings.placement === 'simultaneo' && me().ready) return;
    const n = qty === 'all' ? 999 : qty;
    const r = await act('placeSetup', { t, n: S.settings.placement === 'turni' ? Math.min(n, S.setupCap || 1) : Math.min(n, me().pending) });
    if (r.ok) Audio.play('place');
    return;
  }
  if (!myTurn() || ph === 'waiting') return showInfo(t);
  if (ph === 'reinforce') {
    if (!mine(t)) return showInfo(t);
    const r = await act('reinforce', { t, n: qty === 'all' ? MY().reinforce : qty });
    if (r.ok) Audio.play('place');
    return;
  }
  if (ph === 'attack') {
    if (dragonMode) {
      if (!enemy(t)) return toast('Scegli un territorio nemico.');
      if (![...ADJ[t]].some(mine)) return toast('Il drago colpisce solo territori confinanti con i tuoi.');
      dragonMode = false; await act('dragon', { to: t }); return;
    }
    if (mine(t)) { if (S.armies[t] < 2) { toast('Servono almeno 2 armate per attaccare da qui.'); clearSel(); } else sel = { src: t, tgt: null }; }
    else if (!enemy(t)) { toast('È un territorio alleato.'); }
    else if (sel.src !== null && ADJ[sel.src].has(t)) sel.tgt = t;
    else {
      const from = [...ADJ[t]].filter(u => mine(u) && S.armies[u] >= 2).sort((a, b) => S.armies[b] - S.armies[a])[0];
      if (from !== undefined) sel = { src: from, tgt: t }; else showInfo(t);
    }
    render(); return;
  }
  if (ph === 'fortify') {
    if (!mine(t)) return showInfo(t);
    if (sel.src !== null && sel.tgt === null && reachable(sel.src).has(t)) sel.tgt = t;
    else if (S.armies[t] < 2) { toast('Qui c\'è solo 1 armata: scegli da dove partire.'); clearSel(); }
    else sel = { src: t, tgt: null };
    render(); return;
  }
}

// ---------- armi speciali ----------
let SHOPDEF = { items: {}, air: 340, naval: 420 };
fetch('/shop.json').then(r => r.json()).then(d => { SHOPDEF = d; }).catch(() => {});
const tdist = (a, b) => Math.hypot(MAP.territories[a].x - MAP.territories[b].x, MAP.territories[a].y - MAP.territories[b].y);
function specialTargets() {
  const out = new Set();
  if (!special || !S.owner) return out;
  if (special === 'event') { if (S.event) S.event.area.forEach(t => S.owner[t] === S.me && S.armies[t] >= 2 && out.add(t)); }
  else if (special === 'golem' || special === 'mago') S.owner.forEach((o, t) => o === S.me && (special !== 'golem' || !S.golems[t]) && out.add(t));
  else if (special === 'dragon') S.owner.forEach((o, t) => { if (enemy(t) && [...ADJ[t]].some(mine) && S.armies[t] >= 2) out.add(t); });
  else if (special === 'thief') S.owner.forEach((o, t) => { if (o !== S.me && S.players[o] && S.players[o].alive && [...ADJ[t]].some(mine)) out.add(t); });
  else if (special === 'air') {
    if (sel.src === null) S.owner.forEach((o, t) => o === S.me && out.add(t));
    else S.owner.forEach((o, t) => { if (enemy(t) && tdist(sel.src, t) <= SHOPDEF.air) out.add(t); });
  } else if (special === 'naval') {
    if (sel.src === null) S.owner.forEach((o, t) => { if (o === S.me && MAP.territories[t].coastal && S.armies[t] >= 2) out.add(t); });
    else S.owner.forEach((o, t) => { if (enemy(t) && MAP.territories[t].coastal && tdist(sel.src, t) <= SHOPDEF.naval) out.add(t); });
  }
  return out;
}
async function onSpecial(t) {
  const ok = specialTargets().has(t);
  if (special === 'thief') {
    if (!ok) return toast('Scegli un territorio nemico confinante con uno dei tuoi.');
    if (allyWith(S.owner[t]) && !confirm(`${pn(S.owner[t])} è tuo alleato: derubarlo rompe il patto. Vuoi tradirlo?`)) return;
    special = null; await act('thief', { to: t }); render(); return;
  }
  if (special === 'event') { if (!ok) return toast('Scegli un tuo territorio colpito con almeno 2 armate.'); special = null; await act('fightEvent', { from: t }); render(); return; }
  if (special === 'golem' || special === 'mago' || special === 'dragon') {
    if (!ok) return toast(special === 'dragon' ? 'Scegli un nemico confinante con almeno 2 armate.' : 'Scegli un tuo territorio.');
    if (special === 'dragon' && allyWith(S.owner[t]) && !confirm(`${pn(S.owner[t])} è tuo alleato: attaccarlo rompe il patto. Vuoi tradirlo?`)) return;
    const kind = special; special = null; dragonMode = false;
    const r = await act(kind, kind === 'dragon' ? { to: t } : { t });
    if (!r.ok) render(); return;
  }
  if (sel.src === null) {
    if (!ok) return toast(special === 'air' ? 'Scegli un tuo territorio da cui decollare.' : 'Serve un tuo territorio costiero con almeno 2 armate.');
    sel.src = t; render();
    const T = MAP.territories[t], r = special === 'air' ? SHOPDEF.air : SHOPDEF.naval;
    zoomToBox(T.x - r, T.y - r, T.x + r, T.y + r);
    return;
  }
  if (mine(t)) { sel.src = t; render(); return; }
  if (!ok) return toast('Fuori gittata o non raggiungibile.');
  if (allyWith(S.owner[t]) && !confirm(`${pn(S.owner[t])} è tuo alleato: attaccarlo rompe il patto. Vuoi tradirlo?`)) return;
  const from = sel.src, kind = special; clearSel();
  if (kind === 'air') await act('air', { from, to: t });
  else await act('attack', { from, to: t, dice: 3, naval: true });
  render();
}

/* =========================================================================
   RENDER
   ========================================================================= */
let lastCursorKey = '';
function sendCursor() {
  if (!myTurn()) return;
  const key = `${sel.src}:${sel.tgt}:${myPh()}:${dragonMode}`;
  if (key === lastCursorKey) return; lastCursorKey = key;
  clearTimeout(sendCursor.h);
  sendCursor.h = setTimeout(() => socket.emit('cursor', { src: sel.src, tgt: sel.tgt, mode: dragonMode ? 'dragon' : myPh() }), 160);
}
function render() {
  if (!S) return;
  sendCursor();
  if (S.phase === 'lobby') return renderLobby();
  if (loadedMap !== (S.mapId || 'eldoria')) { ensureMap(S.mapId); if (!$('#game').classList.contains('on')) show('game'); return; }
  if (!$('#game').classList.contains('on')) { show('game'); hideOverlays(); focusMap(); maybeFirstTutorial(); }
  renderMap(); renderEmblems(); drawGhosts(); renderPlan(); applyPlanIfNeeded(); renderTop(); renderStrip(); renderPanel(); renderDrawer(); renderDefend(); renderOver(); runFx(); specialFx(); battleCamera(); allianceUpdate(); drawEventZone(); eventFx(); thiefFx(); incomeFx(); dangerFx(); renderPause(); runNews(); saveSeen(); if ($('#shop').classList.contains('on')) renderShop();
}
function hideOverlays() { $('#over').classList.remove('on'); $('#defend').classList.remove('on'); }

function renderLobby() {
  show('lobby');
  $('#lcode').textContent = S.code;
  $('#lcount').textContent = `(${S.players.length}/12)`;
  const host = isHost(), st = S.settings;
  $('#lplayers').innerHTML = S.players.map((p, i) => {
    const f = st.factions && FACTIONS[p.faction];
    const teamSel = st.teams ? (host || i === S.me
      ? `<select data-team="${esc(p.id)}">${Array.from({ length: st.teams }, (_, k) => `<option value="${k + 1}" ${p.team === k + 1 ? 'selected' : ''}>Sq. ${k + 1}</option>`).join('')}</select>`
      : `<span class="tag">Sq. ${p.team}</span>`) : '';
    return `<div class="pitem"><svg viewBox="-20 -20 40 40" width="26" height="26"><path d="${shapePath((p.look || {}).shape || 'cerchio', 0, 0, 13)}" fill="${COLORS[p.color]}" stroke="#fffc" stroke-width="1.6"/><text y="5" font-size="13" text-anchor="middle">${esc((p.look || {}).emblem || '')}</text></svg><span class="nm">${esc(p.name)}${i === S.me ? ' <span class="muted">(tu)</span>' : ''}${p.id === S.hostId ? ' 👑' : ''}${f ? ` <span title="${esc(f.name)}">${f.icon}</span>` : ''}${p.connected || p.bot ? '' : ' <span class="muted">· offline</span>'}</span>${teamSel}${host && i !== S.me ? `<button class="ghost" style="padding:5px 9px" data-kick="${esc(p.id)}">✕</button>` : ''}</div>`;
  }).join('');
  document.querySelectorAll('[data-kick]').forEach(b => b.onclick = () => act('kick', { playerId: b.dataset.kick }));
  document.querySelectorAll('[data-team]').forEach(s => s.onchange = () => act('team', { playerId: s.dataset.team, team: +s.value }));
  const taken = new Set(S.players.map(p => p.color)), myc = me()?.color;
  $('#lcolors').innerHTML = Object.entries(COLORS).map(([id, hx]) => `<button data-c="${id}" class="${id === myc ? 'sel' : ''}" style="background:${hx}" ${taken.has(id) && id !== myc ? 'disabled' : ''} aria-label="${CNAMES[id]}"></button>`).join('');
  document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { store.set('eld_color', b.dataset.c); act('color', { color: b.dataset.c }); });
  const n = S.players.length;
  $('#lmaps').innerHTML = MAPLIST.map(m => `<button class="mapcard ${st.map === m.id || (!st.map && m.id === 'eldoria') ? 'sel' : ''}" data-map="${m.id}" ${!host ? 'disabled' : ''}>
      <div class="thumb">${mapThumb(m.id)}</div><b>${esc(m.name)}</b><span>${m.territories} territori · ${m.continents} regni · ${m.players[0]}-${m.players[1]} giocatori${n > m.players[1] ? ' ⚠️ troppi giocatori' : ''}</span><small>${esc(m.desc)}</small></button>`).join('');
  document.querySelectorAll('[data-map]').forEach(b => b.onclick = () => act('settings', { settings: { map: b.dataset.map } }));
  $('#lfacbox').style.display = st.factions ? '' : 'none';
  $('#lfacs').innerHTML = Object.entries(FACTIONS).map(([id, f]) => `<button class="fac ${me()?.faction === id ? 'sel' : ''}" data-f="${id}"><b>${f.icon} ${esc(f.name)}</b><span>${esc(f.desc)}</span></button>`).join('');
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => act('faction', { faction: b.dataset.f }));
  $('#sMode').value = st.mode; $('#sPlace').value = st.placement; $('#sTimer').value = String(st.turnSeconds); $('#sTeams').value = String(st.teams);
  $('#sDef').checked = st.defenderDice; $('#sEsc').checked = st.escalating; $('#sLong').checked = st.longFortify; $('#sFac').checked = st.factions; $('#sSim').checked = !!st.simReinforce; $('#sShop').checked = st.shop !== false; $('#sEvents').checked = st.events !== false; $('#sIncome').checked = st.income !== false; $('#sStart').value = st.startArmies || 'abbondanti'; $('#sBet').value = String(st.betSeconds ?? 30); $('#sPeace').value = st.peace || '3-3'; $('#sTeamTurns').checked = st.teamTurns !== false; $('#lteamturns').style.display = st.teams ? '' : 'none';
  $('#sMode').disabled = !host || !!st.teams;
  ['#sPlace', '#sTimer', '#sTeams', '#sDef', '#sEsc', '#sLong', '#sFac', '#sSim', '#sTeamTurns', '#sShop', '#sBet', '#sEvents', '#sPeace', '#sIncome', '#sStart'].forEach(s => $(s).disabled = !host);
  $('#btnStart').style.display = host ? '' : 'none'; $('#btnBot').style.display = host && S.players.length < 12 ? '' : 'none';
  $('#btnStart').disabled = S.players.length < 2;
  $('#lwait').textContent = host
    ? (S.players.length < 2 ? 'Servono almeno 2 giocatori: invita gli amici o aggiungi dei bot.' : (S.players.length === 2 && !st.teams ? 'Con 2 giocatori si gioca a "Conquista del mondo".' : (st.teams ? 'In squadra si vince conquistando tutta Eldoria insieme.' : '')))
    : 'In attesa che l\'host avvii la partita…';
  renderChatInto($('#lchat'), 30);
}
$('#sMode').onchange = e => act('settings', { settings: { mode: e.target.value } });
$('#sPlace').onchange = e => act('settings', { settings: { placement: e.target.value } });
$('#sTimer').onchange = e => act('settings', { settings: { turnSeconds: +e.target.value } });
$('#sTeams').onchange = e => act('settings', { settings: { teams: +e.target.value } });
$('#sDef').onchange = e => act('settings', { settings: { defenderDice: e.target.checked } });
$('#sEsc').onchange = e => act('settings', { settings: { escalating: e.target.checked } });
$('#sLong').onchange = e => act('settings', { settings: { longFortify: e.target.checked } });
$('#sFac').onchange = e => act('settings', { settings: { factions: e.target.checked } });
$('#sIncome').onchange = e => act('settings', { settings: { income: e.target.checked } });
$('#sStart').onchange = e => act('settings', { settings: { startArmies: e.target.value } });
$('#sEvents').onchange = e => act('settings', { settings: { events: e.target.checked } });
$('#sShop').onchange = e => act('settings', { settings: { shop: e.target.checked } });
$('#sPeace').onchange = e => act('settings', { settings: { peace: e.target.value } });
$('#sBet').onchange = e => act('settings', { settings: { betSeconds: +e.target.value } });
$('#sSim').onchange = e => act('settings', { settings: { simReinforce: e.target.checked } });
$('#sTeamTurns').onchange = e => act('settings', { settings: { teamTurns: e.target.checked } });
$('#btnStart').onclick = () => act('start');
$('#btnBot').onclick = () => act('addBot');
$('#btnArmLobby').onclick = openArmory;
$('#btnLeave').onclick = async () => { await act('leaveLobby'); store.set('eld_sess', null); location.href = location.pathname; };
$('#btnShare').onclick = async () => {
  const url = location.origin + location.pathname + '?r=' + S.code;
  const text = `Unisciti alla mia partita di Conquista di Eldoria! Codice: ${S.code}`;
  if (navigator.share) { try { await navigator.share({ title: 'Conquista di Eldoria', text, url }); } catch {} }
  else { try { await navigator.clipboard.writeText(url); toast('Link copiato!'); } catch { toast(url, 6000); } }
};
$('#lchatsend').onclick = () => sendChat($('#lchatin'));
$('#lchatin').onkeydown = e => { if (e.key === 'Enter') sendChat($('#lchatin')); };

function renderMap() {
  const highlight = new Set(), dim = (myPh() === 'attack' || myPh() === 'fortify') && myTurn() && sel.src !== null;
  if (myTurn() && sel.src !== null) {
    if (myPh() === 'attack') ADJ[sel.src].forEach(u => enemy(u) && highlight.add(u));
    if (myPh() === 'fortify') reachable(sel.src).forEach(u => highlight.add(u));
  }
  const specT = specialTargets(); specT.forEach(t => highlight.add(t));
  const rg = $('#range');
  if (rg) rg.innerHTML = (special === 'air' || special === 'naval') && sel.src !== null ? (() => { const T = MAP.territories[sel.src]; const r = special === 'air' ? SHOPDEF.air : SHOPDEF.naval; return `<circle cx="${T.x}" cy="${T.y}" r="${r}" fill="${special === 'air' ? '#ffd54f' : '#4fc3f7'}" fill-opacity=".08" stroke="${special === 'air' ? '#ffd54f' : '#4fc3f7'}" stroke-width="3" stroke-dasharray="10 8"/><text x="${T.x}" y="${T.y - r + 26}" text-anchor="middle" font-size="22">${special === 'air' ? '🦅' : '⛵'}</text>`; })() : '';
  const gl = $('#golems');
  if (gl) gl.innerHTML = Object.keys(S.golems || {}).map(t => { const T = MAP.territories[t]; return `<text x="${T.x - 22}" y="${T.y - 8}" font-size="16" text-anchor="middle">🗿</text>`; }).join('');
  MAP.territories.forEach(t => {
    const o = S.owner[t.id], p = S.players[o], col = p ? COLORS[p.color] : '#888';
    const el = document.getElementById('t' + t.id);
    if (el.getAttribute('fill') !== col) el.setAttribute('fill', col);
    el.classList.toggle('src', sel.src === t.id && myTurn());
    el.classList.toggle('tgt', sel.tgt === t.id && myTurn());
    el.classList.toggle('hint', highlight.has(t.id) && (sel.tgt === null || !!special));
    el.classList.toggle('dim', (dim || !!special) && (myTurn() || S.phase === 'muster') && sel.src !== t.id && !highlight.has(t.id));
    el.classList.toggle('ally', (!!S.settings.teams && o !== S.me && allyOf(o, S.me)) || (o !== S.me && !!allyWith(o)));
    const b = document.getElementById('b' + t.id);
    const c = b.querySelector('.tok'), tx = b.querySelector('text');
    const n = S.armies[t.id];
    const lk = lookOf(o), rr = n >= 100 ? 17 : n >= 10 ? 15 : 13, key = lk.shape + rr;
    if (c.dataset.k !== key) { c.dataset.k = key; c.setAttribute('d', shapePath(lk.shape, t.x, t.y, rr)); }
    c.setAttribute('fill', col);
    const pt = document.getElementById('pt' + t.id);
    const pf = lk.pattern && lk.pattern !== 'nessuno' ? `url(#pat-${lk.pattern}-${lum(col) > 0.6 ? 'd' : 'l'})` : 'none';
    if (pt && pt.getAttribute('fill') !== pf) pt.setAttribute('fill', pf);
    c.setAttribute('stroke', textOn(col) === '#111' ? '#000b' : '#fffd');
    tx.setAttribute('fill', textOn(col));
    if (tx.textContent !== String(n)) { tx.textContent = n; flashTerr(t.id); }
  });
}

function activeNames() { return (S.active || []).filter(k => S.tp[k] && S.tp[k].phase !== 'done').map(k => S.players[k]); }
function renderEmblems() {
  const g = $('#emblems'); if (!g || !S.owner) return;
  let h = '';
  S.players.forEach((p, i) => {
    if (!p.alive || !p.look || !p.look.emblem) return;
    let best = -1; S.owner.forEach((o, t) => { if (o === i && (best < 0 || S.armies[t] > S.armies[best])) best = t; });
    if (best < 0) return; const T = MAP.territories[best];
    h += `<text x="${T.x + 15}" y="${T.y - 13}" font-size="15" text-anchor="middle" style="paint-order:stroke" stroke="#0008" stroke-width="2">${esc(p.look.emblem)}</text>`;
  });
  if (g._h !== h) { g._h = h; g.innerHTML = h; }
}
function renderTop() {
  const act0 = activeNames();
  const cp = S.phase === 'turn' ? (act0[0] || S.players[S.current]) : S.players[S.current];
  $('#tdot').style.background = cp ? COLORS[cp.color] : '#888';
  let who = '', ph = PHASES[S.phase] || '';
  const myPa = (S.battles || []).find(a => a.defender === S.me);
  if (S.phase === 'setup' && S.settings.placement === 'simultaneo') { who = 'Tutti schierano'; ph = `Pronti: ${S.players.filter(p => p.ready).length}/${S.players.length}`; }
  else if (S.phase === 'setup') { who = S.current === S.me ? 'Tocca a te schierare!' : `Schiera ${cp?.name}`; }
  else if (S.phase === 'muster') { const m = Object.values(S.muster || {}); who = S.muster?.[S.me] && !S.muster[S.me].ready ? 'Schiera i rinforzi!' : 'Rinforzi: tutti insieme'; ph = `Giro ${S.turnNo} · pronti ${m.filter(x => x.ready).length}/${m.length}`; }
  else if (S.phase === 'over') who = '🏆 ' + (S.winnerTeam ? `Squadra ${S.winnerTeam}` : (S.players[S.winner]?.name || ''));
  else if (myPa) who = '🚨 Sei sotto attacco!';
  else if (S.teamSim) {
    const team = cp ? cp.team : 0;
    who = (S.players[S.me]?.team === team ? 'Tocca alla tua squadra!' : `Turno Squadra ${team}`);
    ph = act0.map(p => p.name).join(', ') + ` · giro ${S.turnNo}`;
  } else {
    who = (myTurn() ? 'Tocca a te!' : `Turno di ${cp?.name}`) + (cp && (cp.bot || cp.autopilot) ? ' 🤖' : '');
    const st = cp && S.tp[S.players.indexOf(cp)];
    ph = (st ? PHASES[st.phase] || '' : '') + ` · giro ${S.turnNo}`;
  }
  $('#twho').textContent = who; $('#tph').textContent = ph;
  const nc = (S.myCards || []).length; $('#ncards').style.display = nc ? '' : 'none'; $('#ncards').textContent = nc;
  $('#btnShop').style.display = S.settings.shop ? '' : 'none'; $('#ngold').textContent = me()?.gold ?? '';
}
setInterval(() => {
  const db = $('#defbar');
  if (db && S) { const age = Date.now() - (+db.dataset.at + (S._recv - S.serverNow)); db.style.width = Math.max(0, 100 - age / 150) + '%'; }
  if (!S || S.timeLeft === null || S.timeLeft === undefined) { $('#timer').textContent = ''; return; }
  const left = Math.max(0, S.timeLeft - (Date.now() - S._recv)), s = Math.ceil(left / 1000);
  $('#timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('#timer').style.color = s <= 15 ? '#ff6b6b' : '';

}, 200);

function qtySeg(opts) { return `<div class="seg">${opts.map(([v, l]) => `<button data-q="${v}" class="${String(qty) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`; }

function countdownSpan(closesAt) { return `<b data-close="${closesAt}"></b>`; }
function specialsHtml() {
  if (!S.settings.shop && !(me().dragons)) return '';
  const m = me(), it = m.items || {}, ph = myPh();
  const st = MY();
  const b = [];
  if (ph === 'attack') {
    const air = (it.grifoni || 0) - ((st && st.airUsed) || 0);
    if (air > 0) b.push(`<button class="spec" data-sp="air">🦅 Aereo <small>${air}</small></button>`);
    if (it.galeone) b.push(`<button class="spec" data-sp="naval">⛵ Sbarco <small>${it.galeone}</small></button>`);
    if (m.dragons) b.push(`<button class="spec fire" data-sp="dragon">🐉 Drago <small>${m.dragons}</small></button>`);
  }
  if (['reinforce', 'attack', 'fortify', 'muster'].includes(ph)) {
    if (it.golem) b.push(`<button class="spec" data-sp="golem">🗿 Golem <small>${it.golem}</small></button>`);
    if (it.mago) b.push(`<button class="spec" data-sp="mago">🧙 Mago <small>${it.mago}</small></button>`);
    if (it.ladro && ph !== 'muster' && !(st && st.thiefUsed)) b.push(`<button class="spec" data-sp="thief">🦹 Ladro <small>${it.ladro}</small></button>`);
  }
  if (S.settings.shop) b.push(`<button class="spec ghost" id="openshop">🏪 Bottega <small>💰${m.gold}</small></button>`);
  return b.length ? `<div class="specbar">${b.join('')}</div>` : '';
}
const SPEC_HELP = {
  event: () => '⚔️ Tocca un tuo territorio colpito dall\'evento (almeno 2 armate) per combattere.',
  air: s => s === null ? '🦅 Scegli da quale tuo territorio decollano i grifoni.' : '🦅 Ora tocca un nemico entro la gittata (cerchio): 3 dadi, ogni 4+ distrugge un\'armata.',
  naval: s => s === null ? '⛵ Scegli il porto di partenza: un tuo territorio costiero con almeno 2 armate.' : '⛵ Ora tocca una costa nemica entro la gittata: parte lo sbarco (+1 al dado più alto).',
  dragon: () => '🐉 Tocca un territorio nemico confinante: il drago brucerà metà delle sue armate (max 5).',
  golem: () => '🗿 Tocca un tuo territorio: il golem lo difenderà (+1 al dado più alto in difesa).',
  mago: () => '🧙 Tocca un tuo territorio: il mago evoca 4 armate.',
  thief: () => '🦹 Tocca un territorio nemico confinante: il ladro ruba oro e una proprietà (a volte anche il territorio, se ha 1 armata).',
};
function battleHtml() {
  const bts = S.battles || [];
  const mineB = bts.find(b => b.attacker === S.me);
  if (mineB) {
    const A = S.armies[mineB.from], D = S.armies[mineB.to];
    const head = `<div class="msg">${mineB.naval ? '⛵' : '⚔️'} <b>${esc(tname(mineB.from))}</b> (${A}) → <b>${esc(tname(mineB.to))}</b> (${D})${mineB.blitz ? ' · fino in fondo' : ` · ${mineB.dice} ${mineB.dice === 1 ? 'dado' : 'dadi'}`}</div>`;
    if (mineB.stage === 'betting') {
      const tot = mineB.watchers.length, rd = mineB.ready.filter(k => mineB.watchers.includes(k)).length;
      return head + `<div class="battle"><div>⏳ ${mineB.watchers.length ? 'Gli altri stanno scommettendo' : 'Il difensore sceglie i dadi'}… ${countdownSpan(mineB.closesAt)}s${tot ? ` · pronti ${rd}/${tot}` : ''}</div><div class="bar"><i data-bar="${mineB.closesAt}" data-len="${mineB.closesAt - mineB.at}"></i></div><div class="btns"><button class="ghost" id="cancelBattle">Annulla attacco</button></div></div>`;
    }
    return head + `<button class="rollbtn" id="roll"><span class="d3">🎲🎲🎲</span><span>TOCCA PER LANCIARE</span><small>oppure scuoti il telefono</small></button>`;
  }
  // battaglie degli altri
  const bt = bts.filter(b => b.attacker !== S.me).sort((a, b) => b.at - a.at)[0];
  if (!bt) return '';
  const att = S.players[bt.attacker], def = S.players[bt.defender];
  const amDef = bt.defender === S.me;
  let h = `<div class="battle ${amDef ? 'underattack' : ''}"><div>${amDef ? '🚨 <b>Sei sotto attacco!</b> ' : ''}<span class="dot" style="width:11px;height:11px;background:${COLORS[att.color]}"></span> <b>${esc(emb(att) + att.name)}</b> ${bt.naval ? 'sbarca su' : 'attacca'} <b>${esc(tname(bt.to))}</b> <span class="muted">(${S.armies[bt.from]} contro ${S.armies[bt.to]}, di ${esc(def.name)})</span></div>`;
  if (bt.stage === 'roll') return h + `<div>🎲 ${esc(att.name)} sta per lanciare i dadi…</div></div>`;
  h += `<div class="bar"><i data-bar="${bt.closesAt}" data-len="${bt.closesAt - bt.at}"></i></div>`;
  if (amDef && bt.needDef && bt.defDice === null) {
    const maxD = Math.min(3, S.armies[bt.to]);
    h += `<div>🛡️ Con quanti dadi ti difendi? ${countdownSpan(bt.closesAt)}s</div><div class="btns">${[1, 2, 3].map(d => `<button data-def="${d}" class="${d === maxD ? 'primary' : ''}" ${d > maxD ? 'disabled' : ''}>🎲 ${d}</button>`).join('')}</div>`;
  } else if (amDef && bt.needDef) h += `<div class="muted">🛡️ Ti difendi con ${bt.defDice} ${bt.defDice === 1 ? 'dado' : 'dadi'}.</div>`;
  const myBet = (S.bets || []).find(x => x.battle === bt.id && x.bettor === S.me);
  if (bt.watchers.includes(S.me) && bt.odds) {
    if (myBet) h += `<div>🔮 Hai puntato <b>${myBet.stake}</b> sul <b>${myBet.yes ? 'Sì' : 'No'}</b> (x${myBet.mult}). Si combatte tra ${countdownSpan(bt.closesAt)}s.</div>`;
    else if (bt.ready.includes(S.me)) h += `<div class="muted">Hai passato. Si combatte tra ${countdownSpan(bt.closesAt)}s.</div>`;
    else {
      const gold = me().gold;
      h += `<div>🔮 Conquisterà ${esc(tname(bt.to))} in questo turno? ${countdownSpan(bt.closesAt)}s · 💰 ${gold}</div>
        <div class="row" style="align-items:center"><div class="seg" style="flex:1">${[10, 25, 50].map(v => `<button data-stake="${v}" class="${betStake === v ? 'on' : ''}" ${gold < v ? 'disabled' : ''}>${v}</button>`).join('')}</div></div>
        <div class="btns"><button class="primary" data-bet="1" data-bt="${bt.id}" ${gold >= betStake ? '' : 'disabled'}>Sì · x${bt.odds.yes}</button><button class="danger" data-bet="0" data-bt="${bt.id}" ${gold >= betStake ? '' : 'disabled'}>No · x${bt.odds.no}</button><button class="ghost" data-pass="${bt.id}" style="flex:0 0 76px;min-width:0">Passo</button></div>`;
    }
  } else h += `<div class="muted">Si combatte tra ${countdownSpan(bt.closesAt)}s.</div>`;
  return h + '</div>';
}
function autoBtn() { return `<button id="autoplace">🤖 Schiera in automatico</button>`; }

function renderPanel() {
  const P = $('#panel'); let h = '';
  const m = me();
  const sp = special && SPEC_HELP[special] ? `<div class="msg">${SPEC_HELP[special](sel.src)}</div><div class="btns"><button class="ghost" id="cancel">Annulla</button></div>` : '';
  if (S.phase === 'over') h = `<div class="msg">Partita terminata.</div><div class="btns"><button id="reopen">🏆 Risultati</button></div>`;
  else if (S.phase === 'setup') {
    if (S.settings.placement === 'simultaneo') {
      h = m.ready ? `<div class="msg">✅ Pronto! In attesa degli altri giocatori…</div>` :
        `<div class="msg">Tocca i tuoi territori per schierare. Ti restano <b>${m.pending}</b> armate.</div>${qtySeg([[1, '+1'], [3, '+3'], [5, '+5'], ['all', 'Tutte']])}
         <div class="btns">${m.pending ? autoBtn() : ''}<button id="undo" class="ghost">↩ Annulla</button><button class="primary" id="confirm" ${m.pending ? 'disabled' : ''}>Conferma</button></div>`;
    } else if (S.current === S.me) h = `<div class="msg">Schiera <b>${S.setupCap}</b> armat${S.setupCap === 1 ? 'a' : 'e'} sui tuoi territori (in totale te ne restano ${m.pending}).</div>${qtySeg([[1, '+1'], [3, '+3']])}<div class="btns">${autoBtn()}</div>`;
    else h = `<div class="msg">${esc(S.players[S.current].name)} sta schierando… Ti restano ${m.pending} armate.</div>`;
  } else if (!m.alive) h = `<div class="msg">☠ Sei stato eliminato. Puoi guardare, chiacchierare e scommettere.</div>` + battleHtml();
  else if (special) h = sp;
  else if (S.phase === 'muster') {
    const mm = S.muster && S.muster[S.me];
    const all = Object.values(S.muster || {});
    if (!mm) h = `<div class="msg">Gli altri stanno schierando i rinforzi…</div>`;
    else if (mm.ready) h = `<div class="msg">✅ Rinforzi schierati. Pronti ${all.filter(x => x.ready).length}/${all.length}: si parte appena hanno finito tutti.</div>`;
    else {
      const ri = mm.info || {};
      h = `<div class="msg">⚡ Rinforzi simultanei: schiera <b>${mm.pending}</b> armate. <span class="muted">(${ri.territories} territori${ri.continents?.length ? ' + bonus regni' : ''})</span></div>${qtySeg([[1, '+1'], [3, '+3'], [5, '+5'], ['all', 'Tutte']])}
        <div class="btns">${autoBtn()}${(S.myCards || []).length >= 3 ? '<button id="opencards">🃏 Tris</button>' : ''}</div>${specialsHtml()}`;
    }
  }
  else if (myPh() === 'battle') h = battleHtml();
  else if (!myTurn()) {
    const act0 = activeNames();
    const done = (S.active || []).length && MY() && MY().phase === 'done';
    const names = act0.map(p => `<b style="color:${COLORS[p.color]}">${esc(p.name)}</b>${p.bot || p.autopilot ? ' 🤖' : ''}`).join(', ');
    const bh = battleHtml();
    h = bh || `<div class="msg">${done ? '✅ Hai finito il turno. ' : ''}${act0.length > 1 ? 'Stanno giocando' : 'Sta giocando'} ${names || '…'}.</div>`;
    if (!bh) {
      const est = estReinforce(), used = Object.values(plan).reduce((a, b) => a + b, 0);
      h += planMode
        ? `<div class="betbox"><div>📝 <b>Prepara i rinforzi</b>: tocca i tuoi territori. Pianificate <b>${used}/${est}</b> (stima, carte escluse). Verranno schierate appena tocca a te.</div>${qtySeg([[1, '+1'], [3, '+3'], ['all', 'Tutte']])}<div class="btns"><button class="ghost" id="planClear">Svuota</button><button class="primary" id="planDone">Fatto ✓</button></div></div>`
        : `<div class="btns"><button id="planStart">📝 Prepara i rinforzi${used ? ` (${used}/${est})` : ` (≈${est})`}</button>${S.settings.shop ? `<button class="ghost" id="openshop" style="flex:0 0 auto">🏪 💰${m.gold}</button>` : ''}</div>`;
    }
  } else if (myPh() === 'reinforce') {
    const ri = MY().reinforceInfo || {};
    h = `<div class="msg">Hai <b>${MY().reinforce}</b> armate da schierare. <span class="muted">(${ri.territories} territori${ri.continents?.length ? ' + bonus regni' : ''}${m.faction === 'umani' && S.settings.factions ? ' + 2 Umani' : ''}${ri.pact ? ` + ${ri.pact} patto` : ''}${ri.infamy ? ` − ${ri.infamy} infamia` : ''})</span></div>${qtySeg([[1, '+1'], [3, '+3'], [5, '+5'], ['all', 'Tutte']])}
      <div class="btns">${autoBtn()}${(S.myCards || []).length >= 3 ? '<button id="opencards">🃏 Tris</button>' : ''}</div>${specialsHtml()}`;
  } else if (myPh() === 'attack') {
    if (sel.src !== null && sel.tgt !== null) {
      const maxD = Math.min(3, S.armies[sel.src] - 1);
      if (diceSel > maxD) diceSel = Math.max(1, maxD);
      const traitor = allyWith(S.owner[sel.tgt]);
      h = `<div class="msg"><b>${esc(tname(sel.src))}</b> (${S.armies[sel.src]}) ⚔️ <b>${esc(tname(sel.tgt))}</b> (${S.armies[sel.tgt]})</div>${traitor ? `<div class="battle underattack">🗡️ <b>${esc(pn(S.owner[sel.tgt]))} è tuo alleato.</b> Se attacchi rompi il patto: ${esc((PACTS[traitor.type] || {}).betray || '')}</div>` : ''}
        <div class="seg">${[1, 2, 3].map(d => `<button data-d="${d}" class="${diceSel === d ? 'on' : ''}" ${d > maxD ? 'disabled' : ''}>${d} ${d === 1 ? 'dado' : 'dadi'}</button>`).join('')}</div>
        <div class="btns"><button class="primary" id="atk" ${maxD < 1 ? 'disabled' : ''}>${traitor ? '🗡️ Tradisci' : '⚔️ Attacca'}</button><button class="danger" id="blitz" ${maxD < 1 ? 'disabled' : ''}>⚡ Fino in fondo</button><button class="ghost" id="cancel" style="flex:0 0 52px;min-width:0">✕</button></div>`;
    } else {
      h = `<div class="msg">${sel.src !== null ? 'Ora tocca un nemico confinante.' : 'Tocca un tuo territorio (2+ armate) e poi un nemico confinante, oppure tocca direttamente il nemico.'}</div>
        ${specialsHtml()}<div class="btns"><button id="endatk">Fine attacchi →</button><button id="endturn" class="ghost">Termina turno</button></div>`;
      const ob = battleHtml(); if (ob) h = ob + h;
    }
  } else if (myPh() === 'conquer') {
    const c = MY().conquer;
    h = `<div class="msg">🏴 Hai conquistato <b>${esc(tname(c.to))}</b>! Quante armate ci porti?</div>
      <div class="row" style="align-items:center"><input type="range" id="mv" min="${c.min}" max="${c.max}" value="${c.max}" style="flex:1"><b id="mvn" style="min-width:30px;text-align:center">${c.max}</b></div>
      <div class="btns"><button id="mvmin" class="ghost">Minimo (${c.min})</button><button class="primary" id="mvok">Conferma</button></div>`;
  } else if (myPh() === 'fortify') {
    if (sel.src !== null && sel.tgt !== null) {
      const mx = S.armies[sel.src] - 1;
      h = `<div class="msg">Sposta da <b>${esc(tname(sel.src))}</b> a <b>${esc(tname(sel.tgt))}</b></div>
        <div class="row" style="align-items:center"><input type="range" id="mv" min="1" max="${mx}" value="${mx}" style="flex:1"><b id="mvn" style="min-width:30px;text-align:center">${mx}</b></div>
        <div class="btns"><button class="primary" id="fok">Sposta e termina il turno</button><button class="ghost" id="cancel" style="flex:0 0 52px;min-width:0">✕</button></div>`;
    } else h = `<div class="msg">Spostamento (facoltativo, uno solo): tocca un tuo territorio e poi ${S.settings.longFortify || m.faction === 'elfi' ? 'uno tuo collegato' : 'uno tuo confinante'}.</div>${specialsHtml()}<div class="btns"><button class="primary" id="endturn">Termina il turno</button></div>`;
  }
  if (S.event && ['turn', 'muster'].includes(S.phase) && !special && myPh() !== 'battle') h = eventHtml() + h;
  const off = S.phase === 'turn' ? activeNames().filter(p => !p.bot && !p.autopilot && !p.connected) : [];
  if (isHost() && off.length)
    h += `<div class="btns"><button class="ghost" id="skip">🤖 Fai giocare il bot al posto di ${off.map(p => esc(p.name)).join(', ')} (offline)</button></div>`;
  // ridisegna solo se qualcosa è cambiato: così i pulsanti non "scappano" sotto il dito
  if (P._html === h) return;
  P._html = h; P.innerHTML = h; tickCountdowns();
  P.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { qty = b.dataset.q === 'all' ? 'all' : +b.dataset.q; renderPanel(); });
  P.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { diceSel = +b.dataset.d; renderPanel(); });
  P.querySelectorAll('[data-stake]').forEach(b => b.onclick = () => { betStake = +b.dataset.stake; renderPanel(); });
  P.querySelectorAll('[data-bet]').forEach(b => b.onclick = async () => {
    const r = await act('bet', { battle: +b.dataset.bt, yes: b.dataset.bet === '1', stake: betStake });
    if (r.ok) { toast(`🔮 Puntata registrata: ${betStake} oro (x${r.mult})`); Audio.play('chat'); }
  });
  P.querySelectorAll('[data-pass]').forEach(b => b.onclick = () => act('passBet', { battle: +b.dataset.pass }));
  P.querySelectorAll('[data-def]').forEach(b => b.onclick = () => act('defend', { n: +b.dataset.def }));
  P.querySelectorAll('[data-sp]').forEach(b => b.onclick = () => { special = b.dataset.sp; dragonMode = special === 'dragon'; sel = { src: null, tgt: null }; render(); });
  const on = (id, f) => { const e = P.querySelector('#' + id); if (e) e.onclick = f; };
  on('confirm', () => act('confirmSetup'));
  on('undo', () => { const k = lastPlaced.pop(); if (k !== undefined) act('unplaceSetup', { t: k }); else toast('Niente da annullare.'); });
  on('autoplace', async () => { const r = await act('autoPlace'); if (r.ok) { Audio.play('place'); toast('🤖 Armate schierate sui confini più minacciati'); } });
  on('opencards', () => openDrawer('cards'));
  on('openshop', openShop);
  on('atk', () => act('attack', { from: sel.src, to: sel.tgt, dice: diceSel }));
  on('blitz', () => act('attack', { from: sel.src, to: sel.tgt, blitz: true }));
  on('cancel', () => { clearSel(); special = null; render(); });
  on('cancelBattle', () => act('cancelBattle'));
  on('evfight', () => act('fightEvent', { from: +P.querySelector('#evfight').dataset.from }));
  on('evpick', () => { special = 'event'; sel = { src: null, tgt: null }; render(); toast('Tocca un tuo territorio colpito'); });
  on('roll', doRoll);
  on('endatk', () => { clearSel(); act('endAttack'); });
  on('endturn', () => { clearSel(); act('endTurn'); });
  on('skip', () => act('skip'));
  on('planStart', () => { planMode = true; renderPanel(); toast('📝 Tocca i tuoi territori per pianificare'); });
  on('planDone', () => { planMode = false; renderPanel(); });
  on('planClear', () => { plan = {}; savePlan(); renderPlan(); renderPanel(); });
  on('reopen', () => { $('#over').dataset.shown = ''; renderOver(); });
  const mv = P.querySelector('#mv'); if (mv) mv.oninput = () => P.querySelector('#mvn').textContent = mv.value;
  on('mvok', () => act('moveIn', { n: +mv.value }));
  on('mvmin', () => act('moveIn', { n: MY().conquer.min }));
  on('fok', () => { const a = sel.src, b = sel.tgt; clearSel(); act('fortify', { from: a, to: b, n: +mv.value }); });
}

// lancio dei dadi: tocco o scossone del telefono
let rolling = false;
async function doRoll() {
  if (rolling) return; rolling = true;
  const btn = $('#roll'); if (btn) btn.classList.add('shaking');
  Audio.play('dice'); vib([30, 30, 30]);
  await new Promise(r => setTimeout(r, 450));
  await act('roll');
  rolling = false;
}
let lastShake = 0;
addEventListener('devicemotion', e => {
  const a = e.accelerationIncludingGravity; if (!a || !$('#roll')) return;
  const f = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
  if (f > 24 && Date.now() - lastShake > 1500) { lastShake = Date.now(); doRoll(); }
});
function tickCountdowns() {
  if (!S) return;
  const off = S._recv - S.serverNow;
  document.querySelectorAll('[data-close]').forEach(e => { e.textContent = Math.max(0, Math.ceil((+e.dataset.close + off - Date.now()) / 1000)); });
  document.querySelectorAll('[data-bar]').forEach(e => { const left = +e.dataset.bar + off - Date.now(); e.style.width = Math.max(0, Math.min(100, left / (+e.dataset.len || 1) * 100)) + '%'; });
}
setInterval(tickCountdowns, 200);

/* ---------- difesa ---------- */
function renderDefend() { $('#defend').classList.remove('on'); }

/* ---------- fine partita ---------- */
function renderOver() {
  const o = $('#over');
  if (S.phase !== 'over') { o.classList.remove('on'); return; }
  if (o.dataset.shown === String(S.version)) return;
  const w = S.players[S.winner], won = S.peace ? S.peace.includes(S.me) : S.winnerTeam ? me().team === S.winnerTeam : S.winner === S.me;
  $('#overbox').innerHTML = `<div class="trophy">${won ? '🏆' : '⚔️'}</div><h2 style="text-align:center">${S.peace ? `🕊️ Pace in Eldoria! Vincono ${S.peace.map(k => esc(pn(k))).join(', ')}` : S.winnerTeam ? `Vince la Squadra ${S.winnerTeam}!` : `${esc(w?.name)} conquista Eldoria!`}</h2>
    <div class="muted" style="text-align:center">${won ? 'Gloria eterna a te!' : 'Sarà per la prossima battaglia.'} Obiettivi svelati:</div>
    ${S.final ? `<div class="box"><b>🏁 Classifica finale</b><table>${S.final.players.map((r, k) => `<tr><td>${['🥇', '🥈', '🥉'][k] || (k + 1) + '.'}</td><td>${esc(r.name)}</td><td>${r.terr} terr.</td><td>${r.armies} arm.</td></tr>`).join('')}</table></div>` : ''}
    <table>${S.players.map((p, i) => `<tr><td><span class="dot" style="background:${COLORS[p.color]}"></span></td><td><b>${esc(p.name)}</b>${S.settings.teams ? ` <span class="tag">Sq. ${p.team}</span>` : ''}<br><span class="muted">${esc(S.objectives?.[i] || '')}</span></td><td>${p.territories}</td></tr>`).join('')}</table>
    ${(() => { const o = S.players.slice().sort((a, b) => (b.gold || 0) - (a.gold || 0))[0]; return o && o.gold > 100 ? `<div class="box" style="text-align:center">🔮 Miglior oracolo: <b>${esc(o.name)}</b> con ${o.gold} oro</div>` : ''; })()}
    <div class="muted" style="text-align:center">👑 Le corone guadagnate arrivano nel tuo profilo: spendile in Armeria.</div>
    <div class="btns"><button id="overArm">🛡️ Armeria</button>${isHost() ? '<button class="primary" id="rematch">⚔️ Rivincita</button>' : ''}<button id="seeMap">Guarda la mappa</button></div>`;
  o.classList.add('on'); o.dataset.shown = S.version;
  Audio.play(won ? 'fanfare' : 'lose'); if (S.peace) { Audio.play('trumpet'); Narrator.say(pickL(NARR.peace), { banner: false, prio: 3 }); }
  $('#seeMap').onclick = () => o.classList.remove('on');
  $('#overArm').onclick = openArmory;
  const rm = $('#rematch'); if (rm) rm.onclick = () => act('rematch');
}

/* =========================================================================
   EFFETTI: dadi, conquiste, spostamenti, draghi
   ========================================================================= */
function svgEl(tag, attrs, parent = $('#fx')) { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.appendChild(e); return e; }
function burst(t, color, big = false) {
  const T = MAP.territories[t];
  for (let k = 0; k < (big ? 3 : 2); k++) {
    const c = svgEl('circle', { cx: T.x, cy: T.y, r: 10, fill: 'none', stroke: color, 'stroke-width': 4 });
    c.animate([{ r: 10, opacity: 1 }, { r: big ? 90 : 60, opacity: 0 }], { duration: 750, delay: k * 140, easing: 'ease-out', fill: 'forwards' }).onfinish = () => c.remove();
  }
}
function floatText(t, text, color = '#fff', dy = -30) {
  const T = MAP.territories[t];
  const e = svgEl('text', { x: T.x, y: T.y - 16, 'text-anchor': 'middle', 'font-size': 22, 'font-weight': 800, fill: color, stroke: '#000', 'stroke-width': 3, 'paint-order': 'stroke' });
  e.textContent = text;
  e.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: `translateY(${dy}px)`, opacity: 0 }], { duration: 1300, easing: 'ease-out', fill: 'forwards' }).onfinish = () => e.remove();
}
function moveToken(from, to, n, color) {
  const A = MAP.territories[from], B = MAP.territories[to];
  const g = svgEl('g', {});
  svgEl('line', { x1: A.x, y1: A.y, x2: B.x, y2: B.y, stroke: '#fff', 'stroke-width': 3, 'stroke-dasharray': '4 5', opacity: .8 }, g);
  const c = svgEl('circle', { cx: A.x, cy: A.y, r: 11, fill: color, stroke: '#fff', 'stroke-width': 2 }, g);
  const tx = svgEl('text', { x: A.x, y: A.y + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 800, fill: textOn(color) }, g); tx.textContent = '+' + n;
  const t0 = performance.now(), D = 700;
  const stepF = now => {
    const k = Math.min(1, (now - t0) / D), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const x = A.x + (B.x - A.x) * e, y = A.y + (B.y - A.y) * e - Math.sin(k * Math.PI) * 30;
    c.setAttribute('cx', x); c.setAttribute('cy', y); tx.setAttribute('x', x); tx.setAttribute('y', y + 4);
    if (k < 1) requestAnimationFrame(stepF); else g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => g.remove();
  };
  requestAnimationFrame(stepF);
}
function dragonFx(t, kill) {
  const T = MAP.territories[t];
  const e = svgEl('text', { x: T.x, y: T.y, 'text-anchor': 'middle', 'font-size': 60 }); e.textContent = '🐉';
  e.animate([{ transform: 'translate(-220px,-160px) scale(.5)', opacity: 0 }, { transform: 'translate(0,-20px) scale(1.2)', opacity: 1, offset: .6 }, { transform: 'translate(220px,-160px) scale(.5)', opacity: 0 }], { duration: 1500, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => e.remove();
  const f = svgEl('circle', { cx: T.x, cy: T.y, r: 10, fill: '#ff7a00', opacity: .8 });
  f.animate([{ r: 10, opacity: .9 }, { r: 70, opacity: 0 }], { duration: 900, delay: 600, easing: 'ease-out', fill: 'forwards' }).onfinish = () => f.remove();
  setTimeout(() => floatText(t, '🔥 −' + kill, '#ffb347'), 700);
  $('#mapwrap').animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-6px,3px)' }, { transform: 'translate(5px,-4px)' }, { transform: 'translate(0,0)' }], { duration: 400, delay: 600 });
}
function showDice(a) {
  const P = S.players, last = a.rolls[a.rolls.length - 1];
  const head = `<div><span class="dot" style="width:11px;height:11px;background:${COLORS[P[a.attacker].color]}"></span> <b>${esc(P[a.attacker].name)}</b> → ${esc(tname(a.to))} <span class="dot" style="width:11px;height:11px;background:${COLORS[P[a.defender].color]}"></span> <b>${esc(P[a.defender].name)}</b></div>`;
  const D = $('#dice');
  const dieRow = (arr, cls, other, mod, final) => arr.map((v, k) => {
    const win = final && k < other.length && (cls === 'a' ? v > other[k] : v >= other[k]);
    return `<div class="die ${cls} ${k >= other.length ? 'x' : ''} ${final ? (win ? 'win' : '') : 'roll'}">${final ? v : 1 + Math.floor(Math.random() * 6)}${final && mod && k === 0 ? '<span class="plus">+1</span>' : ''}</div>`;
  }).join('');
  const draw = final => {
    D.innerHTML = head + `<div class="drow">${dieRow(last.a, 'a', last.d, last.mods && last.mods.a, final)}<span style="margin:0 6px">vs</span>${dieRow(last.d, 'd', last.a, last.mods && last.mods.d, final)}</div>` +
      (final ? `<div>${a.nRolls > 1 ? `${a.nRolls} lanci · ` : ''}Attaccante −${a.lostA} · Difensore −${a.lostD}${a.conquered ? ' · <b style="color:var(--gold)">CONQUISTATO!</b>' : ''}</div>` : '<div class="muted">…</div>');
  };
  D.classList.remove('on'); void D.offsetWidth; D.classList.add('on');
  Audio.play('dice');
  let k = 0; clearInterval(showDice.iv);
  showDice.iv = setInterval(() => {
    draw(false);
    if (++k >= 7) {
      clearInterval(showDice.iv); draw(true);
      setTimeout(() => { if (a.lostD) floatText(a.to, '−' + a.lostD, '#ff8a80'); if (a.lostA) floatText(a.from, '−' + a.lostA, '#ff8a80'); }, a.naval ? 2100 : 700);
      if (a.defender === S.me) vib(a.conquered ? [60, 40, 160] : [40]);
    }
  }, 75);
  clearTimeout(showDice.h); showDice.h = setTimeout(() => D.classList.remove('on'), 3200);
}
function runFx() {
  const fresh = at => at && Date.now() - (at - (S.serverNow - S._recv)) < 5000;
  const a = S.lastAttack;
  if (a && a.at !== seen.attack) { if (seen.attack && fresh(a.at)) { showDice(a); FX.result(a); } seen.attack = a.at; }
  const mv = S.lastMove;
  if (mv && mv.at !== seen.move) { if (seen.move && fresh(mv.at)) setTimeout(() => moveToken(mv.from, mv.to, mv.n, COLORS[S.players[mv.owner].color]), a && a.at === mv.at ? 700 : 0); seen.move = mv.at; }
  const d = S.lastDragon;
  if (d && d.at !== seen.dragon) { if (seen.dragon !== 0 && fresh(d.at)) { dragonFx(d.to, d.kill); FX.dragon(d); } seen.dragon = d.at; }
  if (!seen.init) { seen.init = true; seen.attack = seen.attack || 1; seen.move = seen.move || 1; seen.dragon = seen.dragon || 1; }
}


/* =========================================================================
   NARRATORE (voce + testo) E ANIMAZIONI DI BATTAGLIA
   ========================================================================= */
const pickL = a => a[Math.floor(Math.random() * a.length)];
const fill = (t, v) => t.replace(/\{(\w)\}/g, (_, k) => v[k] ?? '');
const NARR = {
  declare: ['{a} lancia l\'assalto su {t}!', 'Squillano i corni: {a} marcia su {t}!', 'Le armate di {a} avanzano verso {t}!', '{a} sfida {d}: si combatte per {t}!'],
  declareBlitz: ['{a} ordina la carica totale su {t}!', 'Nessuna pietà: {a} vuole {t} a ogni costo!', '{a} getta tutto nella mischia per prendere {t}!'],
  declareNaval: ['La flotta di {a} salpa verso {t}!', 'Vele all\'orizzonte: {a} sbarca su {t}!', 'I galeoni di {a} puntano dritti su {t}!'],
  conquer: ['{t} è caduta! Ora sventola il vessillo di {a}.', '{a} conquista {t}!', 'Vittoria per {a}: {t} è sua!', 'Le porte di {t} cedono davanti a {a}!'],
  conquerBig: ['Che impresa! {a} travolge {t} dopo una battaglia furiosa!', 'Una conquista leggendaria: {t} si arrende a {a}!'],
  repelled: ['{t} resiste! {d} respinge {a}.', 'Muro di scudi a {t}: {a} deve ritirarsi.', '{d} tiene la posizione: l\'assalto di {a} si infrange su {t}.'],
  bloody: ['Scambio sanguinoso a {t}: cadono soldati da entrambe le parti.', 'A {t} la battaglia infuria, nessuno cede.'],
  disaster: ['Disfatta per {a}! {n} soldati perduti sotto le mura di {t}.', 'Un disastro per {a}: {t} è un cimitero di armate.'],
  thief: ['Un ladro di {a} sgattaiola a {t} e deruba {d}!', 'Mani leste a {t}: {a} alleggerisce i forzieri di {d}!'],
  caught: ['Al ladro! La guardia di {d} cattura la spia di {a} a {t}!'],
  air: ['I grifoni di {a} piombano su {t}!', 'Ombre nel cielo: i grifoni di {a} bombardano {t}!'],
  airShot: ['La contraerea di {t} abbatte i grifoni di {a}!'],
  mago: ['Il mago di {a} evoca nuove armate a {t}!', 'Lampi e scintille: rinforzi magici per {a} a {t}!'],
  golem: ['Un golem di pietra si erge a difesa di {t}.'],
  myTurn: ['Tocca a te, comandante!', 'È il tuo momento, comandante. Eldoria ti guarda.', 'Il destino è nelle tue mani: tocca a te!'],
  pactPublic: ['Squillino le trombe! {a} e {b} stringono un patto di alleanza davanti a tutta Eldoria!', 'Un patto solenne: {a} e {b} combatteranno fianco a fianco!'],
  pactSecret: ['Nell\'ombra, {a} e {b} stringono un patto segreto.'],
  pactMadePublic: ['Il segreto è svelato per volontà dei firmatari: {a} e {b} sono alleati!'],
  pactExposed: ['Le spie hanno parlato: {a} e {b} erano segretamente alleati!'],
  betrayal: ['Tradimento! {a} pugnala alle spalle il suo alleato {b}!', 'Infamia! {a} rompe il patto e attacca {b}!'],
  dissolved: ['{a} e {b} sciolgono la loro alleanza. Le strade si dividono.'],
  peace: ['Pace in Eldoria! Le spade tornano nei foderi.'],
  eventStart: ['Catastrofe! {e} si abbatte su Eldoria! Difendetevi entro tre giri.', 'Un evento straordinario: {e}! Chi è colpito deve combattere.'],
  eventStrike: ['{e} colpisce ancora! Restano {n} giri per fermarlo.'],
  eventWin: ['Vittoria! {e} è stato respinto. Onore ai difensori!', '{e} è sconfitto! {h} è l\'eroe del giorno.'],
  eventFail: ['Nessuno ha fermato {e}: la sua furia si abbatte senza pietà.'],
  eventHit: ['Colpo a segno contro {e}!', 'I difensori resistono e feriscono {e}!'],
  underAttack: ['Allarme! {a} attacca {t}!', 'Ai posti di combattimento: {a} è alle porte di {t}!'],
};
const Narrator = (() => {
  let voice = null, q = [], speaking = false;
  const loadVoice = () => {
    try {
      const vs = speechSynthesis.getVoices().filter(v => /^it/i.test(v.lang));
      voice = vs.find(v => /google|luca|cosimo|male|uomo|diego/i.test(v.name)) || vs[0] || null;
    } catch { /* niente voce */ }
  };
  if ('speechSynthesis' in window) { loadVoice(); speechSynthesis.onvoiceschanged = loadVoice; }
  const clean = t => t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}🤖]/gu, '').replace(/\s+/g, ' ').trim();
  function next() {
    if (speaking || !q.length) return;
    const text = q.shift();
    try {
      const u = new SpeechSynthesisUtterance(clean(text));
      u.lang = 'it-IT'; if (voice) u.voice = voice; u.rate = 1.08; u.pitch = 0.85; u.volume = 0.9;
      speaking = true;
      u.onend = u.onerror = () => { speaking = false; setTimeout(next, 150); };
      speechSynthesis.speak(u);
      setTimeout(() => { if (speaking) { speaking = false; next(); } }, 9000);
    } catch { speaking = false; }
  }
  return {
    unlock() { try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(''); u.volume = 0; speechSynthesis.speak(u); } } catch {} },
    say(text, { voice: v = true, banner = true, prio = 1 } = {}) {
      if (banner) pushNarration(text, prio);
      if (!v || prefs.voice === false || !('speechSynthesis' in window) || document.visibilityState !== 'visible') return;
      if (prio < 2 && q.length >= 1) return;          // non accodare frasi minori
      if (prio < 3 && q.length >= 2) q.splice(0, q.length - 1);   // tieni solo le più recenti
      if (q.length > 12) q.splice(0, q.length - 12);
      q.push(text); next();
    },
  };
})();
addEventListener('pointerdown', () => Narrator.unlock(), { once: true });
function pushNarration(msg, prio) { newsQueue.push({ msg: '🎙️ ' + msg, prio }); if (newsQueue.length > 4) newsQueue.splice(0, newsQueue.length - 4); if (!newsShowing) showNextNews(); }

// ---------- animazioni ----------
function explode(t, size = 1, dx = 0, dy = 0) {
  if (!MAP || !MAP.territories[t]) return;
  const T = MAP.territories[t], x = T.x + dx, y = T.y + dy, R = 34 * size;
  const g = svgEl('g', { 'pointer-events': 'none' });
  const flash = svgEl('circle', { cx: x, cy: y, r: R * 0.3, fill: '#fff6c8' });
  const fire = svgEl('circle', { cx: x, cy: y, r: R * 0.2, fill: '#ff9a2e' });
  const smoke = svgEl('circle', { cx: x, cy: y, r: R * 0.5, fill: '#3a3a3a', opacity: 0 });
  g.append(smoke, fire, flash);
  flash.animate([{ r: R * 0.3, opacity: 1 }, { r: R * 1.1, opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
  fire.animate([{ r: R * 0.2, opacity: 1, fill: '#ffd34d' }, { r: R * 0.9, opacity: .9, fill: '#ff6a00', offset: .35 }, { r: R, opacity: 0, fill: '#7a1d00' }], { duration: 700, easing: 'ease-out', fill: 'forwards' });
  smoke.animate([{ r: R * 0.5, opacity: 0 }, { r: R * 0.9, opacity: .55, offset: .3 }, { r: R * 1.5, opacity: 0, transform: `translateY(${-R}px)` }], { duration: 1500, easing: 'ease-out', fill: 'forwards' }).onfinish = () => g.remove();
  for (let k = 0; k < 8 * size; k++) {
    const a = Math.random() * Math.PI * 2, d = R * (0.8 + Math.random());
    const c = svgEl('circle', { cx: x, cy: y, r: 2 + Math.random() * 2, fill: Math.random() < .5 ? '#ffb347' : '#5a4a3a' });
    g.append(c);
    c.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d + 10}px)`, opacity: 0 }], { duration: 600 + Math.random() * 400, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'forwards' });
  }
  ($('#fx') || $('#map')).appendChild(g);
}
function explosions(t, n, delay = 0) {
  n = Math.min(5, n);
  for (let k = 0; k < n; k++) setTimeout(() => explode(t, 0.55 + Math.random() * 0.35, (Math.random() - .5) * 40, (Math.random() - .5) * 30), delay + k * 170);
}
function shake(px = 7, ms = 450) { $('#mapwrap').animate([{ transform: 'translate(0,0)' }, { transform: `translate(${-px}px,${px / 2}px)` }, { transform: `translate(${px}px,${-px / 2}px)` }, { transform: `translate(${-px / 2}px,${px / 3}px)` }, { transform: 'translate(0,0)' }], { duration: ms }); }
function sparks(t, color = '#ffe066', n = 10) {
  const T = MAP.territories[t];
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, d = 25 + Math.random() * 35;
    const l = svgEl('line', { x1: T.x, y1: T.y, x2: T.x + Math.cos(a) * 6, y2: T.y + Math.sin(a) * 6, stroke: color, 'stroke-width': 3, 'stroke-linecap': 'round' });
    l.animate([{ transform: 'translate(0,0)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px)`, opacity: 0 }], { duration: 450 + Math.random() * 250, easing: 'ease-out', fill: 'forwards' }).onfinish = () => l.remove();
  }
}
function confetti(t, colors) {
  const T = MAP.territories[t];
  for (let k = 0; k < 18; k++) {
    const r = svgEl('rect', { x: T.x, y: T.y, width: 6, height: 9, fill: colors[k % colors.length], rx: 1 });
    const dx = (Math.random() - .5) * 140, dy = -40 - Math.random() * 70;
    r.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${dx * .6}px,${dy}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: .45 }, { transform: `translate(${dx}px,${dy + 110}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }], { duration: 1400, easing: 'ease-out', fill: 'forwards' }).onfinish = () => r.remove();
  }
}
function flood(t, color) {
  const T = MAP.territories[t];
  const p = svgEl('path', { d: T.d, fill: color, opacity: .9 });
  p.style.transformOrigin = `${T.x}px ${T.y}px`;
  p.animate([{ transform: 'scale(.1)', opacity: .95 }, { transform: 'scale(1)', opacity: .7, offset: .6 }, { transform: 'scale(1)', opacity: 0 }], { duration: 1100, easing: 'ease-out', fill: 'forwards' }).onfinish = () => p.remove();
  const f = svgEl('text', { x: T.x + 4, y: T.y - 18, 'font-size': 30, 'text-anchor': 'middle' }); f.textContent = '🚩';
  f.animate([{ transform: 'translateY(-60px) scale(.4)', opacity: 0 }, { transform: 'translateY(0) scale(1.15)', opacity: 1, offset: .5 }, { transform: 'translateY(0) scale(1)', opacity: 1, offset: .85 }, { transform: 'translateY(-6px) scale(1)', opacity: 0 }], { duration: 1900, easing: 'ease-out', fill: 'forwards' }).onfinish = () => f.remove();
}
function charge(from, to, color, n = 3, icon = null) {
  const A = MAP.territories[from], B = MAP.territories[to];
  for (let k = 0; k < n; k++) {
    const off = (k - (n - 1) / 2) * 12;
    const dx = B.x - A.x, dy = B.y - A.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L * off, ny = dx / L * off;
    const g = svgEl('g', {});
    if (icon) { const t = svgEl('text', { x: 0, y: 6, 'font-size': 18, 'text-anchor': 'middle' }, g); t.textContent = icon; }
    else { svgEl('circle', { cx: 0, cy: 0, r: 6, fill: color, stroke: '#fff', 'stroke-width': 1.5 }, g); svgEl('path', { d: 'M-3 -10 L3 -10 L0 -16Z', fill: '#ddd' }, g); }
    g.animate([{ transform: `translate(${A.x + nx}px,${A.y + ny}px)`, opacity: 0 }, { transform: `translate(${A.x + nx}px,${A.y + ny}px)`, opacity: 1, offset: .1 }, { transform: `translate(${B.x + nx * .3}px,${B.y + ny * .3}px)`, opacity: 1, offset: .9 }, { transform: `translate(${B.x}px,${B.y}px)`, opacity: 0 }],
      { duration: 700, delay: k * 90, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }).onfinish = () => g.remove();
  }
}
function sailShip(from, to, done) {
  const A = MAP.territories[from], B = MAP.territories[to];
  const mx = (A.x + B.x) / 2 + (B.y - A.y) * .25, my = (A.y + B.y) / 2 - (B.x - A.x) * .25;
  const trail = svgEl('path', { d: `M${A.x},${A.y} Q${mx},${my} ${B.x},${B.y}`, fill: 'none', stroke: '#e3f2fd', 'stroke-width': 3, 'stroke-dasharray': '3 9', opacity: .8 });
  const sh = svgEl('text', { x: 0, y: 0, 'font-size': 30, 'text-anchor': 'middle' }); sh.textContent = '⛵';
  const t0 = performance.now(), D = 1400;
  const step = now => {
    const k = Math.min(1, (now - t0) / D), u = 1 - k;
    const x = u * u * A.x + 2 * u * k * mx + k * k * B.x, y = u * u * A.y + 2 * u * k * my + k * k * B.y;
    sh.setAttribute('transform', `translate(${x},${y + 8}) rotate(${Math.sin(now / 120) * 8})`);
    if (k < 1) requestAnimationFrame(step); else { trail.animate([{ opacity: .8 }, { opacity: 0 }], { duration: 500 }).onfinish = () => trail.remove(); sh.remove(); done && done(); }
  };
  requestAnimationFrame(step);
}
function airRaid(a) {
  const A = MAP.territories[a.from], B = MAP.territories[a.to];
  const ang = Math.atan2(B.y - A.y, B.x - A.x);
  [[0, 0], [-22, -16], [-22, 16]].forEach(([bx, by], k) => {
    const ox = Math.cos(ang) * bx - Math.sin(ang) * by, oy = Math.sin(ang) * bx + Math.cos(ang) * by;
    const shadow = svgEl('ellipse', { cx: 0, cy: 0, rx: 10, ry: 4, fill: '#000', opacity: .25 });
    const e = svgEl('text', { x: 0, y: 0, 'font-size': 26, 'text-anchor': 'middle' }); e.textContent = '🦅';
    const kf = (dy) => [{ transform: `translate(${A.x + ox - Math.cos(ang) * 120}px,${A.y + oy - Math.sin(ang) * 120 + dy}px)` }, { transform: `translate(${B.x + ox + Math.cos(ang) * 120}px,${B.y + oy + Math.sin(ang) * 120 + dy}px)` }];
    e.animate(kf(-30), { duration: 1500, delay: k * 80, easing: 'linear', fill: 'forwards' }).onfinish = () => e.remove();
    shadow.animate(kf(10), { duration: 1500, delay: k * 80, easing: 'linear', fill: 'forwards' }).onfinish = () => shadow.remove();
  });
  for (let k = 0; k < Math.max(1, a.kills); k++) setTimeout(() => {
    const ex = svgEl('text', { x: B.x + (Math.random() - .5) * 30, y: B.y + (Math.random() - .5) * 20, 'font-size': 30, 'text-anchor': 'middle' }); ex.textContent = a.kills ? '💥' : '💨';
    ex.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 1, offset: .4 }, { transform: 'scale(1.6)', opacity: 0 }], { duration: 700, fill: 'forwards' }).onfinish = () => ex.remove();
    if (a.kills) { burst(a.to, '#ff9800'); shake(4, 250); }
  }, 650 + k * 260);
  if (a.shot) setTimeout(() => { const f = svgEl('text', { x: B.x, y: B.y - 30, 'font-size': 26, 'text-anchor': 'middle' }); f.textContent = '🪶'; f.animate([{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: 'translate(30px,90px) rotate(400deg)', opacity: 0 }], { duration: 1200, fill: 'forwards' }).onfinish = () => f.remove(); }, 1100);
}
function dragonFire(t) {
  const T = MAP.territories[t];
  for (let k = 0; k < 9; k++) setTimeout(() => {
    const f = svgEl('text', { x: T.x - 120 + k * 14, y: T.y - 80 + k * 9, 'font-size': 20 + k * 1.5, 'text-anchor': 'middle' }); f.textContent = '🔥';
    f.animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1.1)', offset: .3 }, { opacity: 0, transform: 'scale(1.6) translateY(-14px)' }], { duration: 800, fill: 'forwards' }).onfinish = () => f.remove();
  }, 520 + k * 45);
}
function eliminationFx(name) {
  const o = document.createElement('div'); o.className = 'elimfx'; o.innerHTML = `<div>💀</div><b>${esc(name)}</b><span>è stato eliminato</span>`;
  document.body.appendChild(o);
  o.animate([{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: 2600, fill: 'forwards' }).onfinish = () => o.remove();
  shake(10, 600);
}

// marcatori delle battaglie in corso (freccia animata + spade sul bersaglio)
const battleMarks = {};
function syncBattleMarks() {
  const live = new Set((S.battles || []).map(b => b.id));
  for (const id of Object.keys(battleMarks)) if (!live.has(+id)) { battleMarks[id].remove(); delete battleMarks[id]; }
  for (const bt of S.battles || []) {
    if (battleMarks[bt.id]) { battleMarks[bt.id].classList.toggle('ready', bt.stage === 'roll'); continue; }
    const A = MAP.territories[bt.from], B = MAP.territories[bt.to], col = COLORS[S.players[bt.attacker].color];
    const g = svgEl('g', { class: 'bmark' }, $('#bmarks'));
    const mx = (A.x + B.x) / 2 - (B.y - A.y) * .2, my = (A.y + B.y) / 2 + (B.x - A.x) * .2;
    svgEl('path', { d: `M${A.x},${A.y} Q${mx},${my} ${B.x},${B.y}`, fill: 'none', stroke: '#000', 'stroke-width': 9, opacity: .35 }, g);
    svgEl('path', { d: `M${A.x},${A.y} Q${mx},${my} ${B.x},${B.y}`, fill: 'none', stroke: col, 'stroke-width': 5, 'stroke-dasharray': '12 8', class: 'ghostline' }, g);
    const ring = svgEl('circle', { cx: B.x, cy: B.y, r: 26, fill: 'none', stroke: '#ff5252', 'stroke-width': 4, class: 'bring' }, g);
    ring.style.transformOrigin = `${B.x}px ${B.y}px`;
    const sw = svgEl('text', { x: B.x, y: B.y - 30, 'font-size': 26, 'text-anchor': 'middle', class: 'bswords' }, g); sw.textContent = bt.naval ? '⛵' : '⚔️';
    sw.style.transformOrigin = `${B.x}px ${B.y - 38}px`;
    battleMarks[bt.id] = g;
  }
}

// eventi -> suoni, animazioni, narrazione
const FX = {
  declare(bt) {
    const v = { a: S.players[bt.attacker].name, d: S.players[bt.defender].name, t: tname(bt.to) };
    if (bt.naval) { Audio.play('waves'); setTimeout(() => Audio.play('horn'), 300); }
    else if (bt.blitz) { Audio.play('horn', true); Audio.play('drums', true); }
    else { Audio.play('drums'); setTimeout(() => Audio.play('horn'), 150); }
    if (bt.defender === S.me) { Audio.play('alarm'); Narrator.say(fill(pickL(NARR.underAttack), v), { prio: 3 }); }
    else if (bt.attacker !== S.me) Narrator.say(fill(pickL(bt.naval ? NARR.declareNaval : bt.blitz ? NARR.declareBlitz : NARR.declare), v), { prio: 2 });
  },
  result(a) {
    const P = S.players, col = COLORS[P[a.attacker].color];
    const v = { a: P[a.attacker].name, d: P[a.defender].name, t: tname(a.to), n: a.lostA };
    const play = () => {
      charge(a.from, a.to, col, Math.min(4, 1 + Math.ceil(a.nRolls / 2)));
      Audio.play('charge');
      setTimeout(() => {
        Audio.play('clash', Math.min(6, 2 + a.nRolls));
        sparks(a.to); if (a.lostA) sparks(a.from, '#ff8a80', 6);
        if (a.lostD) { explosions(a.to, a.lostD); Audio.play('blasts', a.lostD); }
        if (a.lostA) explosions(a.from, a.lostA, 200);
        if ((a.defender === S.me || a.attacker === S.me) && a.lostA + a.lostD >= 3) vib([40, 30, 60]);
        if (a.lostA + a.lostD >= 6) shake(8, 500);
      }, 600);
      setTimeout(() => {
        if (a.conquered) {
          explode(a.to, 1.5); Audio.play('explosion', 1.4); shake(6, 400);
          setTimeout(() => { flood(a.to, col); confetti(a.to, [col, '#ffe066', '#fff']); Audio.play('win'); }, 350);
          Narrator.say(fill(pickL(a.lostA + a.lostD >= 8 ? NARR.conquerBig : NARR.conquer), v), { prio: 2 });
        } else {
          Audio.play(a.lostA > a.lostD ? 'lose' : 'hit');
          if (a.nRolls > 1 || a.lostA >= 3) Narrator.say(fill(pickL(a.lostA >= 6 ? NARR.disaster : a.lostA > a.lostD ? NARR.repelled : NARR.bloody), v), { prio: a.lostA >= 6 ? 2 : 1 });
        }
      }, 1100);
    };
    if (a.naval) { Audio.play('cannon', 2); sailShip(a.from, a.to, play); } else play();
  },
  air(a) {
    const v = { a: S.players[a.by].name, t: tname(a.to) };
    Audio.play('wings'); airRaid(a);
    setTimeout(() => Audio.play('bomb', a.kills), 500);
    setTimeout(() => { if (a.kills) { explosions(a.to, a.kills); Audio.play('blasts', a.kills); } }, 920);
    if (a.shot) setTimeout(() => Audio.play('crash'), 1100);
    if (a.kills < 3) Narrator.say(fill(pickL(a.shot ? NARR.airShot : NARR.air), v), { prio: 1 });
  },
  dragon(d) { Audio.play('roar'); dragonFire(d.to); setTimeout(() => Audio.play('dragon'), 500); setTimeout(() => { explode(d.to, 1.3); Audio.play('explosion', 1.2); shake(7, 450); }, 1000); },
  special(sp) { const v = { a: S.players[sp.by].name, t: tname(sp.to) }; Audio.play(sp.kind === 'mago' ? 'magic' : 'stone'); Narrator.say(fill(pickL(NARR[sp.kind]), v), { prio: 0, voice: sp.by !== S.me }); },
  myTurn() { Narrator.say(pickL(NARR.myTurn), { prio: 2, banner: false }); },
  eliminated(name) { Audio.play('gong'); eliminationFx(name); },
};

/* =========================================================================
   DIPLOMAZIA: alleanze pubbliche e segrete
   ========================================================================= */
let PACTS = {};
fetch('/pacts.json').then(r => r.json()).then(d => { PACTS = d; }).catch(() => {});
const pn = i => S.players[i] ? S.players[i].name : '?';
const myPacts = () => (S.pacts || []).filter(p => p.mine);
const allyWith = i => myPacts().find(p => p.a === i || p.b === i);
function pactBox(type, title) {
  const P = PACTS[type]; if (!P) return '';
  return `<div class="pactinfo ${type}"><b>${P.icon} ${esc(title || P.name)}</b>
    <div class="pl">✅ ${P.bonus.map(esc).join('<br>✅ ')}</div><div class="mi">⚠️ ${P.malus.map(esc).join('<br>⚠️ ')}</div><div class="muted">🗡️ ${esc(P.betray)}</div></div>`;
}
let seenAllyEv = null, seenProp = new Set();
function allianceUpdate(prev) {
  // proposte in arrivo
  const inc = (S.proposals || []).filter(p => p.to === S.me);
  const box = $('#allyprop');
  const pr = inc.find(p => !seenProp.has(p.id));
  if (pr && !box.classList.contains('on')) {
    seenProp.add(pr.id);
    $('#allypropbox').innerHTML = `<div class="tut"><div class="big">${pr.type === 'secret' ? '🕯️' : '🤝'}</div><h2>Proposta di alleanza</h2>
      <p><b>${esc(pn(pr.from))}</b> ti propone un <b>${pr.type === 'secret' ? 'patto segreto' : 'patto pubblico'}</b>.</p>${pactBox(pr.type)}
      <div class="btns"><button class="ghost" id="prNo">Rifiuta</button><button class="primary" id="prYes">🤝 Accetta</button></div></div>`;
    box.classList.add('on'); Audio.play(pr.type === 'secret' ? 'secret' : 'seal'); vib([60, 40, 60]);
    Narrator.say(`${pn(pr.from)} ti propone un ${pr.type === 'secret' ? 'patto segreto' : 'patto di alleanza'}.`, { banner: false, prio: 2 });
    $('#prNo').onclick = () => { box.classList.remove('on'); act('respond', { proposal: pr.id, accept: false }); };
    $('#prYes').onclick = () => { box.classList.remove('on'); act('respond', { proposal: pr.id, accept: true }); };
  }
  if (box.classList.contains('on') && !inc.length) box.classList.remove('on');
  // eventi diplomatici
  const evs = S.allyEvents || [];
  const maxId = evs.length ? evs[evs.length - 1].id : 0;
  if (seenAllyEv === null) { seenAllyEv = maxId; return; }
  for (const ev of evs) if (ev.id > seenAllyEv) allyEventFx(ev);
  seenAllyEv = Math.max(seenAllyEv, maxId);
}
function allyEventFx(ev) {
  const v = { a: pn(ev.a), b: pn(ev.b) };
  const mine = ev.a === S.me || ev.b === S.me;
  if (ev.kind === 'declined') { if (ev.a === S.me) toast(`❌ ${pn(ev.b)} ha rifiutato la tua proposta.`, 3500); return; }
  if (ev.kind === 'formed' && ev.type === 'public') { Audio.play('trumpet'); setTimeout(() => Audio.play('seal'), 1500); parchment('public', `Patto di alleanza`, `${v.a} e ${v.b}`, mine); Narrator.say(fill(pickL(NARR.pactPublic), v), { prio: 3 }); }
  else if (ev.kind === 'formed') { Audio.play('secret'); parchment('secret', 'Patto segreto', `${v.a} e ${v.b}`, true); Narrator.say(fill(pickL(NARR.pactSecret), v), { prio: 3 }); }
  else if (ev.kind === 'public') { Audio.play('trumpet'); setTimeout(() => Audio.play('seal'), 1500); parchment('public', 'Il patto è reso pubblico', `${v.a} e ${v.b}`, mine); Narrator.say(fill(pickL(NARR.pactMadePublic), v), { prio: 3 }); }
  else if (ev.kind === 'exposed') { Audio.play('alarm'); parchment('exposed', 'Patto segreto scoperto!', `${v.a} e ${v.b}`, false); Narrator.say(fill(pickL(NARR.pactExposed), v), { prio: 3 }); }
  else if (ev.kind === 'betrayal') { Audio.play('betrayal'); parchment('betrayal', 'Tradimento!', `${v.a} ha attaccato ${v.b}`, false, ev); Narrator.say(fill(pickL(NARR.betrayal), v), { prio: 3 }); shake(9, 600); }
  else if (ev.kind === 'dissolved') { Audio.play('seal'); toast(`✂️ ${v.a} e ${v.b} hanno sciolto l'alleanza.`, 3500); Narrator.say(fill(pickL(NARR.dissolved), v), { prio: 1 }); }
}
function parchment(kind, title, who, showTerms, ev) {
  const el = $('#parch');
  const terms = kind === 'betrayal'
    ? `<div class="pterms">${ev && ev.type === 'public' ? `⚖️ ${esc(pn(ev.a))} è coperto d'infamia: −3 rinforzi per 2 giri e −50 oro. ${esc(pn(ev.b))} riceve 3 armate di vendetta.` : `⚖️ Il complotto è svelato: ${esc(pn(ev.a))} perde 25 oro.`}</div>`
    : showTerms ? pactBox(kind === 'secret' ? 'secret' : 'public', 'Le vostre condizioni') : '';
  el.className = 'parch on ' + kind;
  el.innerHTML = `<div class="scroll"><div class="rod"></div><div class="paper"><div class="ptitle">${kind === 'betrayal' ? '🗡️' : kind === 'secret' ? '🕯️' : kind === 'exposed' ? '🔍' : '🎺'} ${esc(title)}</div>
    <div class="pwho">${esc(who)}</div>${kind === 'public' || kind === 'secret' ? `<div class="pseal">${kind === 'secret' ? '🖤' : '🔴'}</div>` : kind === 'betrayal' ? '<div class="pseal broken">💔</div>' : ''}${terms}
    <button class="ghost" id="parchOk">Chiudi</button></div><div class="rod"></div></div>`;
  $('#parchOk').onclick = () => el.classList.remove('on');
  clearTimeout(parchment.h); parchment.h = setTimeout(() => el.classList.remove('on'), showTerms ? 9000 : 5500);
}
function renderDiplomacy() {
  if (!S.owner) return '<div class="muted">La diplomazia si apre quando inizia la partita.</div>';
  if (S.settings.teams) return '<div class="muted">In modalità squadre le alleanze sono già decise dalle squadre.</div>';
  let h = '';
  if (S.infamy) h += `<div class="box" style="border:1px solid #a8483e">⚖️ Sei coperto d'infamia fino al giro ${S.infamy}: −3 rinforzi e nessuno accetta patti da te.</div>`;
  const mineP = myPacts();
  h += `<h3>🤝 Le tue alleanze</h3>`;
  h += mineP.length ? mineP.map(p => { const o = p.a === S.me ? p.b : p.a; const P = PACTS[p.type] || {};
    return `<div class="pactrow"><div><span class="dot" style="background:${COLORS[S.players[o].color]}"></span> <b>${esc(pn(o))}</b> · ${P.icon || ''} ${esc(P.name || '')}${p.exposed ? ' <span class="tag">scoperto</span>' : ''}<div class="muted">dal giro ${p.since}${S.allyObjectives && S.allyObjectives[o] ? ` · 🎯 il suo obiettivo: ${esc(S.allyObjectives[o])}` : ''}</div></div>
      <div class="btns">${p.type === 'secret' ? `<button data-mkpub="${esc(S.players[o].id)}">📜 Rendi pubblico</button>` : ''}<button class="ghost" data-dissolve="${esc(S.players[o].id)}">✂️ Sciogli</button></div></div>`; }).join('') : '<div class="muted">Nessuna alleanza. Proponine una qui sotto.</div>';
  const inc = (S.proposals || []).filter(p => p.to === S.me), out = (S.proposals || []).filter(p => p.from === S.me);
  if (inc.length) h += `<h3>📨 Proposte ricevute</h3>` + inc.map(p => `<div class="pactrow"><div><b>${esc(pn(p.from))}</b> · ${p.type === 'secret' ? '🕯️ segreto' : '📜 pubblico'}</div><div class="btns"><button class="ghost" data-resp="${p.id}:0">Rifiuta</button><button class="primary" data-resp="${p.id}:1">Accetta</button></div></div>`).join('');
  if (out.length) h += `<div class="muted">In attesa di risposta: ${out.map(p => esc(pn(p.to))).join(', ')}</div>`;
  const others = S.players.map((p, i) => i).filter(i => i !== S.me && S.players[i].alive && !allyWith(i));
  h += `<h3>✉️ Proponi un patto</h3>` + (others.length ? others.map(i => { const pend = out.some(p => p.to === i);
    return `<div class="pactrow"><div><span class="dot" style="background:${COLORS[S.players[i].color]}"></span> <b>${esc(emb(S.players[i]) + pn(i))}</b> <span class="muted">${S.players[i].territories} terr.</span></div>
      <div class="btns">${pend ? '<span class="muted">⏳ inviata</span>' : `<button data-prop="${esc(S.players[i].id)}:public">📜 Pubblico</button><button data-prop="${esc(S.players[i].id)}:secret">🕯️ Segreto</button>`}</div></div>`; }).join('') : '<div class="muted">Sei già alleato con tutti.</div>');
  const pubs = (S.pacts || []).filter(p => !p.mine);
  if (pubs.length) h += `<h3>🌍 Alleanze note</h3>` + pubs.map(p => `<div class="muted">${(PACTS[p.type] || {}).icon || '📜'} ${esc(pn(p.a))} + ${esc(pn(p.b))}${p.exposed ? ' (patto segreto scoperto)' : ''}</div>`).join('');
  h += `<details><summary class="muted" style="cursor:pointer;padding:6px 0">Regole dei patti</summary>${pactBox('public')}${pactBox('secret')}<div class="muted">${S.peaceMin ? `🕊️ Se restano almeno ${S.peaceMin} giocatori e sono tutti alleati tra loro da almeno ${S.pactRounds} giri, la partita finisce in pace e vincono tutti insieme.` : '🕊️ In questa partita la Pace di Eldoria è disattivata: vince solo chi conquista.'}</div></details>`;
  return h;
}
function bindDiplomacy(B) {
  B.querySelectorAll('[data-prop]').forEach(b => b.onclick = async () => { const [to, pact] = b.dataset.prop.split(':'); const r = await act('propose', { to, pact }); if (r.ok) { toast('✉️ Proposta inviata'); Audio.play('seal'); } });
  B.querySelectorAll('[data-resp]').forEach(b => b.onclick = () => { const [id, ok] = b.dataset.resp.split(':'); act('respond', { proposal: +id, accept: ok === '1' }); });
  B.querySelectorAll('[data-mkpub]').forEach(b => b.onclick = () => act('makePublic', { with: b.dataset.mkpub }));
  B.querySelectorAll('[data-dissolve]').forEach(b => b.onclick = () => { if (confirm('Sciogliere l\'alleanza? Non ci sono penalità, ma il patto finisce.')) act('dissolve', { with: b.dataset.dissolve }); });
}


/* =========================================================================
   EVENTI STRAORDINARI, PAUSA E CRONACA PARLANTE
   ========================================================================= */
let EVENTDEF = {};
fetch('/events.json').then(r => r.json()).then(d => { EVENTDEF = d; }).catch(() => {});
let seenEv = { note: 0, strike: 0, fight: 0 };
function drawEventZone() {
  const g = $('#evzone'); if (!g) return;
  const ev = S.event;
  const key = ev ? ev.id + ':' + ev.area.join(',') : '';
  if (g.dataset.k === key) return; g.dataset.k = key;
  if (!ev) { g.innerHTML = ''; return; }
  const col = { kraken: '#4fc3f7', eruzione: '#ff7043', maremoto: '#29b6f6', peste: '#9ccc65', drago: '#ff5252' }[ev.kind] || '#ff5252';
  g.innerHTML = ev.area.map(t => `<path d="${MAP.territories[t].d}" fill="${col}" fill-opacity=".25" stroke="${col}" stroke-width="3" class="evpulse"/>`).join('') +
    `<text x="${ev.center.x}" y="${ev.center.y}" font-size="56" text-anchor="middle" class="evicon">${ev.icon}</text>`;
}
function eventHtml() {
  const ev = S.event; if (!ev) return '';
  const st = MY();
  const mine = ev.area.filter(t => S.owner[t] === S.me);
  const canFight = st && ['attack', 'reinforce'].includes(st.phase) && mine.some(t => S.armies[t] >= 2);
  const best = mine.filter(t => S.armies[t] >= 2).sort((a, b) => S.armies[b] - S.armies[a])[0];
  return `<div class="evcard ${ev.kind}"><div class="row" style="align-items:center;gap:8px"><span style="font-size:28px">${ev.icon}</span><div style="flex:1"><b>${esc(ev.name)}</b> <span class="muted">· ${ev.roundsLeft} ${ev.roundsLeft === 1 ? 'giro' : 'giri'} rimasti${mine.length ? ` · ti colpisce in ${mine.length} territori` : ''}</span>
    <div class="hpbar"><i style="width:${Math.max(0, ev.hp / ev.maxHp * 100)}%"></i><span>${ev.hp}/${ev.maxHp}</span></div></div></div>
    ${canFight ? `<div class="btns"><button class="danger" id="evfight" data-from="${best}">⚔️ Combatti da ${esc(tname(best))} (${S.armies[best]})</button><button class="ghost" id="evpick" style="flex:0 0 auto">Scegli…</button></div>` : mine.length && !st ? '<div class="muted">Potrai combatterlo durante il tuo turno.</div>' : ''}</div>`;
}
function eventFx() {
  const fresh = at => at && Date.now() - (at - (S.serverNow - S._recv)) < 6000;
  const n = S.lastEventNote;
  if (n && n.at !== seenEv.note) {
    if (seenEv.note && fresh(n.at)) {
      if (n.kind === 'start' && S.event) {
        const ev = S.event, E = EVENTDEF[ev.kind] || {};
        Audio.play(E.sound || 'eruption'); shake(10, 700);
        parchment('event', `${ev.icon} ${ev.name}`, ev.desc, false);
        (($('#parch .paper button')) || $('#parch .paper')).insertAdjacentHTML($('#parch .paper button') ? 'beforebegin' : 'beforeend', `<div class="pterms">Per ${ev.roundsLeft} giri colpisce i territori evidenziati. Chi è colpito può combatterlo nel suo turno: servono ${ev.hp} colpi per sconfiggerlo. Se nessuno lo ferma: ${esc(ev.final)}</div>`);
        Narrator.say(fill(pickL(NARR.eventStart), { e: ev.name }), { prio: 3 });
        if (prefs.autoCam !== false) zoomToBox(ev.center.x - 220, ev.center.y - 160, ev.center.x + 220, ev.center.y + 160);
        if (ev.area.some(t => S.owner[t] === S.me)) vib([200, 100, 200]);
      } else if (n.kind === 'defeated') {
        Audio.play('fanfare'); const hero = Object.entries(n.ev.contrib || {}).sort((a, b) => b[1] - a[1])[0];
        parchment('public', `🏆 ${n.ev.name} è sconfitto!`, hero ? `Eroe del giorno: ${pn(+hero[0])}` : 'Eldoria è salva', false);
        Narrator.say(fill(pickL(NARR.eventWin), { e: n.ev.name, h: hero ? pn(+hero[0]) : 'Eldoria' }), { prio: 3 });
      } else if (n.kind === 'final') {
        Audio.play((EVENTDEF[n.ev.kind] || {}).sound || 'eruption'); shake(12, 900);
        Narrator.say(fill(pickL(NARR.eventFail), { e: n.ev.name }), { prio: 3 });
      }
    }
    seenEv.note = n.at;
  }
  const k = S.lastEventStrike;
  if (k && k.at !== seenEv.strike) {
    if (seenEv.strike && fresh(k.at)) {
      let nb = 0; for (const [t, v] of Object.entries(k.losses)) if (!t.startsWith('g')) { floatText(+t, '−' + v, '#ff8a80'); burst(+t, '#ff5252'); if (['eruzione', 'drago'].includes(k.kind) && nb++ < 6) setTimeout(() => explode(+t, 1), nb * 140); }
      if (['eruzione', 'drago'].includes(k.kind)) Audio.play('blasts', 4);
      for (const t of Object.keys(k.losses)) if (t.startsWith('g') && +t.slice(1) === S.me) toast('🐙 Il Kraken ha affondato uno dei tuoi galeoni!', 3500);
      if (S.event && S.lastEventNote && S.lastEventNote.kind !== 'start') { Audio.play((EVENTDEF[k.kind] || {}).sound || 'eruption'); Narrator.say(fill(pickL(NARR.eventStrike), { e: S.event.name, n: S.event.roundsLeft }), { prio: 1 }); }
    }
    seenEv.strike = k.at;
  }
  const f = S.lastEventFight;
  if (f && f.at !== seenEv.fight) {
    if (seenEv.fight && fresh(f.at)) {
      const D = $('#dice');
      D.innerHTML = `<div>${S.event ? S.event.icon : '⚔️'} <b>${esc(pn(f.by))}</b> combatte da ${esc(tname(f.from))}</div><div class="drow">${f.a.map(v => `<div class="die a">${v}</div>`).join('')}<span style="margin:0 6px">vs</span>${f.d.map(v => `<div class="die d" style="background:#6a1b9a">${v}</div>`).join('')}</div><div>Colpi a segno ${f.dealt} · armate perse ${f.lost}</div>`;
      D.classList.remove('on'); void D.offsetWidth; D.classList.add('on'); clearTimeout(showDice.h); showDice.h = setTimeout(() => D.classList.remove('on'), 2800);
      Audio.play('clash', 3); sparks(f.from, '#ffe066', 12);
      if (f.dealt && S.event) floatText(f.from, `💥 ${f.dealt}`, '#ffe066');
      if (f.dealt >= 2 && S.event) Narrator.say(fill(pickL(NARR.eventHit), { e: S.event.name }), { prio: 0 });
    }
    seenEv.fight = f.at;
  }
  if (!seenEv.init) { seenEv.init = true; seenEv.note = seenEv.note || 1; seenEv.strike = seenEv.strike || 1; seenEv.fight = seenEv.fight || 1; }
}
function renderPause() {
  const o = $('#pauseov');
  if (!S.paused) { o.classList.remove('on'); o.dataset.k = ''; return; }
  o.classList.add('on');
  const key = S.paused.by + ':' + S.paused.at; if (o.dataset.k === key) return; o.dataset.k = key;
  $('#pausebox').innerHTML = `<div class="tut"><div class="big">⏸️</div><h2>Partita in pausa</h2><p>Messa in pausa da <b>${esc(pn(S.paused.by))}</b>. Timer, scommesse e bot sono fermi: nessuno perde tempo.</p>
    <div class="btns"><button class="primary" id="resumeBtn">▶️ Riprendi la partita</button></div><button class="ghost" id="pauseChat">💬 Apri la chat</button></div>`;
  $('#resumeBtn').onclick = () => act('resume');
  $('#pauseChat').onclick = () => { o.classList.remove('on'); openDrawer('chat'); };
}
function speakChronicle() {
  const nw = (S.news || []).slice(-6).map(n => n.msg);
  const st = S.players.filter(p => p.alive).slice().sort((a, b) => b.territories - a.territories);
  const lead = st.slice(0, 3).map((p, k) => `${k === 0 ? 'In testa' : k === 1 ? 'segue' : 'poi'} ${p.name} con ${p.territories} territori`).join(', ');
  const parts = [`Cronaca di Eldoria, giro ${S.turnNo || 1}.`].concat(nw.length ? nw : ['Ancora nessuna impresa da raccontare.']).concat(lead ? [lead + '.'] : []);
  if (S.event) parts.push(`Attenzione: ${S.event.name} minaccia il regno, restano ${S.event.roundsLeft} giri per fermarlo.`);
  try { speechSynthesis.cancel(); } catch {}
  parts.forEach(t => Narrator.say(t, { banner: false, prio: 3 }));
  toast('🔊 Il cronista racconta…');
}

/* =========================================================================
   PROFILO, CORONE E ARMERIA
   ========================================================================= */
let PROFILE = null, COSM = null, armTab = 'shape';
fetch('/cosmetics.json').then(r => r.json()).then(d => { COSM = d; }).catch(() => {});
function openProfile() {
  const saved = store.get('eld_profile') || {};
  socket.emit('profile', { id: saved.id, secret: saved.secret, name: store.get('eld_name') || '' }, r => {
    if (!r || !r.ok) return;
    PROFILE = r.profile;
    if (r.secret) store.set('eld_profile', { id: r.profile.id, secret: r.secret });
    renderProfileCard(); if ($('#armory').classList.contains('on')) renderArmory();
  });
}
function renderProfileCard() {
  const el = $('#profcard'); if (!el || !PROFILE) return;
  const e = PROFILE.equip;
  el.innerHTML = `<div class="row" style="align-items:center;gap:10px"><svg viewBox="-20 -20 40 40" width="40" height="40"><path d="${shapePath(e.shape, 0, 0, 13)}" fill="${COLORS[store.get('eld_color') || 'rosso'] || '#d7263d'}" stroke="#fffd" stroke-width="1.6"/><text y="5" font-size="14" text-anchor="middle">${esc(e.emblem)}</text></svg>
    <div style="flex:1"><b>👑 ${PROFILE.crowns} corone</b><div class="muted">${PROFILE.stats.games} partite · ${PROFILE.stats.wins} vittorie</div></div><button id="btnArm">🛡️ Armeria</button></div>`;
  $('#btnArm').onclick = openArmory;
}
function openArmory() { renderArmory(); $('#armory').classList.add('on'); }
function cosmeticPreview(cat, key) {
  const col = (S && me() && COLORS[me().color]) || COLORS[store.get('eld_color') || 'rosso'] || '#d7263d';
  if (cat === 'emblem') return `<div style="font-size:30px;line-height:44px">${esc(key)}</div>`;
  if (cat === 'shape') return `<svg viewBox="-22 -22 44 44" width="44" height="44"><path d="${shapePath(key, 0, 0, 14)}" fill="${col}" stroke="#fffd" stroke-width="1.6"/><text y="5" font-size="13" font-weight="700" fill="${textOn(col)}" text-anchor="middle">7</text></svg>`;
  return `<svg viewBox="0 0 60 44" width="60" height="44"><defs>${patternDefs()}</defs><rect width="60" height="44" rx="8" fill="${col}"/>${key !== 'nessuno' ? `<rect width="60" height="44" rx="8" fill="url(#pat-${key}-${lum(col) > 0.6 ? 'd' : 'l'})" opacity=".35"/>` : ''}</svg>`;
}
function renderArmory() {
  if (!COSM || !PROFILE) { $('#armbox').innerHTML = '<div class="muted">Caricamento…</div>'; return; }
  const cats = { shape: '🛡️ Forme', pattern: '🚩 Stendardi', emblem: '✨ Emblemi' };
  const items = COSM[armTab];
  $('#armbox').innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h2>🛡️ Armeria</h2><button class="ghost" id="armX" style="padding:6px 12px">✕</button></div>
    <div class="muted">Hai <b style="color:var(--gold)">👑 ${PROFILE.crowns} corone</b>. Le guadagni a fine partita: 20 per aver giocato, +60 se vinci, +1 ogni 10 oro rimasto, +10 per ogni avversario eliminato.</div>
    <div class="seg">${Object.entries(cats).map(([k, v]) => `<button data-at="${k}" class="${armTab === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <div class="armgrid">${Object.entries(items).map(([k, it]) => {
      const owned = PROFILE.owned.includes(armTab + ':' + k), eq = PROFILE.equip[armTab] === k;
      return `<button class="armitem ${eq ? 'eq' : ''}" data-ak="${esc(k)}" ${!owned && PROFILE.crowns < it.price ? 'disabled' : ''}>${cosmeticPreview(armTab, k)}<b>${esc(it.name)}</b><span>${eq ? '✅ In uso' : owned ? 'Usa' : `👑 ${it.price}`}</span></button>`;
    }).join('')}</div>
    <div class="muted">Le personalizzazioni si vedono da tutti in partita: forma delle armate, motivo sui tuoi territori ed emblema sulla tua roccaforte.</div>`;
  $('#armX').onclick = () => $('#armory').classList.remove('on');
  $('#armbox').querySelectorAll('[data-at]').forEach(b => b.onclick = () => { armTab = b.dataset.at; renderArmory(); });
  $('#armbox').querySelectorAll('[data-ak]').forEach(b => b.onclick = () => {
    const key = b.dataset.ak, owned = PROFILE.owned.includes(armTab + ':' + key);
    socket.emit('cosmetic', { op: owned ? 'equip' : 'buy', cat: armTab, key }, r => {
      if (r && r.profile) PROFILE = r.profile;
      if (r && !r.ok) toast(r.error); else if (!owned) { Audio.play('fanfare'); toast('Sbloccato! 🎉'); }
      renderArmory(); renderProfileCard();
    });
  });
}
socket.on('reward', r => { PROFILE = r.profile; renderProfileCard(); setTimeout(() => toast(`👑 +${r.crowns} corone! Spendile in Armeria.`, 5000), 1500); });

/* ---------- scelta della mappa ---------- */
let MAPLIST = [], mapThumbs = {};
fetch('/maps.json').then(r => r.json()).then(d => { MAPLIST = d; if (S && S.phase === 'lobby') renderLobby(); }).catch(() => {});
function mapThumb(id) {
  if (mapThumbs[id] && mapThumbs[id] !== 'loading') return mapThumbs[id];
  if (!mapThumbs[id]) { mapThumbs[id] = 'loading'; fetch('/maps/' + id + '.json').then(r => r.json()).then(m => {
    const cc = Object.fromEntries(m.continents.map(c => [c.id, c.color]));
    mapThumbs[id] = `<svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid meet"><rect width="1600" height="1000" fill="#25496c"/>${m.coast.map(c => `<path d="${c.d}" fill="${cc[c.continent]}" stroke="${cc[c.continent]}" stroke-width="14"/>`).join('')}${m.seaLinks.map(l => `<line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}" stroke="#fff" stroke-width="6" stroke-dasharray="14 12" opacity=".7"/>`).join('')}</svg>`;
    if (S && S.phase === 'lobby') renderLobby();
  }).catch(() => {}); }
  return '<div class="muted">…</div>';
}

/* =========================================================================
   BOTTEGA
   ========================================================================= */
function openShop() { renderShop(); $('#shop').classList.add('on'); }
function renderShop() {
  if (!S || !$('#shop')) return;
  const m = me(); const it = m.items || {};
  const open = ['setup', 'muster', 'turn'].includes(S.phase) && m.alive;
  $('#shopbox').innerHTML = `<div class="row" style="justify-content:space-between;align-items:center"><h2>🏪 Bottega</h2><button class="ghost" id="shopX" style="padding:6px 12px">✕</button></div>
    <div class="muted">Hai <b style="color:var(--gold)">💰 ${m.gold} oro</b>. L'oro si vince con le scommesse sulle battaglie, +5 per ogni conquista e +50 per ogni avversario eliminato.</div>
    ${Object.entries(SHOPDEF.items).map(([k, x]) => {
      const have = k === 'drago' ? (m.dragons || 0) : (it[k] || 0);
      return `<div class="shopitem"><div class="ic">${x.icon}</div><div style="flex:1"><b>${esc(x.name)}</b>${have ? ` <span class="tag">ne hai ${have}</span>` : ''}<div class="muted">${esc(x.desc)}</div></div><button class="primary" data-buy="${k}" ${open && m.gold >= x.price ? '' : 'disabled'}>💰 ${x.price}</button></div>`;
    }).join('')}
    <div class="muted">Le truppe comprate si usano durante il tuo turno con i pulsanti sotto la mappa.</div>`;
  $('#shopX').onclick = () => $('#shop').classList.remove('on');
  $('#shopbox').querySelectorAll('[data-buy]').forEach(b => b.onclick = async () => { const r = await act('buy', { item: b.dataset.buy }); if (r.ok) { Audio.play('win'); toast(`${SHOPDEF.items[b.dataset.buy].icon} Acquistato!`); } });
}

/* ---------- telecamera sulle battaglie ---------- */
let seenBattle = 0;
function battleCamera() {
  syncBattleMarks();
  const bts = (S.battles || []).filter(b => b.id > seenBattle);
  if (!bts.length) return;
  seenBattle = Math.max(...bts.map(b => b.id));
  const bt = bts[bts.length - 1];
  FX.declare(bt);
  if (bt.attacker === S.me) return;
  if (prefs.autoCam !== false) {
    const A = MAP.territories[bt.from], B = MAP.territories[bt.to];
    zoomToBox(Math.min(A.x, B.x), Math.min(A.y, B.y), Math.max(A.x, B.x), Math.max(A.y, B.y));
  }
  flashTerr(bt.to); burst(bt.to, '#ff5252');
  if (bt.defender === S.me) vib([120, 60, 120, 60, 200]);
}
function specialFx() {
  const fresh = at => at && Date.now() - (at - (S.serverNow - S._recv)) < 5000;
  const a = S.lastAir;
  if (a && a.at !== seen.air) {
    if (seen.air && fresh(a.at)) {
      const A = MAP.territories[a.from], B = MAP.territories[a.to];
      FX.air(a);
      setTimeout(() => { if (a.kills) floatText(a.to, '💥 −' + a.kills, '#ffb347'); if (a.shot) floatText(a.to, '🦅 abbattuto!', '#ff8a80', -40); }, 1300);
      const D = $('#dice');
      D.innerHTML = `<div>🦅 Attacco aereo di <b>${esc(S.players[a.by].name)}</b> su ${esc(tname(a.to))}</div><div class="drow">${a.dice.map(v => `<div class="die ${v >= 4 ? 'a win' : v === 1 ? 'd' : 'a x'}">${v}</div>`).join('')}</div><div>${a.kills} armate distrutte${a.shot ? ' · squadriglia abbattuta!' : ''}</div>`;
      D.classList.remove('on'); void D.offsetWidth; D.classList.add('on'); clearTimeout(showDice.h); showDice.h = setTimeout(() => D.classList.remove('on'), 3200);
      if (a.defender === S.me && prefs.autoCam !== false) zoomToBox(Math.min(A.x, B.x), Math.min(A.y, B.y), Math.max(A.x, B.x), Math.max(A.y, B.y));
    }
    seen.air = a.at || 1;
  }
  const sp = S.lastSpecial;
  if (sp && sp.at !== seen.spec) {
    if (seen.spec && fresh(sp.at)) { floatText(sp.to, sp.kind === 'mago' ? '🧙 +4' : '🗿', '#b388ff', -36); burst(sp.to, '#b388ff'); sparks(sp.to, '#b388ff', 12); FX.special(sp); }
    seen.spec = sp.at || 1;
  }
  if (!seen.air) seen.air = 1; if (!seen.spec) seen.spec = 1;
}

/* =========================================================================
   CRONACA EPICA E RIEPILOGO "MENTRE ERI VIA"
   ========================================================================= */
let newsQueue = [], newsShowing = false, seenNewsId = null;
function runNews() {
  const list = S.news || [];
  const maxId = list.length ? list[list.length - 1].id : 0;
  if (seenNewsId === null) { seenNewsId = maxId; return; }
  for (const n of list) if (n.id > seenNewsId) { newsQueue.push(n); Narrator.say(n.msg, { banner: false, prio: 2 }); }
  seenNewsId = Math.max(seenNewsId, maxId);
  if (!newsShowing) showNextNews();
}
function showNextNews() {
  const n = newsQueue.shift(); const el = $('#news');
  if (!n) { newsShowing = false; el.classList.remove('on'); return; }
  newsShowing = true; el.textContent = n.msg; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  el.classList.toggle('narr', n.msg.startsWith('🎙️'));
  if (!n.msg.startsWith('🎙️')) Audio.play('news');
  setTimeout(showNextNews, newsQueue.length > 2 ? 1800 : 3600);
}
const seenKey = () => 'eld_seen_' + S.code;
let lastSeenSave = 0, recapChecked = false, hiddenAt = 0;
function saveSeen(force) {
  if (!S || !S.owner || document.visibilityState !== 'visible') return;
  if (!force && Date.now() - lastSeenSave < 3000) return;
  if (!recapChecked) return;
  lastSeenSave = Date.now();
  store.set(seenKey(), { at: Date.now(), mine: S.owner.map((o, t) => o === S.me ? t : -1).filter(t => t >= 0), newsId: (S.news || []).slice(-1)[0]?.id || 0, turnNo: S.turnNo, armies: me()?.armies || 0 });
}
function checkRecap() {
  if (!S || !S.owner || S.phase === 'lobby') return;
  const prev = store.get(seenKey());
  recapChecked = true;
  if (!prev || Date.now() - prev.at < 60000) { saveSeen(true); return; }
  const nowMine = new Set(S.owner.map((o, t) => o === S.me ? t : -1).filter(t => t >= 0));
  const lost = prev.mine.filter(t => !nowMine.has(t)), gained = [...nowMine].filter(t => !prev.mine.includes(t));
  const news = (S.news || []).filter(n => n.id > prev.newsId).slice(-4);
  const rounds = (S.turnNo || 0) - (prev.turnNo || 0);
  if (!lost.length && !gained.length && !news.length && rounds <= 0) { saveSeen(true); return; }
  const mins = Math.round((Date.now() - prev.at) / 60000);
  const lostBy = lost.map(t => `${esc(tname(t))} <span class="muted">(ora di ${esc(S.players[S.owner[t]].name)})</span>`);
  $('#recapbox').innerHTML = `<h2 style="text-align:center">📜 Mentre eri via</h2>
    <div class="muted" style="text-align:center">${mins < 60 ? mins + ' minuti' : Math.round(mins / 60) + ' ore'} · ${rounds > 0 ? `${rounds} ${rounds === 1 ? 'giro' : 'giri'} giocati` : 'stesso giro'}</div>
    ${lost.length ? `<div class="box"><b>🏴 Hai perso ${lost.length} territor${lost.length === 1 ? 'io' : 'i'}</b><span>${lostBy.slice(0, 5).join('<br>')}${lost.length > 5 ? '<br>…' : ''}</span></div>` : ''}
    ${gained.length ? `<div class="box"><b>🏰 Hai conquistato ${gained.length} territor${gained.length === 1 ? 'io' : 'i'}</b><span class="muted">${gained.slice(0, 5).map(t => esc(tname(t))).join(', ')}</span></div>` : ''}
    ${!lost.length && !gained.length ? '<div class="box">🛡️ I tuoi confini hanno retto: nessun territorio perso.</div>' : ''}
    ${news.length ? `<div class="muted">Dalla cronaca:</div>${news.map(n => `<div class="box" style="padding:9px 12px">${esc(n.msg)}</div>`).join('')}` : ''}
    <div class="muted" style="text-align:center">Ora hai ${me().territories} territori e ${me().armies} armate.</div>
    <div class="btns"><button class="primary" id="recapOk">Torna alla battaglia ⚔️</button></div>`;
  $('#recap').classList.add('on');
  $('#recapOk').onclick = () => { $('#recap').classList.remove('on'); saveSeen(true); };
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { saveSeen(true); hiddenAt = Date.now(); }
  else if (hiddenAt && Date.now() - hiddenAt > 60000) { recapChecked = false; setTimeout(checkRecap, 800); }
});

/* =========================================================================
   DRAWER: obiettivo, carte, chat, giocatori, diario, opzioni
   ========================================================================= */
function openDrawer(t) { tab = t || tab; $('#drawer').classList.add('on'); renderDrawer(); }
$('#btnMenu').onclick = () => openDrawer(['cards', 'chat'].includes(tab) ? 'obj' : tab);
$('#btnCards').onclick = () => openDrawer('cards');
$('#btnChat').onclick = () => openDrawer('chat');
$('#btnShop').onclick = () => openShop();
$('#closeDrawer').onclick = () => $('#drawer').classList.remove('on');
$('#drawer').onclick = e => { if (e.target.id === 'drawer') $('#drawer').classList.remove('on'); };
document.querySelectorAll('.tabs [data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderDrawer(); });

function renderDrawer() {
  const open = $('#drawer').classList.contains('on');
  if (open && tab === 'chat') unread = 0;
  [$('#nchat'), $('#nchat2')].forEach(e => { e.style.display = unread ? '' : 'none'; e.textContent = unread; });
  if (!open || !S) return;
  document.querySelectorAll('.tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const B = $('#tabbody'); let h = '';
  const m = me();
  if (tab === 'obj') {
    h = `<div class="muted">Il tuo obiettivo segreto</div><div class="obj">🎯 ${esc(S.myObjective || '')}</div>`;
    if (S.settings.factions && m.faction && FACTIONS[m.faction]) { const f = FACTIONS[m.faction]; h += `<div class="box"><b>${f.icon} ${esc(f.name)}</b><span class="muted">${esc(f.desc)} Draghi rimasti: ${m.dragons} 🐉</span></div>`; }
    if (S.settings.teams) h += `<div class="box"><b>La tua squadra (Sq. ${m.team})</b><span class="muted">${S.players.filter(p => p.team === m.team).map(p => esc(p.name)).join(', ')}</span></div>`;
    h += `<h3 style="margin-top:6px">Regni e bonus</h3><table><tr><th>Regno</th><th>Terr.</th><th>Bonus</th><th>Tuoi</th></tr>${MAP.continents.map(c => {
      const n = c.territories.filter(t => S.owner[t] === S.me).length;
      return `<tr><td><span class="dot" style="width:12px;height:12px;background:${c.color}"></span> ${esc(c.name.split(',')[0])}</td><td>${c.territories.length}</td><td>+${c.bonus}</td><td>${n}${n === c.territories.length ? ' ✅' : ''}</td></tr>`;
    }).join('')}</table>`;
    h += `<div class="muted">Rinforzi: 1 armata ogni 3 territori + bonus dei regni posseduti interamente.</div>`;
  } else if (tab === 'cards') {
    const cards = S.myCards || [];
    const canTrade = (myTurn() && myPh() === 'reinforce') || (S.phase === 'muster' && S.muster?.[S.me] && !S.muster[S.me].ready);
    h = S.settings.escalating ? `<div class="box"><span>Valore del prossimo tris: <b style="color:var(--gold)">${S.nextTrade}</b> armate (sale a ogni tris giocato).</span></div>`
      : `<div class="muted">Tris: 3 Draghi 🐉 = 4 · 3 Fanti 🛡️ = 6 · 3 Cavalieri 🐎 = 8 · uno per tipo = 10 · Jolly ⭐ + 2 uguali = 12</div>`;
    h += cards.length ? `<div class="cardgrid">${cards.map((c, i) => `<div class="gcard ${selCards.includes(i) ? 'sel' : ''} ${c.t >= 0 && S.owner[c.t] === S.me ? 'own' : ''}" data-ci="${i}"><div class="sym">${SYM[c.s]}</div><div class="tn">${c.t >= 0 ? esc(tname(c.t)) : 'JOLLY'}</div><div style="color:#6b5530;font-size:11px">${SYMN[c.s]}</div></div>`).join('')}</div>`
      : `<div class="muted">Non hai carte. Ne peschi una alla fine di ogni turno in cui conquisti almeno un territorio.</div>`;
    if (cards.length) h += `<button class="primary" id="trade" ${canTrade && selCards.length === 3 ? '' : 'disabled'}>Gioca il tris selezionato</button><div class="muted">${canTrade ? 'Seleziona 3 carte.' : 'Puoi giocare un tris solo mentre schieri i rinforzi.'} Bordo verde = territorio tuo (+2 armate lì).</div>`;
  } else if (tab === 'chat') {
    const others = S.players.filter((p, i) => i !== S.me && !p.bot);
    if (dmTo && !others.some(p => p.id === dmTo)) dmTo = null;
    const dmName = dmTo ? S.players.find(p => p.id === dmTo).name : '';
    h = `<div class="dmbar"><button data-dm="" class="${dmTo ? '' : 'on'}">📢 Tutti</button>${others.map(p => `<button data-dm="${esc(p.id)}" class="${dmTo === p.id ? 'on' : ''}"><span class="dot" style="width:10px;height:10px;background:${COLORS[p.color]}"></span> ${esc(p.name)}${dmUnread[p.id] ? ` <span class="tag" style="background:var(--accent)">${dmUnread[p.id]}</span>` : ''}</button>`).join('')}</div>
      ${dmTo ? `<div class="muted">🔒 Conversazione privata con <b>${esc(dmName)}</b>: gli altri non la vedono.</div>` : ''}
      <div class="chatlist" id="chatlist"></div>
      <div class="reacts">${(dmTo ? ['🤝 Tregua?', '⚔️ Alleanza?', '🙏 Non attaccarmi', '🎯 Attacchiamo insieme', '😈 Patto rotto'] : ['👍', '😂', '😱', '😡', '🤝', '⚔️', '🐉', '👑', '🙏', '💀']).map(e => `<button data-re="${esc(e)}" style="${dmTo ? 'font-size:13px' : ''}">${esc(e)}</button>`).join('')}</div>
      <div class="chatin"><input id="chatin" maxlength="240" placeholder="${dmTo ? 'Messaggio privato a ' + esc(dmName) + '…' : 'Messaggio a tutti… (alleanze, minacce, scuse)'}"><button id="chatsend" class="primary">➤</button></div>`;
  } else if (tab === 'diplo') {
    h = renderDiplomacy();
  } else if (tab === 'players') {
    h = `<table><tr><th></th><th>Giocatore</th><th>Terr.</th><th>Armate</th><th>🃏</th><th>💰</th></tr>${S.players.map((p, i) => {
      const f = S.settings.factions && FACTIONS[p.faction];
      return `<tr style="${p.alive ? '' : 'opacity:.4'}"><td><span class="dot" style="background:${COLORS[p.color]}"></span></td><td>${i === S.current ? '▶ ' : ''}${esc(emb(p))}${esc(p.name)}${i === S.me ? ' (tu)' : ''}${f ? ' ' + f.icon : ''}${S.settings.teams ? ` <span class="tag">Sq.${p.team}</span>` : ''}${i !== S.me && allyWith(i) ? ' 🤝' : ''}${(S.pacts || []).some(x => !x.mine && (x.a === i || x.b === i)) ? ' 📜' : ''}${p.alive ? '' : ' ☠'}${p.left ? ' 🏳' : ''}${p.autopilot && !p.bot ? ' 🤖' : ''}${p.connected || p.bot ? '' : ' 📴'}</td><td>${p.territories}</td><td>${p.armies}</td><td>${p.cards}</td><td>${p.gold ?? ''}</td></tr>`;
    }).join('')}</table><div class="muted">💰 = oro delle scommesse: si punta sulle battaglie degli altri mentre si aspetta.</div>`;
  } else if (tab === 'log') {
    const nw = (S.news || []).slice().reverse();
    h = `<div class="row" style="justify-content:space-between;align-items:center"><h3>📯 Cronaca di Eldoria</h3><button id="listenChron">🔊 Ascolta</button></div><div class="log">${nw.length ? nw.map(l => `<div style="border-left:3px solid var(--gold)">${esc(l.msg)}</div>`).join('') : '<div class="muted">Ancora nessuna impresa degna di nota.</div>'}</div>
      <details><summary class="muted" style="cursor:pointer;padding:6px 0">Diario dettagliato delle mosse</summary><div class="log">${S.log.slice().reverse().map(l => `<div>${esc(l.msg)}</div>`).join('')}</div></details>`;
  } else if (tab === 'opts') {
    const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    h = `<label class="check"><input type="checkbox" id="oSfx" ${prefs.sfx ? 'checked' : ''}><span>🔊 Effetti sonori</span></label>
      <label class="check"><input type="checkbox" id="oMusic" ${prefs.music ? 'checked' : ''}><span>🎵 Musica di sottofondo</span></label>
      <label class="check"><input type="checkbox" id="oVoice" ${prefs.voice !== false ? 'checked' : ''}><span>🎙️ Narratore a voce<small>Annuncia battaglie, conquiste e imprese</small></span></label>
      <label class="check"><input type="checkbox" id="oCam" ${prefs.autoCam !== false ? 'checked' : ''}><span>🎥 Porta la mappa sulle battaglie</span></label>
      <div class="box"><b>🔔 Notifiche "è il tuo turno"</b>
        <span class="muted">${pushOk ? (S.hasPush ? 'Attive su questo dispositivo: ti avvisiamo anche a schermo spento.' : 'Ricevi un avviso quando tocca a te, anche con il telefono bloccato.') : (isIOS ? 'Su iPhone funzionano solo dopo aver aggiunto il gioco alla schermata Home (Condividi ⬆️ → Aggiungi alla schermata Home).' : 'Questo browser non supporta le notifiche.')}</span>
        ${pushOk ? `<button id="oPush" ${S.hasPush ? '' : 'class="primary"'}>${S.hasPush ? 'Invia di nuovo l\'iscrizione' : 'Attiva le notifiche'}</button>` : ''}</div>
      ${['setup', 'muster', 'turn'].includes(S.phase) ? `<div class="btns"><button id="oPause">⏸️ Metti in pausa</button>${isHost() ? '<button class="danger" id="oEnd">🏁 Termina ora</button>' : ''}</div>` : ''}
      <button id="oInstall">📲 Installa come app</button>
      <button id="oTut">📖 Come si gioca</button>
      <button id="oHome" class="ghost">🏠 Torna alla home (puoi rientrare)</button>
      ${S.phase !== 'over' && m.alive && !m.left ? '<button class="danger" id="forfeit">🏳 Abbandona la partita</button>' : ''}`;
  }
  B.innerHTML = h;
  if (tab === 'chat') { B.querySelectorAll('[data-dm]').forEach(b => b.onclick = () => { dmTo = b.dataset.dm || null; if (dmTo) dmUnread[dmTo] = 0; renderDrawer(); }); renderChatInto($('#chatlist')); const i = $('#chatin'); $('#chatsend').onclick = () => sendChat(i); i.onkeydown = e => { if (e.key === 'Enter') sendChat(i); }; B.querySelectorAll('[data-re]').forEach(b => b.onclick = () => sendChat(null, b.dataset.re)); B.scrollTop = B.scrollHeight; }
  B.querySelectorAll('[data-ci]').forEach(e => e.onclick = () => { const i = +e.dataset.ci; selCards = selCards.includes(i) ? selCards.filter(x => x !== i) : [...selCards, i].slice(-3); renderDrawer(); });
  if (tab === 'diplo') bindDiplomacy(B);
  const lc = B.querySelector('#listenChron'); if (lc) lc.onclick = speakChronicle;
  const on = (id, f) => { const e = B.querySelector('#' + id); if (e) e.onclick = f; };
  on('trade', async () => { const r = await act('trade', { cards: selCards }); if (r.ok) { selCards = []; $('#drawer').classList.remove('on'); Audio.play('win'); } });
  on('forfeit', () => { if (confirm('Vuoi davvero abbandonare? Un bot prenderà il tuo posto.')) act('forfeit'); });
  on('oPush', enablePush);
  on('oPause', () => { act('pause'); $('#drawer').classList.remove('on'); });
  on('oEnd', () => { if (confirm('Terminare la partita adesso? Vince chi controlla più territori (a parità, più armate).')) { act('endGame'); $('#drawer').classList.remove('on'); } });
  on('oInstall', install);
  on('oTut', openTutorial);
  on('oHome', () => { inRoom = false; location.href = location.pathname; });
  const sfx = B.querySelector('#oSfx'); if (sfx) sfx.onchange = () => { prefs.sfx = sfx.checked; store.set('eld_prefs', prefs); };
  const ov = B.querySelector('#oVoice'); if (ov) ov.onchange = () => { prefs.voice = ov.checked; store.set('eld_prefs', prefs); if (ov.checked) Narrator.say('Il narratore è con voi, comandanti!', { banner: false, prio: 3 }); else try { speechSynthesis.cancel(); } catch {} };
  const oc = B.querySelector('#oCam'); if (oc) oc.onchange = () => { prefs.autoCam = oc.checked; store.set('eld_prefs', prefs); };
  const mu = B.querySelector('#oMusic'); if (mu) mu.onchange = () => { prefs.music = mu.checked; store.set('eld_prefs', prefs); Audio.unlock(); Audio.music(prefs.music); };
}

/* ---------- chat ---------- */
const onlyEmoji = s => /^(\p{Extended_Pictographic}|️|‍|\s){1,6}$/u.test(s);
function renderChatInto(el, limit = 120) {
  if (!el || !S) return;
  const myId = S.players[S.me]?.id;
  const inLobby = el.id === 'lchat';
  const list = chat.filter(m => inLobby ? !m.to : (dmTo ? (m.to && ((m.from === myId && m.to === dmTo) || (m.from === dmTo && m.to === myId))) : !m.to));
  el.innerHTML = list.slice(-limit).map(m => {
    const p = S.players.find(x => x.id === m.from); const mineM = p && S.players[S.me] && p.id === S.players[S.me].id;
    return `<div class="cmsg ${mineM ? 'me' : ''} ${onlyEmoji(m.text) ? 'big' : ''}">${mineM ? '' : `<div class="who" style="color:${p ? COLORS[p.color] : '#aaa'}">${esc(p ? p.name : 'Ex giocatore')}</div>`}${esc(m.text)}</div>`;
  }).join('') || '<div class="muted">Nessun messaggio. Rompi il ghiaccio!</div>';
  el.scrollTop = el.scrollHeight;
}
function sendChat(input, text) {
  const t = (text ?? input.value).trim(); if (!t) return;
  const inLobby = input && input.id === 'lchatin';
  socket.emit('chat', { text: t, to: inLobby ? null : dmTo }, r => { if (r && !r.ok) toast(r.error); });
  if (input) input.value = '';
}
socket.on('chatHistory', list => { chat = list; if (S) { renderDrawer(); if (S.phase === 'lobby') renderChatInto($('#lchat'), 30); } });
socket.on('chat', m => {
  chat.push(m); if (chat.length > 200) chat.shift();
  const mineM = S && S.players[S.me] && m.from === S.players[S.me].id;
  const conv = m.to ? (mineM ? m.to : m.from) : null;
  const viewing = S && ((S.phase === 'lobby' && !m.to) || ($('#drawer').classList.contains('on') && tab === 'chat' && dmTo === conv));
  if (!mineM && !viewing) { unread++; if (conv) dmUnread[conv] = (dmUnread[conv] || 0) + 1; const p = S && S.players.find(x => x.id === m.from); toast(`${m.to ? '🔒' : '💬'} ${p ? p.name : ''}: ${m.text}`, 3500); }
  if (!mineM) Audio.play('chat');
  if (S && S.phase === 'lobby') renderChatInto($('#lchat'), 30); else renderDrawer();
});

/* ---------- notifiche push ---------- */
function b64ToU8(s) { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map(c => c.charCodeAt(0))); }
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Permesso negato: puoi riattivarlo dalle impostazioni del browser.', 4000);
    const reg = await navigator.serviceWorker.ready;
    const { key } = await fetch('/vapid').then(r => r.json());
    if (!key) return toast('Il server non ha le notifiche attive.');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
    const r = await act('pushSub', { sub: sub.toJSON() });
    if (r.ok) toast('🔔 Notifiche attivate!');
  } catch (e) { toast('Impossibile attivare le notifiche: ' + e.message, 4000); }
}

/* =========================================================================
   TUTORIAL
   ========================================================================= */
const TUT = [
  ['🏰', 'Benvenuto a Eldoria', 'Tre mappe da scegliere, fino a 12 condottieri. Ognuno gioca dal proprio telefono. Il tuo colore è il cerchio con il numero: indica quante armate hai in ogni territorio.'],
  ['🎯', 'Il tuo obiettivo', 'All\'inizio ricevi un obiettivo segreto (conquistare territori o regni, oppure distruggere un avversario). Lo trovi nel menu ☰. Chi lo completa per primo vince.'],
  ['🛡️', 'Rinforzi', 'A inizio turno ricevi 1 armata ogni 3 territori, più un bonus per ogni regno che possiedi tutto. Tocca i tuoi territori per schierarle. Con 3 carte giuste fai un tris e ottieni armate extra.'],
  ['🎲', 'Attacco', 'Tocca un tuo territorio con almeno 2 armate e poi un nemico confinante (anche via mare, linee tratteggiate). Gli altri hanno qualche secondo per scommettere, poi tocchi il grande pulsante (o scuoti il telefono) per lanciare i dadi. Si confrontano dal più alto e il pareggio va al difensore.'],
  ['🔮', 'Scommesse e bottega', 'Quando un altro attacca la mappa ti porta sulla battaglia: punta oro sul Sì o sul No. Con l\'oro compri in bottega 🏪 grifoni per attacchi aerei, galeoni per sbarchi lontani, draghi, golem e maghi.'],
  ['🏴', 'Conquista e carte', 'Se svuoti un territorio nemico è tuo: scegli quante armate portarci. Se conquisti almeno un territorio nel turno, peschi una carta.'],
  ['🚶', 'Spostamento', 'Alla fine puoi fare un solo spostamento di armate tra due tuoi territori confinanti, poi il turno passa.'],
  ['📱', 'Comandi', 'Pizzica per zoomare e trascina per muoverti. Tieni premuto un territorio per i dettagli. 🎯 ti porta al fronte, 💬 apre la chat. Attiva le notifiche dal menu ⚙️ per sapere quando tocca a te.'],
];
let tutI = 0;
function openTutorial() { tutI = 0; drawTut(); $('#tutorial').classList.add('on'); }
function drawTut() {
  const [ic, ti, tx] = TUT[tutI];
  $('#tutbox').innerHTML = `<div class="tut"><div class="big">${ic}</div><h2>${ti}</h2><p>${tx}</p><div class="dots">${TUT.map((_, k) => `<i class="${k === tutI ? 'on' : ''}"></i>`).join('')}</div>
    <div class="btns"><button class="ghost" id="tutSkip">${tutI === TUT.length - 1 ? 'Chiudi' : 'Salta'}</button>${tutI > 0 ? '<button id="tutPrev">←</button>' : ''}${tutI < TUT.length - 1 ? '<button class="primary" id="tutNext">Avanti →</button>' : '<button class="primary" id="tutEnd">Si combatte! ⚔️</button>'}</div></div>`;
  const close = () => { $('#tutorial').classList.remove('on'); store.set('eld_tut', true); };
  $('#tutSkip').onclick = close;
  if ($('#tutEnd')) $('#tutEnd').onclick = close;
  if ($('#tutNext')) $('#tutNext').onclick = () => { tutI++; drawTut(); };
  if ($('#tutPrev')) $('#tutPrev').onclick = () => { tutI--; drawTut(); };
}
function maybeFirstTutorial() { if (!store.get('eld_tut')) openTutorial(); }

/* =========================================================================
   STATO DAL SERVER
   ========================================================================= */
socket.on('state', st => {
  st._recv = Date.now();
  if (st.me === undefined) { store.set('eld_sess', null); S = null; show('home'); $('#homeErr').textContent = 'Non fai più parte di questa stanza.'; return; }
  const prev = S;
  if (prev && st.phase === 'setup' && prev.armies) st.armies.forEach((n, t) => { if (st.owner[t] === st.me) for (let k = prev.armies[t]; k < n; k++) lastPlaced.push(t); });
  if (prev && prev.phase !== 'lobby' && st.phase === 'lobby') { seen = { attack: 0, move: 0, dragon: 0 }; $('#over').dataset.shown = ''; }
  S = st;
  const prevMine = prev && prev.phase === 'turn' && prev.tp && prev.tp[prev.me];
  const nowMine = MY();
  if (!nowMine || !prevMine || (prev.turnNo !== S.turnNo) || (prev.active || []).join() !== (S.active || []).join()) { if (!(nowMine && prevMine)) clearSel(); }
  if (nowMine) planMode = false;
  if (nowMine && nowMine.phase !== 'done' && (!prevMine || prev.turnNo !== S.turnNo || (prev.active || []).join() !== (S.active || []).join())) { toast(S.teamSim ? '⚔️ Tocca alla tua squadra!' : '⚔️ È il tuo turno!'); vib(200); Audio.play('turn'); FX.myTurn(); ghosts = {}; }
  if (prev && S.phase === 'muster' && prev.phase !== 'muster' && S.muster?.[S.me]) { toast('⚡ Tutti schierano i rinforzi!'); vib(120); Audio.play('turn'); }
  if (prev && S.phase === 'setup' && S.settings.placement === 'turni' && S.current === S.me && prev.current !== S.me) { Audio.play('turn'); vib(120); }
  if (prev && prev.phase === 'lobby' && S.phase === 'setup') Audio.play('fanfare');
  if (prev && (prev.active || []).join() !== (S.active || []).join()) ghosts = {};
  if (sel.src !== null && S.owner && S.owner[sel.src] !== S.me) clearSel();
  if (sel.tgt !== null && myPh() === 'attack' && S.owner[sel.tgt] === S.me) { sel = { src: sel.tgt, tgt: null }; if (S.armies[sel.src] < 2) clearSel(); }
  if (sel.src !== null && myPh() === 'attack' && S.armies[sel.src] < 2) clearSel();
  if (dragonMode && (myPh() !== 'attack' || !me().dragons)) dragonMode = false;
  if (prev) for (const br of (S.betResults || [])) if (br.bettor === S.me && br.at > (seen.bet || 0) && (!prev.betResults || !prev.betResults.some(x => x.at === br.at && x.bettor === br.bettor))) {
    toast(br.win ? `🔮 Scommessa vinta su ${tname(br.to)}: +${br.amount} oro!` : `🔮 Scommessa persa su ${tname(br.to)} (−${br.stake} oro).`, 3500); Audio.play(br.win ? 'win' : 'hit');
  }
  seen.bet = Math.max(seen.bet || 0, ...(S.betResults || []).map(b => b.at), 0);
  if (!prev && S.code) { loadPlan(); seenBattle = Math.max(0, ...(S.battles || []).map(b => b.id - 1)); }
  const elim = S.log.filter(l => l.msg.startsWith('☠')).length;
  if (prev && elim > (seen.elim || 0)) { const last = S.log.filter(l => l.msg.startsWith('☠')).slice(-1)[0]; const nm = last ? last.msg.replace(/^☠ /, '').split(' è stato')[0] : ''; FX.eliminated(nm); }
  seen.elim = elim;
  render();
  if (!recapChecked && S.phase !== 'lobby' && MAP) setTimeout(checkRecap, 600);
});
socket.on('disconnect', () => toast('Connessione persa, riconnessione…', 4000));

// la mappa si carica quando arriva lo stato (ogni partita può avere la sua)

/* =========================================================================
   STRISCIA DEI GIOCATORI (simbolo, ricchezze, proprietà) E LADRO
   ========================================================================= */
function pIcon(p, size = 26) {
  const f = p.faction && FACTIONS[p.faction];
  const sym = (p.look && p.look.emblem) || (f ? f.icon : '');
  return `<svg viewBox="-20 -20 40 40" width="${size}" height="${size}"><path d="${shapePath((p.look || {}).shape || 'cerchio', 0, 0, 15)}" fill="${COLORS[p.color]}" stroke="#fffc" stroke-width="1.6"/><text y="6" font-size="16" text-anchor="middle">${esc(sym)}</text></svg>`;
}
function propsOf(p, i) {
  const it = p.items || {}, out = [];
  for (const [k, x] of Object.entries(SHOPDEF.items || {})) { const n = k === 'drago' ? p.dragons || 0 : it[k] || 0; if (n) out.push([x.icon, n, x.name]); }
  const gl = Object.values(S.golems || {}).filter(o => o === i).length;
  if (gl) out.push(['🏯', gl, 'Golem a guardia']);
  return out;
}
function renderStrip() {
  const el = $('#pstrip'); if (!el) return;
  if (!S.owner || S.phase === 'lobby') { el.innerHTML = ''; return; }
  const act0 = S.phase === 'turn' ? (S.active || []) : [S.current];
  const order = S.players.map((p, i) => i).filter(i => !S.players[i].left || S.players[i].alive).sort((a, b) => (b === S.me) - (a === S.me));
  const html = order.map(i => {
    const p = S.players[i], on = act0.includes(i) && S.phase === 'turn';
    const pr = propsOf(p, i).slice(0, 3).map(([ic, n]) => `${ic}${n > 1 ? n : ''}`).join('');
    return `<button class="pchip${on ? ' on' : ''}${p.alive ? '' : ' dead'}${i === S.me ? ' me' : ''}" data-pc="${i}" style="--c:${COLORS[p.color]}">${pIcon(p, 24)}<span class="pc-t"><b>${esc(p.name.slice(0, 9))}</b><span>💰${p.gold}${S.settings.shop ? '' : ''} · 🏰${p.territories} · ⚔️${p.armies}${p.cards ? ' · 🃏' + p.cards : ''}${pr ? ' · ' + pr : ''}</span></span></button>`;
  }).join('');
  if (el.dataset.h === html) return; el.dataset.h = html; el.innerHTML = html;
  el.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => openPCard(+b.dataset.pc));
}
function openPCard(i) {
  const p = S.players[i]; if (!p) return;
  const f = p.faction && FACTIONS[p.faction];
  const conts = (MAP.continents || []).filter(c => c.territories.every(t => S.owner[t] === i)).map(c => c.name);
  const props = propsOf(p, i);
  const myT = MY(), canThief = i !== S.me && p.alive && (me().items || {}).ladro && myT && ['reinforce', 'attack', 'fortify'].includes(myT.phase) && !myT.thiefUsed;
  const terrs = S.owner.map((o, t) => o === i ? t : -1).filter(t => t >= 0).sort((a, b) => S.armies[b] - S.armies[a]);
  $('#pcardbox').innerHTML = `<div class="row" style="align-items:center;gap:10px">${pIcon(p, 44)}<div style="flex:1"><h2 style="margin:0">${esc(p.name)}${i === S.me ? ' <span class="muted">(tu)</span>' : ''}</h2><div class="muted">${f ? f.icon + ' ' + esc(f.name) : ''}${p.team ? ' · Squadra ' + p.team : ''}${p.alive ? '' : ' · ☠️ eliminato'}${allyWith(i) ? ' · 🤝 alleato' : ''}</div></div><button class="ghost" id="pcX" style="padding:6px 12px">✕</button></div>
    <div class="pstats"><div><b>💰 ${p.gold}</b><span>oro</span></div><div><b>🏰 ${p.territories}</b><span>territori</span></div><div><b>⚔️ ${p.armies}</b><span>armate</span></div><div><b>🃏 ${p.cards}</b><span>carte</span></div></div>
    ${conts.length ? `<div class="muted">👑 Continenti: <b>${conts.map(esc).join(', ')}</b></div>` : ''}
    <div><b>Proprietà</b><div class="props">${props.length ? props.map(([ic, n, nm]) => `<span class="tag">${ic} ${esc(nm)} ×${n}</span>`).join('') : '<span class="muted">Nessuna truppa speciale.</span>'}</div></div>
    <div><b>Territori più forti</b><div class="props">${terrs.slice(0, 6).map(t => `<span class="tag" data-goto="${t}">${esc(tname(t))} · ${S.armies[t]}</span>`).join('') || '<span class="muted">—</span>'}</div></div>
    ${canThief ? `<button class="danger" id="pcThief">🦹 Manda un ladro da ${esc(p.name)}</button>` : i !== S.me && p.alive && S.settings.shop ? `<div class="muted">🦹 Con una Carta Ladro (bottega, 💰${(SHOPDEF.items.ladro || {}).price || 45}) puoi derubarlo durante il tuo turno.</div>` : ''}`;
  $('#pcard').classList.add('on');
  $('#pcX').onclick = () => $('#pcard').classList.remove('on');
  $('#pcardbox').querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { $('#pcard').classList.remove('on'); const T = MAP.territories[+b.dataset.goto]; zoomToBox(T.x - 160, T.y - 120, T.x + 160, T.y + 120); });
  const tb = $('#pcThief');
  if (tb) tb.onclick = () => {
    $('#pcard').classList.remove('on');
    special = 'thief'; dragonMode = false; sel = { src: null, tgt: null };
    const ts = [...specialTargets()].filter(t => S.owner[t] === i);
    if (!ts.length) { special = null; return toast(`Nessun territorio di ${p.name} confina con i tuoi.`); }
    const xs = ts.map(t => MAP.territories[t]);
    zoomToBox(Math.min(...xs.map(T => T.x)) - 120, Math.min(...xs.map(T => T.y)) - 100, Math.max(...xs.map(T => T.x)) + 120, Math.max(...xs.map(T => T.y)) + 100);
    render();
  };
}
let seenThief = 0;
function thiefFx() {
  const x = S.lastThief; if (!x || x.at === seenThief) return;
  const fresh = Date.now() - (x.at - (S.serverNow - S._recv)) < 6000;
  if (seenThief && fresh) {
    const v = { a: pn(x.by), d: pn(x.victim), t: tname(x.to) };
    if (x.ok) {
      Audio.play('thief'); sparks(x.to, '#ffd54f', 14);
      if (x.gold) floatText(x.to, `🦹 −${x.gold}💰`, '#ffd54f');
      if (x.loot) setTimeout(() => floatText(x.to, `${x.loot.icon} rubato`, '#ffe082', -34), 600);
      if (x.territory) setTimeout(() => { floatText(x.to, '🚩 tuo!'.replace('tuo', x.by === S.me ? 'tuo' : pn(x.by)), '#fff', -64); burst(x.to, COLORS[S.players[x.by].color]); }, 1100);
      Narrator.say(fill(pickL(NARR.thief), v), { prio: 1, voice: x.by !== S.me });
      if (x.victim === S.me) { vib([80, 60, 80]); toast(`🦹 ${pn(x.by)} ti ha derubato a ${tname(x.to)}: −${x.gold} oro${x.loot ? ', ' + x.loot.name : ''}${x.territory ? ' e il territorio!' : ''}`, 4500); if (prefs.autoCam !== false) { const T = MAP.territories[x.to]; zoomToBox(T.x - 180, T.y - 130, T.x + 180, T.y + 130); } }
      if (x.by === S.me) toast(`🦹 Colpo riuscito! +${x.gold} oro${x.loot ? ' · ' + x.loot.icon + ' ' + x.loot.name : ''}${x.territory ? ' · e il territorio è tuo!' : ''}`, 4000);
    } else {
      Audio.play('caught'); floatText(x.to, '🚨 Preso!', '#ff8a80');
      Narrator.say(fill(pickL(NARR.caught), v), { prio: 1 });
      if (x.by === S.me) toast(`🚨 Il tuo ladro è stato catturato! ${pn(x.victim)} incassa ${x.bounty} oro di taglia.`, 4000);
      if (x.victim === S.me) toast(`🚨 Hai catturato il ladro di ${pn(x.by)}: +${x.bounty} oro!`, 4000);
    }
    const chip = document.querySelector(`[data-pc="${x.victim}"]`); if (chip) { chip.classList.remove('robbed'); void chip.offsetWidth; chip.classList.add('robbed'); }
  }
  seenThief = x.at || 1;
}

/* ---------- tributo d'oro e pericolo ---------- */
let seenIncome = 0;
function incomeFx() {
  const x = S.lastIncome; if (!x || x.at === seenIncome) return;
  const fresh = Date.now() - (x.at - (S.serverNow - S._recv)) < 8000;
  if (seenIncome && fresh) {
    const mine = x.pay && x.pay[S.me];
    if (mine) {
      const tot = mine.g + mine.help;
      Audio.play('coins', Math.ceil(tot / 5));
      toast(`💰 Tributo del giro: +${tot} oro${mine.conts ? ` (di cui +${mine.conts * 5} dai continenti)` : ''}${mine.help ? ' · 👑 aiuto del re +' + mine.help : ''}`, 3500);
    }
    for (const k of Object.keys(x.pay || {})) { const c = document.querySelector(`[data-pc="${k}"]`); if (c) { c.classList.remove('paid'); void c.offsetWidth; c.classList.add('paid'); } }
  }
  seenIncome = x.at || 1;
}
let dangerAt = 0;
function dangerFx() {
  const m = me(); if (!m || !m.alive || S.phase !== 'turn') return;
  const hit = (S.battles || []).some(b => b.defender === S.me);
  if (hit && m.territories <= 3 && Date.now() - dangerAt > 6000) { dangerAt = Date.now(); Audio.play('heartbeat'); vib([60, 120, 60]); }
}
