import { S } from "./state.js";
import { h, clear, openModal, toast, buildForm, table, money, rfmt, tone, pill, resultPill, kpi } from "./ui.js";
import { LISTS as L } from "./lib.js";
import { saveDoc, rawById, mergeForm } from "./data.js";
import { shotsBlock } from "./shots.js";
import { openTradeDetail } from "./v-journal.js";

const f = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const FIELDS = [
  { title: "", fields: [f("followedPlan", "Did you follow your plan?", "select", { options: L.yesno, hint: "Yes only if every rule was followed" }), f("emoAfter", "How did you feel after?", "select", { options: L.emotion }),
    f("mistakes", "What went wrong (tags)", "tags", { options: L.mistake.filter(x => x && x !== "None"), wide: true }),
    f("lessons", "What happened and what did you learn?", "textarea"), f("improve", "What will you do differently next time?", "textarea")] }];

export function openReview(t, onDone) {
  const ex = rawById("trades", t.id); if (!ex) return;
  const form = buildForm(FIELDS, ex), shots = shotsBlock(t.id);
  form.el.append(h("div", { class: "fsec" }, h("div", { class: "fgrid" }, shots.el)));
  const save = async (mark) => {
    const v = form.get(); if (mark) v.reviewed = "Yes";
    const ok = await saveDoc("trades", t.id, mergeForm(ex, FIELDS.flatMap(s => s.fields.map(x => x.key)).concat(["reviewed"]), { ...v, ...(mark ? {} : (ex.reviewed ? { reviewed: ex.reviewed } : {})) }));
    if (ok) { await shots.save(t.id); toast(mark ? "Marked as reviewed" : "Saved", "good"); m.close(); onDone && onDone(); }
  };
  const sum = h("div", { class: "chips-row" }, resultPill(t.result), pill(t.dir || "", t.dir === "Buy" ? "info" : "warn"), t.sess ? pill(t.sess, "mut") : null, h("span", { class: tone(t.net) }, t.net != null ? money(t.net, true) : ""), t.R != null ? h("span", { class: "mut" }, rfmt(t.R)) : null);
  const m = openModal({ title: `Review: ${t.date}`, narrow: true, body: h("div", {}, sum, form.el),
    footer: [h("button", { class: "btn", onclick: () => save(false) }, "Save draft"), h("button", { class: "btn gold", onclick: () => save(true) }, "Save and mark reviewed")] });
}

export const reviewView = {
  title: "Review queue",
  sub: () => "A trade is only finished once you have looked at it. Newest first.",
  render(root) {
    const C = [...S.trades].filter(t => t.status === "Closed").reverse(), todo = C.filter(t => t.reviewed !== "Yes"), done = C.length - todo.length;
    root.append(h("div", { class: "grid g3" }, kpi("Waiting for review", todo.length, "closed trades", todo.length ? "warn" : "pos"), kpi("Reviewed", done, `of ${C.length} closed`), kpi("Review rate", C.length ? Math.round(done / C.length * 100) + "%" : "n/a", "reviewed / closed")));
    const host = h("div", { style: { marginTop: "14px" } });
    root.append(host);
    host.append(h("h2", { style: { margin: "0 0 8px" } }, "To review"), table([
      { h: "Date", cell: t => t.date }, { h: "Dir", cell: t => t.dir }, { h: "Session", cell: t => t.sess || "" }, { h: "Setup", cell: t => t.setup || h("span", { class: "mut" }, "-") },
      { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, money(t.net, true)) }, { h: "R", cls: "r", cell: t => t.R != null ? rfmt(t.R) : "" }, { h: "Result", cell: t => resultPill(t.result) },
      { h: "", cell: t => h("div", { class: "row-actions" }, S.canWrite ? h("button", { class: "btn sm gold", onclick: e => { e.stopPropagation(); openReview(t); } }, "Review") : null, h("button", { class: "btn sm ghost", onclick: e => { e.stopPropagation(); openTradeDetail(t); } }, "Open")) }],
      todo, { stack: true, emptyTitle: "Everything is reviewed", emptyText: "New closed trades will appear here." }));
    if (done) host.append(h("details", { class: "fsec fold", style: { marginTop: "16px" } }, h("summary", {}, "Reviewed trades", h("span", { class: "mut" }, ` ${done}`)),
      table([{ h: "Date", cell: t => t.date }, { h: "Dir", cell: t => t.dir }, { h: "Plan", cell: t => t.followedPlan === "Yes" ? pill("Followed", "good") : t.followedPlan === "No" ? pill("Broken", "bad") : "" },
        { h: "Mistakes", wrap: true, cell: t => (t.mistakes || []).join(", ") }, { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, money(t.net, true)) }, { h: "Result", cell: t => resultPill(t.result) }],
        C.filter(t => t.reviewed === "Yes"), { stack: true, onRow: t => openReview(t) })));
  },
};
