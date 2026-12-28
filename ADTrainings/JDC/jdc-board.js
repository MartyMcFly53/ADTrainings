"use strict";
/* Gemeinsames Dartboard-SVG für JDC (Live-Board mit Heatmap-Abständen & Statistik). */
window.DartBoard = (() => {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const BOARD_MM = 170;
  const R = {
    bull: 170 * (6.35 / BOARD_MM),
    obull: 170 * (16.0 / BOARD_MM),
    tIn: 170 * (97.0 / BOARD_MM),
    tOut: 170 * (107.0 / BOARD_MM),
    dIn: 170 * (160.0 / BOARD_MM),
    dOut: 170
  };
  const BLK = "#15171c", CRM = "#e6dbbf", RED = "#c8323b", GRN = "#1f7d4a", NS = "http://www.w3.org/2000/svg";
  const pol = (r, a) => { const t = (a - 90) * Math.PI / 180; return [r * Math.cos(t), r * Math.sin(t)]; };
  const f = (n) => n.toFixed(2);
  const arc = (r1, r2, a1, a2) => {
    const p = [pol(r2, a1), pol(r2, a2), pol(r1, a2), pol(r1, a1)];
    return `M${f(p[0][0])} ${f(p[0][1])}A${r2} ${r2} 0 0 1 ${f(p[1][0])} ${f(p[1][1])}L${f(p[2][0])} ${f(p[2][1])}A${r1} ${r1} 0 0 0 ${f(p[3][0])} ${f(p[3][1])}Z`;
  };

  function svg(o = {}) {
    let s = `<svg class="dboard" viewBox="-205 -205 410 410"${o.id ? ` id="${o.id}"` : ""}><circle r="200" fill="#0e0f12" stroke="#262a33" stroke-width="2"/>`;
    ORDER.forEach((n, i) => {
      const a1 = i * 18 - 9, a2 = i * 18 + 9, sg = i % 2 ? CRM : BLK, rg = i % 2 ? GRN : RED;
      s += `<g class="seg" data-n="${n}"><path data-ring="i" d="${arc(R.obull, R.tIn, a1, a2)}" fill="${sg}"/><path data-ring="t" d="${arc(R.tIn, R.tOut, a1, a2)}" fill="${rg}"/>` +
           `<path data-ring="o" d="${arc(R.tOut, R.dIn, a1, a2)}" fill="${sg}"/><path data-ring="d" d="${arc(R.dIn, R.dOut, a1, a2)}" fill="${rg}"/></g>`;
    });
    s += `<circle data-ring="ob" r="${R.obull}" fill="${GRN}"/><circle data-ring="b" r="${R.bull}" fill="${RED}"/>`;
    if (!o.plain) {
      s += `<g class="dn-layer">` + ORDER.map((n, i) => `<path class="dn" data-n="${n}" d="${arc(R.obull, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") + `<circle class="dn" data-n="BULL" r="${R.obull}"/></g>`;
      s += `<g class="hl-layer">` + ORDER.map((n, i) => `<path class="hl" data-n="${n}" d="${arc(R.obull, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") + `<circle class="hl" data-n="BULL" r="${R.obull}"/></g>`;
      s += `<g class="hd-layer">` + ORDER.map((n, i) => `<path class="hd" data-n="${n}" d="${arc(R.dIn, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") + `<circle class="hd" data-n="BULL" r="${R.bull + 3}"/></g>`;
    }
    s += ORDER.map((n, i) => {
      const [x, y] = pol(186, i * 18);
      return `<text class="num" data-n="${n}" x="${f(x)}" y="${f(y)}" text-anchor="middle" dominant-baseline="central">${n}</text>`;
    }).join("");
    return s + `<g class="darts-layer"></g></svg>`;
  }

  const rnd = (a, b) => a + Math.random() * (b - a);
  function pos(throwObj) {
    const val = typeof throwObj === "string" ? throwObj : (throwObj?.value || "MISS");
    const cx = typeof throwObj?.coordsX === "number" ? throwObj.coordsX : null;
    const cy = typeof throwObj?.coordsY === "number" ? throwObj.coordsY : null;

    if (cx !== null && cy !== null && Number.isFinite(cx) && Number.isFinite(cy)) {
      const mag = Math.hypot(cx, cy);
      if (mag <= 1.35) {
        return { x: cx * R.dOut, y: -cy * R.dOut, miss: mag > 1.02 };
      }
    }

    if (val === "MISS" || val.startsWith("M")) {
      const [x, y] = pol(rnd(178, 193), rnd(0, 360));
      return { x, y, miss: true };
    }
    if (val === "DBULL") {
      const [x, y] = pol(rnd(0, R.bull * 0.6), rnd(0, 360));
      return { x, y };
    }
    if (val === "SBULL") {
      const [x, y] = pol(rnd(R.bull + 1.5, R.obull - 1.5), rnd(0, 360));
      return { x, y };
    }
    const n = Number(val.slice(1)), i = ORDER.indexOf(n);
    if (i < 0) return { x: 0, y: 0 };
    const a = i * 18 + rnd(-4.5, 4.5), t = val[0];
    const r = t === "T" ? rnd(R.tIn + 1.5, R.tOut - 1.5)
      : t === "D" ? rnd(R.dIn + 1.5, R.dOut - 1.5)
      : (Math.random() < 0.5 ? rnd(R.obull + 10, R.tIn - 10) : rnd(R.tOut + 10, R.dIn - 10));
    const [x, y] = pol(r, a);
    return { x, y };
  }

  function heat(root, counts) {
    root.querySelectorAll(".heat-layer").forEach(e => e.remove());
    const layer = document.createElementNS(NS, "g");
    layer.setAttribute("class", "heat-layer");
    const max = Math.max(1, ...Object.entries(counts).filter(([k]) => k !== "MISS").map(([, v]) => v));
    root.querySelectorAll("path[data-ring], circle[data-ring]").forEach(p => {
      const ring = p.dataset.ring, n = p.parentNode.dataset ? p.parentNode.dataset.n : null;
      const c = ring === "ob" ? counts.SBULL : ring === "b" ? counts.DBULL : counts[(ring === "t" ? "T" : ring === "d" ? "D" : "S") + n];
      if (!c) return;
      const t = c / max, q = p.cloneNode(false);
      q.removeAttribute("fill");
      q.setAttribute("fill", `hsl(${42 - 42 * t} 100% 55%)`);
      q.setAttribute("fill-opacity", (0.4 + 0.55 * t).toFixed(2));
      q.setAttribute("pointer-events", "none");
      layer.appendChild(q);
    });
    const anchor = root.querySelector(".num");
    root.insertBefore(layer, anchor);
  }
  return { svg, pos, heat, ORDER, R, BOARD_MM };
})();
