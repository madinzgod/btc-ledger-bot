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
- Short momentum ≥ +0.8% and long momentum ≥ +1.0% — the move must be strong now **and**
  sustained over 32 hours. This long gate is what keeps the bot out of bear-market rallies:
  in a persistent downtrend it almost never fires.
- Buy 30% of total holdings, trimmed to what the estimated free BTC balance can fund; if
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
trades 5 times and scores ≈1.035 BTC-equivalent, against ≈1.054 for always holding all
three assets from step 0 and ≈0.62 for the kit's candle-momentum baseline (440 trades of
fee bleed and whipsaw). On a sign-inverted copy of the same window (a downtrend mirror)
it scores ≈0.983 — it cannot make a falling market profitable, but the long-momentum gate
keeps its losses to about a fifth of buy-and-hold's (≈0.82). The design accepts giving up
some upside in strong trends in exchange for never being the bot that a bad window ruins.
