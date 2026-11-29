"use strict";
/* Gemeinsames Dartboard-SVG für a1.html (Live-Board) und stats.html (Heatmap). */
window.DartBoard = (() => {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const R = { bull: 6.35, obull: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170 };
  const BLK = "#15171c", CRM = "#e6dbbf", RED = "#c8323b", GRN = "#1f7d4a", NS = "http://www.w3.org/2000/svg";
  const pol = (r, a) => { const t = (a - 90) * Math.PI / 180; return [r * Math.cos(t), r * Math.sin(t)]; };
  const f = (n) => n.toFixed(2);
  const arc = (r1, r2, a1, a2) => { const p = [pol(r2, a1), pol(r2, a2), pol(r1, a2), pol(r1, a1)];
    return `M${f(p[0][0])} ${f(p[0][1])}A${r2} ${r2} 0 0 1 ${f(p[1][0])} ${f(p[1][1])}L${f(p[2][0])} ${f(p[2][1])}A${r1} ${r1} 0 0 0 ${f(p[3][0])} ${f(p[3][1])}Z`; };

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
    }
    if (!o.plain) s += `<g class="hd-layer">` + ORDER.map((n, i) => `<path class="hd" data-n="${n}" d="${arc(R.dIn, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") + `<circle class="hd" data-n="BULL" r="${R.bull + 3}"/></g>`;
    s += `<g class="route-layer"></g>`;
    s += ORDER.map((n, i) => { const [x, y] = pol(186, i * 18); return `<text class="num" data-n="${n}" x="${f(x)}" y="${f(y)}" text-anchor="middle" dominant-baseline="central">${n}</text>`; }).join("");
    return s + `<g class="darts-layer"></g></svg>`;
  }

  const rnd = (a, b) => a + Math.random() * (b - a);
  function pos(value) {
    if (value === "MISS" || value.startsWith("M")) { const [x, y] = pol(rnd(176, 192), rnd(0, 360)); return { x, y, miss: true }; }
    if (value === "DBULL") { const [x, y] = pol(rnd(0, 3.5), rnd(0, 360)); return { x, y }; }
    if (value === "SBULL") { const [x, y] = pol(rnd(8, 14), rnd(0, 360)); return { x, y }; }
    const n = Number(value.slice(1)), i = ORDER.indexOf(n), a = i * 18 + rnd(-5, 5), t = value[0];
    const r = t === "T" ? rnd(101, 105) : t === "D" ? rnd(164, 168) : (Math.random() < .5 ? rnd(30, 90) : rnd(113, 155));
    const [x, y] = pol(r, a); return { x, y };
  }

  function heat(root, counts) {
    root.querySelectorAll(".heat-layer").forEach(e => e.remove());
    const layer = document.createElementNS(NS, "g"); layer.setAttribute("class", "heat-layer");
    const max = Math.max(1, ...Object.entries(counts).filter(([k]) => k !== "MISS").map(([, v]) => v));
    root.querySelectorAll("path[data-ring], circle[data-ring]").forEach(p => {
      const ring = p.dataset.ring, n = p.parentNode.dataset ? p.parentNode.dataset.n : null;
      const c = ring === "ob" ? counts.SBULL : ring === "b" ? counts.DBULL : counts[(ring === "t" ? "T" : ring === "d" ? "D" : "S") + n];
      if (!c) return;
      const t = c / max, q = p.cloneNode(false); q.removeAttribute("fill"); q.setAttribute("fill", `hsl(${42 - 42 * t} 100% 55%)`); q.setAttribute("fill-opacity", (.4 + .55 * t).toFixed(2)); q.setAttribute("pointer-events", "none"); layer.appendChild(q);
    });
    const anchor = root.querySelector(".num"); root.insertBefore(layer, anchor);
  }
  function shape(v) {
    if (v === "DBULL") return { t: "circle", r: R.bull + 3 };
    if (v === "SBULL") return { t: "circle", r: R.obull };
    const k = v[0], n = Number(v.slice(1)), i = ORDER.indexOf(n), a1 = i * 18 - 9, a2 = i * 18 + 9;
    return { t: "path", d: k === "T" ? arc(R.tIn, R.tOut, a1, a2) : k === "D" ? arc(R.dIn, R.dOut, a1, a2) : arc(R.obull, R.tIn, a1, a2) + arc(R.tOut, R.dIn, a1, a2) };
  }
  function anchor(v) {
    if (v === "DBULL") return { x: 0, y: 0 };
    if (v === "SBULL") { const [x, y] = pol(11.5, 135); return { x, y }; }
    const k = v[0], i = ORDER.indexOf(Number(v.slice(1))), [x, y] = pol(k === "T" ? 103 : k === "D" ? 166 : 58, i * 18); return { x, y };
  }
  return { svg, pos, heat, shape, anchor, ORDER };
})();
