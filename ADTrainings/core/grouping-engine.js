(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ADGroupingEngine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Bekannte Cluster-Wege (Double-Familien & Klassiker)
  const CLUSTER_PRESETS = {
    "40-20-5": {
      id: "40-20-5",
      label: "Double Cluster 40 / 20 / 5",
      description: "D20 → D10 → D5 (rechte/obere Familien-Logik)",
      stages: [
        { target: "D20", num: 20, mult: 2, neighbors: ["S20", "D1", "D5", "D10", "S10"] },
        { target: "D10", num: 10, mult: 2, neighbors: ["S10", "D15", "D6", "D5", "S5"] },
        { target: "D5",  num: 5,  mult: 2, neighbors: ["S5",  "D20", "D12", "S20"] }
      ]
    },
    "16-8-4": {
      id: "16-8-4",
      label: "Double Cluster 16 / 8 / 4",
      description: "D16 → D8 → D4 (linke/untere Familien-Logik)",
      stages: [
        { target: "D16", num: 16, mult: 2, neighbors: ["S16", "D8", "D7", "S8"] },
        { target: "D8",  num: 8,  mult: 2, neighbors: ["S8",  "D16", "D11", "D4", "S4"] },
        { target: "D4",  num: 4,  mult: 2, neighbors: ["S4",  "D18", "D13", "S18"] }
      ]
    },
    "t20-focus": {
      id: "t20-focus",
      label: "T20 Fokus",
      description: "Klassisches Scoring-Grouping auf Triple 20",
      stages: [
        { target: "T20", num: 20, mult: 3, neighbors: ["S20", "T1", "T5", "S1", "S5"] }
      ]
    }
  };

  // Board-Reihenfolge (im Uhrzeigersinn, 0° = 20 oben)
  const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

  function getTargetCoords(num, mult) {
    if (num === 25) return { x: 0, y: 0 };
    const idx = BOARD_ORDER.indexOf(Number(num));
    if (idx === -1) return { x: 0, y: 0 };

    // Winkel in Radiant (20 liegt bei 12 Uhr = -PI/2 im Canvas/Standard-Koordinatensystem)
    const angle = (idx * 18 - 90) * (Math.PI / 180);
    // Normierte Radien (Einheitskreis = 1.0 am äußeren Double-Draht)
    const radius = mult === 2 ? 0.96 : mult === 3 ? 0.62 : 0.42;
    return {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius
    };
  }

  function extractCoords(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.coordsX === "number" && typeof raw.coordsY === "number") {
      return { x: raw.coordsX, y: raw.coordsY };
    }
    if (raw.coords && typeof raw.coords.x === "number" && typeof raw.coords.y === "number") {
      return { x: raw.coords.x, y: raw.coords.y };
    }
    if (Array.isArray(raw.coords) && typeof raw.coords[0] === "number") {
      return { x: raw.coords[0], y: raw.coords[1] };
    }
    return null;
  }

  function normalizeDart(raw) {
    const seg = raw?.segment || raw || {};
    const rawName = String(seg.name || raw?.segmentName || raw?.name || "MISS").toUpperCase();
    const bed = String(seg.bed || raw?.bed || "").toLowerCase();
    let num = Number(seg.number ?? seg.segmentNumber ?? raw?.segmentNumber ?? 0);
    let mult = Number(seg.multiplier ?? raw?.multiplier ?? 1);
    const coords = extractCoords(raw);

    if (bed === "outside" || mult === 0 || rawName === "MISS" || /^M\d*$/.test(rawName)) {
      return { name: "MISS", num: 0, mult: 0, isOutside: true, coords };
    }
    if (rawName.includes("BULL") || rawName === "25" || rawName === "50" || num === 25 || num === 50) {
      const isDouble = rawName === "DBULL" || rawName === "50" || num === 50 || mult === 2;
      return { name: isDouble ? "DBULL" : "SBULL", num: 25, mult: isDouble ? 2 : 1, isOutside: false, coords };
    }
    return { name: rawName, num, mult, isOutside: false, coords };
  }

  function dist(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  // Richtungs-Bias als verständlicher Text (z. B. "leicht links / hoch")
  function describeBias(dx, dy, threshold = 0.08) {
    const parts = [];
    if (dx < -threshold) parts.push("links");
    else if (dx > threshold) parts.push("rechts");
    if (dy < -threshold) parts.push("hoch");
    else if (dy > threshold) parts.push("tief");
    return parts.length ? parts.join(" / ") : "zentral";
  }

  /**
   * Bewertet eine 3-Dart-Aufnahme gegen ein Ziel-Stage (z. B. { target: "D20", num: 20, mult: 2, neighbors: [...] }).
   * Nutzt echte coordsX/coordsY, fällt ansonsten auf Segment-Logik zurück.
   */
  function evaluateTurn(rawDarts, stageConfig) {
    const darts = (Array.isArray(rawDarts) ? rawDarts : []).map(normalizeDart);
    const targetName = String(stageConfig?.target || "D20").toUpperCase();
    const targetPt = getTargetCoords(stageConfig?.num ?? 20, stageConfig?.mult ?? 2);
    const neighborSet = new Set((stageConfig?.neighbors || []).map((n) => String(n).toUpperCase()));

    let exactHits = 0;
    let neighborHits = 0;
    let flyers = 0;
    const validCoords = [];

    for (const d of darts) {
      const isExact = d.name === targetName;
      const isNeighbor = !isExact && neighborSet.has(d.name);

      if (isExact) {
        exactHits++;
      } else if (isNeighbor) {
        neighborHits++;
      } else {
        flyers++;
      }

      if (d.coords && !d.isOutside) {
        validCoords.push(d.coords);
      }
    }

    let centroid = null;
    let clusterRadius = null;
    let targetOffset = null;
    let biasLabel = "keine Koordinaten";

    if (validCoords.length > 0) {
      const sumX = validCoords.reduce((s, p) => s + p.x, 0);
      const sumY = validCoords.reduce((s, p) => s + p.y, 0);
      centroid = { x: sumX / validCoords.length, y: sumY / validCoords.length };

      // Cluster-Radius: mittlerer Abstand der Darts zum eigenen Schwerpunkt
      clusterRadius = validCoords.reduce((s, p) => s + dist(p, centroid), 0) / validCoords.length;

      // Ziel-Abweichung: Abstand vom Schwerpunkt zum Soll-Punkt
      targetOffset = dist(centroid, targetPt);
      biasLabel = describeBias(centroid.x - targetPt.x, centroid.y - targetPt.y);
    }

    // Ampel-Bewertung:
    // green = mindestens 1 exakter Treffer + enger Cluster (oder alle im Ziel/Nachbar ohne Flyer)
    // gold  = enge Gruppe, aber verschoben (guter Ansatz, nur nachjustieren)
    // red   = zu weit gestreut / zu viele Flyer
    let rating = "red";
    if (exactHits >= 1 && flyers === 0) {
      rating = "green";
    } else if (clusterRadius !== null && clusterRadius <= 0.16 && targetOffset <= 0.22) {
      rating = "green";
    } else if (exactHits >= 1 || (neighborHits >= 2 && flyers <= 1) || (clusterRadius !== null && clusterRadius <= 0.20)) {
      rating = "gold";
    }

    const hitRatio = darts.length ? (exactHits + neighborHits) / darts.length : 0;

    return {
      target: targetName,
      dartCount: darts.length,
      exactHits,
      neighborHits,
      flyers,
      hitRatio,
      centroid,
      clusterRadius: clusterRadius !== null ? Number(clusterRadius.toFixed(3)) : null,
      targetOffset: targetOffset !== null ? Number(targetOffset.toFixed(3)) : null,
      biasLabel,
      rating, // "green" | "gold" | "red"
      darts
    };
  }

  /**
   * Erstellt eine komplette Session-Auswertung inkl. Block-Vergleich (Drift-Check)
   * und optionaler "ohne Ausreißer"-Sicht.
   */
  function summarizeSession(turnResults) {
    const turns = Array.isArray(turnResults) ? turnResults : [];
    const totalDarts = turns.reduce((s, t) => s + t.dartCount, 0);
    const totalExact = turns.reduce((s, t) => s + t.exactHits, 0);
    const totalNeighbor = turns.reduce((s, t) => s + t.neighborHits, 0);
    const totalFlyers = turns.reduce((s, t) => s + t.flyers, 0);

    const radii = turns.map((t) => t.clusterRadius).filter((v) => typeof v === "number");
    const median = (arr) => {
      if (!arr.length) return null;
      const sorted = [...arr].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    };

    const avgRadius = radii.length ? radii.reduce((s, v) => s + v, 0) / radii.length : null;
    const medianRadius = median(radii);

    return {
      totalTurns: turns.length,
      totalDarts,
      totalExact,
      totalNeighbor,
      totalFlyers,
      flyerRate: totalDarts ? Number(((totalFlyers / totalDarts) * 100).toFixed(1)) : 0,
      avgRadius: avgRadius !== null ? Number(avgRadius.toFixed(3)) : null,
      medianRadius: medianRadius !== null ? Number(medianRadius.toFixed(3)) : null,
      greenCount: turns.filter((t) => t.rating === "green").length,
      goldCount: turns.filter((t) => t.rating === "gold").length,
      redCount: turns.filter((t) => t.rating === "red").length
    };
  }

  return {
    CLUSTER_PRESETS,
    getTargetCoords,
    evaluateTurn,
    summarizeSession
  };
});
