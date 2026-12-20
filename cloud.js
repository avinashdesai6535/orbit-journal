// Cloud mode: sign-in plus data stored in the user's own Firebase (Firestore) account area.
// Active only when firebase-config.js has real values. Otherwise standalone.js (local mode) keeps working.
(function () {
  var cfg = window.ORBIT_FIREBASE;
  if (!cfg || !cfg.apiKey || /PASTE_/.test(cfg.apiKey + cfg.projectId + cfg.appId)) return;
  window.__ORBIT_CLOUD = true; window.__ORBIT_LOCAL = false;
  var V = "10.12.2", B = "https://www.gstatic.com/firebasejs/" + V + "/";
  var local = window.claude;
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  /* ---------- login screen ---------- */
  var css = "#lg{position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;padding:20px;background:radial-gradient(900px 500px at 70% -10%,#13304f,#070f1a 60%);font-family:Manrope,system-ui,sans-serif;color:#e8eef6}" +
    "#lg .c{width:100%;max-width:380px;background:rgba(14,27,43,.92);border:1px solid #23405f;border-radius:18px;padding:26px 22px;box-shadow:0 30px 80px -20px #000}" +
    "#lg img{width:56px;height:56px;border-radius:12px;display:block;margin:0 auto 10px}#lg h1{margin:0;text-align:center;font-size:24px;letter-spacing:.14em;color:#e8c26a}" +
    "#lg p{margin:6px 0 18px;text-align:center;color:#8fa4bb;font-size:13px}#lg input{width:100%;box-sizing:border-box;margin:0 0 10px;padding:12px;border-radius:10px;border:1px solid #2b4a6b;background:#091524;color:#e8eef6;font-size:16px}" +
    "#lg button{width:100%;padding:12px;border-radius:10px;border:1px solid #2b4a6b;background:#12243a;color:#e8eef6;font-weight:700;font-size:15px;cursor:pointer;margin-bottom:10px}" +
    "#lg button.go{background:linear-gradient(180deg,#f0cf7c,#d9ae45);color:#1a1405;border:0}#lg .m{font-size:12.5px;color:#8fa4bb;text-align:center;margin-top:4px}#lg .m a{color:#e8c26a;cursor:pointer;text-decoration:underline}" +
    "#lg .e{color:#ff8a80;font-size:13px;min-height:18px;margin-bottom:6px;text-align:center}#lg hr{border:0;border-top:1px solid #23405f;margin:12px 0}";
  function el(t, a, kids) { var e = document.createElement(t); for (var k in (a || {})) e[k] = a[k]; (kids || []).forEach(function (c) { e.append(c); }); return e; }
  var overlay = null;
  function showLogin(api) {
    if (!overlay) {
      var st = el("style"); st.textContent = css; document.head.append(st);
      var mode = "in";
      var em = el("input", { type: "email", placeholder: "Email", autocomplete: "email", autocapitalize: "none", spellcheck: false }); em.setAttribute("autocorrect", "off");
      var pw = el("input", { type: "password", placeholder: "Password (min 6 characters)", autocomplete: "current-password", autocapitalize: "none", spellcheck: false }); pw.setAttribute("autocorrect", "off");
      var sh = el("a", { textContent: "Show password" }); sh.style.cssText = "display:block;text-align:right;font-size:12.5px;color:#e8c26a;cursor:pointer;margin:-4px 0 10px;text-decoration:underline"; sh.onclick = function () { pw.type = pw.type === "password" ? "text" : "password"; sh.textContent = pw.type === "password" ? "Show password" : "Hide password"; };
      var err = el("div", { className: "e" });
      var go = el("button", { className: "go", textContent: "Sign in" });
      var sw = el("a", { textContent: "Create account" });
      var fg = el("a", { textContent: "Forgot password?" });
      var g = el("button", { textContent: "Continue with Google" });
      var msg = function (e) {
        var c = (e && e.code) || "";
        return /invalid-credential|wrong-password|user-not-found/.test(c) ? "Email or password is wrong." : /email-already/.test(c) ? "This email already has an account. Use Sign in." : /weak-password/.test(c) ? "Password needs at least 6 characters." : /invalid-email/.test(c) ? "Enter a valid email." : /network/.test(c) ? "No internet connection." : /popup|cancel/.test(c) ? "Sign-in window was closed." : /unauthorized-domain/.test(c) ? "This site address is not allowed in Firebase yet (Authorized domains)." : /operation-not-allowed/.test(c) ? "This sign-in method is not enabled in Firebase." : /too-many/.test(c) ? "Too many attempts. Wait a few minutes." : "Could not sign in: " + (c || (e && e.message) || "unknown error");
      };
      var run = async function (f) { err.textContent = ""; try { await f(); } catch (e) { err.textContent = msg(e); } };
      go.onclick = function () { run(function () { return mode === "in" ? api.signIn(em.value.trim().toLowerCase(), pw.value) : api.signUp(em.value.trim().toLowerCase(), pw.value); }); };
      pw.onkeydown = function (e) { if (e.key === "Enter") go.onclick(); };
      g.onclick = function () { run(api.google); };
      fg.onclick = function () { run(async function () { if (!em.value.trim()) throw { code: "auth/invalid-email" }; await api.reset(em.value.trim()); err.style.color = "#8fe0a8"; err.textContent = "Password reset email sent."; }); };
      sw.onclick = function () { mode = mode === "in" ? "up" : "in"; go.textContent = mode === "in" ? "Sign in" : "Create account"; sw.textContent = mode === "in" ? "Create account" : "I already have an account"; pw.autocomplete = mode === "in" ? "current-password" : "new-password"; err.textContent = ""; };
      overlay = el("div", { id: "lg" }, [el("div", { className: "c" }, [el("img", { src: "logo.jpg", alt: "" }), el("h1", { textContent: "ORBIT" }), el("p", { textContent: "Sign in to see your journal on any device" }), em, pw, sh, err, go, g, el("hr"), el("div", { className: "m" }, [sw, document.createTextNode("  ·  "), fg])])]);
    }
    if (!overlay.isConnected) document.body.append(overlay);
  }
  function hideLogin() { if (overlay && overlay.isConnected) overlay.remove(); }
  function whenBody(f) { if (document.body) f(); else document.addEventListener("DOMContentLoaded", f); }

  /* ---------- firebase ---------- */
  var fb = null, authApi = null, userP = null;
  async function boot() {
    var A = await import(B + "firebase-app.js"), AU = await import(B + "firebase-auth.js"), FS = await import(B + "firebase-firestore.js");
    var app = A.initializeApp(cfg), auth = AU.getAuth(app), fs;
    try { fs = FS.initializeFirestore(app, { localCache: FS.persistentLocalCache({ tabManager: FS.persistentMultipleTabManager() }) }); }
    catch (e) { fs = FS.getFirestore(app); }
    fb = { auth: auth, fs: fs, FS: FS, AU: AU };
    authApi = {
      // Phone keyboards often add a trailing space to a typed word. Sign-in tries the trimmed password first, then with one trailing space (old accounts made on a phone).
      signIn: function (e, p) {
        var t = p.trim();
        return AU.signInWithEmailAndPassword(auth, e, t).catch(function (err) {
          if (err && /invalid-credential|wrong-password/.test(err.code || "")) {
            var alts = [t + " ", p].filter(function (x, i, a) { return x !== t && a.indexOf(x) === i; });
            return alts.reduce(function (pr, alt) { return pr.catch(function () { return AU.signInWithEmailAndPassword(auth, e, alt); }); }, Promise.reject(err)).catch(function () { throw err; });
          }
          throw err;
        });
      },
      signUp: function (e, p) { return AU.createUserWithEmailAndPassword(auth, e, p.trim()); },
      google: function () { return AU.signInWithPopup(auth, new AU.GoogleAuthProvider()); },
      reset: function (e) { return AU.sendPasswordResetEmail(auth, e); },
      out: function () { return AU.signOut(auth); }
    };
    return new Promise(function (res) {
      AU.onAuthStateChanged(auth, function (u) {
        if (u) { whenBody(hideLogin); res(u); } else { whenBody(function () { showLogin(authApi); }); }
      });
    });
  }
  var started = null;
  function start() { return started || (started = boot()); }
  window.__orbitSignOut = async function () { if (authApi) { await authApi.out(); location.reload(); } };

  function mk(u) {
    var FS = fb.FS, fs = fb.fs, base = "users/" + u.uid + "/";
    var snapOf = function (s) { return { id: s.id, exists: s.exists(), data: function () { return s.exists() ? clone(s.data()) : undefined; }, metadata: { fromCache: s.metadata.fromCache } }; };
    var dref = function (p) { return FS.doc(fs, base + p); };
    return {
      doc: function (p) {
        return {
          get: async function () { return snapOf(await FS.getDoc(dref(p))); },
          set: async function (d) { await FS.setDoc(dref(p), clone(d)); },
          update: async function (d) { await FS.setDoc(dref(p), clone(d), { merge: true }); },
          delete: async function () { await FS.deleteDoc(dref(p)); },
          onSnapshot: function (next, errf) { return FS.onSnapshot(dref(p), { includeMetadataChanges: true }, function (s) { next(snapOf(s)); }, errf || function (e) { console.error(e); }); }
        };
      },
      collection: function (c) {
        return {
          onSnapshot: function (next, errf) {
            return FS.onSnapshot(FS.collection(fs, base + c), { includeMetadataChanges: true }, function (qs) {
              var docs = qs.docs.map(snapOf); next({ docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: qs.metadata.fromCache } });
            }, errf || function (e) { console.error(e); });
          }
        };
      }
    };
  }
  var dbP = null;
  window.claude = {
    use: async function (name) {
      if (name === "db") { if (!dbP) dbP = start().then(mk); return dbP; }
      if (name === "user") return { can: async function () { return true; } };
      return local.use(name);
    }
  };
})();
