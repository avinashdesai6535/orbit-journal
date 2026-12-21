// Pipeline = base candles -> timeframe aggregation -> detection engine. Pure logic, no DOM, so it is testable in node.
import { Agg, TickBuilder } from "./agg.js";
import { createEngine } from "./engine.js";

export function createPipeline({ cfg: cfg0, tf = 300, baseSec = 60 } = {}) {
  let cfg = cfg0;
  let base = [], agg, eng, tfs = [], tb = new TickBuilder(60), curTF = tf, bSec = baseSec;
  const stats = { feedLate: 0 };

  function rebuild(limit) {
    agg = new Agg(curTF, bSec); eng = createEngine(cfg, { tfSec: curTF }); tfs = [];
    const n = limit == null ? base.length : limit;
    for (let i = 0; i < n; i++) ingest(base[i], false);
  }
  function ingest(c, record) {
    const res = agg.push(c), ev = [];
    for (const k of res.closed) { tfs.push(k); for (const e of eng.push(k)) ev.push(e); }
    return { closed: res.closed, events: ev, forming: res.forming };
  }
  function mergeForming(res) {
    const f = res && res.forming, b = tb.cur;
    if (!b) return f ? { ...f } : null;
    const bk = Math.floor(b.t / curTF) * curTF;
    if (f && f.t === bk) return { t: f.t, o: f.o, h: Math.max(f.h, b.h), l: Math.min(f.l, b.l), c: b.c, v: (f.v || 0) + b.v };
    return { t: bk, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
  }
  return {
    load(candles, baseSeconds) { base = candles.slice(); bSec = baseSeconds || 60; tb = new TickBuilder(bSec); rebuild(); },
    setCfg(c) { cfg = c; rebuild(); },
    setTF(sec) { if (sec < bSec) return false; curTF = sec; rebuild(); return true; },
    // replay: rebuild with only the first n base candles (the rest stays in `base` for stepping)
    reveal(n) { rebuild(n); },
    feed(c) { base.push(c); const r = ingest(c, true); r.forming = r.forming ? { ...r.forming } : null; return r; },
    // replay: feed the next candle of an external array without storing it twice
    feedExternal(c) { const r = ingest(c, true); r.forming = r.forming ? { ...r.forming } : null; return r; },
    // replay support: park the live 1 minute builder while old candles are replayed, give it back afterwards
    takeBuilder() { const t = tb; tb = new TickBuilder(bSec); return t; },
    seedForming(c) { if (c) tb.seed(c); },
    putBuilder(t) { if (t) tb = t; },
    resetEmpty() { base = []; tb = new TickBuilder(bSec); rebuild(); },
    tick(t, p) {
      const closed = tb.push(t, p), out = { closed: [], events: [], forming: null };
      let last = null;
      for (const c of closed) { base.push(c); last = ingest(c, true); out.closed.push(...last.closed); out.events.push(...last.events); }
      out.forming = mergeForming(last || { forming: agg.cur });
      return out;
    },
    get engine() { return eng; }, get candles() { return tfs; }, get base() { return base; },
    get tf() { return curTF; }, get baseSec() { return bSec; }, tickStats: () => tb.stats, aggStats: () => agg.stats,
    formingNow() { return mergeForming({ forming: agg.cur }); }
  };
}
