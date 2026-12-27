/* Each phrase has a recording (normal and slow). An audio file plays even when an iPhone or iPad is in silent mode,
   which the device's own voice may not. The device voice is there as a choice and as a fallback. */
(function () {
  "use strict";
  const synth = window.speechSynthesis, can = !!(synth && window.SpeechSynthesisUtterance), canPlay = typeof window.Audio === "function";
  const VKEY = "jpfc.voice2", RECORDED = "recorded";
  const HUSH = "data:audio/wav;base64," + btoa("\x52\x49\x46\x46\xb4\x01\x00\x00\x57\x41\x56\x45\x66\x6d\x74\x20\x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x40\x1f\x00\x00\x01\x00\x08\x00\x64\x61\x74\x61\x90\x01\x00\x00" + "\x80".repeat(400)); // 0.05 s of silence
  let voices = [], asked = false, current = null, turn = 0, player = null, hush = null;
  const listeners = [], silent = [], blocked = [];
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
  const picked = () => { let n = ""; try { n = localStorage.getItem(VKEY) || ""; } catch (e) {} return n; };
  const chosen = () => voices.find((v) => v.voiceURI === picked()) || null;
  const recorded = () => canPlay && !chosen();
  const device = () => !can ? "unsupported" : voices.length ? "ok" : asked ? "none" : "unknown";
  /* Tells iPhone and iPad that this page plays sound on purpose, like a music or video app. */
  function session() { try { if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback"; } catch (e) {} }
  /* The written form is spoken, because kana alone loses the pitch and the particles. */
  const spoken = (jp) => jp + ((/か$/.test(jp) && !/^そうですか$/.test(jp)) || /は$/.test(jp) && /^お名前/.test(jp) ? "？" : "。");

  function playFile(phrase, slow, done) {
    const mine = ++turn;
    if (!player) { player = new Audio(); player.preload = "auto"; }
    const end = (ok) => { if (mine === turn && done) { const d = done; done = null; d(ok); } };
    const failed = () => { // no file or no connection: let the device say it
      if (mine !== turn) return;
      turn++;
      if (device() === "ok" || device() === "unknown") speak(phrase, slow, done, false); else { done && done(false); silent.forEach((f) => f()); }
    };
    player.onended = () => end(true);
    player.onerror = failed;
    player.src = slow ? phrase.audio.replace(/\.mp3$/, "s.mp3") : phrase.audio; // one player for all, so a tap unlocks it for later cards
    const p = player.play();
    if (p && p.catch) p.catch((e) => {
      if (mine !== turn || (e && e.name === "AbortError")) return;
      if (e && e.name === "NotAllowedError") { end(false); blocked.forEach((f) => f()); } else failed();
    });
  }
  function speak(phrase, slow, done, again) {
    if (canPlay && navigator.audioSession) { try { hush = hush || new Audio(HUSH); const p = hush.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {} } // helps the device voice in silent mode
    if (synth.speaking || synth.pending) synth.cancel();
    if (synth.paused && synth.resume) synth.resume();
    const u = new SpeechSynthesisUtterance(phrase.say || spoken(phrase.japanese)), v = again ? null : chosen() || voices[0];
    u.lang = "ja-JP"; if (v) { u.voice = v; u.lang = v.lang.replace("_", "-"); }
    u.rate = slow ? 0.55 : 1;
    let began = false, over = false;
    const failed = () => { // once more with the device's default Japanese voice, then say so on the page
      if (over || current !== u) return; over = true; current = null;
      if (!again) speak(phrase, slow, done, true); else { done && done(false); silent.forEach((f) => f()); }
    };
    u.onstart = () => { began = true; };
    setTimeout(() => { if (!began && !synth.speaking && !synth.pending) failed(); }, 2500);
    u.onend = () => { over = true; if (current === u) current = null; done && done(true); };
    u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") return failed(); over = true; if (current === u) current = null; done && done(true); };
    current = u; // kept so the browser does not drop it halfway
    synth.speak(u);
  }

  window.Speech = {
    /* ok, none (no Japanese voice), unsupported, or unknown (the list has not arrived; speaking may still work) */
    get status() { return recorded() ? "ok" : device(); },
    get voices() { return voices; }, get voice() { return recorded() ? RECORDED : (chosen() || {}).voiceURI; }, RECORDED,
    choose(uri) { this.stop(); try { localStorage.setItem(VKEY, uri); } catch (e) {} },
    say(phrase, slow, done) {
      session();
      if (recorded() && phrase.audio) { if (can && (synth.speaking || synth.pending)) { current = null; synth.cancel(); } playFile(phrase, slow, done); return true; }
      const s = device();
      if (s === "unsupported" || s === "none") return false;
      speak(phrase, slow, done, false);
      return true;
    },
    stop() { turn++; if (player) player.pause(); current = null; if (can && (synth.speaking || synth.pending)) synth.cancel(); },
    onSilent: (f) => silent.push(f), onBlocked: (f) => blocked.push(f),
    onChange: (f) => listeners.push(f), spoken,
  };
})();
