// Live Gold Market Structure Lab: every tunable parameter lives here.
// No price level is ever hardcoded anywhere else. Levels come from candles.

export const CFG = {
  // ---------- detection engine (closed candles only) ----------
  swingLen: 3,            // candles on EACH side of a swing point
  atrLen: 14,             // Wilder ATR length
  gapMult: 3,             // a time gap > gapMult x timeframe is a market gap (weekend / break)

  disp: {                 // displacement = impulsive candle(s)
    atrMult: 1.5,         // body must be > atrMult x ATR(previous candles)
    minBodyPct: 0.6,      // body / range must be >= this (small wicks)
    pair: true,           // also allow two same-direction candles
    pairMult: 2.4         // net move of the pair must be > pairMult x ATR
  },

  fvg: {
    minAtr: 0.1,          // ignore gaps smaller than this x ATR
    mitigateBy: "close",  // "close" = candle closes beyond the far edge, "wick" = any wick fills it
    maxActive: 60
  },

  ob: {
    lookback: 5,          // displacement must be within this many candles before/at the break
    search: 10,           // how far back from the displacement we look for the opposite candle
    zone: "range",        // "range" = high-low of the OB candle, "body" = open-close
    mitigateBy: "close",
    maxActive: 40
  },

  liq: {
    eqTolAtr: 0.15,       // equal highs/lows tolerance = eqTolAtr x ATR
    eqMinBars: 3,         // min candles between the two swings
    eqMaxBars: 200,       // max candles between the two swings
    maxActive: 80,
    // Session windows in UTC hours [start, end). They may overlap. Winter-time starter values.
    sessions: { asia: [0, 8], london: [7, 16], ny: [12, 21] },
    allowPartial: false   // false = never build PDH/session levels from incomplete data
  },

  setup: {
    maxBarsSweepToBreak: 30, // sweep must be followed by BOS/CHoCH within this many candles
    maxBarsPending: 40,      // an unfilled setup expires after this many candles
    slBufAtr: 0.2,           // SL = beyond the sweep extreme by this x ATR
    entryAt: 0.5,            // 0 = near edge of FVG/OB, 0.5 = middle, 1 = far edge
    minRr: 2,                // A+ needs rr to TP1 >= this
    maxRiskAtr: 12,          // setups with a wider stop than this x ATR are "No-trade"
    tp1MinR: 1,              // TP1 = nearest liquidity at least this many R away
    tp1Fallback: 2,          // if no liquidity found, TP1 = entry +/- this x risk
    tp2Fallback: 3,
    partial: 0.5             // share closed at TP1 (rest to TP2, stop to entry after TP1)
  },

  trend: { staleBars: 150 }, // no BOS/CHoCH for this many candles = "Ranging"

  // ---------- data ----------
  data: {
    simSeed: 20261221,
    simStartPrice: 3632,
    simHistoryCandles: 7000,   // 1 minute candles of simulated history shown at start (about 5 trading days)
    ticksPerMinute: 12,
    live: { url: "", reconnectMs: [1000, 2000, 4000, 8000, 15000] }  // empty = not configured
  },

  // ---------- drawing layers: on/off + colour ----------
  layers: {
    swings:  { label: "Swing HH / HL / LH / LL", on: true,  color: "#8fa3b8" },
    bos:     { label: "BOS",                     on: true,  color: "#5eaeea" },
    choch:   { label: "CHoCH",                   on: true,  color: "#e8943a" },
    disp:    { label: "Displacement",            on: true,  color: "#b98cff" },
    fvg:     { label: "FVG",                     on: true,  color: "#3fd0a0" },
    ob:      { label: "Order Block",             on: true,  color: "#f0cf7a" },
    liq:     { label: "Liquidity",               on: true,  color: "#ff6b81" },
    pd:      { label: "Premium / Discount",      on: true,  color: "#92a6bb" },
    setups:  { label: "Trade ideas",             on: true,  color: "#dcb24a" }
  },

  // how many zones are drawn at once (older ones stay in the engine and the journal, they just are not painted)
  draw: { maxFvg: 14, maxOb: 8, maxFaded: 24, maxSetups: 8 },

  tz: "IST",              // IST | UTC | BROKER
  theme: "dark"
};

export function mergeCfg(base, over) {
  if (!over) return structuredClone(base);
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(over)) {
    const b = base[k], o = over[k];
    out[k] = (b && typeof b === "object" && !Array.isArray(b) && o && typeof o === "object" && !Array.isArray(o)) ? mergeCfg(b, o) : o;
  }
  return out;
}
