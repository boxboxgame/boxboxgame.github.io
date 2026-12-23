// Salas con amigos de Boxbox!, a través del servidor del juego (server/src/room.js): nadie ve la dirección IP de nadie y va en cualquier red.
// Ofrece la misma forma que el canal de salas que usa el juego: join(código, o nada para crear) → { codigo, peers, presence, onPeers, onConnection, leave }.
// Si la conexión se corta, el sitio se guarda 15 segundos y se vuelve a entrar solo.
const CADA = 80; // ms entre envíos como mucho
const SERVIDOR = globalThis.BOXBOX_SERVIDOR || (/github\.io$|workers\.dev$/.test(location.hostname) ? 'https://boxboxthegame.com' : location.origin);

function conecta(consulta) {
  return new Promise((si, no) => {
    let w;
    try { w = new WebSocket(SERVIDOR.replace(/^http/, 'ws') + '/room?' + consulta); } catch { return no(new Error('red')); }
    const lim = setTimeout(() => { w.onclose = null; w.close(); no(new Error('red')); }, 10000);
    w.onclose = () => { clearTimeout(lim); no(new Error('red')); };
    w.onmessage = e => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t !== 'hi' && m.t !== 'no') return;
      clearTimeout(lim);
      w.onclose = w.onmessage = null;
      if (m.t === 'no') { w.close(); no(new Error(m.why)); } else si([w, m]);
    };
  });
}

async function join(codigo) {
  let [w, hola] = await conecta(codigo ? 'code=' + encodeURIComponent(codigo) : 'new=1');
  const yo = hola.me, clave = hola.key, sala = hola.code, gente = new Map(), oyentes = new Set(), alCambiar = new Set(), alCerrar = new Set();
  let mio = {}, cambios = null, reloj = 0, ultimo = 0, foto = [], salidas = [], aviso = 0, viva = true, pulso = 0, oido = 0;

  const persona = (peer, presence) => Object.freeze({peer, by: null, isMe: peer === yo, sameTab: peer === yo, kind: 'viewer', guest: false, presence: Object.freeze(presence)});
  const mezclar = (antes, parche) => {
    const n = {...antes};
    for (const [k, v] of Object.entries(parche)) if (v === null) delete n[k]; else n[k] = v;
    return n;
  };
  const avisar = () => {
    foto = Object.freeze([...gente.values()]);
    if (aviso) return;
    aviso = setTimeout(() => {
      aviso = 0;
      const left = salidas; salidas = [];
      for (const f of oyentes) f({peers: foto, joined: [], updated: [], left});
    }, 0);
  };
  const enviar = () => {
    reloj = 0;
    if (!viva || !cambios || w.readyState !== 1) return;
    ultimo = performance.now();
    w.send(JSON.stringify(cambios));
    cambios = null;
  };
  const programar = () => { if (!reloj) reloj = setTimeout(enviar, Math.max(0, CADA - (performance.now() - ultimo))); };

  function recibe(e) {
    oido = performance.now();
    if (e.data === 'pong') return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'left') {
      const p = gente.get(m.id);
      if (p) { salidas.push(p); gente.delete(m.id); }
      // si se fue quien mandaba, el servidor dice quién sigue
      if (m.host) {
        const h = {h: 1, ...(m.cfg ? {cfg: m.cfg} : {})};
        if (m.host === yo) mio = {...mio, ...h};
        const q = gente.get(m.host);
        if (q) gente.set(m.host, persona(m.host, {...q.presence, ...h}));
      }
    } else if (typeof m.d === 'string' && m.d !== yo && m.p && typeof m.p === 'object') gente.set(m.d, persona(m.d, mezclar(gente.get(m.d)?.presence, m.p)));
    else return;
    avisar();
  }
  function engancha(m) {
    const antes = new Map(gente);
    gente.clear();
    // el nombre lo confirma el servidor: si estaba repetido, llega con un número
    mio = mezclar(mio, {h: null, ...(m.mine.h ? {h: 1} : {})});
    if (mio.h && !mio.cfg && m.mine.cfg) mio.cfg = m.mine.cfg;
    gente.set(yo, persona(yo, mio));
    for (const [id, p] of m.people) gente.set(id, persona(id, p));
    for (const [id, p] of antes) if (!gente.has(id)) salidas.push(p);
    w.onmessage = recibe;
    w.onclose = corte;
    oido = performance.now();
    avisar();
  }
  async function corte() {
    w.onclose = w.onmessage = null;
    if (!viva) return;
    for (const f of alCambiar) f(false);
    for (let i = 0; i < 6 && viva; i++) {
      await new Promise(r => setTimeout(r, i ? 2000 : 300));
      if (!viva) return;
      try {
        const [nw, m] = await conecta('code=' + sala + '&key=' + clave);
        if (!viva) return nw.close(1000);
        w = nw;
        if (m.me !== yo) { w.close(1000); break; } // ya habían dado el sitio por perdido
        engancha(m);
        const {h, p, ...resto} = mio;
        cambios = {...resto, ...cambios};
        programar();
        for (const f of alCambiar) f(true);
        return;
      } catch (e) { if (e.message !== 'red') break; }
    }
    if (viva) { viva = false; clearInterval(pulso); for (const f of alCerrar) f(); }
  }
  engancha(hola);
  pulso = setInterval(() => {
    if (w.readyState !== 1) return;
    if (performance.now() - oido > 70000) return w.close(4001);
    w.send('ping');
  }, 25000);
  addEventListener('pagehide', () => { if (viva) w.close(1000); });
  addEventListener('pageshow', e => { if (e.persisted && viva && w.readyState > 1) corte(); });

  return {
    codigo: sala,
    peers: () => foto,
    connected: () => viva && w.readyState === 1,
    onConnection: f => { alCambiar.add(f); return () => alCambiar.delete(f); },
    onPeers: (f, mal) => { oyentes.add(f); if (mal) alCerrar.add(mal); avisar(); return () => oyentes.delete(f); },
    async presence(parche) {
      if (!viva) return;
      mio = mezclar(mio, parche);
      cambios = {...cambios, ...parche};
      gente.set(yo, persona(yo, mio));
      avisar();
      programar();
    },
    async leave() { viva = false; clearInterval(pulso); oyentes.clear(); w.close(1000); },
  };
}

// no hay lista pública de salas: se entra con el código o el enlace
export async function abrir() {
  if (!globalThis.WebSocket) return null;
  return {web: true, espera: 2.5, join, directo_: () => import('./directo.js').then(m => m.abrir()), peers: () => [], onPeers: () => () => {}, presence: async () => {}};
}
