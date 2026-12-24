/* Sound comes from the device's own Japanese voice, so there are no sound files. */
(function () {
  "use strict";
  const synth = window.speechSynthesis, can = !!(synth && window.SpeechSynthesisUtterance);
  const VKEY = "jpfc.voice";
  let voices = [], asked = false, current = null;
  const listeners = [], silent = [];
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
      if (synth.paused && synth.resume) synth.resume();
      this.speak(phrase, slow, done, false);
      return true;
    },
    speak(phrase, slow, done, again) {
      const u = new SpeechSynthesisUtterance(phrase.say || spoken(phrase.japanese)), v = again ? null : chosen();
      u.lang = "ja-JP"; if (v) { u.voice = v; u.lang = v.lang.replace("_", "-"); }
      u.rate = slow ? 0.55 : 1;
      let began = false, over = false;
      const failed = () => { // once more with the device's default Japanese voice, then say so on the page
        if (over || current !== u) return; over = true; current = null;
        if (!again) this.speak(phrase, slow, done, true); else { done && done(false); silent.forEach((f) => f()); }
      };
      u.onstart = () => { began = true; };
      setTimeout(() => { if (!began && !synth.speaking && !synth.pending) failed(); }, 2500);
      u.onend = () => { over = true; if (current === u) current = null; done && done(true); };
      u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") return failed(); over = true; if (current === u) current = null; done && done(true); };
      current = u; // kept so the browser does not drop it halfway
      synth.speak(u);
    },
    stop() { current = null; if (can && (synth.speaking || synth.pending)) synth.cancel(); },
    onSilent: (f) => silent.push(f),
    onChange: (f) => listeners.push(f), spoken,
  };
})();
