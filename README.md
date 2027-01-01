# Twenty-nine

The 29 card game, for phones and computers. Play against bots, or online with friends who join by tapping a link.

**Play:** https://nvmrynzz898.github.io/twentynine-v1.1/

## Play with friends

1. Open the game, type your name and tap **Play with friends**.
2. Tap **Share link** and send it. Friends open it and tap a seat.
3. Beside a player's name, tap **Add friend**. Once they accept, your live tables show on each other's home screen with a **Join** button.
4. Name the bots in the seats left over, then tap **Start game**.

Good to know:

- The game runs in the host's browser. The host must keep the page open and in front.
- Partners share a column. In the lobby, tap **Sit** to move.
- A name belongs to one device. On a new phone, or if the app's data is cleared, pick a new name.
- Bots fill free seats. A friend who joins mid-match takes over a bot.
- If someone drops, a bot plays for them after about 12 seconds. The same link brings them back.
- If the host reloads the page, the table comes back with the score.
- Anyone with the link can take a free seat. Share it only with friends.
- The dealing happens on the host's device, so a host with technical skill could look at the cards. Play with people you trust.
- Friends connect straight to the host, so their devices can see each other's network address.
- Browsers find each other through [PeerJS](https://peerjs.com)'s free public service. If it is down, or a network blocks direct connections, joining can fail. Playing against bots still works.

## The server

A small Cloudflare Worker in `server/` does two jobs. It keeps names, friendships and the list of live tables. It also passes messages between players when a network blocks direct connections, as often happens between countries. Those messages are encrypted in the players' browsers. The free plan is enough, with no card.

1. In Cloudflare, open **Workers & Pages** and import this repository. Name it as in `wrangler.toml`, leave the root directory as `/` and set the deploy command to `npx wrangler deploy`. Set the production branch to `main` and turn off builds for other branches: preview builds fail, and unfinished work should not reach the live server.
2. Put the Worker's address in `SERVER` in `build.mjs`, then run `npm run build` and commit `docs`.

Until `SERVER` is set, there is no friends list, and friends on blocked networks may not get in.

Optional: Cloudflare's paid-plan relay (TURN) is tried first if the Worker has the secrets `TURN_KEY_ID` and `TURN_API_TOKEN`. It is not needed.

## Android app

The icon is drawn in `web/icon.html`; `#full` shows it with its background. The PNGs in `web/` and `android/` are pictures of that page.

`npm run app` copies the game into `android/`. GitHub builds a test APK for each change: open the **android** run under Actions and download `twentynine-debug`. Test APKs are signed differently each time, so remove the old one before installing the next. That is rarely needed: the app fetches the newest published game each time it opens (`web/shell.html`). Only a change to `android/` or to that file needs a new APK.

Each merge to `main` also refreshes the public download, which needs no GitHub account: https://github.com/Nvmrynzz898/twentynine-v1.1/releases/download/test/twentynine-test.apk

A tag such as `v1.0.0` publishes a signed APK. It needs the repository secrets `ANDROID_KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD`. Back up the signing key: without it, nobody can update the app.

## Change things

| What | Where |
|---|---|
| Rules and scoring | `engine/rules.ts`, `engine/state.ts` |
| Bot strength | `TUNING` in `bots/hard.ts` |
| Look and wording | `web/index.html`, `web/app.ts` |
| Online tables | `engine/table.ts`, `web/net.ts` |
| Friends and live tables | `web/friends.ts`, `server/` |

Run `npm install` once, then `npm run build`. GitHub Pages serves the `docs` folder, so commit it to update the site.

## Learn with it

[`course/`](course/README.md) is a 2-hour course on shipping a product with Claude Code, GitHub and Cloudflare. This game is the example.

## Tests

- `npm run check`: the rule tests.
- `npx tsx tests/arena.ts 100 simple`: the bot against a simple one.
- `npm run test:online`: four browsers at one table. Needs Python with Playwright.
- `npm run test:friends`: names, friend requests, live tables and named bots.
- `npm run test:relay`: joining on a blocked network, and after the host's phone was away.
