// Pure analytics helpers. No DOM here, so they can be tested in node.
import { agg, groupBy, sd } from "./lib.js";

const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const closed = T => T.filter(t => t.status === "Closed");

export const planStats = T => groupBy(closed(T), t => t.followedPlan === "Yes" ? "Followed plan" : t.followedPlan === "No" ? "Broke plan" : "Not answered");
export function mistakeStats(T) {
  const m = new Map();
  for (const t of closed(T)) for (const k of (Array.isArray(t.mistakes) ? t.mistakes : [])) { if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  return [...m.entries()].map(([tag, a]) => ({ tag, ...agg(a) })).sort((a, b) => a.net - b.net);
}
export function heatmap(T) {
  const cells = {};
  for (const t of closed(T)) {
    if (t.istEntry == null) continue;
    const d = new Date(t.istEntry), wd = (d.getUTCDay() + 6) % 7, hr = d.getUTCHours();
    const k = wd + "-" + hr; (cells[k] ||= { wd, hr, n: 0, net: 0 }); cells[k].n++; cells[k].net += t.net;
  }
  return Object.values(cells);
}
export const HOLD = [["Under 1 min", 0, 60], ["1 to 5 min", 60, 300], ["5 to 15 min", 300, 900], ["15 to 60 min", 900, 3600], ["Over 1 hour", 3600, 1e12]];
export function holdBuckets(T) {
  return HOLD.map(([label, lo, hi]) => ({ label, ...agg(closed(T).filter(t => t.hold != null && t.hold >= lo && t.hold < hi)) })).filter(b => b.n);
}
export const emotionStats = T => groupBy(closed(T).filter(t => t.emoBefore), t => t.emoBefore).sort((a, b) => b.n - a.n);
export function wellbeing(T, daily) {
  const byDate = Object.fromEntries(daily.filter(d => d.date).map(d => [d.date, d]));
  const sleep = [], energy = [];
  for (const t of closed(T)) {
    const d = byDate[t.date]; if (!d) continue;
    const sl = Number(d.sleep), en = Number(d.energy);
    if (d.sleep != null && d.sleep !== "" && !Number.isNaN(sl)) sleep.push([sl < 6 ? "Under 6 h" : sl <= 7.5 ? "6 to 7.5 h" : "Over 7.5 h", t]);
    if (d.energy != null && d.energy !== "" && !Number.isNaN(en)) energy.push([en <= 2 ? "Low (1-2)" : en === 3 ? "Medium (3)" : "High (4-5)", t]);
  }
  const g = pairs => { const m = new Map(); pairs.forEach(([k, t]) => { if (!m.has(k)) m.set(k, []); m.get(k).push(t); }); return [...m.entries()].map(([key, a]) => ({ key, ...agg(a) })); };
  return { sleep: g(sleep), energy: g(energy) };
}

// ------------------------------------------------------------ dates and streak
const wdOf = ymd => new Date(ymd + "T00:00:00Z").getUTCDay();
const addDays = (ymd, n) => new Date(Date.parse(ymd + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const istToday = (istOffHours = 5.5) => new Date(Date.now() + istOffHours * 3600e3).toISOString().slice(0, 10);
export function journalStreak(T, daily, today) {
  const days = new Set([...daily.filter(d => d.date && (d.plan || d.dayReview || d.notes || d.behaviour || d.planBias)).map(d => d.date), ...T.filter(t => t.date).map(t => t.date)]);
  let d = today, n = 0, guard = 0;
  if (wdOf(d) === 6) d = addDays(d, -1); else if (wdOf(d) === 0) d = addDays(d, -2);
  if (!days.has(d)) { d = addDays(d, -1); while (wdOf(d) === 0 || wdOf(d) === 6) d = addDays(d, -1); }   // today not logged yet: do not break the streak
  while (days.has(d) && guard++ < 400) { n++; d = addDays(d, -1); while (wdOf(d) === 0 || wdOf(d) === 6) d = addDays(d, -1); }
  return n;
}
export function weekRange(ymd) { const wd = (wdOf(ymd) + 6) % 7; const from = addDays(ymd, -wd); return [from, addDays(from, 6)]; }
export function monthRange(ymd) { const from = ymd.slice(0, 8) + "01"; const d = new Date(Date.parse(from + "T00:00:00Z")); const to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); return [from, to]; }
export const inRange = (T, from, to) => T.filter(t => t.date && t.date >= from && t.date <= to);
export const rangeOf = (kind, ymd) => kind === "month" ? monthRange(ymd) : weekRange(ymd);

// ------------------------------------------------------------ period summary + goals
export function periodSummary(all, daily, from, to, S) {
  const T = inRange(all, from, to), C = closed(T), a = agg(C);
  const adh = C.filter(t => t.followedPlan === "Yes" || t.followedPlan === "No");
  const perDay = {}; C.forEach(t => perDay[t.date] = (perDay[t.date] || 0) + 1);
  const rp = C.map(t => t.riskPctEq).filter(v => v != null);
  const gp = C.filter(t => t.net > 0).reduce((s, t) => s + t.net, 0), gl = -C.filter(t => t.net < 0).reduce((s, t) => s + t.net, 0);
  return {
    from, to, n: C.length, ...a, T: C, planAnswered: adh.length, planYes: adh.filter(t => t.followedPlan === "Yes").length,
    planPct: adh.length ? adh.filter(t => t.followedPlan === "Yes").length / adh.length : null,
    reviewedPct: C.length ? C.filter(t => t.reviewed === "Yes").length / C.length : null,
    maxPerDay: Object.values(perDay).length ? Math.max(...Object.values(perDay)) : 0,
    avgRiskPct: mean(rp), maxLossStreak: C.reduce((m, t) => Math.max(m, t.lossStreak || 0), 0),
    pf: gl ? gp / gl : null, days: new Set(C.map(t => t.date)).size,
    dailyDays: daily.filter(d => d.date >= from && d.date <= to && (d.plan || d.dayReview || d.notes)).length,
    mistakes: mistakeStats(C), plan: planStats(C), sessions: groupBy(C, t => t.sess).sort((x, y) => x.net - y.net),
  };
}
export const GOAL_METRICS = {
  planPct: { label: "Plan followed (%)", unit: "%", cmp: ">=", get: p => p.planPct == null ? null : p.planPct * 100 },
  reviewedPct: { label: "Trades reviewed (%)", unit: "%", cmp: ">=", get: p => p.reviewedPct == null ? null : p.reviewedPct * 100 },
  maxPerDay: { label: "Most trades in one day", unit: "", cmp: "<=", get: p => p.maxPerDay },
  avgRiskPct: { label: "Average risk per trade (%)", unit: "%", cmp: "<=", get: p => p.avgRiskPct == null ? null : p.avgRiskPct * 100 },
  maxLossStreak: { label: "Longest losing streak", unit: "", cmp: "<=", get: p => p.maxLossStreak },
  dailyDays: { label: "Days with a plan or review written", unit: "", cmp: ">=", get: p => p.dailyDays },
  n: { label: "Trades taken", unit: "", cmp: "<=", get: p => p.n },
};
export function goalProgress(g, summary) {
  const m = GOAL_METRICS[g.metric]; if (!m) return null;
  const cur = m.get(summary), tgt = Number(g.target);
  const cmp = g.cmp || m.cmp;
  const met = cur == null ? null : cmp === ">=" ? cur >= tgt : cur <= tgt;
  return { cur, tgt, cmp, met, unit: m.unit, label: m.label };
}

// ------------------------------------------------------------ what-if simulation
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pctl = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
// Resample your own past R-multiples. This is a what-if about the data you have, not a forecast.
export function monteCarlo(rs, { trades = 100, riskPct = 1, start = 100, sims = 2000, ruinLossPct = 50, seed = 7 } = {}) {
  if (rs.length < 2) return null;
  const rand = rng(seed), risk = riskPct / 100, paths = [], dds = [], finals = [];
  let ruined = 0, dd20 = 0;
  const steps = Array.from({ length: trades + 1 }, () => []);
  for (let s = 0; s < sims; s++) {
    let eq = start, peak = start, mdd = 0, dead = false; steps[0].push(eq);
    for (let i = 1; i <= trades; i++) {
      if (!dead) { eq = eq * (1 + risk * rs[Math.floor(rand() * rs.length)]); if (eq <= start * (1 - ruinLossPct / 100)) { dead = true; ruined++; } }
      peak = Math.max(peak, eq); mdd = Math.max(mdd, peak > 0 ? (peak - eq) / peak : 1); steps[i].push(eq);
    }
    dds.push(mdd); finals.push(eq); if (mdd >= 0.2) dd20++;
  }
  const q = p => steps.map(a => { const b = [...a].sort((x, y) => x - y); return pctl(b, p); });
  dds.sort((a, b) => a - b); finals.sort((a, b) => a - b);
  return { p5: q(0.05), p50: q(0.5), p95: q(0.95), ddMedian: pctl(dds, 0.5), dd95: pctl(dds, 0.95), pRuin: ruined / sims, pDD20: dd20 / sims,
    finalP5: pctl(finals, 0.05), finalMedian: pctl(finals, 0.5), finalP95: pctl(finals, 0.95), nR: rs.length, meanR: mean(rs), sdR: sd(rs), sims, trades };
}
