// Server for the Online: Random mode of Boxbox!
// Lobby: one object that knows which race is filling up. Race: one object per race; it waits, starts and relays.
import { DurableObject } from 'cloudflare:workers';

const SEATS = 8;
const WAIT = 29_000;          // longest wait before the start
const LAST_CALL = 3_000;      // nobody joins a race this close to the start
const LONGEST = 8 * 60_000;   // a race is closed after this time, whatever happens
const MAX_LENGTH = 3500;      // characters per message
const MAX_RATE = 30;          // messages per second and player

const TRACKS = ['valles', 'isla', 'parque', 'ardenas', 'lombardo', 'bahia', 'paulista', 'aerodromo', 'puerto', 'dunas', 'marrojo', 'delta', 'flamencos', 'algarrobos', 'estiria', 'danubio', 'alameda', 'caspio', 'bosforo', 'faroles', 'llanuras', 'volcanes', 'neon', 'perla', 'ocaso', 'mardelnorte'];
const FIRST = ['Rapid', 'Turbo', 'Bold', 'Lucky', 'Swift', 'Sunny', 'Cosmic', 'Brave', 'Calm', 'Misty', 'Rusty', 'Jolly', 'Sharp', 'Golden', 'Silver', 'Happy'];
const SECOND = ['Otter', 'Falcon', 'Badger', 'Comet', 'Panda', 'Lynx', 'Heron', 'Gecko', 'Puffin', 'Marlin', 'Bison', 'Koala', 'Tiger', 'Walrus', 'Moose', 'Robin'];

const pick = list => list[Math.floor(Math.random() * list.length)];
const seatCar = n => Math.min(9, Math.max(0, Math.floor(Number(n)) || 0));
const code = () => crypto.randomUUID().slice(0, 8);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/play') return new Response('Boxbox! server: running\n');
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
    if (!env.ORIGINS.split(',').includes(request.headers.get('Origin') ?? '')) return new Response('Not allowed', { status: 403 });
    const lobby = env.LOBBY.get(env.LOBBY.idFromName('lobby'));
    for (let i = 0; i < 3; i++) {
      const name = await lobby.seat(request.headers.get('CF-Connecting-IP') ?? '');
      if (!name) return new Response('Too many attempts', { status: 429 });
      const forward = new URL(request.url);
      forward.searchParams.set('race', name);
      const reply = await env.RACE.get(env.RACE.idFromName(name)).fetch(new Request(forward, request));
      if (reply.status === 101) return reply;
      await lobby.close(name);
    }
    return new Response('Try again', { status: 503 });
  },
};

export class Lobby extends DurableObject {
  recent = new Map(); // connections in the last minute by address; only in memory

  async seat(address) {
    const now = Date.now();
    for (const [a, r] of this.recent) if (now - r.since > 60_000) this.recent.delete(a);
    const r = this.recent.get(address) ?? { since: now, n: 0 };
    r.n++;
    this.recent.set(address, r);
    if (r.n > 40) return null;
    let open = await this.ctx.storage.get('open');
    if (!open || open.n >= SEATS || now > open.until) open = { name: code(), n: 0, until: now + WAIT - LAST_CALL };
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
      this.race = { name: query.get('race'), track: pick(TRACKS), cls: Math.random() < 0.5 ? 0 : 1, start: Date.now() + WAIT, started: false };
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
    for (const p of all) this.send(p.ws, JSON.stringify({ ...message, me: p.id }));
    await this.lobby().close(this.race.name);
  }

  async alarm() {
    if (this.race && !this.race.started && this.players().length) return this.go();
    for (const p of this.players()) p.ws.close(1000, 'Race over');
    await this.clear();
  }

  // the sender's id goes last, so nobody can pass a message off as someone else's
  webSocketMessage(ws, message) {
    const second = Math.floor(Date.now() / 1000), r = this.rate.get(ws);
    if (r?.second === second) { if (++r.n > MAX_RATE) return ws.close(1008, 'Too many messages'); } else this.rate.set(ws, { second, n: 1 });
    if (this.race && !this.race.started) return this.change(ws, message);
    if (!this.race?.started || typeof message !== 'string' || message.length > MAX_LENGTH || message[0] !== '{') return;
    const text = `{"p":${message},"d":"${ws.deserializeAttachment().id}"}`;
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
    try { ws.close(); } catch { /* already closed */ }
    if (!this.race) return;
    const rest = this.players(ws);
    if (!this.race.started) await this.lobby()[rest.length ? 'release' : 'close'](this.race.name);
    if (!rest.length) return this.clear();
    if (this.race.started) { const text = JSON.stringify({ t: 'left', id: ws.deserializeAttachment().id }); for (const p of rest) this.send(p.ws, text); } else this.announce(ws);
  }

  send(ws, text) { try { ws.send(text); } catch { /* gone */ } }

  async clear() {
    this.race = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
