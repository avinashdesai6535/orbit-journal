// Detection engine for the Gold Market Structure Lab.
//
// RULES OF THE ENGINE (see README for the full definitions)
//  * Input is CLOSED candles only, strictly increasing in time. Each push() is incremental.
//  * Output is an append-only event log. An event is frozen the moment it is emitted, so a
//    confirmed label can never move or disappear (no repainting). A later change of state
//    (a FVG gets mitigated, a level gets swept, a setup hits TP) is a NEW event.
//  * Nothing looks at candle k+1 to decide something about candle k. A swing is only
//    confirmed swingLen candles after it formed, and its event carries both the swing candle
//    (idx) and the candle that confirmed it (i).
import { CFG, mergeCfg } from "./config.js";
import { brokerOffsetSec, brokerDay, brokerWeek, sessionsAt } from "./util.js";

const SESS_KIND = { asia: ["ASH", "ASL"], london: ["LOH", "LOL"], ny: ["NYH", "NYL"] };
export const KIND_LABEL = { EQH: "EQH", EQL: "EQL", PDH: "PDH", PDL: "PDL", PWH: "PWH", PWL: "PWL", ASH: "Asia H", ASL: "Asia L", LOH: "London H", LOL: "London L", NYH: "NY H", NYL: "NY L" };

export function createEngine(userCfg, opt) {
  const cfg = mergeCfg(CFG, userCfg);
  const tf = (opt && opt.tfSec) || 60;
  const L = cfg.swingLen;
  const C = [], atr = [], trs = [], dispDir = [];
  const log = [];
  const stats = { dropped: 0, invalid: 0, gaps: 0 };
  const ids = { fvg: 0, ob: 0, liq: 0, setup: 0 };

  // ---- live state (objects here may change status; the LOG never does) ----
  const swingsH = [], swingsL = [];
  let sh = null, sl = null;               // most recent confirmed swing high / low (structure levels)
  let lastH = null, lastL = null;         // same, but kept after being broken (for the dealing range)
  let trend = 0, lastBreak = null, lastBOS = null, lastCHoCH = null, lastBreakIdx = -1e9;
  const fvgs = [], obs = [], liqs = [], setups = [], ranges = [];
  let actFvg = [], actOb = [], actLiq = [];
  const cand = { 1: null, "-1": null };
  const deadInfo = { 1: null, "-1": null };
  let range = null;
  let dayCur = null, weekCur = null; const sessCur = {};
  let k = -1;

  const emit = ev => { ev.i = k; ev.t = C[k].t; log.push(Object.freeze(ev)); return ev; };
  const atrPrev = j => (j > 0 ? atr[j - 1] : trs[0]);

  // ------------------------------------------------------------ ATR
  function updateAtr(gap) {
    const c = C[k]; let tr = c.h - c.l;
    if (k > 0 && !gap) { const pc = C[k - 1].c; tr = Math.max(tr, Math.abs(c.h - pc), Math.abs(c.l - pc)); }
    trs[k] = tr;
    const n = cfg.atrLen;
    if (k < n) { let s = 0; for (let j = 0; j <= k; j++) s += trs[j]; atr[k] = s / (k + 1); }
    else atr[k] = (atr[k - 1] * (n - 1) + tr) / n;
  }

  // ------------------------------------------------------------ displacement
  function detectDisp() {
    const c = C[k], a = atrPrev(k), rng = c.h - c.l, body = Math.abs(c.c - c.o), d = cfg.disp;
    dispDir[k] = 0;
    if (rng <= 0 || a <= 0) return;
    const dir = c.c > c.o ? 1 : c.c < c.o ? -1 : 0;
    if (!dir) return;
    if (body > d.atrMult * a && body / rng >= d.minBodyPct) {
      dispDir[k] = dir;
      emit({ type: "disp", dir, idx: k, endIdx: k, size: body / a });
      return;
    }
    if (d.pair && k > 0) {
      const p = C[k - 1], prng = p.h - p.l, pbody = Math.abs(p.c - p.o), pdir = p.c > p.o ? 1 : p.c < p.o ? -1 : 0;
      if (pdir === dir && prng > 0 && pbody / prng >= d.minBodyPct && body / rng >= d.minBodyPct && Math.abs(c.c - p.o) > d.pairMult * a && !dispDir[k - 1]) {
        dispDir[k - 1] = dir; dispDir[k] = dir;
        emit({ type: "disp", dir, idx: k - 1, endIdx: k, size: Math.abs(c.c - p.o) / a, pair: true });
      }
    }
  }

  // ------------------------------------------------------------ FVG
  function detectFvg() {
    if (k < 2) return;
    const c1 = C[k - 2], c2 = C[k - 1], c3 = C[k], g = cfg.gapMult * tf;
    if (c2.t - c1.t > g || c3.t - c2.t > g) return;      // never create an FVG across a market gap
    let dir = 0, top, bot;
    if (c3.l > c1.h) { dir = 1; bot = c1.h; top = c3.l; }
    else if (c3.h < c1.l) { dir = -1; top = c1.l; bot = c3.h; }
    if (!dir || top - bot < cfg.fvg.minAtr * atr[k]) return;
    const f = { id: "F" + (++ids.fvg), dir, top, bot, idx: k - 1, c3: k, status: "open", tested: false, endIdx: null };
    fvgs.push(f); actFvg.push(f);
    emit({ type: "fvg", id: f.id, dir, top, bot, idx: k - 1 });
    if (actFvg.length > cfg.fvg.maxActive) { const o = actFvg.shift(); o.status = "expired"; o.endIdx = k; emit({ type: "fvg_expired", id: o.id }); }
  }
  function updateZones() {
    const c = C[k];
    actFvg = actFvg.filter(f => {
      if (f.c3 >= k) return true;
      const touched = f.dir === 1 ? c.l <= f.top : c.h >= f.bot;
      if (touched && !f.tested) { f.tested = true; f.status = "tested"; emit({ type: "fvg_tested", id: f.id }); }
      const wick = cfg.fvg.mitigateBy === "wick";
      const done = f.dir === 1 ? (wick ? c.l <= f.bot : c.c < f.bot) : (wick ? c.h >= f.top : c.c > f.top);
      if (done) { f.status = "mitigated"; f.endIdx = k; emit({ type: "fvg_mitigated", id: f.id }); return false; }
      return true;
    });
    actOb = actOb.filter(o => {
      if (o.made >= k) return true;
      const touched = o.dir === 1 ? c.l <= o.top : c.h >= o.bot;
      if (touched && !o.tested) { o.tested = true; o.status = "tested"; emit({ type: "ob_tested", id: o.id }); }
      const wick = cfg.ob.mitigateBy === "wick";
      const done = o.dir === 1 ? (wick ? c.l <= o.bot : c.c < o.bot) : (wick ? c.h >= o.top : c.c > o.top);
      if (done) { o.status = "mitigated"; o.endIdx = k; emit({ type: "ob_mitigated", id: o.id }); return false; }
      return true;
    });
  }

  // ------------------------------------------------------------ order block
  function makeOB(dir) {
    let d = -1;
    for (let j = Math.max(0, k - cfg.ob.lookback); j <= k; j++) if (dispDir[j] === dir) { d = j; break; }
    if (d < 0) return null;
    for (let j = d - 1; j >= Math.max(0, d - cfg.ob.search); j--) {
      const o = C[j];
      if (dir === 1 ? o.c < o.o : o.c > o.o) {
        if (obs.some(x => x.idx === j)) return null;
        const body = cfg.ob.zone === "body";
        const top = body ? Math.max(o.o, o.c) : o.h, bot = body ? Math.min(o.o, o.c) : o.l;
        const ob = { id: "O" + (++ids.ob), dir, top, bot, idx: j, made: k, status: "open", tested: false, endIdx: null };
        obs.push(ob); actOb.push(ob);
        emit({ type: "ob", id: ob.id, dir, top, bot, idx: j, dispIdx: d });
        if (actOb.length > cfg.ob.maxActive) { const x = actOb.shift(); x.status = "expired"; x.endIdx = k; emit({ type: "ob_expired", id: x.id }); }
        return ob;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ liquidity
  function addLevel(kind, side, price, idx0, extra) {
    const lv = Object.assign({ id: "L" + (++ids.liq), kind, side, price, idx: idx0, made: k, state: "active", endIdx: null }, extra || {});
    liqs.push(lv); actLiq.push(lv);
    emit({ type: "liq", id: lv.id, kind, side, price, idx: idx0 });
    if (actLiq.length > cfg.liq.maxActive) { const o = actLiq.shift(); o.state = "expired"; o.endIdx = k; emit({ type: "liq_expired", id: o.id }); }
    return lv;
  }
  const mkPeriod = (key, startUtc, gapBefore) => ({ key, hi: C[k].h, lo: C[k].l, hiIdx: k, loIdx: k, complete: (C[k].t - startUtc) <= cfg.gapMult * tf || gapBefore });
  function ext(p) { const c = C[k]; if (c.h > p.hi) { p.hi = c.h; p.hiIdx = k; } if (c.l < p.lo) { p.lo = c.l; p.loIdx = k; } }
  function finish(p, kh, kl) {
    if (!p || (!p.complete && !cfg.liq.allowPartial)) return;
    addLevel(kh, "high", p.hi, p.hiIdx); addLevel(kl, "low", p.lo, p.loIdx);
  }
  function rollovers(gap) {
    const c = C[k], t = c.t, off = brokerOffsetSec(t);
    const dk = brokerDay(t), wk = brokerWeek(t);
    if (!dayCur || dayCur.key !== dk) { finish(dayCur, "PDH", "PDL"); dayCur = mkPeriod(dk, dk * 86400 - off, gap); }
    if (!weekCur || weekCur.key !== wk) { finish(weekCur, "PWH", "PWL"); weekCur = mkPeriod(wk, (wk * 7 - 3) * 86400 - off, gap); }
    ext(dayCur); ext(weekCur);
    const h = ((t % 86400) / 3600), day0 = Math.floor(t / 86400) * 86400;
    for (const [name, [s, e]] of Object.entries(cfg.liq.sessions)) {
      const inW = s <= e ? (h >= s && h < e) : (h >= s || h < e);
      let cur = sessCur[name];
      if (cur && (!inW || gap)) { finish(cur, SESS_KIND[name][0], SESS_KIND[name][1]); cur = sessCur[name] = null; }
      if (inW && !cur) {
        const startUtc = (s <= e || h >= s) ? day0 + s * 3600 : day0 - 86400 + s * 3600;
        cur = sessCur[name] = mkPeriod(name + startUtc, startUtc, gap);
      }
      if (inW) ext(cur);
    }
  }
  function sweeps() {
    const c = C[k];
    for (const lv of actLiq.slice()) {
      let hit = false, back = false, extreme;
      if (lv.side === "high") { if (c.h > lv.price) { hit = true; back = c.c < lv.price; extreme = c.h; } }
      else if (c.l < lv.price) { hit = true; back = c.c > lv.price; extreme = c.l; }
      if (!hit) continue;
      lv.endIdx = k; actLiq.splice(actLiq.indexOf(lv), 1);
      if (back) {
        lv.state = "swept";
        emit({ type: "liq_swept", id: lv.id, kind: lv.kind, side: lv.side, price: lv.price, extreme, idx: k });
        const dir = lv.side === "high" ? -1 : 1;
        if (!cand[dir]) cand[dir] = { dir, sweepIdx: k, sweepId: lv.id, sweepKind: lv.kind, sweepPrice: lv.price, extreme };
      } else {
        lv.state = "taken";
        emit({ type: "liq_taken", id: lv.id, kind: lv.kind, side: lv.side, price: lv.price, idx: k });
      }
    }
    for (const d of [1, -1]) {
      const cd = cand[d]; if (!cd) continue;
      if (k - cd.sweepIdx > cfg.setup.maxBarsSweepToBreak) { cand[d] = null; deadInfo[d] = { reason: "expired", at: k }; continue; }
      cd.extreme = d === 1 ? Math.min(cd.extreme, c.l) : Math.max(cd.extreme, c.h);
    }
    for (const s of swingsH.slice(-20)) if (!s.exceeded && c.h > s.price) s.exceeded = true;
    for (const s of swingsL.slice(-20)) if (!s.exceeded && c.l < s.price) s.exceeded = true;
  }

  // ------------------------------------------------------------ structure: BOS / CHoCH
  function detectBreaks() {
    const c = C[k];
    let dir = 0, lv = null;
    if (sh && !sh.broken && c.c > sh.price) { dir = 1; lv = sh; }
    else if (sl && !sl.broken && c.c < sl.price) { dir = -1; lv = sl; }
    if (!dir) return;
    lv.broken = true;
    const type = trend === -dir ? "choch" : "bos";
    const ev = emit({ type, dir, level: lv.price, fromIdx: lv.idx, idx: k, swing: lv.kind });
    trend = dir; lastBreak = ev; lastBreakIdx = k;
    if (type === "choch") lastCHoCH = ev; else lastBOS = ev;
    const ob = makeOB(dir);
    advanceCandidate(dir, ev, ob);
  }

  // ------------------------------------------------------------ trade idea
  function targets(dir, entry) {
    const out = [];
    for (const lv of actLiq) if (dir === 1 ? (lv.side === "high" && lv.price > entry) : (lv.side === "low" && lv.price < entry)) out.push({ p: lv.price, src: lv.kind });
    const arr = dir === 1 ? swingsH : swingsL;
    for (const s of arr.slice(-15)) if (!s.exceeded && (dir === 1 ? s.price > entry : s.price < entry)) out.push({ p: s.price, src: "swing" });
    out.sort((a, b) => dir === 1 ? a.p - b.p : b.p - a.p);
    return out;
  }
  function advanceCandidate(dir, brk, ob) {
    const cd = cand[dir]; if (!cd) return;
    const S = cfg.setup, c = C[k], a = atr[k];
    // 2) structure break with displacement inside the leg that started at the sweep
    let disp = false;
    for (let j = Math.max(cd.sweepIdx, k - cfg.ob.lookback); j <= k; j++) if (dispDir[j] === dir) { disp = true; break; }
    if (!disp) { deadInfo[dir] = { reason: "no displacement", at: k, count: 2 }; cand[dir] = null; return; }
    // 3) zone: FVG made during the leg, else the order block that caused the break
    let hi = -Infinity, lo = Infinity;
    for (let j = cd.sweepIdx; j <= k; j++) { if (C[j].h > hi) hi = C[j].h; if (C[j].l < lo) lo = C[j].l; }
    const ex = cd.extreme, eq = dir === 1 ? (hi + ex) / 2 : (lo + ex) / 2;
    const entryOf = z => dir === 1 ? z.top - S.entryAt * (z.top - z.bot) : z.bot + S.entryAt * (z.top - z.bot);
    const pdOf = e => dir === 1 ? e <= eq : e >= eq;
    let zone = null, zk = null;
    for (const f of actFvg) {
      if (f.dir !== dir || f.idx < cd.sweepIdx) continue;
      if (dir === 1 ? f.bot < ex : f.top > ex) continue;
      const better = !zone || (pdOf(entryOf(f)) && !pdOf(entryOf(zone))) || (pdOf(entryOf(f)) === pdOf(entryOf(zone)) && f.idx > zone.idx);
      if (better) { zone = f; zk = "fvg"; }
    }
    if (!zone && ob) { zone = ob; zk = "ob"; }
    if (!zone) { deadInfo[dir] = { reason: "no FVG/OB", at: k, count: 2 }; cand[dir] = null; return; }
    const entry = entryOf(zone);
    const sl0 = dir === 1 ? ex - S.slBufAtr * a : ex + S.slBufAtr * a;
    const risk = Math.abs(entry - sl0);
    if (!(risk > 0) || (dir === 1 ? entry <= sl0 : entry >= sl0) || risk > S.maxRiskAtr * a) { deadInfo[dir] = { reason: "stop too wide / invalid", at: k, count: 3 }; cand[dir] = null; return; }
    const tg = targets(dir, entry);
    let t1 = tg.find(x => Math.abs(x.p - entry) >= S.tp1MinR * risk), tp1Src, tp1, tp2, tp2Src;
    if (t1) { tp1 = t1.p; tp1Src = t1.src; } else { tp1 = entry + dir * S.tp1Fallback * risk; tp1Src = "R-multiple"; }
    const t2 = tg.find(x => dir === 1 ? x.p > tp1 + 0.25 * risk : x.p < tp1 - 0.25 * risk);
    if (t2) { tp2 = t2.p; tp2Src = t2.src; } else { tp2 = entry + dir * S.tp2Fallback * risk; tp2Src = "R-multiple"; if (dir === 1 ? tp2 <= tp1 : tp2 >= tp1) tp2 = tp1 + dir * risk; }
    const rr1 = Math.abs(tp1 - entry) / risk, rr2 = Math.abs(tp2 - entry) / risk;
    const conds = { sweep: true, structure: true, zone: true, pd: pdOf(entry) };
    const count = 3 + (conds.pd ? 1 : 0);
    const grade = conds.pd && rr1 >= S.minRr ? "A+" : "B";
    const st = { id: "S" + (++ids.setup), dir, grade, conds, count, zoneKind: zk, zoneId: zone.id, zoneTop: zone.top, zoneBot: zone.bot, entry, sl: sl0, tp1, tp2, tp1Src, tp2Src, risk, rr1, rr2, breakType: brk.type, sweepKind: cd.sweepKind, sweepPrice: cd.sweepPrice, sweepIdx: cd.sweepIdx, idx: k, status: "pending", triggerIdx: null, tp1Hit: false, endIdx: null, r: null, reason: null };
    setups.push(st);
    emit({ type: "setup", id: st.id, dir, grade, conds, zoneKind: zk, zoneId: zone.id, zoneTop: zone.top, zoneBot: zone.bot, entry, sl: sl0, tp1, tp2, tp1Src, tp2Src, risk, rr1, rr2, breakType: brk.type, sweepKind: cd.sweepKind, sweepIdx: cd.sweepIdx, idx: k });
    cand[dir] = null; deadInfo[dir] = null;
  }
  function closeSetup(st, status, r, reason) {
    st.status = status; st.r = r; st.endIdx = k; st.reason = reason || null;
    emit({ type: "setup_status", id: st.id, status, r, reason: reason || null, idx: k });
  }
  function lifecycle() {
    const c = C[k], S = cfg.setup;
    for (const st of setups) {
      if (st.status !== "pending" && st.status !== "triggered") continue;
      if (st.idx >= k) continue;
      const long = st.dir === 1;
      const hitSL = long ? c.l <= st.sl : c.h >= st.sl;
      const hitEntry = long ? c.l <= st.entry : c.h >= st.entry;
      const hitTP1 = long ? c.h >= st.tp1 : c.l <= st.tp1;
      const hitTP2 = long ? c.h >= st.tp2 : c.l <= st.tp2;
      if (st.status === "pending") {
        if (hitEntry) {
          st.status = "triggered"; st.triggerIdx = k;
          emit({ type: "setup_status", id: st.id, status: "triggered", r: null, reason: null, idx: k });
          if (hitSL) closeSetup(st, "SL", -1, "stop hit on the trigger candle (counted as a loss)");
        } else if (hitSL) closeSetup(st, "invalidated", null, "stop level hit before entry");
        else if (k - st.idx > S.maxBarsPending) closeSetup(st, "invalidated", null, "expired");
        continue;
      }
      if (st.triggerIdx === k) continue;
      if (!st.tp1Hit) {
        if (hitSL) closeSetup(st, "SL", -1, null);
        else if (hitTP1) { st.tp1Hit = true; emit({ type: "setup_tp1", id: st.id, idx: k }); }
      } else {
        if (hitEntry) closeSetup(st, "TP", S.partial * st.rr1, "TP1 hit, rest stopped at entry");
        else if (hitTP2) closeSetup(st, "TP", S.partial * st.rr1 + (1 - S.partial) * st.rr2, "TP2 hit");
      }
    }
  }

  // ------------------------------------------------------------ swings
  function confirmSwings() {
    const i = k - L;
    if (i < L) return;
    const ci = C[i];
    let isH = true, isL = true;
    for (let j = 1; j <= L; j++) {
      if (!(ci.h > C[i - j].h) || !(ci.h >= C[i + j].h)) isH = false;
      if (!(ci.l < C[i - j].l) || !(ci.l <= C[i + j].l)) isL = false;
    }
    if (isH) {
      const kind = lastH ? (ci.h > lastH.price ? "HH" : "LH") : "SH";
      const s = { idx: i, price: ci.h, kind, side: "high", broken: false, exceeded: false };
      emit({ type: "swing", kind, side: "high", idx: i, price: ci.h });
      swingsH.push(s); sh = s; lastH = s;
      eqLevel(s, swingsH, "EQH", "high");
      if (swingsH.length > 400) swingsH.splice(0, 100);
    }
    if (isL) {
      const kind = lastL ? (ci.l > lastL.price ? "HL" : "LL") : "SL";
      const s = { idx: i, price: ci.l, kind, side: "low", broken: false, exceeded: false };
      emit({ type: "swing", kind, side: "low", idx: i, price: ci.l });
      swingsL.push(s); sl = s; lastL = s;
      eqLevel(s, swingsL, "EQL", "low");
      if (swingsL.length > 400) swingsL.splice(0, 100);
    }
    if (isH || isL) updateRange();
  }
  function eqLevel(s, arr, kind, side) {
    const tol = cfg.liq.eqTolAtr * atr[k];
    for (let q = arr.length - 2; q >= 0; q--) {
      const o = arr[q], gap = s.idx - o.idx;
      if (gap > cfg.liq.eqMaxBars) break;
      if (gap < cfg.liq.eqMinBars || Math.abs(o.price - s.price) > tol) continue;
      let ok = true;
      const lim = side === "high" ? Math.max(o.price, s.price) + tol : Math.min(o.price, s.price) - tol;
      for (let j = o.idx + 1; j < s.idx; j++) if (side === "high" ? C[j].h > lim : C[j].l < lim) { ok = false; break; }
      if (!ok) continue;
      addLevel(kind, side, side === "high" ? Math.max(o.price, s.price) : Math.min(o.price, s.price), o.idx, { eqIdx: [o.idx, s.idx] });
      return;
    }
  }
  function updateRange() {
    if (!lastH || !lastL || lastH.price <= lastL.price) return;
    const r = { hi: lastH.price, lo: lastL.price, hiIdx: lastH.idx, loIdx: lastL.idx, eq: (lastH.price + lastL.price) / 2 };
    if (range && range.hi === r.hi && range.lo === r.lo) return;
    range = r; ranges.push(r);
    emit({ type: "range", hi: r.hi, lo: r.lo, hiIdx: r.hiIdx, loIdx: r.loIdx });
  }

  // ------------------------------------------------------------ public API
  function valid(c) {
    return c && Number.isFinite(c.t) && [c.o, c.h, c.l, c.c].every(Number.isFinite) && c.h >= Math.max(c.o, c.c) && c.l <= Math.min(c.o, c.c) && c.h >= c.l;
  }
  function push(c) {
    if (!valid(c)) { stats.invalid++; return []; }
    const last = C[C.length - 1];
    if (last && c.t <= last.t) { stats.dropped++; return []; }
    const gap = !!last && (c.t - last.t) > cfg.gapMult * tf;
    if (gap) stats.gaps++;
    const start = log.length;
    C.push({ t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v || 0 });
    k = C.length - 1;
    updateAtr(gap);
    lifecycle();
    updateZones();
    rollovers(gap);
    sweeps();
    detectDisp();
    detectFvg();
    detectBreaks();
    confirmSwings();
    return log.slice(start);
  }

  function setupStatus() {
    const act = setups.filter(s => s.status === "pending" || s.status === "triggered").pop();
    if (act) return { text: `${act.dir === 1 ? "Long" : "Short"} idea ${act.grade} (${act.status})`, grade: act.grade, count: act.count, dir: act.dir, id: act.id };
    let best = null;
    for (const d of [1, -1]) { const cd = cand[d]; if (cd && (!best || cd.sweepIdx > best.sweepIdx)) best = cd; }
    if (best) return { text: `No-trade 1/4: ${best.dir === 1 ? "lows" : "highs"} swept (${KIND_LABEL[best.sweepKind]}), waiting for CHoCH/BOS with displacement`, grade: "No-trade", count: 1, dir: best.dir };
    const dd = [deadInfo[1], deadInfo[-1]].filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (dd && k - dd.at < 30) return { text: `No-trade ${dd.count || 1}/4: ${dd.reason}`, grade: "No-trade", count: dd.count || 1 };
    return { text: "No-trade 0/4: no liquidity sweep yet", grade: "No-trade", count: 0 };
  }
  function state() {
    const c = C[k];
    const tr = !c ? 0 : (k - lastBreakIdx > cfg.trend.staleBars ? 0 : trend);
    return {
      n: C.length, price: c ? c.c : null, t: c ? c.t : null, atr: c ? atr[k] : null,
      trend: tr, trendLabel: tr === 1 ? "Bullish" : tr === -1 ? "Bearish" : "Ranging",
      lastBOS, lastCHoCH, lastBreak,
      activeFvg: actFvg.length, activeOb: actOb.length, activeLiq: actLiq.length,
      range, pd: range && c ? (c.c > range.eq ? "Premium" : c.c < range.eq ? "Discount" : "Equilibrium") : null,
      sessions: c ? sessionsAt(c.t, cfg.liq.sessions) : [],
      setup: setupStatus(), stats: Object.assign({}, stats)
    };
  }
  function summary() {
    const done = setups.filter(s => s.status === "TP" || s.status === "SL");
    const wins = done.filter(s => s.status === "TP").length;
    const sumR = done.reduce((a, s) => a + s.r, 0);
    return {
      total: setups.length, closed: done.length, wins, losses: done.length - wins,
      winRate: done.length ? wins / done.length : null, avgR: done.length ? sumR / done.length : null,
      pending: setups.filter(s => s.status === "pending").length, open: setups.filter(s => s.status === "triggered").length,
      invalidated: setups.filter(s => s.status === "invalidated").length
    };
  }
  return { cfg, tf, candles: C, atr, log, fvgs, obs, liqs, setups, swingsH, swingsL, ranges, dispDir, push, state, summary, stats, get length() { return C.length; } };
}
