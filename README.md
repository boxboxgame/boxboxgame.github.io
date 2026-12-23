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

Choose "Online: Friends", create a room and share the link or its 6-character code. The race goes through the game's own server (`server/`), so it works on any network and players never see each other's IP address.

- If a connection drops, the player's place is kept for 15 seconds.
- If the server isn't available, players can choose a direct connection between browsers (WebRTC) instead. In that case they can see each other's IP address.

## Make changes

- Everything is in `index.html`: sponsors in `ANUNCIOS`, tracks in `PISTAS`, cars in `CATS` and text in `TEXTOS`.
- The music (`sonidos/menu.mp3` and `sonidos/carrera.mp3`) and sound effects were made from scratch for this game. The score is in `sonidos/musica.js`.
- The pit radio voice is `sonidos/box.mp3`. To use another one, replace it with your own two or three second MP3 with the same name.
- Rooms are in `red.js` and the online servers in `server/`. The direct connection is in `fuente/directo.js`; after changing it, run `npm install && npm run directo`.

## Third-party licences

See [LICENCES.md](LICENCES.md). All track, team, driver and sponsor names are fictional. This is an unofficial game with no connection to any championship, venue or brand.
