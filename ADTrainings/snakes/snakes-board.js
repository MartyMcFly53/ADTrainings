"use strict";
/* ==========================================
   SNAKES & LADDERS – Spielbrett wie das echte Brettspiel (SVG) mit Animationen.
   Ersetzt die Zeichenfunktionen aus snakes.js (getCellCenter, buildBoardGridOnce, updateBoardVisuals)
   und nutzt weiter BOARD_LADDERS / BOARD_SNAKES aus snakes.js. Nach snakes.js laden.
========================================== */
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (id) => document.getElementById(id);

  /* ---------- Geometrie: 3 Spalten x 7 Reihen = genau 21 Felder, Schlangenlinie von unten links nach oben rechts ---------- */
  const COLS = 3, M = 24, CW = 160, CH = 84, GRID_Y = 24, VB_W = 528, VB_H = 636;
  const PALETTE = ["#f8d27a", "#9ed8a0", "#f5a99f", "#8fc7ee", "#f7b987", "#c9a8e8"];

  function cellBox(idx) {
    const i = Math.max(0, Math.min(20, idx)), r = Math.floor(i / COLS), c = r % 2 === 0 ? i % COLS : COLS - 1 - (i % COLS);
    const x = M + c * CW, y = GRID_Y + (6 - r) * CH;
    return { x, y, w: CW, h: CH, cx: x + CW / 2, cy: y + CH / 2, row: r, col: c };
  }
  window.getCellCenter = function (idx) { const b = cellBox(idx); return { x: b.x, y: b.y, cx: b.cx, cy: b.cy, w: b.w, h: b.h }; };

  function slotPos(idx, p, n) {
    const b = cellBox(idx), row = p < 3 ? 0 : 1, per = row === 0 ? Math.min(3, n) : n - 3, col = p % 3;
    return { x: b.cx + (col - (per - 1) / 2) * 36, y: b.cy + 33 - row * 17 };
  }

  /* ---------- Bauteile ---------- */
  const f1 = (n) => n.toFixed(1);

  function defsSVG() {
    return `<defs>
      <filter id="sl-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="2.6" flood-color="#2a1708" flood-opacity=".5"/></filter>
      <filter id="sl-soft" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="2" stdDeviation="1.6" flood-color="#2a1708" flood-opacity=".35"/></filter>
      <filter id="sl-paper" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 .35  0 0 0 0 .22  0 0 0 0 .08  0 0 0 .09 0"/></filter>
      <linearGradient id="sl-board" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4e5b8"/><stop offset="1" stop-color="#e3c98c"/></linearGradient>
      <linearGradient id="sl-fin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset=".55" stop-color="#f0b43a"/><stop offset="1" stop-color="#c8801a"/></linearGradient>
      <linearGradient id="sl-wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a5324"/><stop offset=".5" stop-color="#c58a45"/><stop offset="1" stop-color="#8a5324"/></linearGradient>
      <radialGradient id="sl-bull" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ff6b5a"/><stop offset="1" stop-color="#b3201a"/></radialGradient>
    </defs>`;
  }

  function cellSVG(i) {
    const b = cellBox(i), col = i === 20 ? "#ffd86b" : PALETTE[(i + Math.floor(i / COLS)) % PALETTE.length], st = activeStages[i];
    let extra = "";
    if (i === 20) extra = `<g transform="translate(${b.cx}, ${b.cy + 10})"><g class="fin-bull" transform="translate(-34 0)"><circle r="25" fill="#fff8e6" stroke="#5b3a1a" stroke-width="2.6"/><circle r="19" fill="#2f9e5b"/><circle r="13" fill="#fff8e6"/><circle r="8.5" fill="url(#sl-bull)"/><circle r="3.2" fill="#fff3cf"/></g><text class="fin-title" x="16" y="9">ZIEL</text><g class="trophy" transform="translate(58 -4) scale(.5)"><path d="M-17 -26h34v14a17 17 0 0 1-34 0z" fill="#ffd34d" stroke="#7a5a2c" stroke-width="3"/><path d="M-17 -22h-9a8 8 0 0 0 9 12M17 -22h9a8 8 0 0 1-9 12" fill="none" stroke="#7a5a2c" stroke-width="3"/><rect x="-5" y="3" width="10" height="9" fill="#c8901e" stroke="#7a5a2c" stroke-width="2"/><rect x="-15" y="12" width="30" height="8" rx="3" fill="#8a5324" stroke="#5b3a1a" stroke-width="2"/></g></g>`;
    if (i === 0) extra = `<g transform="translate(${b.cx - 4}, ${b.cy - 10})"><path d="M-16 8V-18" stroke="#5b3a1a" stroke-width="3" stroke-linecap="round"/><path class="flag" d="M-16 -18h26l-8 7 8 7h-26z" fill="#2f9e5b" stroke="#1c6b3b" stroke-width="1.5" stroke-linejoin="round"/><text class="start-txt" x="12" y="10">START</text></g>`;
    return `<g class="cell" id="boardCell_${i}" data-i="${i}">
      <rect id="boardRect_${i}" x="${b.x + 2}" y="${b.y + 2}" width="${b.w - 4}" height="${b.h - 4}" rx="11" fill="${col}" stroke="#7a5a2c" stroke-width="2.5" filter="url(#sl-soft)"/>
      <rect x="${b.x + 7}" y="${b.y + 7}" width="${b.w - 14}" height="${b.h - 14}" rx="8" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>
      <circle cx="${b.x + 21}" cy="${b.y + 21}" r="12.5" fill="#5b3a1a" stroke="#fff3cf" stroke-width="1.5"/>
      <text class="cell-num" x="${b.x + 21}" y="${b.y + 22}" text-anchor="middle" dominant-baseline="central">${i + 1}</text>
      <g transform="translate(${b.x + b.w - 34}, ${b.y + 21})"><rect x="-26" y="-11" width="52" height="22" rx="11" fill="#fff8e6" stroke="#7a5a2c" stroke-width="1.6"/><text class="cell-lbl" y="1" text-anchor="middle" dominant-baseline="central">${st.shortLabel}</text></g>
      ${extra}</g>`;
  }

  function ladderSVG(l, i) {
    const a = cellBox(l.from), b = cellBox(l.to), dx = b.cx - a.cx, dy = b.cy - a.cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hw = 11;
    const sx = a.cx + ux * 8, sy = a.cy + uy * 8 - 4, ex = b.cx - ux * 8, ey = b.cy - uy * 8 - 4, nx = -uy * hw, ny = ux * hw, L = Math.hypot(ex - sx, ey - sy);
    const rail = (sg) => `M${f1(sx + sg * nx)} ${f1(sy + sg * ny)}L${f1(ex + sg * nx)} ${f1(ey + sg * ny)}`;
    let rungs = ""; const n = Math.max(3, Math.round(L / 17));
    for (let k = 1; k < n; k++) { const t = k / n, px = sx + (ex - sx) * t, py = sy + (ey - sy) * t; rungs += `M${f1(px + nx)} ${f1(py + ny)}L${f1(px - nx)} ${f1(py - ny)}`; }
    return `<g class="ladder" id="ladder_${i}" data-from="${l.from}" data-to="${l.to}" style="--lc:${l.color}" filter="url(#sl-shadow)">
      <path d="${rail(1)}${rail(-1)}" stroke="#3b230e" stroke-width="9" stroke-linecap="round" fill="none"/>
      <path d="${rungs}" stroke="#3b230e" stroke-width="7" stroke-linecap="round" fill="none"/>
      <path class="rail" d="${rail(1)}${rail(-1)}" stroke="url(#sl-wood)" stroke-width="5.4" stroke-linecap="round" fill="none"/>
      <path class="rung" d="${rungs}" stroke="#d9a35a" stroke-width="4" stroke-linecap="round" fill="none"/>
      <path d="${rail(1)}" stroke="#fff" stroke-opacity=".28" stroke-width="1.4" stroke-linecap="round" fill="none" transform="translate(-1.2 -1.2)"/>
      <circle cx="${f1(ex)}" cy="${f1(ey)}" r="5" fill="var(--lc)" stroke="#3b230e" stroke-width="2"/></g>`;
  }

  const snakePts = [];
  function snakeSVG(sn, i) {
    const h = cellBox(sn.head), t = cellBox(sn.tail), P0 = { x: h.cx, y: h.cy - 4 }, P3 = { x: t.cx, y: t.cy - 4 };
    const vx = P3.x - P0.x, vy = P3.y - P0.y, len = Math.hypot(vx, vy) || 1, nx = -vy / len, ny = vx / len, amp = Math.min(64, len * 0.3) * (i % 2 ? 1 : -1);
    const P1 = { x: P0.x + vx * .3 + nx * amp, y: P0.y + vy * .3 + ny * amp }, P2 = { x: P0.x + vx * .7 - nx * amp, y: P0.y + vy * .7 - ny * amp }, N = 56, pts = [];
    for (let k = 0; k <= N; k++) { const u = k / N, w = 1 - u; pts.push({ x: w * w * w * P0.x + 3 * w * w * u * P1.x + 3 * w * u * u * P2.x + u * u * u * P3.x, y: w * w * w * P0.y + 3 * w * w * u * P1.y + 3 * w * u * u * P2.y + u * u * u * P3.y }); }
    snakePts[i] = pts;
    const left = [], right = [];
    pts.forEach((p, k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(N, k + 1)], tx = b.x - a.x, ty = b.y - a.y, tl = Math.hypot(tx, ty) || 1, u = k / N, hw = 1 + 10.5 * Math.pow(1 - u, 0.62);
      left.push(`${f1(p.x - ty / tl * hw)} ${f1(p.y + tx / tl * hw)}`); right.push(`${f1(p.x + ty / tl * hw)} ${f1(p.y - tx / tl * hw)}`); });
    const body = `M${left.join("L")}L${right.reverse().join("L")}Z`, mid = "M" + pts.slice(2).map(p => `${f1(p.x)} ${f1(p.y)}`).join("L");
    const ang = Math.atan2(P0.y - pts[4].y, P0.x - pts[4].x) * 180 / Math.PI;
    return `<g class="snake" id="snake_${i}" data-head="${sn.head}" data-tail="${sn.tail}" style="transform-origin:${f1(P0.x)}px ${f1(P0.y)}px;animation-delay:${-i * 1.3}s" filter="url(#sl-shadow)">
      <path d="${body}" fill="${sn.body}" stroke="#2a1708" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="${mid}" fill="none" stroke="${sn.stripe}" stroke-width="3.6" stroke-dasharray="7 9" stroke-linecap="round" opacity=".92"/>
      <path d="${mid}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="2" transform="translate(-2 -2)"/>
      <g class="head" transform="translate(${f1(P0.x)} ${f1(P0.y)}) rotate(${f1(ang)})">
        <g class="tongue"><path d="M15 0H29M29 0l7-5M29 0l7 5" stroke="#e11d48" stroke-width="2.6" stroke-linecap="round" fill="none"/></g>
        <ellipse rx="19" ry="14.5" cx="3" fill="${sn.body}" stroke="#2a1708" stroke-width="2.8"/>
        <ellipse rx="9" ry="5" cx="0" cy="-6" fill="#fff" opacity=".22"/>
        <circle cx="6" cy="-8" r="5.2" fill="#fff8d6" stroke="#2a1708" stroke-width="1.6"/><circle cx="6" cy="8" r="5.2" fill="#fff8d6" stroke="#2a1708" stroke-width="1.6"/>
        <ellipse cx="7.2" cy="-8" rx="1.5" ry="3.6" fill="#111"/><ellipse cx="7.2" cy="8" rx="1.5" ry="3.6" fill="#111"/>
        <circle cx="19" cy="-3.2" r="1.3" fill="#2a1708"/><circle cx="19" cy="3.2" r="1.3" fill="#2a1708"/>
      </g></g>`;
  }

  function pawnSVG(p, idx) {
    return `<g id="playerToken_${idx}" class="player-token-group"><g class="pawn-inner">
      <ellipse cy="1" rx="12" ry="4.2" fill="#000" opacity=".35"/>
      <ellipse cy="-3" rx="11.5" ry="4.6" fill="${p.color}" stroke="#2a1708" stroke-width="2"/>
      <path d="M-8.5 -4Q-8 -14 -4.6 -19.5H4.6Q8 -14 8.5 -4Z" fill="${p.color}" stroke="#2a1708" stroke-width="2" stroke-linejoin="round"/>
      <ellipse cy="-19.5" rx="7" ry="2.6" fill="${p.color}" stroke="#2a1708" stroke-width="2"/>
      <circle cy="-27" r="7" fill="${p.color}" stroke="#2a1708" stroke-width="2"/>
      <circle cx="-2.4" cy="-29.4" r="2.2" fill="#fff" opacity=".6"/>
      <text class="pawn-n" y="-10" text-anchor="middle" dominant-baseline="central">${idx + 1}</text></g></g>`;
  }

  /* ---------- Aufbau ---------- */
  let ready = false, ring = null, tokens = [], svgEl = null;

  window.buildBoardGridOnce = function () {
    svgEl = $("snakesBoardSvg"); if (!svgEl) return;
    svgEl.setAttribute("viewBox", `0 0 ${VB_W} ${VB_H}`);
    const cells = activeStages.slice(0, 21).map((_, i) => cellSVG(i)).join("");
    svgEl.innerHTML = defsSVG() +
      `<rect width="${VB_W}" height="${VB_H}" rx="18" fill="url(#sl-board)"/><rect width="${VB_W}" height="${VB_H}" rx="18" filter="url(#sl-paper)"/>
       <rect x="7" y="7" width="${VB_W - 14}" height="${VB_H - 14}" rx="14" fill="none" stroke="#a8782f" stroke-width="2.4" stroke-dasharray="2 8" stroke-linecap="round"/>` +
      cells +
      `<g id="ringLayer"><g id="activeRing"><rect class="ring-rect" rx="11"/></g></g>` +
      BOARD_LADDERS.map(ladderSVG).join("") + BOARD_SNAKES.map(snakeSVG).join("") +
      `<g id="tokenLayer">${state.players.map(pawnSVG).join("")}</g><g id="fxLayer" pointer-events="none"></g>`;
    ring = $("activeRing");
    tokens = state.players.map((p, idx) => ({ el: $(`playerToken_${idx}`), stage: p.stageIdx, queue: [], busy: false }));
    ready = true;
    tokens.forEach((t, idx) => place(idx, t.stage));
    moveRing(0, true);
  };

  function place(idx, stage) {
    const t = tokens[idx]; if (!t) return;
    const pos = slotPos(stage, idx, state.players.length); t.x = pos.x; t.y = pos.y;
    t.el.setAttribute("transform", `translate(${f1(pos.x)} ${f1(pos.y)})`);
  }
  function setPos(idx, x, y) { const t = tokens[idx]; t.x = x; t.y = y; t.el.setAttribute("transform", `translate(${f1(x)} ${f1(y)})`); }

  function moveRing(stage, instant) {
    if (!ring) return; const b = cellBox(stage), r = ring.firstElementChild;
    r.setAttribute("width", b.w - 4); r.setAttribute("height", b.h - 4);
    if (instant) { ring.style.transition = "none"; } else { ring.style.transition = ""; }
    ring.style.transform = `translate(${b.x + 2}px, ${b.y + 2}px)`;
    if (instant) { void ring.getBoundingClientRect(); ring.style.transition = ""; }
  }

  /* ---------- Partikel ---------- */
  const cv = document.createElement("canvas"); cv.id = "fxCanvas"; document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); let parts = [], raf = 0;
  const fit = () => { cv.width = innerWidth; cv.height = innerHeight; }; fit(); addEventListener("resize", fit);
  function burst(x, y, o) {
    if (reduce) return;
    for (let i = 0; i < o.count; i++) { const a = (o.angle ?? 0) + (Math.random() - .5) * (o.spread ?? 6.283), v = (o.speed ?? 5) * (.4 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: o.gravity ?? .2, s: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - .5) * .4, life: 0, max: o.life ?? 60, c: o.colors[i % o.colors.length], round: !!o.round }); }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height); parts = parts.filter(p => p.life++ < p.max && p.y < cv.height + 30);
    for (const p of parts) { p.vy += p.g; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.globalAlpha = Math.max(0, Math.min(1, (p.max - p.life) / 18)); ctx.fillStyle = p.c; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 6.3); ctx.fill(); } else ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    raf = parts.length ? requestAnimationFrame(tick) : 0; if (!raf) ctx.clearRect(0, 0, cv.width, cv.height);
  }
  function screen(x, y) { const pt = svgEl.createSVGPoint(); pt.x = x; pt.y = y; const m = pt.matrixTransform(svgEl.getScreenCTM()); return [m.x, m.y]; }
  const COL = { dust: ["#f4e5b8", "#c9a86a", "#ffffff"], gold: ["#ffd34d", "#fff3b0", "#ffffff", "#ff9f1c"], red: ["#e03e3e", "#ff9aa2", "#2a1708"], party: ["#ffd34d", "#2f9e5b", "#e03e3e", "#3a86ff", "#ffffff", "#c084fc"] };

  /* ---------- Bewegungsplanung nach den Spielregeln aus snakes.js ---------- */
  function planMove(from, to) {
    if (to === from) return [];
    const a = Math.min(20, from), b = Math.min(20, to);
    if (to > from) {
      const li = BOARD_LADDERS.findIndex(l => l.from === from && l.to === to);
      if (li >= 0) return [{ type: "climb", li, to: b, label: `LEITER +${to - from}`, cls: "good" }];
      if (to - from === 1) return [{ type: "hop", from: a, to: b, label: "+1", cls: "good" }];
      return [{ type: "jump", from: a, to: b, label: `+${to - from}`, cls: "good" }];
    }
    const si = BOARD_SNAKES.findIndex(s => s.tail === to && s.head < from && from - s.head <= 2);
    if (si >= 0) {
      const sn = BOARD_SNAKES[si], segs = [];
      for (let c = from - 1; c >= sn.head; c--) segs.push({ type: "hop", from: c + 1, to: c });
      segs.push({ type: "slide", si, from: sn.head, to: b, label: `SCHLANGE ${to - from}`, cls: "bad" });
      return segs;
    }
    if (from - to <= 2) { const segs = []; for (let c = from - 1; c >= to; c--) segs.push({ type: "hop", from: c + 1, to: c, label: c === to ? String(to - from) : undefined, cls: "bad" }); return segs; }
    return [{ type: "jump", from: a, to: b, label: String(to - from), cls: "bad" }];
  }

  const ease = (t) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  function floatText(x, y, text, cls) {
    if (reduce || !text) return; const g = $("fxLayer"), t = document.createElementNS(NS, "text");
    t.setAttribute("class", "float " + (cls || "")); t.setAttribute("x", x); t.setAttribute("y", y - 40); t.setAttribute("text-anchor", "middle"); t.textContent = text; g.appendChild(t); setTimeout(() => t.remove(), 1500);
  }
  function cellPop(i) { const g = $(`boardCell_${Math.min(20, i)}`); if (!g || reduce) return; g.classList.remove("pop"); void g.getBoundingClientRect(); g.classList.add("pop"); setTimeout(() => g.classList.remove("pop"), 500); }

  function runSegment(idx, seg, done) {
    const t = tokens[idx], n = state.players.length;
    const finish = () => {
      const end = slotPos(seg.to, idx, n); setPos(idx, end.x, end.y);
      t.el.classList.remove("moving"); cellPop(seg.to);
      const [sx, sy] = screen(end.x, end.y);
      burst(sx, sy, seg.type === "slide" ? { count: 26, colors: COL.red, speed: 5, life: 50, round: true } : seg.type === "climb" ? { count: 34, colors: COL.gold, speed: 6, life: 60, round: true } : { count: 10, colors: COL.dust, speed: 2.4, gravity: .08, life: 28, round: true });
      if (seg.label) floatText(end.x, end.y, seg.label, seg.cls);
      done();
    };
    if (reduce) { finish(); return; }
    t.el.classList.add("moving");
    let pathFn, dur;
    const A = slotPos(seg.from, idx, n), B = slotPos(seg.to, idx, n);
    if (seg.type === "hop") { dur = 330; pathFn = (u) => ({ x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u - 26 * Math.sin(Math.PI * u) }); }
    else if (seg.type === "jump") { dur = 560; pathFn = (u) => ({ x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u - 60 * Math.sin(Math.PI * u) }); }
    else if (seg.type === "climb") {
      const l = $(`ladder_${seg.li}`); l.classList.add("use"); setTimeout(() => l.classList.remove("use"), 1500);
      const lad = BOARD_LADDERS[seg.li], a = cellBox(lad.from), b = cellBox(lad.to), S = { x: a.cx + (slotPos(lad.from, idx, n).x - a.cx) * .3, y: a.cy + 18 }, E = { x: b.cx, y: b.cy + 16 };
      dur = 1000; pathFn = (u) => ({ x: S.x + (E.x - S.x) * u, y: S.y + (E.y - S.y) * u - 3.5 * Math.abs(Math.sin(u * Math.PI * 7)) });
    } else {
      const s = $(`snake_${seg.si}`); s.classList.add("use"); setTimeout(() => s.classList.remove("use"), 1500);
      const pts = snakePts[seg.si]; dur = 1100;
      pathFn = (u) => { const k = Math.min(pts.length - 1, Math.floor(u * (pts.length - 1))), p = pts[k]; return { x: p.x, y: p.y + 14 }; };
    }
    const t0 = performance.now(); let landed = false;
    (function step(now) {
      const u = Math.min(1, (now - t0) / dur), p = pathFn(seg.type === "slide" || seg.type === "climb" ? ease(u) : u);
      setPos(idx, p.x, p.y);
      if (u < 1) requestAnimationFrame(step); else if (!landed) { landed = true; finish(); }
    })(t0);
  }

  function runQueue(idx) {
    const t = tokens[idx]; if (!t || t.busy) return;
    const seg = t.queue.shift(); if (!seg) { place(idx, Math.min(20, state.players[idx].stageIdx)); return; }
    t.busy = true; runSegment(idx, seg, () => { t.busy = false; runQueue(idx); });
  }

  window.updateBoardVisuals = function () {
    if (!ready || !svgEl || !svgEl.querySelector("#tokenLayer")) return;
    const active = state.players[state.activeIdx]; if (!active) return;
    moveRing(Math.min(20, active.stageIdx));
    state.players.forEach((p, idx) => {
      const t = tokens[idx]; if (!t) return;
      t.el.classList.toggle("active", idx === state.activeIdx);
      if (p.stageIdx !== t.stage) { const plan = planMove(t.stage, p.stageIdx); t.stage = p.stageIdx; if (plan.length) { t.queue.push(...plan); runQueue(idx); } else place(idx, Math.min(20, p.stageIdx)); }
      else if (!t.busy && !t.queue.length) place(idx, Math.min(20, p.stageIdx));
    });
  };

  /* ---------- Rückmeldung pro Dart und Sieg ---------- */
  const origDart = window.processSnakesDart;
  window.processSnakesDart = function (dart, skip) {
    const n0 = state.currentDarts.length; origDart(dart, skip);
    if (!ready || state.currentDarts.length <= n0) return;
    const d = state.currentDarts[state.currentDarts.length - 1], g = $(`boardCell_${Math.min(20, state.players[state.activeIdx].stageIdx)}`);
    if (g && !reduce) { g.classList.remove("hit", "miss"); void g.getBoundingClientRect(); g.classList.add(d.isHit ? "hit" : "miss"); setTimeout(() => g.classList.remove("hit", "miss"), 600); }
    if (d.isHit && !reduce) { const b = cellBox(state.players[state.activeIdx].stageIdx), [x, y] = screen(b.cx, b.cy); burst(x, y, { count: 16, colors: COL.gold, speed: 4, gravity: .12, life: 40, round: true }); }
  };

  const origFinish = window.showFinishModal;
  window.showFinishModal = function (winner) {
    origFinish(winner); if (!ready) return;
    const fin = $("boardCell_20"); if (fin) fin.classList.add("won");
    const w = innerWidth, h = innerHeight, go = () => { for (const [x, a] of [[w * .08, -1.1], [w * .92, -Math.PI + 1.1]]) burst(x, h * .95, { count: 110, colors: COL.party, speed: 21, gravity: .35, life: 150, angle: a, spread: .7 }); };
    go(); setTimeout(go, 500); setTimeout(go, 1100);
  };

  /* ---------- Kleine UI-Animationen rund ums Brett ---------- */
  let lastHero = "", lastMsg = "", lastDarts = 0;
  const origUpdateUI = window.updateUI;
  window.updateUI = function () {
    origUpdateUI(); if (reduce) return;
    const hero = $("heroTargetLabel"), msg = $("moveFeedbackBanner");
    if (hero && hero.textContent !== lastHero) { lastHero = hero.textContent; hero.classList.remove("flip"); void hero.offsetWidth; hero.classList.add("flip"); }
    if (msg && msg.textContent !== lastMsg) {
      lastMsg = msg.textContent; const t = lastMsg;
      msg.classList.remove("good", "bad", "par", "win", "pop"); void msg.offsetWidth;
      msg.classList.add(/schließt|Gewonnen|gewonnen|Ziel erreicht/i.test(t) ? "win" : /Leiter|Jetzt auf/i.test(t) ? "good" : /Schlange|Zurück|Untergrenze/i.test(t) ? "bad" : /PAR/i.test(t) ? "par" : "pop", "pop");
    }
    const n = state.currentDarts ? state.currentDarts.length : 0;
    if (n > lastDarts) { const box = document.querySelectorAll(".throw-box")[n - 1]; if (box) { box.classList.remove("land"); void box.offsetWidth; box.classList.add("land"); } }
    lastDarts = n;
  };
})();
