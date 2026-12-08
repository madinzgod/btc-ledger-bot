# BTC Ledger Bot — Patient Trend

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/madinzgod/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

An entry to make.fun's [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
bounty. The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles, paying a 0.3% fee per fill; it is scored on final BTC × (1 − worst
drawdown) over a 288-step window recorded after entries close.

The strategy — *patient trend* — is capital preservation first: stay in cash unless an
asset proves a strong, sustained uptrend (fast/slow EMA agreement plus +0.8% 2-hour and
+1.25% 32-hour momentum), risk 25% of holdings per position, exit on a trend break or a 4%
trailing/hard stop, and fall back to one small bounded round trip if nothing has traded by
step 200 so the entry always has the filled trade a prize requires. The full description is
in [STRATEGY.md](STRATEGY.md).

## Run

```sh
node main.ts < candles.ndjson > decisions.ndjson
```

One JSON candle line in (BTC-quoted, pBTC integer strings), one JSON decision line out,
in lockstep, until end of input. Node 22.18+, no dependencies.
