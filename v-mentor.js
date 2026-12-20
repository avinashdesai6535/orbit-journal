import { S } from "./state.js";
import { h, table, kpi, money, pct, num, rfmt, tone, pill, resultPill } from "./ui.js";
import { chartBox, baseOpts, css } from "./v-dashboard.js";
import { planStats, mistakeStats } from "./insights.js";

const gt = (rows, first) => table([{ h: first, cell: r => r.key ?? r.tag }, { h: "Trades", cls: "r", cell: r => r.n }, { h: "Win rate", cls: "r", cell: r => r.winRate == null ? "" : pct(r.winRate, 0) }, { h: "Avg R", cls: "r", cell: r => r.avgR == null ? "" : rfmt(r.avgR) }, { h: "Net", cls: "r", cell: r => h("span", { class: tone(r.net) }, money(r.net, true)) }], rows, { stack: true });
export const mentorView = {
  title: "Mentor view",
  sub: () => "A clean, read-only summary: results, discipline and mistakes. No private notes, emotions or screenshots.",
  render(root) {
    const s = S.stats, st = s.status, T = S.trades.filter(t => t.status === "Closed"), cfg = S.settings;
    if (!T.length) { root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "No closed trades yet")))); return; }
    const adh = T.filter(t => t.followedPlan === "Yes" || t.followedPlan === "No"), rev = T.filter(t => t.reviewed === "Yes").length;
    root.append(h("div", { class: "banner info no-print" }, h("b", {}, "How to share."), h("span", {}, "This version keeps data on your device. To show a mentor, use Print or save as PDF on this page, or send the Excel export from Settings.")),
      h("div", { class: "banner " + (st.tone === "good" ? "info" : "warn") }, h("b", {}, st.label), h("span", {}, `${st.note}. This tag only describes how much data there is. It never says the method works.`)),
      h("div", { class: "grid g6" }, kpi("Closed trades", s.n), kpi("Net P&L", money(s.net, true), "", s.net > 0 ? "pos" : "neg"), kpi("Win rate", pct(s.winRate, 0), `95% low ${pct(s.winLB, 0)}`), kpi("Avg R", s.avgR == null ? "n/a" : rfmt(s.avgR), "per trade"),
        kpi("Max drawdown", money(s.maxDD), pct(s.maxDDpct, 1) + " of peak"), kpi("Plan followed", adh.length ? pct(adh.filter(t => t.followedPlan === "Yes").length / adh.length, 0) : "n/a", `${adh.length} of ${T.length} answered`)),
      h("div", { class: "grid g2", style: { marginTop: "14px" } }, chartBox("Equity curve", "After each closed trade", ctx => new Chart(ctx, { type: "line", data: { labels: ["Start", ...T.map((_, i) => "#" + (i + 1))], datasets: [{ data: [cfg.startBal ?? 0, ...T.map(t => +t.equity.toFixed(2))], borderColor: css("--gold"), backgroundColor: "rgba(216,174,69,.12)", fill: true, tension: .25, pointRadius: 3 }] }, options: baseOpts() })),
        h("div", { class: "card" }, h("h2", {}, "Discipline"), h("div", { class: "sub" }, `${rev} of ${T.length} trades reviewed`), gt(planStats(T), "Plan"), h("h3", { style: { margin: "14px 0 6px" } }, "Mistakes"), mistakeStats(T).length ? gt(mistakeStats(T), "Mistake") : h("p", { class: "mut" }, "No mistakes tagged yet."))),
      h("div", { style: { marginTop: "14px" } }, h("h2", { style: { margin: "0 0 8px" } }, "All trades"), table([
        { h: "Date", cell: t => t.date }, { h: "Dir", cell: t => t.dir }, { h: "Session", cell: t => t.sess || "" }, { h: "Setup", cell: t => t.setup || "" }, { h: "Entry", cls: "r", cell: t => t.entry }, { h: "Exit", cls: "r", cell: t => t.exit },
        { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, money(t.net, true)) }, { h: "R", cls: "r", cell: t => t.R != null ? rfmt(t.R) : "" }, { h: "Plan", cell: t => t.followedPlan === "Yes" ? pill("Yes", "good") : t.followedPlan === "No" ? pill("No", "bad") : "" },
        { h: "Mistakes", wrap: true, cell: t => (t.mistakes || []).join(", ") }, { h: "Result", cell: t => resultPill(t.result) }], [...T].reverse(), { stack: true })));
  },
};
