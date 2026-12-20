import { S } from "./state.js";
import { h, clear, openModal, toast, confirmBox, buildForm, table, money, num, pct, rfmt, tone, pill, uid } from "./ui.js";
import { SCHEMAS } from "./schemas.js";
import { saveDoc, removeDoc, mergeForm } from "./data.js";
import { rStats, evidenceCheck, evidenceStatus, backtestNetR, N, expLB, wilsonLB, sd } from "./lib.js";

const REQUIRED = { daily: ["date"], news: ["date", "event"], hypotheses: ["name"], events: ["date", "eventType"], backtests: ["date"], setups: ["name"] };
const PREFIX = { daily: "d", news: "n", hypotheses: "h", events: "e", backtests: "b", setups: "s" };

export function recordModal(key, rec) {
  const sc = SCHEMAS[key];
  const secs = sc.sections.map(sec => ({ ...sec, fields: sec.fields.map(f => ({ ...f })) }));
  const set = (k, opts) => secs.forEach(sec => sec.fields.forEach(f => { if (f.key === k) f.options = opts; }));
  if (key === "events") set("eventType", S.data.hypotheses.map(x => x.name).filter(Boolean));
  if (key === "backtests") set("setup", S.data.setups.map(x => x.name).filter(Boolean));
  const keys = secs.flatMap(sec => sec.fields.map(f => f.key));
  const form = buildForm(secs, rec);
  const save = async () => {
    const v = form.get();
    const miss = REQUIRED[key].filter(k => v[k] == null);
    if (miss.length) { toast("Required: " + miss.join(", "), "bad"); return; }
    const id = rec ? rec.id : (key === "daily" ? "d" + v.date.replaceAll("-", "") : uid(PREFIX[key]));
    if (!rec && key === "daily" && S.data.daily.some(d => d.id === id)) { toast("A note for this date exists. Open it from the table to edit.", "bad"); return; }
    btn.disabled = true;
    const ok = await saveDoc(sc.coll, id, mergeForm(rec, keys, v));
    btn.disabled = false; if (ok) { m.close(); toast("Saved", "good"); }
  };
  const btn = h("button", { class: "btn gold", onclick: save }, rec ? "Save changes" : "Save");
  const foot = [h("button", { class: "btn", onclick: () => m.close() }, "Cancel"), btn];
  if (rec) foot.unshift(h("button", { class: "btn danger", onclick: () => confirmBox("Delete this record?", "It is removed from the table and every calculation. This cannot be undone.", "Delete", async () => { if (await removeDoc(sc.coll, rec.id)) { m.close(); toast("Deleted"); } }) }, "Delete"));
  const m = openModal({ title: (rec ? "Edit " : "New ") + sc.title.toLowerCase(), body: form.el, footer: foot });
}
const addBtn = (key, label) => S.canWrite ? h("button", { class: "btn gold", onclick: () => recordModal(key) }, label) : null;
const head = (title, sub, btn) => h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "10px", flexWrap: "wrap", margin: "0 0 10px" } }, h("div", {}, h("h2", { style: { fontSize: "16px" } }, title), sub ? h("p", { class: "mut", style: { margin: "2px 0 0", fontSize: "12.5px" } }, sub) : null), btn);
const statusPill = st => pill(st.label, st.tone);
const byDateDesc = (a, b) => String(b.date || "").localeCompare(String(a.date || ""));

// ------------------------------------------------------------------ research
export const researchView = {
  title: "Strategy research",
  sub: () => "Hypotheses are claims until the data says otherwise. Statistics come from the events you log. The status never says profitable.",
  render(root) {
    const cfg = S.settings;
    const events = S.data.events;
    const hyp = S.data.hypotheses.map(x => ({ ...x, st: rStats(events.filter(e => e.eventType === x.name), cfg) }));
    root.append(h("div", { class: "banner info" }, h("b", {}, "Evidence ladder"), h("span", {}, "Observation, Hypothesis, Backtested, Forward-tested, Validated. A claim above Hypothesis needs data behind it, and the check column flags claims the events do not support.")));
    root.append(head("Hypotheses", `${hyp.length} hypotheses, ${events.length} logged events`, addBtn("hypotheses", "Add hypothesis")), table([
      { h: "Hypothesis", wrap: true, cell: r => r.name }, { h: "Your claim", cell: r => pill(r.evidence || "Hypothesis", "mut") },
      { h: "Events", cls: "r", cell: r => r.st.n }, { h: "W/L/BE", cls: "r", cell: r => `${r.st.wins}/${r.st.losses}/${r.st.be}` },
      { h: "Success", cls: "r", cell: r => pct(r.st.rate, 0) }, { h: "95% low", cls: "r", cell: r => pct(r.st.winLB, 0) },
      { h: "Avg R", cls: "r", cell: r => rfmt(r.st.avgR) }, { h: "Exp. 95% low", cls: "r", cell: r => rfmt(r.st.expLB) }, { h: "Max DD (R)", cls: "r", cell: r => num(r.st.maxDD) },
      { h: "Status", cell: r => statusPill(r.st.status) }, { h: "Evidence check", wrap: true, cell: r => { const c = evidenceCheck(r.evidence, r.st, cfg); return c ? h("span", { class: "neg" }, c) : h("span", { class: "mut" }, "ok"); } }],
      hyp, { onRow: r => S.canWrite && recordModal("hypotheses", S.data.hypotheses.find(x => x.id === r.id)), emptyTitle: "No hypotheses", emptyText: "Add the ideas you want to test." }));
    const ev = [...events].sort(byDateDesc);
    root.append(h("div", { class: "section" }, head("Research events", "One row per observed occurrence of a hypothesis, win or lose. Log the losers too.", addBtn("events", "Add event")), table([
      { h: "Date", cell: e => e.date }, { h: "Hypothesis", wrap: true, cell: e => e.eventType }, { h: "Session", cell: e => e.session || "" }, { h: "Condition", cell: e => e.marketCond || "" }, { h: "Dir", cell: e => e.dir || "" },
      { h: "Outcome", cell: e => e.outcome ? pill(e.outcome, e.outcome === "Win" ? "good" : e.outcome === "Loss" ? "bad" : "mut") : "" }, { h: "R", cls: "r", cell: e => e.r != null ? rfmt(+e.r) : "" }, { h: "Notes", wrap: true, cell: e => e.notes || "" }],
      ev, { onRow: e => S.canWrite && recordModal("events", e), emptyTitle: "No events yet", emptyText: "Each event you add feeds the hypothesis table above." })));
  },
};

// ------------------------------------------------------------------ backtests
export const backtestView = {
  title: "Backtesting database",
  sub: () => "Backtests are hypothetical. Costs are subtracted from R using your spread and commission assumptions in price units.",
  render(root) {
    const cfg = S.settings;
    const rows = S.data.backtests.map(b => ({ ...b, ...(() => { const c = backtestNetR(b); return { dist: c.dist, rNet: c.net, rGross: c.r }; })() })).sort(byDateDesc);
    const vers = {}; rows.filter(b => b.result && b.result !== "Not Triggered").forEach(b => { (vers[b.version || "(none)"] ||= []).push(b); });
    const vrows = Object.entries(vers).map(([v, a]) => ({ v, st: rStats(a, cfg) }));
    root.append(head("Performance by strategy version", "Never mix versions: each rule change starts a fresh sample.", null), table([
      { h: "Version", cell: r => r.v }, { h: "Events", cls: "r", cell: r => r.st.n }, { h: "Win rate", cls: "r", cell: r => pct(r.st.rate, 0) }, { h: "95% low", cls: "r", cell: r => pct(r.st.winLB, 0) },
      { h: "Avg net R", cls: "r", cell: r => rfmt(r.st.avgR) }, { h: "Exp. 95% low", cls: "r", cell: r => rfmt(r.st.expLB) }, { h: "Max DD (R)", cls: "r", cell: r => num(r.st.maxDD) }, { h: "Status", cell: r => statusPill(r.st.status) }],
      vrows, { emptyTitle: "No backtest results yet", emptyText: "Log backtest trades below and this table fills in." }));
    root.append(h("div", { class: "section" }, head("Backtest records", `${rows.length} records`, addBtn("backtests", "Add record")), table([
      { h: "Date", cell: b => b.date }, { h: "Version", cell: b => b.version || "" }, { h: "TF", cell: b => b.timeframe || "" }, { h: "Setup", wrap: true, cell: b => b.setup || "" },
      { h: "Entry", cls: "r", cell: b => b.entry ?? "" }, { h: "SL", cls: "r", cell: b => b.sl ?? "" }, { h: "Target", cls: "r", cell: b => b.target ?? "" },
      { h: "Result", cell: b => b.result ? pill(b.result, b.result === "Win" ? "good" : b.result === "Loss" ? "bad" : "mut") : "" }, { h: "R", cls: "r", cell: b => b.rGross != null ? rfmt(b.rGross) : "" }, { h: "Net R", cls: "r", cell: b => b.rNet != null ? rfmt(b.rNet) : "" }],
      rows, { onRow: b => S.canWrite && recordModal("backtests", S.data.backtests.find(x => x.id === b.id)), emptyTitle: "No records", emptyText: "Add one row per simulated trade." })));
  },
};

// ------------------------------------------------------------------ setups
export const setupsView = {
  title: "Setup library",
  sub: () => "Define each setup in writing before you trade it. Journal and backtest statistics attach to it by name.",
  render(root) {
    const cfg = S.settings, closed = S.trades.filter(t => t.status === "Closed");
    const rows = S.data.setups.map(s => {
      const jt = closed.filter(t => t.setup === s.name), jr = jt.map(t => t.R).filter(v => v != null);
      const bt = S.data.backtests.filter(b => b.setup === s.name && b.result && b.result !== "Not Triggered").map(b => ({ ...b, rNet: backtestNetR(b).net }));
      const bs = rStats(bt, cfg), jwins = jt.filter(t => t.result === "Win").length;
      return { ...s, jn: jt.length, jwin: jt.length ? jwins / jt.length : null, javgR: jr.length ? jr.reduce((a, b) => a + b, 0) / jr.length : null, jst: evidenceStatus(jt.length, expLB(jr), cfg), bs };
    });
    root.append(head("Setups", `${rows.length} setups`, addBtn("setups", "Add setup")), table([
      { h: "Setup", wrap: true, cell: r => r.name }, { h: "Version", cell: r => r.version || "" }, { h: "Your claim", cell: r => pill(r.evidence || "Hypothesis", "mut") },
      { h: "Journal trades", cls: "r", cell: r => r.jn }, { h: "Win rate", cls: "r", cell: r => pct(r.jwin, 0) }, { h: "Avg R", cls: "r", cell: r => rfmt(r.javgR) }, { h: "Journal status", cell: r => statusPill(r.jst) },
      { h: "Backtests", cls: "r", cell: r => r.bs.n }, { h: "Backtest status", cell: r => statusPill(r.bs.status) },
      { h: "Check", wrap: true, cell: r => { const c = evidenceCheck(r.evidence, { n: r.jn + r.bs.n, expLB: r.bs.expLB ?? null }, cfg); return c ? h("span", { class: "neg" }, c) : h("span", { class: "mut" }, "ok"); } }],
      rows, { onRow: r => S.canWrite && recordModal("setups", S.data.setups.find(x => x.id === r.id)), emptyTitle: "No setups", emptyText: "Add your first setup definition." }));
  },
};

// ------------------------------------------------------------------ daily notes
export const dailyView = {
  title: "Daily market observation",
  sub: () => "A few minutes of notes each day build the dataset your hypotheses need. Ranges and sweeps are calculated for you.",
  render(root) {
    const rows = S.data.daily.map(d => {
      const hi = [d.asianHigh, d.londonHigh, d.nyHigh].map(N).filter(v => v != null), lo = [d.asianLow, d.londonLow, d.nyLow].map(N).filter(v => v != null);
      const dh = hi.length ? Math.max(...hi) : null, dl = lo.length ? Math.min(...lo) : null, rg = (a, b) => (N(a) != null && N(b) != null) ? N(a) - N(b) : null;
      return { ...d, dh, dl, range: dh != null && dl != null ? dh - dl : null, aR: rg(d.asianHigh, d.asianLow), lR: rg(d.londonHigh, d.londonLow), nR: rg(d.nyHigh, d.nyLow),
        pdhSw: dh != null && N(d.pdh) != null ? (dh > N(d.pdh) ? "Yes" : "No") : "", pdlSw: dl != null && N(d.pdl) != null ? (dl < N(d.pdl) ? "Yes" : "No") : "" };
    }).sort(byDateDesc);
    const n = rows.length, rev = rows.filter(r => r.reversal === "Yes").length, ranges = rows.map(r => r.range).filter(v => v != null);
    root.append(h("div", { class: "grid g3", style: { marginBottom: "14px" } },
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Days logged"), h("div", { class: "v" }, n)),
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Average daily range"), h("div", { class: "v" }, ranges.length ? num(ranges.reduce((a, b) => a + b, 0) / ranges.length) : "n/a")),
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Days with a reversal"), h("div", { class: "v" }, n ? pct(rev / n, 0) : "n/a"), h("div", { class: "s" }, n < 30 ? "Fewer than 30 days: treat as observation" : ""))));
    root.append(head("Daily notes", "", addBtn("daily", "Add day")), table([
      { h: "Date", cell: d => d.date }, { h: "Daily high", cls: "r", cell: d => d.dh ?? "" }, { h: "Daily low", cls: "r", cell: d => d.dl ?? "" }, { h: "Range", cls: "r", cell: d => num(d.range) },
      { h: "Asian", cls: "r", cell: d => num(d.aR) }, { h: "London", cls: "r", cell: d => num(d.lR) }, { h: "NY", cls: "r", cell: d => num(d.nR) },
      { h: "PDH swept", cell: d => d.pdhSw }, { h: "PDL swept", cell: d => d.pdlSw }, { h: "First move", cell: d => d.firstExp || "" }, { h: "Reversal", cell: d => d.reversal || "" }, { h: "Behaviour", wrap: true, cell: d => d.behaviour || "" }],
      rows, { onRow: d => S.canWrite && recordModal("daily", S.data.daily.find(x => x.id === d.id)), emptyTitle: "No daily notes", emptyText: "Add today's session highs, lows and what you saw." }));
  },
};

// ------------------------------------------------------------------ news
export const newsView = {
  title: "Economic news tracker",
  sub: () => "Forecast, previous and actual, and how gold reacted. Reaction ratio is post-news range divided by pre-news range.",
  render(root) {
    const rows = S.data.news.map(x => { const a = N(x.actual), f = N(x.forecast); return { ...x, surprise: a != null && f != null ? a - f : null, ratio: N(x.preRange) ? N(x.postRange) / N(x.preRange) : null }; }).sort(byDateDesc);
    const hi = rows.filter(r => r.impact === "High"), rat = rows.map(r => r.ratio).filter(v => v != null);
    root.append(h("div", { class: "grid g3", style: { marginBottom: "14px" } },
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Events logged"), h("div", { class: "v" }, rows.length), h("div", { class: "s" }, `${hi.length} high impact`)),
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Avg reaction ratio"), h("div", { class: "v" }, rat.length ? num(rat.reduce((a, b) => a + b, 0) / rat.length) : "n/a"), h("div", { class: "s" }, rat.length < 30 ? "Small sample: observation only" : "")),
      h("div", { class: "kpi" }, h("div", { class: "l" }, "Reversal after news"), h("div", { class: "v" }, rows.length ? pct(rows.filter(r => r.reversal === "Yes").length / rows.length, 0) : "n/a"))));
    root.append(head("News events", "", addBtn("news", "Add event")), table([
      { h: "Date", cell: r => r.date }, { h: "Event", wrap: true, cell: r => r.event }, { h: "Ccy", cell: r => r.currency || "" }, { h: "Impact", cell: r => r.impact ? pill(r.impact, r.impact === "High" ? "bad" : r.impact === "Medium" ? "warn" : "mut") : "" },
      { h: "Forecast", cls: "r", cell: r => r.forecast ?? "" }, { h: "Previous", cls: "r", cell: r => r.previous ?? "" }, { h: "Actual", cls: "r", cell: r => r.actual ?? "" },
      { h: "Surprise", cls: "r", cell: r => r.surprise == null ? "" : h("span", { class: tone(r.surprise) }, (r.surprise > 0 ? "+" : "") + num(r.surprise)) },
      { h: "Gold before", cell: r => r.dirBefore || "" }, { h: "Gold after", cell: r => r.dirAfter || "" }, { h: "Ratio", cls: "r", cell: r => num(r.ratio) }, { h: "Reversal", cell: r => r.reversal || "" }],
      rows, { onRow: r => S.canWrite && recordModal("news", S.data.news.find(x => x.id === r.id)), emptyTitle: "No news logged", emptyText: "Log the big releases and how gold moved." }));
  },
};
