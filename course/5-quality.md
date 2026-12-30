# 5. Quality gates

20 minutes.

## The idea
A gate is a check that can say no. Each one catches different things.

| Gate | Catches | Misses |
|---|---|---|
| Automatic tests | Things that used to work | Anything nobody wrote a test for |
| `/code-review` | Logic mistakes in the code | Whether people want it |
| `/security-review` | Ways to abuse your pending changes | Older code you didn't touch |
| A real person on a real phone | What it's like to use | Rare cases |

"All tests pass" is never the same as "it works". Ask: **what was not checked?**

## Choosing your battles
A review gives you a list, not orders. Sort each finding:

| | Likely to happen | Unlikely |
|---|---|---|
| **Hurts players or leaks data** | Fix now | Fix before v1.0 |
| **Annoying** | Later | Ignore, and write down why |

Ignoring something on purpose is a decision. Ignoring it by accident is a risk.

## What happened in this build
The tests were good: rules, online play, blocked networks, friends. But three gates were skipped: the review, the security review, and a real phone. They're still open.

## Your task
1. In this thread, type `/code-review medium server`. It reads the server, about 500 lines. It uses your plan's normal allowance.
2. For each finding, ask: "Who gets hurt, and how would it happen?"
3. Sort each one using the table above. **You** decide. Claude may argue back.
4. Ask Claude to add the "fix now" list to `HANDOVER.md`.

Don't fix anything here. Each fix gets its own thread and its own test.

If the review finds nothing, sort the "Open problems" and "Known limits" in `HANDOVER.md` instead.

## Done when
Every finding is in a box, and you can defend each choice in one sentence.

## You should be able to say
- Which gate would catch a given problem.
- Why a passed test can still hide a broken product.
- How to decide between now, later and never.
