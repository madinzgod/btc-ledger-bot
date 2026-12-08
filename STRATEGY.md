# Strategy: patient trend (capital preservation first)

The score is **final BTC × (1 − worst drawdown)**, so a deep dip costs exactly as much as the
same percentage of profit earns. This bot is therefore built to lose as little as possible
first: it sits in BTC cash by default and only risks capital on a strong, sustained uptrend
in an asset's price quoted in BTC (ETH, SOL and RAY are traded independently, each on its
own candle lines).

## Indicators (per asset, from its closes)

- Fast EMA, span 4 candles; slow EMA, span 96 candles (24 h).
- Short momentum: close ÷ close 8 candles ago − 1 (2 h).
- Long momentum: close ÷ close 128 candles ago − 1 (32 h).
- The highest close since entry, and the entry fill price.

## Entry — all of these, while flat

- At least 129 candles of the asset seen (the long momentum must exist), and the step is
  no later than 280 of 288.
- Fast EMA above slow EMA, and the close above the slow EMA.
- Short momentum ≥ +0.8% and long momentum ≥ +1.25% — the move must be strong now **and**
  sustained over 32 hours. This long gate is what keeps the bot out of bear-market rallies:
  in a persistent downtrend it almost never fires.
- Buy 25% of total holdings, trimmed to what the estimated free BTC balance can fund; if
  the fundable amount is under the 20% minimum order, no order is sent.

## Exit — any of these, selling 100%

- Fast EMA crosses below slow EMA (trend broken), or
- close ≤ 96% of the highest close since entry (trailing stop), or
- close ≤ 96% of the entry fill price (hard stop).

After an exit the asset rests for 8 of its candles before it can be bought again. No new
entries are opened after step 280; positions still held at the end are liquidated by the
replay at the last close, at the same 0.3% fee as an own sale.

## Eligibility fallback

A prize needs at least one filled trade. If nothing has filled by step 200 and the bot is
flat with no order waiting, it buys 20% of holdings on the next line and sells 100% on that
asset's next line — one bounded round trip (about 0.12% of holdings in fees) so the entry
is always prize-eligible, whatever the market did.

## Bookkeeping

The bot mirrors the ledger for its own decisions: per asset it tracks quantity, entry
price and its waiting order exactly (a fill happens at the open of the asset's next candle,
which the bot is holding when it answers that candle; an order whose asset has no candle
at the next step was rejected and is dropped), and it estimates total holdings as its BTC
balance plus every position at its latest close — the same figure the replay sizes orders
from. Decisions are a deterministic function of the candles seen: no randomness, no clock,
no external state.

## Why so selective

On the practice window (a broad +7…+10% uptrend in all three ratios) this configuration
trades 5 times and scores ≈1.029 BTC-equivalent, against ≈1.054 for always holding all
three assets from step 0 and ≈0.62 for the kit's candle-momentum baseline (440 trades of
fee bleed and whipsaw). On a sign-inverted copy of the same window (a downtrend mirror)
it scores ≈0.996 — it cannot make a falling market profitable, but the long-momentum gate
keeps its losses to a small fraction of buy-and-hold's (≈0.82). The design accepts giving up
some upside in strong trends in exchange for never being the bot that a bad window ruins.

## Revision V2 — what changed and the measurements behind it

Two parameter changes from the first version (30% size, +1.0% long gate), each supported
on its own and in combination, all measured with the kit's real ledger engine
(`sim/btc-ledger/ledger.ts`) on five windows: the practice window (288 steps), its two
halves as fresh replays, a sign-inverted mirror (each asset's prices p → p₀²/p), and a
return-shuffled copy (candle-to-candle close returns shuffled, seed 42). Winners were
picked worst-case first, then median, then the practice window — the score punishes the
worst dip, so the worst window is the one that matters.

| strategy | practice | half 1 | half 2 | inverted | shuffled | worst | median |
|---|---|---|---|---|---|---|---|
| V1 (30%, +1.0%) | 1.0352 | 0.9892 | 0.9903 | 0.9842 | 0.9948 | 0.9842 | 0.9903 |
| size 25% only | 1.0291 | 0.9910 | 0.9919 | 0.9868 | 0.9957 | 0.9868 | 0.9919 |
| long gate +1.5% only | 1.0331 | 0.9863 | 0.9903 | 0.9958 | 0.9948 | 0.9863 | 0.9948 |
| **V2 (25%, +1.25%)** | **1.0291** | **0.9910** | **0.9919** | **0.9961** | **0.9957** | **0.9910** | **0.9957** |
| hold thirds, no breaker | 1.0544 | 0.9750 | 1.0534 | 0.8231 | 1.0598 | 0.8231 | 1.0534 |
| hold thirds + 4% breaker, re-enter on trend | 1.0490 | 0.9750 | 1.0472 | 0.9182 | 1.0593 | 0.9182 | 1.0472 |
| hold thirds + 4% breaker, no re-entry | 1.0185 | 0.9750 | 1.0179 | 0.9374 | 1.0593 | 0.9374 | 1.0179 |

The alternative family — start invested in equal thirds and let a per-asset drawdown
breaker (tested at 3/4/5/6%) cut losses — was rejected on the same table: every breaker
variant's worst window (0.90–0.94) is far below patient trend's, because in a falling
market the allocation is already invested when the fall starts, the breaker realizes the
first X% on all three assets plus next-open slippage, and trend-based re-entry buys
bear rallies on the way down. Staying in cash until a trend is proven is the stronger
form of drawdown protection here. The shipped point is not a cliff: at 25% size, long
gates of +1.0/+1.25/+1.5/+2.0% score worst-case 0.9868/0.9910/0.9886/0.9886, and at a
+1.5% gate, sizes of 20/25/28/30% score worst-case 0.9909/0.9886/0.9872/0.9863 — the
neighborhood is a plateau, not a spike. The cost of the
revision is on the practice window itself (1.0291 vs V1's 1.0352): in a clean uptrend
the smaller size and stricter gate earn less. That trade is deliberate — the final
window's regime is unknown, and the revision buys a higher floor in every adverse
window measured.
