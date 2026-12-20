// Reads a MetaTrader 5 "Trade History Report" (xlsx, html or csv) and returns trade candidates.
const norm = s => String(s ?? "").replace(/\u00a0/g, " ").trim();
const low = s => norm(s).toLowerCase().replace(/\s+/g, "");
function num(v) {
  if (typeof v === "number") return v;
  let s = norm(v).replace(/\s/g, ""); if (!s) return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ""); else if (/^-?\d+,\d+$/.test(s)) s = s.replace(",", ".");
  const n = Number(s); return Number.isNaN(n) ? null : n;
}
function stamp(v) {
  const m = /(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(norm(v)); if (!m) return null;
  const p = n => String(n).padStart(2, "0");
  return { date: `${m[1]}-${p(m[2])}-${p(m[3])}`, time: `${p(m[4])}:${m[5]}:${p(m[6] || 0)}` };
}
function decode(buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xff && u[1] === 0xfe) return { str: new TextDecoder("utf-16le").decode(u) };
  if (u[0] === 0xfe && u[1] === 0xff) return { str: new TextDecoder("utf-16be").decode(u) };
  if (u[0] === 0x50 && u[1] === 0x4b) return { buf };            // zip = xlsx
  return { str: new TextDecoder("utf-8").decode(u) };
}
export function parseMt5(buf, XLSX, cfg) {
  const d = decode(buf);
  const wb = d.str != null ? XLSX.read(d.str, { type: "string", raw: true }) : XLSX.read(d.buf, { type: "array" });
  const out = { rows: [], skipped: 0, notes: [] };
  for (const name of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
    for (let r = 0; r < grid.length; r++) {
      const hd = grid[r].map(low);
      const p = hd.indexOf("position");
      if (p < 0 || !hd.includes("symbol") || !hd.includes("type") || !hd.includes("profit")) continue;
      const nth = (key, n) => { let c = -1; for (let i = 0; i < hd.length; i++) if (hd[i] === key && ++c === n) return i; return -1; };
      const col = { ot: nth("time", 0), pos: p, sym: nth("symbol", 0), type: nth("type", 0), vol: nth("volume", 0), op: nth("price", 0), sl: [nth("s/l", 0), nth("sl", 0)].find(i => i >= 0) ?? -1,
        tp: [nth("t/p", 0), nth("tp", 0)].find(i => i >= 0) ?? -1, ct: nth("time", 1), cp: nth("price", 1), com: nth("commission", 0), sw: nth("swap", 0), pr: nth("profit", 0) };
      if (col.ot < 0 || col.ct < 0 || col.op < 0 || col.cp < 0) { out.notes.push("Found a Positions header but could not match its Time/Price columns."); continue; }
      for (let i = r + 1; i < grid.length; i++) {
        const row = grid[i], tp = low(row[col.type]);
        if (!norm(row[col.pos])) { if (norm(row.join("")) === "") continue; else break; }
        if (tp !== "buy" && tp !== "sell") { if (/^\d+$/.test(norm(row[col.pos]))) { out.skipped++; continue; } break; }
        const sym = norm(row[col.sym]);
        if (!/gold|xau/i.test(sym)) { out.skipped++; continue; }
        const o = stamp(row[col.ot]), c = stamp(row[col.ct]);
        const v = { ticket: norm(row[col.pos]).replace(/\D/g, ""), dir: tp === "buy" ? "Buy" : "Sell", lots: num(row[col.vol]), entry: num(row[col.op]), exit: num(row[col.cp]),
          sl: col.sl >= 0 ? num(row[col.sl]) : null, tp: col.tp >= 0 ? num(row[col.tp]) : null, mt5Profit: num(row[col.pr]), date: o?.date, entryTime: o?.time, exitTime: c?.time, exitDate: o && c && o.date !== c.date ? c.date : undefined };
        const com = col.com >= 0 ? num(row[col.com]) : null, sw = col.sw >= 0 ? num(row[col.sw]) : null;
        if (com) v.commission = -com; if (sw) v.swap = -sw;
        const flags = [];
        if (v.sl === 0) v.sl = null; if (v.tp === 0) v.tp = null;
        const ds = v.dir === "Buy" ? 1 : -1;
        if (v.sl != null && v.entry != null && ((ds === 1 && v.sl >= v.entry) || (ds === -1 && v.sl <= v.entry))) { flags.push(`Stop ${v.sl} is on the profit side of entry, so it was moved. Initial stop unknown: left empty.`); v.sl = null; v.slMod = "Yes"; }
        else if (v.sl != null) flags.push("SL is the final stop in the report. If you moved it, put your initial SL.");
        else flags.push("No stop loss in the report: R-multiple cannot be calculated.");
        if (v.entry != null && v.exit != null && v.mt5Profit != null && v.lots != null) {
          const calc = (v.exit - v.entry) * ds * v.lots * cfg.contract * cfg.conv;
          if (Math.abs(calc - v.mt5Profit) > Math.max(0.05, Math.abs(v.mt5Profit) * 0.03)) flags.push(`Report profit ${v.mt5Profit} differs from price maths ${calc.toFixed(2)}. Check contract size in Settings.`);
        }
        if (v.exitDate) flags.push("Closed on a later day: exit date saved separately.");
        Object.keys(v).forEach(k => (v[k] == null || v[k] === "" || Number.isNaN(v[k])) && delete v[k]);
        out.rows.push({ v, flags, label: `Position ${v.ticket}` });
      }
      r = grid.length;   // first Positions block only
      break;
    }
  }
  if (!out.rows.length && !out.notes.length) out.notes.push("No gold positions found. Use the MT5 Trade History Report (Positions table) as xlsx, html or csv.");
  return out;
}
