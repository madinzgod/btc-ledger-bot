# Strategy — Full Long (V3)

The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles. It is scored on final BTC × (1 − worst drawdown) over a 288-step window
recorded after entries close (2026-12-11T12:15Z → 2026-12-14T12:00Z).

## The directive behind this revision

V1 and V2 were defensive: stay in cash until an asset proves a long uptrend, risk 25–30%
per position, protect the worst case first. The owner overruled that posture for V3 —
"BTC is rising, target full long" — so this version is positioned aggressively long:
maximum allocation, no momentum gate, no cash reserve, no hedging. The measurements below
were still run honestly across downtrend and chop windows, and the downtrend cost is
reported as-is; the owner accepted that risk.

## How the bot decides

Per asset, on that asset's own lines only. One decision per line, fills at the next
candle's open, 0.3% fee per fill, order sizes are whole percents of total holdings
between 20 and 100.

- **Entry.** Once the global step reaches 4 (one hour in — the first prints of a window
  are the noisiest), buy **33% of total holdings** in the asset, trimmed to what the
  estimated free BTC balance can fund; an order the trim squeezes under the 20% minimum
  is not sent, and the asset retries on its next line. All three assets are bought at
  their first opportunity, so from step ~5 the bot is ~99% invested (33% × 3, less fees)
  and holds no deliberate cash.
- **Exit — the only one.** If a close falls **5% under the highest close since the entry
  fill** (a trailing stop), sell 100% of that asset and do not buy it again. A position
  that never falls 5% from its peak is held into the end-of-window liquidation. There is
  no EMA exit, no hard stop and no profit-taking.
- **No shorts.** The ledger has none: a sell only closes what is held. "Full long" here
  means maximum sustained long exposure, never a negative position.
- **Fallback.** If no order has filled by step 200, buy 20% on the next line that arrives
  while flat with nothing waiting to fill, and sell 100% on that asset's next line — one
  bounded round trip so the entry always has the filled trade the prizes require. With
  normal fills at step ~5 this is unreachable; it is insurance against missing early
  candles in the recorded tape.

The bot mirrors the ledger for its own decisions (per-asset quantity and waiting order
settled at the next candle's open; total holdings estimated as BTC balance plus every
position at its latest close) and is fully deterministic: two runs on the same candles
answer identically.

## How the configuration was chosen

Everything was measured with the kit's real ledger engine (`sim/btc-ledger/ledger.ts`)
over a 15-window panel built from the one real tape available (the practice window):
the practice window itself, its two halves as fresh replays, a sign-inverted mirror,
three return shuffles, drift-tilted copies (−0.15%, −0.075%, +0.075%, +0.15% per candle),
and joint 24-step block bootstraps (seeds 7/123/2024) plus an inverted bootstrap —
9 uptrend, 4 downtrend and 2 chop windows by equal-weight basket return. 98 full-long
configurations were swept (allocation style × entry delay × exit rule × re-entry ×
mid-window rotation), then a fine grid around the leader (trailing stop 3–10% × delay
0–8). Selection rule, set by the directive: the winner of the uptrend-heavy panel
aggregate (plain mean), with worst/median reported alongside.

Findings that shaped the shipped point:

- Pure buy-and-hold (no exit at all) has the best uptrend windows (mean 1.1336) and a
  catastrophic downtrend tail: worst window 0.4979, downtrend mean 0.7150 — in the
  −0.15%-drift window it finishes at 0.7060 BTC with a 29.5% drawdown.
- A 5% trailing stop keeps almost all of the uptrend capture (1.1277) and cuts the
  downtrend damage by more than half (downtrend mean 0.8988, worst 0.8876). The stop
  level is a plateau, not a spike: 3–6% all score panel means 1.0327–1.0411; 5% is the
  peak, 4% and 6% are within 0.007.
- Re-entering after a stop is a trap: every re-entry variant's worst window collapsed
  to ~0.46–0.49 (it re-buys every leg of a falling market). Shipped: no re-entry.
- Concentration (100% into the early momentum leader, or 50/50 into the top two) never
  beat equal thirds on the aggregate; mid-window rotation out of losers was neutral to
  slightly negative. Shipped: equal thirds, no rotation.
- Entry delay 0–8 candles is within noise (±0.001); 4 is shipped as a small guard
  against first-print noise at no measured cost.

## Measured results (score = final BTC × (1 − worst drawdown))

| window | regime | V3 full long | buy & hold thirds | V2 (live entry) | V1 |
|---|---|---|---|---|---|
| practice full 288 | up | **1.0592** (F 1.0859, DD 2.46%, 3t) | 1.0544 | 1.0291 | 1.0352 |
| half 1 | chop | 0.9815 | 0.9750 | 0.9910 | 0.9892 |
| half 2 | up | 1.0511 | 1.0534 | 0.9919 | 0.9903 |
| inverted | down | 0.9164 (F 0.9609, DD 4.63%, 6t) | 0.8231 | 0.9961 | 0.9842 |
| shuffled (seed 42) | up | 1.0538 | 1.0598 | 0.9957 | 0.9948 |
| tilt −0.15%/candle | down | 0.8876 | 0.4979 | 0.9967 | 0.9967 |
| tilt −0.075%/candle | down | 0.8915 | 0.7256 | 0.9970 | 0.9970 |
| tilt +0.075%/candle | up | 1.3150 | 1.3129 | 1.1424 | 1.1708 |
| tilt +0.15%/candle | up | 1.6245 | 1.6266 | 1.2564 | 1.3077 |
| shuffled seed 7 | up | 1.0535 | 1.0595 | 0.9541 | 0.9483 |
| shuffled seed 99 | up | 1.0605 | 1.0636 | 0.9750 | 0.9700 |
| bootstrap seed 7 | chop | 0.8896 | 0.8907 | 0.9833 | 0.9800 |
| bootstrap seed 123 | up | 0.9594 | 0.9848 | 0.8373 | 0.8084 |
| bootstrap seed 2024 | up | 0.9724 | 0.9877 | 0.9945 | 0.9934 |
| bootstrap 123 inverted | down | 0.9000 | 0.8133 | 0.8458 | 0.8163 |
| **panel aggregate** | | **mean 1.0411, worst 0.8876, median 0.9815** | mean 0.9952, worst 0.4979 | mean 0.9991, worst 0.8373, median 0.9945 | mean 0.9988 |

On the narrower 5-window basis V1/V2 were selected on (practice, halves, inverted,
shuffled-42): V3 mean 1.0124 / worst 0.9164 / median 1.0511 against V2's 1.0008 /
0.9910 / 0.9957. So V3 does **not** dominate V2: it wins the aggregate, the practice
window and the median there, and loses the worst window (the inverted tape, 0.9164 vs
0.9961) — the direct price of full-long exposure, accepted by the owner.

Robustness check on two bootstrap seeds held out of the selection panel: seed 555
(chop) V3 0.9555 vs hold 0.9661 vs V2 0.9981; seed 31337 (up) V3 0.9365 vs hold 0.9765
vs V2 0.8315. In choppy bootstraps the trailing stop whipsaws (it sells a dip and stays
out), which is this design's known cost; on trending tapes it is near-free insurance.

## Known weaknesses

- If the final window (Dec 11–14) trends down, this bot will score ~0.89–0.92 where the
  defensive V2 would have kept ~0.996. That is the directive's accepted risk, not a
  surprise: the position is the bet.
- In choppy, mean-reverting tapes the 5% trailing stop can sell the bottom of a dip and
  sit in BTC while the asset recovers (bootstrap seed 123: 0.9594 vs hold's 0.9848).
- All evidence still derives from one real 3-day tape; tilts, shuffles and bootstraps
  are transforms of it, not independent data. The final window may behave unlike every
  window in the panel.
- The assets are quoted in BTC: full long here is long ETH/SOL/RAY *against BTC*. If BTC
  itself outruns the alts in the final window, this bot loses to simply having kept the
  starting BTC — no configuration of this entry can express "long BTC".
