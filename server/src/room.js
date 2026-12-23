// Rooms for friends. Everything goes through here, so nobody sees anyone else's address and it works on any network.
// Each player has a "presence" (a small set of fields); the room passes on only the fields it knows, and only from whoever may set them.
import { DurableObject } from 'cloudflare:workers';
import { Bucket, Referee, MAX_LENGTH, cleanName, cleanRules } from './guard.js';

export const SEATS = 8;
const LIFE = 3 * 3600_000;    // no room lives longer than this
const HOLD = 15_000;          // a dropped player keeps their place for this long
const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

export class Room extends DurableObject {
  room = null;                // { code, host, rules, car, order, start, ends, held: { id: {…, until} }, seat }
  referee = null;
  rate = new Map();

  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking the room
    ctx.blockConcurrencyWhile(async () => { this.room = (await ctx.storage.get('room')) ?? null; });
  }

  people(except) {
    return this.ctx.getWebSockets().filter(ws => ws !== except && ws.readyState === WebSocket.OPEN).map(ws => ({ ws, ...ws.deserializeAttachment() })).filter(p => p.id);
  }
  save() { return this.ctx.storage.put('room', this.room); }
  send(ws, message) { try { ws.send(typeof message === 'string' ? message : JSON.stringify(message)); } catch { /* gone */ } }
  tell(message, except) { const text = JSON.stringify(message); for (const p of this.people(except)) this.send(p.ws, text); }

  async create(code) {
    if (this.room) return false;
    this.room = { code, host: null, rules: null, car: null, held: {}, seat: 0, ends: Date.now() + LIFE };
    await this.save();
    await this.ctx.storage.setAlarm(Date.now() + 30_000); // nobody came: forget it
    return true;
  }

  // what the others see of a player
  presence(p) {
    const o = { n: p.n, k: p.k };
    for (const f of ['q', 'en', 'aus']) if (p[f] != null) o[f] = p[f];
    if (p.id === this.room.host) { o.h = 1; if (this.room.rules) o.cfg = this.room.rules; if (this.room.car) o.car = this.room.car; }
    return o;
  }

  async fetch(request) {
    const query = new URL(request.url).searchParams, [client, server] = Object.values(new WebSocketPair());
    const refuse = why => { server.accept(); server.send(JSON.stringify({ t: 'no', why })); server.close(4004, why); return new Response(null, { status: 101, webSocket: client }); };
    if (!this.room) return refuse('none');
    const key = query.get('key'), held = Object.entries(this.room.held).find(([, h]) => key && h.key === key);
    let old = key && this.people().find(p => p.key === key);
    if (!held && !old && this.people().length + Object.keys(this.room.held).length >= SEATS) return refuse('full');
    let me;
    if (held) { me = { id: held[0], ...held[1] }; delete me.until; delete this.room.held[held[0]]; }
    else if (old) { me = { ...old }; delete me.ws; old.ws.serializeAttachment({}); old.ws.close(4000, 'Replaced'); }
    else me = { id: crypto.randomUUID().slice(0, 8), key: crypto.randomUUID(), n: '?', k: 0, seat: this.room.seat++ };
    this.ctx.acceptWebSocket(server);
    me.aus = null;
    server.serializeAttachment(me);
    if (!this.room.host) this.room.host = me.id;
    await this.save();
    await this.schedule();
    this.judge()?.back(me.id);
    const others = this.people(server), away = Object.entries(this.room.held).map(([id, h]) => ({ id, ...h, aus: 1 }));
    this.send(server, { t: 'hi', me: me.id, key: me.key, code: this.room.code, mine: this.presence(me), people: [...others, ...away].map(p => [p.id, this.presence(p)]) });
    this.tell({ d: me.id, p: { ...this.presence(me), aus: null } }, server);
    return new Response(null, { status: 101, webSocket: client });
  }

  judge() {
    if (!this.room?.car) return this.referee = null;
    if (this.referee?.id !== this.room.car.id) this.referee = new Referee(this.room.car.id, this.room.car.cfg, this.room.car.jug.map(j => j[0]), this.room.start);
    return this.referee;
  }

  async webSocketMessage(ws, text) {
    const me = ws.deserializeAttachment();
    if (!me?.id || !this.room) return;
    let r = this.rate.get(ws);
    if (!r) this.rate.set(ws, r = { bucket: new Bucket(25, 100), dropped: 0 });
    if (!r.bucket.take()) { if (++r.dropped > 200) ws.close(1008, 'Too many messages'); return; }
    if (typeof text !== 'string' || text.length > MAX_LENGTH) return;
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    const out = {}, has = k => Object.hasOwn(m, k), host = me.id === this.room.host;
    let mine = false, room = false;
    if (has('n')) { const n = this.unique(cleanName(m.n), me.id); if (n !== me.n) { me.n = out.n = n; mine = true; } }
    if (int(m.k, 9) && m.k !== me.k) { me.k = out.k = m.k; mine = true; }
    if (has('q')) { me.q = out.q = m.q ? 1 : null; mine = true; }
    if (has('aus')) { me.aus = out.aus = m.aus ? 1 : null; mine = true; }
    if (host && m.cfg) { const c = cleanRules(m.cfg); if (c) { this.room.rules = out.cfg = c; room = true; } }
    if (host && m.car) { const c = this.start(m.car); if (c) { this.room.car = out.car = c; this.room.start = Date.now() + 5000; this.referee = null; this.judge(); room = true; } }
    if (has('en')) { me.en = out.en = m.en != null && m.en === this.room.car?.id ? m.en : null; mine = true; }
    if (mine) ws.serializeAttachment(me);
    if (room) await this.save();
    const judge = this.judge();
    if (judge && has('aus')) if (me.aus) judge.leave(me.id); else judge.back(me.id);
    if (has('p')) {
      if (m.p === null) out.p = null;
      else if (judge) { const p = judge.check(me.id, m.p); if (p) out.p = p; if (judge.out(me.id)) return ws.close(1008, 'Not a fair race'); }
    }
    for (const _ in out) { this.tell({ d: me.id, p: out }, ws); break; }
  }

  // two players never show up with the same name
  unique(name, id) {
    const taken = new Set([...this.people().filter(p => p.id !== id).map(p => p.n), ...Object.entries(this.room.held).filter(([i]) => i !== id).map(([, h]) => h.n)]);
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) { const n = `${name.slice(0, 11)} ${i}`; if (!taken.has(n)) return n; }
  }

  // the host starts the race: only with people from this room, and each with the name the room knows
  start(car) {
    const cfg = cleanRules(car.cfg), names = new Map([...this.people(), ...Object.entries(this.room.held).map(([id, h]) => ({ id, ...h }))].map(p => [p.id, p.n]));
    if (!cfg || typeof car.id !== 'string' || !/^[a-z0-9]{1,8}$/.test(car.id) || car.id === this.room.car?.id || !int(car.sem, 2 ** 31) || !Array.isArray(car.jug) || !car.jug.length || car.jug.length > SEATS) return null;
    const jug = [], seen = new Set();
    for (const j of car.jug) {
      if (!Array.isArray(j) || typeof j[0] !== 'string' || j[0].length > 12 || seen.has(j[0]) || !int(j[1], 9)) return null;
      seen.add(j[0]);
      jug.push([j[0], j[1], names.get(j[0]) ?? cleanName(j[2])]);
    }
    return { id: car.id, sem: car.sem, cfg, jug };
  }

  async webSocketClose(ws, status) { await this.gone(ws, status === 1000 || status === 1008); }
  async webSocketError(ws) { await this.gone(ws, false); }

  // leaving on purpose frees the place at once; a lost connection keeps it for a while
  async gone(ws, forGood) {
    this.rate.delete(ws);
    try { ws.close(); } catch { /* already closed */ }
    const me = ws.deserializeAttachment();
    if (!me?.id || !this.room) return;
    ws.serializeAttachment({});
    this.judge()?.leave(me.id);
    if (forGood) return this.drop(me.id, ws);
    const { id, ...rest } = me;
    this.room.held[id] = { ...rest, until: Date.now() + HOLD };
    await this.save();
    await this.schedule();
    this.tell({ d: id, p: { aus: 1 } }, ws);
  }

  async drop(id, ws) {
    delete this.room.held[id];
    const rest = this.people(ws);
    if (!rest.length && !Object.keys(this.room.held).length) return this.clear();
    const message = { t: 'left', id };
    if (this.room.host === id) {
      const next = rest.sort((a, b) => a.seat - b.seat)[0]?.id ?? Object.keys(this.room.held)[0];
      this.room.host = message.host = next;
      if (this.room.rules) message.cfg = this.room.rules;
    }
    await this.save();
    this.tell(message, ws);
  }

  schedule() {
    const next = Object.values(this.room.held).map(h => h.until);
    return this.ctx.storage.setAlarm(Math.min(this.room.ends, ...next));
  }

  async alarm() {
    if (!this.room) return;
    const now = Date.now();
    if (now >= this.room.ends || !this.people().length && !Object.keys(this.room.held).length) {
      for (const p of this.people()) p.ws.close(1000, 'Room closed');
      return this.clear();
    }
    for (const [id, h] of Object.entries(this.room.held)) if (h.until <= now + 50) { await this.drop(id); if (!this.room) return; }
    await this.schedule();
  }

  async clear() {
    this.room = this.referee = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
