// Live feed adapter (WebSocket) with auto-reconnect. DISABLED until a proxy URL is configured.
// The API key must stay on the server: point `url` at YOUR proxy, which holds the key and relays
// JSON messages {"t": unixSeconds, "p": price}. No key is ever stored in the browser.
export class LiveFeed {
  constructor({ url, backoff = [1000, 2000, 4000, 8000, 15000], WS, onTick, onStatus, parse, staleMs = 20000 }) {
    this.urls = (Array.isArray(url) ? url : [url]).filter(Boolean); this.url = this.urls[0]; this.parse = parse || null; this.staleMs = staleMs; this.rot = 0; this.backoff = backoff; this.WS = WS || (typeof WebSocket !== "undefined" ? WebSocket : null);
    this.onTick = onTick; this.onStatus = onStatus || (() => {}); this.tries = 0; this.closed = false; this.ws = null; this.timer = null; this.wd = null; this.lastMsg = 0;
  }
  get configured() { return !!this.url; }
  start() {
    if (!this.configured) { this.onStatus("off", "Live feed not configured"); return; }
    if (!this.WS) { this.onStatus("off", "WebSocket not available"); return; }
    this.closed = false; this._open();
  }
  _open() {
    this.onStatus("connecting", this.tries ? `Reconnecting (try ${this.tries})` : "Connecting");
    let ws;
    try { ws = new this.WS(this.urls[this.rot % this.urls.length]); } catch (e) { this._retry(); return; }
    this.ws = ws;
    ws.onopen = () => { this.tries = 0; this.lastMsg = Date.now(); this.onStatus("live", "Live"); this._watch(); };
    ws.onmessage = ev => {
      this.lastMsg = Date.now();
      try { const arr = this.parse ? this.parse(ev.data) : (m => Array.isArray(m) ? m : [m])(JSON.parse(ev.data)); for (const x of arr) if (x && Number.isFinite(+x.t) && Number.isFinite(+x.p)) this.onTick(+x.t, +x.p); } catch (e) { /* ignore malformed */ }
    };
    ws.onclose = () => { clearInterval(this.wd); if (!this.closed) this._retry(); };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
  }
  _watch() { clearInterval(this.wd); this.wd = setInterval(() => { if (Date.now() - this.lastMsg > this.staleMs && this.ws) { this.onStatus("stale", `No data for ${Math.round(this.staleMs / 1000)} s`); try { this.ws.close(); } catch (e) {} } }, 5000); }
  _retry() {
    if (this.closed) return;
    const d = this.backoff[Math.min(this.tries, this.backoff.length - 1)]; this.tries++; this.rot++;
    this.onStatus("down", `Disconnected. Retry in ${Math.round(d / 1000)} s`);
    clearTimeout(this.timer); this.timer = setTimeout(() => this._open(), d);
  }
  stop() { this.closed = true; clearTimeout(this.timer); clearInterval(this.wd); try { this.ws && this.ws.close(); } catch (e) {} this.onStatus("off", "Stopped"); }
}
