import { LISTS as L } from "./lib.js";

const f = (key, label, type, extra = {}) => ({ key, label, type, ...extra });
const sel = (key, label, options, extra) => f(key, label, "select", { options, ...extra });

export function tradeSections(setupNames) {
  return [
    { title: "Trade (broker server time)", fields: [
      f("date", "Trade date (broker)", "date"), f("entryTime", "Entry time", "time"), f("exitTime", "Exit time", "time"), f("exitDate", "Exit date", "date", { hint: "Only if it closed on another day" }),
      sel("dir", "Direction", L.direction), sel("session", "Session", L.session, { hint: "Blank = picked from your session hours" }),
      f("entry", "Entry price", "number"), f("exit", "Exit price", "number"), f("sl", "Initial stop loss", "number", { hint: "Not a moved stop" }), f("tp", "Take profit", "number"),
      f("lots", "Lots", "number"), sel("closeReason", "Close reason", L.closeReason),
      f("setup", "Setup name", "combo", { options: setupNames }), sel("followedPlan", "Followed trading plan", L.yesno, { hint: "Yes only if every rule was followed" }),
      f("mistakes", "Mistake tags", "tags", { options: L.mistake.filter(x => x && x !== "None"), wide: true })] },
    { title: "Setup details", fold: true, fields: [
      sel("version", "Strategy version", L.version), sel("liqSweep", "Liquidity sweep", L.yesno), sel("liqType", "Liquidity type", L.liqType), sel("bos", "BOS", L.yesno), sel("choch", "CHOCH", L.yesno),
      sel("fvg", "FVG present", L.yesno), sel("ob", "Order block", L.yesno), sel("retest", "Retest confirmation", L.yesno),
      f("quality", "Setup quality (1-10)", "number", { step: "1", hint: "Grade before the outcome" }), f("entryConfirm", "Entry confirmation", "text", { wide: true })] },
    { title: "Market context", fold: true, fields: [
      sel("htfBias", "HTF bias", L.bias), sel("s1h", "1H structure", L.structure), sel("s15m", "15M structure", L.structure), sel("s5m", "5M structure", L.structure),
      sel("marketCond", "Market condition", L.marketCond), f("newsEvent", "News event", "text"), f("liquidityZone", "Liquidity zone in play", "text", { wide: true })] },
    { title: "Psychology and review", fold: true, fields: [
      sel("emoBefore", "Emotion before", L.emotion), sel("emoDuring", "Emotion during", L.emotion), sel("emoAfter", "Emotion after", L.emotion),
      sel("fomo", "FOMO", L.yesno), sel("revenge", "Revenge trade", L.yesno), sel("earlyEntry", "Early entry", L.yesno), sel("earlyExit", "Early exit", L.yesno),
      sel("slMod", "SL modified", L.yesno), sel("tpMod", "TP modified", L.yesno), sel("reviewed", "Reviewed", L.yesno, { hint: "Yes once you wrote the review below" }),
      f("lessons", "Lessons learned", "textarea"), f("improve", "Improvement action", "textarea"), f("note", "Note", "textarea")] },
  ];
}

export const SCHEMAS = {
  goals: { coll: "goals", title: "Goal", sections: [{ fields: [f("name", "Goal", "text", { wide: true }), f("metric", "Measure", "text"), f("target", "Target", "number"), f("period", "Period", "text")] }] },
  daily: { coll: "daily", title: "Daily observation", id: d => "d" + (d.date || "").replaceAll("-", ""), sections: [
    { title: "Plan and review", fields: [f("date", "Date", "date"), sel("planBias", "Bias for today", L.bias), f("planLevels", "Key levels", "text", { wide: true }), f("planNews", "News today", "text", { wide: true }),
      f("plan", "Plan for the day", "textarea"), sel("planFollowedDay", "Followed the plan today", L.yesno), f("dayReview", "Evening review", "textarea"),
      f("sleep", "Sleep last night (hours)", "number"), f("energy", "Energy (1-5)", "number", { step: "1" }), sel("mood", "Mood", L.emotion)] },
    { title: "Market observation", fold: true, fields: [f("asianHigh", "Asian high", "number"), f("asianLow", "Asian low", "number"), f("londonHigh", "London high", "number"), f("londonLow", "London low", "number"),
      f("nyHigh", "New York high", "number"), f("nyLow", "New York low", "number"), f("pdh", "Previous day high", "number"), f("pdl", "Previous day low", "number"),
      f("pwh", "Previous week high", "number"), f("pwl", "Previous week low", "number"), f("atr", "ATR", "number"),
      sel("firstExp", "First expansion", L.firstExp), sel("reversal", "Reversal occurred", L.yesno), sel("sessExp", "Session expansion", L.sessExp),
      f("sweeps", "Major liquidity sweeps", "text", { wide: true }), f("news", "News events", "text", { wide: true }), f("structure", "Market structure changes", "text", { wide: true }),
      f("behaviour", "Observed behaviour", "textarea"), f("notes", "Research notes", "textarea"), f("link", "Screenshot URL", "url")] }] },
  news: { coll: "news", title: "News event", sections: [
    { fields: [f("date", "Date", "date"), f("event", "Event", "combo", { options: L.newsEvent }), sel("currency", "Currency", L.currency), sel("impact", "Impact", L.impact),
      f("forecast", "Forecast", "number"), f("previous", "Previous", "number"), f("actual", "Actual", "number"),
      sel("dirBefore", "Gold direction before", L.updown), sel("dirAfter", "Gold direction after", L.updown),
      f("preRange", "Pre-news range", "number"), f("postRange", "Post-news range", "number"), f("spreadExp", "Spread expansion", "number"),
      sel("volatility", "Volatility", L.volatility), sel("sweep", "Liquidity sweep", L.yesno), sel("reversal", "Reversal", L.yesno),
      f("notes", "Research notes", "textarea"), f("link", "Source URL", "url")] }] },
  hypotheses: { coll: "hypotheses", title: "Hypothesis", sections: [
    { fields: [f("name", "Hypothesis", "text", { wide: true }), sel("evidence", "Evidence level (your claim)", L.evidence), f("conclusion", "Conclusion", "textarea"), f("notes", "Notes", "textarea")] }] },
  events: { coll: "events", title: "Research event", sections: [
    { fields: [f("date", "Date", "date"), sel("session", "Session", L.session), sel("marketCond", "Market condition", L.marketCond), f("eventType", "Hypothesis tested", "combo", { options: [] }),
      sel("dir", "Direction", L.evDir), f("prevVol", "Previous volatility", "number"), f("range", "Range size", "number"), f("sweepSize", "Sweep size", "number"),
      f("dispSize", "Displacement size", "number"), f("timeConf", "Time to confirmation (min)", "number"), sel("retest", "Retest occurred", L.yesno),
      f("mfe", "MFE", "number"), f("mae", "MAE", "number"), sel("outcome", "Outcome", L.outcome), f("r", "R-multiple", "number"),
      f("notes", "Research notes", "textarea"), f("link", "Screenshot URL", "url")] }] },
  backtests: { coll: "backtests", title: "Backtest record", sections: [
    { fields: [f("date", "Date", "date"), sel("version", "Strategy version", L.version), sel("timeframe", "Timeframe", L.timeframe), f("setup", "Setup", "combo", { options: [] }),
      f("entry", "Entry", "number"), f("sl", "Stop loss", "number"), f("target", "Target", "number"), sel("result", "Result", L.btResult),
      f("r", "R-multiple (override)", "number", { hint: "Blank = derived from result and target" }), f("mfe", "MFE", "number"), f("mae", "MAE", "number"),
      sel("exec", "Execution assumption", L.execAssump), f("spread", "Spread assumption (price units)", "number"), f("commission", "Commission (price units)", "number"),
      f("notes", "Notes", "textarea"), f("link", "Screenshot URL", "url")] }] },
  setups: { coll: "setups", title: "Setup", sections: [
    { fields: [f("name", "Setup name", "text", { wide: true }), sel("version", "Strategy version", L.version), sel("evidence", "Evidence level (your claim)", L.evidence),
      f("description", "Description", "textarea"), f("conditions", "Required market conditions", "textarea"), f("htf", "Higher timeframe context", "textarea"),
      f("liquidity", "Liquidity requirements", "textarea"), f("entryConfirm", "Entry confirmation", "textarea"), f("slLogic", "Stop loss logic", "textarea"),
      f("tpLogic", "Target logic", "textarea"), f("invalidation", "Invalidation conditions", "textarea"), f("link", "Example screenshot URL", "url")] }] },
};
