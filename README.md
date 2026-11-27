# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Chiiii318/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Chiiii318/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over the sealed DefiLlama snapshot of 14 November 2026 (758 protocols). It ranks every protocol that records no token — and is not a wrapped, staked, bridged or versioned product of one that already trades — by an implied launch value, and gives each one a concrete farm plan. The snapshot's 40-protocol watchlist is the floor: the board covers all 40 and adds 158 early rows below the $50M floor, 198 rows in all. Protocols whose token already trades are never ranked; they are shown separately, at the market's own values, as the comparables that price the board.

## The model (comps-1)

Implied value is calibrated from the snapshot itself, not asserted. For each category, the comparables are the snapshot's launched protocols in that category: each one's market cap / TVL is winsorized to [0.02, 2.0], the category median is shrunk toward the global median (0.246x, from 120 comparables) with a prior weight of 6, and a category with no comparables uses the global median.

```
implied = round( TVL x multiple(category)
               x (1 + clamp(7d TVL change, -60, 120) / 100 x 0.5)
               x (0.6 + min(age in days, 1095) / 1095 x 0.4) )
```

Age is how long DefiLlama has tracked the protocol — how long it has run with no token. Every row of `board.json` carries the exact multiple, growth and maturity figures it was scored with, and the dashboard recomputes each row from those figures and shows the match. Each farm plan is derived from the protocol's own record: its category picks the two qualifying actions, its first chain sets the gas, its TVL sets the capital and its age sets the hold — seven steps, each with a cost and a time. No protocol name is special-cased anywhere.

The dashboard (`dashboard/`) is a static page with no network: a sortable, filterable board (search, category, chain, watchlist/early scope), a detail view for every protocol with its pricing arithmetic and farm plan, a comparables view of the launched protocols, and a model sandbox that re-ranks the board live under other growth weights and multiple scales. `board.json` and `dossier.json` at the root are the program's own output on this snapshot, committed so the entry can be read without running it.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

In the grader's container the sealed snapshot is mounted at `/input`. Locally, pass the kit's snapshot instead: `--input <kit>/input/snapshot.json`. The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory, deterministically — the same snapshot writes the same bytes on every run. Node.js 22.18 or later, standard library only.

---

<sub>Entered on [make.fun](https://make.fun/?ref=b1txph5j&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
