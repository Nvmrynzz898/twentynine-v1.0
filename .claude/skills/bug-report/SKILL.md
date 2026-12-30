---
name: bug-report
description: Turn "it's broken", or a test someone just did, into a complete report that a new thread can act on.
argument-hint: "[what happened]"
disable-model-invocation: true
---
What happened: $ARGUMENTS

Don't fix anything and don't guess at the cause.

1. Fill in what you already know. Ask for the rest in one message, as a short list: device and browser or app version, the steps, what was expected, what happened instead, the exact words on screen, whether it happens every time.
2. If something can't be known, write "unknown". Never invent a detail.
3. Give the report in one copyable block:

```text
Title:
Device:
Version or link:
Steps:
Expected:
Got:
Exact words on screen:
How often:
Already tried:
Done when:
```

4. For a test that passed, use the same block and write "worked" under Got. Name what the test did not cover.
5. Remove names, email addresses, table links and keys. Tell the owner to start a new thread with the report as its first message.
