// Server for the online modes of Boxbox!
// Lobby: one object that knows which race is filling up and how often each address knocks. Race: one object per race against strangers; it waits, starts and relays.
// Room (room.js): rooms for friends. Records (records.js): world records. guard.js checks what the players send.
import { DurableObject } from 'cloudflare:workers';
import { Bucket, Referee, MAX_LENGTH, network } from './guard.js';
import { records } from './records.js';
export { Room } from './room.js';
export { Records } from './records.js';

const SEATS = 8;
const WAIT = 29_000;          // longest wait before the start
const LAST_CALL = 3_000;      // nobody joins a race this close to the start
const LONGEST = 8 * 60_000;   // a race is closed after this time, whatever happens
// times per minute that one address may do each thing
const LIMITS = { play: 20, create: 8, join: 20, start: 20, send: 15 };
const SAME = 4;               // players from one address in the same race

const TRACKS = ['isla', 'parque', 'ardenas', 'lombardo', 'bahia', 'paulista', 'aerodromo', 'puerto', 'dunas', 'marrojo', 'delta', 'flamencos', 'algarrobos', 'estiria', 'danubio', 'alameda', 'caspio', 'bosforo', 'faroles', 'llanuras', 'volcanes', 'neon', 'perla', 'ocaso'];
const FIRST = ['Rapid', 'Turbo', 'Bold', 'Lucky', 'Swift', 'Sunny', 'Cosmic', 'Brave', 'Calm', 'Misty', 'Rusty', 'Jolly', 'Sharp', 'Golden', 'Silver', 'Happy'];
const SECOND = ['Otter', 'Falcon', 'Badger', 'Comet', 'Panda', 'Lynx', 'Heron', 'Gecko', 'Puffin', 'Marlin', 'Bison', 'Koala', 'Tiger', 'Walrus', 'Moose', 'Robin'];

const pick = list => list[Math.floor(Math.random() * list.length)];
const seatCar = n => Math.min(9, Math.max(0, Math.floor(Number(n)) || 0));
const code = () => crypto.randomUUID().slice(0, 8);

// room codes: 6 characters that cannot be mistaken for one another, 480 million combinations
const LETTERS = 'ABCDEFGHJKLMNPQRTUVWXY346789';
const roomCode = () => { let c = ''; while (c.length < 6) for (const b of crypto.getRandomValues(new Uint8Array(12))) if (b < 252 && c.length < 6) c += LETTERS[b % 28]; return c; };
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const say = (text, status) => new Response(text, { status, headers: SAFE });

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname;
    const ours = env.ORIGINS.split(',').includes(request.headers.get('Origin') ?? '');
    const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby')), address = network(request.headers.get('CF-Connecting-IP') ?? '');
    const may = kind => lobby.allow(address, kind);
    if (path === '/records' || path.startsWith('/records/')) return records(request, env, url, ours, may);
    if (path !== '/play' && path !== '/room') return say('Not found\n', 404);
    if (request.headers.get('Upgrade') !== 'websocket') return say('WebSocket only', 426);
    if (!ours) return say('Not allowed', 403);
    if (path === '/room') {
      const fresh = url.searchParams.has('new'), asked = (url.searchParams.get('code') ?? '').toUpperCase();
      if (!fresh && !/^[A-Z0-9]{6}$/.test(asked)) return say('Bad code', 400);
      if (!await may(fresh ? 'create' : 'join')) return say('Too many attempts', 429);
      for (let i = 0; i < 4; i++) {
        const name = fresh ? roomCode() : asked, room = env.ROOM.get(env.ROOM.idFromName(name));
        if (!fresh || await room.create(name)) return room.fetch(request);
      }
      return say('Try again', 503);
    }
    for (let i = 0; i < 3; i++) {
      const name = await lobby.seat(address);
      if (!name) return say('Too many attempts', 429);
      const forward = new URL(request.url);
      forward.searchParams.set('race', name);
      const reply = await env.RACE.get(env.RACE.idFromName(name)).fetch(new Request(forward, request));
      if (reply.status === 101) return reply;
      await lobby.close(name);
    }
    return say('Try again', 503);
  },
};

export class Lobby extends DurableObject {
  recent = new Map();                      // what each address did in the last minute; only in memory, never stored
  inside = { name: '', from: new Map() };  // addresses in the race that is filling up; same

  allow(address, kind) {
    const now = Date.now();
    if (this.recent.size > 5000 || now - (this.swept ?? 0) > 30_000) { this.swept = now; for (const [a, r] of this.recent) if (now - r.since > 60_000) this.recent.delete(a); }
    let r = this.recent.get(address);
    if (!r || now - r.since > 60_000) this.recent.set(address, r = { since: now });
    r[kind] = (r[kind] ?? 0) + 1;
    return r[kind] <= LIMITS[kind];
  }

  async seat(address) {
    if (!this.allow(address, 'play')) return null;
    const now = Date.now();
    let open = await this.ctx.storage.get('open');
    if (!open || open.n >= SEATS || now > open.until) open = { name: code(), n: 0, until: now + WAIT - LAST_CALL };
    if (this.inside.name !== open.name) this.inside = { name: open.name, from: new Map() };
    const same = this.inside.from.get(address) ?? 0;
    if (same >= SAME) return null;
    this.inside.from.set(address, same + 1);
    open.n++;
    await this.ctx.storage.put('open', open);
    return open.name;
  }

  async release(name) {
    const open = await this.ctx.storage.get('open');
    if (open?.name === name && open.n > 0) await this.ctx.storage.put('open', { ...open, n: open.n - 1 });
  }

  async close(name) {
    const open = await this.ctx.storage.get('open');
    if (open?.name === name) await this.ctx.storage.delete('open');
  }
}

export class Race extends DurableObject {
  race = null;
  rate = new Map();
  referee = null;

  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.race = (await ctx.storage.get('race')) ?? null; });
  }

  lobby() { return this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')); }

  players(except) {
    return this.ctx.getWebSockets().filter(ws => ws !== except && ws.readyState === WebSocket.OPEN).map(ws => ({ ws, ...ws.deserializeAttachment() }));
  }

  async fetch(request) {
    const query = new URL(request.url).searchParams;
    if (this.race?.started || this.players().length >= SEATS) return new Response('Closed', { status: 409 });
    if (!this.race) {
      this.race = { name: query.get('race'), track: pick(TRACKS), cls: Math.floor(Math.random() * 3), start: Date.now() + WAIT, started: false };
      await this.ctx.storage.put('race', this.race);
      await this.ctx.storage.setAlarm(this.race.start);
    }
    const taken = new Set(this.players().map(p => p.nick));
    let nick;
    do nick = pick(FIRST) + ' ' + pick(SECOND); while (taken.has(nick));
    // one favourite car per class; the class is only known here
    const car = seatCar(query.has('cars') ? query.get('cars').split(',')[this.race.cls] : query.get('car'));
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: code(), nick, car });
    if (this.players().length >= SEATS) await this.go(); else this.announce();
    return new Response(null, { status: 101, webSocket: client });
  }

  // every race has the same rules: 5 laps, 20 cars, pit stops
  judge(order) { return new Referee(this.race.name, { p: this.race.track, cat: this.race.cls, v: 1, pa: 2, bo: 1 }, order); }

  announce(except) {
    const all = this.players(except), { track, cls, start } = this.race;
    const people = all.map(p => [p.id, p.car, p.nick]);
    for (const p of all) this.send(p.ws, JSON.stringify({ t: 'wait', me: p.id, track, cls, left: Math.max(0, start - Date.now()), people }));
  }

  async go() {
    const all = this.players();
    this.race.started = true;
    await this.ctx.storage.put('race', this.race);
    await this.ctx.storage.setAlarm(Date.now() + LONGEST);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    const message = { t: 'go', id: this.race.name, seed: Math.floor(Math.random() * 2 ** 31), track: this.race.track, cls: this.race.cls, people: all.map(p => [p.id, p.car, p.nick]) };
    this.referee = this.judge(all.map(p => p.id));
    for (const p of all) this.send(p.ws, JSON.stringify({ ...message, me: p.id }));
    await this.lobby().close(this.race.name);
  }

  async alarm() {
    if (this.race && !this.race.started && this.players().length) return this.go();
    for (const p of this.players()) p.ws.close(1000, 'Race over');
    await this.clear();
  }

  // only race packets go through, rebuilt field by field after the referee has checked them; the sender's id is ours, not theirs
  webSocketMessage(ws, message) {
    let r = this.rate.get(ws);
    if (!r) this.rate.set(ws, r = { bucket: new Bucket(25, 100), dropped: 0 });
    if (!r.bucket.take()) { if (++r.dropped > 200) ws.close(1008, 'Too many messages'); return; }
    if (typeof message !== 'string' || message.length > MAX_LENGTH || !this.race) return;
    if (!this.race.started) return this.change(ws, message);
    if (!this.referee) return;
    let m;
    try { m = JSON.parse(message); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const { id } = ws.deserializeAttachment(), out = {};
    if (Object.hasOwn(m, 'en')) out.en = m.en === this.race.name ? m.en : null;
    if (Object.hasOwn(m, 'aus')) { out.aus = m.aus ? 1 : null; this.referee[m.aus ? 'leave' : 'back'](id); }
    if (m.p === null) out.p = null;
    else if (m.p) { const p = this.referee.check(id, m.p); if (p) out.p = p; if (this.referee.out(id)) return ws.close(1008, 'Not a fair race'); }
    if (!Object.keys(out).length) return;
    const text = JSON.stringify({ d: id, p: out });
    for (const p of this.players(ws)) this.send(p.ws, text);
  }

  // before the start a player can only do one thing: switch cars
  change(ws, message) {
    if (typeof message !== 'string' || message.length > 40) return;
    let car;
    try { car = JSON.parse(message)?.car; } catch { return; }
    if (!Number.isInteger(car)) return;
    ws.serializeAttachment({ ...ws.deserializeAttachment(), car: seatCar(car) });
    this.announce();
  }

  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }

  async gone(ws) {
    this.rate.delete(ws);
    if (this.race?.started) this.referee?.leave(ws.deserializeAttachment().id);
    try { ws.close(); } catch { /* already closed */ }
    if (!this.race) return;
    const rest = this.players(ws);
    if (!this.race.started) await this.lobby()[rest.length ? 'release' : 'close'](this.race.name);
    if (!rest.length) return this.clear();
    if (this.race.started) { const text = JSON.stringify({ t: 'left', id: ws.deserializeAttachment().id }); for (const p of rest) this.send(p.ws, text); } else this.announce(ws);
  }

  send(ws, text) { try { ws.send(text); } catch { /* gone */ } }

  async clear() {
    this.race = this.referee = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
