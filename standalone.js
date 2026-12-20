// Local-only data layer. It gives the page the same small "claude" API the Claude-hosted version uses,
// but everything is kept in this browser (IndexedDB). Nothing is sent to any server.
(function () {
  window.__ORBIT_LOCAL = true;
  var DB = "orbit-journal", STORE = "docs";
  function open() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore(STORE); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  var cache = null, idb = null, subs = [];
  var ready = (async function () {
    idb = await open(); cache = {};
    await new Promise(function (res, rej) {
      var tx = idb.transaction(STORE, "readonly"), c = tx.objectStore(STORE).openCursor();
      c.onsuccess = function () { var cur = c.result; if (cur) { cache[cur.key] = cur.value; cur.continue(); } else res(); };
      c.onerror = function () { rej(c.error); };
    });
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  })();
  function put(path, val) {
    return new Promise(function (res, rej) {
      var tx = idb.transaction(STORE, "readwrite"), s = tx.objectStore(STORE);
      if (val === undefined) s.delete(path); else s.put(val, path);
      tx.oncomplete = function () { res(); }; tx.onerror = function () { var e = new Error("storage"); e.code = tx.error && tx.error.name === "QuotaExceededError" ? "quota_exceeded" : "storage"; rej(e); };
    });
  }
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  function fire() { subs.slice().forEach(function (f) { try { f(); } catch (e) { console.error(e); } }); }
  function docSnap(p) { var d = cache[p]; return { id: p.split("/").pop(), exists: d !== undefined, data: function () { return d === undefined ? undefined : clone(d); }, metadata: { fromCache: false } }; }
  function colDocs(c) { return Object.keys(cache).filter(function (p) { return p.indexOf(c + "/") === 0 && p.split("/").length === 2; }).sort().map(docSnap); }
  var db = {
    doc: function (p) {
      return {
        get: async function () { return docSnap(p); },
        set: async function (d) { await put(p, clone(d)); cache[p] = clone(d); fire(); },
        update: async function (d) { var n = Object.assign({}, cache[p] || {}, clone(d)); await put(p, n); cache[p] = n; fire(); },
        delete: async function () { await put(p, undefined); delete cache[p]; fire(); },
        onSnapshot: function (next) { var f = function () { next(docSnap(p)); }; subs.push(f); setTimeout(f, 0); return function () { subs = subs.filter(function (x) { return x !== f; }); }; }
      };
    },
    collection: function (c) {
      return { onSnapshot: function (next) { var f = function () { var docs = colDocs(c); next({ docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }); }; subs.push(f); setTimeout(f, 0); return function () { subs = subs.filter(function (x) { return x !== f; }); }; } };
    }
  };
  var downloads = {
    save: async function (o) {
      var blob = new Blob([o.data], { type: /\.xlsx$/i.test(o.filename) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : /\.json$/i.test(o.filename) ? "application/json" : /\.html$/i.test(o.filename) ? "text/html" : "application/octet-stream" });
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = o.filename; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      return { status: "saved" };
    }
  };
  window.claude = {
    use: async function (name) {
      if (name === "db") { await ready; return db; }
      if (name === "user") return { can: async function () { return true; } };
      if (name === "downloads") return downloads;
      var e = new Error("not available here"); e.code = "unavailable"; throw e;
    }
  };
})();
