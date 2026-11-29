"use strict";
/* ==========================================
   CATCH 40 FX – Live-Dartboard mit Checkout-Route, Zielkarte, Sound und Effekte.
   Hängt sich an catch40.js, die Spiellogik bleibt unverändert. Nach catch40.js und catch40-board.js laden.
========================================== */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener("animationend", () => el.classList.remove(cls), { once: true }); };

  /* ---------- Sound ---------- */
  let AC = null, soundOn = localStorage.getItem("c40_sound") !== "off";
  const audio = () => { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); } if (AC.state === "suspended") AC.resume(); return AC; };
  const env = (g, t, a, d, p) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
  const tone = (f, t, d, type, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); env(g, t, .008, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  const sweep = (f1, f2, t, d, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d); env(g, t, .004, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  function click(t, p) { const n = Math.floor(AC.sampleRate * .05), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800; g.gain.value = p; s.buffer = b; s.connect(f).connect(g).connect(AC.destination); s.start(t); }
  const play = (fn) => { if (soundOn && audio()) fn(AC.currentTime + .01); };
  const sHit = () => play(t => { sweep(190, 60, t, .16, .5); click(t, .35); tone(1175, t + .03, .12, "triangle", .1); });
  const sMiss = () => play(t => { sweep(120, 45, t, .2, .4); click(t, .12); });
  const sBust = () => play(t => { sweep(220, 70, t, .4, .35); tone(110, t, .4, "sawtooth", .08); });
  const sCheck = (pts) => play(t => { const n = pts === 3 ? [523.25, 659.25, 783.99, 1046.5] : pts === 2 ? [523.25, 659.25, 783.99] : [523.25, 659.25]; n.forEach((f, i) => { tone(f, t + i * .09, .4, "triangle", .15); tone(f / 2, t + i * .09, .4, "sawtooth", .04); }); });
  const sFail = () => play(t => { [392, 330, 262].forEach((f, i) => tone(f, t + i * .12, .3, "triangle", .12)); });
  const sFinish = () => play(t => { [261.63, 329.63, 392, 523.25, 659.25].forEach((f, i) => { tone(f, t + i * .12, .6, "triangle", .15); tone(f / 2, t + i * .12, .6, "sawtooth", .05); }); });

  /* ---------- Partikel ---------- */
  const cv = document.createElement("canvas"); cv.id = "fxCanvas"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); let parts = [], raf = 0;
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
  const COL = { spark: ["#ffb531", "#ffd98a", "#ffffff"], good: ["#38d27c", "#9af0bd", "#ffffff"], bad: ["#e5484d", "#8d8f98"], party: ["#ffb531", "#38d27c", "#4aa3ff", "#efe6cf", "#ffffff"] };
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
  function banner(big, sub, color) { const b = document.createElement("div"); b.className = "fx-banner"; b.innerHTML = `<b${color ? ` style="color:${color}"` : ""}>${big}</b><span>${sub}</span>`; document.body.appendChild(b); setTimeout(() => b.remove(), 3500); }
  const PC = { 3: "#38d27c", 2: "#4aa3ff", 1: "#ffb531", 0: "#e5484d" };

  /* ---------- Aufbau ---------- */
  let wrap, svg, layer, routeLayer, mapEl, cells = [];
  document.addEventListener("DOMContentLoaded", () => {
    const mount = $("boardMount"); if (!mount) return;
    mount.innerHTML = `<div class="fx-board" id="fxBoard">${DartBoard.svg()}</div>`; wrap = $("fxBoard"); svg = wrap.querySelector("svg"); layer = svg.querySelector(".darts-layer"); routeLayer = svg.querySelector(".route-layer");
    mapEl = $("mapMount"); mapEl.innerHTML = `<div class="cmap">${CATCH40_TARGETS.map(t => `<div class="cell40" data-t="${t}">${t}</div>`).join("")}</div><div class="legend"><span><i style="background:var(--p3)"></i>3 Pkt.</span><span><i style="background:var(--p2)"></i>2 Pkt.</span><span><i style="background:var(--p1)"></i>1 Pkt.</span><span><i style="background:var(--p0)"></i>verpasst</span></div>`;
    cells = [...mapEl.querySelectorAll(".cell40")];
    const bar = document.querySelector(".header-actions");
    if (bar) { const b = document.createElement("button"); b.id = "soundBtn"; b.className = "hdr-btn"; paintBtn(b); b.onclick = () => { soundOn = !soundOn; localStorage.setItem("c40_sound", soundOn ? "on" : "off"); paintBtn(b); if (soundOn) sHit(); }; bar.insertBefore(b, bar.querySelector(".btn-ip")); }
    document.addEventListener("pointerdown", () => audio(), { once: true });
  });
  const SPK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/>';
  const ON = SPK + '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>', OFF = SPK + '<path d="M17 9l5 6M22 9l-5 6"/></svg>';
  const paintBtn = (b) => { b.innerHTML = (soundOn ? ON : OFF) + (soundOn ? "Sound an" : "Sound aus"); b.style.opacity = soundOn ? 1 : .6; };

  /* ---------- Zeichnen ---------- */
  function drawRoute(sim) {
    routeLayer.innerHTML = ""; const el = $("checkoutSuggestion"); el.innerHTML = "";
    const route = CHECKOUT_ROUTES[sim.remaining]; if (!route || sim.finished) { el.innerHTML = '<span class="chip plain">Setup spielen</span>'; return; }
    const steps = route.split(" ");
    el.innerHTML = steps.map((s, i) => `${i ? '<span class="chip-arr">›</span>' : ""}<span class="chip${i === steps.length - 1 ? " fin" : ""}" style="animation-delay:${i * .08}s">${s}</span>`).join("");
    if (state.waitingForTakeout) return;
    let h = ""; steps.forEach((s, i) => { const sh = DartBoard.shape(s), a = DartBoard.anchor(s), fin = i === steps.length - 1 ? " fin" : "";
      h += (sh.t === "circle" ? `<circle class="rt${fin}" r="${sh.r}"/>` : `<path class="rt${fin}" d="${sh.d}"/>`) + `<g transform="translate(${a.x.toFixed(1)} ${a.y.toFixed(1)})"><circle class="rb${fin}" r="9"/><text class="rbt${fin}">${i + 1}</text></g>`; });
    routeLayer.innerHTML = h;
  }
  const darts = new Map(); let justThrown = null;
  function syncDarts(sim) {
    let show = sim.currentVisitDarts; if (!state.waitingForTakeout && sim.dartsUsedOnTarget % 3 === 0) show = [];
    const ids = new Set(show.map(t => t.id));
    for (const [id, el] of darts) if (!ids.has(id)) { el.classList.add("out"); setTimeout(() => el.remove(), 450); darts.delete(id); }
    show.forEach(t => {
      const ok = t.value !== "MISS"; let el = darts.get(t.id);
      if (el && el.dataset.v !== t.value) { el.remove(); darts.delete(t.id); el = null; }
      if (!el) { const p = DartBoard.pos(t.value), fresh = justThrown === t.id;
        layer.insertAdjacentHTML("beforeend", `<g class="dart ${ok ? "hit" : "miss"}${fresh ? " fresh" : ""}" data-v="${t.value}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="dart-in"><line class="shaft" x1="0" y1="0" x2="15" y2="-15"/><path class="fl" d="M12 -12L25 -15L22 -26Z"/><circle class="tip" r="2.6"/></g><circle class="impact" r="5"/></g>`);
        el = layer.lastElementChild; darts.set(t.id, el); }
      else { el.classList.toggle("hit", ok); el.classList.toggle("miss", !ok); }
    });
  }
  function paintMap(sim) {
    cells.forEach((c, i) => { const r = sim.completedTargets[i]; c.className = "cell40" + (r ? " p" + r.points : i === sim.targetIdx && !sim.finished && !(state.waitingForTakeout && sim.dartsUsedOnTarget === 0) ? " cur" : ""); });
    if (!state.waitingForTakeout && !sim.finished) cells[sim.targetIdx]?.classList.add("cur");
  }
  function tween(el, from, to) {
    if (reduce || from === to) return; const t0 = performance.now();
    (function step(t) { const k = Math.min(1, (t - t0) / 450); el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); })(t0);
  }

  /* ---------- updateUI erweitern ---------- */
  let prev = { done: 0, rem: 61, tidx: 0, pts: 0, lvl: "" };
  const origUpdate = window.updateUI;
  window.updateUI = function () {
    origUpdate();
    if (!svg) return;
    const sim = simulateCatch40(), remEl = $("remainingScore"), remNum = Number(remEl.textContent), lvl = getLevelBadge(sim.totalPoints).text;
    drawRoute(sim); syncDarts(sim); paintMap(sim);
    if (Number.isFinite(remNum) && sim.targetIdx === prev.tidx && remNum < prev.rem) tween(remEl, prev.rem, remNum);
    if (sim.completedTargets.length > prev.done) {
      const r = sim.completedTargets[sim.completedTargets.length - 1], cell = cells[sim.completedTargets.length - 1];
      if (cell && !reduce) cell.classList.add("new"); resultFx(r);
    }
    if (prev.lvl && lvl !== prev.lvl && !reduce) restart($("levelBadge"), "fx-bump");
    prev = { done: sim.completedTargets.length, rem: Number.isFinite(remNum) ? remNum : prev.rem, tidx: sim.targetIdx, pts: sim.totalPoints, lvl };
    justThrown = null;
  };
  function resultFx(r) {
    const col = PC[r.points], [x, y] = center($("remainingScore"));
    if (r.points > 0) { sCheck(r.points); restart($("remainingScore"), "fx-check"); burst(x, y, { count: r.points === 3 ? 90 : r.points === 2 ? 55 : 30, colors: r.points === 3 ? COL.party : [col, "#ffffff", "#ffd98a"], speed: r.points === 3 ? 10 : 7, life: 80, round: true }); }
    else { sFail(); burst(x, y, { count: 18, colors: COL.bad, speed: 4, gravity: .25, life: 45, round: true }); }
    popup(r.points > 0 ? `+${r.points}` : "verpasst", col);
  }
  function popup(text, color) { if (reduce) return; const p = document.createElement("div"); p.className = "fx-pts" + (text === "verpasst" ? " zero" : ""); p.style.color = color; p.textContent = text; wrap.appendChild(p); setTimeout(() => p.remove(), 1300); }

  /* ---------- Würfe ---------- */
  const origReg = window.registerThrow;
  window.registerThrow = function (hit) {
    const before = simulateCatch40(), n0 = state.throws.length; origReg(hit);
    if (!svg || state.throws.length === n0) return;
    const t = state.throws[state.throws.length - 1], after = simulateCatch40(), ok = t.value !== "MISS";
    justThrown = t.id; syncDarts(after); justThrown = null;
    const el = darts.get(t.id), [x, y] = el ? center(el) : center(wrap);
    ok ? sHit() : sMiss();
    if (!reduce) { restart(wrap, ok ? "fx-hit" : "fx-miss"); burst(x, y, ok ? { count: 14, colors: t.isDouble ? COL.good : COL.spark, speed: 4.5, gravity: .16, life: 45, round: true } : { count: 8, colors: COL.bad, speed: 3, life: 35, round: true }); }
    if (after.targetIdx === before.targetIdx && after.remaining > before.remaining) { sBust(); popup("BUST", "#e5484d"); if (!reduce) { restart($("remainingScore"), "fx-bust"); restart(wrap, "fx-miss"); } }
  };

  const origFinish = window.finishCatch40Session;
  window.finishCatch40Session = function (sim) {
    origFinish(sim); const lvl = getLevelBadge(sim.totalPoints);
    sFinish(); banner(`${sim.totalPoints} / 120`, lvl.text.split(" (")[0].toUpperCase(), lvl.color);
    if (!reduce) { const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: 100, colors: COL.party, speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); }; go(); setTimeout(go, 500); }
  };
})();
