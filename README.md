# Boxbox!

A top-down racing game for the browser. 33 tracks, three classes, grids of up to 20 cars, a career mode, pit stops, damage, online races against strangers, and rooms to race your friends.

## Play

Play it at https://boxboxthegame.com/. To run it on your own machine, serve this folder with any web server and open `index.html`.

- Arrow keys or WASD: throttle, brake and steering.
- On a phone, either way up: point with your left thumb to steer and brake with your right. The throttle is automatic.
- The career runs over the 24 calendar tracks. The tracks under "Others" are for single races and rooms.
- C changes the view, M mutes the sound, N turns the music on or off, P pauses.

The game follows your device language (English, Spanish, French or German) and falls back to English.

## Race your friends

Choose "Online: Friends", create a room and share the link. Browsers connect directly to each other over WebRTC. Free public relays help them find one another, but the race itself never goes through them.

- Players in a room can see each other's IP address.
- Some company and mobile networks block direct connections. If that happens, try a different network.

## Make changes

- Everything is in `index.html`: sponsors in `ANUNCIOS`, tracks in `PISTAS`, cars in `CATS` and text in `TEXTOS`.
- The music (`sonidos/menu.mp3` and `sonidos/carrera.mp3`) and sound effects were made from scratch for this game. The score is in `sonidos/musica.js`.
- The pit radio voice is `sonidos/box.mp3`. To use another one, replace it with your own two or three second MP3 with the same name.
- Networking is in `fuente/red.js`. After changing it, run `npm install && npm run red`.

## Third-party licences

See [LICENCES.md](LICENCES.md). All track, team, driver and sponsor names are fictional. This is an unofficial game with no connection to any championship, venue or brand.
