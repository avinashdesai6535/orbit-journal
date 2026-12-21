// Small helpers: PRNG, broker time, time formatting, market hours.

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// US daylight saving window in UTC seconds for a year. MT5 broker servers (XM) follow it: UTC+2 in winter, UTC+3 in summer.
function nthSunday(y, m, n) { const d = new Date(Date.UTC(y, m, 1)); const first = (7 - d.getUTCDay()) % 7; return 1 + first + (n - 1) * 7; }
const dstCache = new Map();
function dstRange(y) {
  let r = dstCache.get(y);
  if (!r) {
    r = [Date.UTC(y, 2, nthSunday(y, 2, 2), 7) / 1000, Date.UTC(y, 10, nthSunday(y, 10, 1), 6) / 1000];
    dstCache.set(y, r);
  }
  return r;
}
export function brokerOffsetSec(utcSec) {
  const y = new Date(utcSec * 1000).getUTCFullYear(), [a, b] = dstRange(y);
  return (utcSec >= a && utcSec < b ? 3 : 2) * 3600;
}
// broker "wall clock" -> UTC seconds (inputs like MT5 CSV rows)
export function brokerToUtc(localSec) {
  let u = localSec - 2 * 3600;
  const o = brokerOffsetSec(u); u = localSec - o;
  return u;
}
export const IST_OFF = 19800;
export function tzOffset(tz, utcSec) { return tz === "UTC" ? 0 : tz === "BROKER" ? brokerOffsetSec(utcSec) : IST_OFF; }

const p2 = n => (n < 10 ? "0" : "") + n;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtTime(utcSec, tz, withDate = true) {
  const d = new Date((utcSec + tzOffset(tz, utcSec)) * 1000);
  const hm = p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
  return withDate ? p2(d.getUTCDate()) + " " + MON[d.getUTCMonth()] + " " + hm : hm;
}
export function fmtIso(utcSec, tz) {
  const d = new Date((utcSec + tzOffset(tz, utcSec)) * 1000);
  return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()) + " " + p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
}
export const TZ_LABEL = { IST: "IST", UTC: "UTC", BROKER: "Broker" };

// Gold CFD market hours (UTC): closed Fri 22:00 -> Sun 23:00, daily break 22:00-23:00.
export function marketOpen(utcSec) {
  const d = new Date(utcSec * 1000), dow = d.getUTCDay(), h = d.getUTCHours();
  if (dow === 6) return false;
  if (dow === 0) return h >= 23;
  if (dow === 5) return h < 22;
  return !(h === 22);
}

// session names containing a UTC time (they may overlap)
export function sessionsAt(utcSec, sessions) {
  const h = ((utcSec % 86400) + 86400) % 86400 / 3600, out = [];
  for (const [n, [s, e]] of Object.entries(sessions)) {
    if (s <= e ? (h >= s && h < e) : (h >= s || h < e)) out.push(n);
  }
  return out;
}
export const SESSION_LABEL = { asia: "Asia", london: "London", ny: "New York" };

// day / week keys in broker time (day rolls at broker midnight, week at Monday 00:00 broker)
export function brokerDay(utcSec) { return Math.floor((utcSec + brokerOffsetSec(utcSec)) / 86400); }
export function brokerWeek(utcSec) { return Math.floor((brokerDay(utcSec) + 3) / 7); }
