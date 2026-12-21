// Realistic-ish XAUUSD simulator. ALWAYS shown with a SIMULATION badge. It is not market data.
// Features: session volatility, volatility clustering, impulse legs, news-like spikes,
// stop-run wicks, mean reversion inside ranges, weekend gaps, market closed hours.
import { mulberry32, gauss, marketOpen } from "./util.js";

export function createSim({ seed = 1, startPrice = 3632, ticksPerMin = 12, startT }) {
  const r = mulberry32(seed);
  let price = startPrice, anchor = startPrice, lv = 0, regime = null, prevT = null;
  const nextOpen = x => { x = Math.floor(x / 60) * 60; let g = 0; while (!marketOpen(x) && g++ < 4000) x += 60; return x; };
  let t = nextOpen(startT);
  const sessVol = h => (h < 7 ? 0.40 : h < 12 ? 0.75 : h < 16 ? 1.0 : h < 21 ? 0.7 : 0.4);

  function stepMinute() {
    const tt = t, d = new Date(tt * 1000), h = d.getUTCHours() + d.getUTCMinutes() / 60, dow = d.getUTCDay();
    if (prevT != null && tt - prevT > 3600) price += gauss(r) * (1.5 + r() * 2.5);   // gap after weekend / break
    lv = 0.96 * lv + 0.28 * gauss(r);
    let sigma = sessVol(h) * Math.exp(0.3 * lv);
    // scheduled news-like events (data release / FOMC style)
    const hh = d.getUTCHours(), mm = d.getUTCMinutes();
    if (!regime) {
      if (hh === 13 && mm === 30 && dow >= 2 && dow <= 5 && r() < 0.45) regime = { type: "news", left: 5 + Math.floor(r() * 6), drift: (r() < 0.5 ? -1 : 1) * (2 + r() * 4), volMul: 4 };
      else if (hh === 19 && mm === 0 && dow === 3 && r() < 0.3) regime = { type: "news", left: 8 + Math.floor(r() * 8), drift: (r() < 0.5 ? -1 : 1) * (2 + r() * 3), volMul: 3.5 };
      else if (r() < 0.0004) regime = { type: "news", left: 4 + Math.floor(r() * 5), drift: (r() < 0.5 ? -1 : 1) * (1.5 + r() * 3), volMul: 3 };
      else if (r() < 0.004) regime = { type: "impulse", left: 4 + Math.floor(r() * 8), drift: (r() < 0.5 ? -1 : 1) * (1.2 + r() * 1.5), volMul: 1.2 };
    }
    let mu = 0, wickProb = 0.04;
    if (regime) {
      mu = regime.drift * sigma; sigma *= regime.volMul;
      if (regime.type === "impulse") wickProb = 0.01;
      regime.left--; regime.drift *= regime.type === "news" ? 0.8 : 0.98;
      if (regime.left <= 0) regime = null;
    }
    mu += -0.03 * (price - anchor);                 // pull back to the slow anchor (ranges and pullbacks)
    anchor += 0.04 * (price - anchor) + gauss(r) * 0.1 * sigma;
    const N = ticksPerMin, path = [price];
    let wickAt = r() < wickProb ? 1 + Math.floor(r() * (N - 2)) : -1, wick = (r() < 0.5 ? -1 : 1) * (1.5 + r() * 2.2) * sigma;
    let p = price;
    for (let j = 1; j <= N; j++) {
      const step = mu / N + sigma / Math.sqrt(N) * gauss(r);
      if (j === wickAt) { path.push(p + wick); continue; }
      p = p + step; path.push(Math.max(1, p));
      if (j === wickAt + 1 && wickAt > 0) { /* wick reverts: p continues from pre-wick value */ }
    }
    for (let j = 0; j < path.length; j++) path[j] = Math.round(path[j] * 100) / 100;
    price = path[N]; prevT = tt;
    t = nextOpen(tt + 60);
    return { t: tt, path };
  }
  const toCandle = m => { let hi = -Infinity, lo = Infinity; for (const x of m.path) { if (x > hi) hi = x; if (x < lo) lo = x; } return { t: m.t, o: m.path[0], h: hi, l: lo, c: m.path[m.path.length - 1], v: ticksPerMin }; };
  return {
    stepMinute, toCandle,
    nextT: () => t,
    price: () => price,
    // generate closed 1m candles from the sim clock up to (and including) endT
    history(endT) { const out = []; while (t <= endT) out.push(toCandle(stepMinute())); return out; },
    ticks(m) { const out = [], dt = 60 / (m.path.length - 1); for (let j = 0; j < m.path.length; j++) out.push({ t: m.t + Math.min(59, Math.floor(j * dt)), p: m.path[j] }); return out; }
  };
}
