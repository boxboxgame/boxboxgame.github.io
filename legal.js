// Muestra un documento cada vez, según la dirección: legal.html#es-privacidad, #en-cookies…
{
  const DOCS = ['privacidad', 'cookies', 'creditos'], $ = s => document.querySelector(s);
  const pinta = () => {
    const [l, d] = location.hash.slice(1).split('-');
    const idioma = l === 'es' || l === 'en' ? l : (navigator.language || '').startsWith('es') ? 'es' : 'en';
    const doc = DOCS.includes(d) ? d : 'privacidad';
    document.documentElement.lang = idioma;
    for (const e of document.querySelectorAll('[data-l]')) e.hidden = e.dataset.l !== idioma;
    for (const a of document.querySelectorAll('article')) a.hidden = a.id !== 'doc-' + idioma + '-' + doc;
    for (const a of document.querySelectorAll('#docs a')) { if (a.hash === '#' + idioma + '-' + doc) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    for (const a of document.querySelectorAll('#lenguas a')) { a.hash = a.lang + '-' + doc; if (a.lang === idioma) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    document.title = $('article:not([hidden]) h1').textContent + ' | Pippin the Company';
    scrollTo(0, 0);
  };
  // abierta encima del juego (con una sala en marcha): volver solo cierra la capa
  $('#volver').onclick = e => { if (parent !== self) { e.preventDefault(); parent.postMessage('cierra-legal', '*'); } };
  addEventListener('hashchange', pinta);
  pinta();
}
