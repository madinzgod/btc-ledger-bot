# BTC Ledger Bot — Adaptive Leader

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

An entry to make.fun's [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
bounty. The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles, paying a 0.3% fee per fill; it is scored on final BTC × (1 − worst
drawdown) over a 288-step window recorded after entries close.

The strategy — *adaptive leader* — is a cross-sectional momentum rotation with
volatility-targeted sizing and a hard drawdown guard: it holds only the single strongest
asset by 48-candle momentum (entered above +1% with a positive 8-candle confirmation),
sizes the position by the asset's own realized volatility (33% at the 0.25% reference,
clamped to 20–45% of holdings), rotates when another asset beats the holding's momentum
by 3% while the holding's short momentum has turned negative, exits on a 4% trailing
stop, and sells everything and stops trading if mirrored equity falls 1.5% under its
peak. It was selected by a tournament: 192 configurations raced on a 28-window panel of
resampled regimes (up, down, sideways, crash) against the live V3 entry, and this variant
won on the distribution — worst window 0.9531 and median 0.9893, against V3's 0.8426 and
0.9683 on the same panel — then confirmed on 8 held-out windows never used in selection
(worst 0.9582 vs V3's 0.8869). The full description, the sweep findings and the measured
tables — including what this posture costs on a clean rally, where it trails V3 — are in
[STRATEGY.md](STRATEGY.md).

## Run

```sh
node main.ts < candles.ndjson > decisions.ndjson
```

One JSON candle line in (BTC-quoted, pBTC integer strings), one JSON decision line out,
in lockstep, until end of input. Node 22.18+, no dependencies.
