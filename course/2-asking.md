# 2. Asking well

20 minutes.

## The idea
Claude can't see your screen, your phone or your intent. Think of a creative brief: "make it pop" gets you three rounds of revisions.

**A good request has four parts:** the goal, who it's for, what done looks like, and what to leave alone.

| Weak | Strong |
|---|---|
| Friends can't join | Friends abroad tap my link and see "Waiting for the host…" for over a minute. My page is open. They should reach the seat screen. |
| Make it an app | Friends on Android need to play from a phone. I play on my laptop. Free only. |

**A good bug report has five parts:** device, steps, what you expected, what you got, and the exact words on screen.

## What happened in this build
- "Waiting for the host…" plus "they're in another country" was the clue that solved the joining bug. Exact words won.
- "Why can't I run it on my phone?" had no device and no message. The answer could only be a list of guesses.
- It works both ways. Claude shared an app link that needed a GitHub login and didn't say so first. Nobody had asked, "Can a friend open this without an account?"

## Your task
Use an Android phone, yours or a friend's.
1. Remove any older test version of the game.
2. On the phone, open the [app download](https://github.com/Nvmrynzz898/twentynine-v1.0/releases/download/test/twentynine-test.apk) and install it.
3. On your laptop, open the [website](https://nvmrynzz898.github.io/twentynine-v1.0/) and create a table. Send the link to the phone.
4. Join from the app, start the game, and play one hand.
5. Type `/bug-report` and describe what happened. If it all worked, report that: a passed test needs the same details.

If it broke, don't fix it here. The report becomes the first message of a new thread.

No Android phone today? Do steps 3 and 4 in the phone's browser, and mark the app as still untested.

## Done when
The report has all five parts, and a stranger could repeat it.

## You should be able to say
- The four parts of a request and the five of a bug report.
- What is missing from a weak request, on sight.
- Why "it doesn't work" costs more than it saves.
