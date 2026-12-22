# Boxbox! quick match server

Finds players for the quick match mode of [Boxbox!](https://boxboxgame.github.io/) and relays each race between them.

- A race starts 30 seconds after the first player arrives, or as soon as 8 are in.
- Players only ever talk to this server, so nobody sees anyone else's IP address.
- Nicknames, track and class are picked here. No text written by players is passed on, and nothing about them is stored.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/boxboxgame/boxboxgame.github.io/tree/main/server)

It runs on Cloudflare's free plan. If the daily allowance runs out, quick match stops until 00:00 UTC and the rest of the game keeps working.

To try it on your own computer: `npm install`, then `npx wrangler dev --var ORIGINS:http://localhost:8099`.
