// Checks every race message before it reaches the other players: whose car it is, and whether the car could really have done that.
// tracks.json comes from the game itself (length, centre line and fastest possible lap); regenerate it whenever tracks or physics change.
import DATA from './tracks.json';

// track → { v: version, n: length in samples, min: fastest lap in ms by class, c: centre line x,y,x,y… every 4 samples }
export const TRACKS = Object.fromEntries(Object.entries(DATA.tracks).map(([id, t]) => [id, { v: t.v, n: t.n, min: t.min, c: t.line.flat() }]));
export const MAX_LENGTH = 3500;            // characters per message
export const LAPS = [3, 5, 10];
const GRID = [5, 10, 20];
const TANK = [2.2, 3.4, 4.4];              // laps on a full tank, by race length
export const SPEED = [345, 340, 370];      // fastest a car can go, by class, slipstream included
const GRACE = 1800;                        // a player silent for this long hands their car over
const KICK = 400;

const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// token bucket: `rate` per second, up to `size` saved up
export class Bucket {
  constructor(rate, size) { this.rate = rate; this.size = size; this.left = size; this.at = Date.now(); }
  take(cost = 1, now = Date.now()) {
    this.left = Math.min(this.size, this.left + (now - this.at) / 1000 * this.rate);
    this.at = now;
    if (this.left < cost) return false;
    this.left -= cost;
    return true;
  }
}

// one address: the whole /64 block in IPv6, because one home gets all of it
export function network(address) {
  if (!address.includes(':')) return address;
  const [head, tail] = address.split('::'), a = head.split(':'), b = tail ? tail.split(':') : [];
  const all = address.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map(x => x || '0').join(':');
}

export const cleanName = v => (typeof v === 'string' ? v.replace(/[\p{C}\u200b-\u200f\u202a-\u202e<>&"]/gu, '').trim().slice(0, 14) : '') || '?';

export function cleanRules(c) {
  if (!c || typeof c !== 'object' || !Object.hasOwn(TRACKS, String(c.p))) return null;
  const n = (v, max) => (int(v, 0, max) ? v : 0);
  return { p: c.p, cat: n(c.cat, 2), v: n(c.v, 2), ni: n(c.ni, 2), pa: n(c.pa, 2), bo: c.bo ? 1 : 0, da: c.da ? 1 : 0, ti: n(c.ti, 2) };
}

export class Referee {
  // order: player ids as they line up · rules: same shape as the game's
  constructor(id, rules, order, start = Date.now() + 5000) {
    Object.assign(this, { id, order, start });
    this.track = TRACKS[rules.p];
    this.length = this.track.n;
    this.laps = LAPS[rules.v];
    this.fastest = this.track.min[rules.cat] / 1000 * .97;
    this.speed = SPEED[rules.cat];
    this.pits = rules.bo;
    this.tank = TANK[rules.v] * this.length;
    this.size = Math.max(GRID[rules.pa], order.length);
    this.first = clamp(Math.floor(this.size * .6 - order.length / 2), 0, this.size - order.length);
    this.cars = new Map();
    this.seen = new Map();   // player → when we last heard from them
    this.away = new Set();
    this.score = new Map();
  }

  owner(n) { return this.order[n - this.first] ?? null; }
  present(id, now) { return !this.away.has(id) && now - (this.seen.get(id) ?? this.start + 4000) < GRACE; }
  leave(id) { this.away.add(id); }
  back(id) { this.away.delete(id); this.returned = { id, at: Date.now() }; for (const c of this.cars.values()) if (this.owner(c.n) === id) c.pass = true; }

  // may `id` speak for car n right now? Its own, always; the rest, only the first player still in the race
  allowed(id, n, now) {
    const owner = this.owner(n);
    if (owner === id) return true;
    if (owner && this.present(owner, now)) return false;
    for (const other of this.order) { if (other === id) return true; if (this.present(other, now)) return false; }
    return false;
  }

  blame(id, points) {
    const s = this.score.get(id) ?? { n: 0, at: Date.now() }, now = Date.now();
    s.n = Math.max(0, s.n - (now - s.at) / 1000 * 10) + points; s.at = now;
    this.score.set(id, s);
  }
  out(id) { return (this.score.get(id)?.n ?? 0) > KICK; }

  // returns the packet with only what is valid, or null
  check(id, p, now = Date.now()) {
    if (!p || typeof p !== 'object' || p.id !== this.id || typeof p.r !== 'number' || !Array.isArray(p.c) || p.c.length > 20) return null;
    const clock = (now - this.start) / 1000;
    if (!(p.r >= -8 && p.r <= clock + 1.5)) { this.blame(id, 8); return null; }
    this.seen.set(id, now);
    const cars = [];
    for (const c of p.c) {
      if (!Array.isArray(c) || c.length !== 17 || !int(c[0], 0, this.size - 1)) { this.blame(id, 5); continue; }
      if (!this.allowed(id, c[0], now)) continue;   // two players may both think they are first for a moment
      if (this.believable(c, p.r, now)) cars.push(c); else this.blame(id, this.owner(c[0]) === id ? 6 : 1);
    }
    return { id: this.id, r: Math.round(p.r * 1000) / 1000, c: cars };
  }

  believable(c, r, now) {
    const [n, x, y, angle, vx, vy, prog, flags, gas, tyres, nose, body, laps, from, best, end, stop] = c;
    for (const v of c) if (typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (!int(prog, -3 * this.length, this.length * (this.laps * 2 + 5)) || !int(flags, 0, 15) || Math.abs(angle) > 3200 || !int(laps, 0, this.laps) || !(stop >= -1 && stop <= 1e6)) return false;
    if (!(gas >= 0 && gas <= 1000 && tyres >= 0 && tyres <= 1000 && nose >= 0 && nose <= 100 && body >= 0 && body <= 100)) return false;
    const speed = Math.hypot(vx, vy);
    if (speed > this.speed * 1.15) return false;
    // on the road, at the point of the lap it claims
    const N = this.length, i = ((prog % N) + N) % N, k = i > N / 2 ? i - N : i, line = this.track.c, m = line.length / 2, j = Math.floor(i / 4) % m, h = (j + 1) % m, f = Math.min(1, (i - j * 4) / 4);
    const px = line[2 * j] + (line[2 * h] - line[2 * j]) * f, py = line[2 * j + 1] + (line[2 * h + 1] - line[2 * j + 1]) * f;
    if (Math.hypot(x / 10 - px, y / 10 - py) > (Math.abs(k) <= 66 ? 180 : 135)) return false;
    // laps and times
    if (laps * N > Math.max(prog, 0) + 60 || from > Math.max(0, r + 1.5) * 100) return false;
    if (best >= 0 && (laps < 1 || best < this.fastest * 100)) return false;
    const done = end >= 0;
    if (done && (laps < this.laps || end < this.fastest * this.laps * 100 || end > (r + 1) * 100)) return false;
    const was = this.cars.get(n), cap = this.speed * 3; // three seconds in hand, for messages that arrive late and all at once
    if (!was) {
      // first news of a car: it has to be where a car could be by now
      const most = 60 + Math.max(0, (now - this.start) / 1000 + 1.5) * this.speed * 1.35 / 6;
      if (prog > most || done) return false;
      this.cars.set(n, { n, x, y, prog, laps, end, r, at: now, road: cap, lap: cap * 1.35, since: Math.max(0, prog), stopped: 0, pass: false });
      return true;
    }
    if (laps < was.laps || was.end >= 0 && Math.abs(end - was.end) > 2) return false;
    if (done && was.end < 0 && !was.pass && end < (was.r - 1) * 100) return false;   // the finish cannot be earlier than what we already saw
    // how far it can have gone since the last message, by our clock
    const dt = Math.max(0, now - was.at) / 1000;
    const road = Math.min(cap, was.road) + dt * this.speed * 1.2, lap = Math.min(cap * 1.35, was.lap) + dt * this.speed * 1.6;
    const moved = Math.hypot(x - was.x, y - was.y) / 10, ahead = Math.max(0, prog - was.prog) * 6;
    if (moved > road || ahead > lap) return false;
    // fuel: nobody races on at full speed long after the tank ran dry without stopping
    let since = was.since + Math.max(0, prog - was.prog), stopped = (flags & 3) === 2 ? was.stopped + Math.min(1, Math.max(0, r - was.r)) : 0;
    if (stopped) since = Math.max(0, since - Math.min(1, Math.max(0, r - was.r)) / 4 * this.tank);
    if (was.pass) since = 0;
    if (this.pits && !done && since > this.tank * 1.12 && speed > this.speed * .72) return false;
    Object.assign(was, { x, y, prog, laps, end, r, at: now, road: road - moved, lap: lap - ahead, since, stopped, pass: false });
    return true;
  }
}
