import { mergeSettings, enrich, stats } from "./lib.js";
import { setCurrency } from "./ui.js";

export const COLS = ["trades", "daily", "news", "hypotheses", "events", "backtests", "setups", "goals"];
export const S = {
  db: null, user: null, canWrite: true, rawSettings: null, settings: mergeSettings(), loaded: {}, errors: {},
  data: Object.fromEntries(COLS.map(c => [c, []])),
  trades: [], stats: null, settingsLoaded: false, draft: null,
};
const subs = new Set();
export const onChange = fn => { subs.add(fn); return () => subs.delete(fn); };
export function recompute() {
  S.settings = mergeSettings(S.rawSettings);
  setCurrency(S.settings.currency);
  S.trades = enrich(S.data.trades, S.settings);
  S.stats = stats(S.trades, S.settings);
}
export function notify() { recompute(); subs.forEach(f => f()); }
recompute();
