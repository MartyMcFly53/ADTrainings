"use strict";
/* ==========================================
   A1 FX – Live-Dartboard, Serie, Rekord-Tempo, Sound und Effekte.
   Hängt sich an a1.js, die Spiellogik bleibt unverändert. Nach a1.js und a1-board.js laden.
========================================== */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener("animationend", () => el.classList.remove(cls), { once: true }); };

  /* ---------- Sound (synthetisch, abschaltbar) ---------- */
  let AC = null, soundOn = localStorage.getItem("a1_sound") !== "off";
  const audio = () => { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); } if (AC.state === "suspended") AC.resume(); return AC; };
  const env = (g, t, a, d, p) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
  const tone = (f, t, d, type, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); env(g, t, .008, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  const sweep = (f1, f2, t, d, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d); env(g, t, .004, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  function click(t, p) { const n = Math.floor(AC.sampleRate * .05), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800; g.gain.value = p; s.buffer = b; s.connect(f).connect(g).connect(AC.destination); s.start(t); }
  const play = (fn) => { if (soundOn && audio()) fn(AC.currentTime + .01); };
  const sHit = () => play(t => { sweep(190, 60, t, .16, .5); click(t, .35); tone(1175, t + .03, .12, "triangle", .1); });
  const sMiss = () => play(t => { sweep(120, 45, t, .2, .4); click(t, .12); });
  const sRound = () => play(t => { [523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * .08, .35, "triangle", .14)); });
  const sStreak = (n) => play(t => { for (let i = 0; i < Math.min(5, n); i++) tone(440 * Math.pow(1.122, i * 2), t + i * .06, .25, "square", .05); });
  const sFinish = () => play(t => { [261.63, 329.63, 392, 523.25, 659.25].forEach((f, i) => { tone(f, t + i * .12, .6, "triangle", .15); tone(f / 2, t + i * .12, .6, "sawtooth", .05); }); });

  /* ---------- Partikel ---------- */
  const cv = document.createElement("canvas"); cv.id = "fxCanvas"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); let parts = [], raf = 0;
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
  const COL = { spark: ["#ffb531", "#ffd98a", "#ffffff"], good: ["#38d27c", "#9af0bd", "#ffffff"], bad: ["#e5484d", "#8d8f98"], party: ["#ffb531", "#38d27c", "#e5484d", "#efe6cf", "#ffffff"] };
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

  /* ---------- Board ---------- */
  let wrap, svg, layer, streakEl, paceEl; const darts = new Map();
  const nKey = (idx) => { const t = TARGETS[idx]; return t === "BULL" ? "BULL" : String(t); };
  function setTarget() {
    const key = nKey(gameState.currentTargetIndex), done = checkAllTargetsCompleted();
    svg.querySelectorAll(".hl").forEach(e => e.classList.toggle("on", !done && e.dataset.n === key));
    svg.querySelectorAll(".num").forEach(e => e.classList.toggle("on", !done && e.dataset.n === key));
  }
  function setDone(pop) {
    svg.querySelectorAll(".dn").forEach(e => { const t = e.dataset.n === "BULL" ? "BULL" : Number(e.dataset.n), on = (gameState.roundsCompleted[t] || 0) >= 5;
      if (on && !e.classList.contains("on") && pop) restart(e, "pop"); e.classList.toggle("on", on); });
  }
  function syncDarts() {
    const turn = gameState.throws.slice(Math.max(0, gameState.throws.length - gameState.currentTurnThrowsCount)), ids = new Set(turn.map(t => t.id));
    for (const [id, el] of darts) if (!ids.has(id)) { el.classList.add("out"); setTimeout(() => el.remove(), 450); darts.delete(id); }
    turn.forEach(t => {
      let el = darts.get(t.id);
      if (el && el.dataset.v !== t.value) { el.remove(); darts.delete(t.id); el = null; }
      if (!el) {
        const p = DartBoard.pos(t.value), fresh = Date.now() - (t.timestamp || 0) < 900;
        layer.insertAdjacentHTML("beforeend", `<g class="dart ${t.targetHit ? "hit" : "miss"}${fresh ? " fresh" : ""}" data-v="${t.value}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="dart-in"><line class="shaft" x1="0" y1="0" x2="15" y2="-15"/><path class="fl" d="M12 -12L25 -15L22 -26Z"/><circle class="tip" r="2.6"/></g><circle class="impact" r="5"/></g>`);
        el = layer.lastElementChild; el.dataset.fresh = fresh ? "1" : ""; darts.set(t.id, el);
      } else { el.classList.toggle("hit", !!t.targetHit); el.classList.toggle("miss", !t.targetHit); }
    });
  }

  /* ---------- Serie und Rekord-Tempo ---------- */
  const calcStreak = () => { let n = 0; for (let i = gameState.throws.length - 1; i >= 0 && gameState.throws[i].targetHit; i--) n++; return n; };
  function paintStreak(n) { streakEl.querySelector("b").textContent = n; streakEl.classList.toggle("hot", n >= 3 && n < 8); streakEl.classList.toggle("fire", n >= 8); }
  const bestDarts = () => { const h = JSON.parse(localStorage.getItem("a1History") || "[]").map(g => g.totalDarts).filter(Boolean); return h.length ? Math.min(...h) : 0; };
  function paintPace() {
    const best = bestDarts(), done = Object.values(gameState.roundsCompleted).reduce((s, v) => s + v, 0), you = done / 35;
    if (!best) { paceEl.innerHTML = '<div>Rekord-Tempo</div><div class="delta">Noch kein Rekord. Spiele einen Drill zu Ende.</div>'; return; }
    const ghost = Math.min(1, gameState.totalDarts / best), diff = Math.round((you - ghost) * 35);
    paceEl.innerHTML = `<div>Rekord-Tempo (${best} Darts)</div><div class="row you"><span>Du</span><div class="trk"><i style="width:${(you * 100).toFixed(0)}%"></i></div><span>${(you * 100).toFixed(0)}%</span></div>` +
      `<div class="row ghost"><span>Rekord</span><div class="trk"><i style="width:${(ghost * 100).toFixed(0)}%"></i></div><span>${(ghost * 100).toFixed(0)}%</span></div>` +
      `<div class="delta ${diff > 0 ? "ahead" : diff < 0 ? "behind" : ""}">${diff > 0 ? `${diff} Runden vor dem Rekord` : diff < 0 ? `${-diff} Runden hinter dem Rekord` : "Gleichauf mit dem Rekord"}</div>`;
  }
  function toast(text) { if (reduce) return; const t = document.createElement("div"); t.className = "fx-toast"; t.textContent = text; wrap.appendChild(t); setTimeout(() => t.remove(), 1700); }

  /* ---------- Effekte ---------- */
  function throwFx(t, streak, prevStreak) {
    const el = darts.get(t.id), [x, y] = el ? center(el) : center(wrap);
    if (t.targetHit) { sHit(); restart(wrap, "fx-hit"); burst(x, y, { count: 16, colors: COL.good, speed: 4.5, gravity: .16, life: 45, round: true }); }
    else { sMiss(); restart(wrap, "fx-miss"); burst(x, y, { count: 8, colors: COL.bad, speed: 3, gravity: .2, life: 35, round: true }); }
    if (streak > prevStreak && [3, 5, 8, 12, 20].includes(streak)) { toast(`Serie ${streak}`); sStreak(streak); const [cx, cy] = center(wrap); burst(cx, cy, { count: 40, colors: COL.spark, speed: 7, life: 60, round: true }); }
  }
  function roundFx(target, count) {
    sRound(); const [x, y] = center(wrap);
    burst(x, y, { count: count >= 5 ? 90 : 30, colors: count >= 5 ? COL.party : COL.good, speed: count >= 5 ? 10 : 6, life: 80, round: true });
    if (count >= 5) toast(target === "BULL" ? "Bull komplett" : `${target} komplett`);
  }
  function finishFx(record) {
    sFinish(); const b = document.createElement("div"); b.className = "fx-banner"; b.innerHTML = `<b>${record ? "REKORD" : "GESCHAFFT"}</b><span>${record ? "Neue Bestleistung" : "Drill abgeschlossen"}</span>`; document.body.appendChild(b); setTimeout(() => b.remove(), 3500);
    if (reduce) return; const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: record ? 110 : 70, colors: COL.party, speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); };
    go(); setTimeout(go, 500); if (record) setTimeout(() => burst(w / 2, h * .4, { count: 90, colors: COL.spark, speed: 12, gravity: .12, life: 100, round: true }), 1000);
  }

  /* ---------- Einhängen in a1.js ---------- */
  let prev = null;
  const origUpdate = window.updateUIAll;
  window.updateUIAll = function () {
    origUpdate();
    if (!svg) return;
    const cur = { darts: gameState.totalDarts, done: { ...gameState.roundsCompleted }, idx: gameState.currentTargetIndex, streak: calcStreak() };
    syncDarts(); setTarget(); setDone(!!prev); paintStreak(cur.streak); paintPace();
    if (prev) {
      const last = gameState.throws[gameState.throws.length - 1];
      if (cur.darts === prev.darts + 1 && last) throwFx(last, cur.streak, prev.streak);
      for (const k of Object.keys(cur.done)) if (cur.done[k] > prev.done[k]) roundFx(k === "BULL" ? "BULL" : Number(k), cur.done[k]);
      if (cur.idx !== prev.idx && !reduce) restart($("currentTarget"), "fx-swap");
    }
    prev = cur;
  };
  const origEnd = window.endGame;
  window.endGame = function () {
    const best = bestDarts(); origEnd();
    const heat = JSON.parse(localStorage.getItem("a1Heat") || "{}"); gameState.throws.forEach(t => { heat[t.value] = (heat[t.value] || 0) + 1; }); heat._games = (heat._games || 0) + 1; localStorage.setItem("a1Heat", JSON.stringify(heat));
    finishFx(!best || gameState.totalDarts < best);
  };

  /* ---------- Oberfläche ---------- */
  const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/>';
  const ON = SPK + '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>', OFF = SPK + '<path d="M17 9l5 6M22 9l-5 6"/></svg>';
  const paintBtn = (b) => { b.innerHTML = (soundOn ? ON : OFF) + (soundOn ? "Sound an" : "Sound aus"); b.classList.toggle("off", !soundOn); };
  document.addEventListener("DOMContentLoaded", () => {
    const mount = $("boardMount"); if (!mount) return;
    mount.innerHTML = `<div class="fx-board" id="fxBoard">${DartBoard.svg()}<div class="fx-streak" id="fxStreak"><small>Serie</small><b>0</b></div></div>`;
    wrap = $("fxBoard"); svg = wrap.querySelector("svg"); layer = svg.querySelector(".darts-layer"); streakEl = $("fxStreak");
    paceEl = document.createElement("div"); paceEl.className = "fx-pace"; document.querySelector(".stats-grid").after(paceEl);
    const bar = document.querySelector(".status-control-container");
    if (bar) { const b = document.createElement("button"); b.id = "soundBtn"; paintBtn(b); b.onclick = () => { soundOn = !soundOn; localStorage.setItem("a1_sound", soundOn ? "on" : "off"); paintBtn(b); if (soundOn) sHit(); }; bar.insertBefore(b, $("configIpBtn")); }
    document.addEventListener("pointerdown", () => audio(), { once: true });
    updateUIAll();
  });
})();
