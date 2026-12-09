// BTC Ledger bot: "full long" — maximum sustained long exposure to ETH, SOL and RAY quoted in BTC.
//
// The owner directed this revision: BTC is rising, so the bot is positioned aggressively long
// instead of defending. It puts ~33% of holdings into each of the three assets after a 4-candle
// (1-hour) settle-in, is ~99% invested from then on, never shorts (the ledger has no shorts — a
// sell only closes what is held), and has exactly one exit: a 5% trailing stop under the best
// close since entry, after which that asset stays in BTC for the rest of the window. There is no
// momentum gate, no cash reserve and no re-entry: the position IS the strategy.
//
// Measured on the kit's real ledger engine over a 15-window panel built from the practice tape
// (the practice window, its halves, a sign-inverted mirror, return shuffles, drift-tilted
// copies from -0.15% to +0.15% per candle, and joint block bootstraps), this configuration's
// mean score is 1.0411 against the previous version's 0.9991, its uptrend-window mean 1.1277
// against 1.0196, and it beats buy-and-hold on the practice window itself (1.0592 vs 1.0544).
// The cost, stated plainly: in downtrend windows it scores 0.89-0.92 where the defensive V2
// kept ~0.996 — if the final window falls instead of rising, this bot gives back more. The
// full table is in STRATEGY.md.
//
// In short, per asset, on that asset's own lines:
//   - Entry: once 4 of the asset's candles have been seen (global step >= 4), buy 33% of total
//     holdings, trimmed to what the estimated free BTC balance can fund (an order under the
//     20% minimum is skipped instead of sent to be rejected). All three assets are bought at
//     the first opportunity, so the bot is fully invested from step ~5 of 288.
//   - Exit (sell 100%, once only): the close falls 5% under the highest close since the entry
//     fill. No other exit exists; a position that never falls 5% from its peak is held into
//     the end-of-window liquidation.
//   - Fallback: with no filled trade by step 200, buy 20% on the next line that arrives while
//     flat with nothing waiting to fill, and sell 100% on that asset's next line, so the entry
//     always has the filled trade the prizes require. (Unreachable when the entries fill
//     normally at step ~5; kept as insurance against missing early candles.)
//
// The bot mirrors the ledger for its own decisions: per asset it tracks its quantity and
// waiting order exactly (a fill's price is the open of the asset's next candle, which it is
// holding when it answers that candle), and it estimates total holdings from its BTC balance
// and every position at its latest close, the same figure the replay sizes orders from.
// Prices are read as integers (BigInt) for the record and as doubles for the comparisons;
// every comparison that decides a trade is a double comparison of exact inputs, so two runs
// of this file on the same candles answer identically. No randomness, no clock, no network,
// no files.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way, nothing else on
// either stream:
//   - In: {"asset":"ETH","t":<close, ms>,"open":"...","high":"...","low":"...","close":"...","volume":"0"},
//     prices decimal integer strings in pBTC per whole unit; one line per asset per 15-minute
//     step, ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}, N a whole
//     number 20..100.
//   - Read lines until end of input, then exit. Lines are split on "\n" alone; an empty or
//     unreadable line is answered with a hold so the bot stays in lockstep whatever comes.

const STEP_MS = 15 * 60_000;
const ENTRY_DELAY = 4; // global step from which the initial buys are placed (1 hour in)
const BUY_PCT = 33; // percent of total holdings into each asset (~99% invested across the three)
const TRAIL = 0.05; // trailing stop: sell 100% when the close falls 5% under the best close since entry
const FORCE_STEP = 200; // step from which the eligibility round trip is armed
const HOLD = '{"action":"hold"}';

interface AssetState {
  n: number;
  qty12: number; // quantity held, in 10^-12 units (a float mirror of the ledger's integer)
  peakClose: number; // highest close since the entry fill
  pending: { side: 'buy' | 'sell'; t: number; spend: number; qty12: number } | null;
  allocated: boolean; // the initial buy has been placed
  exited: boolean; // the trailing stop has fired; this asset stays in BTC
}

let btc = 1e12; // pBTC (float mirror)
let fills = 0; // filled orders of our own, as settled in this mirror
let forced = false; // the eligibility round trip has been started
let t0 = -1; // close time of the first line, for the step index
const states = new Map<string, AssetState>();
const latest = new Map<string, number>();

function stateOf(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { n: 0, qty12: 0, peakClose: 0, pending: null, allocated: false, exited: false };
    states.set(asset, s);
  }
  return s;
}

/** Total holdings as the replay computes them, estimated from this mirror: BTC plus positions at latest closes. */
function equity(): number {
  let e = btc;
  for (const [a, s] of states) if (s.qty12 > 0) e += (s.qty12 * (latest.get(a) ?? 0)) / 1e12;
  return e;
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const step = t0 === -1 ? 0 : Math.round(((t as number) - t0) / STEP_MS);
  if (t0 === -1) t0 = t as number;
  const s = stateOf(asset);
  const o = Number(BigInt(open));
  const k = Number(BigInt(close));

  // Settle this asset's waiting order at this candle's open — but only when this candle is the
  // very next step: an order whose asset had no candle at the next step was rejected and
  // changed nothing.
  if (s.pending !== null) {
    if ((t as number) === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        s.qty12 += (s.pending.spend * 0.997 * 1e12) / o;
        btc -= s.pending.spend;
        s.peakClose = k;
      } else {
        const q = Math.min(s.pending.qty12, s.qty12);
        btc += ((q * o) / 1e12) * 0.997;
        s.qty12 -= q;
        if (s.qty12 < 1) s.qty12 = 0;
      }
      fills += 1;
    }
    s.pending = null;
  }

  s.n += 1;
  latest.set(asset, k);
  if (s.qty12 > 0 && k > s.peakClose) s.peakClose = k;

  const e = equity();
  const holding = s.qty12 > 0;
  const order = (action: 'buy' | 'sell', pct: number): string => {
    let want = Math.floor((e * pct) / 100);
    if (action === 'buy') {
      // Trim the order to what the estimated free BTC can fund, so the replay does not reject
      // it; an order that cannot reach the 20% minimum is not sent at all.
      let pendingSpends = 0;
      for (const s2 of states.values()) if (s2.pending !== null && s2.pending.side === 'buy') pendingSpends += s2.pending.spend;
      const free = Math.floor(btc - pendingSpends);
      if (want > free) want = free;
      if (want < Math.floor((e * 20) / 100)) return HOLD;
      pct = Math.max(20, Math.floor((want / e) * 100));
      want = Math.floor((e * pct) / 100);
      s.pending = { side: 'buy', t: t as number, spend: want, qty12: 0 };
    } else {
      s.pending = { side: 'sell', t: t as number, spend: 0, qty12: Math.min(s.qty12, (want * 1e12) / k) };
    }
    return JSON.stringify({ action, pct });
  };

  // The eligibility round trip, once started, closes on this asset's next line.
  if (forced && holding) return order('sell', 100);
  if (fills === 0 && !forced && !holding && step >= FORCE_STEP) {
    let anyPending = false;
    for (const s2 of states.values()) if (s2.pending !== null) anyPending = true;
    if (!anyPending) {
      forced = true;
      return order('buy', 20);
    }
  }

  if (holding) {
    // The one and only exit: the trailing stop. It is deliberately not followed by a
    // re-entry — in the sweep, variants that bought back after a stop re-bought every leg
    // of a falling market and their worst window collapsed to ~0.49, against 0.8876 for
    // this stay-out version, while their uptrend capture was no better.
    if (k <= s.peakClose * (1 - TRAIL)) {
      s.exited = true;
      return order('sell', 100);
    }
    return HOLD;
  }

  // After the stop, the asset is done: its share stays in BTC for the rest of the window.
  if (s.exited) return HOLD;

  // The initial buy: full size, first opportunity after the settle-in delay. The allocation
  // latches only when the order was actually placed — if the funding trim ever squeezed it
  // under the 20% minimum (the order helper answers hold instead), the asset stays
  // unallocated and retries on its next line rather than sitting out the whole window.
  if (!s.allocated && step >= ENTRY_DELAY) {
    const res = order('buy', BUY_PCT);
    if (res !== HOLD) s.allocated = true;
    return res;
  }
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line
 * (the replay never sends one), an empty line is a line, and a last line with no newline is
 * yielded too. Each is answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${decide(line)}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
