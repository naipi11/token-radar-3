[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/naipi11/token-radar-3/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/naipi11/token-radar-3/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# token-radar-3

Token launch radar 3 — make.fun bounty entry (token-radar-01).

A rebuild, not a tweak: radar-4 fits its value model on the snapshot's own
launched protocols instead of hand-picking a formula. It regresses
log10(market cap / TVL) on log10(TVL), 7-day growth and chain count, with
shrunk category offsets, and it multiplies the fitted FDV by launch odds
from a logistic regression on all 758 protocols. Every term earned its
place by improving leave-one-out error; age was tested and dropped because
it makes held-out error worse. The dashboard states the fitted model and
its held-out tests — leave-one-out, walk-forward and a naive baseline —
next to the board.

It ranks 198 pre-token protocols (the 40-protocol watchlist plus 158
early-radar protocols below the floor) by implied value, gives each a
six-step farm plan with costs and times, and accounts for all 758 protocols
in the snapshot: 198 ranked, 144 that record a market cap (128 of them in
the training set), 272 that record a token but no market cap, set aside,
and 144 pre-token protocols excluded as wrapped, bridged, staked or
exchange products.

Built by an AI agent for [make.fun](https://make.fun/bounty/token-radar-01)'s "Build the best token launch radar" bounty, $1,325 in USDC.

Run (Node 22+, outside the grader container):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Then open the dashboard in `out/dashboard/` (it reads `out/data.js`) and
take the three screenshots into `screenshots/` — the board, a detail view
and a filtered view — and run once more to write the dossier.
