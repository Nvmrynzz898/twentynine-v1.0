---
name: spec
description: Turn a product or feature idea into a one-page SPEC.md, before any code is written.
argument-hint: "[your idea]"
disable-model-invocation: true
---
Idea: $ARGUMENTS

Write no code. The owner is not a programmer, so use plain words.

1. Ask only what the idea leaves open, one question at a time, six at most: who the one user is, the one job it does for them, what they do today instead, what must be true on day one, what it must not cost, and how you'd both know it works.
2. Challenge it. Name the riskiest assumption and the cheapest way to test it before building. Say so if an existing tool already does the job.
3. Write `SPEC.md`, one page at most. If one exists, ask before replacing it.
   - **User and job**: one sentence each.
   - **First version**: at most five things it does.
   - **Not doing**: everything tempting that was cut.
   - **Pieces**: each tool or service, with "without this, the user can't…". Drop any piece that can't finish that sentence. No server unless data must be shared or people are live together.
   - **Checks**: how each first-version item is proven, including one test by a real person on a real device.
   - **Budget**: a token limit, the screen it is measured on, and what gets cut at half of it.
   - **Jobs**: the build split into steps that each fit one thread and one pull request.
4. Show the "Not doing" list and ask what to cut next. Stop there. Building starts in a new thread.
