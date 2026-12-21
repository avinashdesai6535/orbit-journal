import { S, COLS, notify, onChange } from "./state.js";
import { $, h, clear, UI, toast, openModal } from "./ui.js";
import { view as dashView, destroy as destroyCharts } from "./v-dashboard.js";
import { journalView, importView, openTradeForm } from "./v-journal.js";
import { researchView, backtestView, setupsView, dailyView, newsView } from "./v-lists.js";
import { view as riskView } from "./v-risk.js";
import { reviewView } from "./v-review.js";
import { analyticsView } from "./v-analytics.js";
import { reportsView } from "./v-reports.js";
import { goalsView } from "./v-goals.js";
import { mentorView } from "./v-mentor.js";
import { view as settingsView } from "./v-settings.js";
import { labView } from "./v-lab.js";

const ALIAS = { risk: "pretrade" };
const ROUTES = { dashboard: dashView, journal: journalView, review: reviewView, import: importView, pretrade: riskView, analytics: analyticsView, reports: reportsView, goals: goalsView, mentor: mentorView, research: researchView, backtests: backtestView, setups: setupsView, daily: dailyView, news: newsView, settings: settingsView, lab: labView };
let route = "dashboard", pending = false, timer10 = null, lastRoute = null, lastReady = false;
const STATIC = new Set(["settings", "import", "lab"]);

function setSync(kind, text) { for (const [a, b] of [["#sync", "#sync-t"], ["#sync2", "#sync-t2"]]) { const s = $(a); if (s) { s.className = "sync " + kind; $(b).textContent = text; } } }
function banners() {
  const b = clear($("#banners"));
  if (!S.db) b.append(h("div", { class: "banner bad" }, h("b", {}, "Not connected."), h("span", {}, "Data cannot be loaded or saved here. Your browser blocked local storage. Allow site data for this page and reload.")));
  else if (!S.canWrite) b.append(h("div", { class: "banner info" }, h("b", {}, "View only."), h("span", {}, "You can read everything but not change it.")));
  if (S.db && S.loaded.trades && S.settingsLoaded && S.rawSettings && S.rawSettings.startBal == null && route !== "settings")
    b.append(h("div", { class: "banner warn" }, h("b", {}, "Starting balance missing."), h("span", {}, "Equity and drawdown % need it. "), h("a", { href: "#settings" }, "Set it in Settings")));
}
function actions() {
  const a = clear($("#top-actions"));
  if (S.canWrite && S.db) a.append(h("button", { class: "btn gold", onclick: () => openTradeForm(null) }, "Add trade"), route !== "import" ? h("a", { class: "btn", href: "#import" }, "Import screenshots") : null);
}
function render() {
  pending = false;
  const v = ROUTES[route] || dashView;
  if (lastRoute && lastRoute !== route) { const pv = ROUTES[lastRoute]; if (pv && pv.leave) pv.leave(); }
  lastRoute = route; lastReady = S.db ? !!(S.loaded.trades && S.settingsLoaded) : true;
  destroyCharts();
  const root = $("#view"), y = window.scrollY;
  clear(root);
  document.title = "Project ORBIT";
  $("#page-title").textContent = v.title;
  $("#page-sub").textContent = typeof v.sub === "function" ? v.sub() : (v.sub || "");
  document.querySelectorAll("#nav a, .tabbar a").forEach(a => a.classList.toggle("on", a.dataset.r === route));
  const bd = $("#nav-review-n"), un = S.trades.filter(t => t.status === "Closed" && t.reviewed !== "Yes").length; if (bd) { bd.hidden = !un; bd.textContent = un; }
  banners(); actions();
  const ready = S.db ? (S.loaded.trades && S.settingsLoaded) : !!window.__orbitBooted;
  if (!ready) { root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "Loading your data"), "One moment."))); return; }
  try { v.render(root); } catch (e) { console.error(e); root.append(h("div", { class: "banner bad" }, h("b", {}, "Something went wrong drawing this page."), h("span", {}, String(e && e.message || e)))); }
  window.scrollTo(0, y);
}
function schedule() { if (UI.modals > 0 || pending) return; if (STATIC.has(route) && lastRoute === route && lastReady) return; pending = true; requestAnimationFrame(render); }
function go() { const r0 = location.hash.slice(1), r = ALIAS[r0] || r0; const next = ROUTES[r] ? r : "dashboard"; if (next !== route) { window.scrollTo(0, 0); } route = next; pending = false; closeDrawer(); render(); }
const closeDrawer = () => { $("#side").classList.remove("open"); $("#scrim").classList.remove("open"); };
$("#more").addEventListener("click", () => { $("#side").classList.add("open"); $("#scrim").classList.add("open"); });
$("#scrim").addEventListener("click", closeDrawer);
$("#fab").addEventListener("click", () => { if (S.canWrite && S.db) openTradeForm(null); else toast(S.db ? "You have view-only access." : "Open this page inside Claude to add trades.", "bad"); });
addEventListener("keydown", e => { if (e.key === "Escape") closeDrawer(); });
addEventListener("hashchange", go);
onChange(() => { updateSync(); schedule(); });
// redraw once a dialog closes, so changes that arrived meanwhile show up
new MutationObserver(() => { if (UI.modals === 0) schedule(); }).observe($("#modal-root"), { childList: true });

function updateSync() {
  if (!S.db) return setSync("err", "Not connected");
  const n = S.data.trades.length;
  setSync("ok", S.loaded.trades ? `${window.__ORBIT_CLOUD ? "Synced to your account" : "Saved on this device"}, ${n} trade${n === 1 ? "" : "s"}` : "Loading");
}

async function init() {
  if (window.__ORBIT_CLOUD) { const so = $("#signout"); if (so) { so.hidden = false; so.onclick = () => window.__orbitSignOut(); } }
  go();
  let db = null;
  try { db = window.claude ? await window.claude.use("db") : null; } catch { db = null; }
  window.__orbitBooted = true;
  if (!db) { setSync("err", "Not connected"); render(); return; }
  S.db = db;
  try { const user = await window.claude.use("user"); if (user) { const cw = await user.can("data.write"); S.canWrite = cw !== false; } } catch { }
  timer10 = setTimeout(() => { if (!S.loaded.trades) { setSync("err", "Cannot reach data yet"); toast("Your data is taking a while to load. Keep this tab open: it will appear when the connection answers.", "bad"); } }, 10000);
  const fail = e => { console.error(e); setSync("err", "Data error"); };
  for (const c of COLS) {
    db.collection(c).onSnapshot(snap => {
      S.data[c] = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      if (!snap.metadata.fromCache || S.data[c].length) S.loaded[c] = true;
      if (c === "trades") clearTimeout(timer10);
      notify();
    }, fail);
  }
  db.doc("config/settings").onSnapshot(snap => { S.rawSettings = snap.exists ? { ...snap.data() } : null; S.settingsLoaded = true; notify(); }, fail);
  // a first, empty collection never answers with fromCache false on some paths: do not hang the UI
  setTimeout(() => { let ch = false; COLS.forEach(c => { if (!S.loaded[c]) { S.loaded[c] = true; ch = true; } }); if (!S.settingsLoaded) { S.settingsLoaded = true; ch = true; } if (ch) notify(); }, 6000);
}
const hot = self.claude && self.claude.hot;
if (hot) { hot.snapshot(() => ({ draft: S.draft })); }
const boot = d => { init(); if (d && d.draft) { S.draft = d.draft; setTimeout(() => { if (S.db) openTradeForm(null, d.draft); }, 1200); } };
if (hot && hot.ready) hot.ready(boot); else boot((hot && hot.data) || {});
