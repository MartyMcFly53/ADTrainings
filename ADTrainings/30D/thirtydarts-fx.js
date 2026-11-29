"use strict";
/* ==========================================
   30 DARTS FX – gezeichneter Dart als Fortschrittsbalken (mit Logo auf dem Flight) und Effekte.
   Hängt sich an thirtydarts.js, die Spiellogik bleibt unverändert. Nach thirtydarts.js laden.
   Das Logo wird aus  cowtails-logo-vectorize.svg  (neben der HTML-Datei) geladen.
========================================== */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);
  const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener("animationend", () => el.classList.remove(cls), { once: true }); };
  const LOGO = "cowtails-logo-vectorize.svg", N = 30, X0 = 294, PITCH = 17.2;
  const mix = (a, b, t) => { const p = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const [r1, g1, b1] = p(a), [r2, g2, b2] = p(b); return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`; };
  const cellColor = (i) => mix("#2fd27c", "#ffc23d", i / (N - 1));

  /* ---------- Dart als SVG ---------- */
  function dartSVG() {
    let cells = "", ticks = "";
    for (let i = 0; i < N; i++) {
      const x = X0 + i * PITCH; cells += `<rect class="cell" data-i="${i}" x="${(x + 1.9).toFixed(1)}" y="86" width="13.4" height="28" rx="3" style="--c:${cellColor(i)}"/>`;
      if ((i + 1) % 5 === 0) { const cx = (x + 8.6).toFixed(1); ticks += `<line class="tick" x1="${cx}" y1="70" x2="${cx}" y2="78"/><text class="lbl" data-n="${i + 1}" x="${cx}" y="62">${i + 1}</text>`; }
    }
    const board = [[78, "#1a1d21"], [74, "#1e7f43"], [60, "#e6dbbf"], [46, "#c82829"], [32, "#e6dbbf"], [19, "#1e7f43"], [8, "#c82829"]].map(([r, c]) => `<circle r="${r}" fill="${c}"/>`).join("");
    return `<svg class="dart-svg" viewBox="-70 0 1230 200" aria-label="Dart-Fortschritt">
<defs>
 <linearGradient id="flR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e44546"/><stop offset="1" stop-color="#9e1c1d"/></linearGradient>
 <linearGradient id="steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9ecf1"/><stop offset=".45" stop-color="#9aa0aa"/><stop offset="1" stop-color="#5d626c"/></linearGradient>
 <linearGradient id="shaftG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4f58"/><stop offset=".5" stop-color="#23262b"/><stop offset="1" stop-color="#15171a"/></linearGradient>
 <linearGradient id="tipG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f6f9"/><stop offset=".5" stop-color="#aeb3bd"/><stop offset="1" stop-color="#6a6f79"/></linearGradient>
 <clipPath id="logoClip"><circle cx="106" cy="100" r="41"/></clipPath>
</defs>
<g transform="translate(1075 100)"><g class="tgt" id="dartTarget">${board}</g></g>
<g id="dartBody">
 <g class="wind"><line x1="0" y1="62" x2="-50" y2="62"/><line x1="12" y1="100" x2="-62" y2="100"/><line x1="0" y1="138" x2="-50" y2="138"/></g>
 <path d="M880 100 L316 100" stroke="none"/>
 <g class="flight" id="dartFlight">
  <path d="M30 28 L196 78 L196 122 L30 172 Q8 100 30 28Z" fill="url(#flR)" stroke="#f3ead8" stroke-width="3" stroke-linejoin="round"/>
  <path d="M46 48 L186 86 L186 114 L46 152 Q33 100 46 48Z" fill="none" stroke="#1e9f58" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M30 28 L196 78 L196 90 L36 52Z" fill="rgba(255,255,255,.14)"/>
  <circle class="logo-ring" cx="106" cy="100" r="45"/>
  <image href="${LOGO}" x="65" y="59" width="82" height="82" preserveAspectRatio="xMidYMid slice" clip-path="url(#logoClip)" transform="translate(0 0)"/>
  <circle cx="106" cy="100" r="42" fill="none" stroke="#1c1913" stroke-width="2.4"/>
 </g>
 <rect x="196" y="91" width="100" height="18" rx="7" fill="url(#shaftG)" stroke="#0c0d0e" stroke-width="1"/>
 <path d="M214 91v18M234 91v18M254 91v18" stroke="rgba(255,255,255,.18)" stroke-width="2"/><rect x="268" y="90" width="9" height="20" rx="2" fill="#c82829"/>
 <rect class="barrel-glow" x="282" y="72" width="540" height="56" rx="18" fill="none" stroke="#ffc23d" stroke-width="3" opacity="0" style="filter:blur(3px)"/>
 <rect x="286" y="74" width="532" height="52" rx="16" fill="url(#steel)" stroke="#40444c" stroke-width="1.4"/>
 <rect x="291" y="82" width="522" height="36" rx="9" fill="#0b0d10" stroke="#000" stroke-width="1"/>
 ${cells}${ticks}
 <path d="M812 82 L872 92 L918 100 L872 108 L812 118 Z" fill="url(#tipG)" stroke="#40444c" stroke-width="1.2"/>
 <rect x="806" y="78" width="12" height="44" rx="4" fill="url(#steel)" stroke="#40444c" stroke-width="1.2"/>
</g></svg>`;
  }

  /* ---------- Partikel ---------- */
  const cv = document.createElement("canvas"); cv.id = "fxCanvas"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); let parts = [], raf = 0;
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
  const COL = { good: ["#2fd27c", "#9af0bd", "#ffffff"], gold: ["#ffc23d", "#ffe08a", "#ffffff"], bad: ["#ff4d4d", "#8a8f99"], party: ["#ffc23d", "#2fd27c", "#c82829", "#f3ead8", "#ffffff"] };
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

  /* ---------- Fortschritt zeichnen ---------- */
  let wrap, svg, body, cells = [], prev = 0, missPending = false;
  const toast = (t) => { if (reduce) return; const e = document.createElement("div"); e.className = "fx-toast"; e.textContent = t; wrap.appendChild(e); setTimeout(() => e.remove(), 1600); };
  function paint() {
    const s = Math.max(0, Math.min(N, gameState.currentStreak));
    body.style.setProperty("--p", (s / N).toFixed(3));
    cells.forEach((c, i) => c.classList.toggle("on", i < s));
    svg.querySelectorAll(".lbl").forEach(l => l.classList.toggle("on", s >= Number(l.dataset.n)));
    body.classList.toggle("hot", s >= 20);
    if (s > prev && !reduce) {
      for (let i = prev; i < s; i++) { const c = cells[i]; restart(c, "pop"); const [x, y] = center(c); burst(x, y, { count: 14, colors: COL.good, speed: 4, gravity: .15, life: 40, round: true }); }
      restart(body, "kick"); restart($("dartFlight"), "wob"); svg.querySelector(".wind").classList.remove("go"); void svg.offsetWidth; svg.querySelector(".wind").classList.add("go");
      for (const m of [10, 20, 25]) if (prev < m && s >= m) { toast(`${m} in Folge`); const [x, y] = center(cells[m - 1]); burst(x, y, { count: 40, colors: COL.gold, speed: 7, life: 60, round: true }); }
    } else if (s < prev && !reduce) {
      for (let i = s; i < prev; i++) { const c = cells[i]; c.style.setProperty("--d", (prev - 1 - i) * 22 + "ms"); restart(c, "drain"); }
    }
    for (let i = 0; i < 3; i++) { const slot = $("throwBox" + (i + 1)), t = gameState.currentTurnThrows[i]; if (slot) { slot.classList.toggle("hit", !!t && t.hit); slot.classList.toggle("miss", !!t && !t.hit); } }
    const sn = $("currentStreak"); if (s !== prev && sn && !reduce) restart(sn, "fx-bump");
    prev = s;
  }
  const origUpdate = window.updateUI;
  window.updateUI = function () { origUpdate(); if (svg) paint(); };

  /* ---------- Effekte, die thirtydarts.js aufruft ---------- */
  window.triggerMissResetEffect = function () {
    const card = $("mainChallengeCard"); if (card) restart(card, "reset-flash");
    if (!reduce && svg) { restart($("dartFlight"), "shake"); const [x, y] = center($("dartFlight")); burst(x, y, { count: 16, colors: COL.bad, speed: 4, gravity: .25, life: 40, round: true }); }
  };
  window.triggerWinCelebration = function () {
    if (!svg) return; const s = N;
    cells.forEach((c, i) => { c.style.setProperty("--d", i * 28 + "ms"); if (!reduce) restart(c, "shine"); });
    if (reduce) return;
    body.classList.remove("hot"); setTimeout(() => { body.style.setProperty("--p", 1); restart(body, "launch"); }, 900);
    setTimeout(() => { const t = $("dartTarget"); restart(t, "hit"); const [x, y] = center(t); burst(x, y, { count: 80, colors: COL.gold, speed: 10, gravity: .18, life: 80, round: true }); }, 1400);
    setTimeout(() => { const b = document.createElement("div"); b.className = "fx-banner"; b.innerHTML = "<b>30 IN FOLGE</b><span>SERIE GESCHAFFT</span>"; document.body.appendChild(b); setTimeout(() => b.remove(), 3500); }, 2300);
    const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: 100, colors: COL.party, speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); };
    go(); setTimeout(go, 600);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const mount = $("dartMount"); if (!mount) return;
    mount.innerHTML = dartSVG(); wrap = mount; svg = mount.querySelector("svg"); body = $("dartBody"); cells = [...svg.querySelectorAll(".cell")];
  });
})();
