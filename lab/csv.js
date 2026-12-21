// MT5 / generic CSV import for real XAUUSD bars. Times are read as BROKER time (MT5 export) unless tz is given.
import { brokerToUtc } from "./util.js";

export function parseBars(text, tz = "BROKER") {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error("File is empty or has no rows");
  const delim = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
  const head = lines[0].split(delim).map(s => s.replace(/[<>"']/g, "").trim().toLowerCase());
  const hasHead = head.some(x => ["date", "time", "open", "close", "datetime", "timestamp"].includes(x));
  const col = n => head.indexOf(n);
  const rows = hasHead ? lines.slice(1) : lines;
  const out = [], bad = [];
  let iD = col("date"), iT = col("time"), iO = col("open"), iH = col("high"), iL = col("low"), iC = col("close"), iV = col("tickvol") >= 0 ? col("tickvol") : col("volume") >= 0 ? col("volume") : col("vol");
  const iDT = col("datetime") >= 0 ? col("datetime") : col("timestamp");
  if (!hasHead) { iD = 0; iT = 1; iO = 2; iH = 3; iL = 4; iC = 5; iV = 6; }
  let combined = iDT >= 0 || (iD >= 0 && iT < 0);
  if (combined && iDT < 0) iD = iD;
  rows.forEach((ln, r) => {
    const f = ln.split(delim).map(s => s.trim());
    let ds = combined ? f[iDT >= 0 ? iDT : iD] : f[iD] + " " + f[iT];
    let sec;
    if (/^\d{9,13}$/.test(ds.trim())) { sec = +ds; if (sec > 1e11) sec /= 1000; }
    else {
      const m = ds.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (!m) { bad.push(r + 2); return; }
      const local = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 1000;
      sec = tz === "UTC" ? local : brokerToUtc(local);
    }
    const o = +f[iO], h = +f[iH], l = +f[iL], c = +f[iC];
    if (![sec, o, h, l, c].every(Number.isFinite) || h < Math.max(o, c) || l > Math.min(o, c)) { bad.push(r + 2); return; }
    out.push({ t: sec, o, h, l, c, v: iV >= 0 ? +f[iV] || 0 : 0 });
  });
  if (!out.length) throw new Error("No valid rows. Expected columns: date, time, open, high, low, close");
  // sort and de-duplicate by time (keep the last copy of a duplicate bar)
  out.sort((a, b) => a.t - b.t);
  const clean = []; let dup = 0;
  for (const c of out) { const p = clean[clean.length - 1]; if (p && p.t === c.t) { clean[clean.length - 1] = c; dup++; } else clean.push(c); }
  // detect bar size from the most common positive step
  const steps = new Map();
  for (let i = 1; i < Math.min(clean.length, 400); i++) { const d = clean[i].t - clean[i - 1].t; if (d > 0) steps.set(d, (steps.get(d) || 0) + 1); }
  let base = 60, best = 0; for (const [d, n] of steps) if (n > best) { best = n; base = d; }
  return { candles: clean, baseSec: base, skipped: bad.length, duplicates: dup };
}
