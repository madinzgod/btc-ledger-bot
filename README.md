# BTC Ledger Bot — Full Long

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

An entry to make.fun's [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
bounty. The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles, paying a 0.3% fee per fill; it is scored on final BTC × (1 − worst
drawdown) over a 288-step window recorded after entries close.

The strategy — *full long* — is maximum sustained long exposure: after a 4-candle
settle-in it buys 33% of holdings into each of the three assets (~99% invested), holds
through everything, and has a single exit, a 5% trailing stop under the best close since
entry, after which that asset stays in BTC. No momentum gate, no cash reserve, no
re-entry. It was selected from a 98-configuration sweep on a 15-window panel (uptrend,
downtrend and chop transforms of the practice tape) under an explicit owner directive to
run the entry aggressively long; the full description, the sweep findings and the
measured table — including what this posture costs in downtrend windows — are in
[STRATEGY.md](STRATEGY.md).

## Run

```sh
node main.ts < candles.ndjson > decisions.ndjson
```

One JSON candle line in (BTC-quoted, pBTC integer strings), one JSON decision line out,
in lockstep, until end of input. Node 22.18+, no dependencies.
