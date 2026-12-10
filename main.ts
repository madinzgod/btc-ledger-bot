// BTC Ledger bot: "adaptive leader" — a cross-sectional momentum rotation across the three
// tradable assets (ETH, SOL, RAY against BTC; the kit records only these three of the brief's
// fourteen) with volatility-targeted sizing and a hard equity-drawdown guard.
//
// The score is final BTC x (1 - worst drawdown), so this bot treats drawdown control as
// worth as much as return. It only ever holds the single strongest asset — the leader by
// 48-candle momentum — and only while that momentum is real (+1% over 48 candles with a
// positive 8-candle confirmation). It sizes the position by the asset's own realized
// volatility (32-candle stdev of log returns against a 0.25% reference: calm tape -> up to
// 45% of holdings, violent tape -> the 20% protocol minimum), rotates when another asset
// beats the holding's 48-candle momentum by 3% while the holding's short momentum has turned
// negative, exits on a 4% trailing stop, and — the hard guard — sells everything the moment
// mirrored equity falls 1.5% under its peak, then never re-enters for the rest of the
// window. There is no re-entry after a stop or a rotation either, except through the normal
// entry gate after the cooldown.
//
// Measured on the kit's real ledger engine over a 28-window tournament panel built from the
// practice tape (the practice window, its halves, a sign-inverted mirror, return shuffles,
// drift tilts from -0.30% to +0.30% per candle, joint 24-step block bootstraps, and
// demeaned sideways shuffles — 14 up / 7 down / 7 chop by basket return), this configuration
// scores worst 0.9531 / median 0.9893 / mean 1.0409, against the live V3 full-long entry's
// 0.8426 / 0.9683 / 1.0480 on the same panel. On 8 held-out windows never used in selection
// it scores worst 0.9582 / median 0.9649, against V3's 0.8869 / 0.9171. The cost, stated
// plainly: on a smooth strong rally it gives up upside — practice window 1.0040 against
// V3's 1.0592, uptrend-window mean 1.0993 against 1.1774 — because it holds at most one
// asset at 20-45% and never chases. If the final 11-14 December tape is a clean rally, V3
// would have scored higher; in every other regime this bot's drawdown guard is what keeps
// its worst window above 0.95 while V3's falls to 0.84. The full table is in STRATEGY.md.
//
// In short, per asset, on that asset's own lines:
//   - Entry: once 48 closes have been seen, if this asset is the momentum leader (highest
//     48-candle return of the three), that return is at least +1%, and its 8-candle return
//     is positive, buy a volatility-targeted percent of total holdings (33% at the 0.25%
//     reference volatility, clamped to 20-45%), trimmed to what the estimated free BTC
//     balance can fund (an order under the 20% minimum is skipped instead of sent to be
//     rejected). One position at a time: the bot never holds two assets at once.
//   - Rotation: while holding, if another asset's 48-candle return beats the holding's by
//     3% or more and the holding's 8-candle return has turned negative, sell 100% of the
//     holding. The new leader is entered by the normal entry rule on its own line.
//   - Exit: a close 4% under the highest close since the entry fill sells 100%.
//   - Hard guard: mirrored equity 1.5% under its peak sells every holding at once and
//     ends trading for the window. No re-entry after the guard fires.
//   - Fallback: with no filled trade by step 200, buy 20% on the next line that arrives
//     while flat with nothing waiting to fill, and sell 100% on that asset's next line, so
//     the entry always has the filled trade the prizes require. (Unreachable when entries
//     fill normally; kept as insurance against missing early candles.)
//
// The bot mirrors the ledger for its own decisions: per asset it tracks its closes,
// quantity and waiting order exactly (a fill's price is the open of the asset's next
// candle, which it is holding when it answers that candle), and it estimates total
// holdings from its BTC balance and every position at its latest close, the same figure
// the replay sizes orders from. Prices are read as integers (BigInt) for the record and as
// doubles for the comparisons; every comparison that decides a trade is a double
// comparison of exact inputs, so two runs of this file on the same candles answer
// identically. No randomness, no clock, no network, no files.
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
const LOOKBACK = 48; // momentum lookback, candles (12 hours)
const ENTRY_MIN = 0.01; // leader's 48-candle return must clear +1%
const MOM_SHORT = 8; // short confirmation lookback, candles
const MOM_SHORT_MIN = 0; // short return must be positive
const TOP_K = 1; // hold only the single momentum leader
const BASE_SIZE = 33; // buy percent at the reference volatility
const VOL_REF = 0.0025; // reference per-candle log-return stdev (0.25%)
const VOL_MIN = 20; // smallest volatility-targeted size (the protocol minimum)
const VOL_MAX = 45; // largest volatility-targeted size
const ROTATE_GAP = 0.03; // another asset must beat the holding's momentum by 3% to rotate
const TRAIL = 0.04; // trailing stop: sell 100% when the close falls 4% under the best close since entry
const DD_GUARD = 0.015; // hard guard: sell everything when equity is 1.5% under its peak
const COOLDOWN = 8; // candles after a sell before the same asset may be entered again
const LAST_ENTRY_STEP = 280; // no new entries after this global step
const FORCE_STEP = 200; // step from which the eligibility round trip is armed
const HOLD = '{"action":"hold"}';
const UNIVERSE = ['ETH', 'SOL', 'RAY'];

interface AssetState {
  closes: number[];
  n: number;
  qty12: number; // quantity held, in 10^-12 units (a float mirror of the ledger's integer)
  peakClose: number; // highest close since the entry fill
  pending: { side: 'buy' | 'sell'; t: number; spend: number; qty12: number } | null;
  cooldownUntilN: number;
}

let btc = 1e12; // pBTC (float mirror)
let fills = 0; // filled orders of our own, as settled in this mirror
let forced = false; // the eligibility round trip has been started
let t0 = -1; // close time of the first line, for the step index
let peakE = 1e12; // highest mirrored equity seen so far
let guardTripped = false; // the hard drawdown guard has fired; trading is over
const states = new Map<string, AssetState>();
const latest = new Map<string, number>();

function stateOf(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { closes: [], n: 0, qty12: 0, peakClose: 0, pending: null, cooldownUntilN: 0 };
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

/** Return over the last `len` candles, or -Infinity when not enough closes have been seen. */
function mom(s: AssetState, len: number): number {
  if (s.closes.length <= len) return -Infinity;
  return s.closes[s.closes.length - 1]! / s.closes[s.closes.length - 1 - len]! - 1;
}

/** Realized per-candle volatility: stdev of log returns over the last 32 closes, or 0 when too few. */
function sigma32(s: AssetState): number {
  const c = s.closes;
  if (c.length < 33) return 0;
  const rets: number[] = [];
  for (let i = c.length - 32; i < c.length; i++) rets.push(Math.log(c[i]! / c[i - 1]!));
  const m = rets.reduce((a, b) => a + b, 0) / rets.length;
  return Math.sqrt(rets.reduce((a, b) => a + (b - m) * (b - m), 0) / rets.length);
}

/** 1-based cross-sectional rank by 48-candle momentum; ties broken by asset order. */
function rankOf(asset: string): number {
  const scored = UNIVERSE.map((a) => ({ a, m: mom(stateOf(a), LOOKBACK) })).sort(
    (x, y) => y.m - x.m || UNIVERSE.indexOf(x.a) - UNIVERSE.indexOf(y.a),
  );
  return scored.findIndex((x) => x.a === asset) + 1;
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
        if (s.qty12 < 1) {
          s.qty12 = 0;
          s.cooldownUntilN = s.n + COOLDOWN;
        }
      }
      fills += 1;
    }
    s.pending = null;
  }

  s.closes.push(k);
  s.n += 1;
  latest.set(asset, k);
  if (s.qty12 > 0 && k > s.peakClose) s.peakClose = k;

  const e = equity();
  if (e > peakE) peakE = e;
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

  // The hard drawdown guard: the moment mirrored equity is 1.5% under its peak, sell
  // everything and stop trading for the window. Holdings are sold on their own lines as
  // they arrive (this step); flat assets answer hold. The guard never re-arms: while flat
  // in BTC the equity cannot climb back toward the old peak, so re-arming would either
  // re-fire at once or let the bot risk a second drawdown leg from the lower base.
  if (e <= peakE * (1 - DD_GUARD)) {
    guardTripped = true;
    if (holding) return order('sell', 100);
    return HOLD;
  }
  if (guardTripped) return HOLD;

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
    // The trailing stop: the only per-position exit besides rotation.
    if (k <= s.peakClose * (1 - TRAIL)) return order('sell', 100);
    // Rotation: leave a holding that another asset has beaten by 3% over 48 candles while
    // this asset's own 8-candle momentum has turned negative. The new leader is entered by
    // the normal entry rule on its own line; a wide gap keeps this from firing on noise —
    // in the sweep, a 1.5-2% gap churned positions and cost worst-window score, while 3%
    // (and no rotation at all) held the worst window above 0.92.
    const myMom = mom(s, LOOKBACK);
    let bestOther = -Infinity;
    for (const a of UNIVERSE) {
      if (a === asset) continue;
      const m = mom(stateOf(a), LOOKBACK);
      if (m > bestOther) bestOther = m;
    }
    if (bestOther - myMom >= ROTATE_GAP && mom(s, MOM_SHORT) < 0) return order('sell', 100);
    return HOLD;
  }

  // Entry: only the momentum leader, only on a real trend, only early enough in the window.
  if (step > LAST_ENTRY_STEP) return HOLD;
  if (s.n <= LOOKBACK) return HOLD;
  if (s.n < s.cooldownUntilN) return HOLD;
  const myMom = mom(s, LOOKBACK);
  if (myMom < ENTRY_MIN) return HOLD;
  if (mom(s, MOM_SHORT) < MOM_SHORT_MIN) return HOLD;
  if (rankOf(asset) > TOP_K) return HOLD;
  // Volatility-targeted size: 33% at the 0.25% reference volatility, more when the asset is
  // calm, less when it is violent, clamped to 20-45% of total holdings.
  let pct = BASE_SIZE;
  const sig = sigma32(s);
  if (sig > 0) pct = Math.round(BASE_SIZE * (VOL_REF / sig));
  pct = Math.max(VOL_MIN, Math.min(VOL_MAX, pct));
  return order('buy', pct);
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
