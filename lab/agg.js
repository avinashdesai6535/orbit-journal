// Candle building: ticks -> 1 minute candles, and base candles -> higher timeframes.
// Never invents data: a gap in the feed stays a gap.

export class TickBuilder {
  constructor(sec = 60) { this.sec = sec; this.cur = null; this.stats = { late: 0, dup: 0, bad: 0 }; this.lastTick = null; }
  // start from an already forming candle (fetched from the history server) so the first live candle has the right open / high / low
  seed(c) { this.cur = { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: 1 }; }
  // returns the list of candles that just CLOSED. this.cur is the forming candle.
  push(t, p) {
    const out = [];
    if (!Number.isFinite(t) || !Number.isFinite(p) || p <= 0) { this.stats.bad++; return out; }
    if (this.lastTick && this.lastTick.t === t && this.lastTick.p === p) { this.stats.dup++; return out; }
    const b = Math.floor(t / this.sec) * this.sec;
    if (this.cur && b < this.cur.t) { this.stats.late++; return out; }          // out-of-order tick from an old candle
    if (this.lastTick && t < this.lastTick.t && b === (this.cur && this.cur.t)) { /* out-of-order inside the forming candle: still valid for OHLC */ }
    if (this.cur && b > this.cur.t) { out.push(this.cur); this.cur = null; }
    if (!this.cur) this.cur = { t: b, o: p, h: p, l: p, c: p, v: 1 };
    else { if (p > this.cur.h) this.cur.h = p; if (p < this.cur.l) this.cur.l = p; this.cur.c = p; this.cur.v++; }
    this.lastTick = { t, p };
    return out;
  }
}

export class Agg {
  constructor(tf, base, opt) { this.tf = tf; this.base = base; this.cur = null; this.last = null; this.first = true; this.partialFirst = false; this.keepPartial = !!(opt && opt.keepPartial); this.stats = { dup: 0, late: 0 }; }
  // c = closed base candle. returns {closed:[TF candles], forming}
  push(c) {
    const out = [];
    if (this.last && c.t <= this.last.t) { if (c.t === this.last.t) this.stats.dup++; else this.stats.late++; return { closed: out, forming: this.cur }; }
    const b = Math.floor(c.t / this.tf) * this.tf;
    if (this.first) { this.first = false; this.partialFirst = c.t !== b; }
    if (this.cur && this.cur.t !== b) { this._close(out); }
    if (!this.cur) this.cur = { t: b, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v || 0, n: 1, partial: this.partialFirst };
    else { const q = this.cur; if (c.h > q.h) q.h = c.h; if (c.l < q.l) q.l = c.l; q.c = c.c; q.v += c.v || 0; q.n++; }
    this.last = c;
    const snap = this.cur;
    if (c.t + this.base >= b + this.tf) { this._close(out); return { closed: out, forming: snap }; }
    return { closed: out, forming: this.cur };
  }
  _close(out) {
    const q = this.cur; this.cur = null;
    if (q.partial) { this.partialFirst = false; if (!this.keepPartial) return; }   // truncated first bucket: dropped, not faked
    out.push({ t: q.t, o: q.o, h: q.h, l: q.l, c: q.c, v: q.v, n: q.n });
  }
}
