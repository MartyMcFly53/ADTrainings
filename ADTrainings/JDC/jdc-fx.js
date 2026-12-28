"use strict";
/* ==========================================
   JDC FX – Live-Dartboard, Shirt, Verlauf, Sound und Effekte.
   Hängt sich an jdc.js, die Spiellogik bleibt unverändert. Nach jdc.js und jdc-board.js laden.
========================================== */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener("animationend", () => el.classList.remove(cls), { once: true }); };

  /* ---------- Sound ---------- */
  let AC = null, soundOn = localStorage.getItem("jdc_sound") !== "off";
  const audio = () => { if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); } if (AC.state === "suspended") AC.resume(); return AC; };
  const env = (g, t, a, d, p) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); };
  const tone = (f, t, d, type, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); env(g, t, .008, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  const sweep = (f1, f2, t, d, p) => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(f2, t + d); env(g, t, .004, d, p); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + .05); };
  function click(t, p) { const n = Math.floor(AC.sampleRate * .05), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); const s = AC.createBufferSource(), g = AC.createGain(), f = AC.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800; g.gain.value = p; s.buffer = b; s.connect(f).connect(g).connect(AC.destination); s.start(t); }
  const play = (fn) => { if (soundOn && audio()) fn(AC.currentTime + .01); };
  const sHit = () => play(t => { sweep(190, 60, t, .16, .5); click(t, .35); tone(1175, t + .03, .12, "triangle", .1); });
  const sMiss = () => play(t => { sweep(120, 45, t, .2, .4); click(t, .12); });
  const sBonus = () => play(t => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { tone(f, t + i * .09, .45, "triangle", .15); tone(f / 2, t + i * .09, .45, "sawtooth", .04); }); });
  const sLevel = () => play(t => { [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * .07, .3, "square", .06)); });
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
  function banner(big, sub, color) {
    const b = document.createElement("div"); b.className = "fx-banner"; b.innerHTML = `<b${color ? ` style="color:${color}"` : ""}>${big}</b><span>${sub}</span>`; document.body.appendChild(b); setTimeout(() => b.remove(), 3500);
  }

  /* ---------- Spiellogik-Helfer (Solo & 2-Spieler über getActiveThrows) ---------- */
  const activeThrows = () => (typeof getActiveThrows === "function" ? getActiveThrows() : state.throws);
  const vIdxNow = () => Math.min(18, Math.floor(activeThrows().length / 3));
  const waiting = () => state.waitingForTakeout && activeThrows().length > 0 && activeThrows().length % 3 === 0;
  const curVisit = () => waiting() ? vIdxNow() - 1 : vIdxNow();
  function isHit(t, v, i) {
    const d = JDC_VISITS[v]; if (!d) return false;
    if (d.type === "number") return t.number === d.targetNum && t.multiplier > 0;
    const tv = d.targets[i]; return tv === 50 ? (t.isDouble && (t.number === 50 || /DBULL/i.test(t.value))) : (t.isDouble && t.number === tv);
  }
  const hasShanghai = (arr, v) => {
    const d = JDC_VISITS[v]; if (!d || d.type !== "number") return false;
    const th = arr.slice(v * 3, v * 3 + 3); if (th.length < 3) return false;
    const m = new Set(th.filter(t => t.number === d.targetNum).map(t => t.multiplier));
    return m.has(1) && m.has(2) && m.has(3);
  };
  function visitScore(arr, v) {
    if (typeof computeVisitScore === "function") return computeVisitScore(arr, v);
    const d = JDC_VISITS[v], th = arr.slice(v * 3, v * 3 + 3); let s = 0;
    if (!d || !th.length) return 0;
    if (d.type === "number") { th.forEach(t => { if (t.number === d.targetNum) s += t.score; }); if (hasShanghai(arr, v)) s += 100; }
    else th.forEach((t, i) => { if (isHit(t, v, i)) s += d.targets[i] === 50 ? 100 : 50; });
    return s;
  }

  /* ---------- Shirt ---------- */
  const SHIRTS = [{ min: 0, name: "Weiß", c: "#e7e2d6" }, { min: 150, name: "Lila", c: "#b06cff" }, { min: 300, name: "Gelb", c: "#ffd23f" }, { min: 450, name: "Grün", c: "#38d27c" }, { min: 600, name: "Blau", c: "#4aa3ff" }, { min: 700, name: "Rot", c: "#ff5a5f" }, { min: 850, name: "Schwarz", c: "#1b1d22" }];
  const shirtIdx = (score) => { let k = 0; SHIRTS.forEach((s, i) => { if (score >= s.min) k = i; }); return k; };
  const SHIRT_SVG = `<svg viewBox="0 0 120 110"><path class="shirt-body" d="M40 6L22 14 4 36l16 12 10-8v64h60V40l10 8 16-12L98 14 80 6Q60 24 40 6Z"/><path d="M40 6Q60 24 80 6" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="3"/><path d="M30 40v64M90 40v64" stroke="rgba(0,0,0,.12)" stroke-width="1.5" fill="none"/><path d="M50 60q10 8 20 0" fill="none" stroke="rgba(0,0,0,.12)" stroke-width="1.5"/></svg>`;
  window.JDC_SHIRT_SVG = SHIRT_SVG;

  /* ---------- Oberfläche aufbauen ---------- */
  let wrap, svg, layer, tlEl, shirtWrap, nextEl; const darts = new Map();
  document.addEventListener("DOMContentLoaded", () => {
    const mount = $("boardMount"); if (!mount) return;
    mount.innerHTML = `<div class="fx-board" id="fxBoard">${DartBoard.svg()}</div>`; wrap = $("fxBoard"); svg = wrap.querySelector("svg"); layer = svg.querySelector(".darts-layer");
    tlEl = $("tlMount"); shirtWrap = $("shirtMount"); nextEl = $("nextMount");
    shirtWrap.innerHTML = SHIRT_SVG; svg.querySelectorAll(".hl,.hd").forEach(e => e.classList.remove("on"));
    const bar = document.querySelector(".header-actions");
    if (bar && !$("soundBtn")) { const b = document.createElement("button"); b.id = "soundBtn"; b.className = "hdr-btn"; paintBtn(b); b.onclick = () => { soundOn = !soundOn; localStorage.setItem("jdc_sound", soundOn ? "on" : "off"); paintBtn(b); if (soundOn) sHit(); }; bar.insertBefore(b, bar.querySelector(".btn-ip")); }
    document.addEventListener("pointerdown", () => audio(), { once: true });
  });
  const SPK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/>';
  const ON = SPK + '<path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>', OFF = SPK + '<path d="M17 9l5 6M22 9l-5 6"/></svg>';
  const paintBtn = (b) => { b.innerHTML = (soundOn ? ON : OFF) + (soundOn ? "Sound an" : "Sound aus"); b.style.opacity = soundOn ? 1 : .6; };

  /* ---------- Zeichnen ---------- */
  function setTargets() {
    const arr = activeThrows();
    svg.querySelectorAll(".hl,.hd").forEach(e => e.classList.remove("on", "cur"));
    svg.querySelectorAll(".num").forEach(e => e.classList.remove("on"));
    if (!state.trainingActive || state.sessionFinished || waiting()) return;
    const v = vIdxNow(), d = JDC_VISITS[v]; if (!d) return;
    if (d.type === "number") { svg.querySelectorAll(`.hl[data-n="${d.targetNum}"]`).forEach(e => e.classList.add("on")); svg.querySelectorAll(`.num[data-n="${d.targetNum}"]`).forEach(e => e.classList.add("on")); }
    else d.targets.forEach((tv, i) => { const key = tv === 50 ? "BULL" : String(tv); svg.querySelectorAll(`.hd[data-n="${key}"]`).forEach(e => { e.classList.add("on"); if (i === arr.length % 3) e.classList.add("cur"); }); });
  }
  function syncDarts() {
    const arr = activeThrows();
    const v = curVisit(), turn = state.trainingActive || arr.length ? arr.slice(v * 3, v * 3 + 3) : [], ids = new Set(turn.map(t => t.id));
    for (const [id, el] of darts) if (!ids.has(id)) { el.classList.add("out"); setTimeout(() => el.remove(), 450); darts.delete(id); }
    turn.forEach((t, i) => {
      const hit = isHit(t, v, i); let el = darts.get(t.id);
      if (el && el.dataset.v !== t.value) { el.remove(); darts.delete(t.id); el = null; }
      if (!el) {
        const p = DartBoard.pos(t), fresh = justThrown === t.id;
        layer.insertAdjacentHTML("beforeend", `<g class="dart ${hit ? "hit" : "miss"}${fresh ? " fresh" : ""}" data-v="${t.value}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="dart-in"><line class="shaft" x1="0" y1="0" x2="15" y2="-15"/><path class="fl" d="M12 -12L25 -15L22 -26Z"/><circle class="tip" r="2.6"/></g><circle class="impact" r="5"/></g>`);
        el = layer.lastElementChild; darts.set(t.id, el);
      } else { el.classList.toggle("hit", hit); el.classList.toggle("miss", !hit); }
    });
  }
  function paintTimeline() {
    const arr = activeThrows();
    const groups = [["TEIL 1", 0, 6], ["TEIL 2", 6, 13], ["TEIL 3", 13, 19]], cur = state.trainingActive && !waiting() ? vIdxNow() : -1;
    tlEl.innerHTML = `<div class="tl-groups">` + groups.map(([n, a, b]) => {
      let h = `<div><div class="tl-name">${n}</div><div class="tl-g">`;
      for (let v = a; v < b; v++) {
        const done = arr.length >= (v + 1) * 3, sc = done ? visitScore(arr, v) : 0;
        const cls = done ? (sc === 0 ? "done zero" : sc >= 100 ? "done big" : "done") : v === cur ? "cur" : "";
        h += `<div class="pip ${cls}" data-v="${v}">${done ? sc : ""}</div>`;
      }
      return h + `</div></div>`;
    }).join("") + `</div>`;
    const nowDone = Math.floor(arr.length / 3), el = tlEl.querySelector(`.pip[data-v="${nowDone - 1}"]`);
    if (el && el.classList.contains("done") && prevDone < nowDone && !reduce) el.classList.add("new");
    prevDone = nowDone;
  }
  let prevDone = 0, prevLevel = 0;
  function paintShirt(score) {
    const k = shirtIdx(score), s = SHIRTS[k], nx = SHIRTS[k + 1];
    shirtWrap.querySelector(".shirt-body").style.fill = s.c;
    if (nx) { const pct = Math.min(100, (score - s.min) / (nx.min - s.min) * 100);
      nextEl.innerHTML = `Noch <b>${nx.min - score}</b> Punkte bis <b style="color:${nx.c === "#1b1d22" ? "#efe6cf" : nx.c}">${nx.name}</b><div class="bar"><i style="width:${pct}%;background:${nx.c === "#1b1d22" ? "#efe6cf" : nx.c}"></i></div>`; }
    else nextEl.innerHTML = `<b>Höchste Stufe erreicht</b><div class="bar"><i style="width:100%;background:#efe6cf"></i></div>`;
    if (k > prevLevel && !reduce) { restart(shirtWrap, "levelup"); sLevel(); const [x, y] = center(shirtWrap); burst(x, y, { count: 50, colors: [s.c === "#1b1d22" ? "#efe6cf" : s.c, "#ffffff", "#ffb531"], speed: 7, life: 70, round: true }); toastLevel(s); }
    prevLevel = k;
  }
  function toastLevel(s) { const t = document.createElement("div"); t.className = "fx-toast"; t.style.color = s.c === "#1b1d22" ? "#efe6cf" : s.c; t.textContent = `Neue Stufe: ${s.name}`; shirtWrap.parentNode.style.position = "relative"; shirtWrap.parentNode.appendChild(t); setTimeout(() => t.remove(), 1700); }

  let justThrown = null;
  const origUpdate = window.updateUI;
  window.updateUI = function () {
    origUpdate();
    if (!svg) return;
    setTargets(); syncDarts(); paintTimeline(); paintShirt(calculateScoreAndStats().totalScore); justThrown = null;
  };

  /* ---------- Würfe (Solo & 2-Spieler) ---------- */
  const origReg = window.registerThrow;
  window.registerThrow = function (hit) {
    const arrBefore = activeThrows();
    const before = arrBefore.length, sb = calculateScoreAndStats().totalScore;
    const v = Math.min(18, Math.floor(before / 3)), shBefore = hasShanghai(arrBefore, v);
    origReg(hit);
    const arrAfter = activeThrows();
    if (!svg || arrAfter.length === before) return;
    const t = arrAfter[arrAfter.length - 1], vi = Math.min(18, Math.floor((arrAfter.length - 1) / 3)), i = (arrAfter.length - 1) % 3, ok = isHit(t, vi, i);
    justThrown = t.id; syncDarts(); justThrown = null;
    const gain = calculateScoreAndStats().totalScore - sb, el = darts.get(t.id), [x, y] = el ? center(el) : center(wrap);
    ok ? sHit() : sMiss();
    if (!reduce) {
      restart(wrap, ok ? "fx-hit" : "fx-miss");
      burst(x, y, ok ? { count: 16, colors: COL.good, speed: 4.5, gravity: .16, life: 45, round: true } : { count: 8, colors: COL.bad, speed: 3, life: 35, round: true });
      const g2 = gain - (!shBefore && hasShanghai(arrAfter, vi) ? 100 : 0), p = document.createElement("div");
      p.className = "fx-pts" + (g2 > 0 ? "" : " zero"); p.textContent = g2 > 0 ? "+" + g2 : "0"; wrap.appendChild(p); setTimeout(() => p.remove(), 1300);
    }
    if (!shBefore && hasShanghai(arrAfter, vi)) {
      sBonus(); banner("SHANGHAI", "+100 Bonuspunkte", "#ffb531");
      if (!reduce) { const w = innerWidth, h = innerHeight; for (const [bx, a] of [[w * .1, -1.1], [w * .9, -Math.PI + 1.1]]) burst(bx, h * .95, { count: 80, colors: COL.party, speed: 19, gravity: .35, life: 140, angle: a, spread: .7 }); }
    }
  };

  const origFinish = window.finishJDCSession;
  window.finishJDCSession = function () {
    origFinish(); const sc = calculateScoreAndStats().totalScore, s = SHIRTS[shirtIdx(sc)], c = s.c === "#1b1d22" ? "#efe6cf" : s.c;
    sFinish(); banner(`${sc}`, `SHIRT-STUFE ${s.name.toUpperCase()}`, c);
    if (!reduce) { const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: 100, colors: [c, ...COL.party], speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); }; go(); setTimeout(go, 500); }
  };
  const origStart = window.startGame; window.startGame = function () { origStart(); prevDone = 0; prevLevel = 0; };
})();
