/* Scheduling, levels and merging. No page code here, so it can be tested on its own.
   One record per phrase and skill:
   e reset time, t last change, p phase (0 new, 1 short-term queue, 2 long-term), g has ever graduated,
   S/D FSRS stability and difficulty, iv interval in days, due, f first studied, lr last review, lt last rating,
   h last ratings, k correct in a row, lp lapses, c counts per device {n attempts, ok correct, u updated}. */
(function (root, make) {
  if (typeof module === "object" && module.exports) module.exports = make();
  else root.SRS = make();
})(this, function () {
  "use strict";
  // FSRS-6 default weights, 90% target retention
  const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
    0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];
  const RETENTION = 0.9, DECAY = -W[20], FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
  const MIN = 60e3, HOUR = 3600e3, MAX_DAYS = 36500;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const d0 = (g) => W[4] - Math.exp(W[5] * (g - 1)) + 1;

  const recall = (days, S) => Math.pow(1 + FACTOR * days / S, DECAY);
  const interval = (S) => clamp(Math.round(S / FACTOR * (Math.pow(RETENTION, 1 / DECAY) - 1)), 1, MAX_DAYS);

  function memory(S, D, days, g) {
    if (!S) return { S: W[g - 1], D: clamp(d0(g), 1, 10) };
    let next;
    if (days < 1) {
      let inc = Math.exp(W[17] * (g - 3 + W[18])) * Math.pow(S, -W[19]);
      if (g >= 3) inc = Math.max(1, inc);
      next = S * inc;
    } else {
      const R = recall(days, S);
      if (g === 1) {
        next = W[11] * Math.pow(D, -W[12]) * (Math.pow(S + 1, W[13]) - 1) * Math.exp((1 - R) * W[14]);
        next = Math.min(next, S / Math.exp(W[17] * W[18]));
      } else {
        next = S * (1 + Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) * (Math.exp((1 - R) * W[10]) - 1) *
          (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
      }
    }
    const moved = D + (-W[6] * (g - 3)) * (10 - D) / 9;
    return { S: clamp(next, 0.001, MAX_DAYS), D: clamp(W[7] * d0(4) + (1 - W[7]) * moved, 1, 10) };
  }

  /* A study day runs from 4 am to 4 am, local time. */
  const dayDate = (ts) => { const d = new Date(ts - 4 * HOUR); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const dayStart = (ts, add) => { const d = dayDate(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (add || 0), 4).getTime(); };
  const dayKey = (ts) => { const d = dayDate(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const daysBetween = (a, b) => Math.max(0, Math.round((dayDate(b) - dayDate(a)) / 864e5));

  const studied = (r) => !!(r && r.f);

  /* What each rating would do: 1 Again, 2 Hard, 3 Good, 4 Easy. */
  function plan(r, g, now) {
    const p = (r && r.p) || 0, days = r && r.lr ? daysBetween(r.lr, now) : 0;
    // Extra practice of a phrase that is not due, on the day it was last seen: counted, schedule left alone.
    if (p === 2 && g > 1 && days < 1 && r.due > now) return { p: 2, S: r.S, D: r.D, iv: r.iv, due: r.due, keep: true };
    const m = memory(r && r.S, r && r.D, days, g);
    if (g === 1 || (g === 2 && p < 2)) return { p: 1, S: m.S, D: m.D, iv: 0, due: now + (g === 1 ? 1 : 10) * MIN };
    let iv;
    if (!(r && r.g)) iv = g === 3 ? 1 : 4; // the first long-term step: 1 day or 4 days
    else {
      const at = (x) => interval(memory(r.S, r.D, days, x).S);
      const hard = Math.min(at(2), at(3)), good = Math.max(at(3), p === 2 ? hard + 1 : 1), easy = Math.max(at(4), good + 1);
      iv = g === 2 ? hard : g === 3 ? good : easy;
    }
    return { p: 2, S: m.S, D: m.D, iv, due: dayStart(now, iv) };
  }

  function rate(r, g, now, dev) {
    r = r || {};
    const x = plan(r, g, now), mine = (r.c && r.c[dev]) || { n: 0, ok: 0, u: 0 };
    const round = (v) => Math.round(v * 1e4) / 1e4;
    return {
      e: r.e || 0, t: Math.max(now, (r.t || 0) + 1), p: x.p, g: r.g || x.p === 2 ? 1 : 0,
      S: round(x.S), D: round(x.D), iv: x.iv, due: x.due, f: r.f || now, lr: now, lt: g,
      h: ((r.h || "") + g).slice(-8), k: g === 1 ? 0 : (r.k || 0) + 1, lp: (r.lp || 0) + (g === 1 && r.p === 2 ? 1 : 0),
      c: Object.assign({}, r.c, { [dev]: { n: mine.n + 1, ok: mine.ok + (g > 1 ? 1 : 0), u: Math.max(now, mine.u + 1) } }),
    };
  }

  function blank(r, now) { return { e: Math.max(now, ((r && r.e) || 0) + 1), t: Math.max(now, ((r && r.t) || 0) + 1), p: 0 }; }

  function counts(r) {
    let n = 0, ok = 0;
    if (r && r.c) for (const k in r.c) { n += r.c[k].n || 0; ok += r.c[k].ok || 0; }
    return { n, ok, bad: n - ok };
  }

  const LEVELS = ["new", "struggling", "learning", "familiar", "mastered"];
  function level(r) {
    if (!studied(r)) return "new";
    const misses = (r.h || "").slice(-6).split("1").length - 1;
    if (r.lt === 1 || (misses >= 2 && r.k < 3)) return "struggling";
    if (r.p === 1 || r.iv < 7) return "learning";
    return r.iv < 30 ? "familiar" : "mastered";
  }
  /* A phrase as a whole is as strong as its weaker skill. */
  function together(a, b) {
    if (a === "new" && b === "new") return "new";
    if (a === "struggling" || b === "struggling") return "struggling";
    const rank = (x) => Math.max(2, LEVELS.indexOf(x));
    return LEVELS[Math.min(rank(a), rank(b))];
  }

  const canon = (v) => v && typeof v === "object" && !Array.isArray(v)
    ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}" : JSON.stringify(v);

  /* Joins two copies of a record. The order does not matter and doing it twice changes nothing,
     so no device can lose another device's reviews. The same code runs in sync/Code.gs. */
  function merge(a, b) {
    if (!a) return b; if (!b) return a;
    const ea = a.e || 0, eb = b.e || 0;
    if (ea !== eb) return ea > eb ? a : b;
    const ta = a.t || 0, tb = b.t || 0, out = Object.assign({}, ta !== tb ? (ta > tb ? a : b) : (canon(a) >= canon(b) ? a : b));
    if (a.c || b.c) {
      out.c = Object.assign({}, a.c);
      for (const k in b.c || {}) {
        const x = out.c[k], y = b.c[k];
        if (!x || y.u > x.u || (y.u === x.u && canon(y) > canon(x))) out.c[k] = y;
      }
    }
    return out;
  }

  return { rate, plan, blank, counts, level, together, merge, canon, studied, dayKey, dayStart, daysBetween, memory, interval, LEVELS, W };
});
