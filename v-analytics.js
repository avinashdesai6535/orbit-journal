import { S } from "./state.js";
import { h, clear, table, money, num, pct, rfmt, tone, pill, kpi, makeField, readValue } from "./ui.js";
import { rStats, backtestNetR, N } from "./lib.js";
import { planStats, mistakeStats, heatmap, holdBuckets, emotionStats, wellbeing, monteCarlo } from "./insights.js";
import { chartBox, baseOpts, barColors, css } from "./v-dashboard.js";

const sec = (title, sub, ...kids) => h("section", { class: "section" }, h("h2", { class: "sec-h" }, title), sub ? h("p", { class: "mut sec-s" }, sub) : null, ...kids);
const grpTable = (rows, first) => table([
  { h: first, cell: r => r.key ?? r.label ?? r.tag }, { h: "Trades", cls: "r", cell: r => r.n }, { h: "Win rate", cls: "r", cell: r => r.winRate == null ? "" : pct(r.winRate, 0) },
  { h: "Avg R", cls: "r", cell: r => r.avgR == null ? "" : rfmt(r.avgR) }, { h: "Net", cls: "r", cell: r => h("span", { class: tone(r.net) }, money(r.net, true)) }], rows, { stack: true });
const small = n => n < S.settings.minSample ? h("p", { class: "mut sec-s" }, `Only ${n} closed trades. Treat every table here as an observation, not a finding.`) : null;

function heat(T) {
  const cells = heatmap(T), max = Math.max(1, ...cells.map(c => Math.abs(c.net)));
  if (!cells.length) return h("div", { class: "empty" }, h("b", {}, "No timed trades yet"));
  const hrs = [...new Set(cells.map(c => c.hr))].sort((a, b) => a - b), lo = Math.max(0, hrs[0] - 1), hi = Math.min(23, hrs[hrs.length - 1] + 1);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].slice(0, cells.some(c => c.wd > 4) ? 7 : 5);
  const g = h("div", { class: "heat", style: { gridTemplateColumns: `44px repeat(${hi - lo + 1}, minmax(26px, 1fr))` } });
  g.append(h("span"), ...Array.from({ length: hi - lo + 1 }, (_, i) => h("span", { class: "hh" }, String(lo + i).padStart(2, "0"))));
  days.forEach((d, wd) => {
    g.append(h("span", { class: "hd" }, d));
    for (let hr = lo; hr <= hi; hr++) {
      const c = cells.find(x => x.wd === wd && x.hr === hr), a = c ? Math.min(1, .25 + .75 * Math.abs(c.net) / max) : 0;
      g.append(h("span", { class: "hc", title: c ? `${d} ${String(hr).padStart(2, "0")}:00 IST: ${c.n} trade${c.n > 1 ? "s" : ""}, ${money(c.net, true)}` : `${d} ${String(hr).padStart(2, "0")}:00 IST: no trades`,
        style: c ? { background: (c.net >= 0 ? `rgba(61,190,139,${a})` : `rgba(239,91,91,${a})`) } : {} }, c ? String(c.n) : ""));
    }
  });
  return h("div", { class: "heat-wrap" }, g, h("p", { class: "mut", style: { fontSize: "12px", margin: "8px 0 0" } }, "Hour of entry in IST. Number = trades, colour = net result (green profit, red loss)."));
}

function simCard(T) {
  const rs = T.map(t => t.R).filter(v => v != null), cfg = S.settings;
  const box = h("div"), out = h("div");
  const defs = [{ key: "trades", label: "Future trades to simulate", type: "number", step: "1" }, { key: "risk", label: "Risk per trade (%)", type: "number" }, { key: "ruin", label: "Count as ruin at account loss (%)", type: "number" }];
  const init = { trades: 100, risk: cfg.riskPct, ruin: 50 };
  const fields = defs.map(d => makeField(d, init[d.key]));
  const run = () => {
    const v = {}; fields.forEach(x => { const c = x.querySelector("[data-key]"); v[c.dataset.key] = readValue(c); });
    clear(out);
    const r = monteCarlo(rs, { trades: Math.max(5, Math.min(500, v.trades || 100)), riskPct: v.risk || 1, ruinLossPct: v.ruin || 50, start: 100 });
    if (!r) { out.append(h("div", { class: "empty" }, h("b", {}, "Needs at least 2 trades with a stop loss"), "R-multiples come from your entry, stop and lots.")); return; }
    if (rs.length < cfg.minSample) out.append(h("div", { class: "banner warn" }, h("b", {}, `Based on only ${rs.length} trades.`), h("span", {}, "With so few trades this says almost nothing about the future. It only shows what your own results would do if repeated.")));
    out.append(h("div", { class: "grid g4", style: { marginTop: "12px" } },
      kpi("Typical worst drawdown", pct(r.ddMedian, 0), "median of simulations"), kpi("Bad-luck drawdown", pct(r.dd95, 0), "1 in 20 runs is worse"),
      kpi("Chance of ruin", pct(r.pRuin, 1), `loss of ${v.ruin || 50}% or more`), kpi("Chance of 20% drawdown", pct(r.pDD20, 0), "at any point")));
    out.append(chartBox("Account path (start = 100)", `${r.sims} simulations of ${r.trades} trades: the line is the middle, the band covers 90% of runs`, ctx => new Chart(ctx, { type: "line",
      data: { labels: r.p50.map((_, i) => i), datasets: [{ label: "Low (5%)", data: r.p5, borderColor: css("--bad"), borderWidth: 1, pointRadius: 0, fill: false }, { label: "Middle", data: r.p50, borderColor: css("--gold"), borderWidth: 2, pointRadius: 0, fill: false }, { label: "High (95%)", data: r.p95, borderColor: css("--good"), borderWidth: 1, pointRadius: 0, fill: false }] },
      options: { ...baseOpts(), plugins: { legend: { display: true, labels: { color: css("--muted"), boxWidth: 12 } } } } })));
    out.append(h("p", { class: "mut", style: { fontSize: "12px" } }, "This reshuffles your own past R-multiples. It is a what-if on the data you have, not a forecast, and it cannot see anything that has not happened yet."));
  };
  fields.forEach(x => x.addEventListener("change", run));
  box.append(h("div", { class: "fgrid", style: { gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" } }, fields), out); setTimeout(run, 0);
  return box;
}

export const analyticsView = {
  title: "Analytics",
  sub: () => "Where the money and the mistakes come from. Every table shows its sample size.",
  render(root) {
    const T = S.trades.filter(t => t.status === "Closed");
    if (!T.length) { root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "No closed trades yet"), "Add trades and these tables fill in."))); return; }
    root.append(small(T.length));
    const ps = planStats(T), ms = mistakeStats(T);
    root.append(sec("Plan followed or broken", "Same trader, two behaviours. If the gap is large, discipline matters more than the setup.", grpTable(ps, "Plan"),
      ps.every(p => p.key === "Not answered") ? h("p", { class: "mut sec-s" }, "Answer \"Followed trading plan\" on each trade (or in the Review queue) to fill this in.") : null));
    root.append(sec("What your mistakes cost", "Tags come from the trade form and the Review queue. Worst first.", ms.length ? h("div", { class: "grid g2" }, chartBox("Net result by mistake", "A trade with two tags counts under both", ctx => {
      const vals = ms.map(m => +m.net.toFixed(2));
      return new Chart(ctx, { type: "bar", data: { labels: ms.map(m => m.tag), datasets: [{ data: vals, backgroundColor: barColors(vals), borderRadius: 4, maxBarThickness: 40 }] }, options: { ...baseOpts(), indexAxis: "y" } });
    }), h("div", { class: "card" }, grpTable(ms, "Mistake"))) : h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "No mistake tags yet"), "Tag mistakes when you review a trade."))));
    root.append(sec("When you trade", "Entry hour in IST by weekday.", h("div", { class: "card" }, heat(T))));
    const hb = holdBuckets(T);
    root.append(sec("How long you hold", "Holding time from entry to exit.", grpTable(hb, "Holding time")));
    const em = emotionStats(T), wb = wellbeing(T, S.data.daily);
    const wbRows = [...wb.sleep.map(r => ({ ...r, key: "Sleep " + r.key })), ...wb.energy.map(r => ({ ...r, key: "Energy " + r.key }))];
    root.append(sec("Mind and body", "Emotion before the trade, and sleep or energy from your Daily notes.",
      h("div", { class: "grid g2" }, h("div", { class: "card" }, h("h3", {}, "Emotion before"), em.length ? grpTable(em, "Emotion") : h("p", { class: "mut" }, "Fill \"Emotion before\" on trades (Psychology section).")),
        h("div", { class: "card" }, h("h3", {}, "Sleep and energy"), wbRows.length ? grpTable(wbRows, "Group") : h("p", { class: "mut" }, "Add sleep and energy in Daily notes on days you trade.")))));
    // backtest vs live per setup
    const bt = {}; S.data.backtests.filter(b => b.result && b.result !== "Not Triggered").forEach(b => { const k = b.setup || "(no setup)"; (bt[k] ||= []).push(b); });
    const live = {}; T.forEach(t => { const k = t.setup || "(no setup)"; (live[k] ||= []).push(t); });
    const keys = [...new Set([...Object.keys(bt), ...Object.keys(live)])];
    const avg = a => { const r = a.map(x => x.R ?? x._r).filter(v => v != null); return r.length ? r.reduce((s, v) => s + v, 0) / r.length : null; };
    const rows = keys.map(k => ({ k, bn: (bt[k] || []).length, br: avg((bt[k] || []).map(b => ({ _r: backtestNetR(b).net }))), ln: (live[k] || []).length, lr: avg(live[k] || []) }));
    root.append(sec("Backtest versus live", "Same setup name in both places. A big gap means the backtest is too kind or the live execution is off.", table([
      { h: "Setup", wrap: true, cell: r => r.k }, { h: "Backtest trades", cls: "r", cell: r => r.bn }, { h: "Backtest avg R", cls: "r", cell: r => r.br == null ? "" : rfmt(r.br) },
      { h: "Live trades", cls: "r", cell: r => r.ln }, { h: "Live avg R", cls: "r", cell: r => r.lr == null ? "" : rfmt(r.lr) }, { h: "Gap", cls: "r", cell: r => r.br != null && r.lr != null ? rfmt(r.lr - r.br) : "" }], rows, { stack: true, emptyTitle: "Nothing to compare yet" })));
    root.append(sec("What if you kept trading like this", "Monte Carlo on your own R-multiples.", h("div", { class: "card" }, simCard(T))));
  },
};
