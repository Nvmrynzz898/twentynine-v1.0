# 6. Shipping

15 minutes.

## The idea
A first version has **one user, one job, and a list of things it won't do**. The "not doing" list is what keeps it cheap.

## Pick your stack last
First write what the product must do. Then add a piece only if you can finish the sentence: "Without this, the user can't…"

| You need | Use |
|---|---|
| A page or tool for one person | A website. No server |
| Things saved across devices, or people live together | Add a Cloudflare server |
| Friends on Android who want an icon | The website first. Wrap it as an app when they ask |
| Code, history and checks | GitHub, always |

**This game's verdict.** You on a laptop and friends on Android is a reasonable goal. It's one game with two doors, not two products. The hard part was connecting players between countries, and both doors need that.

Two things to simplify next time:
- Put the website and server together on Cloudflare. One place to deploy.
- Use one way to connect players, through your own server. This game has two, so each change is tested twice.

## What happened in this build
It started as "friends can't join". Then came an app, friends, live tables, named bots and themes. Each was reasonable. Together they arrived before one real match with a friend abroad.

## Your task
1. Pick one small product. One person must want it this month. A page your marketing work needs is a good choice.
2. Type `/spec` and answer the questions.
3. Cut the first version in half. Move the rest to "not doing".
4. Set the budget: at most 170,000 tokens on the same usage screen as before.

## Done when
`SPEC.md` fits on one page and has one user, one job, a "not doing" list, checks and a budget.

## You should be able to say
- Why each piece of your stack is there.
- What would make you stop or shrink the product halfway.
- The order: spec, plan, build, check, review, merge, real test, release.

You're ready for the two missions in [README.md](README.md#two-missions-afterwards).
