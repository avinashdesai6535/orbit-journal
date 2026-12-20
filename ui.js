// Small DOM helpers. Everything is built with textContent, never innerHTML.
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
export const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

let cur = "$";
export const setCurrency = c => { cur = ({ USD: "$", EUR: "€", GBP: "£", INR: "₹" })[c] || (c + " "); };
export const money = (v, sign) => v == null || Number.isNaN(v) ? "" : (v < 0 ? "-" : sign && v > 0 ? "+" : "") + cur + Math.abs(v).toFixed(2);
export const num = (v, d = 2) => v == null || Number.isNaN(v) ? "" : Number(v).toFixed(d);
export const pct = (v, d = 1) => v == null || Number.isNaN(v) ? "" : (v * 100).toFixed(d) + "%";
export const rfmt = v => v == null || Number.isNaN(v) ? "" : (v > 0 ? "+" : "") + v.toFixed(2) + "R";
export const tone = v => v == null || v === 0 ? "" : v > 0 ? "pos" : "neg";
export const pill = (text, kind = "mut") => h("span", { class: "pill " + kind }, text);
export const resultPill = r => r ? pill(r, r === "Win" ? "good" : r === "Loss" ? "bad" : "mut") : "";

// ---- modal state is shared so live data updates do not redraw under an open dialog
export const UI = { modals: 0 };
export function openModal({ title, body, footer, narrow, onClose }) {
  const root = $("#modal-root");
  const prevFocus = document.activeElement;
  const scrim = h("div", { class: "scrim", role: "dialog", "aria-modal": "true", "aria-label": title });
  const close = () => { if (!scrim.isConnected) return; scrim.remove(); UI.modals--; onClose && onClose(); prevFocus && prevFocus.focus && prevFocus.focus(); };
  const x = h("button", { class: "btn ghost sm", onclick: close, "aria-label": "Close" }, "Close");
  const box = h("div", { class: "modal" + (narrow ? " narrow" : "") },
    h("div", { class: "modal-h" }, h("h2", {}, title), x),
    h("div", { class: "modal-b" }, body),
    footer ? h("div", { class: "modal-f" }, footer) : null);
  scrim.append(box);
  scrim.addEventListener("mousedown", e => { if (e.target === scrim) scrim._down = true; });
  scrim.addEventListener("mouseup", e => { if (e.target === scrim && scrim._down) close(); scrim._down = false; });
  scrim.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  root.append(scrim); UI.modals++;
  x.focus();
  return { close, box };
}
export function toast(msg, kind = "") {
  const t = h("div", { class: "toast " + kind }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), kind === "bad" ? 7000 : 3500);
}
export function confirmBox(title, text, okLabel, onOk) {
  const m = openModal({
    title, narrow: true, body: h("p", {}, text),
    footer: [h("button", { class: "btn", onclick: () => m.close() }, "Cancel"),
      h("button", { class: "btn danger", onclick: () => { m.close(); onOk(); } }, okLabel)],
  });
}

// ---- forms
const TYPES = { number: "number", date: "date", time: "time", url: "url", text: "text" };
export function makeField(def, val) {
  const id = "f-" + def.key;
  let ctl;
  if (def.type === "textarea") ctl = h("textarea", { id, rows: 3 });
  else if (def.type === "tags") {
    ctl = h("div", { id, class: "tags", role: "group", "aria-label": def.label });
    const on = new Set(Array.isArray(val) ? val : []);
    (def.options || []).forEach(o => { const b = h("button", { type: "button", class: "tag" + (on.has(o) ? " on" : ""), "aria-pressed": on.has(o) ? "true" : "false" }, o);
      b.addEventListener("click", () => { const x = !b.classList.contains("on"); b.classList.toggle("on", x); b.setAttribute("aria-pressed", x ? "true" : "false"); ctl.dispatchEvent(new Event("input", { bubbles: true })); }); ctl.append(b); });
    ctl._get = () => { const a = [...ctl.querySelectorAll(".tag.on")].map(b => b.textContent); return a.length ? a : undefined; };
    ctl.dataset.key = def.key; ctl.dataset.type = "tags";
    const kids2 = [h("label", { for: id }, def.label), ctl]; if (def.hint) kids2.push(h("span", { class: "hint" }, def.hint));
    return h("div", { class: "field wide" }, kids2);
  }
  else if (def.type === "select") ctl = h("select", { id }, h("option", { value: "" }, "-"), (def.options || []).map(o => h("option", { value: o }, o)));
  else {
    ctl = h("input", { id, type: TYPES[def.type || "text"] || "text", autocomplete: "off" });
    if (def.type === "number") ctl.setAttribute("step", def.step || "any");
    if (def.type === "time") ctl.setAttribute("step", "1");
    if (def.type === "combo") { ctl.setAttribute("list", id + "-dl"); }
  }
  ctl.dataset.key = def.key; ctl.dataset.type = def.type || "text";
  if (val !== undefined && val !== null) ctl.value = val;
  const kids = [h("label", { for: id }, def.label), ctl];
  if (def.type === "combo") kids.push(h("datalist", { id: id + "-dl" }, (def.options || []).map(o => h("option", { value: o }))));
  if (def.hint) kids.push(h("span", { class: "hint" }, def.hint));
  return h("div", { class: "field" + (def.wide || def.type === "textarea" ? " wide" : "") }, kids);
}
export function readValue(ctl) {
  if (ctl._get) return ctl._get();
  let v = ctl.value;
  if (v === "" || v == null) return undefined;
  if (ctl.dataset.type === "number") { const n = Number(v); return Number.isNaN(n) ? undefined : n; }
  if (ctl.dataset.type === "time" && v.length === 5) v += ":00";
  return typeof v === "string" ? v.trim() : v;
}
export function buildForm(sections, values, onChange) {
  const root = h("div");
  for (const sec of sections) {
    const grid = h("div", { class: "fgrid" }, sec.fields.map(d => makeField(d, values ? values[d.key] : undefined)));
    if (sec.fold) {
      const filled = sec.fields.some(d => values && values[d.key] != null && values[d.key] !== "");
      root.append(h("details", { class: "fsec fold", open: filled ? "" : null }, h("summary", {}, sec.title, h("span", { class: "mut" }, " optional")), grid));
    } else root.append(h("div", { class: "fsec" }, sec.title ? h("h3", {}, sec.title) : null, grid));
  }
  const get = () => { const o = {}; root.querySelectorAll("[data-key]").forEach(c => { const v = readValue(c); if (v !== undefined) o[c.dataset.key] = v; }); return o; };
  if (onChange) { root.addEventListener("input", () => onChange(get())); root.addEventListener("change", () => onChange(get())); }
  return { el: root, get };
}

// ---- tables
export function table(cols, rows, opts = {}) {
  if (!rows.length) return h("div", { class: "tbl-wrap" }, h("div", { class: "empty" }, h("b", {}, opts.emptyTitle || "Nothing here yet"), opts.emptyText || ""));
  const tb = h("tbody", {}, rows.map(r => {
    const tr = h("tr", { class: opts.onRow ? "click" : "", tabindex: opts.onRow ? "0" : null });
    if (opts.onRow) { tr.addEventListener("click", () => opts.onRow(r)); tr.addEventListener("keydown", e => { if (e.key === "Enter") opts.onRow(r); }); }
    cols.forEach(c => { const v = c.cell(r); tr.append(h("td", { class: (c.cls || "") + (c.wrap ? " wrap" : "") + (c.hm ? " hm" : ""), "data-l": c.h }, v)); });
    return tr;
  }));
  return h("div", { class: "tbl-wrap" }, h("table", { class: "tbl" + (opts.stack === false ? "" : " stack") }, h("thead", {}, h("tr", {}, cols.map(c => h("th", { class: (c.cls || "") + (c.hm ? " hm" : "") }, c.h)))), tb));
}
export const kpi = (label, value, sub, cls = "") => h("div", { class: "kpi" }, h("div", { class: "l" }, label), h("div", { class: "v " + cls }, value), sub ? h("div", { class: "s" }, sub) : null);
export const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
