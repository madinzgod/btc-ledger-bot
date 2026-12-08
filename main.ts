// BTC Ledger bot: "patient trend" — a capital-preservation trend follower for ETH, SOL and RAY quoted in BTC.
//
// The score is final BTC x (1 - worst drawdown), so this bot is built to lose as little as possible first and to
// earn second. It stays in BTC cash unless an asset proves a strong, sustained uptrend against BTC, risks at most
// about 25% of holdings per asset, leaves on the first sign the trend is broken, and — if nothing has traded by
// step 200 — makes one small bounded round trip so the entry always has the filled trade the prizes require.
//
// Revision (V2): position size 30% -> 25% and the 128-candle entry gate +1.0% -> +1.25%. Both changes were
// measured on the kit's real ledger engine over the practice window, its two halves, a sign-inverted mirror and
// a return-shuffled copy, and picked worst-case first: the revised bot's worst window scores 0.9910 against the
// original's 0.9842, its median 0.9957 against 0.9903, at a cost of 0.0061 on the practice window itself
// (1.0291 against 1.0352). A "hold thirds behind a drawdown breaker" family was measured on the same windows
// and rejected: its worst window was 0.9374, because a breaker cannot help an allocation that starts invested
// in a falling market. The full table is in STRATEGY.md.
//
// The full strategy is in STRATEGY.md at this repository's root. In short, per asset, on that asset's own lines:
//   - Indicators: fast EMA (span 4) and slow EMA (span 96) of the closes, the 8-candle momentum and the
//     128-candle (32-hour) momentum, all from the closes the bot has been sent.
//   - Entry (only while flat, after 128 candles of history, never after step 280): fast EMA above slow EMA, the
//     close above the slow EMA, 8-candle momentum at least +0.8% and 128-candle momentum at least +1.25% — then
//     buy 25% of total holdings, trimmed to what the estimated free BTC balance can fund (an order under the
//     20% minimum is skipped instead of sent to be rejected).
//   - Exit (sell 100%): the fast EMA crosses below the slow EMA, or the close falls 4% under the highest close
//     since entry (trailing stop), or 4% under the entry fill price (hard stop). After an exit the asset rests
//     for 8 of its candles before it can be bought again.
//   - Fallback: with no filled trade by step 200, buy 20% on the next line that arrives while flat with nothing
//     waiting to fill, and sell 100% on that asset's next line: one round trip, two fills, ~0.12% of holdings in
//     fees, and the entry is prize-eligible whatever the market did.
//
// The bot mirrors the ledger for its own decisions: per asset it tracks its quantity, entry price and waiting
// order exactly (a fill's price is the open of the asset's next candle, which it is holding when it answers that
// candle), and it estimates total holdings from its BTC balance and every position at its latest close, the same
// figure the replay sizes orders from. Prices are read as integers (BigInt) for the record and as doubles for the
// indicators; every comparison that decides a trade is a double comparison of exact inputs, so two runs of this
// file on the same candles answer identically. No randomness, no clock, no network, no files.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way, nothing else on either stream:
//   - In: {"asset":"ETH","t":<close, ms>,"open":"...","high":"...","low":"...","close":"...","volume":"0"},
//     prices decimal integer strings in pBTC per whole unit; one line per asset per 15-minute step, ETH, SOL, RAY.
//   - Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}, N a whole number 20..100.
//   - Read lines until end of input, then exit. Lines are split on "\n" alone; an empty or unreadable line is
//     answered with a hold so the bot stays in lockstep whatever comes.

const STEP_MS = 15 * 60_000;
const FAST = 4; // fast EMA span, in candles of the asset
const SLOW = 96; // slow EMA span (24 hours)
const MOM_LEN = 8; // short momentum lookback (2 hours)
const MOM_MIN = 0.008; // +0.8% over MOM_LEN candles to enter
const LONG_LEN = 128; // long momentum lookback (32 hours)
const LONG_MIN = 0.0125; // +1.25% over LONG_LEN candles to enter (V2: raised from +1.0%)
const BUY_PCT = 25; // percent of total holdings per entry (V2: lowered from 30%)
const TRAIL = 0.04; // trailing stop: 4% under the best close since entry
const HARD_STOP = 0.04; // hard stop: 4% under the entry fill price
const COOLDOWN = 8; // candles an asset rests after an exit
const FORCE_STEP = 200; // step from which the eligibility round trip is armed
const LAST_ENTRY_STEP = 280; // no new entries after this step
const HOLD = '{"action":"hold"}';

interface AssetState {
  closes: number[];
  emaF: number;
  emaS: number;
  n: number;
  qty12: number; // quantity held, in 10^-12 units (a float mirror of the ledger's integer)
  entryPrice: number; // open the waiting/last buy filled at, pBTC per unit
  peakClose: number; // highest close since entry
  pending: { side: 'buy' | 'sell'; t: number; spend: number; qty12: number } | null;
  cooldownUntilN: number;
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
    s = { closes: [], emaF: 0, emaS: 0, n: 0, qty12: 0, entryPrice: 0, peakClose: 0, pending: null, cooldownUntilN: 0 };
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

  // Settle this asset's waiting order at this candle's open — but only when this candle is the very next step:
  // an order whose asset had no candle at the next step was rejected and changed nothing.
  if (s.pending !== null) {
    if ((t as number) === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        s.qty12 += (s.pending.spend * 0.997 * 1e12) / o;
        btc -= s.pending.spend;
        s.entryPrice = o;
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
  const af = 2 / (FAST + 1);
  const as = 2 / (SLOW + 1);
  if (s.n === 1) {
    s.emaF = k;
    s.emaS = k;
  } else {
    s.emaF += af * (k - s.emaF);
    s.emaS += as * (k - s.emaS);
  }
  latest.set(asset, k);
  if (s.qty12 > 0 && k > s.peakClose) s.peakClose = k;

  const e = equity();
  const holding = s.qty12 > 0;
  const order = (action: 'buy' | 'sell', pct: number): string => {
    let want = Math.floor((e * pct) / 100);
    if (action === 'buy') {
      // Trim the order to what the estimated free BTC can fund, so the replay does not reject it; an order that
      // cannot reach the 20% minimum is not sent at all.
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

  // The eligibility round trip, once started, closes on this asset's next line whatever the trend says.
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
    if (s.emaF < s.emaS || k <= s.peakClose * (1 - TRAIL) || k <= s.entryPrice * (1 - HARD_STOP)) return order('sell', 100);
    return HOLD;
  }

  if (step > LAST_ENTRY_STEP) return HOLD;
  if (s.n <= SLOW + 1) return HOLD;
  if (s.n < s.cooldownUntilN) return HOLD;
  const mom = s.closes.length > MOM_LEN ? k / s.closes[s.closes.length - 1 - MOM_LEN] - 1 : 0;
  const longMom = s.closes.length > LONG_LEN ? k / s.closes[s.closes.length - 1 - LONG_LEN] - 1 : -Infinity;
  if (s.emaF > s.emaS && k > s.emaS && mom >= MOM_MIN && longMom >= LONG_MIN) return order('buy', BUY_PCT);
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line (the replay never
 * sends one), an empty line is a line, and a last line with no newline is yielded too. Each is answered before
 * the next is read on.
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
