// Partitura y sonidos de la música de Boxbox!. Se ejecuta en el navegador: await componer(false) da el tema del menú y componer(true) el de carrera.
/* ---------- Música: compuesta para este juego ----------
 Dos temas en fa sostenido menor sobre los mismos acordes: uno tranquilo para el menú y otro rápido para la carrera.
 Se calculan una sola vez, fuera del hilo del juego, y después solo se repite el resultado. */
const ACORDES=[0,0,8,10,5,8,7,10,5,3,10,0,8,3,10,7],MENOR=[1,1,0,0,1,0,1,0,1,0,0,1,0,0,0,0]; // fundamental (semitonos desde fa#) y si es menor
// [compás, paso de semicorchea, duración, nota]
const MELODIA=[[0,0,3,7],[0,3,3,5],[0,6,2,7],[0,10,6,10],[1,0,6,7],[1,8,4,3],[1,12,4,5],[2,0,3,8],[2,3,3,7],[2,6,2,8],[2,10,6,12],[3,0,10,10],[3,12,4,5],[4,0,3,12],[4,3,3,10],[4,6,2,8],[4,10,6,5],[5,0,6,8],[5,8,4,7],[5,12,4,3],[6,0,6,2],[6,8,8,7],[7,0,12,5],
 [8,0,8,5],[8,8,8,8],[9,0,12,7],[10,0,8,10],[10,8,8,5],[11,0,12,3],[12,0,3,3],[12,4,3,5],[12,8,3,7],[12,12,3,8],[13,0,3,10],[13,4,3,7],[13,8,6,12],[14,0,3,14],[14,4,3,12],[14,8,6,10],[15,0,8,11],[15,8,4,7],[15,12,4,2]];
async function componer(rapido){
 const sr=32000,st=Math.round(60/(rapido?146:98)/4*sr),L=st*256,x=new OfflineAudioContext(1,L*2,sr),T=n=>n*st/sr,hz=n=>185*2**(n/12),fin=x.createGain(),pr=x.createDynamicsCompressor();fin.gain.value=.5;fin.connect(pr);pr.connect(x.destination);
 const nb=x.createBuffer(1,sr/2,sr),nd=nb.getChannelData(0);let q=7;for(let i=0;i<nd.length;i++){q=q*16807%2147483647;nd[i]=q/1073741823-1}
 const eco=x.createDelay(1),eg=x.createGain();eco.delayTime.value=T(3);eg.gain.value=.3;eco.connect(eg);eg.connect(eco);eg.connect(fin);
 const nota=(tipo,f,t,d,v,corte,ata=.006,a=fin)=>{const o=x.createOscillator(),k=x.createBiquadFilter(),g=x.createGain();o.type=tipo;o.frequency.value=f;k.type='lowpass';k.frequency.value=corte;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(v,t+ata);g.gain.setValueAtTime(v*.8,t+Math.max(ata,d*.7));g.gain.linearRampToValueAtTime(0,t+d);o.connect(k);k.connect(g);g.connect(a);o.start(t);o.stop(t+d+.02);return g};
 const ruido=(t,d,v,tipo,f)=>{const n=x.createBufferSource(),k=x.createBiquadFilter(),g=x.createGain();n.buffer=nb;k.type=tipo;k.frequency.value=f;g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+d);n.connect(k);k.connect(g);g.connect(fin);n.start(t,0,d)};
 const bombo=(t,v)=>{const o=x.createOscillator(),g=x.createGain();o.frequency.setValueAtTime(140,t);o.frequency.exponentialRampToValueAtTime(44,t+.11);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+.24);o.connect(g);g.connect(fin);o.start(t);o.stop(t+.25)};
 // dos pasadas: se guarda la segunda, que ya lleva las colas de la primera, y el bucle no se nota
 for(let v=0;v<2;v++)for(let c=0;c<16;c++){const b=v*256+c*16,R=ACORDES[c],R3=R+(MENOR[c]?3:4),ac=[R,R3,R+7,R+12];
  if(rapido){
   for(const p of[0,4,8,12])bombo(T(b+p),.9);if(c%4==3)bombo(T(b+14),.7);for(const p of[4,12])ruido(T(b+p),.17,.42,'highpass',1300);
   for(let p=0;p<16;p++)ruido(T(b+p),p%4==2?.09:.035,p%4==2?.2:.09,'highpass',7000);if(c%8==7)for(let p=10;p<16;p++)ruido(T(b+p),.09,.14+.05*(p-10),'highpass',1300);if(c%8==0)ruido(T(b),.48,.3,'highpass',5000);
   for(const[p,n,d]of[[0,0,2.6],[3,0,2],[6,12,1.7],[8,0,2.6],[11,7,2],[14,12,1.8]])nota('sawtooth',hz(R%12+n-24),T(b+p),T(d),.36,520);
   for(let p=0;p<16;p++)nota('square',hz(ac[[0,2,1,2,3,2,1,2][p%8]]),T(b+p),T(.8),.055,2200);
   for(const n of ac.slice(0,3))nota('sawtooth',hz(n%12-12),T(b),T(15.8),.05,900,.05);
  }else{
   bombo(T(b),.38);bombo(T(b+10),.26);for(const p of[4,12])ruido(T(b+p),.06,.09,'bandpass',2400);for(const p of[2,6,10,14])ruido(T(b+p),.04,.05,'highpass',7500);
   nota('triangle',hz(R%12-24),T(b),T(9),.5,600,.02);nota('triangle',hz(R%12-12),T(b+10),T(5),.3,600,.02);
   for(const n of ac.slice(0,3))for(const f of[.997,1.004])nota('sawtooth',hz(n%12-12)*f,T(b),T(15.9),.055,760,.25);
   for(let p=0;p<16;p+=2)nota('triangle',hz(ac[[0,2,3,1,2,3,1,2][p/2]]),T(b+p),T(1.8),.12,2600);
  }}
 for(let v=0;v<2;v++)for(const[c,p,d,n]of MELODIA){if(!rapido&&c<8&&c%4!=3)continue;const t=T(v*256+c*16+p),a=rapido?nota('sawtooth',hz(n),t,T(d*.94),.15,2400,.012):nota('triangle',hz(n),t,T(d),.26,1900,.03);if(rapido)nota('square',hz(n)*1.004,t,T(d*.94),.05,3000,.012).connect(eco);a.connect(eco)}
 const y=(await x.startRendering()).getChannelData(0).slice(L);let m=0;for(const e of y)m=Math.max(m,Math.abs(e));for(let i=0;i<L;i++)y[i]*=.95/m;return{y,sr}}
