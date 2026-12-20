import { S } from "./state.js";
import { h, clear, buildForm, readValue, toast, confirmBox, openModal, pill } from "./ui.js";
import { LISTS, DEFAULTS, mergeSettings } from "./lib.js";
import { saveSettings, saveDoc } from "./data.js";
import { COLS } from "./state.js";
import { SCHEMAS, tradeSections } from "./schemas.js";

const f = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const YN = ["Yes", "No"];
const SECTIONS = [
  { title: "Account", fields: [f("broker", "Broker", "text"), f("accType", "Account type", "text"), f("instrument", "Instrument label", "text", { hint: "As the platform shows it" }), f("currency", "Account currency", "text"),
    f("startBal", "Starting balance", "number", { hint: "Needed for equity and drawdown %" })] },
  { title: "Contract specification (verify against your broker)", fields: [f("contract", "Contract size (units per lot)", "number", { hint: "XM Standard GOLD is commonly 100 oz" }), f("tickSize", "Tick size", "number"), f("tickValue", "Tick value", "number"),
    f("conv", "Quote to account currency rate", "number", { hint: "1 when quote currency is your account currency" }), f("minLot", "Minimum lot", "number"), f("lotStep", "Lot step", "number"), f("maxLot", "Maximum lot", "number")] },
  { title: "Risk rules", fields: [f("riskPct", "Risk per trade (%)", "number"), f("dailyLossPct", "Daily loss limit (%)", "number"), f("maxConsec", "Max consecutive losses", "number", { step: "1" }), f("beR", "Breakeven threshold (R)", "number", { hint: "|R| at or below this counts as BE" })] },
  { title: "Statistics", fields: [f("minSample", "Minimum sample", "number", { step: "1", hint: "Below this: INSUFFICIENT SAMPLE" }), f("validSample", "Sample for a candidate-edge call", "number", { step: "1" }), f("roll", "Rolling window (trades)", "number", { step: "1" })] },
  { title: "Time (verify)", fields: [f("stdOff", "Server UTC offset, winter", "number"), f("dstOff", "Server UTC offset, summer", "number"), f("useDst", "Apply summer time switch", "select", { options: YN, hint: "XM: last Sunday of March to last Sunday of October" }), f("istOff", "Your time zone offset (IST = 5.5)", "number")] },
  { title: "Costs", fields: [f("deductSS", "Deduct spread and slippage from net P&L", "select", { options: YN, hint: "Normally No: fill prices already include them" })] },
];
const toForm = s => ({ ...s, useDst: s.useDst ? "Yes" : "No", deductSS: s.deductSS ? "Yes" : "No" });
const today = () => new Date().toISOString().slice(0, 10);

async function saveFile(filename, data) {
  let dl = null; try { dl = window.claude ? await window.claude.use("downloads") : null; } catch { }
  if (!dl) { toast("Downloads are not available in this view. Open the page inside Claude.", "bad"); return; }
  try { const r = await dl.save({ filename, data }); toast(r.status === "saved" ? "File saved" : "Sent", "good"); } catch (e) { if (e.code !== "declined") toast("Could not save the file (" + (e.code || "error") + ").", "bad"); }
}
function exportXlsx() {
  if (!window.XLSX) { toast("Excel library could not load. Check the connection.", "bad"); return; }
  const X = window.XLSX, wb = X.utils.book_new();
  const lab = {}; tradeSections([]).forEach(s => s.fields.forEach(fl => lab[fl.key] = fl.label));
  const ts = new Date; const iso = ms => ms == null ? "" : new Date(ms).toISOString().replace("T", " ").slice(0, 19);
  const rows = S.trades.map(t => {
    const o = { "Broker date": t.date, "Entry time (broker)": t.entryTime, "Exit time (broker)": t.exitTime, "Entry (IST)": iso(t.istEntry), "Exit (IST)": iso(t.istExit), "Session": t.sess, "Status": t.status, "Result": t.result, "Net P&L": t.net, "R-multiple": t.R, "Planned risk": t.risk, "Planned RR": t.rr, "Equity after": t.equity, "Drawdown": t.dd, "Holding (s)": t.hold, "Empty fields": t.missing.join("; "), "Checks": t.warnings.join("; ") };
    for (const [k, l] of Object.entries(lab)) if (!["date", "entryTime", "exitTime", "session"].includes(k) && t[k] !== undefined) o[l] = Array.isArray(t[k]) ? t[k].join("; ") : t[k];
    return o;
  });
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(rows.length ? rows : [{}]), "Trades");
  const names = { daily: "Daily notes", news: "News", hypotheses: "Hypotheses", events: "Research events", backtests: "Backtests", setups: "Setups", goals: "Goals" };
  for (const [k, nm] of Object.entries(names)) {
    const l = {}; SCHEMAS[k].sections.forEach(s => s.fields.forEach(fl => l[fl.key] = fl.label));
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(S.data[k].length ? S.data[k].map(r => Object.fromEntries(Object.entries(r).filter(([key]) => key !== "id").map(([key, v]) => [l[key] || key, v]))) : [{}]), nm);
  }
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(Object.entries(S.settings).filter(([k]) => k !== "sessions").map(([k, v]) => ({ Setting: k, Value: String(v ?? "") }))), "Settings");
  const buf = X.write(wb, { bookType: "xlsx", type: "array" });
  saveFile(`Project_ORBIT_export_${today()}.xlsx`, buf);
}
function exportJson() {
  const data = { app: "ORBIT", version: 1, exportedAt: new Date().toISOString(), settings: S.rawSettings || {}, collections: Object.fromEntries(COLS.map(c => [c, S.data[c]])) };
  saveFile(`Project_ORBIT_backup_${today()}.json`, JSON.stringify(data, null, 1));
}
function restoreJson(file) {
  const rd = new FileReader();
  rd.onload = () => {
    let d; try { d = JSON.parse(rd.result); } catch { toast("That file is not valid JSON.", "bad"); return; }
    if (!d || d.app !== "ORBIT" || !d.collections) { toast("This is not an ORBIT backup file.", "bad"); return; }
    const total = COLS.reduce((a, c) => a + (d.collections[c] || []).length, 0);
    confirmBox("Restore backup?", `This writes ${total} records into the database. Records with the same id are replaced; nothing else is deleted.`, "Restore", async () => {
      let n = 0;
      for (const c of COLS) for (const r of (d.collections[c] || [])) { const { id, ...rest } = r; if (!id) continue; if (await saveDoc(c, id, rest)) n++; }
      if (d.settings && Object.keys(d.settings).length) await saveSettings(d.settings);
      toast(`${n} records restored`, "good");
    });
  };
  rd.readAsText(file);
}

export const view = {
  title: "Settings and export",
  sub: () => "Everything the calculations depend on. Fields marked verify are starter values: check them against your broker.",
  render(root) {
    const cfg = S.settings, form = buildForm(SECTIONS, toForm(cfg));
    const sessHost = h("div"); let sess = cfg.sessions.map(x => ({ ...x }));
    const drawSess = () => {
      clear(sessHost);
      sess.forEach((s, i) => sessHost.append(h("div", { class: "fgrid", style: { marginBottom: "8px", gridTemplateColumns: "1.4fr 1fr 1fr auto", alignItems: "end" } },
        h("div", { class: "field" }, h("label", {}, "Name"), h("input", { value: s.name, "aria-label": "Session name", oninput: e => { s.name = e.target.value; } })),
        h("div", { class: "field" }, h("label", {}, "From (UTC hour)"), h("input", { type: "number", step: "0.25", value: s.from, "aria-label": "From UTC hour", oninput: e => { s.from = Number(e.target.value); } })),
        h("div", { class: "field" }, h("label", {}, "To (UTC hour)"), h("input", { type: "number", step: "0.25", value: s.to, "aria-label": "To UTC hour", oninput: e => { s.to = Number(e.target.value); } })),
        h("button", { class: "btn sm danger", onclick: () => { sess.splice(i, 1); drawSess(); } }, "Remove"))));
    };
    drawSess();
    const save = async () => {
      const v = form.get(), o = { ...(S.rawSettings || {}) };
      for (const fl of SECTIONS.flatMap(s => s.fields)) {
        const x = v[fl.key];
        if (fl.key === "useDst" || fl.key === "deductSS") o[fl.key] = x === "Yes";
        else if (x === undefined) delete o[fl.key]; else o[fl.key] = x;
      }
      for (const k of ["contract", "tickSize", "conv", "minLot", "lotStep", "maxLot", "istOff"]) if (o[k] == null || o[k] <= 0 && k !== "istOff") { toast(`${k} needs a positive number.`, "bad"); return; }
      o.checklist = ckHost.querySelector("textarea").value.split("\n").map(x => x.trim()).filter(Boolean);
      o.sessions = sess.filter(s => s.name && Number.isFinite(s.from) && Number.isFinite(s.to));
      if (await saveSettings(o)) toast("Settings saved", "good");
    };
    const ckHost = h("div", { class: "fsec" }, h("h3", {}, "Pre-trade checklist"), h("p", { class: "mut", style: { margin: "0 0 8px", fontSize: "12.5px" } }, "One item per line. Shown on the Pre-trade page."), h("textarea", { id: "ck", rows: 7, "aria-label": "Checklist items" }));
    ckHost.querySelector("textarea").value = cfg.checklist.join("\n");
    const dis = !S.canWrite;
    root.append(h("div", { class: "grid g2" },
      h("div", { class: "card" }, form.el, ckHost, h("div", { class: "fsec" }, h("h3", {}, "Trading sessions (UTC hours)"), h("p", { class: "mut", style: { margin: "0 0 10px", fontSize: "12.5px" } }, "Starter windows, edit to your definition. Used when a trade has no session set. Hours outside every window show as Off-hours. Server time minus its UTC offset gives UTC."), sessHost,
        h("button", { class: "btn sm", onclick: () => { sess.push({ name: "", from: 0, to: 1 }); drawSess(); } }, "Add session")),
        h("div", { style: { marginTop: "16px" } }, h("button", { class: "btn gold", disabled: dis ? "" : null, onclick: save }, "Save settings"), dis ? h("span", { class: "mut", style: { marginLeft: "10px" } }, "View-only access") : null)),
      h("div", { style: { display: "flex", flexDirection: "column", gap: "14px" } },
        h("div", { class: "card" }, h("h2", {}, "Export and backup"), h("p", { class: "mut", style: { fontSize: "12.5px" } }, "" + (window.__ORBIT_CLOUD ? "Your data is saved in your signed-in account and shows on every device you sign in on. A backup file is still a good safety copy." : "Your data is saved only in this browser on this device. Download a backup regularly: clearing browser data deletes it.") + ""),
          h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" } }, h("button", { class: "btn gold", onclick: exportXlsx }, "Download Excel (.xlsx)"), h("button", { class: "btn", onclick: exportJson }, "Download full backup (.json)")),
          S.canWrite ? h("div", { class: "field", style: { marginTop: "14px" } }, h("label", { for: "restore" }, "Restore from a backup file"), h("input", { id: "restore", type: "file", accept: "application/json,.json", onchange: e => e.target.files[0] && restoreJson(e.target.files[0]) })) : null),
        h("div", { class: "card" }, h("h2", {}, "Sharing with a mentor or partner"), h("p", { style: { fontSize: "13px" } }, "" + (window.__ORBIT_CLOUD ? "Your data is private to your login. To show a mentor, send the Excel export or print a Report." : "This version keeps data on your device, so it cannot be shared live. To show a mentor, send the Excel export or print a Report.") + ""),
          h("p", { class: "mut", style: { fontSize: "12.5px" } }, S.canWrite ? "You can edit data in this view." : "This view is read-only.")),
        h("div", { class: "card" }, h("h2", {}, "About the numbers"), h("ul", { style: { margin: "6px 0 0", paddingLeft: "18px", fontSize: "13px" } },
          h("li", {}, "Net P&L = platform profit minus commission and swap. Spread and slippage are only deducted if you switch that on."),
          h("li", {}, "R-multiple = net P&L divided by planned risk from entry, stop and lots."),
          h("li", {}, "95% low estimates are Wilson (win rate) and mean minus 1.96 standard errors (expectancy)."),
          h("li", {}, "Candidate edge needs at least the sample size above and a positive expectancy lower bound. It is never a promise.")))))); 
  },
};
