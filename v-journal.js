import { S } from "./state.js";
import { h, clear, openModal, toast, confirmBox, buildForm, makeField, readValue, table, money, num, pct, rfmt, tone, pill, resultPill, UI, uid } from "./ui.js";
import { enrich, durLabel, hhmm, brokerOffset, parseDT, N, sessionOf } from "./lib.js";
import { tradeSections } from "./schemas.js";
import { saveDoc, removeDoc, rawById, mergeForm } from "./data.js";
import { shotsBlock } from "./shots.js";
import { parseMt5 } from "./mt5.js";

const ist = ms => ms == null ? "" : new Date(ms).toISOString().slice(11, 16);
const setupNames = () => S.data.setups.map(s => s.name).filter(Boolean);

// ------------------------------------------------------------------ trade form
export function openTradeForm(trade, draft) {
  const existing = trade ? rawById("trades", trade.id) : null;
  const sections = tradeSections(setupNames());
  const keys = sections.flatMap(s => s.fields.map(f => f.key));
  const base = draft || existing || { dir: undefined };
  const preview = h("div", { class: "preview" });
  const draw = vals => {
    const t = enrich([{ ...vals }], S.settings)[0];
    clear(preview);
    const kv = (a, b) => h("div", { class: "kv" }, h("span", {}, a), h("span", {}, b));
    preview.append(h("h3", {}, "Live check"),
      kv("Entry (IST)", t.istEntry ? new Date(t.istEntry).toISOString().replace("T", " ").slice(0, 16) : "-"),
      kv("Exit (IST)", t.istExit ? new Date(t.istExit).toISOString().replace("T", " ").slice(0, 16) : "-"),
      kv("Server offset", t.date ? "UTC" + (t.off >= 0 ? "+" : "") + t.off : "-"),
      kv("Session", t.sess ? t.sess + (t.session ? "" : " (auto)") : "-"),
      kv("Status", t.status), kv("Stop distance", t.points != null ? `${num(t.points, 0)} pts` : "-"),
      kv("Planned risk", t.risk != null ? money(t.risk) : "-"),
      kv("Risk vs equity", t.risk != null && S.stats.equity > 0 ? pct(t.risk / S.stats.equity) : "-"),
      kv("Planned RR", t.rr != null ? num(t.rr) : "-"), kv("Net P&L", t.net != null ? money(t.net, true) : "-"),
      kv("R-multiple", t.R != null ? rfmt(t.R) : "-"), kv("Result", t.result || "-"), kv("Holding", t.hold != null ? durLabel(t.hold) : "-"));
    if (t.warnings.length) preview.append(h("ul", { class: "note-list" }, t.warnings.map(w => h("li", {}, w))));
    if (t.missing.length) preview.append(h("p", { class: "mut", style: { fontSize: "12px", margin: "8px 0 0" } }, "Still empty: " + t.missing.join(", ")));
  };
  const form = buildForm(sections, base, v => { S.draft = v; draw(v); });
  draw(form.get());
  const shots = shotsBlock(existing ? existing.id : null);
  form.el.append(h("div", { class: "fsec" }, h("h3", {}, "Screenshots"), h("div", { class: "fgrid" }, shots.el)));
  const body = h("div", { class: "split" }, form.el, preview);
  const save = async () => {
    const vals = form.get();
    if (!vals.date || !vals.entryTime || !vals.dir || vals.entry == null) { toast("Date, entry time, direction and entry price are required.", "bad"); return; }
    const id = existing ? existing.id : uid("t");
    btn.disabled = true;
    const doc = mergeForm(existing, keys, { ...vals, source: existing?.source || "manual" });
    // A platform profit typed or imported earlier is only valid for the prices it came with.
    if (existing && existing.mt5Profit != null && ["entry", "exit", "lots", "dir"].some(k => existing[k] !== vals[k])) delete doc.mt5Profit;
    const ok = await saveDoc("trades", id, doc);
    if (ok) await shots.save(id);
    btn.disabled = false;
    if (ok) { S.draft = null; m.close(); toast("Trade saved", "good"); }
  };
  const btn = h("button", { class: "btn gold", onclick: save }, existing ? "Save changes" : "Save trade");
  const foot = [h("button", { class: "btn", onclick: () => { S.draft = null; m.close(); } }, "Cancel")];
  if (existing) foot.unshift(h("button", { class: "btn danger", onclick: () => confirmBox("Delete this trade?", "This removes the trade from the journal and every statistic. It cannot be undone. Export first if unsure.", "Delete trade", async () => { if (await removeDoc("trades", existing.id)) { m.close(); toast("Trade deleted"); } }) }, "Delete"));
  foot.push(btn);
  const m = openModal({ title: existing ? "Edit trade " + (trade.date || "") : "New trade", body, footer: foot, onClose: () => { }, });
}

export function openTradeDetail(t) {
  const kv = (a, b) => h("div", { class: "kv" }, h("span", {}, a), h("span", {}, b == null || b === "" ? "-" : b));
  const full = ms => ms ? new Date(ms).toISOString().replace("T", " ").slice(0, 19) : "";
  const shots = shotsBlock(t.id, { editable: false });
  const body = h("div", {},
    h("div", { class: "chips-row" }, resultPill(t.result), pill(t.status, t.status === "Closed" ? "mut" : "warn"), pill(t.dir || "?", t.dir === "Buy" ? "info" : "warn"), t.sess ? pill(t.sess, "mut") : null, t.setup ? pill(t.setup, "mut") : null,
      t.followedPlan ? pill(t.followedPlan === "Yes" ? "Plan followed" : "Plan broken", t.followedPlan === "Yes" ? "good" : "bad") : null, t.reviewed === "Yes" ? pill("Reviewed", "good") : pill("Not reviewed", "warn")),
    Array.isArray(t.mistakes) && t.mistakes.length ? h("div", { class: "chips-row" }, t.mistakes.map(m => pill(m, "bad"))) : null,
    h("div", { class: "grid g3" },
      h("div", {}, kv("Broker date", t.date), kv("Entry (broker)", t.entryTime), kv("Exit (broker)", t.exitTime), kv("Entry (IST)", full(t.istEntry)), kv("Exit (IST)", full(t.istExit)), kv("Holding", t.hold != null ? durLabel(t.hold) : "")),
      h("div", {}, kv("Entry", t.entry), kv("Exit", t.exit), kv("Stop loss", t.sl), kv("Take profit", t.tp), kv("Lots", t.lots), kv("Close reason", t.closeReason)),
      h("div", {}, kv("Net P&L", t.net != null ? money(t.net, true) : ""), kv("Planned risk", t.risk != null ? money(t.risk) : ""), kv("Risk vs equity", t.riskPctEq != null ? pct(t.riskPctEq) : ""), kv("R-multiple", t.R != null ? rfmt(t.R) : ""), kv("Planned RR", t.rr != null ? num(t.rr) : ""), kv("Equity after", t.equity != null ? money(t.equity) : ""))),
    t.warnings.length ? h("div", { class: "banner bad", style: { marginTop: "12px" } }, h("b", {}, "Check"), h("span", {}, t.warnings.join("; "))) : null,
    t.missing.length ? h("div", { class: "banner warn", style: { marginTop: "12px" } }, h("b", {}, "Empty fields"), h("span", {}, t.missing.join(", "))) : null,
    t.lessons ? h("p", { style: { marginTop: "12px" } }, h("b", {}, "Lessons: "), t.lessons) : null,
    t.improve ? h("p", {}, h("b", {}, "Next time: "), t.improve) : null,
    t.note ? h("p", { class: "mut" }, "Note: " + t.note) : null,
    h("div", { class: "fgrid", style: { marginTop: "8px" } }, shots.el));
  const foot = [];
  if (S.canWrite) foot.push(h("button", { class: "btn gold", onclick: () => { m.close(); openTradeForm(t); } }, "Edit trade"));
  const m = openModal({ title: `${t.dir || "Trade"} on ${t.date || ""}`, body, footer: foot });
}

// ------------------------------------------------------------------ journal list
const F = { q: "", res: "All", month: "All" };
export const journalView = {
  title: "Trade journal",
  sub: () => "Every trade, newest first. Click a row for the detail, or edit it. Times are broker time with IST alongside.",
  render(root) {
    const all = [...S.trades].reverse();
    const months = ["All", ...new Set(all.map(t => t.month).filter(Boolean))];
    const chips = ["All", "Win", "Loss", "BE", "Open", "Empty fields", "Warnings"];
    const bar = h("div", { class: "toolbar" }, chips.map(c => h("button", { class: "chip" + (F.res === c ? " on" : ""), onclick: () => { F.res = c; redraw(); } }, c)),
      h("select", { style: { width: "auto" }, "aria-label": "Month", onchange: e => { F.month = e.target.value; redraw(); } }, months.map(m => h("option", { value: m, selected: m === F.month }, m === "All" ? "All months" : m))),
      h("input", { type: "search", placeholder: "Search setup, note, lessons", value: F.q, style: { width: "220px" }, "aria-label": "Search", oninput: e => { F.q = e.target.value; clearTimeout(bar._t); bar._t = setTimeout(redraw, 200); } }));
    const host = h("div");
    const redraw = () => {
      let rows = all.filter(t => F.res === "All" || (F.res === "Open" ? t.status !== "Closed" : F.res === "Empty fields" ? t.missing.length : F.res === "Warnings" ? t.warnings.length : t.result === F.res));
      if (F.month !== "All") rows = rows.filter(t => t.month === F.month);
      if (F.q) { const q = F.q.toLowerCase(); rows = rows.filter(t => [t.setup, t.note, t.lessons, t.dir, t.sess, (t.mistakes || []).join(" ")].join(" ").toLowerCase().includes(q)); }
      clear(host);
      host.append(table([
        { h: "Date", cell: t => t.date }, { hm: true, h: "IST", cell: t => ist(t.istEntry) }, { h: "Dir", cell: t => t.dir }, { h: "Session", cell: t => t.sess ? (t.session ? t.sess : h("span", { class: "mut", title: "Auto from session hours" }, t.sess)) : "" },
        { h: "Setup", cell: t => t.setup || h("span", { class: "mut" }, "-") }, { hm: true, h: "Entry", cls: "r", cell: t => t.entry ?? "" }, { hm: true, h: "SL", cls: "r", cell: t => t.sl ?? "" },
        { hm: true, h: "Exit", cls: "r", cell: t => t.exit ?? "" }, { hm: true, h: "Lots", cls: "r", cell: t => t.lots ?? "" },
        { h: "Net", cls: "r", cell: t => h("span", { class: tone(t.net) }, t.net != null ? money(t.net, true) : "") }, { h: "R", cls: "r", cell: t => t.R != null ? rfmt(t.R) : "" },
        { h: "Result", cell: t => t.result ? resultPill(t.result) : pill(t.status, "warn") },
        { h: "Review", cell: t => t.status !== "Closed" ? "" : t.reviewed === "Yes" ? pill("Done", "good") : pill("To do", "warn") },
        { hm: true, h: "Flags", cell: t => [t.warnings.length ? pill(`${t.warnings.length} check`, "bad") : null, t.missing.length ? pill(`${t.missing.length} empty`, "warn") : null] }],
        rows, { onRow: t => openTradeDetail(t), emptyTitle: all.length ? "No trades match" : "No trades yet", emptyText: all.length ? "Change the filters above." : "Add your first trade or import screenshots." }),
        h("p", { class: "mut", style: { fontSize: "12px", marginTop: "8px" } }, `${rows.length} of ${all.length} trades shown.`));
    };
    root.append(bar, host); redraw();
  },
};

// ------------------------------------------------------------------ screenshot import
const PROMPT = `You are reading ONE trade-detail screenshot from a broker web trading platform (MetaTrader 5 based). Copy the printed values exactly. Reply with only one JSON object of this shape:
{"symbol":"GOLD","direction":"Buy","amount":1,"amountUnit":"Troy Ounce(s)","openPrice":4179.65,"closePrice":4174.70,"closeReason":"Stop Loss","profit":-4.95,"swap":0,"orderId":"78438027","ticket":"74828522","takeProfit":null,"stopLoss":4174.73,"timeOpened":"12/10/26, 16:04:55","timeClosed":"12/10/26, 16:32:48","serverTimeOpened":"12/10/26, 13:34:55","serverTimeClosed":"12/10/26, 14:02:48","unreadable":[]}
Rules: direction is Buy or Sell. Prices and profit are plain numbers with no thousands separators; profit keeps its sign. The "Take Profit/Stop Loss" row prints two values separated by a slash: the left one is take profit, the right one is stop loss, and a dash means none (use null). Dates are DD/MM/YY. Never guess a digit: if any value is blurry or cut off, put its field name in "unreadable" and use null for it. If the image is not a single trade detail, reply {"error":"not a trade detail"}.`;

function parseStamp(s) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2}):(\d{2})/.exec(String(s || ""));
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const p = n => String(n).padStart(2, "0");
  return { date: `${y}-${p(m[2])}-${p(m[1])}`, time: `${p(m[4])}:${m[5]}:${m[6]}` };
}

function candidate(o, file) {
  const cfg = S.settings, flags = [];
  if (!o || o.error) return { file, error: o && o.error ? "Not a single trade detail screenshot." : "Nothing readable." };
  const so = parseStamp(o.serverTimeOpened), sc = parseStamp(o.serverTimeClosed), lo = parseStamp(o.timeOpened);
  if (!so) flags.push("Server open time not readable: enter date and time yourself.");
  const unit = String(o.amountUnit || ""), amt = N(o.amount);
  let lots = null;
  if (amt != null) { if (/lot/i.test(unit)) lots = amt; else if (/ounce|oz/i.test(unit)) lots = Math.round(amt / cfg.contract * 1e6) / 1e6; else { lots = amt; flags.push(`Amount unit "${unit}" not recognised: lots set to ${amt}, check it.`); } }
  if (lots != null && /ounce|oz/i.test(unit)) flags.push(`${amt} oz converted to ${lots} lots using contract size ${cfg.contract}.`);
  const dir = o.direction === "Buy" || o.direction === "Sell" ? o.direction : "";
  const ds = dir === "Buy" ? 1 : dir === "Sell" ? -1 : 0;
  const e = N(o.openPrice), x = N(o.closePrice), prof = N(o.profit);
  let sl = N(o.stopLoss), tp = N(o.takeProfit), slMod;
  if (sl != null && e != null && ds && ((ds === 1 && sl >= e) || (ds === -1 && sl <= e))) { flags.push(`Platform SL ${sl} is on the profit side of entry, so the stop was moved. Initial SL unknown: left empty, SL modified = Yes.`); sl = null; slMod = "Yes"; }
  else if (sl != null) flags.push("SL is the final stop shown on the platform. If you moved it, replace it with your initial SL.");
  else flags.push("No stop loss on the platform: R-multiple cannot be calculated.");
  if (e != null && x != null && prof != null && lots != null && ds) {
    const calc = (x - e) * ds * lots * cfg.contract * cfg.conv;
    if (Math.abs(calc - prof) > Math.max(0.05, Math.abs(prof) * 0.03)) flags.push(`Platform profit ${prof} differs from price maths ${calc.toFixed(2)}.`);
  }
  if (so && lo) {
    const diff = (parseDT(lo.date, lo.time) - parseDT(so.date, so.time)) / 3600e3, expect = cfg.istOff - brokerOffset(so.date, cfg);
    if (Math.abs(diff - expect) > 0.01) flags.push(`Platform times imply server offset UTC${(cfg.istOff - diff) >= 0 ? "+" : ""}${(cfg.istOff - diff)}, Settings say UTC${brokerOffset(so.date, cfg) >= 0 ? "+" : ""}${brokerOffset(so.date, cfg)}. Check Settings.`);
  }
  if (so && sc && so.date !== sc.date) flags.push("Closed on a later day: exit date saved separately.");
  if (o.unreadable && o.unreadable.length) flags.push("Unclear in the image: " + o.unreadable.join(", ") + ". Fill these in.");
  const ticket = o.ticket ? String(o.ticket).replace(/\D/g, "") : "";
  const dupe = ticket && S.data.trades.some(t => String(t.ticket) === ticket);
  const v = { date: so?.date, entryTime: so?.time, exitTime: sc?.time, exitDate: so && sc && so.date !== sc.date ? sc.date : undefined, dir, entry: e, sl, tp, exit: x, lots, mt5Profit: prof, swap: N(o.swap) ?? 0, ticket, orderId: o.orderId ? String(o.orderId).replace(/\D/g, "") : "", closeReason: o.closeReason || "", slMod };
  Object.keys(v).forEach(k => (v[k] === undefined || v[k] === null || v[k] === "" || Number.isNaN(v[k])) && delete v[k]);
  return { file, v, flags, dupe, on: !dupe };
}

export const importView = {
  title: "Import trades",
  sub: () => "Bring trades in from an MT5 report file, or from platform screenshots. You review every trade before anything is saved.",
  render(root) {
    const out = h("div"); let cands = [];
    const status = h("p", { class: "mut" });
    root.append(h("div", { class: "banner info" }, h("b", {}, "How it works"), h("span", {}, "Screenshots are sent to Claude on your own account only when you press Read. Nothing is saved until you press Save selected. The page never guesses: unclear digits are flagged for you to fill.")));
    const input = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", multiple: true, id: "shots", "aria-label": "Choose screenshots" });
    const drop = h("div", { class: "drop" }, h("p", { style: { margin: "0 0 10px" } }, "Drop screenshots here or choose files"), input, h("p", { class: "mut", style: { margin: "10px 0 0", fontSize: "12px" } }, "One trade per screenshot. PNG, JPEG or WebP."));
    ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", e => { input.files = e.dataTransfer.files; });
    const readBtn = h("button", { class: "btn gold", onclick: async () => {
      const files = [...input.files]; if (!files.length) { toast("Choose at least one screenshot.", "bad"); return; }
      let sample = null, lim = null;
      try { sample = window.claude ? await window.claude.use("sample") : null; lim = sample ? await sample.limits() : null; } catch { }
      if (!sample || !lim || !lim.images) { status.textContent = "Screenshot reading is not available in this version. Use the MT5 report file option above, or Add trade to type the trade."; return; }
      readBtn.disabled = true; cands = [];
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Reading ${i + 1} of ${files.length} ...`;
        try { const o = await sample.json(PROMPT, { images: [files[i]], cache: false, modelTier: "default" }); cands.push(candidate(o, files[i])); }
        catch (e) { cands.push({ file: files[i], error: e.code === "not_granted" ? "Permission to use Claude was declined." : e.code === "rate_limited" ? "Rate limit reached. Wait a moment and try the rest again." : "Could not read this image (" + (e.code || "error") + ")." }); if (e.code === "not_granted" || e.code === "rate_limited") break; }
        drawCands();
      }
      status.textContent = ""; readBtn.disabled = false; drawCands();
    } }, "Read screenshots");
    const drawCands = () => {
      clear(out);
      const good = cands.filter(c => c.v);
      cands.forEach((c, idx) => {
        if (c.error) { out.append(h("div", { class: "card", style: { marginTop: "12px" } }, h("b", {}, c.file.name), h("p", { class: "neg", style: { margin: "4px 0 0" } }, c.error))); return; }
        const fields = [["date", "Date (broker)", "date"], ["entryTime", "Entry time", "time"], ["exitTime", "Exit time", "time"], ["dir", "Direction", "select"], ["entry", "Entry", "number"], ["sl", "Initial SL", "number"], ["tp", "TP", "number"], ["exit", "Exit", "number"], ["lots", "Lots", "number"], ["mt5Profit", "Platform profit", "number"], ["ticket", "Ticket", "text"]];
        const ctls = fields.map(([k, l, t]) => makeField({ key: k, label: l, type: t, options: ["Buy", "Sell"] }, c.v[k]));
        c.ctls = ctls;
        const chk = h("input", { type: "checkbox", id: "on" + idx, checked: c.on ? "" : null, onchange: e => { c.on = e.target.checked; } });
        out.append(h("div", { class: "card", style: { marginTop: "12px" } },
          h("div", { style: { display: "flex", gap: "10px", alignItems: "center", marginBottom: "10px", flexWrap: "wrap" } }, chk, h("label", { for: "on" + idx }, h("b", {}, c.file.name)), c.dupe ? pill("Already in journal", "warn") : pill("New", "good")),
          h("div", { class: "fgrid" }, ctls), h("ul", { class: "note-list" }, c.flags.map(f => h("li", {}, f)))));
      });
      if (good.length) {
        const saveBtn = h("button", { class: "btn gold", style: { marginTop: "14px" }, onclick: async () => {
          let n = 0; saveBtn.disabled = true;
          for (const c of cands) {
            if (!c.v || !c.on) continue;
            const v = { ...c.v }; c.ctls.forEach(ctl => { const inp = ctl.querySelector("[data-key]"), val = readValue(inp); if (val === undefined) delete v[inp.dataset.key]; else v[inp.dataset.key] = val; });
            if (!v.date || !v.entryTime || !v.dir || v.entry == null) { toast(`${c.file.name}: date, entry time, direction and entry price are needed.`, "bad"); continue; }
            const id = v.ticket ? "t" + v.ticket : uid("t");
            if (S.data.trades.some(t => t.id === id)) { toast(`Ticket ${v.ticket} already exists, skipped.`); continue; }
            v.source = c.kind === "mt5" ? "mt5 report" : "screenshot"; v.note = (c.kind === "mt5" ? "Imported from MT5 report. " : "Imported from platform screenshot. ") + c.flags.join(" ");
            if (await saveDoc("trades", id, v)) { n++; c.on = false; c.dupe = true; }
          }
          saveBtn.disabled = false; if (n) { toast(`${n} trade${n > 1 ? "s" : ""} saved`, "good"); drawCands(); }
        } }, "Save selected trades");
        out.append(saveBtn);
      }
    };
    const mtIn = h("input", { type: "file", accept: ".xlsx,.xls,.html,.htm,.csv", "aria-label": "Choose MT5 report" });
    const mtMsg = h("p", { class: "mut", style: { margin: "8px 0 0" } });
    const mtBtn = h("button", { class: "btn gold", onclick: async () => {
      const f = mtIn.files[0]; if (!f) { toast("Choose the MT5 report file first.", "bad"); return; }
      if (!window.XLSX) { mtMsg.textContent = "The spreadsheet reader could not load. Check your connection and reload."; return; }
      try {
        const r = parseMt5(await f.arrayBuffer(), window.XLSX, S.settings);
        cands = r.rows.map(x => { const t = String(x.v.ticket || ""); const dupe = t && S.data.trades.some(e => String(e.ticket) === t); return { kind: "mt5", file: { name: x.label }, v: x.v, flags: x.flags, dupe, on: !dupe }; });
        mtMsg.textContent = `${r.rows.length} gold position${r.rows.length === 1 ? "" : "s"} found${r.skipped ? `, ${r.skipped} other rows skipped` : ""}. ${r.notes.join(" ")}`;
        drawCands();
      } catch (e) { console.error(e); mtMsg.textContent = "Could not read that file. Export the Trade History Report from MT5 as xlsx or html and try again."; }
    } }, "Read report");
    root.append(h("div", { class: "card", style: { marginBottom: "14px" } }, h("h2", {}, "MT5 report file"), h("p", { class: "mut", style: { margin: "4px 0 10px", fontSize: "13px" } }, "In MT5: View > Reports, or the account History tab, then save as Excel or HTML. Only gold positions are read. Times in the report are server time."), mtIn, h("div", { style: { marginTop: "10px" } }, mtBtn), mtMsg),
      h("h2", { style: { margin: "18px 0 8px" } }, "Platform screenshots"), drop, h("div", { style: { margin: "12px 0", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" } }, readBtn, status), out);
    if (!S.canWrite) root.append(h("p", { class: "neg" }, "You have view-only access, so imports cannot be saved."));
  },
};
