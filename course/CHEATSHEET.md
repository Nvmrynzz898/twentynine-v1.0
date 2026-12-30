# Cheat sheet

## Commands

| Type | When |
|---|---|
| `/lesson` | Continue the course. `/lesson 3 hard` jumps and sets the level |
| `/spec` | You have an idea and no plan |
| `/bug-report` | Something broke, or you tested something |
| `/stage-check` | Before opening a pull request. Runs this game's tests |
| `/code-review medium` | Before merging. Add a folder to review only that |
| `/security-review` | Before merging changes to logins, names, messages or the server |
| `/context` | The chat feels slow or long |
| `/compact keep the open problems` | You must stay in a long chat |

If a command does nothing, ask in words: "Run the bug-report skill."

## The order
1. **Spec.** One user, one job, a "not doing" list.
2. **Plan.** Approve it before any code.
3. **Build.** One job, one thread.
4. **Check.** Tests, then review.
5. **Pull request.** Read it.
6. **Merge.** You do this.
7. **Real test.** A real person on a real device.

## Before every merge
- [ ] I can say in one sentence what this changes.
- [ ] The required checks are green.
- [ ] I read what was **not** checked.
- [ ] A review ran, if it touches the server, names or messages.
- [ ] I know how I'd notice if it broke.

## Start a new thread when
- The job is done.
- The topic changes.
- Two corrections in a row have failed.

## Never in a chat, a file or GitHub
Passwords, tokens, signing keys, bank details. If one slips out, cancel it and make a new one.

## Starting a request
```text
Goal:
For:
Done when:
Don't touch:
```
