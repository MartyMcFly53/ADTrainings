"use strict";

window.ADBoardSvg = (() => {
  const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const R = { bull: 6.35, obull: 15.9, tIn: 99, tOut: 107, dIn: 162, dOut: 170 };
  const BLK = "#15171c";
  const CRM = "#e6dbbf";
  const RED = "#c8323b";
  const GRN = "#1f7d4a";
  const NS = "http://www.w3.org/2000/svg";

  const pol = (r, a) => {
    const t = ((a - 90) * Math.PI) / 180;
    return [r * Math.cos(t), r * Math.sin(t)];
  };
  const f = (n) => n.toFixed(2);
  const arc = (r1, r2, a1, a2) => {
    const p = [pol(r2, a1), pol(r2, a2), pol(r1, a2), pol(r1, a1)];
    return (
      `M${f(p[0][0])} ${f(p[0][1])}` +
      `A${r2} ${r2} 0 0 1 ${f(p[1][0])} ${f(p[1][1])}` +
      `L${f(p[2][0])} ${f(p[2][1])}` +
      `A${r1} ${r1} 0 0 0 ${f(p[3][0])} ${f(p[3][1])}Z`
    );
  };

  function svg(o = {}) {
    let s =
      `<svg class="ad-board" viewBox="-205 -205 410 410"${o.id ? ` id="${o.id}"` : ""}>` +
      `<circle r="200" fill="#0e0f12" stroke="#262a33" stroke-width="2"/>`;

    ORDER.forEach((n, i) => {
      const a1 = i * 18 - 9;
      const a2 = i * 18 + 9;
      const sg = i % 2 ? CRM : BLK;
      const rg = i % 2 ? GRN : RED;
      s +=
        `<g class="seg" data-n="${n}">` +
        `<path data-ring="i" d="${arc(R.obull, R.tIn, a1, a2)}" fill="${sg}"/>` +
        `<path data-ring="t" d="${arc(R.tIn, R.tOut, a1, a2)}" fill="${rg}"/>` +
        `<path data-ring="o" d="${arc(R.tOut, R.dIn, a1, a2)}" fill="${sg}"/>` +
        `<path data-ring="d" d="${arc(R.dIn, R.dOut, a1, a2)}" fill="${rg}"/>` +
        `</g>`;
    });

    s +=
      `<circle data-ring="ob" r="${R.obull}" fill="${GRN}"/>` +
      `<circle data-ring="b" r="${R.bull}" fill="${RED}"/>`;

    if (!o.plain) {
      s +=
        `<g class="dn-layer">` +
        ORDER.map((n, i) => `<path class="dn" data-n="${n}" d="${arc(R.obull, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") +
        `<circle class="dn" data-n="BULL" r="${R.obull}"/>` +
        `</g>`;
      s +=
        `<g class="hl-layer">` +
        ORDER.map((n, i) => `<path class="hl" data-n="${n}" d="${arc(R.obull, R.dOut, i * 18 - 9, i * 18 + 9)}"/>`).join("") +
        `<circle class="hl" data-n="BULL" r="${R.obull}"/>` +
        `</g>`;
    }

    s += ORDER.map((n, i) => {
      const [x, y] = pol(186, i * 18);
      return `<text class="num" data-n="${n}" x="${f(x)}" y="${f(y)}" text-anchor="middle" dominant-baseline="central">${n}</text>`;
    }).join("");

    return s + `<g class="overlay-layer"></g></svg>`;
  }

  function toSvgCoords(coords) {
    if (!coords || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return null;
    return { x: coords.x * R.dOut, y: coords.y * R.dOut };
  }

  function segmentCenter(code) {
    const up = String(code || "").toUpperCase();
    if (up === "DBULL" || up === "50") return { x: 0, y: 0 };
    if (up === "SBULL" || up === "25") return { x: 11, y: 0 };
    const m = up.match(/^([SDT])(\d{1,2})$/);
    if (!m) return null;
    const idx = ORDER.indexOf(Number(m[2]));
    if (idx === -1) return null;
    const r = m[1] === "D" ? 166 : m[1] === "T" ? 103 : 134;
    const [x, y] = pol(r, idx * 18);
    return { x, y };
  }

  function clearOverlay(svgEl) {
    const layer = svgEl?.querySelector(".overlay-layer");
    if (layer) layer.innerHTML = "";
    return layer;
  }

  function addOverlayEl(svgEl, tag, attrs = {}) {
    const layer = svgEl?.querySelector(".overlay-layer");
    if (!layer) return null;
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    layer.appendChild(el);
    return el;
  }

  function setHighlights(svgEl, { number = null, doneNumbers = [] } = {}) {
    if (!svgEl) return;
    const doneSet = new Set((doneNumbers || []).map(String));
    const numKey = number == null ? "" : String(number);

    svgEl.querySelectorAll(".hl").forEach((el) => {
      el.classList.toggle("on", Boolean(numKey) && el.dataset.n === numKey);
    });
    svgEl.querySelectorAll(".num").forEach((el) => {
      el.classList.toggle("on", Boolean(numKey) && el.dataset.n === numKey);
    });
    svgEl.querySelectorAll(".dn").forEach((el) => {
      el.classList.toggle("on", doneSet.has(el.dataset.n));
    });
  }

  return {
    svg,
    toSvgCoords,
    segmentCenter,
    clearOverlay,
    addOverlayEl,
    setHighlights,
    ORDER,
    R
  };
})();
