# Boxbox! server for Online: Random

Finds players for the Online: Random mode of [Boxbox!](https://boxboxgame.github.io/) and relays each race between them.

- A race starts 30 seconds after the first player arrives, or as soon as 8 are in.
- Players only ever talk to this server, so nobody sees anyone else's IP address.
- Nicknames, track and class are picked here. No text written by players is passed on, and nothing about them is stored.

It runs on Cloudflare's free plan, which deploys it from this repository using `wrangler.jsonc` in the root folder. If the daily allowance runs out, this mode stops until 00:00 UTC and the rest of the game keeps working.

To try it on your own computer: `npx wrangler dev --var ORIGINS:http://localhost:8099`.
