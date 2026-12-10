# Strategy — Adaptive Leader (V4)

The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on
15-minute candles. It is scored on final BTC × (1 − worst drawdown) over a 288-step window
recorded after entries close (2026-12-11T12:15Z → 2026-12-14T12:00Z). Only three assets
are tradable: the kit records ETH, SOL and RAY against BTC, not the other eleven of the
brief's fourteen, so "cross-sectional" here means across those three.

## Why this revision exists

V3 (live entry, practice 1.0592) is maximum long exposure: ~99% invested from step 5 with
a single 5% trailing stop. On the tournament panel below its worst window is 0.8426 and its
downtrend-window mean is 0.8869 — if the final tape falls, it gives back a tenth of the
score. V4 is built the other way round: the score multiplies final BTC by (1 − drawdown),
so drawdown control is worth as much as return, and the bot is selected for the best
distribution (highest median and highest worst window) across many resampled regimes, not
for the practice tape. It gives up rally upside to buy a worst window above 0.95.

## How the bot decides

Per asset, on that asset's own lines only. One decision per line, fills at the next
candle's open, 0.3% fee per fill, order sizes are whole percents of total holdings
between 20 and 100. It mirrors the ledger exactly (positions, pending orders, total
holdings from BTC plus positions at latest closes) so its decisions are deterministic.

- **Momentum, cross-sectional.** Per asset it tracks the 48-candle return (12 hours) and
  the 8-candle return. The leader is the asset with the highest 48-candle return.
- **Entry.** Once 48 closes have been seen, if this asset is the leader, its 48-candle
  return is at least +1%, and its 8-candle return is positive, buy a volatility-targeted
  percent of total holdings (see below), trimmed to what the estimated free BTC can fund;
  an order the trim squeezes under the 20% minimum is not sent, and the asset retries on
  its next line. Only one asset is ever held at a time.
- **Volatility-targeted sizing.** Size = 33% × (0.25% / realized 32-candle per-candle
  log-return stdev), clamped to 20–45% of holdings. Calm tape invests up to 45%; violent
  tape invests the 20% minimum. The thresholds come from the practice tape: realized
  32-candle stdev runs ~0.20% median, ~0.46–0.65% at p90.
- **Rotation.** While holding, if another asset's 48-candle return beats the holding's by
  3% or more while the holding's 8-candle return has turned negative, sell 100%. The new
  leader is entered by the normal entry rule on its own line.
- **Trailing stop.** A close 4% under the highest close since the entry fill sells 100%.
  No re-entry after a stop except through the normal entry gate after an 8-candle
  cooldown.
- **Hard drawdown guard.** When mirrored equity falls 1.5% under its peak, every holding
  is sold at once and trading ends for the window — no re-entry. While flat in BTC the
  equity cannot climb back toward the old peak, so re-arming would either re-fire at once
  or let the bot risk a second drawdown leg from a lower base.
- **Eligibility fallback.** With no filled trade by step 200, buy 20% on the next line
  that arrives while flat with nothing waiting to fill, and sell 100% on that asset's
  next line, so the entry always has the filled trade the prizes require. Unreachable
  when entries fill normally.

## What was swept

Kit engine (`sim/btc-ledger/ledger.ts`, exact integers) throughout. Tournament panel: 28
windows — the V3 15-window panel (practice full/halves, inverted, shuffles, drift tilts
±0.075%/±0.15%, joint 24-step block bootstraps) plus crash tilts (−0.30%, −0.225%), a
melt-up tilt (+0.30%), six more bootstraps (seeds 555, 31337, 42, 999, 2025, 777), an
inverted bootstrap, a shuffled seed 5, and two demeaned sideways shuffles (drift removed,
basket ≈ 0). Regimes by basket return: 14 up / 7 down / 7 chop. A separate 8-window
held-out set (bootstraps 21/22/23/24, tilt −0.20%, shuffled 77, demeaned 99, inverted
bootstrap 777) was never used in selection.

192 configurations in the main factorial (lookback 32/48 × entry threshold 1%/1.5%/2% ×
rotation off/3% × guard 2%/2.5% × re-arm never/32 steps × trailing stop 4%/5% ×
volatility cap 33%/45%), plus one-axis-at-a-time probes around the defaults. Decisive
findings:

- Re-arming after the guard fires is the single biggest worst-window killer: at the same
  2.5% guard, never re-entering scores worst 0.9461 against 0.8334 for re-entering after
  32 flat steps — the bot re-buys into a still-falling market. The shipped guard never
  re-enters.
- A tight guard (1.5%) with no re-entry is the best worst-window point (0.9531) and costs
  almost nothing on median (0.9893 vs 0.9930 for the best-median variant).
- Rotation as implemented hurts unless the gap is wide: a 1.5–2% gap churns positions
  (worst 0.84, mean 1.01); 3% holds the worst window; no rotation at all is nearly as
  good and wins the median. 3% shipped — it fires only when leadership is clear (the
  practice tape's leader–laggard 48-candle spread is 1.86% median, 2.53% at p75).
- Holding the top 2 or all 3 assets is worse on worst-window than holding only the
  leader (0.79–0.82 vs 0.83+ at the defaults); concentration is what the guard protects.
- Volatility scaling is roughly neutral on the worst window and slightly positive on
  mean/chop; kept, with the cap at 45% rather than 33% for more calm-tape exposure.
- Lookback 48 beats 32 on worst-window (0.9061 vs 0.8334 at the defaults); 64 is worse
  than 48. Entry threshold 1% beats 0.5%/1.5%/2% on worst-window at lookback 48.

## Tournament table (score = final BTC × (1 − worst drawdown); kit engine)

| window | regime | V4 adaptive leader | V3 full long (live) | robust V3 | V2 |
|---|---|---|---|---|---|
| practice full 288 | up | 1.0040 (F 1.0147, DD 1.06%, 8t) | 1.0592 | 1.0123 | 1.0291 |
| half 1 | chop | 0.9860 (3t) | 0.9815 | 0.9928 | 0.9910 |
| half 2 | up | 1.0107 (5t) | 1.0511 | 0.9933 | 0.9919 |
| inverted | down | 0.9649 (8t) | 0.9164 | 0.9964 | 0.9961 |
| shuffled 42 | up | 0.9972 (9t) | 1.0538 | 0.9986 | 0.9957 |
| tilt −0.15% | down | 0.9903 (10t) | 0.8876 | 0.9967 | 0.9967 |
| tilt −0.075% | down | 0.9822 (14t) | 0.8915 | 0.9970 | 0.9970 |
| tilt +0.075% | up | 1.1898 (6t) | 1.3150 | 1.0690 | 1.1424 |
| tilt +0.15% | up | 1.4108 (8t) | 1.6245 | 1.1497 | 1.2564 |
| shuffled 7 | up | 0.9983 (13t) | 1.0535 | 0.9710 | 0.9541 |
| shuffled 99 | up | 0.9964 (12t) | 1.0605 | 0.9893 | 0.9750 |
| bootstrap 7 | chop | 0.9531 (4t) | 0.8896 | 0.9864 | 0.9833 |
| bootstrap 123 | up | 0.9582 (10t) | 0.9594 | 0.9186 | 0.8373 |
| bootstrap 2024 | up | 0.9678 (6t) | 0.9724 | 0.9981 | 0.9945 |
| bootstrap 123 inv | down | 0.9734 (6t) | 0.9000 | 0.9340 | 0.8458 |
| tilt −0.30% (crash) | down | 0.9961 (2t) | 0.8838 | 0.9961 | 0.9961 |
| tilt −0.225% | down | 0.9964 (2t) | 0.8868 | 0.9964 | 0.9964 |
| tilt +0.30% | up | 1.9702 (6t) | 2.4796 | 1.3863 | 1.5288 |
| bootstrap 555 | chop | 0.9668 (6t) | 0.9555 | 0.9981 | 0.9981 |
| bootstrap 31337 | up | 0.9636 (4t) | 0.9365 | 0.9175 | 0.8315 |
| bootstrap 42 | up | 0.9620 (4t) | 0.9053 | 0.9969 | 0.9818 |
| bootstrap 999 | down | 0.9715 (4t) | 0.8426 | 0.9602 | 0.9093 |
| bootstrap 2025 | chop | 1.0305 (6t) | 0.8976 | 0.9492 | 0.8563 |
| bootstrap 777 | up | 0.9643 (4t) | 0.9987 | 0.9554 | 0.9616 |
| bootstrap 555 inv | chop | 0.9647 (6t) | 0.9642 | 0.9626 | 0.9475 |
| shuffled 5 | up | 0.9975 (14t) | 1.0147 | 0.9761 | 0.9775 |
| demeaned 11 | chop | 0.9882 (3t) | 0.9801 | 0.9951 | 0.9939 |
| demeaned 12 | chop | 0.9914 (3t) | 0.9830 | 0.9952 | 0.9946 |
| **panel (28)** | | **worst 0.9531 / med 0.9893 / mean 1.0409 / up 1.0993 / down 0.9821** | **worst 0.8426 / med 0.9683 / mean 1.0480 / up 1.1774 / down 0.8869** | **worst 0.9175 / med 0.9952 / mean 1.0032** | **worst 0.8315 / med 0.9929 / mean 0.9986** |

On the original 15-window panel V4 scores worst 0.9531 / median 0.9903 / mean 1.0255
against V3's 0.8876 / 0.9815 / 1.0411. The gate — beat the live V3 entry on both panel
median and panel worst-window — passes on the 28-window tournament, on the 15-window
panel, and on the held-out set below.

## Held-out verification (8 windows, never used in selection)

| window | regime | V4 | V3 full long | robust V3 | V2 |
|---|---|---|---|---|---|
| hout-boot21 | chop | 0.9684 | 0.9434 | — | — |
| hout-boot22 | chop | 0.9607 | 0.9276 | — | — |
| hout-boot23 | chop | 0.9615 | 0.8984 | — | — |
| hout-boot24 | chop | 0.9613 | 0.8977 | — | — |
| hout-tilt-0.20% | down | 0.9904 | 0.8869 | — | — |
| hout-shuffled77 | up | 1.0144 | 1.0505 | — | — |
| hout-demean99 | chop | 0.9855 | 0.9784 | — | — |
| hout-boot777-inv | down | 0.9582 | 0.9067 | — | — |
| **held-out (8)** | | **worst 0.9582 / med 0.9649 / mean 0.9750** | **worst 0.8869 / med 0.9171 / mean 0.9362** | **worst 0.8673 / med 0.9585 / mean 0.9550** | **worst 0.8095 / med 0.9189 / mean 0.9191** |

## Weaknesses, stated plainly

- **V4 gives up rally upside — the deliberate price of the guard.** Practice 1.0040 vs
  V3's 1.0592; uptrend-window mean 1.0993 vs 1.1774; on the strongest tilts it trails
  badly (+0.15%: 1.4108 vs 1.6245). If the final 11–14 December tape is a smooth strong
  rally, V3 would have scored higher and this entry finishes behind it. The bet is that
  the final tape is not a clean rally — and that a paid place needs a worst case above
  0.95 more than it needs rally capture.
- **The median edge over V3 is thin on the 15-window panel** (0.9903 vs 0.9815) and the
  robust V3 still beats V4's median there (0.9964 vs 0.9903) and on the 28-window panel
  (0.9952 vs 0.9893). V4 wins on worst-window everywhere; it does not dominate on
  median.
- **All evidence still derives from one real 3-day tape.** The 28 tournament windows and
  the 8 held-out windows are transforms/resamples of the practice window's returns. The
  held-out set was never used in selection and V4 wins it outright, which guards against
  tuning to specific resamples — it cannot guard against the practice tape being
  unrepresentative of 11–14 December.
- **The guard is a one-way door.** Once it fires, the bot never trades again in that
  window, even if the market recovers and rallies for the remaining 200 steps. On the
  crash tilts that is worth it (0.9961–0.9964 with 2 trades); on a V-shaped tape it
  would leave a full recovery on the table.
- **Single-asset concentration.** The bot holds at most one asset at 20–45%. If that
  asset is the one that gaps down while the others rally, the rotation gap (3%) may be
  too slow to catch the switch; the guard, not the rotation, is what bounds the damage.
