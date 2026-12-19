# Flash Sale Showdown

**Play it:** https://ellaholl.com/flash-sale-showdown/ · **About it:** https://ellaholl.com/projects/flash-sale-showdown/

A browser game about what really happens when a store gets busy. A six-piece capsule drops in limited stock, a
crowd of shoppers arrives, and you have 45 seconds to secure as much value as you can.

It isn't tied to any commerce platform: the store, the 7-step checkout and the API paths are generic, modeled on
how most online stores check out.

## How to play

```sh
npm run dev      # then open http://localhost:5174
```

- **Score** = the value of everything you check out + **$100 per complete look** (a top, a bottom and a bag or accessory).
- **Your bag doesn't hold stock.** Like most stores ("reserve at checkout"), stock is checked and reserved only on the
  last of the 7 checkout requests, `POST /orders`. If anything in your bag sells out first, the whole order fails and the bag stays as it was.
- **The server handles 4 requests at once.** The rest wait in a queue, so a big crowd slows everyone down.
- Limit 2 of each item per order; check out as often as you like.
- **Seeds are levels.** The seed picks the drop (two tops, two bottoms and two accessories from a larger pool, with
  their colours and prices) and every shopper's strategy and timings, so the same seed and crowd replay the same
  competition. "Copy challenge link" shares `?seed=…&shoppers=…`.

After each round you get your score and rank, a breakdown (items, looks, orders, failed checkouts, time spent queued),
a few plain-language lessons about why things went the way they did, your last checkout request by request, and the
whole round on one timeline. Best scores per crowd size are saved in your browser.

## What's here

| Path | What it is |
| --- | --- |
| `game/engine.js` | The game: the seeded drop (`catalogFor`), stock, the queued server, the 7-step checkout, seeded shoppers, scoring. No DOM, so it runs in tests. |
| `game/app.js` | The screens: setup, countdown, scoreboard, the drop, your bag, leaderboard, results. |
| `game/charts.js` | The request-by-request and whole-round charts. |
| `test/engine.test.mjs` | `npm test`: same seed = same round, stock never goes negative, scores add up, mid-checkout sell-outs fail the whole order. |

The engine takes a clock. The browser uses the real one; the tests use a virtual clock that jumps straight to the next
timer, so a whole 45-second round with 30 shoppers plays in milliseconds and in exactly the same order every time.

## Why simulated, not a real backend

The competition is simulated on purpose: every visitor gets their own private store, a seed can replay a crowd
exactly, and nobody floods a real server with pretend shoppers. The request sequence and the rules (stock reserved
only when the order is placed, whole-order failure) follow a typical e-commerce checkout. The timings are invented;
a next step could calibrate them against a real store's request timings.

## Ideas for later

- A shared leaderboard per seed (a small serverless function + database).
- A daily seed everyone plays.
- Power-ups that mirror real features: saved payment details (one fewer request), express checkout, a waitlist.

## Deploying

Every push to `main` runs the tests and, if they pass, publishes `game/` with GitHub Pages
(`.github/workflows/pages.yml`). Because ellaholl.github.io uses the custom domain ellaholl.com, the game is served at
https://ellaholl.com/flash-sale-showdown/, on the same site as the portfolio, which embeds it on the project page.
