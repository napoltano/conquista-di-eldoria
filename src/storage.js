// Salvataggio delle partite: Upstash Redis (gratis, consigliato su Render) oppure file locale.
'use strict';
const fs = require('fs');
const path = require('path');

const URL_ = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const TTL = 60 * 60 * 24 * 21; // le partite inattive spariscono dopo 3 settimane
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'rooms.json');

async function redis(cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

const redisStore = {
  kind: 'Upstash Redis',
  async loadAll() {
    const keys = await redis(['KEYS', 'eld:room:*']);
    if (!keys || !keys.length) return {};
    const vals = await redis(['MGET', ...keys]);
    const out = {};
    keys.forEach((k, i) => { if (vals[i]) try { out[k.slice(9)] = JSON.parse(vals[i]); } catch { /* ignora */ } });
    return out;
  },
  async save(code, obj) { await redis(['SET', 'eld:room:' + code, JSON.stringify(obj), 'EX', String(TTL)]); },
  async remove(code) { await redis(['DEL', 'eld:room:' + code]); },
  async getMeta(k) { const v = await redis(['GET', 'eld:meta:' + k]); return v ? JSON.parse(v) : null; },
  async setMeta(k, v) { await redis(['SET', 'eld:meta:' + k, JSON.stringify(v)]); },
};

function readFile() { try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return { rooms: {}, meta: {} }; } }
let fileCache = null;
function writeFile() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(fileCache));
}
const fileStore = {
  kind: 'file ' + DATA_FILE,
  async loadAll() { fileCache = readFile(); fileCache.rooms ||= {}; fileCache.meta ||= {}; return fileCache.rooms; },
  async save(code, obj) { if (!fileCache) await this.loadAll(); fileCache.rooms[code] = obj; writeFile(); },
  async remove(code) { delete fileCache.rooms[code]; writeFile(); },
  async getMeta(k) { if (!fileCache) await this.loadAll(); return fileCache.meta[k] || null; },
  async setMeta(k, v) { if (!fileCache) await this.loadAll(); fileCache.meta[k] = v; writeFile(); },
};

// Redis "vero" (Render Key Value o qualsiasi Redis): variabile REDIS_URL
const REDIS_URL = process.env.REDIS_URL;
let client = null;
async function rc() {
  if (client) return client;
  const { createClient } = require('redis');
  client = createClient({ url: REDIS_URL, socket: { reconnectStrategy: n => Math.min(n * 200, 5000) } });
  client.on('error', e => console.error('Redis:', e.message));
  await client.connect();
  return client;
}
const nativeStore = {
  kind: 'Redis (REDIS_URL)',
  async loadAll() {
    const c = await rc();
    const keys = await c.keys('eld:room:*');
    if (!keys.length) return {};
    const vals = await c.mGet(keys);
    const out = {};
    keys.forEach((k, i) => { if (vals[i]) try { out[k.slice(9)] = JSON.parse(vals[i]); } catch { /* ignora */ } });
    return out;
  },
  async save(code, obj) { const c = await rc(); await c.set('eld:room:' + code, JSON.stringify(obj), { EX: TTL }); },
  async remove(code) { const c = await rc(); await c.del('eld:room:' + code); },
  async getMeta(k) { const c = await rc(); const v = await c.get('eld:meta:' + k); return v ? JSON.parse(v) : null; },
  async setMeta(k, v) { const c = await rc(); await c.set('eld:meta:' + k, JSON.stringify(v)); },
};

module.exports = REDIS_URL ? nativeStore : (URL_ && TOKEN ? redisStore : fileStore);
