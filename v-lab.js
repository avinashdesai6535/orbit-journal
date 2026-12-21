// Thin entry for the Gold Market Structure Lab. The heavy code (engine, chart library) is loaded
// only when this page is opened, so every other page loads exactly as fast as before.
import { h, clear } from "./ui.js";

let inst = null, token = 0;
export const labView = {
  title: "Gold Lab",
  sub: () => "Live market structure on XAUUSD: swings, BOS, CHoCH, FVG, order blocks, liquidity and rule-based trade ideas. Detected automatically from closed candles.",
  render(root) {
    if (inst) { inst.destroy(); inst = null; }
    const my = ++token;
    root.append(h("div", { class: "card" }, h("div", { class: "empty" }, h("b", {}, "Loading the lab"), "Chart library and detection engine are loading.")));
    import("./lab/view.js").then(async m => {
      if (my !== token) return;
      clear(root);
      inst = await m.mount(root);
      if (my !== token && inst) { inst.destroy(); inst = null; }
    }).catch(e => {
      console.error(e); if (my !== token) return; clear(root);
      root.append(h("div", { class: "banner bad" }, h("b", {}, "The lab could not start."), h("span", {}, String((e && e.message) || e))));
    });
  },
  leave() { token++; if (inst) { inst.destroy(); inst = null; } }
};
