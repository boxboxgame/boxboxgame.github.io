// World records: the best lap ever, the best of each country, and the best of the month and of the week, by track and class.
// No names and no addresses: only the time, and the country Cloudflare sees. A lap counts if the whole trace of it is physically possible.
import { DurableObject } from 'cloudflare:workers';
import { TRACKS, SPEED } from './guard.js';

const PUSH = [285, 215, 250]; // strongest acceleration by class, with margin
const KEEP = 5;               // times kept per table, so that one can be struck out
const JSON_ = { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
const reply = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { ...JSON_, ...extra } });
const where = request => { const c = request.cf?.country; return /^[A-Z]{2}$/.test(c ?? '') && c !== 'XX' && c !== 'T1' ? c : null; };
const valid = (track, cls) => Object.hasOwn(TRACKS, track) && Number.isInteger(cls) && cls >= 0 && cls <= 2;

export async function records(request, env, url, ours, may) {
  const store = env.RECORDS.get(env.RECORDS.idFromName('records')), parts = url.pathname.split('/').slice(2);
  // times struck out by hand, in wrangler.jsonc: {"isla-0": 42000} ignores anything under 42 s there
  const floor = JSON.parse(env.RECORDS_FLOOR || '{}');
  if (request.method === 'GET' && !parts.length) return reply({ w: await store.all(floor) }, 200, { 'Cache-Control': 'public, max-age=60' });
  if (request.method === 'GET' && parts[0] === 'start' && parts.length === 1) {
    const track = url.searchParams.get('track') ?? '', cls = Number(url.searchParams.get('cls'));
    if (!valid(track, cls)) return reply({ error: 'bad request' }, 400);
    if (!await may('start')) return reply({ error: 'slow down' }, 429);
    return reply({ token: await store.start(track, cls) });
  }
  if (request.method === 'GET' && parts.length === 2) {
    if (!valid(parts[0], Number(parts[1]))) return reply({ error: 'bad request' }, 400);
    const country = where(request);
    return reply({ ...await store.bests(parts[0], Number(parts[1]), country, floor), country });
  }
  if (request.method === 'POST' && !parts.length) {
    if (!ours) return reply({ error: 'not allowed' }, 403);
    if (Number(request.headers.get('Content-Length') ?? 1e9) > 12_000) return reply({ error: 'too long' }, 413);
    if (!await may('send')) return reply({ error: 'slow down' }, 429);
    let b;
    try { b = JSON.parse(await request.text()); } catch { return reply({ error: 'bad request' }, 400); }
    if (!b || !valid(b.track, b.cls) || !Number.isInteger(b.ms) || typeof b.token !== 'string' || typeof b.trace !== 'string') return reply({ error: 'bad request' }, 400);
    const country = where(request), before = await store.bests(b.track, b.cls, country, floor), no = { ...before, country, beaten: [], ok: false };
    if (b.ms < (floor[`${b.track}-${b.cls}`] ?? 0) || lapFault(b.track, b.cls, b.ms, b.trace)) return reply(no);
    const beaten = await store.add(b.track, b.cls, b.ms, b.token, country, floor);
    return reply(beaten ? { ...before, country, beaten, ok: true } : no);
  }
  return reply({ error: 'not found' }, 404);
}

// why a lap is not believable, or '' if it is. trace: "x,y;x,y;…", a point every 0.2 s from line to line
export function lapFault(track, cls, ms, trace) {
  const t = TRACKS[track], N = t.n, line = t.c, M = line.length / 2, top = SPEED[cls];
  if (ms < t.min[cls] || ms > 600_000) return 'time';
  if (trace.length > 11_000 || !/^-?\d{1,5},-?\d{1,5}(;-?\d{1,5},-?\d{1,5})*$/.test(trace)) return 'format';
  const p = trace.split(';').map(q => q.split(',').map(Number)), expected = ms / 200;
  if (Math.abs(p.length - expected) > 3 + expected * .03) return 'points';
  let at = 0, first = null, before = null, total = 0, still = 0;
  for (let i = 0; i < p.length; i++) {
    const [x, y] = p[i];
    // nearest point of the centre line, looking only a little behind and ahead of the last one
    const from = i ? at - 4 : -14, to = i ? at + 34 : 14;
    let best = Infinity, near = at;
    for (let j = from; j <= to; j++) { const k = ((j % M) + M) % M, d = (line[2 * k] - x) ** 2 + (line[2 * k + 1] - y) ** 2; if (d < best) { best = d; near = j; } }
    const k = ((near % M) + M) % M, away = Math.min(k, M - k) * 4;
    if (Math.sqrt(best) > (away <= 66 ? 160 : 112)) return 'off the road';
    if (i) {
      const step = Math.hypot(x - p[i - 1][0], y - p[i - 1][1]), v = step / .2;
      if (v > top * 1.06 + 8) return 'speed';
      if (before != null && v - before > PUSH[cls] * .2 + 22) return 'acceleration';
      if (before != null && i < p.length - 1 && before - v > 260) return 'braking'; // the last point falls on the line, at any moment
      if (step < 1 && ++still > 80) return 'stopped';
      before = v; total += step;
    } else first = near;
    at = near;
  }
  if (Math.abs(first) > 14 || at < M - 14 || at > M + 14) return 'not a whole lap';
  return total > N * 6 * .8 ? '' : 'too short';
}

const bytes = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
// month and week in UTC; weeks start on Monday
const periods = now => { const d = new Date(now), m = d.toISOString().slice(0, 7); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return { m: 'm' + m, s: 's' + d.toISOString().slice(0, 10) }; };

export class Records extends DurableObject {
  used = new Map();   // token → { ms already sent with it, until }

  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS best (place TEXT, lap TEXT, ms INTEGER, PRIMARY KEY (place, lap, ms)) WITHOUT ROWID');
      let secret = await ctx.storage.get('secret');   // made here on first use; it never leaves this object
      if (!secret) await ctx.storage.put('secret', secret = hex(crypto.getRandomValues(new Uint8Array(32))));
      this.key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    });
  }

  lap(track, cls) { return `${track}-${cls}-${TRACKS[track].v}`; }
  top(place, lap, floor) { return this.sql.exec('SELECT ms FROM best WHERE place = ? AND lap = ? AND ms >= ? ORDER BY ms LIMIT 1', place, lap, floor).toArray()[0]?.ms ?? null; }

  all(floor) {
    const w = {};
    for (const { lap, ms } of this.sql.exec("SELECT lap, ms FROM best WHERE place = 'w' ORDER BY ms DESC")) {
      const [track, cls, v] = lap.split('-'), k = `${track}-${cls}`;
      if (Number(v) === TRACKS[track]?.v && ms >= (floor[k] ?? 0)) w[k] = ms;
    }
    return w;
  }

  bests(track, cls, country, floor) {
    const lap = this.lap(track, cls), f = floor[`${track}-${cls}`] ?? 0, { m, s } = periods(Date.now());
    return { w: this.top('w', lap, f), n: country ? this.top('n' + country, lap, f) : null, m: this.top(m, lap, f), s: this.top(s, lap, f) };
  }

  async start(track, cls) {
    const text = `${track}.${cls}.${Date.now()}.${crypto.randomUUID().slice(0, 8)}`;
    return `${text}.${hex(await crypto.subtle.sign('HMAC', this.key, bytes.encode(text)))}`;
  }

  // the list of tables beaten, or null if the token does not hold
  async add(track, cls, ms, token, country, floor) {
    const parts = token.split('.'), sign = parts.pop(), now = Date.now();
    if (parts.length !== 4 || parts[0] !== track || Number(parts[1]) !== cls || !/^[0-9a-f]{64}$/.test(sign)) return null;
    if (!await crypto.subtle.verify('HMAC', this.key, Uint8Array.from(sign.match(/../g), x => parseInt(x, 16)), bytes.encode(parts.join('.')))) return null;
    const age = now - Number(parts[2]);
    for (const [k, u] of this.used) if (u.until < now) this.used.delete(k);
    const u = this.used.get(token) ?? { ms: 0, until: Number(parts[2]) + 3600_000 };
    // laps take time: what has been sent with this token cannot add up to more than its age
    if (age > 3600_000 || u.ms + ms > age + 1500) return null;
    u.ms += ms;
    this.used.set(token, u);
    const lap = this.lap(track, cls), f = floor[`${track}-${cls}`] ?? 0, { m, s } = periods(now), beaten = [];
    for (const [name, place] of [['w', 'w'], ['n', country && 'n' + country], ['m', m], ['s', s]]) {
      if (!place) continue;
      const best = this.top(place, lap, f);
      if (best != null && ms >= best) continue;
      beaten.push(name);
      this.sql.exec('INSERT OR IGNORE INTO best VALUES (?, ?, ?)', place, lap, ms);
      this.sql.exec('DELETE FROM best WHERE place = ?1 AND lap = ?2 AND ms NOT IN (SELECT ms FROM best WHERE place = ?1 AND lap = ?2 ORDER BY ms LIMIT ?3)', place, lap, KEEP);
    }
    if (beaten.includes('s')) this.sql.exec("DELETE FROM best WHERE (place LIKE 's%' AND place < ?) OR (place LIKE 'm%' AND place < ?)", s, m); // weeks and months gone by
    return beaten;
  }
}
