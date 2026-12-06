"use strict";
/* ==========================================
   SEGMENT FX – Modus-Auswahl, Wurfband, Donut, Serie, Sound und Effekte.
   Hängt sich an script.js, die Spiellogik bleibt weitgehend unverändert. Nach script.js laden.
========================================== */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener("animationend", () => el.classList.remove(cls), { once: true }); };

  /* ---------- Sound (T20 bleibt dein eigener Sound aus sounds/t20.mp3) ---------- */
  let AC = null, soundOn = localStorage.getItem("seg_sound") !== "off";
  const audio = () => { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); } if (AC.state === "suspended") AC.resume(); return AC; };
  const env = (g, t, a, d, p) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
  const tone = (f, t, d, type, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); env(g, t, .008, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  const sweep = (f1, f2, t, d, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d); env(g, t, .004, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  function click(t, p) { const n = Math.floor(AC.sampleRate * .05), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800; g.gain.value = p; s.buffer = b; s.connect(f).connect(g).connect(AC.destination); s.start(t); }
  const play = (fn) => { if (soundOn && audio()) fn(AC.currentTime + .01); };
  const sHit = (m) => play(t => { sweep(190, 60, t, .16, .5); click(t, .35); tone(m === 3 ? 1568 : m === 2 ? 1319 : 1175, t + .03, .14, "triangle", .1); if (m === 3) { tone(2093, t + .1, .25, "triangle", .08); } });
  const sNear = () => play(t => { sweep(160, 55, t, .18, .4); click(t, .2); tone(660, t + .04, .1, "square", .03); });
  const sMiss = () => play(t => { sweep(120, 45, t, .2, .4); click(t, .12); });
  const sStreak = () => play(t => { for (let i = 0; i < 5; i++) tone(440 * Math.pow(1.122, i * 2), t + i * .06, .25, "square", .05); });
  const sFinish = () => play(t => { [261.63, 329.63, 392, 523.25, 659.25].forEach((f, i) => { tone(f, t + i * .12, .6, "triangle", .15); tone(f / 2, t + i * .12, .6, "sawtooth", .05); }); });

  /* ---------- Partikel ---------- */
  const cv = document.createElement("canvas"); cv.id = "fxCanvas"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); let parts = [], raf = 0;
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
  const COL = { m1: ["#38d27c", "#9af0bd", "#ffffff"], m2: ["#4aa3ff", "#a9d3ff", "#ffffff"], m3: ["#ffb531", "#ffd98a", "#ffffff"], near: ["#ffb531", "#8d8f98"], bad: ["#e5484d", "#8d8f98"], party: ["#ffb531", "#38d27c", "#4aa3ff", "#efe6cf", "#ffffff"] };
  function burst(x, y, o) {
    if (reduce) return;
    for (let i = 0; i < o.count; i++) { const a = (o.angle ?? 0) + (Math.random() - .5) * (o.spread ?? 6.283), v = (o.speed ?? 5) * (.4 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: o.gravity ?? .2, s: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 0, max: o.life ?? 70, c: o.colors[i % o.colors.length], round: !!o.round }); }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height); parts = parts.filter(p => p.life++ < p.max && p.y < cv.height + 30);
    for (const p of parts) { p.vy += p.g; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.globalAlpha = Math.max(0, Math.min(1, (p.max - p.life) / 20)); ctx.fillStyle = p.c; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 6.3); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    raf = parts.length ? requestAnimationFrame(tick) : 0; if (!raf) ctx.clearRect(0, 0, cv.width, cv.height);
  }
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  function banner(big, sub) { const b = document.createElement("div"); b.className = "fx-banner"; b.innerHTML = `<b>${big}</b><span>${sub}</span>`; document.body.appendChild(b); setTimeout(() => b.remove(), 3500); }

  /* ---------- Modus-Auswahl ---------- */
  function syncModeUI() {
    const bull = Number($("target").value) === 25, chips = [...document.querySelectorAll("#modeChips .chip-btn")], tri = chips.find(c => c.dataset.mode === "triple");
    tri.disabled = bull; if (bull && $("mode").value === "triple") setMode("all");
    chips.forEach(c => c.classList.toggle("active", c.dataset.mode === $("mode").value));
  }
  function setMode(m) { $("mode").value = m; syncModeUI(); updateUI(); }

  /* ---------- Anzeige ---------- */
  const modeNow = () => state.trainingActive || state.sessionFinished ? state.mode : $("mode").value;
  const targetNow = () => state.trainingActive || state.sessionFinished ? state.targetNumber : (Number($("target").value) || 20);
  const targetText = (n, m) => n === 25 ? (m === "double" ? "DBULL" : m === "triple" ? "-" : "BULL") : m === "double" ? "D" + n : m === "triple" ? "T" + n : String(n);
  const MODE_INFO = { all: "Ganze Zahl · Single, Double und Triple zählen", double: "Nur Double zählt · Single und Triple sind daneben", triple: "Nur Triple zählt · Single und Double sind daneben" };
  let prevTarget = "", prevLen = 0, prevStreak = 0;
  const streaks = () => { let cur = 0, best = 0, run = 0; state.throws.forEach(t => { if (isHit(t)) { run++; best = Math.max(best, run); } else run = 0; }); for (let i = state.throws.length - 1; i >= 0 && isHit(state.throws[i]); i--) cur++; return { cur, best }; };

  function paint() {
    const n = targetNow(), m = modeNow(), txt = targetText(n, m), tEl = $("targetDisplay");
    if (txt !== prevTarget) { tEl.textContent = txt; if (prevTarget && !reduce) restart(tEl, "swap"); prevTarget = txt; }
    $("modeInfo").textContent = MODE_INFO[m];
    /* Wurfband */
    const N = state.trainingActive || state.sessionFinished ? state.totalDartsLimit : (parseInt($("darts").value) || 30);
    let h = "";
    for (let g = 0; g < Math.ceil(N / 3); g++) { h += '<div class="band-g">'; for (let k = 0; k < 3 && g * 3 + k < N; k++) { const i = g * 3 + k, t = state.throws[i]; let cls = "bp";
      if (t) cls += isHit(t) ? ` hit m${t.multiplier}` : isSameNumber(t) ? " near" : " miss"; else if (i === state.throws.length && state.trainingActive && !state.waitingForTakeout) cls += " cur";
      h += `<div class="${cls}" ${t ? `title="${t.value}"` : ""}></div>`; } h += "</div>"; }
    $("bandMount").innerHTML = h;
    if (state.throws.length > prevLen && !reduce) { const pips = $("bandMount").querySelectorAll(".bp"); pips[state.throws.length - 1]?.classList.add("new"); }
    /* Donut und Serie */
    const rate = parseFloat($("hitRate").textContent) || 0; $("donutVal").style.strokeDasharray = `${Math.min(100, rate)} 100`;
    const s = streaks(); $("streakMount").innerHTML = `<span class="${s.cur >= 3 ? "on" : ""}">Serie <b>${s.cur}</b></span><span>Beste Serie <b>${s.best}</b></span>`;
    prevLen = state.throws.length; prevStreak = s.cur;
  }

  function tween(el, from, to) {
    if (reduce || from === to) return; const t0 = performance.now();
    (function step(t) { const k = Math.min(1, (t - t0) / 450); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); })(t0);
    restart(el, "fx-bump");
  }

  let prevScore = 0;
  const origUpdate = window.updateUI;
  window.updateUI = function () {
    origUpdate(); if (!$("bandMount")) return;
    const sc = Number($("score").textContent) || 0; tween($("score"), prevScore, sc); prevScore = sc; paint();
  };

  /* ---------- Würfe ---------- */
  const origReg = window.registerThrow;
  window.registerThrow = function (hit) {
    const n0 = state.throws.length, before = streaks().cur; origReg(hit);
    if (state.throws.length === n0) return;
    const t = state.throws[state.throws.length - 1], ok = isHit(t), near = !ok && isSameNumber(t), m = t.multiplier;
    const card = document.querySelectorAll("#lastThrows .throw-card")[(state.throws.length - 1) % 3], [x, y] = card ? center(card) : [innerWidth / 2, innerHeight / 2];
    const own = t.number === 20 && t.multiplier === 3; // dafür spielt script.js deinen t20.mp3
    if (ok) { if (!own) sHit(m); } else if (near) sNear(); else sMiss();
    if (card && !reduce) { card.classList.add("land"); if (ok && m === 3) card.classList.add("m3"); if (!ok && !near) card.classList.add("miss"); }
    burst(x, y, ok ? { count: m === 3 ? 46 : m === 2 ? 28 : 16, colors: COL["m" + m], speed: m === 3 ? 8 : 5, gravity: .16, life: 55, round: true } : near ? { count: 10, colors: COL.near, speed: 3, life: 40, round: true } : { count: 8, colors: COL.bad, speed: 3, life: 35, round: true });
    if (!reduce) { const p = document.createElement("div"); p.className = "fx-pts"; p.style.color = ok ? ["", "#38d27c", "#4aa3ff", "#ffb531"][m] : near ? "#ffb531" : "#8d8f98"; p.textContent = ok ? "+" + t.score : near ? "falscher Ring" : "0"; if (near) p.style.fontSize = "26px"; $("targetPanel").appendChild(p); setTimeout(() => p.remove(), 1300); }
    const s = streaks().cur;
    if (ok && s > before && [3, 5, 8, 10, 15, 20].includes(s) && !reduce) { const tt = document.createElement("div"); tt.className = "fx-toast"; tt.textContent = `Serie ${s}`; $("targetPanel").appendChild(tt); setTimeout(() => tt.remove(), 1600); sStreak(); }
  };

  /* ---------- Ende ---------- */
  const origFinish = window.finishTrainingSession;
  window.finishTrainingSession = function () {
    const old = JSON.parse(localStorage.getItem("dartHistory") || "[]").filter(h => h.target === state.targetNumber && h.darts === state.totalDartsLimit && (h.mode || "all") === state.mode).map(h => h.score);
    const best = old.length ? Math.max(...old) : -1;
    origFinish();
    const sc = state.throws.reduce((s, t) => s + (isHit(t) ? t.score : 0), 0), hits = state.throws.filter(isHit).length, rec = sc > best;
    const rate = state.throws.length ? (hits / state.throws.length * 100).toFixed(1) : "0.0";
    sFinish(); banner(rec && best >= 0 ? "REKORD" : String(sc), rec && best >= 0 ? `${sc} Punkte · ${rate}% Treffer` : `${sc} PUNKTE · ${rate}% TREFFER`);
    if (!reduce) { const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: rec ? 110 : 70, colors: COL.party, speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); }; go(); setTimeout(go, 500); }
  };

  /* ---------- Oberfläche ---------- */
  const SPK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/>';
  const ON = SPK + '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>', OFF = SPK + '<path d="M17 9l5 6M22 9l-5 6"/></svg>';
  const paintBtn = (b) => { b.innerHTML = (soundOn ? ON : OFF) + (soundOn ? "Sound an" : "Sound aus"); b.style.opacity = soundOn ? 1 : .6; };
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("#modeChips .chip-btn").forEach(c => c.addEventListener("click", () => { if (state.trainingActive) return; setMode(c.dataset.mode); }));
    $("target").addEventListener("input", () => { syncModeUI(); updateUI(); }); $("darts").addEventListener("input", () => updateUI());
    const bar = document.querySelector(".header-actions");
    if (bar) { const b = document.createElement("button"); b.id = "soundBtn"; b.className = "hdr-btn"; paintBtn(b); b.onclick = () => { soundOn = !soundOn; localStorage.setItem("seg_sound", soundOn ? "on" : "off"); paintBtn(b); if (soundOn) sHit(1); }; bar.insertBefore(b, bar.querySelector(".btn-ip")); }
    document.addEventListener("pointerdown", () => audio(), { once: true });
    syncModeUI(); updateUI();
  });
  const origStart = window.startGame; window.startGame = function () { origStart(); prevLen = 0; prevScore = 0; syncModeUI(); updateUI(); };
})();
