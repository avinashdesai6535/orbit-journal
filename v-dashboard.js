import { S } from "./state.js";
import { h, clear, kpi, money, pct, num, rfmt, tone, pill, resultPill, table } from "./ui.js";
import { durLabel, dailyNet, wilsonLB } from "./lib.js";
import { openTradeForm, openTradeDetail } from "./v-journal.js";
import { journalStreak, istToday } from "./insights.js";

let charts = [];
let cal = null;
export function destroy() { charts.forEach(c => { try { c.destroy(); } catch { } }); charts = []; }
export const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export function chartBox(title, sub, build, small) {
  const canvas = h("canvas", { role: "img", "aria-label": title });
  const box = h("div", { class: "card" }, h("h2", {}, title), h("div", { class: "sub" }, sub || ""), h("div", { class: "chart-box" + (small ? " sm" : "") }, canvas));
  queueMicrotask(() => {
    if (!window.Chart) { box.querySelector(".chart-box").replaceChildren(h("div", { class: "empty" }, "Charts could not load. Check the connection and reopen the page.")); return; }
    try { const c = build(canvas.getContext("2d")); if (c) charts.push(c); } catch (e) { console.error(e); }
  });
  return box;
}
export function baseOpts(extra = {}) {
  const muted = css("--muted"), grid = "rgba(143,163,184,.12)";
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    plugins: { legend: { display: false }, tooltip: { backgroundColor: "#152840", borderColor: "#2c4766", borderWidth: 1, titleColor: "#e8eef5", bodyColor: "#e8eef5", padding: 10, ...(extra.tooltip || {}) } },
    scales: { x: { grid: { display: false }, ticks: { color: muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } }, y: { grid: { color: grid }, ticks: { color: muted }, ...(extra.y || {}) } },
  };
}
export const barColors = vals => vals.map(v => v >= 0 ? css("--good") : css("--bad"));
function netBar(title, sub, groups, order) {
  let g = [...groups]; if (order) g = order.map(k => g.find(x => x.key === k)).filter(Boolean);
  return chartBox(title, sub, ctx => {
    if (!g.length) return null;
    const vals = g.map(x => +x.net.toFixed(2));
    return new Chart(ctx, { type: "bar", data: { labels: g.map(x => x.key), datasets: [{ data: vals, backgroundColor: barColors(vals), borderWidth: 0, borderRadius: 4, maxBarThickness: 46 }] },
      options: { ...baseOpts({ tooltip: { callbacks: { afterLabel: i => `${g[i.dataIndex].n} trades, win ${pct(g[i.dataIndex].winRate, 0)}` } } }) } });
  }, true);
}

export const view = {
  title: "Dashboard",
  sub: () => `${S.settings.instrument} on ${S.settings.broker} ${S.settings.accType}. Every number is calculated live from the Journal.`,
  render(root) {
    destroy();
    const s = S.stats, st = s.status, cur = S.settings;
    if (!s.n) {
      root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "No closed trades yet"), "Add a trade or import platform screenshots and this page fills in.")));
      return;
    }
    if (s.n < cur.minSample) root.append(h("div", { class: "banner warn" }, h("b", {}, "Small sample."), h("span", {}, `Only ${s.n} closed trades. Below ${cur.minSample}, win rate, profit factor and expectancy are not reliable. Read them as observations, not proof.`)));
    if (cur.startBal == null) root.append(h("div", { class: "banner info" }, h("b", {}, "No starting balance."), h("span", {}, "Set it in Settings so equity and drawdown % are right.")));
    const unrev = S.trades.filter(t => t.status === "Closed" && t.reviewed !== "Yes").length;
    if (unrev) root.append(h("div", { class: "banner info" }, h("b", {}, `${unrev} trade${unrev > 1 ? "s" : ""} waiting for review.`), h("a", { href: "#review" }, "Open review queue")));
    if (s.missingRows) root.append(h("div", { class: "banner info" }, h("b", {}, `${s.missingRows} of ${S.trades.length} trades`), h("span", {}, "have empty fields (setup, plan followed or initial SL). Session stats use your session hours; setup stats need the setup name. "), h("a", { href: "#journal" }, "Open journal")));

    const tile = (...a) => kpi(...a);
    const k = h("div", { class: "grid g6" },
      tile("Total trades", s.n, `${s.open} open, ${s.incomplete} incomplete`),
      tile("Winning", s.wins, `${pct(s.wins / s.n, 0)} of trades`, "pos"),
      tile("Losing", s.losses, `${pct(s.losses / s.n, 0)} of trades`, s.losses ? "neg" : ""),
      tile("Breakeven", s.be, "within BE threshold"),
      tile("Win rate", pct(s.winRate), `95% low estimate ${pct(s.winLB, 0)}`),
      tile("Net P&L", money(s.net, true), "after costs", tone(s.net)),
      tile("Gross profit", money(s.gp), "", "pos"), tile("Gross loss", money(s.gl), "", s.gl ? "neg" : ""),
      tile("Profit factor", s.pf == null ? "n/a" : num(s.pf), s.pf == null ? "no losing trades" : "profit / loss", s.pf != null ? (s.pf >= 1 ? "pos" : "neg") : ""),
      tile("Avg planned RR", s.avgRR == null ? "n/a" : num(s.avgRR), s.avgR != null ? `realized avg ${rfmt(s.avgR)}` : "needs SL and TP"),
      tile("Average win", money(s.avgWin), "", "pos"), tile("Average loss", money(s.avgLoss), "", "neg"),
      tile("Expectancy (R)", s.expR == null ? "n/a" : rfmt(s.expR), s.expLB == null ? `${s.nR} trades with R` : `95% low estimate ${rfmt(s.expLB)}`, tone(s.expR)),
      tile("Max drawdown", money(s.maxDD), s.maxDDpct ? `${pct(s.maxDDpct)} of peak equity` : "", s.maxDD ? "neg" : ""),
      tile("Max win streak", s.maxW, `current ${s.curW}`), tile("Max loss streak", s.maxL, `current ${s.curL}`, s.maxL >= cur.maxConsec ? "neg" : ""),
      tile("Journal streak", journalStreak(S.trades, S.data.daily, istToday(cur.istOff)), "weekdays in a row"), tile("Avg holding time", s.avgHold == null ? "n/a" : durLabel(s.avgHold)),
      tile("Plan adherence", s.adherence == null ? "n/a" : pct(s.adherence, 0), s.adherenceN ? `${s.adherenceN} trades flagged` : "fill 'Followed plan'"),
      tile("Avg risk per trade", s.avgRiskPct == null ? "n/a" : pct(s.avgRiskPct), `your limit ${cur.riskPct}% of equity`, s.avgRiskPct != null && s.avgRiskPct * 100 > cur.riskPct ? "neg" : ""),
      tile("Best session", s.bestSession ? s.bestSession.key : "n/a", s.bestSession ? `${money(s.bestSession.net, true)} in ${s.bestSession.n}` : ""),
      tile("Worst session", s.worstSession ? s.worstSession.key : "n/a", s.worstSession ? `${money(s.worstSession.net, true)} in ${s.worstSession.n}` : ""),
      tile("Best setup", s.bestSetup ? s.bestSetup.key : "n/a", s.bestSetup ? `${money(s.bestSetup.net, true)} in ${s.bestSetup.n}` : "name setups to see"),
      tile("Current equity", money(s.equity), `start ${s.start ? money(s.start) : "not set"}`, tone(s.equity - s.start)));
    root.append(h("div", { class: "card", style: { marginBottom: "14px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" } },
      h("b", {}, "Evidence status"), pill(st.label, st.tone), h("span", { class: "mut" }, `${st.note}. This label never says profitable: it only says how much data stands behind the numbers.`)), k);

    const T = s.closed, start = s.start;
    root.append(h("div", { class: "section" }, h("h2", {}, "Performance charts"),
      h("div", { class: "grid g2" },
        chartBox("Equity curve", "Account equity after each closed trade, with running peak", ctx => new Chart(ctx, {
          type: "line", data: { labels: ["Start", ...T.map((t, i) => `#${i + 1}`)], datasets: [
            { label: "Equity", data: [start, ...T.map(t => +t.equity.toFixed(2))], borderColor: css("--gold"), backgroundColor: "rgba(216,174,69,.14)", fill: true, tension: .25, pointRadius: 3, pointBackgroundColor: css("--gold"), borderWidth: 2 },
            { label: "Peak", data: [start, ...T.map(t => +t.peak.toFixed(2))], borderColor: "rgba(143,163,184,.5)", borderDash: [4, 4], pointRadius: 0, borderWidth: 1.2, fill: false }] },
          options: { ...baseOpts({ tooltip: { callbacks: { title: i => i[0].dataIndex ? `Trade #${i[0].dataIndex}  ${T[i[0].dataIndex - 1].date}` : "Start" } } }), plugins: { ...baseOpts().plugins, legend: { display: true, labels: { color: css("--muted"), boxWidth: 10 } } } } })),
        chartBox("Monthly net P&L", "Closed trades by trade month", ctx => {
          const m = s.byMonth; const vals = m.map(x => +x.net.toFixed(2));
          return new Chart(ctx, { type: "bar", data: { labels: m.map(x => x.key), datasets: [{ data: vals, backgroundColor: barColors(vals), borderRadius: 4, maxBarThickness: 56 }] }, options: baseOpts() });
        }),
        chartBox("Rolling win rate", `Last ${cur.roll} closed trades (shorter at the start)`, ctx => {
          const pts = T.map((t, i) => { const w = T.slice(Math.max(0, i + 1 - cur.roll), i + 1); return +(w.filter(x => x.result === "Win").length / w.length * 100).toFixed(1); });
          return new Chart(ctx, { type: "line", data: { labels: T.map((t, i) => `#${i + 1}`), datasets: [{ data: pts, borderColor: css("--info"), pointRadius: 3, tension: .2, borderWidth: 2 }] }, options: baseOpts({ y: { min: 0, max: 100, ticks: { color: css("--muted"), callback: v => v + "%" } } }) });
        }),
        netBar("Net P&L by session", "Session comes from your Settings session hours unless set on the trade", s.bySession, ["Asian", "London", "Overlap", "New York", "Off-hours"]),
        netBar("Net P&L by setup", "Trades with no setup name are grouped separately", s.bySetup),
        netBar("Long vs short", "Buy and Sell trades", s.byDir),
        netBar("Net P&L by weekday", "Broker date of entry", s.byDay, ["Mon", "Tue", "Wed", "Thu", "Fri"]),
        chartBox("R-multiple distribution", "How many trades ended in each 0.5R band", ctx => {
          const rs = T.map(t => t.R).filter(v => v != null); if (!rs.length) return null;
          const lo = Math.floor(Math.min(...rs) * 2) / 2, hi = Math.ceil(Math.max(...rs) * 2) / 2 + .5; const bins = []; for (let b = lo; b < hi; b += .5) bins.push(+b.toFixed(1));
          const cnt = bins.map(b => rs.filter(r => r >= b && r < b + .5).length);
          return new Chart(ctx, { type: "bar", data: { labels: bins.map(b => `${b}R`), datasets: [{ data: cnt, backgroundColor: bins.map(b => b < 0 ? css("--bad") : css("--good")), borderRadius: 3 }] }, options: baseOpts({ y: { ticks: { color: css("--muted"), precision: 0 } } }) });
        }, true))));

    const grpTable = (title, rows, order) => {
      let g = order ? order.map(k => rows.find(r => r.key === k)).filter(Boolean) : rows;
      return h("div", {}, h("h2", { style: { fontSize: "14px", margin: "0 0 8px" } }, title), table([
        { h: "Name", cell: r => r.key }, { h: "Trades", cls: "r", cell: r => r.n }, { h: "Win rate", cls: "r", cell: r => pct(r.winRate, 0) },
        { h: "95% low", cls: "r", cell: r => pct(wilsonLB(r.wins, r.n), 0) }, { h: "Avg R", cls: "r", cell: r => rfmt(r.avgR) },
        { h: "Net", cls: "r " + "", cell: r => h("span", { class: tone(r.net) }, money(r.net, true)) }], g));
    };
    root.append(h("div", { class: "section" }, h("h2", {}, "Breakdowns"),
      h("div", { class: "grid g2" }, grpTable("By session", s.bySession, ["Asian", "London", "Overlap", "New York", "Off-hours"]), grpTable("By setup", s.bySetup))));

    // calendar
    const dn = dailyNet(S.trades), lastDate = T[T.length - 1].date;
    if (!cal) cal = { y: +lastDate.slice(0, 4), m: +lastDate.slice(5, 7) };
    const calHost = h("div", { class: "card" });
    const drawCal = () => {
      clear(calHost);
      const first = new Date(Date.UTC(cal.y, cal.m - 1, 1)), dim = new Date(Date.UTC(cal.y, cal.m, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
      const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const cells = []; let tot = 0, tdays = 0;
      for (let i = 0; i < lead; i++) cells.push(h("div", { class: "day out" }));
      for (let d = 1; d <= dim; d++) {
        const key = `${cal.y}-${String(cal.m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; const v = dn[key];
        if (v != null) { tot += v; tdays++; }
        cells.push(h("div", { class: "day" + (v > 0 ? " w" : v < 0 ? " l" : "") }, h("span", { class: "d" }, d), v != null ? h("span", { class: "p " + tone(v) }, money(v, true)) : null));
      }
      const mname = first.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" });
      const go = n => { cal.m += n; if (cal.m < 1) { cal.m = 12; cal.y--; } if (cal.m > 12) { cal.m = 1; cal.y++; } drawCal(); };
      calHost.append(h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", gap: "8px", flexWrap: "wrap" } },
        h("div", {}, h("h2", {}, "Trading calendar: " + mname), h("div", { class: "sub" }, `${tdays} trading days, net ${money(tot, true)}`)),
        h("div", { style: { display: "flex", gap: "6px" } }, h("button", { class: "btn sm", onclick: () => go(-1), "aria-label": "Previous month" }, "Prev"), h("button", { class: "btn sm", onclick: () => go(1), "aria-label": "Next month" }, "Next"))),
        h("div", { class: "cal" }, names.map(n => h("div", { class: "dow" }, n)), cells));
    };
    drawCal();
    root.append(h("div", { class: "section" }, h("h2", {}, "Calendar"), calHost));

    const recent = [...S.trades].reverse().slice(0, 6);
    root.append(h("div", { class: "section" }, h("h2", {}, "Latest trades"), table([
      { h: "Date", cell: t => t.date }, { h: "IST time", cell: t => t.istEntry ? new Date(t.istEntry).toISOString().slice(11, 16) : "" }, { h: "Dir", cell: t => t.dir },
      { h: "Session", cell: t => t.sess || "" }, { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, money(t.net, true)) }, { h: "R", cls: "r", cell: t => t.R == null ? "" : rfmt(t.R) },
      { h: "Result", cell: t => resultPill(t.result) }], recent, { onRow: t => openTradeDetail(t) })));
  },
};
