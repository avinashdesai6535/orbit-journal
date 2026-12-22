// UI layer of the Gold Market Structure Lab. Loaded lazily, only when the #lab page is opened.
import { h, clear, toast, confirmBox } from "../ui.js";
import { CFG } from "./config.js";
import { createPipeline } from "./pipeline.js";
import { createSim } from "./sim.js";
import { parseBars } from "./csv.js";
import { LiveFeed } from "./live.js";
import { createLabChart } from "./chart.js";
import { fmtTime, fmtIso, TZ_LABEL, SESSION_LABEL } from "./util.js";
import { KIND_LABEL } from "./engine.js";
import { REAL, fetchHistory, parseTrade } from "./realdata.js";
import { explain } from "./explain.js";

const BASE = new URL("./", import.meta.url);
const PREF_KEY = "orbit.lab.prefs.v1", JOURNAL_KEY = "orbit.lab.journal.v1";
const TFS = [["1M", 60], ["5M", 300], ["15M", 900], ["1H", 3600], ["4H", 14400]];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked: fine */ } }
};

let libPromise = null;
function loadAssets() {
  if (!document.getElementById("lab-css")) { const l = document.createElement("link"); l.id = "lab-css"; l.rel = "stylesheet"; l.href = new URL("lab.css", BASE).href; document.head.appendChild(l); }
  if (window.LightweightCharts) return Promise.resolve(window.LightweightCharts);
  if (!libPromise) libPromise = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = new URL("vendor/lightweight-charts.standalone.production.js", BASE).href;
    s.onload = () => res(window.LightweightCharts); s.onerror = () => { libPromise = null; rej(new Error("Could not load the chart library")); };
    document.head.appendChild(s);
  });
  return libPromise;
}

export async function mount(root) {
  const lib = await loadAssets();
  const prefs = Object.assign({ tz: CFG.tz, theme: CFG.theme, tf: 300, speed: 5, params: { swingLen: CFG.swingLen, dispAtr: CFG.disp.atrMult, fvgMin: CFG.fvg.minAtr, entryAt: CFG.setup.entryAt, minRr: CFG.setup.minRr }, liveUrl: "", layers: {}, mode: "simple", hist: "5m", panel: true, off: 0 }, store.get(PREF_KEY, {}));
  const layers = {}; for (const [k, v] of Object.entries(CFG.layers)) layers[k] = { label: v.label, on: prefs.layers[k] ? prefs.layers[k].on : v.on, color: prefs.layers[k] ? prefs.layers[k].color : v.color };
  const savePrefs = () => store.set(PREF_KEY, { tz: prefs.tz, theme: prefs.theme, tf: prefs.tf, speed: prefs.speed, params: prefs.params, liveUrl: prefs.liveUrl, mode: prefs.mode, hist: prefs.hist, panel: prefs.panel, off: prefs.off, layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, { on: v.on, color: v.color }])) });

  const engCfg = () => ({ swingLen: +prefs.params.swingLen, disp: { atrMult: +prefs.params.dispAtr }, fvg: { minAtr: +prefs.params.fvgMin }, setup: { entryAt: +prefs.params.entryAt, minRr: +prefs.params.minRr } });
  const psig = () => `sw${prefs.params.swingLen}|d${prefs.params.dispAtr}|f${prefs.params.fvgMin}|e${prefs.params.entryAt}|r${prefs.params.minRr}`;

  // ---------------------------------------------------------------- state
  const S = { src: "real", mode: "live", dead: false, sim: null, simTimer: null, queue: [], budget: 0, live: null, replay: null, csvInfo: null, lastPanel: 0, lastJ: 0, dirtyJ: false, announce: 0 };
  let pipe = createPipeline({ cfg: engCfg(), tf: prefs.tf, baseSec: 60 });
  let chart = null;
  const journal = new Map(); for (const r of store.get(JOURNAL_KEY, [])) journal.set(r.key, r);

  // ---------------------------------------------------------------- DOM
  const el = {};
  const $ = (n) => el[n];
  const mk = (name, node) => (el[name] = node);

  const srcSel = mk("src", h("select", { id: "lab-src", "aria-label": "Data source", onchange: () => switchSource(srcSel.value) },
    h("option", { value: "real" }, "Real gold (free, PAXG)"), h("option", { value: "sim" }, "Simulation (not real data)"), h("option", { value: "csv" }, "My MT5 file (CSV)"), h("option", { value: "live" }, "Live feed (proxy)")));
  const badge = mk("badge", h("span", { class: "lab-badge sim", role: "status" }, "SIMULATION"));
  const conn = mk("conn", h("span", { class: "lab-conn", "aria-live": "polite" }, h("i", { class: "lab-dot" }), h("span", {}, "")));
  const tfBtns = TFS.map(([n, s]) => h("button", { type: "button", class: "chip", "data-tf": s, "aria-pressed": "false", onclick: () => setTF(s) }, n));
  const tzSel = h("select", { "aria-label": "Time zone", onchange: () => { prefs.tz = tzSel.value; savePrefs(); chart.refreshTz(); panel(true); renderJournal(); } },
    h("option", { value: "IST" }, "IST"), h("option", { value: "UTC" }, "UTC"), h("option", { value: "BROKER" }, "Broker"));
  tzSel.value = prefs.tz;
  const themeBtn = h("button", { type: "button", class: "btn sm", onclick: () => { prefs.theme = prefs.theme === "dark" ? "light" : "dark"; applyTheme(); savePrefs(); } }, "Theme");
  const fitBtn = h("button", { type: "button", class: "btn sm", onclick: () => { chart.showLast(120); resetFree(); } }, "Last 120");
  const fitAll = h("button", { type: "button", class: "btn sm", onclick: () => { chart.fit(); resetFree(); } }, "Fit all");

  const modeBtn = h("button", { type: "button", class: "chip", onclick: () => { prefs.mode = prefs.mode === "simple" ? "full" : "simple"; applyMode(); savePrefs(); } }, "");
  const freeBtn = h("button", { type: "button", class: "chip", title: "Price auto-fit ON: chart moves left/right only. Free move: drag in any direction. Double-click the price axis to go back to auto.", onclick: () => { const auto = chart.isAutoPrice(); chart.setAutoPrice(!auto); freeBtn.textContent = auto ? "Move: Free" : "Move: Auto"; freeBtn.classList.toggle("on", auto); } }, "Move: Auto");
  const resetFree = () => { freeBtn.textContent = "Move: Auto"; freeBtn.classList.remove("on"); };
  const fullBtn = h("button", { type: "button", class: "chip", onclick: () => toggleFull() }, "Full screen");
  const panelBtn = h("button", { type: "button", class: "chip", onclick: () => { prefs.panel = !prefs.panel; applyMode(); savePrefs(); } }, "Panel");
  const howto = h("div", { class: "lab-howto" }, "");
  const legend = mk("legend", h("div", { class: "lab-legend", "aria-hidden": "true" }, ""));
  const chartHost = h("div", { class: "lab-chart", role: "img", "aria-label": "Live XAUUSD candlestick chart with automatically detected market structure. The same information is listed in the panel and journal as text." });
  const ctool = h("div", { class: "lab-ctool" },
    h("div", { class: "lab-grp", role: "group", "aria-label": "Timeframe" }, tfBtns), h("span", { class: "lab-sep" }),
    modeBtn, fitBtn, fitAll, freeBtn, panelBtn, fullBtn);
  const chartWrap = h("div", { class: "lab-chartwrap" }, ctool, h("div", { class: "lab-cbody" }, legend, chartHost), howto);
  const live = mk("live", h("dl", { class: "lab-kv" }));
  const explainBox = h("dl", { class: "lab-kv lab-ex" });
  const announceBox = h("div", { class: "sr-only", "aria-live": "polite", id: "lab-announce" });

  // layer toggles
  const layerBox = h("div", { class: "lab-layers" }, Object.entries(layers).map(([k, v]) => {
    const cb = h("input", { type: "checkbox", id: "ly-" + k, onchange: () => { v.on = cb.checked; savePrefs(); chart.markDirty(); } }); cb.checked = v.on;
    const col = h("input", { type: "color", "aria-label": v.label + " colour", value: v.color, onchange: () => { v.color = col.value; savePrefs(); chart.markDirty(); } }); col.value = v.color;
    return h("div", { class: "lab-ly" }, cb, h("label", { for: "ly-" + k }, v.label), col);
  }));
  // parameters
  const pDefs = [["swingLen", "Swing length (candles each side)", 1, 10, 1], ["dispAtr", "Displacement body > x ATR", 0.5, 5, 0.1], ["fvgMin", "Min FVG size (x ATR)", 0, 1, 0.05], ["entryAt", "Entry inside FVG/OB (0 near edge, 1 far edge)", 0, 1, 0.1], ["minRr", "Min R:R for A+", 0.5, 6, 0.5]];
  const paramBox = h("div", { class: "lab-params" }, pDefs.map(([k, lab, mn, mx, st]) => {
    const inp = h("input", { type: "number", id: "pm-" + k, min: mn, max: mx, step: st, onchange: () => {
      let v = +inp.value; if (!Number.isFinite(v)) v = CFG.swingLen; v = Math.min(mx, Math.max(mn, v)); inp.value = v; prefs.params[k] = v; savePrefs(); rebuild(); } });
    inp.value = prefs.params[k];
    return h("div", { class: "field" }, h("label", { for: "pm-" + k }, lab), inp);
  }));

  // replay
  const rpPos = h("input", { type: "range", min: 0, max: 0, value: 0, "aria-label": "Replay position", oninput: () => replaySeek(+rpPos.value) });
  const rpInfo = h("div", { class: "lab-rpinfo" }, "");
  const rpPlay = h("button", { type: "button", class: "btn sm gold", onclick: () => replayToggle() }, "Play");
  const rpSpeed = h("select", { "aria-label": "Replay speed", onchange: () => { S.replay.rate = +rpSpeed.value; } },
    [1, 2, 5, 10, 30, 100].map(n => h("option", { value: n }, n + " candles/s")));
  const rpBox = h("div", { class: "lab-replay", hidden: true },
    h("div", { class: "lab-row" }, rpPlay,
      h("button", { type: "button", class: "btn sm", onclick: () => replayStep(1) }, "+1 candle"),
      h("button", { type: "button", class: "btn sm", onclick: () => replayStep(0) }, "+1 on this timeframe"), rpSpeed), rpPos, rpInfo);
  const replayBtn = h("button", { type: "button", class: "btn sm", onclick: () => (S.replay ? replayExit() : replayEnter()) }, "Replay mode");
  const histSel = h("select", { id: "lab-hist", "aria-label": "History length", onchange: () => { prefs.hist = histSel.value; savePrefs(); startReal(); } },
    h("option", { value: "5m" }, "5M candles, about 30 days (5M, 15M, 1H, 4H)"), h("option", { value: "1m" }, "1M candles, about 7 days (1M, 5M, 15M, 1H)"));
  histSel.value = prefs.hist;
  const offIn = h("input", { type: "number", step: "0.01", id: "lab-off", "aria-label": "XM price now", placeholder: "XM price now, e.g. 3630.45", inputmode: "decimal" });
  const offTxt = h("div", { class: "lab-hint", id: "lab-offtxt" }, "");
  const showOff = () => { offTxt.textContent = prefs.off ? `Prices shifted by ${prefs.off > 0 ? "+" : ""}${prefs.off.toFixed(2)} so the chart matches XM. The gap changes over time, so re-match now and then.` : "No shift: prices are PAXG prices."; };
  const matchXm = () => {
    const xm = parseFloat(offIn.value); if (!Number.isFinite(xm) || xm < 100) { toast("XM ka abhi ka price daalo (jaise 3630.45)", "bad"); return; }
    const raw = S.rawLast; if (!raw) { toast("Pehle real data load hone do", "bad"); return; }
    prefs.off = +(xm - raw).toFixed(2); savePrefs(); showOff(); startReal();
  };
  const realBox = h("div", { class: "lab-liveb", id: "lab-realctl" },
    h("div", { class: "field" }, h("label", { for: "lab-hist" }, "History"), histSel),
    h("div", { class: "field" }, h("label", { for: "lab-off" }, "XM price match"), offIn),
    h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" } }, h("button", { type: "button", class: "btn sm", onclick: matchXm }, "Match to XM"), h("button", { type: "button", class: "btn sm", onclick: () => { prefs.off = 0; savePrefs(); showOff(); startReal(); } }, "Reset shift")),
    offTxt,
    h("button", { type: "button", class: "btn sm gold", onclick: () => startReal() }, "Reload real data"));
  const csvIn = h("input", { type: "file", accept: ".csv,.txt,.tsv", class: "sr-only", id: "lab-file", onchange: () => { if (csvIn.files[0]) loadCsv(csvIn.files[0]); csvIn.value = ""; } });
  const simBox = h("div", { class: "lab-row", id: "lab-simctl" },
    h("label", { class: "lab-inl" }, "Speed", h("select", { id: "lab-speed", "aria-label": "Simulation speed", onchange: () => { prefs.speed = +speedSel.value; savePrefs(); } },
      [[1, "1x real time"], [5, "5x"], [20, "20x"], [60, "60x (1 min per sec)"]].map(([v, t]) => h("option", { value: v }, t)))),
    h("button", { type: "button", class: "btn sm", onclick: () => startSim(true) }, "New random market"));
  const speedSel = simBox.querySelector("#lab-speed"); speedSel.value = prefs.speed;
  const csvBox = h("div", { class: "lab-row", id: "lab-csvctl", hidden: true },
    h("label", { class: "btn sm gold", for: "lab-file" }, "Load MT5 CSV"), csvIn,
    h("span", { class: "lab-hint" }, "MT5: View > Symbols > Bars > XAUUSD, M1 > Export Bars. Times are read as broker time."));
  const liveUrl = h("input", { type: "url", id: "lab-liveurl", placeholder: "wss://your-proxy.example/xauusd", "aria-label": "Live proxy WebSocket URL", value: prefs.liveUrl, onchange: () => { prefs.liveUrl = liveUrl.value.trim(); savePrefs(); } });
  const liveBox = h("div", { class: "lab-liveb", id: "lab-livectl", hidden: true },
    h("div", { class: "field" }, h("label", { for: "lab-liveurl" }, "Your proxy WebSocket URL"), liveUrl,
      h("div", { class: "hint" }, "Your data provider's API key must stay on YOUR server. The proxy relays {\"t\": unixSeconds, \"p\": price}. Never paste a key here. A paid provider needs your approval first.")),
    h("button", { type: "button", class: "btn sm gold", onclick: () => startLive() }, "Connect"));

  const tbody = h("tbody", {});
  const jfilter = h("select", { "aria-label": "Journal filter", onchange: () => renderJournal() }, h("option", { value: "view" }, "This source, timeframe and settings"), h("option", { value: "src" }, "This source, all timeframes"), h("option", { value: "all" }, "Everything"));
  const jstats = mk("jstats", h("div", { class: "lab-jstats" }));
  const table = h("div", { class: "tablewrap" }, h("table", { class: "lab-j" },
    h("thead", {}, h("tr", {}, ["Candle time", "TF", "Side", "Grade", "Entry", "SL", "TP1", "TP2", "R:R", "Status", "R", "Source"].map(c => h("th", { scope: "col" }, c)))), tbody));

  const defs = h("details", { class: "lab-defs" }, h("summary", {}, "How each concept is defined"),
    h("ul", {}, [
      "Swing: a candle whose high (low) is higher (lower) than the N candles before it and not lower than the N after it. Confirmed N candles later, never earlier.",
      "BOS: a candle BODY closes beyond the last swing in the trend direction. A wick through it does not count.",
      "CHoCH: the first body close beyond the last swing against the prevailing trend.",
      "Displacement: body larger than N x ATR with small wicks (or two such candles in a row).",
      "FVG: 3-candle gap between candle 1 and candle 3. Mitigated when a candle closes through its far edge. Never built across a market gap.",
      "Order block: last opposite candle before the displacement that causes a BOS or CHoCH.",
      "Liquidity: equal highs/lows, previous day and week high/low (broker day), Asia/London/NY highs/lows. Swept = wick through and the candle closes back; taken = closes beyond.",
      "Premium / Discount: above / below the middle of the range between the last swing high and last swing low.",
      "Trade idea: sweep, then BOS/CHoCH with displacement, then an FVG/OB, with entry in the right half of the leg. A+ = all four and R:R at or above the minimum, B = three of four, otherwise No-trade (nothing drawn)."
    ].map(t => h("li", {}, t))));

  const view = h("div", { class: "lab", "data-theme": prefs.theme },
    h("div", { class: "lab-bar" },
      h("div", { class: "lab-grp" }, h("label", { class: "lab-inl", for: "lab-src" }, "Data"), srcSel, badge, conn),
      h("div", { class: "lab-grp" }, h("label", { class: "lab-inl" }, "Time", tzSel), replayBtn, themeBtn)),
    h("div", { class: "lab-main" },
      chartWrap,
      h("aside", { class: "lab-side" },
        h("section", { class: "card lab-card" }, h("h3", {}, "Chart kya keh raha hai"), explainBox, h("p", { class: "lab-hint" }, "Rule-based reading of the chart, not a prediction or advice.")),
        h("section", { class: "card lab-card" }, h("h3", {}, "Live panel"), live),
        h("section", { class: "card lab-card" }, h("h3", {}, "Data source"), realBox, simBox, csvBox, liveBox, h("div", { class: "lab-note", id: "lab-srcnote" }, "")),
        h("section", { class: "card lab-card" }, h("h3", {}, "Replay"), h("p", { class: "lab-hint" }, "Replay the loaded candles one by one to check every label step by step."), rpBox),
        h("details", { class: "card lab-card", open: window.innerWidth > 900 }, h("summary", {}, "Concepts: on/off and colour"), layerBox),
        h("details", { class: "card lab-card" }, h("summary", {}, "Detection parameters"), paramBox))),
    h("section", { class: "card lab-j-card" },
      h("div", { class: "lab-jhead" }, h("div", {}, h("h2", {}, "Setup journal"), h("div", { class: "sub" }, "Every trade idea the engine produces, with its outcome. Candle time is the candle OPEN time in the chosen zone.")),
        h("div", { class: "lab-row" }, jfilter, h("button", { type: "button", class: "btn sm", onclick: exportCsv }, "Export CSV"),
          h("button", { type: "button", class: "btn sm danger", onclick: clearJournal }, "Clear"))),
      jstats, table),
    defs,
    h("p", { class: "lab-disc" }, "Educational tool, not financial advice. Trading gold involves high risk. Simulated data is not the market. Results shown are measured from logged setups only and say nothing about future results."),
    h("p", { class: "lab-attr" }, "Charts by ", h("a", { href: "https://www.tradingview.com/", target: "_blank", rel: "noopener" }, "TradingView Lightweight Charts"), "."),
    announceBox);
  root.append(view);

  // ---------------------------------------------------------------- chart
  chart = createLabChart(chartHost, {
    lib, getEngine: () => pipe.engine, getLayers: () => layers, getTz: () => prefs.tz, getMode: () => prefs.mode,
    onCrosshair: (p, series) => {
      const d = p && p.seriesData && p.seriesData.get(series);
      if (!d || !p.time) { legend.textContent = ""; return; }
      legend.textContent = `${fmtTime(p.time, prefs.tz)} ${TZ_LABEL[prefs.tz]}   O ${d.open.toFixed(2)}  H ${d.high.toFixed(2)}  L ${d.low.toFixed(2)}  C ${d.close.toFixed(2)}`;
    }
  });
  function applyTheme() { view.dataset.theme = prefs.theme; chart.setTheme(prefs.theme); }
  applyTheme();

  // ---------------------------------------------------------------- status
  function setConn(kind, text) {
    conn.className = "lab-conn " + kind; conn.lastChild.textContent = text;
  }
  function setBadge() {
    const m = { real: [prefs.off ? "REAL · PAXG shifted to XM" : "REAL · PAXG ≈ GOLD", "real"], sim: ["SIMULATION", "sim"], csv: ["YOUR MT5 FILE", "real"], live: ["LIVE FEED", "real"] }[S.src];
    badge.textContent = m[0] + (S.replay ? " · REPLAY" : ""); badge.className = "lab-badge " + m[1];
    const note = $("srcnote");
    if (!note) return;
    note.textContent = S.src === "real" ? S.realNote || `Real candles from ${REAL.label}. It follows spot gold closely but is not identical to XM XAUUSD: expect a few dollars of difference, so use it to read structure, not exact entry prices. Weekend candles exist because the token trades 24/7.`
      : S.src === "sim" ? "Simulated gold: realistic sessions, news-like spikes, wicks and weekend gaps. It is NOT the market, so setups found here prove nothing about real gold."
      : S.src === "csv" ? (S.csvInfo ? `${S.csvInfo.n.toLocaleString()} candles (${S.csvInfo.baseSec / 60}M) from ${fmtTime(S.csvInfo.from, prefs.tz)} to ${fmtTime(S.csvInfo.to, prefs.tz)} ${TZ_LABEL[prefs.tz]}. Skipped rows: ${S.csvInfo.skipped}, duplicates merged: ${S.csvInfo.dup}.` : "Load an MT5 export to study real gold candles and replay them.")
      : "Live mode builds candles from the ticks your proxy sends. Nothing from the simulation or a file is mixed in.";
  }
  el.srcnote = root.querySelector("#lab-srcnote");
  function markTF() {
    for (const b of tfBtns) { const s = +b.dataset.tf, on = s === pipe.tf; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); b.disabled = s < pipe.baseSec; }
  }

  // ---------------------------------------------------------------- data flow
  function stopFeeds() {
    clearInterval(S.simTimer); S.simTimer = null; if (S.live) { S.live.stop(); S.live = null; }
    if (S.replay) { clearInterval(S.replay.timer); S.replay = null; rpBox.hidden = true; replayBtn.textContent = "Replay mode"; }
  }
  function fullRefresh(keepView) {
    chart.setData(pipe.candles);
    const f = pipe.formingNow(); if (f) chart.update(f);
    if (!keepView) chart.showLast(150);
    markTF(); syncJournal(true); panel(true); renderJournal(); chart.markDirty();
  }
  function rebuild() { pipe.setCfg(engCfg()); fullRefresh(true); }
  function setTF(sec) {
    if (!pipe.setTF(sec)) { toast("This data is " + pipe.baseSec / 60 + " minute candles, so a shorter timeframe is not possible.", "bad"); return; }
    prefs.tf = sec; savePrefs(); fullRefresh(false);
  }
  function applyRes(res) {
    for (const c of res.closed) chart.update(c);
    if (res.forming) chart.update(res.forming);
    if (res.events.length) { syncJournal(false); announceEvents(res.events); }
    panel(false);
  }
  function announceEvents(evs) {
    const now = Date.now(); if (now - S.announce < 4000) return;
    const e = evs.find(x => x.type === "setup") || evs.find(x => x.type === "choch") || evs.find(x => x.type === "bos") || evs.find(x => x.type === "liq_swept");
    if (!e) return; S.announce = now;
    announceBox.textContent = e.type === "setup" ? `New ${e.grade} ${e.dir === 1 ? "long" : "short"} idea, entry ${e.entry.toFixed(2)}` : e.type === "liq_swept" ? `${KIND_LABEL[e.kind]} liquidity swept` : `${e.type === "bos" ? "BOS" : "CHoCH"} ${e.dir === 1 ? "bullish" : "bearish"}`;
  }

  // real gold (free, no key) ----------------------------------------
  async function startReal(fallbackToSim = false) {
    stopFeeds(); S.src = "real"; S.mode = "live"; srcSel.value = "real"; S.realNote = ""; S.csvInfo = null;
    const token = S.realTok = (S.realTok || 0) + 1, interval = prefs.hist === "1m" ? "1m" : "5m";
    simBox.hidden = true; csvBox.hidden = true; liveBox.hidden = true; realBox.hidden = false;
    pipe = createPipeline({ cfg: engCfg(), tf: Math.max(prefs.tf, interval === "1m" ? 60 : 300), baseSec: interval === "1m" ? 60 : 300 }); pipe.load([], pipe.baseSec);
    setBadge(); setConn("warn", "Loading real data"); fullRefresh(false);
    try {
      const r = await fetchHistory({ interval, bars: interval === "1m" ? 10000 : 8600, onProgress: (a, b) => setConn("warn", `Loading real data ${a}/${b}`) });
      if (S.dead || token !== S.realTok) return;
      const off = prefs.off || 0, sh = c => off ? { ...c, o: c.o + off, h: c.h + off, l: c.l + off, c: c.c + off } : c;
      S.rawLast = (r.forming || r.candles[r.candles.length - 1]).c;
      if (off) { r.candles = r.candles.map(sh); if (r.forming) r.forming = sh(r.forming); }
      const tf = Math.max(prefs.tf, r.baseSec);
      pipe = createPipeline({ cfg: engCfg(), tf, baseSec: r.baseSec }); pipe.load(r.candles, r.baseSec); pipe.seedForming(r.forming); prefs.tf = tf;
      setBadge(); fullRefresh(false); setConn("warn", "History loaded, connecting live");
      S.live = new LiveFeed({ url: REAL.ws, parse: parseTrade, staleMs: REAL.staleMs, backoff: CFG.data.live.reconnectMs, onTick: (t, p) => { S.rawLast = p; applyRes(pipe.tick(t, p + (prefs.off || 0))); }, onStatus: (k, m) => setConn(k === "live" ? "on" : k === "connecting" ? "warn" : "off", k === "live" ? "Live (real)" : m) });
      S.live.start();
    } catch (e) {
      if (S.dead || token !== S.realTok) return;
      const why = String(e.message || e);
      if (fallbackToSim) { toast("Real data nahi mila (" + why + "). SIMULATION chal raha hai, badge dekho.", "bad"); startSim(false); S.realNote = ""; setConn("warn", "Real data unavailable: simulation running"); return; }
      S.realNote = "Real data load nahi hua: " + why + ". Ye network ya region ka block ho sakta hai. Dusra network try karo, ya MT5 CSV use karo. Chart me jo bhi dikh raha hai wo real nahi hai.";
      setBadge(); setConn("off", "Real data unavailable");
    }
  }
  // simulation ------------------------------------------------------
  function startSim(reseed) {
    stopFeeds(); S.src = "sim"; S.mode = "live"; srcSel.value = "sim";
    const now = Math.floor(Date.now() / 60000) * 60 - 60, days = 10;
    const seed = reseed ? (Date.now() % 1e9) : CFG.data.simSeed;
    S.sim = createSim({ seed, startPrice: CFG.data.simStartPrice, ticksPerMin: CFG.data.ticksPerMinute, startT: now - days * 86400 });
    const hist = S.sim.history(now).slice(-CFG.data.simHistoryCandles);
    pipe.load(hist, 60); S.queue = []; S.budget = 0;
    simBox.hidden = false; csvBox.hidden = true; liveBox.hidden = true; realBox.hidden = true; S.csvInfo = null;
    setBadge(); setConn("on", "Simulation running"); fullRefresh(false);
    S.simTimer = setInterval(simTick, 100);
  }
  function simTick() {
    if (S.dead || document.hidden) return;
    S.budget += 0.1 * prefs.speed;
    const gap = 60 / CFG.data.ticksPerMinute;
    let guard = 0;
    while (S.budget >= gap && guard++ < 200) {
      if (!S.queue.length) {
        if (pipe.base.length > 60000) { clearInterval(S.simTimer); setConn("warn", "Paused: memory cap reached. Press New random market."); return; }
        S.queue = S.sim.ticks(S.sim.stepMinute()).reverse();
      }
      const tk = S.queue.pop(); S.budget -= gap;
      applyRes(pipe.tick(tk.t, tk.p));
    }
  }
  // csv -------------------------------------------------------------
  function applyCsv(r) {
    stopFeeds(); S.src = "csv"; S.mode = "static"; srcSel.value = "csv";
    const tf = Math.max(prefs.tf, r.baseSec);
    pipe = createPipeline({ cfg: engCfg(), tf, baseSec: r.baseSec });
    pipe.load(r.candles, r.baseSec); prefs.tf = tf;
    S.csvData = r; S.csvInfo = { n: r.candles.length, baseSec: r.baseSec, from: r.candles[0].t, to: r.candles[r.candles.length - 1].t, skipped: r.skipped, dup: r.duplicates };
    simBox.hidden = true; csvBox.hidden = false; liveBox.hidden = true; realBox.hidden = true;
    setBadge(); setConn("on", "File loaded"); fullRefresh(false);
  }
  async function loadCsv(file) {
    try { const r = parseBars(await file.text()); applyCsv(r); toast("Loaded " + r.candles.length.toLocaleString() + " candles", "good"); }
    catch (e) { toast(String(e.message || e), "bad"); }
  }
  // live ------------------------------------------------------------
  function startLive() {
    const url = liveUrl.value.trim(); prefs.liveUrl = url; savePrefs();
    if (!/^wss?:\/\//i.test(url)) { toast("Enter your proxy URL starting with wss://", "bad"); return; }
    stopFeeds(); S.src = "live"; S.mode = "live";
    pipe = createPipeline({ cfg: engCfg(), tf: prefs.tf, baseSec: 60 }); pipe.load([], 60);
    S.live = new LiveFeed({ url, backoff: CFG.data.live.reconnectMs, onTick: (t, p) => applyRes(pipe.tick(t, p)), onStatus: (k, m) => setConn(k === "live" ? "on" : k === "connecting" ? "warn" : "off", m) });
    simBox.hidden = true; csvBox.hidden = true; liveBox.hidden = false; realBox.hidden = true; setBadge(); fullRefresh(false); S.live.start();
  }
  function switchSource(v) {
    if (v === "real") startReal();
    else if (v === "sim") startSim(false);
    else if (v === "csv") {
      if (S.csvData) { applyCsv(S.csvData); return; }
      stopFeeds(); S.src = "csv"; S.mode = "static"; simBox.hidden = true; csvBox.hidden = false; liveBox.hidden = true; realBox.hidden = true;
      pipe = createPipeline({ cfg: engCfg(), tf: prefs.tf, baseSec: 60 }); pipe.load([], 60); setBadge(); setConn("off", "Waiting for a file"); fullRefresh(false);
    }
    else { stopFeeds(); S.src = "live"; simBox.hidden = true; csvBox.hidden = true; liveBox.hidden = false; realBox.hidden = true; pipe = createPipeline({ cfg: engCfg(), tf: prefs.tf, baseSec: 60 }); pipe.load([], 60); setBadge(); setConn("off", "Live feed not connected"); fullRefresh(false); }
  }

  // replay ----------------------------------------------------------
  function replayEnter() {
    const all = pipe.base.slice();
    if (all.length < 120) { toast("Load some candles first (simulation or a CSV file).", "bad"); return; }
    clearInterval(S.simTimer); S.simTimer = null; if (S.live) { S.live.stop(); S.live = null; }
    const start = Math.max(100, Math.min(all.length - 50, all.length - 1500));
    S.replay = { all, pos: start, timer: null, rate: 5, playing: false, tb: pipe.takeBuilder() };
    rpSpeed.value = "5"; rpPos.min = 50; rpPos.max = all.length; rpPos.value = start;
    rpBox.hidden = false; replayBtn.textContent = "Exit replay"; rpPlay.textContent = "Play";
    pipe.reveal(start); setBadge(); setConn("warn", "Replay (paused)"); fullRefresh(false); replayInfo();
  }
  function replayExit() {
    const r = S.replay; if (!r) return; clearInterval(r.timer); S.replay = null; rpBox.hidden = true; replayBtn.textContent = "Replay mode";
    pipe.reveal(pipe.base.length); pipe.putBuilder(r.tb); setBadge(); fullRefresh(false);
    if (S.src === "real") startReal(); else if (S.src === "sim") { setConn("on", "Simulation running"); S.simTimer = setInterval(simTick, 100); } else setConn("on", "File loaded");
  }
  function replayInfo() { const r = S.replay; if (!r) return; rpInfo.textContent = `Candle ${r.pos.toLocaleString()} of ${r.all.length.toLocaleString()} (${pipe.baseSec / 60}M)  ·  ${fmtTime(r.all[Math.max(0, r.pos - 1)].t, prefs.tz)} ${TZ_LABEL[prefs.tz]}`; rpPos.value = r.pos; }
  function replayFeed(n) {
    const r = S.replay; let got = 0;
    for (let i = 0; i < n && r.pos < r.all.length; i++) {
      const res = pipe.feedExternal(r.all[r.pos++]);
      for (const c of res.closed) chart.update(c);
      if (res.forming) chart.update(res.forming);
      if (res.events.length) { got++; announceEvents(res.events); }
    }
    if (got) syncJournal(false);
    if (r.pos >= r.all.length) { clearInterval(r.timer); r.playing = false; rpPlay.textContent = "Play"; setConn("warn", "Replay finished"); }
    replayInfo(); panel(true);
  }
  function replayStep(unit) {
    const r = S.replay; if (!r) return; pauseReplay();
    if (unit === 1) replayFeed(1);
    else { const before = pipe.candles.length; let g = 0; while (pipe.candles.length === before && r.pos < r.all.length && g++ < 5000) replayFeed(1); }
  }
  function pauseReplay() { const r = S.replay; if (!r) return; clearInterval(r.timer); r.playing = false; rpPlay.textContent = "Play"; setConn("warn", "Replay (paused)"); }
  function replayToggle() {
    const r = S.replay; if (!r) return;
    if (r.playing) { pauseReplay(); return; }
    if (r.pos >= r.all.length) { toast("End of data. Drag the position back to replay again.", "bad"); return; }
    r.playing = true; rpPlay.textContent = "Pause"; setConn("on", "Replay running");
    r.timer = setInterval(() => { r.acc = (r.acc || 0) + r.rate / 10; const n = Math.floor(r.acc); if (n > 0) { r.acc -= n; replayFeed(n); } }, 100);
  }
  function replaySeek(n) {
    const r = S.replay; if (!r) return; pauseReplay(); r.pos = Math.max(50, Math.min(r.all.length, n));
    pipe.reveal(r.pos); fullRefresh(true); replayInfo();
  }

  // ---------------------------------------------------------------- live panel
  function row(k, v, cls) { return [h("dt", {}, k), h("dd", { class: cls || "" }, v)]; }
  function panel(force) {
    const now = performance.now(); if (!force && now - S.lastPanel < 250) return; S.lastPanel = now;
    const eng = pipe.engine, s = eng.state(), sm = eng.summary();
    clear(live);
    const bk = ev => ev ? `${ev.dir === 1 ? "Bullish" : "Bearish"} at ${ev.level.toFixed(2)} (${fmtTime(eng.candles[ev.idx].t, prefs.tz)})` : "none yet";
    const f = pipe.formingNow(), px = f ? f.c : s.price;
    const kids = [
      ...row("Price", px != null ? px.toFixed(2) : "-", "big"),
      ...row("Session", s.sessions.length ? s.sessions.map(x => SESSION_LABEL[x]).join(" + ") : "Between sessions"),
      ...row("Trend", s.trendLabel, "tr" + s.trend),
      ...row("Price in range", s.pd || "-"),
      ...row("Last BOS", bk(s.lastBOS)), ...row("Last CHoCH", bk(s.lastCHoCH)),
      ...row("Active FVG / OB", `${s.activeFvg} / ${s.activeOb}`), ...row("Active liquidity levels", String(s.activeLiq)),
      ...row("Setup checklist", s.setup.text, s.setup.grade === "A+" ? "gold" : ""),
      ...row("ATR", s.atr ? s.atr.toFixed(2) : "-"),
      ...row("Candles on this timeframe", `${s.n.toLocaleString()}`),
      ...row("Dropped bad/dup candles", String(s.stats.dropped + s.stats.invalid))
    ];
    live.append(...kids);
    clear(explainBox); for (const r of explain(eng)) explainBox.append(h("dt", {}, r.k), h("dd", { class: r.cls }, r.v));
    // journal stats header for the current view
    renderStats();
  }

  // ---------------------------------------------------------------- journal
  const srcName = () => ({ real: "REAL", sim: "SIM", csv: "FILE", live: "LIVE" }[S.src]);
  function syncJournal(rebuilt) {
    const eng = pipe.engine, src = srcName(), ps = psig(); let changed = false;
    for (const st of eng.setups) {
      const t = eng.candles[st.idx].t, key = `${src}|${pipe.tf}|${ps}|${st.id}|${t}`;
      const r = journal.get(key);
      const row = { key, src, tf: pipe.tf, ps, t, id: st.id, dir: st.dir, grade: st.grade, zone: st.zoneKind, entry: st.entry, sl: st.sl, tp1: st.tp1, tp2: st.tp2, rr1: st.rr1, rr2: st.rr2, status: st.status, r: st.r, reason: st.reason, sweep: st.sweepKind, brk: st.breakType, conds: st.count };
      if (!r || r.status !== row.status || r.r !== row.r) { journal.set(key, row); changed = true; }
    }
    if (changed || rebuilt) { S.dirtyJ = true; }
    const now = performance.now(); if (S.dirtyJ && (rebuilt || now - S.lastJ > 1500)) { S.lastJ = now; S.dirtyJ = false; renderJournal(); persistJournal(); }
  }
  function persistJournal() { const rows = [...journal.values()].sort((a, b) => b.t - a.t).slice(0, 500); store.set(JOURNAL_KEY, rows); }
  function visibleRows() {
    const f = jfilter.value, src = srcName(), ps = psig();
    return [...journal.values()].filter(r => f === "all" || (r.src === src && (f === "src" ? true : r.tf === pipe.tf && r.ps === ps))).sort((a, b) => b.t - a.t);
  }
  const stCls = s => ({ TP: "good", SL: "bad", triggered: "info", pending: "warn", invalidated: "mut" }[s] || "mut");
  function renderJournal() {
    const rows = visibleRows(), tfn = s => (TFS.find(x => x[1] === s) || [s])[0];
    clear(tbody);
    if (!rows.length) tbody.append(h("tr", {}, h("td", { colspan: 12, class: "lab-empty" }, "No trade ideas yet. The engine only shows one when a liquidity sweep is followed by BOS/CHoCH with displacement and a FVG/OB.")));
    for (const r of rows.slice(0, 150)) tbody.append(h("tr", {},
      h("td", {}, fmtTime(r.t, prefs.tz)), h("td", {}, tfn(r.tf)), h("td", { class: r.dir === 1 ? "up" : "dn" }, r.dir === 1 ? "Long" : "Short"), h("td", {}, h("b", {}, r.grade)),
      h("td", {}, r.entry.toFixed(2)), h("td", {}, r.sl.toFixed(2)), h("td", {}, r.tp1.toFixed(2)), h("td", {}, r.tp2.toFixed(2)), h("td", {}, r.rr1.toFixed(1) + " / " + r.rr2.toFixed(1)),
      h("td", { title: r.reason || "" }, h("span", { class: "pill " + stCls(r.status) }, r.status)), h("td", {}, r.r == null ? "" : (r.r > 0 ? "+" : "") + r.r.toFixed(2)), h("td", {}, r.src)));
    renderStats();
  }
  function renderStats() {
    const rows = visibleRows();
    const done = rows.filter(r => r.status === "TP" || r.status === "SL"), wins = done.filter(r => r.status === "TP").length;
    const avg = done.length ? done.reduce((a, r) => a + r.r, 0) / done.length : null;
    clear(jstats);
    jstats.append(h("span", {}, `Logged setups: ${rows.length}`), h("span", {}, `Finished: ${done.length} (${wins} TP, ${done.length - wins} SL)`),
      h("span", {}, `Win rate: ${done.length ? Math.round(100 * wins / done.length) + "%" : "n/a"}`), h("span", {}, `Average R: ${avg == null ? "n/a" : avg.toFixed(2)}`),
      h("span", {}, `Sample size: ${done.length}`),
      done.length < 30 ? h("span", { class: "pill warn" }, "INSUFFICIENT SAMPLE: under 30 finished setups, these numbers mean very little") : null,
      S.src === "sim" ? h("span", { class: "pill mut" }, "Simulated data: not evidence about real gold") : null);
  }
  function exportCsv() {
    const rows = visibleRows();
    if (!rows.length) { toast("Nothing to export yet.", "bad"); return; }
    const cols = ["time_ist", "time_utc", "time_broker", "source", "timeframe_min", "side", "grade", "conditions_met", "zone", "sweep_level", "break", "entry", "sl", "tp1", "tp2", "rr_tp1", "rr_tp2", "status", "r_multiple", "note", "settings"];
    const q = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.join(",")].concat(rows.map(r => [fmtIso(r.t, "IST"), fmtIso(r.t, "UTC"), fmtIso(r.t, "BROKER"), r.src, r.tf / 60, r.dir === 1 ? "long" : "short", r.grade, r.conds, r.zone, r.sweep, r.brk, r.entry.toFixed(2), r.sl.toFixed(2), r.tp1.toFixed(2), r.tp2.toFixed(2), r.rr1.toFixed(2), r.rr2.toFixed(2), r.status, r.r == null ? "" : r.r.toFixed(3), r.reason || "", r.ps].map(q).join(",")));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" })); a.download = "gold_lab_setups.csv"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function clearJournal() { confirmBox("Clear the setup journal?", "This removes every logged setup from this browser. It cannot be undone.", "Clear", () => { journal.clear(); persistJournal(); renderJournal(); }); }

  // ---------------------------------------------------------------- chart size, key-levels mode
  // make the chart end exactly at the bottom of the screen (time axis visible without scrolling), whatever the laptop size
  function fitHeight() {
    if (view.classList.contains("full")) { chartHost.style.height = ""; return; }
    const top = chartHost.getBoundingClientRect().top, room = window.innerHeight - top - 44;   // 44 = key-levels legend line below the chart
    if (top > 0 && top < window.innerHeight - 200) chartHost.style.height = Math.max(300, Math.min(1100, Math.round(room))) + "px";
  }
  const onResize = () => fitHeight(); window.addEventListener("resize", onResize);
  function applyMode() {
    const simple = prefs.mode === "simple";
    modeBtn.textContent = simple ? "View: Key levels" : "View: Everything"; modeBtn.classList.toggle("on", simple); modeBtn.title = simple ? "Only the important levels and zones near price. Click for everything." : "Everything the engine detects. Click for key levels only.";
    view.classList.toggle("nopanel", !prefs.panel); panelBtn.classList.toggle("on", prefs.panel); panelBtn.setAttribute("aria-pressed", String(prefs.panel));
    howto.hidden = !simple;
    howto.innerHTML = "<b>Kaise padhein:</b> <span class='h-bos'>BOS</span> = trend continue &nbsp;·&nbsp; <span class='h-choch'>CHoCH</span> = trend badal sakta hai &nbsp;·&nbsp; <span class='h-fvg'>Buy/Sell zone</span> = price wapas aa sakta hai &nbsp;·&nbsp; <span class='h-liq'>✕ swept</span> = stop-hunt ho chuka &nbsp;·&nbsp; <span class='h-gold'>Gold box</span> = trade idea (Entry / SL / TP)";
    chart.markDirty();
  }
  function toggleFull(force) {
    const on = force != null ? force : !view.classList.contains("full");
    // an animated ancestor (transform) would turn position:fixed into position:absolute, so it is neutralised while in full screen
    if (on) { for (let a = view.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).transform !== "none") { S.unx = S.unx || []; S.unx.push([a, a.style.transform, a.style.animation]); a.style.transform = "none"; a.style.animation = "none"; } }
    else if (S.unx) { for (const [a, t, an] of S.unx) { a.style.transform = t; a.style.animation = an; } S.unx = null; }
    view.classList.toggle("full", on); fitHeight(); document.body.classList.toggle("lab-lock", on); fullBtn.textContent = on ? "Exit full screen" : "Full screen";
    setTimeout(() => { chart.markDirty(); window.dispatchEvent(new Event("resize")); }, 60);
  }
  const onKey = e => { if (e.key === "Escape" && view.classList.contains("full")) toggleFull(false); };
  document.addEventListener("keydown", onKey);

  // ---------------------------------------------------------------- go
  markTF(); setBadge(); applyMode(); showOff(); setTimeout(fitHeight, 50); setTimeout(fitHeight, 600);
  startReal(true);
  window.__labDebug = { pipe: () => pipe, chart, S, journal };

  return {
    destroy() {
      S.dead = true; stopFeeds(); persistJournal();
      try { chart.destroy(); } catch (e) { /* ignore */ }
      document.removeEventListener("keydown", onKey); window.removeEventListener("resize", onResize); if (view.classList.contains("full")) toggleFull(false); document.body.classList.remove("lab-lock");
      delete window.__labDebug; view.remove();
    }
  };
}
