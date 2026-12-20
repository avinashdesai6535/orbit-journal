// ORBIT calculation engine: pure functions, no DOM.
export const LISTS = {
  direction: ["Buy", "Sell"],
  session: ["Asian", "London", "Overlap", "New York", "Off-hours"],
  bias: ["Bullish", "Bearish", "Neutral"],
  structure: ["Bullish", "Bearish", "Range", "Transitioning"],
  marketCond: ["Trending", "Ranging", "Expanding", "Contracting"],
  yesno: ["Yes", "No"],
  liqType: ["BSL", "SSL", "PDH", "PDL", "PWH", "PWL", "Equal Highs", "Equal Lows"],
  newsImpact: ["None", "Low", "Medium", "High"],
  volatility: ["Low", "Normal", "High", "Extreme"],
  emotion: ["Calm", "Confident", "Focused", "Neutral", "Hesitant", "Anxious", "Fearful", "Impatient", "Greedy", "Frustrated", "Euphoric", "Bored"],
  mistake: ["None", "Early Entry", "Late Entry", "Early Exit", "Late Exit", "Moved SL", "Moved TP", "Oversized Position", "FOMO", "Revenge Trade", "Ignored HTF Bias", "Ignored News", "Overtrading", "Low Quality Setup", "No Confirmation", "Broke Trading Plan"],
  version: ["Discretionary", "v0.1", "v0.2", "v0.3", "v1.0", "v1.1", "v2.0"],
  timeframe: ["1H", "15M", "5M", "1M", "4H", "D1"],
  execAssump: ["Limit order at level", "Market order at confirmation close", "Market order at next candle open", "Stop order beyond level"],
  btResult: ["Win", "Loss", "BE", "Not Triggered"],
  outcome: ["Win", "Loss", "BE", "Pending"],
  newsEvent: ["FOMC", "Federal Funds Rate", "CPI", "Core CPI", "PCE", "NFP", "Unemployment Rate", "PPI", "GDP", "Fed Speech", "US Treasury Yield Event", "Geopolitical Event"],
  updown: ["Up", "Down", "Flat", "Choppy"],
  currency: ["USD", "EUR", "GBP", "JPY", "CNY", "Global"],
  impact: ["High", "Medium", "Low"],
  firstExp: ["Up", "Down", "None"],
  sessExp: ["Asian", "London", "New York", "None"],
  evidence: ["Observation", "Hypothesis", "Backtested", "Forward-tested", "Validated"],
  evDir: ["Bullish", "Bearish"],
  closeReason: ["Stop Loss", "Take Profit", "Manual", "Stop Out", "Other"],
};

export const HYPOTHESES = [
  "Liquidity sweep followed by displacement", "Previous Day High/Low sweep and reversal", "Failed breakout followed by range re-entry",
  "Repeated resistance rejection followed by expansion", "Trendline breakdown after liquidity sweep", "Session-based expansion",
  "Range compression before expansion", "News-driven liquidity sweep", "Displacement strength vs continuation probability",
  "Time between liquidity sweep and market structure break"];

export const CHECKLIST = ["My setup matches one of my defined setups", "Higher timeframe bias is checked", "Stop loss is at a level that proves me wrong", "Risk is within my limit (use the calculator)", "No high-impact news about to hit", "I feel calm, not chasing or trying to win back a loss", "I am inside today's loss limit and losing-streak limit"];
export const DEFAULTS = {
  checklist: CHECKLIST,
  broker: "XM", accType: "Standard", instrument: "GOLD", currency: "USD",
  startBal: null, contract: 100, tickSize: 0.01, tickValue: 1, conv: 1,
  minLot: 0.01, lotStep: 0.01, maxLot: 50,
  riskPct: 1, dailyLossPct: 3, maxConsec: 3, beR: 0.05,
  minSample: 30, validSample: 100, roll: 20,
  stdOff: 2, dstOff: 3, useDst: true, istOff: 5.5, deductSS: false,
  sessions: [{ name: "Asian", from: 0, to: 7 }, { name: "London", from: 7, to: 13 }, { name: "Overlap", from: 13, to: 16 }, { name: "New York", from: 16, to: 21 }],
};

export const N = v => (v === null || v === undefined || v === "" || Number.isNaN(Number(v))) ? null : Number(v);
const N0 = v => N(v) ?? 0;
const pad = n => String(n).padStart(2, "0");
export const mergeSettings = s => ({ ...DEFAULTS, ...(s || {}), sessions: (s && Array.isArray(s.sessions) && s.sessions.length) ? s.sessions : DEFAULTS.sessions, checklist: (s && Array.isArray(s.checklist) && s.checklist.length) ? s.checklist : CHECKLIST });

// ---------------------------------------------------------------- time
export function parseDT(date, time) {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const [H, M, S] = String(time || "00:00:00").split(":").map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d, H || 0, M || 0, S || 0);
}
export const ymd = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const hmsOf = ms => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
export const dtLabel = ms => ms == null ? "" : `${ymd(ms)} ${hmsOf(ms)}`;
export const hhmm = s => s ? String(s).slice(0, 5) : "";
export function lastSunday(y, m0) { const last = new Date(Date.UTC(y, m0 + 1, 0)); return Date.UTC(y, m0, last.getUTCDate() - last.getUTCDay()); }
// XM server clock follows EU daylight saving: last Sunday of March to last Sunday of October.
export function brokerOffset(dateStr, S) {
  if (!dateStr) return S.stdOff;
  if (!S.useDst) return S.stdOff;
  const y = Number(dateStr.slice(0, 4));
  const t = Date.parse(dateStr + "T00:00:00Z");
  return (t >= lastSunday(y, 2) && t < lastSunday(y, 9)) ? S.dstOff : S.stdOff;
}
export function sessionOf(utcHour, sessions) {
  for (const s of sessions) if (utcHour >= s.from && utcHour < s.to) return s.name;
  return "Off-hours";
}
export const durLabel = sec => {
  if (sec == null) return "";
  const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}h ${pad(m)}m` : m ? `${m}m ${pad(r)}s` : `${r}s`;
};

// ---------------------------------------------------------------- trades
export function enrich(rows, S) {
  const start = N(S.startBal) ?? 0;
  const T = rows.map(r => ({ ...r }));
  T.sort((a, b) => ((parseDT(a.date, a.entryTime) ?? 9e15) - (parseDT(b.date, b.entryTime) ?? 9e15)));
  const tickets = {};
  T.forEach(t => { if (t.ticket) tickets[t.ticket] = (tickets[t.ticket] || 0) + 1; });
  let cc = 0, cum = 0, peak = start, ws = 0, ls = 0;
  for (const t of T) {
    const e = N(t.entry), sl = N(t.sl), tp = N(t.tp), x = N(t.exit), lots = N(t.lots), prof = N(t.mt5Profit);
    const ds = t.dir === "Buy" ? 1 : t.dir === "Sell" ? -1 : 0;
    const contract = N(t.contract) ?? S.contract;
    t.off = brokerOffset(t.date, S);
    const eMs = parseDT(t.date, t.entryTime), xMs = t.exitTime ? parseDT(t.exitDate || t.date, t.exitTime) : null;
    t.istEntry = eMs == null ? null : eMs + (S.istOff - t.off) * 3600e3;
    t.istExit = xMs == null ? null : xMs + (S.istOff - t.off) * 3600e3;
    t.sessionAuto = eMs == null ? null : sessionOf(((((eMs - t.off * 3600e3) % 864e5) + 864e5) % 864e5) / 3600e3, S.sessions);
    t.sess = t.session || t.sessionAuto;
    t.status = (!t.date || e == null || !ds) ? "Incomplete" : x == null ? "Open" : (lots == null && prof == null) ? "Incomplete" : "Closed";
    t.points = (e != null && sl != null) ? Math.abs(e - sl) / S.tickSize : null;
    t.risk = (e != null && sl != null && lots != null) ? Math.abs(e - sl) * lots * contract * S.conv : null;
    const closed = t.status === "Closed";
    t.gross = !closed ? null : prof != null ? prof : (x - e) * ds * lots * contract * S.conv;
    t.costs = !closed ? null : N0(t.commission) + N0(t.swap) + N0(t.spreadCost) + N0(t.slippage);
    t.net = !closed ? null : t.gross - N0(t.commission) - N0(t.swap) - (S.deductSS ? N0(t.spreadCost) + N0(t.slippage) : 0);
    t.R = (t.net != null && t.risk) ? t.net / t.risk : null;
    t.result = t.net == null ? null : (t.R != null ? (Math.abs(t.R) <= S.beR ? "BE" : t.net > 0 ? "Win" : "Loss") : (t.net === 0 ? "BE" : t.net > 0 ? "Win" : "Loss"));
    t.rr = (e != null && sl != null && tp != null && e !== sl) ? Math.abs(tp - e) / Math.abs(e - sl) : null;
    const mfe = N(t.mfe), mae = N(t.mae);
    t.mfeR = (mfe != null && e != null && sl != null && e !== sl) ? mfe / Math.abs(e - sl) : null;
    t.maeR = (mae != null && e != null && sl != null && e !== sl) ? mae / Math.abs(e - sl) : null;
    t.hold = (closed && eMs != null && xMs != null && xMs >= eMs) ? (xMs - eMs) / 1000 : null;
    t.month = t.date ? t.date.slice(0, 7) : null;
    t.id = t.id || null;
    if (closed) {
      cc++; cum += t.net; t.cc = cc; t.cum = cum; t.equity = start + cum;
      peak = Math.max(peak, t.equity); t.peak = peak; t.dd = peak - t.equity; t.ddPct = peak > 0 ? t.dd / peak : null;
      if (t.result === "Win") { ws++; ls = 0; } else if (t.result === "Loss") { ls++; ws = 0; } else { ws = 0; ls = 0; }
      t.winStreak = ws; t.lossStreak = ls;
      t.riskPctEq = (t.risk != null && start + cum - t.net > 0) ? t.risk / (start + cum - t.net) : null;
    }
    const miss = [];
    if (!t.entryTime) miss.push("Entry time");
    if (!t.dir) miss.push("Direction");
    if (!t.sess) miss.push("Session");
    if (!t.setup) miss.push("Setup");
    if (e == null) miss.push("Entry price");
    if (sl == null) miss.push("Stop loss");
    if (lots == null && prof == null) miss.push("Lots");
    if (x != null && !t.exitTime) miss.push("Exit time");
    if (x != null && !t.followedPlan) miss.push("Plan followed?");
    t.missing = miss;
    const warn = [];
    if (t.dir === "Buy" && sl != null && e != null && sl >= e) warn.push("SL above entry on a Buy");
    if (t.dir === "Sell" && sl != null && e != null && sl <= e) warn.push("SL below entry on a Sell");
    if (t.dir === "Buy" && tp != null && e != null && tp <= e) warn.push("TP below entry on a Buy");
    if (t.dir === "Sell" && tp != null && e != null && tp >= e) warn.push("TP above entry on a Sell");
    if (xMs != null && eMs != null && xMs < eMs) warn.push("Exit before entry");
    if (t.ticket && tickets[t.ticket] > 1) warn.push("Duplicate ticket");
    if (closed && prof != null && x != null && lots != null && ds) {
      const calc = (x - e) * ds * lots * contract * S.conv;
      if (Math.abs(calc - prof) > Math.max(0.05, Math.abs(prof) * 0.03)) warn.push(`P&L differs from price maths (${calc.toFixed(2)})`);
    }
    t.warnings = warn;
  }
  return T;
}

// ---------------------------------------------------------------- statistics
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
export const sd = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
export function wilsonLB(w, n, z = 1.96) {
  if (!n) return null; const p = w / n;
  return (p + z * z / (2 * n) - z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n)) / (1 + z * z / n);
}
export function expLB(rs) { const s = sd(rs); if (s == null) return null; return mean(rs) - 1.96 * s / Math.sqrt(rs.length); }
export function evidenceStatus(n, lb, S) {
  if (n < S.minSample) return { label: "INSUFFICIENT SAMPLE", tone: "warn", note: `${n} of ${S.minSample} needed` };
  if (n < S.validSample) return { label: "Preliminary", tone: "info", note: `${n} of ${S.validSample} for a candidate call` };
  if (lb != null && lb > 0) return { label: "Candidate edge", tone: "good", note: "lower bound above zero" };
  return { label: "No proven edge", tone: "bad", note: "lower bound not above zero" };
}
export function agg(a) {
  const n = a.length, wins = a.filter(t => t.result === "Win").length, losses = a.filter(t => t.result === "Loss").length;
  const rs = a.map(t => t.R).filter(v => v != null);
  return { n, wins, losses, be: n - wins - losses, net: a.reduce((s, t) => s + t.net, 0), winRate: n ? wins / n : null, avgR: mean(rs), nR: rs.length };
}
export function groupBy(T, fn) {
  const m = new Map();
  for (const t of T) { const k = fn(t) ?? "(blank)"; if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  return [...m.entries()].map(([key, a]) => ({ key, ...agg(a) }));
}
export function stats(all, S) {
  const T = all.filter(t => t.status === "Closed");
  const start = N(S.startBal) ?? 0;
  const n = T.length, w = T.filter(t => t.result === "Win"), l = T.filter(t => t.result === "Loss"), b = T.filter(t => t.result === "BE");
  const gp = w.reduce((s, t) => s + t.net, 0), gl = l.reduce((s, t) => s + t.net, 0);
  const net = T.reduce((s, t) => s + t.net, 0);
  const rs = T.map(t => t.R).filter(v => v != null);
  let maxW = 0, maxL = 0, maxDD = 0, maxDDpct = 0;
  T.forEach(t => { maxW = Math.max(maxW, t.winStreak); maxL = Math.max(maxL, t.lossStreak); maxDD = Math.max(maxDD, t.dd); if (t.ddPct != null) maxDDpct = Math.max(maxDDpct, t.ddPct); });
  const last = T[T.length - 1];
  const plan = T.filter(t => t.followedPlan);
  const holds = T.map(t => t.hold).filter(v => v != null);
  const rrs = all.map(t => t.rr).filter(v => v != null);
  const rp = T.map(t => t.riskPctEq).filter(v => v != null);
  const eLB = expLB(rs);
  const bySession = groupBy(T, t => t.sess), bySetup = groupBy(T, t => t.setup || "(no setup)"), byDir = groupBy(T, t => t.dir);
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const byDay = groupBy(T, t => wd[new Date(t.date + "T00:00:00Z").getUTCDay()]);
  const byMonth = groupBy(T, t => t.month).sort((a, b) => a.key.localeCompare(b.key));
  const rank = arr => arr.filter(g => g.key !== "(blank)" && g.key !== "(no setup)");
  const best = arr => rank(arr).sort((a, b) => b.net - a.net)[0], worst = arr => rank(arr).sort((a, b) => a.net - b.net)[0];
  return {
    n, wins: w.length, losses: l.length, be: b.length, net, gp, gl, costs: T.reduce((s, t) => s + (t.costs || 0), 0),
    winRate: n ? w.length / n : null, winLB: wilsonLB(w.length, n),
    pf: gl < 0 ? gp / Math.abs(gl) : null, avgWin: w.length ? gp / w.length : null, avgLoss: l.length ? gl / l.length : null,
    avgRR: mean(rrs), avgR: mean(rs), expR: mean(rs), sdR: sd(rs), expLB: eLB, nR: rs.length,
    expMoney: n ? net / n : null, maxDD, maxDDpct, maxW, maxL, curW: last ? last.winStreak : 0, curL: last ? last.lossStreak : 0,
    equity: last ? last.equity : start, start, avgHold: mean(holds),
    adherence: plan.length ? plan.filter(t => t.followedPlan === "Yes").length / plan.length : null, adherenceN: plan.length,
    avgRiskPct: mean(rp), status: evidenceStatus(n, eLB, S),
    bySession, bySetup, byDir, byDay, byMonth,
    bestSession: best(bySession), worstSession: worst(bySession), bestSetup: best(bySetup), worstSetup: worst(bySetup),
    open: all.filter(t => t.status === "Open").length, incomplete: all.filter(t => t.status === "Incomplete").length,
    missingRows: all.filter(t => t.missing.length).length, warnRows: all.filter(t => t.warnings.length).length,
    closed: T,
  };
}
export function dailyNet(T) { const m = {}; T.filter(t => t.status === "Closed").forEach(t => { m[t.date] = (m[t.date] || 0) + t.net; }); return m; }

// ---------------------------------------------------------------- position sizing
export function sizeTrade({ balance, riskPct, entry, sl, spread }, S) {
  const dist = (entry != null && sl != null) ? Math.abs(entry - sl) : null;
  if (!balance || !riskPct || !dist) return null;
  const perLot = dist * S.contract * S.conv;
  const riskAmt = balance * riskPct / 100;
  const raw = riskAmt / perLot;
  let lots = Math.floor(raw / S.lotStep + 1e-9) * S.lotStep;
  const belowMin = lots < S.minLot;
  if (belowMin) lots = S.minLot;
  if (lots > S.maxLot) lots = S.maxLot;
  lots = Math.round(lots * 1e6) / 1e6;
  const actual = lots * perLot;
  return { dist, points: dist / S.tickSize, perLot, riskAmt, raw, lots, belowMin, actual, actualPct: actual / balance * 100, spreadCost: spread ? spread * lots * S.contract * S.conv : null };
}

// ---------------------------------------------------------------- research / backtest / news
export function rStats(items, S) {
  const done = items.filter(e => ["Win", "Loss", "BE"].includes(e.outcome) || e.result);
  const n = done.length, wins = done.filter(e => (e.outcome || e.result) === "Win").length, losses = done.filter(e => (e.outcome || e.result) === "Loss").length;
  const rs = done.map(e => N(e.rNet ?? e.r)).filter(v => v != null);
  let cum = 0, pk = 0, dd = 0;
  [...done].sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(e => { const v = N(e.rNet ?? e.r); if (v == null) return; cum += v; pk = Math.max(pk, cum); dd = Math.max(dd, pk - cum); });
  const lb = expLB(rs);
  const dates = done.map(e => e.date).filter(Boolean).sort();
  return { n, wins, losses, be: n - wins - losses, rate: n ? wins / n : null, winLB: wilsonLB(wins, n), avgR: mean(rs), sdR: sd(rs), expLB: lb, maxDD: dd, nR: rs.length, first: dates[0] || "", last: dates[dates.length - 1] || "", status: evidenceStatus(n, lb, S) };
}
export function evidenceCheck(claim, st, S) {
  if (claim === "Validated" && (st.n < S.validSample || !(st.expLB > 0))) return `Claimed Validated but ${st.n} events, lower bound ${st.expLB == null ? "n/a" : st.expLB.toFixed(2)}R. Not supported.`;
  if ((claim === "Backtested" || claim === "Forward-tested") && st.n < S.minSample) return `Claimed ${claim} with only ${st.n} events (${S.minSample} minimum).`;
  return "";
}
export function backtestNetR(b) {
  const e = N(b.entry), sl = N(b.sl), tg = N(b.target), r0 = N(b.r);
  const dist = (e != null && sl != null) ? Math.abs(e - sl) : null;
  let r = r0;
  if (r == null && b.result) {
    if (b.result === "Win" && dist && tg != null) r = Math.abs(tg - e) / dist; else if (b.result === "Loss") r = -1; else if (b.result === "BE") r = 0;
  }
  const costs = N0(b.spread) + N0(b.commission);
  const net = (r != null && dist) ? r - costs / dist : r;
  return { dist, r, net };
}
