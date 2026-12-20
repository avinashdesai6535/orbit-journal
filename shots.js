import { S } from "./state.js";
import { h, clear, toast } from "./ui.js";
import { saveDoc, removeDoc } from "./data.js";

const MAX = 3, LIMIT = 650000;
function fit(file, maxW, q) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const k = Math.min(1, maxW / img.width), c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q)); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("not an image")); };
    img.src = url;
  });
}
export async function compress(file) {
  let w = 1100, q = 0.68, out = await fit(file, w, q);
  while (out.length > 230000 && w > 500) { w -= 150; q = Math.max(0.5, q - 0.05); out = await fit(file, w, q); }
  return out;
}
// Screenshot strip for one trade. Images live in their own record so the trade list stays light.
export function shotsBlock(tradeId, { editable = true } = {}) {
  let images = [], loaded = !tradeId;
  const strip = h("div", { class: "shots" }), msg = h("span", { class: "hint" });
  const draw = () => {
    clear(strip);
    images.forEach((src, i) => {
      const im = h("img", { src, alt: "Trade screenshot " + (i + 1), loading: "lazy" });
      im.addEventListener("click", () => window.open && showFull(src));
      strip.append(h("div", { class: "shot" }, im, editable ? h("button", { type: "button", class: "shot-x", "aria-label": "Remove screenshot", onclick: () => { images.splice(i, 1); draw(); } }, "x") : null));
    });
    if (!images.length && loaded) strip.append(h("span", { class: "mut" }, editable ? "No screenshots yet." : "No screenshots."));
  };
  const add = async files => {
    for (const f of files) {
      if (images.length >= MAX) { toast(`Up to ${MAX} screenshots per trade.`, "bad"); break; }
      if (!/^image\//.test(f.type)) continue;
      try { images.push(await compress(f)); } catch { toast("Could not read that image.", "bad"); }
    }
    if (images.join("").length > LIMIT) { images.pop(); toast("Too much image data for one trade. Remove one first.", "bad"); }
    draw();
  };
  const input = h("input", { type: "file", accept: "image/*", multiple: true, "aria-label": "Add screenshots", onchange: e => { add([...e.target.files]); e.target.value = ""; } });
  const el = h("div", { class: "field wide" }, h("label", {}, "Screenshots"), strip,
    editable ? h("div", { class: "shot-add" }, input, h("span", { class: "hint" }, "Choose files, or click here and paste an image (Ctrl+V).")) : null, msg);
  if (editable) el.addEventListener("paste", e => { const fs = [...(e.clipboardData?.files || [])].filter(f => /^image\//.test(f.type)); if (fs.length) { e.preventDefault(); add(fs); } });
  const ready = (async () => {
    if (tradeId && S.db) { try { const s = await S.db.doc("shots/" + tradeId).get(); if (s.exists) images = [...(s.data().images || [])]; } catch { } }
    loaded = true; draw();
  })();
  draw();
  return { el, ready, get: () => images, set: v => { images = v; draw(); },
    save: async id => { if (!editable) return true; if (images.length) return saveDoc("shots", id, { images }); return removeDoc("shots", id); } };
}
function showFull(src) {
  const sc = h("div", { class: "scrim", role: "dialog", "aria-label": "Screenshot", onclick: () => sc.remove() }, h("img", { src, alt: "Screenshot", style: { maxWidth: "96vw", maxHeight: "92vh", borderRadius: "10px" } }));
  document.getElementById("modal-root").append(sc);
}
