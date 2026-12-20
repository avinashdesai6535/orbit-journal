import { S } from "./state.js";
import { h, clear, table, money, num, pct, rfmt, tone, pill, kpi, toast } from "./ui.js";
import { periodSummary, rangeOf, istToday, journalStreak } from "./insights.js";

const F = { kind: "week", from: null };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const MIN = (S0 => S0)(null);

export function insights(p, cfg) {
  const out = [];
  const bad = p.mistakes.filter(m => m.net < 0)[0];
  if (bad) out.push(`Costliest mistake: ${bad.tag}, ${money(bad.net, true)} over ${bad.n} trade${bad.n > 1 ? "s" : ""}.`);
  const fo = p.plan.find(x => x.key === "Followed plan"), br = p.plan.find(x => x.key === "Broke plan");
  if (fo && br) out.push(`Plan followed: ${fo.n} trades, ${money(fo.net, true)}. Plan broken: ${br.n} trades, ${money(br.net, true)}.`);
  else if (p.n && p.planAnswered < p.n) out.push(`Plan adherence is unanswered on ${p.n - p.planAnswered} of ${p.n} trades. Fill it in to see the gap.`);
  if (p.avgRiskPct != null && p.avgRiskPct > cfg.riskPct / 100 * 1.05) out.push(`Average risk per trade was ${pct(p.avgRiskPct)} of equity against your ${cfg.riskPct}% rule.`);
  const ws = p.sessions[0]; if (ws && ws.net < 0 && out.length < 3) out.push(`Weakest session: ${ws.key}, ${money(ws.net, true)} over ${ws.n} trade${ws.n > 1 ? "s" : ""}.`);
  if (p.reviewedPct != null && p.reviewedPct < 1 && out.length < 3) out.push(`${Math.round((1 - p.reviewedPct) * p.n)} of ${p.n} trades are still not reviewed.`);
  return out.slice(0, 3);
}
export function reportHtml(p, cfg, title) {
  const rows = p.T.map(t => `<tr><td>${esc(t.date)}</td><td>${esc(t.dir)}</td><td>${esc(t.sess)}</td><td>${esc(t.setup || "")}</td><td style="text-align:right">${esc(money(t.net, true))}</td><td style="text-align:right">${t.R != null ? esc(rfmt(t.R)) : ""}</td><td>${esc(t.followedPlan || "")}</td><td>${esc((t.mistakes || []).join(", "))}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.5 Arial,sans-serif;color:#111;max-width:860px;margin:30px auto;padding:0 16px}h1{font-size:22px;margin:0}table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}.k{display:inline-block;margin:0 22px 10px 0}.k b{display:block;font-size:18px}small{color:#666}</style></head><body><h1>${esc(title)}</h1><small>${esc(p.from)} to ${esc(p.to)} | ${esc(cfg.instrument)} on ${esc(cfg.broker)} | The Wicks To Wins</small><p>
<span class="k">Trades<b>${p.n}</b></span><span class="k">Net<b>${esc(money(p.net, true))}</b></span><span class="k">Win rate<b>${p.winRate == null ? "n/a" : pct(p.winRate, 0)}</b></span><span class="k">Avg R<b>${p.avgR == null ? "n/a" : esc(rfmt(p.avgR))}</b></span><span class="k">Plan followed<b>${p.planPct == null ? "n/a" : pct(p.planPct, 0)}</b></span></p>
<h3>Three things to look at</h3><ul>${insights(p, cfg).map(x => `<li>${esc(x)}</li>`).join("") || "<li>Not enough data this period.</li>"}</ul>
<h3>Trades</h3><table><tr><th>Date</th><th>Dir</th><th>Session</th><th>Setup</th><th>Net</th><th>R</th><th>Plan</th><th>Mistakes</th></tr>${rows}</table>
<p><small>${p.n < cfg.minSample ? `Only ${p.n} trades: observation, not evidence. ` : ""}Statistics describe past trades and are not advice or a promise of results.</small></p></body></html>`;
}

export const reportsView = {
  title: "Reports",
  sub: () => "A weekly or monthly summary, built from your own journal. Print it or save it as a file.",
  render(root) {
    const today = istToday(S.settings.istOff), dates = [...new Set([today, ...S.trades.map(t => t.date).filter(Boolean)])];
    const ranges = [...new Map(dates.sort().reverse().map(d => { const r = rangeOf(F.kind, d); return [r[0], r]; })).values()];
    if (!F.from || !ranges.some(r => r[0] === F.from)) F.from = ranges[0][0];
    const [from, to] = ranges.find(r => r[0] === F.from);
    const p = periodSummary(S.trades, S.data.daily, from, to, S.settings), title = `${F.kind === "month" ? "Monthly" : "Weekly"} report`;
    const bar = h("div", { class: "toolbar no-print" },
      ["week", "month"].map(k => h("button", { class: "chip" + (F.kind === k ? " on" : ""), onclick: () => { F.kind = k; F.from = null; rerender(); } }, k === "week" ? "Week" : "Month")),
      h("select", { style: { width: "auto" }, "aria-label": "Period", onchange: e => { F.from = e.target.value; rerender(); } }, ranges.map(r => h("option", { value: r[0], selected: r[0] === F.from }, `${r[0]} to ${r[1]}`))),
      h("button", { class: "btn", onclick: () => window.print() }, "Print or save as PDF"),
      h("button", { class: "btn", onclick: async () => {
        let dl = null; try { dl = window.claude ? await window.claude.use("downloads") : null; } catch { }
        if (!dl) { toast("Downloads are not available in this view.", "bad"); return; }
        try { await dl.save({ filename: `ORBIT_${F.kind}_report_${from}.html`, data: new TextEncoder().encode(reportHtml(p, S.settings, title)).buffer }); toast("File saved", "good"); } catch (e) { if (e.code !== "declined") toast("Could not save the file.", "bad"); }
      } }, "Download as file"));
    const host = h("div", { class: "report" });
    const rerender = () => { clear(root); reportsView.render(root); };
    root.append(bar, host);
    host.append(h("h2", { class: "print-only" }, `${title}: ${from} to ${to}`),
      p.n && p.n < S.settings.minSample ? h("div", { class: "banner warn" }, h("b", {}, `${p.n} trade${p.n > 1 ? "s" : ""} this period.`), h("span", {}, "Too few to prove anything. Read it as a diary, not a verdict.")) : null,
      h("div", { class: "grid g6" }, kpi("Trades", p.n), kpi("Net P&L", p.n ? money(p.net, true) : "n/a", "", p.net > 0 ? "pos" : p.net < 0 ? "neg" : ""), kpi("Win rate", p.winRate == null ? "n/a" : pct(p.winRate, 0), `${p.wins} wins, ${p.losses} losses`),
        kpi("Average R", p.avgR == null ? "n/a" : rfmt(p.avgR), `${p.nR} with a stop`), kpi("Plan followed", p.planPct == null ? "n/a" : pct(p.planPct, 0), `${p.planAnswered} answered`), kpi("Journal streak", journalStreak(S.trades, S.data.daily, today), "weekdays in a row")));
    const ins = insights(p, S.settings);
    host.append(h("div", { class: "card", style: { marginTop: "14px" } }, h("h2", {}, "Three things to look at"), h("div", { class: "sub" }, "Worked out from the numbers above, nothing invented."),
      ins.length ? h("ol", { class: "note-list num" }, ins.map(x => h("li", {}, x))) : h("p", { class: "mut" }, "Not enough data in this period.")));
    host.append(h("div", { style: { marginTop: "14px" } }, h("h2", { style: { margin: "0 0 8px" } }, "Trades"), table([
      { h: "Date", cell: t => t.date }, { h: "Dir", cell: t => t.dir }, { h: "Session", cell: t => t.sess || "" }, { h: "Setup", cell: t => t.setup || "" }, { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, money(t.net, true)) },
      { h: "R", cls: "r", cell: t => t.R != null ? rfmt(t.R) : "" }, { h: "Plan", cell: t => t.followedPlan || "" }, { h: "Mistakes", wrap: true, cell: t => (t.mistakes || []).join(", ") }], p.T, { stack: true, emptyTitle: "No closed trades in this period" })));
  },
};
