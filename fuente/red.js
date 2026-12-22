// Conexión directa entre navegadores (WebRTC) para las salas de Boxbox!
// Ofrece la misma forma que el canal de salas que usa el juego: join(código) → { peers, presence, onPeers, onConnection, leave }.
// Los relés públicos solo sirven para que los jugadores se encuentren; la carrera viaja de navegador a navegador.
import {joinRoom} from 'trystero';

const CADA = 40; // ms entre envíos como mucho

async function join(codigo) {
  const urls = globalThis.BOXBOX_RELES;
  const sala = joinRoom({appId: 'boxbox-carreras-1', password: codigo, identity: 'none', maxUsers: 10, ...(urls ? {relayConfig: {urls}} : {})}, codigo);
  const yo = (await sala.getSelf()).peerId;
  const canal = sala.makeAction('estado');
  const gente = new Map(), oyentes = new Set();
  let mio = {}, cambios = null, reloj = 0, ultimo = 0, foto = [], salidas = [], aviso = 0, viva = true;

  const persona = (peer, presence) => Object.freeze({peer, by: null, isMe: peer === yo, sameTab: peer === yo, kind: 'viewer', guest: false, presence: Object.freeze(presence)});
  const avisar = () => {
    foto = Object.freeze([...gente.values()]);
    if (aviso) return;
    aviso = setTimeout(() => {
      aviso = 0;
      const left = salidas; salidas = [];
      for (const f of oyentes) f({peers: foto, joined: [], updated: [], left});
    }, 0);
  };
  const mezclar = (antes, parche) => {
    const n = {...antes};
    for (const [k, v] of Object.entries(parche)) if (v === null) delete n[k]; else n[k] = v;
    return n;
  };
  const enviar = () => {
    reloj = 0;
    if (!viva || !cambios) return;
    ultimo = performance.now();
    const c = cambios; cambios = null;
    canal.send(c).catch(() => {});
  };

  gente.set(yo, persona(yo, {}));
  avisar();
  canal.onMessage((d, {peerId}) => {
    if (!viva || !d || typeof d !== 'object' || Array.isArray(d)) return;
    gente.set(peerId, persona(peerId, mezclar(gente.get(peerId)?.presence || {}, d)));
    avisar();
  });
  sala.onPeerJoin(({peerId}) => { canal.send(mio, {target: peerId}).catch(() => {}); });
  sala.onPeerLeave(({peerId}) => {
    const p = gente.get(peerId);
    if (p) { salidas.push(p); gente.delete(peerId); avisar(); }
  });

  addEventListener('pagehide', () => { if (viva) sala.leave(); });

  return {
    name: codigo,
    peers: () => foto,
    connected: () => viva,
    onConnection: f => { setTimeout(f, 0, true); return () => {}; },
    onPeers: f => { oyentes.add(f); avisar(); return () => oyentes.delete(f); },
    async presence(parche) {
      if (!viva) return;
      mio = mezclar(mio, parche);
      cambios = {...cambios, ...parche};
      gente.set(yo, persona(yo, mio));
      avisar();
      if (!reloj) reloj = setTimeout(enviar, Math.max(0, CADA - (performance.now() - ultimo)));
    },
    async leave() { viva = false; oyentes.clear(); await sala.leave(); },
  };
}

// En la web no hay lista pública de salas: se entra con el código o el enlace
export async function abrir() {
  if (!globalThis.RTCPeerConnection || !globalThis.crypto?.subtle) return null;
  return {web: true, espera: 20, join, peers: () => [], onPeers: () => () => {}, presence: async () => {}};
}
