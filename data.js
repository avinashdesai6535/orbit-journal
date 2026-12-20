import { S } from "./state.js";
import { toast } from "./ui.js";
function fail(e) {
  const code = e && e.code;
  toast(code === "invalid_argument" ? "You have view-only access, so this could not be saved." : code === "quota_exceeded" ? "Storage is full. Delete old records or export first." : "Could not save. Try again in a moment.", "bad");
  console.error(e);
}
export async function saveDoc(coll, id, obj) {
  if (!S.db) { toast("Saving is not available in this view. Open the page inside Claude.", "bad"); return false; }
  try { await S.db.doc(`${coll}/${id}`).set(obj); return true; } catch (e) { fail(e); return false; }
}
export async function removeDoc(coll, id) {
  if (!S.db) return false;
  try { await S.db.doc(`${coll}/${id}`).delete(); return true; } catch (e) { fail(e); return false; }
}
export async function saveSettings(obj) {
  if (!S.db) { toast("Saving is not available in this view.", "bad"); return false; }
  try { await S.db.doc("config/settings").set(obj); return true; } catch (e) { fail(e); return false; }
}
export const rawById = (coll, id) => S.data[coll].find(r => r.id === id);
// Keep unknown stored fields, replace the ones the form controls, drop ones the user cleared.
export function mergeForm(existing, formKeys, values) {
  const o = {}; if (existing) for (const [k, v] of Object.entries(existing)) if (k !== "id" && !formKeys.includes(k)) o[k] = v;
  return { ...o, ...values };
}
