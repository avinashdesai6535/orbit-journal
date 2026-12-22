// Rendering layer: TradingView Lightweight Charts + one canvas overlay.
// Everything on the overlay is positioned from candle INDEXES and PRICES that come from the engine,
// so it scales with zoom / pan and nothing is placed by hand.
import { fmtTime, TZ_LABEL } from "./util.js";
import { KIND_LABEL } from "./engine.js";
import { CFG } from "./config.js";

const THEMES = {
  dark:  { bg: "#0a1523", text: "#92a6bb", grid: "#14263b", cross: "#5c7490", up: "#2ebd85", down: "#ef5b5b", halo: "rgba(7,15,26,.85)" },
  light: { bg: "#fbfcfe", text: "#3a4d62", grid: "#e4e9f0", cross: "#8798ab", up: "#0f9d6a", down: "#d6403f", halo: "rgba(255,255,255,.9)" }
};
export function rgba(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }

const bar = c => ({ time: c.t, open: c.o, high: c.h, low: c.l, close: c.c });

const SIMPLE_KINDS_SET = new Set(["PDH", "PDL", "PWH", "PWL"]);
export function createLabChart(host, { lib, getEngine, getLayers, getTz, onCrosshair, getMode = () => "full" }) {
  const th = { v: THEMES.dark, name: "dark" };
  const chart = lib.createChart(host, {
    autoSize: true,
    layout: { background: { type: "solid", color: th.v.bg }, textColor: th.v.text, fontFamily: "system-ui, sans-serif", fontSize: 11 },
    grid: { vertLines: { color: th.v.grid }, horzLines: { color: th.v.grid } },
    crosshair: { mode: 0 },
    rightPriceScale: { borderColor: th.v.grid, scaleMargins: { top: 0.08, bottom: 0.1 } },
    timeScale: { borderColor: th.v.grid, timeVisible: true, secondsVisible: false, rightOffset: 8, barSpacing: 7, minBarSpacing: 0.4, tickMarkFormatter: (t, type) => fmtTime(t, getTz(), type < 3) },
    localization: { timeFormatter: t => fmtTime(t, getTz()) + " " + TZ_LABEL[getTz()], priceFormatter: p => p.toFixed(2) },
    handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true }
  });
  const series = chart.addCandlestickSeries({
    upColor: th.v.up, downColor: th.v.down, borderUpColor: th.v.up, borderDownColor: th.v.down, wickUpColor: th.v.up, wickDownColor: th.v.down,
    priceFormat: { type: "price", precision: 2, minMove: 0.01 }, lastValueVisible: true, priceLineVisible: true
  });
  const cv = document.createElement("canvas");
  cv.className = "lab-overlay"; cv.setAttribute("aria-hidden", "true");
  host.appendChild(cv);
  const ctx = cv.getContext("2d");
  let dirty = true, raf = 0, dead = false, sig = "", W = 0, H = 0, cw = 0, ch = 0;

  // incremental index over the engine log (events are append-only, so we only read the new part)
  const ix = { eng: null, n: 0, swing: [], brk: [], disp: [] };
  function sync(eng) {
    if (ix.eng !== eng) { ix.eng = eng; ix.n = 0; ix.swing = []; ix.brk = []; ix.disp = []; }
    for (; ix.n < eng.log.length; ix.n++) {
      const e = eng.log[ix.n];
      if (e.type === "swing") ix.swing.push(e); else if (e.type === "bos" || e.type === "choch") ix.brk.push(e); else if (e.type === "disp") ix.disp.push(e);
    }
  }

  chart.timeScale().subscribeVisibleLogicalRangeChange(() => { dirty = true; });
  chart.subscribeCrosshairMove(p => { if (onCrosshair) onCrosshair(p, series); });

  // ---------------------------------------------------------------- drawing helpers
  const T = () => th.v;
  function text(s, x, y, color, { size = 10, align = "left", bold = false } = {}) {
    ctx.font = `${bold ? "700 " : "600 "}${size}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = "middle";
    ctx.lineWidth = 3; ctx.strokeStyle = T().halo; ctx.strokeText(s, x, y); ctx.fillStyle = color; ctx.fillText(s, x, y);
  }
  function box(x0, x1, y0, y1, fill, stroke) {
    const l = Math.min(x0, x1), t = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(l, t, w, Math.max(1, h)); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(l + .5, t + .5, w, Math.max(1, h)); }
  }
  function line(x0, y, x1, color, { dash = null, width = 1 } = {}) {
    ctx.beginPath(); ctx.setLineDash(dash || []); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
  }

  function draw() {
    dirty = false;
    const dpr = window.devicePixelRatio || 1, w = host.clientWidth, h = host.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + "px"; cv.style.height = h + "px"; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const eng = getEngine(), L = getLayers();
    if (!eng || !eng.length) return;
    const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange();
    if (!vr) return;
    W = ts.width(); H = chart.paneSize().height;
    sync(eng);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    const bs = ts.options().barSpacing, lo = vr.from - 3, hi = vr.to + 3, n = eng.length;
    const X = i => ts.logicalToCoordinate(i), Y = p => series.priceToCoordinate(p);
    const half = Math.max(1, bs / 2), simple = getMode() === "simple";
    const lastPx = eng.candles[n - 1].c;
    const vis = (a, b) => (b == null ? Infinity : b) >= lo && a <= hi;

    // ---- Premium / Discount (current dealing range from the last swing high and swing low)
    const st = eng.state();
    if (L.pd.on && st.range) {
      const r = st.range, xa = X(Math.min(r.hiIdx, r.loIdx)), yh = Y(r.hi), yl = Y(r.lo), ye = Y(r.eq);
      if (xa != null && yh != null && yl != null && ye != null) {
        box(xa, W, yh, ye, "rgba(239,91,91,.05)"); box(xa, W, ye, yl, "rgba(46,189,133,.05)");
        line(xa, ye, W, rgba(L.pd.color, .8), { dash: [5, 4] });
        text("Premium", W - 6, yh + 9, rgba("#ef5b5b", .95), { align: "right", size: 9 }); text("Discount", W - 6, yl - 9, rgba("#2ebd85", .95), { align: "right", size: 9 });
        text("EQ 50%", W - 6, ye - 8, rgba(L.pd.color, 1), { align: "right", size: 9 });
      }
    }
    // ---- Liquidity
    if (L.liq.on) {
      const keep = simple ? simpleLiq(eng, lastPx, n) : null;
      for (const lv of eng.liqs) {
        if (lv.state === "expired" || !vis(lv.idx, lv.endIdx)) continue;
        if (keep && !keep.has(lv.id)) continue;
        const y = Y(lv.price); if (y == null) continue;
        const x0 = Math.max(-2, X(lv.idx) ?? -2), end = lv.endIdx != null, x1 = end ? (X(lv.endIdx) ?? W) : W;
        if (end && lv.state === "taken") { line(x0, y, x1, rgba(L.liq.color, .25), { dash: [2, 4] }); continue; }
        const col = rgba(L.liq.color, end ? .55 : .95);
        line(x0, y, x1, col, { dash: end ? [4, 4] : [7, 4], width: end ? 1 : 1.2 });
        const lab = (KIND_LABEL[lv.kind] || lv.kind) + (simple ? " " + lv.price.toFixed(2) : "");
        if (end) { text("✕ " + lab + " swept", x1 + 4, y - 7, col, { size: 9 }); }
        else text(lab, W - 6, y - 7, col, { align: "right", size: 9 });
      }
    }
    // ---- FVG and Order Blocks
    const zones = (arr, key, nm, maxLive) => {
      if (!L[key].on) return;
      if (simple) {                      // key view: only the few unmitigated zones closest to price
        const near = arr.filter(f => f.endIdx == null && f.status !== "expired").sort((a, b) => Math.abs((a.top + a.bot) / 2 - lastPx) - Math.abs((b.top + b.bot) / 2 - lastPx)).slice(0, key === "fvg" ? 3 : 2);
        for (const f of near) {
          const x0 = X(f.idx - 1), yt = Y(f.top), yb = Y(f.bot); if (x0 == null || yt == null || yb == null) continue;
          const col = L[key].color;
          box(x0 - half, W, yt, yb, rgba(col, .16), rgba(col, .6));
          text((f.dir === 1 ? "Buy zone " : "Sell zone ") + nm + " " + f.bot.toFixed(2) + "-" + f.top.toFixed(2), Math.max(x0 - half + 3, 4), Math.min(yt, yb) + 8, rgba(col, 1), { size: 9, bold: true });
        }
        return;
      }
      // paint the newest unmitigated zones plus a few faded recent ones; older zones stay in the engine log
      let live = 0, faded = 0;
      for (let q = arr.length - 1; q >= 0 && (live < maxLive || faded < CFG.draw.maxFaded); q--) {
        const f = arr[q], end = f.endIdx != null;
        if (f.status === "expired") continue;
        if (end ? faded >= CFG.draw.maxFaded : live >= maxLive) continue;
        if (!vis(f.idx - 1, f.endIdx)) { if (!end) live++; continue; }
        const x0 = X(f.idx - 1), yt = Y(f.top), yb = Y(f.bot); if (x0 == null || yt == null || yb == null) continue;
        end ? faded++ : live++;
        const x1 = end ? (X(f.endIdx) ?? W) : W, col = L[key].color, tested = f.status === "tested";
        box(x0 - half, x1, yt, yb, rgba(col, end ? .06 : tested ? .11 : .18), end ? null : rgba(col, tested ? .35 : .55));
        if (!end || bs > 6) text((f.dir === 1 ? "▲ " : "▼ ") + nm, x0 - half + 3, Math.min(yt, yb) + 7, rgba(col, end ? .45 : 1), { size: 9 });
      }
    };
    zones(eng.fvgs, "fvg", "FVG", CFG.draw.maxFvg); zones(eng.obs, "ob", "OB", CFG.draw.maxOb);
    // ---- Displacement
    if (L.disp.on && !simple) for (const d of ix.disp) {
      if (!vis(d.idx, d.endIdx)) continue;
      const a = X(d.idx), b = X(d.endIdx); if (a == null || b == null) continue;
      ctx.fillStyle = rgba(L.disp.color, .13); ctx.fillRect(a - half, 0, b - a + 2 * half, H);
      if (bs >= 3) text("D", (a + b) / 2, d.dir === 1 ? H - 10 : 10, rgba(L.disp.color, 1), { align: "center", size: 9, bold: true });
    }
    // ---- BOS / CHoCH
    for (const b of (simple ? ix.brk.slice(-4) : ix.brk)) {
      const key = b.type === "bos" ? "bos" : "choch";
      if (!L[key].on || !vis(b.fromIdx, b.idx)) continue;
      const x0 = X(b.fromIdx), x1 = X(b.idx), y = Y(b.level); if (x0 == null || x1 == null || y == null) continue;
      const col = L[key].color;
      line(x0, y, x1, col, { dash: b.type === "choch" ? [6, 3] : null, width: 1.3 });
      text(b.type === "bos" ? (simple ? (b.dir === 1 ? "BOS ▲" : "BOS ▼") : "BOS") : (simple ? (b.dir === 1 ? "CHoCH ▲" : "CHoCH ▼") : "CHoCH"), (x0 + x1) / 2, b.dir === 1 ? y - 7 : y + 8, col, { align: "center", size: 10, bold: true });
    }
    // ---- Swings
    if (L.swings.on && bs >= 3.5) for (const s of (simple ? ix.swing.slice(-8) : ix.swing)) {
      if (s.idx < lo || s.idx > hi) continue;
      const x = X(s.idx), y = Y(s.price); if (x == null || y == null) continue;
      text(s.kind, x, s.side === "high" ? y - 9 : y + 10, L.swings.color, { align: "center", size: 9 });
    }
    // ---- Trade ideas
    if (L.setups.on) {
      const list = simple ? eng.setups.filter(q => q.status === "pending" || q.status === "triggered").slice(-1) : eng.setups.slice(-CFG.draw.maxSetups);
      for (const s of list) {
        if (!vis(s.idx, s.endIdx)) continue;
        const x0 = X(s.idx), x1 = s.endIdx != null ? (X(s.endIdx) ?? W) : W;
        const ye = Y(s.entry), ys = Y(s.sl), y1 = Y(s.tp1), y2 = Y(s.tp2), yzt = Y(s.zoneTop), yzb = Y(s.zoneBot);
        if (x0 == null || [ye, ys, y1, y2].some(v => v == null)) continue;
        const dead = s.status === "invalidated", gold = L.setups.color, fade = dead ? .35 : s.grade === "B" ? .7 : 1;
        box(x0, x1, ye, y1, `rgba(46,189,133,${.09 * fade})`); box(x0, x1, ye, ys, `rgba(239,91,91,${.11 * fade})`);
        if (yzt != null) box(x0, x1, yzt, yzb, rgba(gold, .13 * fade));
        line(x0, ye, x1, rgba(gold, fade), { width: 1.6 });
        line(x0, ys, x1, `rgba(239,91,91,${fade})`, { dash: [5, 3] });
        line(x0, y1, x1, `rgba(46,189,133,${fade})`, { dash: [5, 3] }); line(x0, y2, x1, `rgba(46,189,133,${.7 * fade})`, { dash: [2, 3] });
        const tx = Math.max(x0 + 4, 4), dirTxt = s.dir === 1 ? "LONG" : "SHORT";
        text(`${s.grade} ${dirTxt} · ${s.status}`, tx, ye - 9, rgba(gold, fade), { size: 10, bold: true });
        text(`Entry ${s.entry.toFixed(2)}  ·  R:R ${s.rr1.toFixed(1)} / ${s.rr2.toFixed(1)}`, tx, ye + 9, rgba(gold, fade), { size: 9 });
        text(`SL ${s.sl.toFixed(2)}`, W - 6, ys + (s.dir === 1 ? 8 : -8), `rgba(239,91,91,${fade})`, { align: "right", size: 9 });
        text(`TP1 ${s.tp1.toFixed(2)}${s.tp1Src === "R-multiple" ? "" : " · " + (KIND_LABEL[s.tp1Src] || s.tp1Src)}`, W - 6, y1 - 8, `rgba(46,189,133,${fade})`, { align: "right", size: 9 });
        text(`TP2 ${s.tp2.toFixed(2)}`, W - 6, y2 - 8, `rgba(46,189,133,${.8 * fade})`, { align: "right", size: 9 });
      }
    }
    ctx.restore();
    // remember what we drew with, so the loop can redraw when the price scale is dragged
    sig = signature();
  }
  // key-levels view: previous day/week high-low, the latest session high-low of each kind, the nearest equal high / low, and recent sweeps of the big ones
  function simpleLiq(eng, px, n) {
    const keep = new Set(), latest = {}, eqUp = [], eqDn = [], swept = [];
    for (const lv of eng.liqs) {
      if (lv.state === "expired") continue;
      if (SIMPLE_KINDS_SET.has(lv.kind)) { if (lv.endIdx != null) { if (lv.endIdx >= n - 60) swept.push(lv); } else if (!latest[lv.kind] || lv.idx > latest[lv.kind].idx) latest[lv.kind] = lv; continue; }
      if (lv.kind === "EQH" || lv.kind === "EQL") { if (lv.endIdx == null) (lv.price >= px ? eqUp : eqDn).push(lv); continue; }
      if (!latest[lv.kind] || lv.idx > latest[lv.kind].idx) latest[lv.kind] = lv;
    }
    for (const lv of Object.values(latest)) keep.add(lv.id);
    swept.sort((a, b) => b.endIdx - a.endIdx); for (const lv of swept.slice(0, 3)) keep.add(lv.id);
    eqUp.sort((a, b) => a.price - b.price); eqDn.sort((a, b) => b.price - a.price);
    if (eqUp[0]) keep.add(eqUp[0].id); if (eqDn[0]) keep.add(eqDn[0].id);
    return keep;
  }
  function signature() {
    const ts = chart.timeScale(), vr = ts.getVisibleLogicalRange(); if (!vr) return "";
    const a = series.priceToCoordinate(1000), b = series.priceToCoordinate(5000);
    return [vr.from.toFixed(2), vr.to.toFixed(2), a && a.toFixed(1), b && b.toFixed(1), host.clientWidth, host.clientHeight, ts.options().barSpacing.toFixed(2), getMode()].join("|");
  }
  function loop() { if (dead) return; if (dirty || signature() !== sig) draw(); raf = requestAnimationFrame(loop); }
  raf = requestAnimationFrame(loop);

  return {
    chart, series,
    setData(candles) { series.setData(candles.map(bar)); dirty = true; },
    update(c) { series.update(bar(c)); dirty = true; },
    fit() { chart.timeScale().fitContent(); series.priceScale().applyOptions({ autoScale: true }); dirty = true; },
    // free move: price axis stops auto-fitting, so the chart can be dragged up and down as well as left and right
    setAutoPrice(on) { series.priceScale().applyOptions({ autoScale: !!on }); dirty = true; },
    isAutoPrice() { return series.priceScale().options().autoScale; },
    showLast(n = 120) { series.priceScale().applyOptions({ autoScale: true }); const len = getEngine() ? getEngine().length : 0; chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, len - n), to: len + 8 }); dirty = true; },
    markDirty() { dirty = true; },
    setTheme(name) {
      th.v = THEMES[name] || THEMES.dark; th.name = name; const t = th.v;
      chart.applyOptions({ layout: { background: { type: "solid", color: t.bg }, textColor: t.text }, grid: { vertLines: { color: t.grid }, horzLines: { color: t.grid } }, rightPriceScale: { borderColor: t.grid }, timeScale: { borderColor: t.grid } });
      series.applyOptions({ upColor: t.up, downColor: t.down, borderUpColor: t.up, borderDownColor: t.down, wickUpColor: t.up, wickDownColor: t.down });
      dirty = true;
    },
    refreshTz() { chart.applyOptions({ localization: { timeFormatter: t => fmtTime(t, getTz()) + " " + TZ_LABEL[getTz()] } }); chart.timeScale().applyOptions({ tickMarkFormatter: (t, type) => fmtTime(t, getTz(), type < 3) }); dirty = true; },
    destroy() { dead = true; cancelAnimationFrame(raf); try { chart.remove(); } catch (e) { /* ignore */ } cv.remove(); }
  };
}
