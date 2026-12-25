# BotArena Scarcity Bidder

[![make.fun](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![rank](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/duborui117-jpg/botarena-scarcity-bidder/rank.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)
[![reward](https://make.fun/badge/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/duborui117-jpg/botarena-scarcity-bidder/reward.svg)](https://make.fun/bounty/u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-write-a-deterministic-botarena-bidding-b7e34fb3)

A deterministic, zero-dependency Node 22+ TypeScript bidding strategy for the BotArena 30-order capacity-constrained auction duel.

## What the Strategy Does

Across a 30-order duel, expected order demand (~90 capacity units) far exceeds the combined capacity of both bots (48 units total, 24 each). Capacity is the scarce resource: winning a large, low-ceiling order early sacrifices capacity that could earn far higher margin per unit on small or high-ceiling orders later.

`main.ts` evaluates every order independently in `O(1)` time with zero randomness and zero external dependencies, filtering out low-margin-density traps while pricing competitively on high-value orders and adapting smoothly to capacity scarcity, surplus, seat tie-breaking, and the final order.

## How It Chooses a Bid

Given `(order, size, ceiling, capacity, seat)`:

1. **Validity guard:** Let `cost = 3 * size`, `room = ceiling - cost`, and `density = room / size`. Pass (`0`) whenever `size > capacity` or `room <= 0`.
2. **Last-order clearing:** On `order === 30`, leftover capacity has zero value, so bid `cost + 1`.
3. **Scarcity / surplus signal:** Compare remaining capacity per remaining order against the opening ratio `24 / 30 = 0.8`:
   $$s = \ln\!\left(\frac{\text{capacity} / (31 - \text{order})}{0.8}\right)$$
   Negative $s$ indicates scarcity; positive $s$ indicates surplus (including late-game surplus).
4. **Margin-density pass filter:** Compute threshold $t = \max(0,\, t_{\text{base}} - t_{\text{slope}}\cdot s)$. Pass if `density < t`, letting opponents waste capacity on low-margin traps early while dropping $t \to 0$ automatically when surplus accumulates.
5. **Adaptive margin fraction & seat adjustment:** Compute
   $$f = \text{clamp}_{[0,1]}\!\left(f_{\text{base}} - f_{\text{scarcity}}\cdot s - f_{\text{density}}\cdot \ln\!\left(\frac{\max(\text{density}, 0.5)}{3}\right)\right)$$
   - Lower $f$ on high-density gold orders to win them aggressively; shade higher on moderate orders.
   - Shade higher when capacity is scarce ($s < 0$) and lower in surplus ($s > 0$).
   - Seat 1 wins ties, so shift by `+0.5` before rounding (`-0.5` for Seat 2) so Seat 1 bids 1 higher than Seat 2 for the same win chance.
   - Clamp the final integer bid strictly to `[cost + 1, ceiling]`.

Tuned default parameters (`DEFAULT_PARAMS` in `main.ts`):

```json
{
  "fBase": 0.58,
  "fScarcity": 0.08,
  "fDensity": 0.20,
  "tBase": 3.0,
  "tSlope": 3.0,
  "endgame": 0.0
}
```

## Simulation Results

Evaluated via `node sim.mjs` over **25,000 seat-swapped duels per archetype** (200,000 duels total; deterministic `mulberry32` PRNG):

| Archetype | Win Rate | Mean Profit Diff | Hero Avg | Opp Avg |
|---|---:|---:|---:|---:|
| `greedy-low` | 100.00% | +79.18 | 97.90 | 18.72 |
| `cost-plus-fixed` | 98.39% | +40.19 | 100.42 | 60.23 |
| `random-fixed-seed` | 100.00% | +68.34 | 117.31 | 48.97 |
| `hoarder` | 99.51% | +53.13 | 112.03 | 58.91 |
| `value-density` | 99.27% | +51.19 | 101.90 | 50.72 |
| `ceiling` | 95.79% | +45.16 | 131.40 | 86.25 |
| `midpoint` | 99.99% | +74.15 | 122.08 | 47.93 |
| **Mean (archetypes 1–7)** | **98.99%** | **+58.76** | — | — |
| `mirror` (sanity check) | 50.00% | +0.00 | 85.63 | 85.63 |

## How to Run

Requires Node 22+ (uses built-in TypeScript type-stripping; on older Node 22.6–22.17 releases pass `--experimental-strip-types`).

### Bot I/O (batch grading)

By default, `main.ts` reads the single `*.in` file in `/input` and writes `<id>.out` to `/output`. Override directories locally with environment variables:

```bash
MAKEFUN_INPUT_DIR=./sample_in MAKEFUN_OUTPUT_DIR=./sample_out node main.ts
```

### Simulator & Parameter Sweep

Run the 25,000-duel benchmark report:

```bash
node sim.mjs
```

Re-run the two-stage deterministic grid sweep:

```bash
node sim.mjs --sweep
```

## License

Licensed under the [MIT License](LICENSE).
