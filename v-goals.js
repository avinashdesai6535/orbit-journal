import { S } from "./state.js";
import { h, clear, openModal, toast, confirmBox, makeField, readValue, pill } from "./ui.js";
import { saveDoc, removeDoc, rawById } from "./data.js";
import { periodSummary, rangeOf, istToday, GOAL_METRICS, goalProgress, journalStreak } from "./insights.js";

const METRIC_LABELS = Object.fromEntries(Object.entries(GOAL_METRICS).map(([k, v]) => [v.label, k]));
const SUGGEST = [
  { name: "Follow my plan on most trades", metric: "planPct", target: 80, period: "week" }, { name: "Review every trade", metric: "reviewedPct", target: 100, period: "week" },
  { name: "Keep trades per day small", metric: "maxPerDay", target: 3, period: "week" }, { name: "Write a plan or review on trading days", metric: "dailyDays", target: 3, period: "week" }];

function openGoal(g) {
  const ex = g ? rawById("goals", g.id) : null;
  const defs = [{ key: "name", label: "Goal", type: "text", wide: true }, { key: "metricLabel", label: "Measure", type: "select", options: Object.keys(METRIC_LABELS) }, { key: "target", label: "Target", type: "number" }, { key: "period", label: "Period", type: "select", options: ["week", "month"] }];
  const init = ex ? { ...ex, metricLabel: GOAL_METRICS[ex.metric]?.label } : { period: "week" };
  const fields = defs.map(d => makeField(d, init[d.key]));
  const read = () => { const v = {}; fields.forEach(f => { const c = f.querySelector("[data-key]"); v[c.dataset.key] = readValue(c); }); return v; };
  const save = async () => {
    const v = read(); if (!v.name || !v.metricLabel || v.target == null) { toast("Name, measure and target are needed.", "bad"); return; }
    const id = ex ? ex.id : "g" + Date.now().toString(36);
    if (await saveDoc("goals", id, { name: v.name, metric: METRIC_LABELS[v.metricLabel], target: v.target, period: v.period || "week" })) { toast("Goal saved", "good"); m.close(); }
  };
  const foot = [h("button", { class: "btn", onclick: () => m.close() }, "Cancel")];
  if (ex) foot.unshift(h("button", { class: "btn danger", onclick: () => confirmBox("Delete this goal?", "Only the goal is removed, not your trades.", "Delete", async () => { if (await removeDoc("goals", ex.id)) { m.close(); toast("Goal deleted"); } }) }, "Delete"));
  foot.push(h("button", { class: "btn gold", onclick: save }, "Save"));
  const m = openModal({ title: ex ? "Edit goal" : "New goal", narrow: true, body: h("div", { class: "fgrid" }, fields), footer: foot });
}

export const goalsView = {
  title: "Goals",
  sub: () => "Goals about what you do, not what the market pays. Progress is counted from your own journal.",
  render(root) {
    const today = istToday(S.settings.istOff), goals = S.data.goals;
    root.append(h("div", { class: "toolbar" }, S.canWrite ? h("button", { class: "btn gold", onclick: () => openGoal(null) }, "Add goal") : null,
      S.canWrite && !goals.length ? h("button", { class: "btn", onclick: async () => { for (const g of SUGGEST) await saveDoc("goals", "g" + Math.random().toString(36).slice(2, 8), g); toast("Suggested goals added. Edit the targets to suit you.", "good"); } }, "Start with 4 suggested goals") : null,
      h("span", { class: "mut" }, `Journal streak: ${journalStreak(S.trades, S.data.daily, today)} weekday${journalStreak(S.trades, S.data.daily, today) === 1 ? "" : "s"}`)));
    if (!goals.length) { root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "No goals yet"), "Pick a few habits to hold yourself to."))); return; }
    const grid = h("div", { class: "grid g2" });
    goals.forEach(g => {
      const [from, to] = rangeOf(g.period === "month" ? "month" : "week", today), p = goalProgress(g, periodSummary(S.trades, S.data.daily, from, to, S.settings));
      if (!p) return;
      const shown = p.cur == null ? "no data yet" : (Number.isInteger(p.cur) ? p.cur : p.cur.toFixed(1)) + (p.unit ? " " + p.unit : "");
      const ratio = p.cur == null ? 0 : p.cmp === ">=" ? Math.min(1, p.cur / (p.tgt || 1)) : p.cur <= p.tgt ? 1 : Math.max(0, 1 - (p.cur - p.tgt) / (p.tgt || 1));
      grid.append(h("div", { class: "card goal", onclick: () => S.canWrite && openGoal(g), tabindex: S.canWrite ? "0" : null },
        h("div", { style: { display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "start" } }, h("b", {}, g.name), p.met == null ? pill("No data", "mut") : p.met ? pill("On track", "good") : pill("Off track", "bad")),
        h("div", { class: "mut", style: { fontSize: "12.5px", margin: "4px 0 10px" } }, `${p.label}: aim for ${p.cmp === ">=" ? "at least" : "at most"} ${p.tgt}${p.unit ? " " + p.unit : ""} this ${g.period === "month" ? "month" : "week"} (${from} to ${to})`),
        h("div", { class: "bar" }, h("i", { style: { width: Math.round(ratio * 100) + "%", background: p.met === false ? "var(--bad)" : "var(--good)" } })), h("div", { class: "goal-v" }, shown)));
    });
    root.append(grid);
  },
};
