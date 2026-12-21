// Free real gold data with no API key: Binance public market data for PAXG/USDT (a token backed 1:1 by physical gold).
// It tracks spot XAUUSD closely but it is NOT identical: expect a small difference (often a few dollars) against your XM / MT5 chart.
// Public market data endpoints answer browser requests directly, so no key and no proxy are needed.
export const REAL = {
  symbol: "PAXGUSDT", label: "PAXG/USDT (gold-backed token, about XAUUSD)",
  rest: ["https://api.binance.com", "https://data-api.binance.vision"],
  ws: ["wss://stream.binance.com:9443/ws/paxgusdt@trade", "wss://data-stream.binance.vision/ws/paxgusdt@trade"],
  staleMs: 60000
};

// Binance kline row: [openTime ms, open, high, low, close, volume, closeTime ms, ...]
export function parseKlines(rows, nowMs) {
  const out = [], forming = [];
  for (const r of rows || []) {
    if (!Array.isArray(r) || r.length < 7) continue;
    const c = { t: Math.floor(+r[0] / 1000), o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] };
    if (![c.t, c.o, c.h, c.l, c.c].every(Number.isFinite) || c.o <= 0 || c.h < c.l) continue;
    (+r[6] > nowMs ? forming : out).push(c);
  }
  return { closed: out, forming: forming[forming.length - 1] || null };
}

// Walks backwards in pages of 1000 until `bars` candles are collected. Tries each host in turn.
export async function fetchHistory({ interval = "5m", bars = 8000, fetchFn, hosts = REAL.rest, symbol = REAL.symbol, onProgress, nowMs = Date.now() } = {}) {
  const ff = fetchFn || (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  if (!ff) throw new Error("fetch is not available");
  const sec = interval === "1m" ? 60 : 300, map = new Map();
  let forming = null, end = nowMs, pages = Math.ceil((bars + 1) / 1000), lastErr = null, host = 0;
  for (let p = 0; p < pages; p++) {
    let rows = null;
    for (let tries = 0; tries < hosts.length && !rows; tries++) {
      const base = hosts[(host + tries) % hosts.length];
      try {
        const res = await ff(`${base}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=1000&endTime=${end}`);
        if (!res.ok) throw new Error("HTTP " + res.status);
        rows = await res.json(); host = (host + tries) % hosts.length;
      } catch (e) { lastErr = e; }
    }
    if (!rows) { if (!map.size) throw new Error("Could not reach the data server: " + (lastErr && lastErr.message || "blocked or offline")); break; }
    if (!rows.length) break;
    const k = parseKlines(rows, nowMs);
    if (k.forming && !forming) forming = k.forming;
    for (const c of k.closed) map.set(c.t, c);
    if (onProgress) onProgress(p + 1, pages);
    end = Math.floor(+rows[0][0]) - 1;
    if (rows.length < 1000) break;
  }
  const candles = [...map.values()].sort((a, b) => a.t - b.t).slice(-bars);
  if (candles.length < 120) throw new Error("Server returned too little data (" + candles.length + " candles)");
  return { candles, baseSec: sec, forming };
}

// Binance trade message -> [{t: unix seconds, p: price}]
export function parseTrade(data) {
  const m = typeof data === "string" ? JSON.parse(data) : data;
  const x = m && m.data ? m.data : m;
  if (!x || x.e !== "trade") return [];
  const t = Math.floor(+x.T / 1000), p = +x.p;
  return Number.isFinite(t) && Number.isFinite(p) ? [{ t, p }] : [];
}
