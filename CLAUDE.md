# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

The 29 card game as one static page. The host's browser runs an online table; friends connect to it directly.

## Commands
- `npm run build`: writes `docs/index.html` (live site) and `dist/solo.html`. Never edit `docs/index.html` by hand; commit it with its source.
- `npm run check`: types and unit tests. One test: `npx tsx --test --test-name-pattern="seventh card" tests/engine.test.ts`
- `npm run test:online`, `npm run test:relay`, `npm run test:shell`, `python3 tests/solo.py` (build first): real browsers. They need Playwright for Python.
- `npx tsx tests/arena.ts 100 simple`: measures bot strength.

## Rules that are easy to break
- `viewFor` in `engine/state.ts` is the secrecy boundary. A new secret field on `State` must be removed there.
- `act` must throw before it changes anything, or an illegal move corrupts the game.
- A pair counts by itself (`settlePair`). Skipping a decided hand (`settled`) is outside turn order, so a loop must not apply a bot's move to a table that has changed.
- `settled` may use only facts the whole table knows, or the Skip button gives away a hidden trump or pair.
- Centre-screen moments (`moments` in `web/screen.ts`) and the bots' pause for them (`NEWS_DELAY` in `engine/table.ts`) must stay in step.
- `bots/sim.ts` is a fast copy of the play phase. Mirror any change to the play rules there.
- There are two game loops: `solo()` in `web/app.ts` and `Table` in `engine/table.ts`.
- The Android app starts at `web/shell.html`, which runs the newest published page, so a merge to `main` reaches every phone. A page needs its `game` meta tag and must send `started`, or the shell refuses it.
- Neither side of a table trusts the other. `safe()` in `web/net.ts` silently drops anything it does not recognise, so new message fields must be added there.
- Names come from other people: `clean()` on arrival, `esc()` before they reach HTML.
- Saved games in localStorage have no migration. New fields must be optional.
- Online play must keep working by link when `SERVER` in `build.mjs` is empty or down.
- Friends reach the host directly (PeerJS) or, when that fails, through `server/post.ts`. Both ways end at `Table.message`; test both with `npm run test:relay`.
- Migrations in `wrangler.toml` are permanent once deployed: only ever add a new tag.
