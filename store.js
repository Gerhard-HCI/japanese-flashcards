/* Progress is kept in this browser first and, when sync is connected, joined with the copy in the owner's Google account. */
(function () {
  "use strict";
  const KEY = "jpfc.v1", DEV = "jpfc.device";
  let mem = { data: {}, dirty: {}, sync: null }, raw = null, ok = true, timer = 0, busy = null, state = "off", note = "";
  const listeners = [];
  const say = () => listeners.forEach((f) => f());

  function refresh() {
    try {
      const now = localStorage.getItem(KEY);
      if (now !== null && now !== raw) { const x = JSON.parse(now); mem = { data: x.data || {}, dirty: x.dirty || {}, sync: x.sync || null }; raw = now; }
      else if (now === null && raw !== null) { mem = { data: {}, dirty: {}, sync: null }; raw = null; }
    } catch (e) { ok = false; }
  }
  function save() {
    try { raw = JSON.stringify(mem); localStorage.setItem(KEY, raw); ok = true; } catch (e) { ok = false; }
  }
  let dev;
  try {
    dev = localStorage.getItem(DEV);
    if (!dev) { dev = Math.random().toString(36).slice(2, 8); localStorage.setItem(DEV, dev); }
  } catch (e) { dev = "x" + Math.random().toString(36).slice(2, 7); ok = false; }
  refresh();
  state = mem.sync ? "waiting" : "off";
  addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) { refresh(); say(); } });

  const get = (k) => mem.data[k];
  function put(changes) {
    refresh();
    for (const k in changes) { mem.data[k] = SRS.merge(mem.data[k], changes[k]); mem.dirty[k] = 1; }
    save(); say(); later(5000);
  }

  /* ---- sync ---- */
  const URL_OK = /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]{20,200}\/exec$/;
  function readAddress(text) {
    text = String(text || "").trim();
    const m = text.match(/#sync=(.+)$/);
    if (m) { try { text = decodeURIComponent(m[1]); } catch (e) { return null; } }
    return URL_OK.test(text) ? text : null;
  }
  function later(ms) { if (mem.sync) { clearTimeout(timer); timer = setTimeout(sync, ms); } }
  async function call(url, body, keepalive) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 25000);
    try {
      // text/plain keeps this a simple request, which is the only kind the script can answer
      const r = await fetch(url, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain;charset=utf-8" }, credentials: "omit", redirect: "follow", signal: stop.signal, keepalive: !!keepalive });
      const x = JSON.parse(await r.text());
      if (!x || !x.ok) throw new Error((x && x.error) || "bad answer");
      return x;
    } finally { clearTimeout(t); }
  }
  async function once() {
    refresh();
    const s = mem.sync; if (!s) return;
    const sent = {};
    for (const k in mem.dirty) if (mem.data[k]) sent[k] = mem.data[k];
    const x = await call(s.url, { rev: s.rev || 0, id: s.id || "", put: sent });
    refresh();
    if (!mem.sync || mem.sync.url !== s.url) return;
    if (s.id && x.id !== s.id) { // a different or emptied store: send everything again
      mem.sync = { url: s.url, id: x.id, rev: 0, last: s.last };
      for (const k in mem.data) mem.dirty[k] = 1;
      save(); return once();
    }
    for (const k in sent) if (SRS.canon(mem.data[k]) === SRS.canon(sent[k])) delete mem.dirty[k];
    for (const k in x.data) {
      const joined = SRS.merge(mem.data[k], x.data[k]);
      if (SRS.canon(joined) !== SRS.canon(x.data[k])) mem.dirty[k] = 1; else delete mem.dirty[k];
      mem.data[k] = joined;
    }
    mem.sync = { url: s.url, id: x.id, rev: x.rev, last: Date.now() };
    save();
  }
  function sync() {
    if (!mem.sync) return Promise.resolve(false);
    if (busy) { later(1500); return busy; }
    clearTimeout(timer);
    state = "busy"; say();
    busy = once().then(() => { state = "ok"; note = ""; return true; }, (e) => {
      state = "error"; note = navigator.onLine === false ? "You're offline." : "The sync script didn't answer."; return false;
    }).then((r) => { busy = null; say(); return r; });
    return busy;
  }
  async function connect(text) {
    const url = readAddress(text);
    if (!url) return "That doesn't look like a sync link or a web app address ending in /exec.";
    try { await call(url, { rev: 0, id: "", put: {} }); }
    catch (e) { return "The script didn't answer. Check that access is set to Anyone, and that you copied the web app address."; }
    refresh();
    mem.sync = { url, id: "", rev: 0, last: 0 };
    for (const k in mem.data) mem.dirty[k] = 1;
    save();
    return (await sync()) ? "" : "Connected, but the first sync didn't finish. It will try again.";
  }
  function disconnect() { refresh(); mem.sync = null; state = "off"; note = ""; clearTimeout(timer); save(); say(); }
  addEventListener("online", () => later(200));
  document.addEventListener("visibilitychange", () => {
    if (!mem.sync) return;
    if (!document.hidden) { refresh(); say(); later(100); }
    else if (Object.keys(mem.dirty).length && !busy) sync();
  });
  setInterval(() => { if (!document.hidden) later(0); }, 120000);

  window.Store = {
    get, put, sync, connect, disconnect, refresh, readAddress,
    get dev() { return dev; }, get data() { return mem.data; }, get saved() { return ok; },
    get syncing() { return { on: !!mem.sync, state, note, last: mem.sync ? mem.sync.last : 0, waiting: Object.keys(mem.dirty).length }; },
    link: () => mem.sync ? location.origin + location.pathname + "#sync=" + encodeURIComponent(mem.sync.url) : "",
    backup: () => JSON.stringify({ app: "japanese-flashcards", version: 1, saved: new Date().toISOString(), data: mem.data }),
    restore(text) {
      const x = JSON.parse(text);
      if (!x || x.app !== "japanese-flashcards" || !x.data) throw new Error("not a backup");
      const good = {}; let n = 0;
      for (const k in x.data) if (/^[cdfs]:[\w:-]{1,40}$/.test(k) && x.data[k] && typeof x.data[k] === "object") { good[k] = x.data[k]; n++; }
      put(good); return n;
    },
    /* Browsers keep http and https progress apart, so the http page hands its own over in the address. */
    carry: () => btoa(unescape(encodeURIComponent(JSON.stringify({ app: "japanese-flashcards", data: mem.data, sync: mem.sync ? mem.sync.url : "" })))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    uncarry: (t) => decodeURIComponent(escape(atob(t.replace(/-/g, "+").replace(/_/g, "/")))),
    onChange: (f) => listeners.push(f),
    start: () => later(50),
  };
})();
