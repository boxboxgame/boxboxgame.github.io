# Boxbox! servers

One Cloudflare Worker with four Durable Objects, on the free plan. It is deployed from this repository using `wrangler.jsonc` in the root folder.

- **Race and Lobby** (`src/index.js`): Online: Random. A race starts 30 seconds after the first player arrives, or as soon as 8 are in. Nicknames, track and class are picked here.
- **Room** (`src/room.js`): rooms for friends. The server creates the code, decides who is the host and keeps the place of anyone whose connection drops.
- **Records** (`src/records.js`): best laps by track and class: ever, by country, this month and this week. No names, no addresses.
- **Referee** (`src/guard.js`): every race message is checked and rebuilt before it is passed on. `src/tracks.json` is generated from the game and must be regenerated if tracks or physics change.

Players only ever talk to this server, so nobody sees anyone else's IP address. Addresses are kept in memory for one minute to limit abuse and are never stored. Rooms and races are deleted when they empty.

If the free daily allowance runs out, the online modes stop until 00:00 UTC and the rest of the game keeps working.

To try it on your own computer: `npx wrangler dev --var ORIGINS:http://localhost:8787`.
