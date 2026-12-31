# Handover: Twenty-nine

As of 29 December 2026. How the code works is in `CLAUDE.md`. How to play, build and deploy is in `README.md`.

New here? Start with the course in `course/README.md`. It works through the open problems below.

## Links
- Play: https://nvmrynzz898.github.io/twentynine-v1.1/
- Android test app, no login needed: https://github.com/Nvmrynzz898/twentynine-v1.1/releases/download/test/twentynine-test.apk
- Code: https://github.com/Nvmrynzz898/twentynine-v1.1

## What works
- Solo play against bots, and online tables by link, with seat picking.
- Names, friends, and a list of friends' live tables with a Join button.
- The host names the bots and picks their pictures. Green, blue, obsidian black and casino red tables.
- Back and Leave buttons.
- If a network blocks a direct connection, encrypted messages go through our Cloudflare server. Tested with two browsers on the live server.

## How a change goes live
1. Work happens on a branch, then a pull request, then a merge into `main`. The owner merges.
2. A merge updates the website and the test app within a few minutes.
3. The server is meant to deploy from `main` too. Not confirmed yet: see problem 2.

## Open problems, most urgent first
1. **The Android app has not been confirmed on any phone.** Lesson 2 of the course tests it.
2. **Cloudflare preview builds fail** on every branch push. The server itself is fine. The production branch is meant to be `main` now. Turn off **Enable Preview Builds** in Settings, Build, Branch control. The cause is unproven: previews may be running `wrangler versions upload`, which can't apply storage class changes. The build log will say. Then check that the next merge to `main` builds and passes. Lesson 4 covers this.
3. **No final code or security review** has been done on the merged work.
4. **No real match between two countries** has been confirmed.

## New in v1.1
- Bidding is one against one, and the later player may match.
- A pair counts by itself. A full hand scores 1 extra. Anyone can skip a decided hand.
- Centre screen with confetti, both teams' points on top, Last hand button, cards slide in.
- A seventh card needs two more of its suit in the bidder's other seven cards. If not, the hand is cancelled and the next player deals (`backsSeventh` in `engine/state.ts`).
- Everything moves 25% slower. A player who is connected is never hurried; one who dropped still gets 12 seconds.
- No Menu, How to play or House rules: every match uses `DEFAULT_RULES`. Beside each scorecard is the team's points in this hand; the pips show the set score.
-  Online, a Friends button shows when someone at the table can be added.
- If trump is never opened in a hand, the hand is cancelled and the next player deals.
- Bots are easier: 85% of matches won against the simple bot, down from 97% (`slip` in `bots/hard.ts`).

## Known limits
- The host must keep the game open and in front.
- Back in the lobby does not ask first. If the host taps it, the table closes for everyone waiting.
- A name belongs to one device. Clearing the app's data or reinstalling loses it, and it can't be used again.
- Each test app is signed differently, so uninstall the old one before installing a new one.
- iPhones use the website. They can't install the Android file.

## Next ideas
- A signed app, so updates install over the old one. Needs a signing key saved in GitHub secrets.
- A short download page at `/app` on the website. Free.
- Protect `main` in GitHub settings: require a pull request and passing checks.
- A custom domain. Yearly fee.
- Ask before the host leaves a lobby with friends in it.

## Decisions already made
- Stay free: no card, so no Cloudflare TURN relay. Our own server passes messages instead.
- Names only. No passwords, emails or recovery codes.
- Friends are added at a shared table. There is no search and no public lobby.
- Four table colours, simple animations, no sounds.
- Pull requests are opened only when the owner asks.
