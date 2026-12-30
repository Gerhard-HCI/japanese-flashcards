(function () {
  "use strict";
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const main = $("#main"), sheet = $("#sheet"), toastEl = $("#toast"), noticeEl = $("#notice");
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");

  let phrases = [], byId = {}, groups = [], counters = [], session = null, script = "", ticking = 0, toastTimer = 0;

  /* ---- settings and records ---- */
  const DEFAULTS = { perDay: 10, kana: true, auto: true, listen: true, dir: "s" };
  const settings = () => Object.assign({}, DEFAULTS, (Store.get("s:main") || {}).v);
  const setSetting = (k, v) => Store.put({ "s:main": { t: Date.now(), v: Object.assign(settings(), { [k]: v }) } });
  const cardKey = (id, sk) => "c:" + id + ":" + sk;              // sk: s speaking (recall), l listening (recognition)
  const rec = (id, sk) => Store.get(cardKey(id, sk));
  const skills = (p) => p.use === "hear" ? ["l"] : ["s", "l"];   // things staff say to you are for listening only
  const SKILL = { s: "Speaking", l: "Listening" };
  const isFav = (id) => !!(Store.get("f:" + id) || {}).v;
  const toggleFav = (id) => Store.put({ ["f:" + id]: { t: Math.max(Date.now(), ((Store.get("f:" + id) || {}).t || 0) + 1), v: isFav(id) ? 0 : 1 } });
  const lvl = (p, sk) => skills(p).includes(sk) ? SRS.level(rec(p.id, sk)) : null;
  const phraseLevel = (p) => skills(p).length === 1 ? lvl(p, "l") : SRS.together(lvl(p, "s"), lvl(p, "l"));
  const started = (p) => skills(p).some((k) => SRS.studied(rec(p.id, k)));
  const LABEL = { new: "Not yet studied", struggling: "Struggling", learning: "Learning", familiar: "Familiar", mastered: "Mastered" };
  const RATE = [null, { n: "Again", m: "Didn't know", c: "again" }, { n: "Hard", m: "Struggled", c: "hard" }, { n: "Good", m: "Remembered", c: "good" }, { n: "Easy", m: "Instantly", c: "easy" }];

  /* ---- numbers ---- */
  const dayRec = (key) => { const r = Store.get("d:" + key), o = { n: 0, ok: 0, w: 0 }; if (r) for (const k in r.c) for (const f in o) o[f] += r.c[k][f] || 0; return o; };
  function dueCards(now) {
    const end = SRS.dayStart(now, 1), out = [], wantListen = settings().listen;
    for (const p of phrases) for (const sk of skills(p)) {
      const r = rec(p.id, sk);
      if (SRS.studied(r)) { if (r.due < end) out.push({ id: p.id, sk, due: r.due }); }
      else if (sk === "l" && wantListen && skills(p).length === 2) {
        const s = rec(p.id, "s"); // a phrase you began speaking joins listening practice the next day
        if (SRS.studied(s) && s.f < SRS.dayStart(now)) out.push({ id: p.id, sk, due: SRS.dayStart(now) });
      }
    }
    return out.sort((a, b) => a.due - b.due);
  }
  function streak(now) {
    let n = 0, i = dayRec(SRS.dayKey(now)).n ? 0 : 1;
    for (; dayRec(SRS.dayKey(SRS.dayStart(now, -i) + 36e5)).n; i++) n++;
    return n;
  }
  function accuracy(only) {
    let n = 0, ok = 0;
    for (const p of phrases) for (const sk of skills(p)) if (!only || only === sk) { const c = SRS.counts(rec(p.id, sk)); n += c.n; ok += c.ok; }
    return { n, pct: n ? Math.round(ok / n * 100) : null };
  }
  function tally(list, sk) {
    const t = { new: 0, struggling: 0, learning: 0, familiar: 0, mastered: 0 }; let total = 0;
    for (const p of list) { const l = sk ? lvl(p, sk) : phraseLevel(p); if (l) { t[l]++; total++; } }
    return { t, total };
  }
  const newLeft = () => Math.max(0, settings().perDay - dayRec(SRS.dayKey(Date.now())).w);
  const unstarted = () => phrases.filter((p) => !started(p));
  const mistakes = () => { const o = []; for (const p of phrases) for (const sk of skills(p)) { const r = rec(p.id, sk); if (SRS.level(r) === "struggling") o.push({ id: p.id, sk, w: SRS.counts(r).bad }); } return o.sort((a, b) => b.w - a.w); };

  const inDays = (iv) => iv < 31 ? plural(iv, "day") : iv < 365 ? plural(Math.round(iv / 30.4), "month") : plural(Math.round(iv / 36.5) / 10, "year");
  const planText = (x, now) => x.keep ? "no change" : x.p === 1 ? Math.round((x.due - now) / 6e4) + " min" : inDays(x.iv);
  const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  function when(ts) {
    const now = Date.now(), d = Math.round((new Date(SRS.dayKey(ts)) - new Date(SRS.dayKey(now))) / 864e5);
    if (d === 0) return "today"; if (d === 1) return "tomorrow"; if (d === -1) return "yesterday";
    return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  /* ---- small pieces ---- */
  const kana = (p) => esc(p.hiragana);
  const jpLines = (p) => esc(p.split || p.japanese).replace(/ /g, "<wbr>");
  const soundButtons = (id) => `<div class="sound"><button data-act="say" data-id="${id}"><span aria-hidden="true">🔊</span> Normal</button><button data-act="slow" data-id="${id}"><span aria-hidden="true">🐢</span> Slow</button></div>`;
  const star = (id) => `<button class="star" data-act="fav" data-id="${id}" aria-pressed="${isFav(id)}" aria-label="Favourite">${isFav(id) ? "★" : "☆"}</button>`;
  const bar = (x) => `<span class="bar" role="img" aria-label="${SRS.LEVELS.map((l) => LABEL[l] + " " + x.t[l]).join(", ")}">${["mastered", "familiar", "learning", "struggling"].map((l) => x.t[l] ? `<i class="${l}" style="width:${x.t[l] / x.total * 100}%"></i>` : "").join("")}</span>`;
  const seg = (act, now, list) => `<div class="seg" role="group">${list.map(([v, n]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${v === now}">${n}</button>`).join("")}</div>`;

  function toast(text, undo) {
    clearTimeout(toastTimer); toastEl.textContent = text; toastEl.className = "on";
    toastTimer = setTimeout(() => { toastEl.className = ""; }, undo || 3200);
  }
  function drawNotice() {
    let t = "";
    if (!Store.saved) t = "This browser isn't letting the page save, so progress would be lost. Private browsing is the usual cause.";
    else if (Speech.status === "none") t = 'This device has no Japanese voice yet, so the sound buttons stay silent. <a href="#settings">How to add one</a>';
    else if (Speech.status === "unsupported") t = "This browser can't speak. Safari, Chrome and Edge can.";
    noticeEl.innerHTML = t; noticeEl.hidden = !t;
  }

  /* ---- home ---- */
  let scope = "";
  function home() {
    const now = Date.now(), due = dueCards(now), set = settings(), all = tally(phrases, scope), acc = accuracy(scope), st = streak(now);
    const today = dayRec(SRS.dayKey(now)), fresh = unstarted(), left = Math.min(newLeft(), fresh.length), bad = mistakes().length, favs = phrases.filter((p) => isFav(p.id)).length;
    const pick = byId[(due.find((d) => d.sk === "l") || due[0] || {}).id] || fresh[0] || phrases[Math.floor(now / 864e5) % phrases.length];
    const begin = !today.n && !accuracy().n;
    const lead = due.length ? `<h1>${plural(due.length, "review")} due today</h1><button class="go" data-act="study" data-mode="due">Start daily review</button>`
      : left ? `<h1>${begin ? "Start with your first " + left + " phrases" : "No reviews left today"}</h1><button class="go" data-act="study" data-mode="new">Learn ${plural(left, "new phrase")}</button>`
        : `<h1>All done for today</h1><button class="go" data-act="study" data-mode="random">Practise at random</button>`;
    const mode = (m, name, text, n, off) => `<button class="mode" data-act="study" data-mode="${m}" ${off ? "disabled" : ""}><b>${name}</b><span>${text}</span>${n === "" ? "" : `<em>${n}</em>`}</button>`;
    main.innerHTML = `
<section class="hero"><div class="wrap">
  <div class="lead">${lead}<p>${today.n ? plural(today.n, "card") + " answered today" : "Nothing answered yet today"}${st ? ", " + plural(st, "day") + " in a row" : ""}.</p></div>
  <article class="paper peek"><p class="jp" lang="ja">${jpLines(pick)}</p><p class="kana" lang="ja">${kana(pick)}</p><p class="en">${esc(pick.english)}</p>${soundButtons(pick.id)}</article>
</div></section>
<section class="wrap" aria-labelledby="h-prog"><div class="row"><h2 id="h-prog">Your progress</h2>${seg("scope", scope, [["", "Overall"], ["s", "Speaking"], ["l", "Listening"]])}</div>
  <div class="prog"><div class="levels">${SRS.LEVELS.map((l) => `<a href="#phrases" data-act="show" data-l="${l}" class="lv"><i class="dot ${l}"></i><span>${LABEL[l]}</span><span class="track"><i class="${l}" style="width:${all.t[l] / all.total * 100}%"></i></span><b>${all.t[l]}</b></a>`).join("")}</div>
  <dl class="facts"><div><dt>Total phrases</dt><dd>${all.total}</dd></div><div><dt>Due for review today</dt><dd>${scope ? due.filter((d) => d.sk === scope).length : due.length}</dd></div><div><dt>Overall accuracy</dt><dd>${acc.pct === null ? "–" : acc.pct + "%"}</dd></div><div><dt>Study days in a row</dt><dd>${st}</dd></div></dl></div>
  <p class="small">${scope ? `${SKILL[scope]} only. ${scope === "s" ? "The 8 phrases that only other people say to you are left out." : ""}` : "A phrase counts at the level of its weaker skill, speaking or listening."}</p>
</section>
<section class="wrap" aria-labelledby="h-modes"><h2 id="h-modes">Study</h2><div class="modes">
  ${mode("due", "Daily review", "Everything due for repetition", due.length, !due.length)}
  ${mode("new", "Learn new phrases", left ? "Up to " + set.perDay + " a day" : fresh.length ? "Today's " + set.perDay + " are done. Tap for " + Math.min(5, fresh.length) + " more" : "You've started them all", left || "", !fresh.length)}
  ${mode("mistakes", "My mistakes", "Only what you struggle with", bad, !bad)}
  ${mode("listen", "Listening practice", "Hear Japanese, recall the English", "")}
  ${mode("speak", "Speaking practice", "See English, say the Japanese", "")}
  ${mode("random", "Random practice", "All " + phrases.length + " phrases, shuffled", "")}
  ${counters.length ? `<a class="mode" href="#counters"><b>Counters</b><span>How to count things and people</span><em lang="ja">つ人本</em></a>` : ""}
  ${mode("fav", "Favourites", favs ? "The phrases you starred" : "Star a phrase to add it here", favs || "", !favs)}
</div></section>
<section class="wrap" aria-labelledby="h-cat"><div class="row"><h2 id="h-cat">By category</h2></div>
  <div class="row dir"><span>Random, favourites and categories use</span>${seg("dir", set.dir, [["s", "English first"], ["l", "Listening first"], ["b", "Both"]])}</div>
  <div class="cats">${groups.map((g) => { const x = tally(phrases.filter((p) => p.situation === g.id), scope); return `<button class="cat" data-act="study" data-mode="cat" data-cat="${g.id}"><span class="t"><b>${esc(g.name)}</b><span lang="ja">${esc(g.name_ja)}</span></span><span class="num">${x.total - x.t.new} of ${x.total} started</span>${bar(x)}</button>`; }).join("")}</div>
</section>`;
  }

  /* ---- study ---- */
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const forDir = (list, dir) => list.map((p) => ({ id: p.id, sk: skills(p).length === 1 ? "l" : dir === "b" ? (Math.random() < 0.5 ? "s" : "l") : dir }));
  const NAMES = { due: "Daily review", new: "New phrases", mistakes: "My mistakes", listen: "Listening practice", speak: "Speaking practice", random: "Random practice", fav: "Favourites", one: "One phrase" };
  function deck(mode, cat) {
    const now = Date.now(), dir = settings().dir;
    if (mode === "due") return dueCards(now).filter((c) => c.due <= now || (rec(c.id, c.sk) || {}).p === 1).map(({ id, sk }) => ({ id, sk }));
    if (mode === "new") { const f = unstarted(); return forDir(f.slice(0, newLeft() || 5), "s"); }
    if (mode === "mistakes") return mistakes().map(({ id, sk }) => ({ id, sk }));
    if (mode === "listen") return shuffle(forDir(phrases.slice(), "l"));
    if (mode === "speak") return shuffle(phrases.filter((p) => skills(p).includes("s")).map((p) => ({ id: p.id, sk: "s" })));
    if (mode === "random") return shuffle(forDir(phrases.slice(), dir));
    if (mode === "fav") return shuffle(forDir(phrases.filter((p) => isFav(p.id)), dir));
    if (mode === "few") return forDir(unstarted().filter((p) => p.situation === cat).slice(0, 5), "s");
    if (mode === "cat") return forDir(phrases.filter((p) => p.situation === cat), dir);
    return [];
  }
  function start(mode, cat, cards) {
    Store.refresh();
    const q = cards || deck(mode, cat);
    if (!q.length) { toast("Nothing to study there right now."); return; }
    session = { name: cat ? groups.find((g) => g.id === cat).name : NAMES[mode], mode, cat, queue: q, waiting: [], total: q.length, seen: 0, ok: 0, again: 0, undo: null, card: null, open: false };
    if (sheet.open) sheet.close();
    advance();
  }
  function advance(force) {
    const s = session, now = Date.now();
    clearInterval(ticking); s.open = false; s.peek = false; s.kana = settings().kana;
    s.waiting.sort((a, b) => a.due - b.due);
    if (s.waiting.length && (s.waiting[0].due <= now || force)) s.card = s.waiting.shift();
    else s.card = s.queue.shift() || null;
    study();
    if (s.card && s.card.sk === "l") play(s.card.id);
  }
  function study() {
    const s = session, c = s.card;
    document.body.classList.add("studying");
    const head = `<div class="shead"><button data-act="quit" aria-label="Stop studying">✕</button><div><b>${esc(s.name)}</b><span>${c ? (s.queue.length + s.waiting.length ? s.queue.length + s.waiting.length + " more after this" : "Last card") : ""}</span></div><button data-act="undo" ${s.undo ? "" : "disabled"}>Undo</button></div>`;
    if (!c) { main.innerHTML = `<section class="study">${head}${finish()}</section>`; $("#main").focus(); return; }
    const p = byId[c.id], r = rec(c.id, c.sk), now = Date.now(), listen = c.sk === "l", noVoice = Speech.status === "none" || Speech.status === "unsupported";
    const cat = groups.find((g) => g.id === p.situation).name;
    const tag = `<div class="tag"><span>${SRS.studied(r) ? SKILL[c.sk] : "New, " + SKILL[c.sk].toLowerCase()} · ${esc(cat)}</span>${star(p.id)}</div>`;
    const jp = `<p class="jp" lang="ja">${jpLines(p)}</p>`;
    const front = listen
      ? `${tag}<div class="mid"><p class="ask">What does this mean?</p>${noVoice || s.peek ? jp : ""}${soundButtons(p.id)}${noVoice || s.peek ? "" : `<button class="link" data-act="peek">Show the writing</button>`}</div>`
      : `${tag}<div class="mid"><p class="big">${esc(p.english)}</p><p class="ask">Say it in Japanese</p></div>`;
    const back = `${tag}<div class="mid"><p class="${listen ? "big" : "en"}">${esc(p.english)}</p>${jp}${s.kana ? `<p class="kana" lang="ja">${kana(p)}</p>` : ""}${soundButtons(p.id)}<div class="extra"><button class="link" data-act="kana"><span aria-hidden="true">👁</span> ${s.kana ? "Hide" : "Show"} hiragana</button></div>${p.note ? `<details><summary>How it's used</summary><p>${esc(p.note)}</p></details>` : ""}</div>`;
    const foot = s.open
      ? `<div class="rates">${[1, 2, 3, 4].map((g) => `<button class="${RATE[g].c}" data-act="rate" data-g="${g}"><b>${RATE[g].n}</b><span>${RATE[g].m}</span><em>${planText(SRS.plan(r, g, now), now)}</em></button>`).join("")}</div>`
      : `<button class="go reveal" data-act="reveal">Show answer</button>`;
    main.innerHTML = `<section class="study">${head}<article class="paper card ${s.open ? "open" : ""}">${s.open ? back : front}</article><div class="foot">${foot}<button class="link skip" data-act="skip"><span aria-hidden="true">⏭</span> Skip, score unchanged</button></div></section>`;
  }
  function finish() {
    const s = session, w = s.waiting;
    const sum = s.seen ? `<p>${plural(s.seen, "answer")}, ${s.ok} correct${s.again ? " and " + s.again + " to repeat" : ""}.</p>` : "";
    if (w.length) {
      const tick = () => { const el = $("#back"), left = w[0] ? w[0].due - Date.now() : 0; if (!el || session !== s) return clearInterval(ticking); if (left <= 0) { clearInterval(ticking); advance(); return; } el.textContent = left > 6e4 ? "in " + Math.ceil(left / 6e4) + " minutes, at " + clock(w[0].due) : "in " + Math.ceil(left / 1e3) + " seconds"; };
      clearInterval(ticking); ticking = setInterval(tick, 500); setTimeout(tick, 0);
      return `<article class="paper card end"><div class="mid"><p class="big">${plural(w.length, "phrase")} coming back</p>${sum}<p>The next one returns <span id="back"></span>. If you leave, it will be waiting in your daily review.</p></div></article><div class="foot"><button class="go" data-act="now">Show it now</button><button class="link" data-act="quit">Finish here</button></div>`;
    }
    const due = deck("due").length;
    return `<article class="paper card end"><div class="mid"><p class="jp" lang="ja">お疲れ様でした</p><p class="big">${s.seen ? "That's the set done" : "Nothing answered"}</p>${sum}</div></article><div class="foot">${due ? `<button class="go" data-act="study" data-mode="due">Review ${plural(due, "due card")}</button>` : `<button class="go" data-act="quit">Back to today</button>`}${due ? `<button class="link" data-act="quit">Back to today</button>` : ""}</div>`;
  }
  function rate(g) {
    const s = session, c = s && s.card; if (!c || !s.open) return;
    Store.refresh();
    const now = Date.now(), dev = Store.dev, key = cardKey(c.id, c.sk), before = Store.get(key), first = !started(byId[c.id]);
    const after = SRS.rate(before, g, now, dev), dk = "d:" + SRS.dayKey(now), day = Store.get(dk), mine = (day && day.c && day.c[dev]) || { n: 0, ok: 0, w: 0, u: 0 };
    const dayAfter = { t: Math.max(now, ((day || {}).t || 0) + 1), c: { [dev]: { n: mine.n + 1, ok: mine.ok + (g > 1), w: mine.w + (first ? 1 : 0), u: Math.max(now, mine.u + 1) } } };
    Store.put({ [key]: after, [dk]: dayAfter });
    s.undo = { card: c, key, before, t: after.t, dk, mine, was: { seen: s.seen, ok: s.ok, again: s.again } };
    s.seen++; if (g > 1) s.ok++; else s.again++;
    if (after.p === 1) s.waiting.push({ id: c.id, sk: c.sk, due: after.due });
    Speech.stop();
    advance();
  }
  function undo() {
    const s = session, u = s && s.undo; if (!u) return;
    Store.refresh();
    const now = Date.now(), dev = Store.dev, cur = Store.get(u.key);
    s.undo = null;
    if (!cur || cur.t !== u.t) { toast("That card has changed on another device, so it can't be undone here."); return study(); }
    const old = u.before || { e: cur.e || 0, p: 0 }, cOld = (u.before && u.before.c && u.before.c[dev]) || { n: 0, ok: 0 };
    const day = Store.get(u.dk);
    Store.put({
      [u.key]: Object.assign({}, old, { t: cur.t + 1, c: Object.assign({}, cur.c, { [dev]: { n: cOld.n, ok: cOld.ok, u: cur.c[dev].u + 1 } }) }),
      [u.dk]: { t: Math.max(now, day.t + 1), c: { [dev]: Object.assign({}, u.mine, { u: day.c[dev].u + 1 }) } },
    });
    s.waiting = s.waiting.filter((w) => !(w.id === u.card.id && w.sk === u.card.sk));
    if (s.card) s.queue.unshift(s.card);
    Object.assign(s, u.was); clearInterval(ticking);
    s.card = u.card; s.open = true; s.kana = settings().kana; study();
  }
  function play(id, slow) {
    drawNotice();
    document.querySelectorAll(".sound .on").forEach((b) => b.classList.remove("on"));
    if (!Speech.say(byId[id], slow, (ok) => { document.querySelectorAll(".sound .on").forEach((b) => b.classList.remove("on")); })) {
      toast(Speech.status === "none" ? "No Japanese voice on this device. Settings explains how to add one." : "This browser can't speak."); return;
    }
    document.querySelectorAll(`.sound [data-act="${slow ? "slow" : "say"}"][data-id="${id}"]`).forEach((b) => b.classList.add("on"));
  }

  /* ---- counters: how each number sounds ---- */
  let counter = 0, slowly = "";
  function countersPage() {
    const c = counters[counter], own = phrases.filter((p) => p.situation === "counters"), left = own.filter((p) => !started(p)).length;
    main.innerHTML = `<section class="wrap page"><h1>Counters</h1>
<p>Japanese adds a small word to the number, and it depends on what you count. It goes after the thing: <span lang="ja">水を<b>一本</b>ください</span>, one bottle of water, please.</p>
<div class="acts">${left ? `<button class="solid" data-act="study" data-mode="few" data-cat="counters">Learn ${left > 5 ? "the next 5 cards" : plural(left, "new card")}</button>` : ""}<button data-act="study" data-mode="cat" data-cat="counters">Practise all ${own.length} cards</button></div>
<p class="small">${own.length - left} of ${own.length} cards started. After that they come back in your daily review.</p>
<h2>How the numbers sound</h2><div class="row"><div class="seg pick" role="group" aria-label="Counter" lang="ja">${counters.map((x, i) => `<button data-act="counter" data-v="${i}" aria-pressed="${i === counter}">${x.counter}</button>`).join("")}</div>${seg("speed", slowly, [["", "Normal"], ["1", "Slow"]])}</div>
<div class="box"><div><b>${esc(c.name)}</b><p>${esc(c.things)}</p></div><p>${esc(c.change)}</p>
<ul class="forms">${c.forms.map((f) => `<li class="sound"><button data-act="${slowly ? "slow" : "say"}" data-id="${f.id}" ${f.odd ? 'class="odd"' : ""}><span>${f.n || "?"}</span><b lang="ja">${f.japanese}</b><span class="read"><span lang="ja">${f.hiragana}</span>${f.also ? `<small>or <span lang="ja">${f.also}</span></small>` : ""}</span><span aria-hidden="true">${slowly ? "🐢" : "🔊"}</span></button></li>`).join("")}</ul>
<p class="small">Tap a line to hear it. ${c.forms.some((f) => f.odd) ? "The coloured ones are the special readings to remember. " : ""}The line with ? asks how many.</p></div></section>`;
  }

  /* ---- phrases ---- */
  const filter = { q: "", cat: "", l: "" };
  function list() {
    const flat = (s) => s.toLowerCase().replace(/[\s、。?？'’.,]/g, ""), q = flat(filter.q);
    return phrases.filter((p) => (!filter.cat || p.situation === filter.cat) && (!filter.l || (filter.l === "fav" ? isFav(p.id) : phraseLevel(p) === filter.l)) &&
      (!q || flat(p.english + "|" + p.japanese + "|" + p.hiragana + "|" + p.romaji).includes(q)));
  }
  function rows() {
    const l = list();
    $("#count").textContent = plural(l.length, "phrase");
    $("#rows").innerHTML = l.map((p) => { const v = phraseLevel(p); return `<li><button class="open" data-act="detail" data-id="${p.id}"><i class="dot ${v}"></i><span class="t"><b lang="ja">${jpLines(p)}</b><span>${esc(p.english)}</span></span><span class="lvname">${LABEL[v]}</span></button><button class="mini" data-act="say" data-id="${p.id}" aria-label="Hear it"><span aria-hidden="true">🔊</span></button>${star(p.id)}</li>`; }).join("") || `<li class="none">No phrase matches. Clear the search or pick another filter.</li>`;
  }
  function phrasesPage() {
    main.innerHTML = `<section class="wrap page"><h1>Phrases</h1><div class="tools"><label>Search<input id="q" type="search" autocomplete="off" placeholder="English, 日本語 or romaji" value="${esc(filter.q)}"></label><label>Category<select id="fcat"><option value="">All categories</option>${groups.map((g) => `<option value="${g.id}" ${g.id === filter.cat ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label><label>Show<select id="flv"><option value="">Every level</option>${SRS.LEVELS.map((l) => `<option value="${l}" ${l === filter.l ? "selected" : ""}>${LABEL[l]}</option>`).join("")}<option value="fav" ${filter.l === "fav" ? "selected" : ""}>Favourites</option></select></label></div><p id="count" class="small" aria-live="polite"></p><ul id="rows"></ul></section>`;
    rows();
  }
  function detail(id) {
    const p = byId[id], sk = skills(p);
    const line = (name, f) => `<tr><th scope="row">${name}</th>${sk.map((k) => `<td>${f(rec(id, k), k)}</td>`).join("")}</tr>`, none = "–";
    sheet.innerHTML = `<div class="shead"><button data-act="close" aria-label="Close">✕</button><div><b>${esc(groups.find((g) => g.id === p.situation).name)}</b></div>${star(id)}</div>
<div class="paper inner"><p class="jp" lang="ja">${jpLines(p)}</p><p class="kana" lang="ja">${kana(p)}</p><p class="en">${esc(p.english)}</p>${soundButtons(id)}${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}</div>
<table><thead><tr><td></td>${sk.map((k) => `<th scope="col">${SKILL[k]}</th>`).join("")}</tr></thead><tbody>
${line("Level", (r) => LABEL[SRS.level(r)])}${line("Attempts", (r) => SRS.counts(r).n)}${line("Correct", (r) => SRS.counts(r).ok)}${line("Incorrect", (r) => SRS.counts(r).bad)}${line("Correct in a row", (r) => (r && r.k) || 0)}${line("Last rating", (r) => r && r.lt ? RATE[r.lt].n : none)}${line("Last review", (r) => r && r.lr ? when(r.lr) : none)}${line("Next review", (r) => SRS.studied(r) ? (r.p === 1 ? (r.due <= Date.now() ? "now" : clock(r.due)) : r.due <= Date.now() ? "due now" : when(r.due)) : none)}
</tbody></table>
<div class="acts">${sk.map((k) => `<button data-act="one" data-id="${id}" data-sk="${k}">Practise ${SKILL[k].toLowerCase()}</button>`).join("")}<button class="danger" data-act="reset" data-id="${id}" ${started(p) ? "" : "disabled"}><span aria-hidden="true">🔄</span> Reset this phrase</button></div>`;
    if (!sheet.open) sheet.showModal();
  }
  function ask(title, text, yes, act, id) {
    sheet.innerHTML = `<div class="inner"><h2>${title}</h2><p>${text}</p><div class="acts"><button class="danger" data-act="${act}" data-id="${id || ""}">${yes}</button><button data-act="${id ? "detail" : "close"}" data-id="${id || ""}">Cancel</button></div></div>`;
    if (!sheet.open) sheet.showModal();
  }
  function resetCards(list) {
    const now = Date.now(), out = {};
    for (const p of list) for (const k of skills(p)) { const r = rec(p.id, k); if (r) out[cardKey(p.id, k)] = SRS.blank(r, now); }
    Store.put(out);
  }

  /* ---- settings ---- */
  const sw = (id, name, text, on) => `<label class="sw"><span><b>${name}</b><span>${text}</span></span><input type="checkbox" role="switch" id="${id}" ${on ? "checked" : ""}></label>`;
  function syncText() {
    const s = Store.syncing;
    if (!s.on) return "Not connected. Progress is kept on this device only.";
    if (s.state === "busy") return "Syncing…";
    if (s.state === "error") return s.note + " Your answers are safe on this device and will sync later.";
    return s.last ? "Up to date, last synced " + when(s.last) + " at " + clock(s.last) + "." : "Connecting…";
  }
  function settingsPage() {
    const s = settings(), on = Store.syncing.on, vs = Speech.voices, v = Speech.voice;
    main.innerHTML = `<section class="wrap page"><h1>Settings</h1>
<h2>Studying</h2><div class="box"><label class="sw"><span><b>New phrases a day</b><span>Between 1 and 50</span></span><input id="perday" type="number" inputmode="numeric" min="1" max="50" value="${s.perDay}"></label>
${sw("kana", "Show hiragana", "You can still tap to show or hide it on any card", s.kana)}${sw("auto", "Play the sound with the answer", "When you turn over an English card", s.auto)}${sw("listen", "Listening cards in daily review", "A new phrase joins the day after you start it", s.listen)}</div>
<h2 id="sound">Sound</h2><div class="box"><label class="sw"><span><b>Voice</b><span>Kept for this device</span></span><select id="voice"><option value="${Speech.RECORDED}">Recorded voice</option>${vs.map((x) => `<option value="${esc(x.voiceURI)}" ${v === x.voiceURI ? "selected" : ""}>${esc(x.name)} (this device)</option>`).join("")}</select></label>${soundButtons("001")}
<p class="small">The recorded voice plays in silent mode too, so other apps can stay quiet. This device's own voices may not. Hear nothing? Turn the volume up, then tap again.</p>
<details ${Speech.status === "none" ? "open" : ""}><summary>Add or improve this device's own Japanese voice</summary><ul><li><b>iPhone and iPad:</b> open Settings, search for “Voices”, then choose Japanese and download a voice. Enhanced voices sound best.</li><li><b>Mac:</b> open System Settings, Accessibility, then the spoken content section, and manage the system voices.</li><li><b>Windows:</b> open Settings, Time &amp; language, Speech, and add Japanese.</li><li><b>Android:</b> open Settings, search for “Text-to-speech”, and install Japanese voice data.</li></ul><p>Close and open this page afterwards.</p></details></div>
<h2 id="sync">Sync between your devices</h2><div class="box"><p id="syncstate" aria-live="polite">${esc(syncText())}</p>
${on ? `<div class="acts"><button data-act="syncnow">Sync now</button><button data-act="copylink">Copy link for another device</button><button class="danger" data-act="unsync">Disconnect this device</button></div><p class="small">Open the link on your other device, or paste it into this same place there. Keep it to yourself: whoever has it can change your progress.</p>`
      : `<label class="field">Sync link or web app address<input id="syncurl" type="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec"></label><div class="acts"><button class="solid" data-act="connect">Connect</button></div>
<details><summary>Set up sync once, on a computer</summary><ol><li>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">a new Google Apps Script project</a> in your own Google account.</li><li>Select everything that's there, delete it, and paste the script in its place. <button class="inline" data-act="copyscript">Copy the script</button></li><li>Save, then choose <b>Deploy</b>, <b>New deployment</b>, and the type <b>Web app</b>.</li><li>Set <b>Execute as</b> to Me and <b>Who has access</b> to Anyone, then deploy. Approve it if Google asks.</li><li>Copy the web app address, paste it above and press Connect.</li></ol><p>The script holds only your study progress. It can't see your mail or files.</p></details>`}</div>
<h2>Backup</h2><div class="box"><p>A backup file holds all your progress. Restoring adds it to what's here and never removes newer answers.</p><div class="acts"><button data-act="backup">Save a backup file</button><label class="btn">Restore from a file<input id="restore" type="file" accept="application/json,.json"></label></div>${location.protocol === "https:" && !accuracy().n ? `<p class="small">Studied here before the address was secure? <a href="http://${esc(location.host)}/">Bring that progress over</a>.</p>` : ""}</div>
<h2>On your home screen</h2><div class="box">${location.protocol === "http:" ? "<p><b>Wait with this until the address starts with https.</b> Your progress will move over by itself, but a home screen app made now would stay behind.</p>" : ""}<p>In Safari on iPhone or iPad, tap Share, then Add to Home Screen. Safari can clear a website's saved data after seven days without a visit, and a home screen app is exempt. The app keeps its own progress, so connect sync inside it too.</p></div>
<h2>Start over</h2><div class="box"><div class="acts"><button class="danger" data-act="resetall">Reset every phrase</button></div></div></section>`;
    if (!script) fetch("sync/Code.gs").then((r) => r.ok ? r.text() : "").then((t) => { script = t; }).catch(() => {});
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch (e) { sheet.innerHTML = `<div class="inner"><h2>Copy this</h2><textarea readonly rows="10">${esc(text)}</textarea><div class="acts"><button data-act="close">Close</button></div></div>`; if (!sheet.open) sheet.showModal(); const t = $("textarea", sheet); t.focus(); t.setSelectionRange(0, text.length); let ok = false; try { ok = document.execCommand("copy"); } catch (x) {} if (ok) { sheet.close(); toast(done); } }
  }

  /* ---- moving around ---- */
  const pages = { home, phrases: phrasesPage, settings: settingsPage, counters: countersPage };
  const page = () => { const h = location.hash.slice(1); return pages[h] ? h : "home"; };
  function route(keep) {
    clearInterval(ticking); document.body.classList.remove("studying");
    const p = page(); pages[p]();
    document.querySelectorAll("nav a").forEach((a) => a.getAttribute("href") === "#" + p ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
    if (!keep) scrollTo(0, 0);
    drawNotice();
  }
  function leave() { session = null; Speech.stop(); route(); moveToSecure(); }
  function offerSync() {
    if (!/^#sync=/.test(location.hash)) return;
    const url = Store.readAddress(location.hash);
    history.replaceState(null, "", location.pathname + "#settings");
    if (!url) return toast("That sync link isn't complete.");
    if (Store.syncing.on && Store.link().endsWith(encodeURIComponent(url))) return toast("This device is already connected.");
    sheet.innerHTML = `<div class="inner"><h2>Connect this device?</h2><p>Your progress here will be joined with the progress behind this link. Connect only if the link is your own.</p><div class="acts"><button class="solid" data-act="joinlink" data-url="${esc(url)}">Connect</button><button data-act="close">Not now</button></div></div>`;
    sheet.showModal();
  }

  /* The first days ran on http, before the address had its certificate. Once https answers, move there with all progress. */
  let moving = false;
  async function moveToSecure() {
    if (location.protocol !== "http:" || moving) return;
    moving = true;
    try {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), 8000);
      await fetch("https://" + location.host + location.pathname + "icon-180.png?" + Date.now(), { mode: "no-cors", cache: "no-store", signal: stop.signal });
      clearTimeout(t);
      if (session || sheet.open) return;
      Store.refresh();
      location.replace("https://" + location.host + location.pathname + "#carry=" + Store.carry());
    } catch (e) { /* not ready yet */ } finally { moving = false; }
  }
  function arrive() {
    const m = location.hash.match(/^#carry=([\w-]+)$/); if (!m) return;
    const own = document.referrer.indexOf("http://" + location.host + "/") === 0;
    history.replaceState(null, "", location.pathname);
    let text, x; try { text = Store.uncarry(m[1]); x = JSON.parse(text); } catch (e) { return; }
    if (!x.data || !Object.keys(x.data).length) return;
    if (own) { Store.restore(text); if (x.sync && !Store.syncing.on) Store.connect(x.sync); toast("This is the secure address now. Your progress came with you.", 6000); return; }
    arriving = text;
    sheet.innerHTML = `<div class="inner"><h2>Add this progress?</h2><p>This link holds study progress from the old address. Add it only if the link is your own.</p><div class="acts"><button class="solid" data-act="takecarry">Add it</button><button data-act="close">Not now</button></div></div>`;
    sheet.showModal();
  }
  let arriving = "";

  async function connect(text, btn) {
    btn.disabled = true; const label = btn.textContent; btn.textContent = "Connecting…";
    const problem = await Store.connect(text);
    btn.disabled = false; btn.textContent = label;
    toast(problem || "Connected. This device now syncs.", problem ? 8000 : 0);
    if (Store.syncing.on) { if (sheet.open) sheet.close(); if (!session) route(true); }
  }

  const acts = {
    takecarry() { const n = Store.restore(arriving); sheet.close(); toast(plural(n, "record") + " added."); },
    study: (b) => start(b.dataset.mode, b.dataset.cat),
    one: (b) => start("one", null, [{ id: b.dataset.id, sk: b.dataset.sk }]),
    reveal() { const s = session; if (!s || !s.card || s.open) return; s.open = true; study(); if (s.card.sk === "s" && settings().auto && Speech.status !== "none" && Speech.status !== "unsupported") play(s.card.id); },
    rate: (b) => rate(+b.dataset.g),
    skip() { Speech.stop(); advance(); }, now: () => advance(true), undo, quit: leave,
    peek() { session.peek = true; study(); }, kana() { session.kana = !session.kana; study(); },
    say: (b) => play(b.dataset.id), slow: (b) => play(b.dataset.id, true),
    fav(b) { toggleFav(b.dataset.id); const v = isFav(b.dataset.id); document.querySelectorAll(`.star[data-id="${b.dataset.id}"]`).forEach((x) => { x.textContent = v ? "★" : "☆"; x.setAttribute("aria-pressed", v); }); },
    scope(b) { scope = b.dataset.v; home(); }, dir(b) { setSetting("dir", b.dataset.v); },
    counter(b) { counter = +b.dataset.v; countersPage(); $(`[data-act=counter][data-v="${counter}"]`).focus(); }, speed(b) { slowly = b.dataset.v; countersPage(); $(`[data-act=speed][data-v="${slowly}"]`).focus(); },
    show(b) { filter.l = b.dataset.l; filter.q = filter.cat = ""; },
    detail: (b) => detail(b.dataset.id), close: () => sheet.close(),
    reset: (b) => ask("Reset this phrase?", "Its speaking and listening history goes back to the start, on every synced device.", "Reset", "doreset", b.dataset.id),
    doreset(b) { resetCards([byId[b.dataset.id]]); detail(b.dataset.id); toast("Reset. It counts as not yet studied."); },
    resetall: () => ask("Reset every phrase?", "All learning history goes back to the start, on every synced device. Favourites and your study days stay. Save a backup first if you may want it back.", "Reset everything", "doresetall"),
    doresetall() { resetCards(phrases); sheet.close(); toast("Every phrase is back to the start."); },
    connect: (b) => connect($("#syncurl").value, b), joinlink: (b) => connect(b.dataset.url, b),
    syncnow: () => Store.sync(), unsync() { Store.disconnect(); route(true); toast("Disconnected. Your progress stays on this device."); },
    copylink: () => copy(Store.link(), "Link copied."),
    copyscript: () => script ? copy(script, "Script copied.") : toast("The script hasn't loaded yet. Try again in a moment."),
    backup() { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([Store.backup()], { type: "application/json" })); a.download = "flashcards-" + SRS.dayKey(Date.now()) + ".json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
  };
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b && !b.disabled && acts[b.dataset.act]) acts[b.dataset.act](b); else if (e.target === sheet) sheet.close(); });
  sheet.addEventListener("close", () => { if (!session && page() === "phrases" && $("#rows")) rows(); });
  document.addEventListener("input", (e) => { if (e.target.id === "q") { filter.q = e.target.value; rows(); } });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "fcat") { filter.cat = t.value; rows(); } else if (t.id === "flv") { filter.l = t.value; rows(); }
    else if (t.id === "perday") { const n = Math.min(50, Math.max(1, Math.round(+t.value) || 10)); t.value = n; setSetting("perDay", n); }
    else if (["kana", "auto", "listen"].includes(t.id)) setSetting(t.id, t.checked);
    else if (t.id === "voice") { Speech.choose(t.value); play("001"); }
    else if (t.id === "restore" && t.files[0]) t.files[0].text().then((x) => toast(plural(Store.restore(x), "record") + " restored.")).catch(() => toast("That file isn't a flashcards backup.")).then(() => { t.value = ""; });
  });
  document.addEventListener("keydown", (e) => {
    if (!session || sheet.open || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(), c = session.card;
    if ((k === " " || k === "enter") && c && !session.open && !(e.target.closest && e.target.closest("button:not(.reveal)"))) { e.preventDefault(); acts.reveal(); }
    else if (/^[1-4]$/.test(k) && session.open) rate(+k);
    else if (c && k === "p" && (session.open || c.sk === "l")) play(c.id); else if (c && k === "o" && (session.open || c.sk === "l")) play(c.id, true);
    else if (k === "s" && c) acts.skip(); else if (k === "u") undo(); else if (k === "escape") leave();
  });
  addEventListener("hashchange", () => { if (/^#sync=/.test(location.hash)) { session = null; offerSync(); route(); return; } session = null; Speech.stop(); if (sheet.open) sheet.close(); route(); });

  Store.onChange(() => {
    if (!phrases.length) return;
    const el = $("#syncstate"); if (el) el.textContent = syncText();
    if (!session && !sheet.open && page() === "home") home();
    drawNotice();
  });
  Speech.onSilent(() => toast("No sound started. Check your connection and the volume, then tap 🔊 again.", 7000));
  Speech.onBlocked(() => toast("Tap 🔊 to hear it."));
  Speech.onChange(() => { if (!phrases.length) return; drawNotice(); if (!session && page() === "settings" && !sheet.open && !main.contains(document.activeElement)) settingsPage(); });
  let shown = SRS.dayKey(Date.now());
  document.addEventListener("visibilitychange", () => { const d = SRS.dayKey(Date.now()); if (!document.hidden && !session && d !== shown && page() === "home") { shown = d; home(); } });

  fetch("phrases.json?v=11").then((r) => { if (!r.ok) throw 0; return r.json(); }).then((d) => {
    phrases = d.phrases; groups = d.situations.filter((g) => phrases.some((p) => p.situation === g.id));
    counters = d.counters || [];
    phrases.concat(...counters.map((c) => c.forms)).forEach((p) => { byId[p.id] = p; });
    offerSync(); arrive(); route(); Store.start(); moveToSecure();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }).catch(() => { main.innerHTML = '<p class="wrap page">The phrases didn\'t load. Check your connection and reload the page.</p>'; });
})();
