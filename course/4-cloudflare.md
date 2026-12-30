# 4. Cloudflare

20 minutes.

## The idea
The game runs in the players' browsers. The server is a small helper with two jobs:
1. It remembers names, friends and live tables.
2. It passes encrypted messages when two players can't connect directly.

Think of a post office. It doesn't play the game, and it can't read the letters.

| Part | Where it runs | When it updates |
|---|---|---|
| Website | GitHub | After a merge into `main` |
| Server | Cloudflare | When Cloudflare builds the production branch |
| Tests | GitHub | On every push and pull request |

## What it costs
The free plan needs no card, and Cloudflare says free-plan users aren't charged. The main daily limits are 100,000 server requests, and 100,000 requests to its storage part, where live messages count too. Four friends playing cards should be nowhere near that. Limits change: check the [pricing page](https://developers.cloudflare.com/workers/platform/pricing/).

## What happened in this build
The production branch was the work branch, not `main`. So every push to the work branch went straight to the live server. Changes to `main` got a **preview** build, and previews kept failing.

A likely cause, **not proven**: previews normally run `wrangler versions upload`. Cloudflare's docs say that command can't apply a change to which storage classes exist. `wrangler deploy` can. The log will tell you if that's it.

Claude guessed at this for a while because it couldn't see the log. Only you can. **Get the log before the theory.**

## Your task
1. In Cloudflare, open **Workers & Pages**, then `twentynine29`, then its builds. Open a failed one.
2. Copy the last 10 lines into the chat. Leave out anything that looks like a key or token.
3. Say in one sentence what you think went wrong, **before** Claude explains.
4. Open **Settings**, **Build**, **Branch control**. Check that the production branch is `main`.
5. Untick **Enable Preview Builds** and save. The label may say "builds for non-production branches".
6. Ask Claude to push your progress, then check that no new Cloudflare build starts.

The next merge into `main` should build once and pass. If it fails, start a new thread with the log.

## Done when
A push to a branch starts no Cloudflare build, and you've read a log yourself.

## You should be able to say
- What the server does, and what still works if it's down.
- Why the live server should only follow `main`.
- Where to look first when a build fails.
