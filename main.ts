import { BPS, runBars, type Bar, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

// Island 2 Crossover (Iter 11): Clean 8/8 Ratchet Beta + Warmup Bear Detect + 24h Sustained Bear + CLV Dispersion
const MAX_SLIPPAGE_BPS = 10_000;
const CORE_EXPOSURE = 0.995;
const MAX_SYM_WEIGHT = 0.24;

// Asymmetric ratchet params
const BEAR_24H_PCT = -0.055;        // sustained 24h bear bleed
const CRASH_1H_PCT = -0.028;
const CRASH_3H_PCT = -0.033;
const CRASH_3H_DOWN_PCT = -0.028;
const PRE_CRASH_UPTREND_15H = 0.010;
const REENTRY_COOLDOWN = 4;
const REENTRY_CAP_DROP = -0.012;
const REENTRY_1H_GREEN = 0.005;
const REENTRY_2H_BOUNCE = 0.008;
const VTHRUST_MED_R2 = 0.013;
const VTHRUST_BREADTH_1H = 6;

// Dispersion transfer params (when coreActive)
const DISP_OUTPERFORM_THRESH = 0.030;
const DISP_OVERSOLD_THRESH = -0.024;
const DISP_TILT_MAX = 0.085;
const DISP_OVERSOLD_CLV = 0.48;
const REBAL_DEADBAND_W = 0.0062;

interface SymHist {
  closes: number[];
  highs: number[];
  lows: number[];
  ema4: number;
  ema18: number;
  holdBars: number;
}

const histMap = new Map<string, SymHist>();
const basketCloses: number[] = [];
let basketEma4 = 1.0;
let basketEma18 = 1.0;
let coreActive = true;
let cutBar = -999;
let cutIdx = 1.0;
let initialized = false;

function pctRet(arr: number[], lookback: number): number {
  const len = arr.length;
  if (len <= 1) return 0;
  const i0 = Math.max(0, len - 1 - lookback);
  const p0 = arr[i0]!;
  const p1 = arr[len - 1]!;
  return p0 > 0 ? (p1 - p0) / p0 : 0;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : 0.5 * (s[m - 1]! + s[m]!);
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function updateState(state: BarsState, bars: Bar[]): string[] {
  const priced: string[] = [];
  let basketSum = 0;
  let basketCnt = 0;

  for (const b of bars) {
    const c = Number(b.c);
    const h = Number(b.h);
    const l = Number(b.l);
    if (c > 0) priced.push(b.symbol);

    let st = histMap.get(b.symbol);
    if (!st) {
      st = { closes: [], highs: [], lows: [], ema4: c, ema18: c, holdBars: 0 };
      histMap.set(b.symbol, st);
    } else {
      const k4 = 2 / (4 + 1);
      const k18 = 2 / (18 + 1);
      st.ema4 = c * k4 + st.ema4 * (1 - k4);
      st.ema18 = c * k18 + st.ema18 * (1 - k18);
    }

    if (state.positions.has(b.symbol)) st.holdBars += 1;
    else st.holdBars = 0;

    if (st.closes.length > 0) {
      const prev = st.closes[st.closes.length - 1]!;
      if (prev > 0) {
        basketSum += (c - prev) / prev;
        basketCnt += 1;
      }
    }

    st.closes.push(c);
    st.highs.push(h);
    st.lows.push(l);
    if (st.closes.length > 120) {
      st.closes.shift();
      st.highs.shift();
      st.lows.shift();
    }
  }

  const prevIdx = basketCloses.length > 0 ? basketCloses[basketCloses.length - 1]! : 1.0;
  const avgRet = basketCnt > 0 ? basketSum / basketCnt : 0;
  const idx = prevIdx * (1 + avgRet);
  basketCloses.push(idx);
  if (basketCloses.length > 120) basketCloses.shift();

  if (basketCloses.length === 1) {
    basketEma4 = idx;
    basketEma18 = idx;
  } else {
    const k4 = 2 / (4 + 1);
    const k18 = 2 / (18 + 1);
    basketEma4 = idx * k4 + basketEma4 * (1 - k4);
    basketEma18 = idx * k18 + basketEma18 * (1 - k18);
  }

  return priced.sort();
}

await runBars({
  onBatch(state, batch) {
    const syms = updateState(state, batch.bars);
    if (state.warmingUp) return [];
    if (syms.length === 0) return [];

    const equity = Number(state.equity);
    if (equity <= 0) return [];

    const n = syms.length;
    const r1s: number[] = [];
    const r2s: number[] = [];
    const r4s: number[] = [];
    const r12s: number[] = [];
    let down1hCount = 0;
    let down3hCount = 0;
    let green1hCount = 0;
    let emaBullCount = 0;

    for (const sym of syms) {
      const st = histMap.get(sym)!;
      const r1 = pctRet(st.closes, 1);
      const r2 = pctRet(st.closes, 2);
      const r3 = pctRet(st.closes, 3);
      const r4 = pctRet(st.closes, 4);
      const r12 = pctRet(st.closes, 12);
      r1s.push(r1);
      r2s.push(r2);
      r4s.push(r4);
      r12s.push(r12);
      if (r1 < -0.010) down1hCount++;
      if (r3 < -0.015) down3hCount++;
      if (r1 > 0) green1hCount++;
      if (st.ema4 >= st.ema18) emaBullCount++;
    }

    const medR2 = median(r2s);
    const medR4 = median(r4s);
    const medR12 = median(r12s);
    const bR1 = pctRet(basketCloses, 1);
    const bR2 = pctRet(basketCloses, 2);
    const bR3 = pctRet(basketCloses, 3);
    const bR6 = pctRet(basketCloses, 6);
    const bR24 = pctRet(basketCloses, 24);
    const bR15Pre = basketCloses.length > 16
      ? (basketCloses[basketCloses.length - 2]! - basketCloses[basketCloses.length - 17]!) / basketCloses[basketCloses.length - 17]!
      : 0;
    const curIdx = basketCloses[basketCloses.length - 1]!;

    const notUptrend = bR15Pre < PRE_CRASH_UPTREND_15H;
    const cascadeBear =
      (bR1 <= CRASH_1H_PCT && down1hCount >= 5 && notUptrend) ||
      (bR3 <= CRASH_3H_PCT && down3hCount >= 5 && notUptrend) ||
      (bR3 <= CRASH_3H_DOWN_PCT && down3hCount >= 5 && bR15Pre < 0.0 && basketEma4 < basketEma18);
    const sustainedBear =
      basketCloses.length >= 25 &&
      bR24 <= BEAR_24H_PCT &&
      basketEma4 < basketEma18 &&
      emaBullCount <= 1 &&
      medR4 < 0;

    if (!initialized) {
      initialized = true;
      if (state.warmupBars >= 12 && (cascadeBear || (emaBullCount <= 2 && medR12 <= -0.014))) {
        coreActive = false;
        cutBar = state.seq;
        cutIdx = curIdx;
      } else {
        coreActive = true;
      }
    } else if (coreActive) {
      if (cascadeBear) {
        coreActive = false;
        cutBar = state.seq;
        cutIdx = curIdx;
      }
    } else {
      const barsSinceCut = state.seq - cutBar;
      const dropSinceCut = cutIdx > 0 ? (curIdx - cutIdx) / cutIdx : 0;
      const capReentry = dropSinceCut <= REENTRY_CAP_DROP && bR1 >= REENTRY_1H_GREEN;
      const vThrust = medR2 >= VTHRUST_MED_R2 && green1hCount >= VTHRUST_BREADTH_1H;
      const bounceReentry = barsSinceCut >= REENTRY_COOLDOWN && bR2 >= REENTRY_2H_BOUNCE;
      if (capReentry || vThrust || bounceReentry) {
        coreActive = true;
      }
    }

    const targets = new Map<string, number>();

    if (coreActive) {
      const baseW = CORE_EXPOSURE / n;
      let sumW = 0;

      for (let i = 0; i < n; i++) {
        const sym = syms[i]!;
        const st = histMap.get(sym)!;
        const r4 = r4s[i]!;
        const r12 = r12s[i]!;
        const lastH = st.highs[st.highs.length - 1]!;
        const lastL = st.lows[st.lows.length - 1]!;
        const lastC = st.closes[st.closes.length - 1]!;
        const clv = lastH > lastL ? (lastC - lastL) / (lastH - lastL) : 0.5;
        const relPerf = 0.70 * (r4 - medR4) + 0.30 * (r12 - medR12);
        let w = baseW;
        if (relPerf >= DISP_OUTPERFORM_THRESH) {
          w -= clamp((relPerf - DISP_OUTPERFORM_THRESH) * 1.4 + 0.015, 0, DISP_TILT_MAX * 0.7);
        } else if (relPerf <= DISP_OVERSOLD_THRESH && clv >= DISP_OVERSOLD_CLV) {
          w += clamp((-relPerf + DISP_OVERSOLD_THRESH) * 1.6 + 0.015, 0, DISP_TILT_MAX);
        }
        w = clamp(w, 0.03, MAX_SYM_WEIGHT);
        targets.set(sym, w);
        sumW += w;
      }

      if (sumW > 0) {
        const scale = CORE_EXPOSURE / sumW;
        for (const sym of syms) targets.set(sym, targets.get(sym)! * scale);
      }
    } else {
      for (const sym of syms) targets.set(sym, 0);
    }

    const { fees, caps } = state.hello;
    const minNotional = BigInt(fees.min_notional_quote_units);
    const sells: OrderInput[] = [];
    const buyNeeds: { sym: string; deficitQuote: bigint; room: bigint }[] = [];

    for (const [sym, targetW] of targets) {
      const pos = state.positions.get(sym);
      const qty = pos?.qty ?? 0n;
      const curVal = Number(state.value(sym, qty));
      const curW = curVal / equity;
      const deltaW = targetW - curW;

      if (Math.abs(deltaW) < REBAL_DEADBAND_W && !(targetW === 0 && curW > 0.005) && !(coreActive && curW === 0 && targetW > 0.02)) {
        continue;
      }

      if (deltaW < 0 && qty > 0n) {
        const sellFrac = targetW <= 0.001 ? 1.0 : Math.min(1.0, -deltaW / Math.max(curW, 1e-9));
        let sellQty = sellFrac >= 0.99 ? qty : (qty * BigInt(Math.floor(sellFrac * 10_000))) / 10_000n;
        if (sellQty > qty) sellQty = qty;
        const estVal = state.value(sym, sellQty);
        if (sellQty > 0n && estVal >= minNotional) {
          sells.push({ side: 'sell', symbol: sym, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      } else if (deltaW > 0) {
        const deficit = BigInt(Math.floor(deltaW * equity));
        const room = state.weightRoom(sym);
        const want = deficit < room ? deficit : room;
        if (want >= minNotional) {
          buyNeeds.push({ sym, deficitQuote: want, room });
        }
      }
    }

    for (const [sym, pos] of state.positions) {
      if (!targets.has(sym) && pos.qty > 0n) {
        const estVal = state.value(sym, pos.qty);
        if (estVal >= minNotional) {
          sells.push({ side: 'sell', symbol: sym, qty: pos.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }

    const orders: OrderInput[] = [...sells];
    const remainingSlots = caps.max_orders_per_bar - orders.length;
    const usableCash = (state.cash * 9950n) / BPS;

    if (remainingSlots > 0 && buyNeeds.length > 0 && usableCash >= minNotional) {
      buyNeeds.sort((a, b) => (a.deficitQuote > b.deficitQuote ? -1 : 1));
      const chosen = buyNeeds.slice(0, remainingSlots);
      const totalWant = chosen.reduce((acc, x) => acc + x.deficitQuote, 0n);

      for (const item of chosen) {
        let alloc = totalWant <= usableCash ? item.deficitQuote : (item.deficitQuote * usableCash) / totalWant;
        if (alloc > item.room) alloc = item.room;
        if (alloc >= minNotional) {
          orders.push({ side: 'buy', symbol: item.sym, notional_quote_units: alloc, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }

    return orders.slice(0, caps.max_orders_per_bar);
  },
});