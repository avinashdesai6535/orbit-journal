// Plain-language (Hinglish) reading of the current chart state. Pure function: it only describes what the engine detected.
// It never predicts and never says a setup will work.
import { KIND_LABEL } from "./engine.js";

const f2 = x => x.toFixed(2);

export function nearest(eng, px) {
  const lv = eng.liqs.filter(l => l.endIdx == null && l.state !== "expired");
  const up = lv.filter(l => l.price > px).sort((a, b) => a.price - b.price)[0] || null;
  const dn = lv.filter(l => l.price < px).sort((a, b) => b.price - a.price)[0] || null;
  const live = a => a.filter(z => z.endIdx == null && z.status !== "expired");
  const zones = [...live(eng.fvgs).map(z => ({ ...z, nm: "FVG" })), ...live(eng.obs).map(z => ({ ...z, nm: "OB" }))];
  const buy = zones.filter(z => z.dir === 1 && z.top <= px).sort((a, b) => b.top - a.top)[0] || null;      // support zone just below price
  const sell = zones.filter(z => z.dir === -1 && z.bot >= px).sort((a, b) => a.bot - b.bot)[0] || null;   // resistance zone just above price
  const inside = zones.filter(z => px <= z.top && px >= z.bot)[0] || null;
  return { up, dn, buy, sell, inside };
}

export function explain(eng) {
  if (!eng || !eng.length) return [{ k: "Status", v: "Abhi data load ho raha hai.", cls: "" }];
  const s = eng.state(), px = s.price, n = nearest(eng, px), out = [];
  out.push({ k: "Trend", v: s.trend === 1 ? "Bullish: price higher highs / higher lows bana raha hai." : s.trend === -1 ? "Bearish: price lower highs / lower lows bana raha hai." : "Ranging: clear trend nahi hai, range me hai.", cls: s.trend === 1 ? "up" : s.trend === -1 ? "dn" : "" });
  if (s.lastBreak) out.push({ k: "Last structure break", v: s.lastBreak.type === "choch" ? `CHoCH ${s.lastBreak.dir === 1 ? "bullish" : "bearish"}: purane trend ke against pehla break, trend badal sakta hai (confirm nahi).` : `BOS ${s.lastBreak.dir === 1 ? "bullish" : "bearish"}: trend ka continuation, ${f2(s.lastBreak.level)} ke upar/neeche body close.`, cls: "" });
  if (s.pd) out.push({ k: "Price kahan hai", v: s.pd === "Premium" ? "Premium (range ke upar wale aadhe me): yahan sells ke liye better zone mana jata hai, buys mehenge." : s.pd === "Discount" ? "Discount (range ke neeche wale aadhe me): yahan buys ke liye better zone mana jata hai, sells sasta." : "Equilibrium par.", cls: "" });
  const lv = l => `${KIND_LABEL[l.kind] || l.kind} ${f2(l.price)} (${f2(Math.abs(l.price - px))} door)`;
  out.push({ k: "Upar sabse paas level", v: n.up ? lv(n.up) : "koi unswept level nahi", cls: "" });
  out.push({ k: "Neeche sabse paas level", v: n.dn ? lv(n.dn) : "koi unswept level nahi", cls: "" });
  const zt = z => `${z.nm} ${f2(z.bot)}-${f2(z.top)}`;
  if (n.inside) out.push({ k: "Zone", v: `Price abhi ${zt(n.inside)} ke andar hai (${n.inside.dir === 1 ? "buy" : "sell"} side zone).`, cls: "" });
  else out.push({ k: "Nearest zones", v: `Neeche buy zone: ${n.buy ? zt(n.buy) : "nahi"}. Upar sell zone: ${n.sell ? zt(n.sell) : "nahi"}.`, cls: "" });
  const st = s.setup;
  out.push({ k: "Setup status", v: st.grade === "A+" || st.grade === "B" ? `${st.text}` : st.text, cls: st.grade === "A+" ? "gold" : "" });
  out.push({ k: "Ab kya dekhna hai", v: wait(st, s), cls: "" });
  return out;
}

function wait(st, s) {
  if (st.grade === "A+" || st.grade === "B") return "Entry zone me price ke wapas aane ka wait. SL aur TP chart pe dikh rahe hain. Zone se pehle entry mat maano.";
  if (/swept/.test(st.text)) return "Liquidity sweep ho chuka hai. Ab CHoCH ya BOS (displacement ke saath) ka wait, uske baad FVG/OB me return.";
  return s.sessions.length ? "Abhi koi complete setup nahi. Pehle kisi level ka sweep, phir structure break chahiye. Wait karo." : "Session ke beech ka time hai, setups kam bante hain. Wait karo.";
}
