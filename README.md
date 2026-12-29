# Twenty-nine

The 29 card game, for phones and computers. Play against bots, or online with friends who join by tapping a link.

**Play:** https://nvmrynzz898.github.io/twentynine-v1.0/

## Play with friends

1. Open the game and tap **Play with friends**.
2. Tap **Share link** and send it.
3. Friends tap the link and are at the table. No sign-in, nothing to install.

Good to know:

- The game runs in the host's browser. The host must keep the page open and in front.
- The first friend becomes your partner. In the lobby, tap a free seat to move.
- Bots fill free seats. A friend who joins mid-match takes over a bot.
- If someone drops, a bot plays for them after about 12 seconds. The same link brings them back.
- If the host reloads the page, the table comes back with the score.
- Anyone with the link can take a free seat. Share it only with friends.
- The dealing happens on the host's device, so a host with technical skill could look at the cards. Play with people you trust.
- Friends connect straight to the host, so their devices can see each other's network address.
- Browsers find each other through [PeerJS](https://peerjs.com)'s free public service. If it is down, or a network blocks direct connections, joining can fail. Playing against bots still works.

## The relay

Many networks block direct connections, above all between countries. Then friends need a relay (TURN) in the middle. `server/worker.ts` hands out short-lived keys for Cloudflare's.

1. In a Cloudflare account, open Realtime and create a TURN key.
2. In `server`, run `npx wrangler deploy`.
3. Save the two secrets: `npx wrangler secret put TURN_KEY_ID` and `npx wrangler secret put TURN_API_TOKEN`.
4. Put the Worker’s address in `SERVER` in `build.mjs`, then run `npm run build` and commit `docs`.

Until `SERVER` is set, the game uses PeerJS's free shared relays, which may not work.

## Change things

| What | Where |
|---|---|
| Rules and scoring | `engine/rules.ts`, `engine/state.ts` |
| Bot strength | `TUNING` in `bots/hard.ts` |
| Look and wording | `web/index.html`, `web/app.ts` |
| Online tables | `engine/table.ts`, `web/net.ts` |

Run `npm install` once, then `npm run build`. GitHub Pages serves the `docs` folder, so commit it to update the site.

## Tests

- `npm run check`: the rule tests.
- `npx tsx tests/arena.ts 100 simple`: the hard bot against a simple one.
- `npm run test:online`: four browsers at one table. Needs Python with Playwright.
- `npm run test:relay`: joining on a blocked network, and after the host's phone was away.
