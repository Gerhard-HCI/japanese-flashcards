/* Sound comes from the device's own Japanese voice, so there are no sound files. */
(function () {
  "use strict";
  const synth = window.speechSynthesis, can = !!(synth && window.SpeechSynthesisUtterance);
  const VKEY = "jpfc.voice";
  let voices = [], asked = false, current = null;
  const listeners = [];
  const rank = (v) => /siri|premium|enhanced|natural|neural/i.test(v.name) ? 0 : /google|kyoko|o-?ren|hattori|nanami|haruka/i.test(v.name) ? 1 : 2;
  function load() {
    if (!can) return;
    const all = synth.getVoices() || [];
    if (all.length) asked = true;
    voices = all.filter((v) => /^ja([-_]|$)/i.test(v.lang)).sort((a, b) => rank(a) - rank(b));
    listeners.forEach((f) => f());
  }
  if (can) {
    load();
    if (synth.addEventListener) synth.addEventListener("voiceschanged", load); else synth.onvoiceschanged = load;
    [300, 1200, 3000].forEach((ms) => setTimeout(load, ms));
  }
  const chosen = () => { let n = ""; try { n = localStorage.getItem(VKEY) || ""; } catch (e) {} return voices.find((v) => v.voiceURI === n) || voices[0] || null; };
  /* The written form is spoken, because kana alone loses the pitch and the particles. */
  const spoken = (jp) => jp + ((/か$/.test(jp) && !/^そうですか$/.test(jp)) || /は$/.test(jp) && /^お名前/.test(jp) ? "？" : "。");

  window.Speech = {
    /* ok, none (no Japanese voice), unsupported, or unknown (the list has not arrived; speaking may still work) */
    get status() { return !can ? "unsupported" : voices.length ? "ok" : asked ? "none" : "unknown"; },
    get voices() { return voices; }, get voice() { return chosen(); },
    choose(uri) { try { localStorage.setItem(VKEY, uri); } catch (e) {} },
    say(phrase, slow, done) {
      const s = this.status;
      if (s === "unsupported" || s === "none") return false;
      if (synth.speaking || synth.pending) synth.cancel();
      const u = new SpeechSynthesisUtterance(phrase.say || spoken(phrase.japanese)), v = chosen();
      u.lang = "ja-JP"; if (v) { u.voice = v; u.lang = v.lang.replace("_", "-"); }
      u.rate = slow ? 0.55 : 1;
      u.onend = () => { if (current === u) current = null; done && done(true); };
      u.onerror = (e) => { if (current === u) current = null; done && done(e.error === "interrupted" || e.error === "canceled"); };
      current = u; // kept so the browser does not drop it halfway
      synth.speak(u);
      return true;
    },
    stop() { if (can) synth.cancel(); },
    onChange: (f) => listeners.push(f), spoken,
  };
})();
