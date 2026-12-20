import { S } from "./state.js";
import { h, clear, makeField, readValue, kpi, money, pct, num, pill } from "./ui.js";
import { sizeTrade, brokerOffset, ymd, N } from "./lib.js";

const checked = new Set();
const mem = { balance: null, riskPct: null, entry: "", sl: "", spread: "" };
export const view = {
  title: "Pre-trade",
  sub: () => "Run this before every entry: checklist, position size and your loss guards. Check the contract inputs in Settings first.",
  render(root) {
    const cfg = S.settings, st = S.stats;
    const bal0 = mem.balance ?? (st.n ? st.equity : cfg.startBal);
    const defs = [
      { key: "balance", label: "Account balance", type: "number", hint: "Defaults to journal equity" },
      { key: "riskPct", label: "Risk per trade (%)", type: "number" },
      { key: "entry", label: "Entry price", type: "number" }, { key: "sl", label: "Stop loss price", type: "number" },
      { key: "spread", label: "Spread (price units)", type: "number", hint: "Optional" }];
    const init = { balance: bal0 ?? "", riskPct: mem.riskPct ?? cfg.riskPct, entry: mem.entry, sl: mem.sl, spread: mem.spread };
    const fields = defs.map(d => makeField(d, init[d.key]));
    const out = h("div"), guard = h("div");
    const read = () => { const v = {}; fields.forEach(f => { const c = f.querySelector("[data-key]"); v[c.dataset.key] = readValue(c); }); return v; };
    const calc = () => {
      const v = read(); Object.assign(mem, { balance: v.balance ?? null, riskPct: v.riskPct ?? null, entry: v.entry ?? "", sl: v.sl ?? "", spread: v.spread ?? "" });
      clear(out);
      const r = sizeTrade({ balance: v.balance, riskPct: v.riskPct, entry: v.entry, sl: v.sl, spread: v.spread }, cfg);
      if (!r) { out.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "Enter balance, risk % and the entry and stop prices"), "The size appears here as you type."))); return; }
      const warn = [];
      if (r.belowMin) warn.push(`The smallest lot (${cfg.minLot}) already risks ${money(r.actual)}, which is ${num(r.actualPct)}% of the account and above your ${v.riskPct}% rule. Reduce the stop distance, wait for a closer entry, or accept the larger risk knowingly.`);
      else if (r.actualPct > v.riskPct * 1.05) warn.push(`Rounding to the lot step makes the real risk ${num(r.actualPct)}%.`);
      if (r.points < 10) warn.push(`Stop is only ${num(r.points, 0)} points away. Spread and slippage can be a large part of it.`);
      if (r.spreadCost != null && r.spreadCost > r.riskAmt * 0.2) warn.push(`Spread costs ${money(r.spreadCost)}, over 20% of the planned risk.`);
      if (v.riskPct > cfg.riskPct) warn.push(`Risk % is above your rule of ${cfg.riskPct}%.`);
      out.append(h("div", { class: "grid g3" },
        kpi("Lots to trade", num(r.lots, 2), `raw ${r.raw.toFixed(4)}, step ${cfg.lotStep}`, "gold"),
        kpi("Money at risk", money(r.actual), `${num(r.actualPct)}% of balance`, r.actualPct > v.riskPct * 1.05 ? "neg" : ""),
        kpi("Stop distance", `${num(r.dist)} (${num(r.points, 0)} pts)`, `${money(r.perLot)} per lot`)),
        warn.length ? h("div", { class: "banner warn", style: { marginTop: "12px" } }, h("b", {}, "Heads up"), h("ul", { style: { margin: 0, paddingLeft: "18px" } }, warn.map(w => h("li", {}, w)))) : h("div", { class: "banner info", style: { marginTop: "12px" } }, h("b", {}, "Within rule"), h("span", {}, "Risk is inside your limit.")));
    };
    fields.forEach(f => f.addEventListener("input", calc));
    // guards
    const nowMs = Date.now(), approx = brokerOffset(ymd(nowMs), cfg), today = ymd(nowMs + approx * 3600e3);
    const todays = S.trades.filter(t => t.status === "Closed" && t.date === today), dayNet = todays.reduce((a, t) => a + t.net, 0);
    const dayStartEq = (st.equity ?? 0) - dayNet, limit = dayStartEq * cfg.dailyLossPct / 100;
    const dayBlock = dayNet < 0 && Math.abs(dayNet) >= limit && limit > 0, streakBlock = st.curL >= cfg.maxConsec;
    const verdict = dayBlock || streakBlock ? ["STOP TRADING", "bad"] : (dayNet < 0 && Math.abs(dayNet) >= limit * 0.66) || st.curL === cfg.maxConsec - 1 ? ["CAUTION", "warn"] : ["CLEAR", "good"];
    const items = cfg.checklist, verdictHost = h("div"), listHost = h("div", { class: "checks" });
    const drawVerdict = () => {
      clear(verdictHost);
      const left = items.filter(x => !checked.has(x)).length;
      const stop = verdict[0] === "STOP TRADING", go = !stop && left === 0;
      verdictHost.append(h("div", { class: "verdict " + (stop ? "bad" : go ? "good" : "warn") }, h("b", {}, stop ? "NO TRADE" : go ? "GO" : "WAIT"),
        h("span", {}, stop ? "A loss guard is triggered. Close the platform for today." : go ? "Checklist done and no guard triggered. Place the trade at the size shown." : `${left} checklist item${left === 1 ? "" : "s"} still open.`)));
    };
    items.forEach((x, i) => listHost.append(h("label", { class: "chk" }, h("input", { type: "checkbox", checked: checked.has(x) ? "" : null, onchange: e => { e.target.checked ? checked.add(x) : checked.delete(x); drawVerdict(); } }), h("span", {}, x))));
    guard.append(h("div", { class: "card" }, h("h2", {}, "Checklist"), h("div", { class: "sub" }, "Tick each one honestly. Edit the list in Settings."), listHost, verdictHost,
      h("button", { class: "btn sm ghost", style: { marginTop: "8px" }, onclick: () => { checked.clear(); listHost.querySelectorAll("input").forEach(i => i.checked = false); drawVerdict(); } }, "Clear ticks")));
    drawVerdict();
    guard.append(h("div", { class: "card", style: { marginTop: "14px" } }, h("h2", {}, "Trading guards"), h("div", { class: "sub" }, `Broker date now: ${today}`),
      h("div", { style: { display: "flex", gap: "8px", alignItems: "center", margin: "6px 0 10px" } }, pill(verdict[0], verdict[1]), h("span", { class: "mut" }, verdict[1] === "good" ? "No guard triggered." : "A guard is close or triggered.")),
      h("div", { class: "kv" }, h("span", {}, "Net today"), h("span", { class: dayNet < 0 ? "neg" : dayNet > 0 ? "pos" : "" }, money(dayNet, true) + ` (${todays.length} trades)`)),
      h("div", { class: "kv" }, h("span", {}, `Daily loss limit (${cfg.dailyLossPct}%)`), h("span", {}, limit > 0 ? "-" + money(limit).replace("-", "") : "needs balance")),
      h("div", { class: "kv" }, h("span", {}, "Losing streak now"), h("span", { class: streakBlock ? "neg" : "" }, `${st.curL} of ${cfg.maxConsec}`)),
      h("div", { class: "kv" }, h("span", {}, "Average real risk so far"), h("span", {}, st.avgRiskPct == null ? "n/a" : pct(st.avgRiskPct)))));
    root.append(h("div", { class: "grid g2" }, h("div", { class: "card" }, h("h2", {}, "Size a trade"), h("div", { class: "fgrid", style: { marginTop: "10px" } }, fields), h("div", { style: { marginTop: "14px" } }, out)), guard));
    calc();
  },
};
