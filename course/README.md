# Ship It

A 2-hour course on Claude Code, GitHub and Cloudflare. You learn by fixing a real product: this game.

## The map

| # | Lesson | Minutes | You finish with |
|---|---|---|---|
| 0 | [Set up the project](0-setup.md) | 10 | A project that knows your game |
| 1 | [Where tokens go](1-tokens.md) | 15 | A way to spend half as much |
| 2 | [Asking well](2-asking.md) | 20 | A real phone test and a proper report |
| 3 | [GitHub without fear](3-github.md) | 20 | A protected `main` |
| 4 | [Cloudflare](4-cloudflare.md) | 20 | No more failed-build emails |
| 5 | [Quality gates](5-quality.md) | 20 | A reviewed server and a list of battles |
| 6 | [Shipping](6-shipping.md) | 15 | A one-page spec for your next product |

That is 120 minutes of reading, tasks and quizzes. Waiting for builds is extra. Stop whenever you like and come back to **the same thread**. `PROGRESS.md` remembers where you were. Other threads see it only after it's merged into `main`.

Keep [CHEATSHEET.md](CHEATSHEET.md) open beside you.

## Start

1. Do lesson 0. You can read it alone.
2. Type `/lesson` in your course thread.
3. If that does nothing, send this instead: `Read .claude/skills/lesson/SKILL.md and follow it. Continue my course.`

During a quiz, say **harder** or **easier** whenever you like. The next question changes.

## Two missions afterwards

**Mission A: ship v1.0 of this game.** One thread for each step.
1. Fix whatever lesson 2 found on the phone.
2. Fix the "fix now" list from lesson 5, then review the rest: `web/net.ts`, `web/post.ts`, `web/friends.ts`, `engine/table.ts`.
3. Play a full match with a friend abroad.
4. Create the signing key and publish `v1.0.0`. Ask Claude to walk you through it. The key and passwords never go in a chat.

**Mission B: one small product from zero.** A new repository, your spec from lesson 6, and a budget of 170,000 tokens on your usage screen. This game took 340,000. Copy the `spec` and `bug-report` skills across. You lead, Claude builds.

## Project instructions to paste

```text
I run this product. I am not a programmer. Use plain, short sentences.
One job per thread. If I ask for a second job, tell me to start a new thread.
Start from main. Read CLAUDE.md before changing code.
Before building, say what "done" looks like and how you will check it.
Open a pull request only when I ask. I do every merge, release and settings change.
Before I merge, tell me: what changed, which checks passed, what was not checked.
Never ask me to paste a password, key or token in chat.
Tell me plainly when I am about to skip a step that matters.
```
