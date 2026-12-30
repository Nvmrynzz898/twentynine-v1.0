# 1. Where tokens go

15 minutes.

## The idea
A token is a small piece of text, roughly three quarters of a word. Claude has no memory between steps, so **each step sends the whole chat again**. Long chats cost more per step, even for tiny requests.

An example with ten steps:

| Chat length | Re-read in total |
|---|---|
| 20,000 tokens | 200,000 |
| 300,000 tokens | 3,000,000 |

Same ten steps. Fifteen times the re-reading. Re-reading is charged at a lower rate than writing, but at this scale it still counts.

## What happened in this build

| Measured | Tokens |
|---|---|
| Your usage screen | 340,000 |
| Claude wrote | about 190,000 |
| Claude re-read | about 31,000,000 |

Those numbers measure different things, so they don't match. Compare your next product using **the same screen**.

## Five habits, biggest saving first
1. **One job per thread.** Finished? Start fresh.
2. **Plan before building.** Changing a plan is cheap. Changing code, tests and docs is not.
3. **Say what done looks like.** Guessing causes rework.
4. **Stop early.** If the first minute looks wrong, stop it and say why. After two failed corrections, start a new thread with a better request.
5. **Match the effort.** Small job, smaller model or lower effort.

Helper agents are not free. Each one starts from nothing and reads for itself. Use them for big, separate jobs.

## Your task
1. Type `/context` in this thread. Note the total.
2. Open **Project settings**, then **Usage**. Find what this thread has used.
   It will be higher. `/context` is how big the chat is **now**. Usage is what has been **spent** so far.
3. Look for where your 340,000 came from. Which screen, and what does it say it counts? If it doesn't say, that's a valid answer.
4. Tell Claude all three.

## Done when
You can name the biggest cost in this build, and which screen you'll use to judge the next one.

## You should be able to say
- Why "just one tiny change" is expensive in an old chat.
- When to start a new thread, and when to stay.
- Why a plan saves tokens even though it costs some.
