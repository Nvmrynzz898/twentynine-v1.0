# 3. GitHub without fear

20 minutes.

## The idea

| Word | Meaning | In marketing terms |
|---|---|---|
| Commit | A saved step with a note | A version in the file history |
| Branch | A private copy to work on | The draft |
| Pull request | "Please add my draft" | Sending for approval |
| Checks | Tests that run by themselves | The proofreader |
| Merge | The draft joins `main` | Publishing |

In this repository, merging **is** publishing. The website and the app download update within minutes.

A red check means stop and read, not panic. Open it and read the error. You may merge past a red check only if it isn't one of the required ones, **and** you've read the error, **and** you can say why this change didn't cause it.

## What happened in this build
- Pull request 1 was merged before the final review. Nothing broke, but nobody knew that at the time.
- `main` has no protection. Any change could be merged with failing tests.
- One Cloudflare check was red on every change. When red is normal, you stop looking. That is the real danger.

## Your task
**Protect `main`.** On GitHub, open the repository, then **Settings**, **Rulesets**, **New ruleset**, **New branch ruleset**.
1. Name it `protect main`. Set the enforcement status to **Active**.
2. Leave the bypass list empty. That includes you.
3. Target the default branch.
4. Tick **Require a pull request before merging**. Set required approvals to **0**. You work alone, and you can't approve your own.
5. Tick **Require status checks to pass**. Add these six: `rules`, `online`, `relay`, `friends`, `solo`, `docs is up to date`.
6. Save.

Don't add `debug`: it only runs when the app changes, so other pull requests could wait for it forever. Don't add the Cloudflare check until it's reliable.

**Then use it.** Ask Claude to open a pull request with your updated `course/PROGRESS.md`. Before you merge, read:
1. What changed.
2. Which checks passed.
3. What was **not** checked.

If Cloudflare is red, use the rule above. Once the six are green, merge it yourself. The tutor records this lesson as done afterwards, in your next pull request.

## Done when
GitHub blocks the merge button while checks run, and your small pull request is merged.

## You should be able to say
- What each word in the table means.
- The three things to read before a merge.
- What to do when a check is red but looks unrelated.
