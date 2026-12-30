# 0. Set up the project

10 minutes.

## The idea
A project is one place for one product. It remembers your rules and starts a **thread** for each job. A thread is a separate chat with its own copy of the code.

## What happened in this build
Everything went into one chat: rules, friends, the server, the Android app, and advice. It got slow and expensive, and early details were lost when it was shortened.

## Your task
1. Open [claude.ai/code/projects/browse](https://claude.ai/code/projects/browse) and click **New project**.
2. Name it. Under **Context**, add the `twentynine-v1.0` repository. Leave **Project coordinator** on. Click **Create project**.
3. Open the gear, then **Project settings**, **General**, **Project instructions**. Paste the block from [README.md](README.md#project-instructions-to-paste).
4. In the project conversation, send: `Start one thread for my course. In it, read HANDOVER.md and list the open problems.`
5. Click that thread to open it. This is your course thread. Type in **its** message box from now on.

Labels can move. If one is missing, look for the closest match and tell Claude what you see.

## About moving the old chat
You can use **Move to project** on it. Treat it as an archive. Keep working in it and you carry its whole history, and its cost, with you.

New instructions reach new threads only, not ones already running.

## Done when
The thread lists the open problems from `HANDOVER.md` without you explaining the game.

## You should be able to say
- What a project, a thread and a repository each hold.
- Why each fix gets its own thread, but the course stays in one.
- Why a new thread can't see work that was never merged into `main`.
