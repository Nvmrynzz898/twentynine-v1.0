---
name: stage-check
description: Run every test for the 29 game and report pass or fail in plain words. Use before opening a pull request.
---
1. Run `npm run build`. If `docs/index.html` changed, say it needs committing.
2. Run at the same time: `npm run check`, `npm run test:online`, `npm run test:relay`, `python3 tests/solo.py`, and any other `test:` script in `package.json`. The Python tests need Playwright for Python; install it in a virtual environment outside the repository if it is missing.
3. Read the whole diff against `main`. List anything that breaks a rule in `CLAUDE.md`, and any secret.
4. Report a table: check, pass or fail, one line on each failure. Never call a skipped or timed-out check a pass.
5. End with "Ready for a pull request" or the list of what to fix. Do not open the pull request, push or merge.
