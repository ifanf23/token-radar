# ifanf23/token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ifanf23/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ifanf23/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A radar for protocols that record no token: it ranks them by what a token could be worth, priced from the market that already trades competitors of theirs.

## What it does

The snapshot lists 758 protocols, 40 of them on a watchlist. Of the protocols that carry no token
at all — no market cap, no CoinGecko id, no symbol — the radar ranks **226** by one implied value:
all 40 watchlist slugs, plus the 186 largest pre-token protocols below the $50M floor, which is
where the earliest of them sit.

The value is not a hand-written multiple. It is fitted from the snapshot on every run:

| term | what it is | where it comes from |
| --- | --- | --- |
| size | least-squares power law of `log10(mcap/TVL)` on `log10(TVL)` | the 119 live-token protocols in the snapshot (slope −0.528, R² 0.173) |
| category | median residual of the protocol's category against that line, shrunk toward the market median by its own peer count, clamped at ±0.45 in log₁₀ | the same comparables, grouped by category |
| growth | `1 + clamp(change_7d, −60, 120)% × 0.45` | the snapshot's own 7-day reading |
| maturity | `0.55 + min(age, 1460)/1460 × 0.45` | `listed_at` |
| records gap | `0.92×` when the record lacks the category or the 7-day change | the record itself |

```
implied = max(1, round(TVL × size × category × growth × maturity × gap))
```

The fit is honest about its weakness: size alone explains only about 17% of how comparables are
priced. The board is a relative ordering under one stated model, not a forecast of any token's price.

Every row also carries a **farm plan** of 3 to 12 steps — the actual action on that protocol's own
chains, what it costs, and how long to hold — generated from the protocol's record, its category,
its chains, its TVL and its age. No protocol is special-cased.

## The dashboard

Static HTML, CSS and one script. No framework, no build step, no network call: it reads
`window.RADAR` out of `data.js`, which is written from the same board as `board.json`, so the page
and the board cannot disagree.

- search across name, category, chain and slug
- category filter, listed with counts
- scope: every ranked protocol, watchlist only, below the floor, multi-chain only, rising this week
- six sorts: rank, TVL, 7-day change, longest without a token, implied value per dollar of TVL, name
- a detail drawer per protocol showing the arithmetic that produces its number, term by term
- the comparables the fit was drawn from, with their own mcap/TVL ratios
- `Show the arithmetic` opens the model and the fit's own statistics, including the R² caveat

## Run it

```sh
# the grader mounts the sealed snapshot at /input and reads /output
node main.ts

# locally
mkdir -p out && node main.ts --input ../token-radar-01-kit/input/snapshot.json --output out
```

Under Node 22 with no dependencies. It writes `board.json`, `data.js`, the dashboard and the
screenshots into the output directory, refuses to write a board the gate would reject, and writes
`dossier.json` last.

## Layout

```
main.ts                  the entrypoint: read, model, refuse, write
lib/model.ts             the fit, the scoring, the farm plans, the gate's own checks
dashboard/index.html     the page
dashboard/app.css        its style
dashboard/app.js         the page over window.RADAR
screenshots/             the board, a detail view, a filtered view
vendor/makefun-board.ts  buildDossier, vendored from the kit
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=xcpfsnyz&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
