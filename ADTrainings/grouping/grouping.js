"use strict";

const boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const BOARD_R_OUT = 170; // SVG-Einheiten (entspricht 170 mm bis Double-Außenkante)
const BOARD_MM_RADIUS = 170;
const MAX_PLAUSIBLE_OFFSET_MM = 185;
const BOARD_CLOCK = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

let ws = null;
try {
  ws = new WebSocket(`ws://${boardIp}:3180/api/events`);
} catch {
  ws = null;
}

const rawEngine = window.ADGroupingEngine || window.GroupingEngine || {};

const FALLBACK_STAGES = {
  "d20-d10-d5": [
    { target: "D20", num: 20, mult: 2, label: "D20" },
    { target: "D10", num: 10, mult: 2, label: "D10" },
    { target: "D5",  num: 5,  mult: 2, label: "D5" }
  ],
  "d16-d8-d4": [
    { target: "D16", num: 16, mult: 2, label: "D16" },
    { target: "D8",  num: 8,  mult: 2, label: "D8" },
    { target: "D4",  num: 4,  mult: 2, label: "D4" }
  ],
  t20: [{ target: "T20", num: 20, mult: 3, label: "T20" }],
  t19: [{ target: "T19", num: 19, mult: 3, label: "T19" }],
  d16: [{ target: "D16", num: 16, mult: 2, label: "D16" }]
};

const RING_SWITCH_CHAINS = {
  T20: [
    { target: "T20", num: 20, mult: 3, label: "T20" },
    { target: "D20", num: 20, mult: 2, label: "D20" },
    { target: "S20", num: 20, mult: 1, label: "S20" }
  ],
  T19: [
    { target: "T19", num: 19, mult: 3, label: "T19" },
    { target: "D19", num: 19, mult: 2, label: "D19" },
    { target: "S19", num: 19, mult: 1, label: "S19" }
  ],
  D16: [
    { target: "D16", num: 16, mult: 2, label: "D16" },
    { target: "D8",  num: 8,  mult: 2, label: "D8" },
    { target: "D4",  num: 4,  mult: 2, label: "D4" }
  ]
};

function isTakeoutState(data) {
  const status = String(data?.status || "").toLowerCase();
  const eventName = String(data?.event || "");
  return status.startsWith("takeout") || eventName === "takeoutStarted";
}

function extractRawCoords(raw) {
  if (!raw || typeof raw !== "object") return { coordsX: null, coordsY: null };

  const x = typeof raw.coordsX === "number"
    ? raw.coordsX
    : (typeof raw.coords?.x === "number"
        ? raw.coords.x
        : (Array.isArray(raw.coords) && typeof raw.coords[0] === "number" ? raw.coords[0] : null));

  const y = typeof raw.coordsY === "number"
    ? raw.coordsY
    : (typeof raw.coords?.y === "number"
        ? raw.coords.y
        : (Array.isArray(raw.coords) && typeof raw.coords[1] === "number" ? raw.coords[1] : null));

  return { coordsX: x, coordsY: y };
}

function toMmRadius(val) {
  if (val == null || !Number.isFinite(Number(val))) return null;
  const n = Number(val);
  return n > 3.5 ? n : n * BOARD_MM_RADIUS;
}

function formatDiameterMm(radiusVal) {
  const rMm = toMmRadius(radiusVal);
  if (rMm == null) return "-";
  return `${Math.round(rMm * 2)} mm`;
}

function formatRadiusMm(radiusVal) {
  const rMm = toMmRadius(radiusVal);
  if (rMm == null) return "-";
  return `R ${Math.round(rMm)} mm`;
}

function getNeighborNumbers(num) {
  const n = Number(num);
  const idx = BOARD_CLOCK.indexOf(n);
  if (idx === -1) return [];
  const prev = BOARD_CLOCK[(idx - 1 + BOARD_CLOCK.length) % BOARD_CLOCK.length];
  const next = BOARD_CLOCK[(idx + 1) % BOARD_CLOCK.length];
  return [prev, next];
}

function parseTargetSpec(stage) {
  const raw = String(stage?.target || "").toUpperCase();
  const m = raw.match(/^([SDT])(\d{1,2})$/);
  if (m) {
    return { ring: m[1], num: Number(m[2]) };
  }
  return {
    ring: stage?.mult === 3 ? "T" : stage?.mult === 2 ? "D" : stage?.mult === 1 ? "S" : null,
    num: Number(stage?.num || 0)
  };
}

function extractDartNum(dart) {
  if (!dart) return 0;
  const direct = Number(dart.num ?? dart.segmentNumber ?? 0);
  if (direct) return direct;
  const m = String(dart.name || dart.segmentName || "").toUpperCase().match(/^[SDT]?(\d{1,2})$/);
  return m ? Number(m[1]) : 0;
}

function isNeighborHit(dart, stage) {
  if (!dart || dart.isOutside) return false;
  const { num } = parseTargetSpec(stage);
  if (!num) return false;

  const dartNum = extractDartNum(dart);
  const neighbors = getNeighborNumbers(num);
  const isExact = (dart.name || dart.segmentName) === stage?.target;
  return !isExact && neighbors.includes(dartNum);
}

function computeTurnExtras(darts, stage, res = {}) {
  const list = Array.isArray(darts) ? darts : [];
  const exactHits =
    typeof res.exactHits === "number"
      ? res.exactHits
      : list.filter((d) => (d.name || d.segmentName) === stage?.target).length;

  const calcNeighbors = list.filter((d) => isNeighborHit(d, stage)).length;
  const engineHasNeighborList = Array.isArray(stage?.neighbors) && stage.neighbors.length > 0;
  const rawNeighbors =
    res.neighborHits ??
    res.neighbors ??
    res.neighborCount ??
    res.adjacentHits;

  const neighborHits =
    engineHasNeighborList && typeof rawNeighbors === "number" && Number.isFinite(rawNeighbors)
      ? rawNeighbors
      : calcNeighbors;

  const calcFlyers = list.filter((d) => {
    const isExact = (d.name || d.segmentName) === stage?.target;
    const isNeighbor = isNeighborHit(d, stage);
    return Boolean(d?.isOutside) || /^(MISS|OUT|M\d*)$/i.test(String(d?.name || "")) || (!isExact && !isNeighbor);
  }).length;

  const flyers =
    typeof res.flyers === "number" && Number.isFinite(res.flyers)
      ? res.flyers
      : calcFlyers;

  const rawFlyerRate =
    res.flyerRate ??
    res.flyerPct ??
    res.flyerQuote ??
    res.flightQuote;

  let flyerRate = 0;
  if (typeof rawFlyerRate === "number" && Number.isFinite(rawFlyerRate)) {
    flyerRate = rawFlyerRate <= 1 && rawFlyerRate > 0 ? Math.round(rawFlyerRate * 100) : Math.round(rawFlyerRate);
  } else if (list.length > 0) {
    flyerRate = Math.round((flyers / list.length) * 100);
  }

  return { exactHits, neighborHits, flyers, flyerRate };
}

const engineApi = {
  getStages(mode, preset) {
    if (FALLBACK_STAGES[preset]) return FALLBACK_STAGES[preset];
    if (typeof rawEngine.getStages === "function") return rawEngine.getStages(mode, preset);
    if (typeof rawEngine.buildStages === "function") return rawEngine.buildStages(mode, preset);
    if (typeof rawEngine.getPresetStages === "function") return rawEngine.getPresetStages(preset, mode);
    return FALLBACK_STAGES["d20-d10-d5"];
  },
  getTargetCoords(num, mult) {
    return typeof rawEngine.getTargetCoords === "function" ? rawEngine.getTargetCoords(num, mult) : null;
  },
  normalizeDart(raw) {
    const { coordsX, coordsY } = extractRawCoords(raw);
    if (typeof rawEngine.normalizeDart === "function") {
      const base = rawEngine.normalizeDart(raw);
      return {
        ...base,
        num: base.num || extractDartNum(base),
        coordsX: typeof base.coordsX === "number" ? base.coordsX : coordsX,
        coordsY: typeof base.coordsY === "number" ? base.coordsY : coordsY
      };
    }
    const seg = raw?.segment || raw || {};
    const name = String(seg.name || raw?.segmentName || raw?.name || "MISS").toUpperCase();
    const bed = String(seg.bed || raw?.bed || "").toLowerCase();
    const mult = Number(seg.multiplier ?? raw?.multiplier ?? 0);
    return {
      name,
      segmentName: name,
      num: Number(seg.number ?? seg.segmentNumber ?? raw?.segmentNumber ?? 0) || extractDartNum({ name }),
      mult,
      isOutside: bed === "outside" || mult === 0 || name === "MISS" || /^M\d*$/.test(name),
      coordsX,
      coordsY,
      coords: raw?.coords || null
    };
  },
  evaluateTurn(darts, stage, mode, history) {
    const baseRes = typeof rawEngine.evaluateTurn === "function"
      ? (rawEngine.evaluateTurn(darts, stage, mode, history) || {})
      : {};

    const normalizedDarts = (Array.isArray(baseRes.darts) ? baseRes.darts : darts).map((d) => ({
      ...d,
      num: d?.num || extractDartNum(d)
    }));

    const { exactHits, neighborHits, flyers, flyerRate } = computeTurnExtras(normalizedDarts, stage, baseRes);
    const rating = baseRes.rating || (exactHits >= 2 ? "green" : exactHits === 1 ? "gold" : "red");
    const ratingLabel =
      baseRes.ratingLabel ||
      (exactHits ? `${exactHits}x TREFFER` : neighborHits ? `${neighborHits}x NACHBAR` : "KEIN TREFFER");

    return {
      ...baseRes,
      darts: normalizedDarts,
      exactHits,
      neighborHits,
      flyers,
      flyerRate,
      rating,
      ratingLabel
    };
  },
  summarizeSession(history, mode) {
    if (typeof rawEngine.summarizeSession === "function") {
      return rawEngine.summarizeSession(history, mode);
    }
    const totalExact = history.reduce((s, h) => s + (h.exactHits || 0), 0);
    return {
      medianRadius: null,
      totalExact,
      greenCount: history.filter((h) => h.rating === "green").length,
      goldCount: history.filter((h) => h.rating === "gold").length,
      redCount: history.filter((h) => h.rating === "red").length,
      driftLabel: "-"
    };
  }
};

let config = {
  mode: "tight3",
  targetPreset: "t20",
  totalTurns: 9,
  showCloud: true,
  zoomMode: "full",
  sessionId: null
};

let state = {
  phase: "setup", // "setup" | "playing" | "finished"
  stageIndex: 0,
  turnIndex: 0,
  currentTurnDarts: [],
  completedTurnDarts: [],
  waitingForTakeout: false,
  lastBoardThrowsCount: 0,
  turnHistory: [],
  undoStack: [],
  sessionSummary: null
};

/* ---------- Caller & E-Dart FX Queue ---------- */
const fxAudio = (() => {
  let queue = Promise.resolve();
  let lastSig = "";
  let lastTs = 0;

  function resetQueue() {
    queue = Promise.resolve();
    lastSig = "";
    lastTs = 0;
  }

  function withTimeout(promise, ms = 1800) {
    return Promise.race([
      Promise.resolve(promise).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, ms))
    ]);
  }

  function enqueue(fn, timeoutMs = 1800) {
    queue = queue.then(() => withTimeout(fn(), timeoutMs));
    return queue;
  }

  function playEdart(label) {
    const ed = window.ADEdart;
    if (!ed) return;
    const on = typeof ed.isEnabled === "function" ? ed.isEnabled() : ed.mode !== "off";
    if (!on) return;
    if (typeof ed.playDart === "function") return ed.playDart(label);
    if (typeof ed.play === "function") return ed.play(label);
  }

  function callCaller(method, ...args) {
    const caller = window.ADCaller;
    if (!caller || typeof caller[method] !== "function" || caller.mode === "off") return;
    if (method === "turn") {
      const sig = args.join("|");
      const now = Date.now();
      if (sig === lastSig && now - lastTs < 1200) return;
      lastSig = sig;
      lastTs = now;
    }
    return caller[method](...args);
  }

  function dart(label) {
    enqueue(() => playEdart(label));
    enqueue(() => callCaller("dart", label));
  }

  function turn(label) {
    enqueue(() => callCaller("turn", label, ""));
  }

  function unlock() {
    if (window.ADCaller && typeof window.ADCaller.unlock === "function") {
      window.ADCaller.unlock();
    }
  }

  return { resetQueue, dart, turn, unlock };
})();

function toggleEdartFx() {
  const ed = window.ADEdart;
  if (ed && typeof ed.toggle === "function") ed.toggle();
  syncEdartToggleUi();
}

function syncEdartToggleUi() {
  const btn = document.getElementById("btnToggleEdart");
  if (!btn) return;
  const ed = window.ADEdart;
  const on = ed ? (typeof ed.isEnabled === "function" ? ed.isEnabled() : ed.mode !== "off") : true;
  btn.textContent = on ? "E-Dart FX: AN" : "E-Dart FX: AUS";
  btn.classList.toggle("active-toggle", Boolean(on));
}

if (ws) {
  ws.onopen = () => updateBoardBadge("ready", false);
  ws.onerror = () => updateBoardBadge("disconnected", false);
  ws.onclose = () => updateBoardBadge("disconnected", false);

  ws.onmessage = (msg) => {
    let ev;
    try {
      ev = JSON.parse(msg.data);
    } catch {
      return;
    }
    if (ev.type !== "state" || !ev.data) return;

    const data = ev.data;
    const throws = Array.isArray(data.throws) ? data.throws : [];
    const status = String(data.status || "");
    const takeoutActive = isTakeoutState(data);

    if (state.phase !== "playing") {
      updateBoardBadge(status, false);
      return;
    }

    if (state.waitingForTakeout) {
      updateBoardBadge("takeout", true);
      if (throws.length === 0 && !takeoutActive) {
        state.waitingForTakeout = false;
        state.lastBoardThrowsCount = 0;
        state.currentTurnDarts = [];
        state.completedTurnDarts = [];
        updateBoardBadge("ready", false);
        setBanner("Pfeile gezogen – bereit für Aufnahme " + (state.turnHistory.length + 1) + ".", "");
        renderUI();
      }
      return;
    }

    if (throws.length < state.lastBoardThrowsCount) {
      if (takeoutActive && state.currentTurnDarts.length > 0) {
        completeTurn();
        return;
      }
      state.lastBoardThrowsCount = throws.length;
    }

    if (throws.length > state.lastBoardThrowsCount) {
      while (
        state.lastBoardThrowsCount < throws.length &&
        state.currentTurnDarts.length < 3 &&
        !state.waitingForTakeout
      ) {
        const raw = throws[state.lastBoardThrowsCount];
        state.lastBoardThrowsCount++;
        acceptDart(raw);
      }
    }

    if (takeoutActive && state.currentTurnDarts.length > 0 && !state.waitingForTakeout) {
      completeTurn();
    }
  };
}

function updateBoardBadge(status, waiting) {
  const badge = document.getElementById("boardStatusBadge");
  if (!badge) return;
  if (waiting || String(status).toLowerCase().startsWith("takeout")) {
    badge.textContent = "Bitte Pfeile ziehen";
    badge.className = "status-takeout";
  } else if (status === "disconnected") {
    badge.textContent = "Board getrennt";
    badge.className = "status-takeout";
  } else {
    badge.textContent = "Board: Bereit";
    badge.className = "status-ready";
  }
}

function resetBoard() {
  fxAudio.resetQueue();
  state.lastBoardThrowsCount = 0;
  state.waitingForTakeout = false;
  state.currentTurnDarts = [];
  state.completedTurnDarts = [];
  fetch(`http://${boardIp}:3180/api/reset`, { method: "POST" }).catch(() => {});
  renderUI();
}

function toggleCloud() {
  config.showCloud = !config.showCloud;
  const btn = document.getElementById("btnToggleCloud");
  if (btn) {
    btn.textContent = config.showCloud ? "Wolke: AN" : "Wolke: AUS";
    btn.classList.toggle("active-toggle", config.showCloud);
  }
  renderUI();
}

function toggleBoardZoom() {
  config.zoomMode = config.zoomMode === "full" ? "focus" : "full";
  const btn = document.getElementById("btnToggleZoom");
  if (btn) {
    const isFocus = config.zoomMode === "focus";
    btn.textContent = isFocus ? "Zoom: FOKUS" : "Zoom: AUS";
    btn.classList.toggle("active-toggle", isFocus);
  }
  renderUI();
}

function getStages() {
  const base = engineApi.getStages(config.mode, config.targetPreset);
  const list = Array.isArray(base) && base.length ? base : FALLBACK_STAGES["d20-d10-d5"];

  if (config.mode === "ring_switch" && list.length === 1) {
    const key = String(list[0]?.target || "").toUpperCase();
    if (RING_SWITCH_CHAINS[key]) return RING_SWITCH_CHAINS[key];
  }
  return list;
}

function getCurrentStage() {
  const stages = getStages();
  return stages[state.stageIndex % stages.length];
}

function startGroupingSession(mode, targetPreset, totalTurns) {
  fxAudio.unlock();
  fxAudio.resetQueue();

  config.mode = mode;
  config.targetPreset = targetPreset;
  config.totalTurns = Number(totalTurns) || 9;
  config.sessionId = `grouping_${Date.now()}`;

  state.phase = "playing";
  state.stageIndex = 0;
  state.turnIndex = 0;
  state.currentTurnDarts = [];
  state.completedTurnDarts = [];
  state.waitingForTakeout = false;
  state.lastBoardThrowsCount = 0;
  state.turnHistory = [];
  state.undoStack = [];
  state.sessionSummary = null;

  document.getElementById("startScreen").style.display = "none";
  document.getElementById("gameInterface").style.display = "block";
  document.getElementById("btnCycleStage").style.display = getStages().length > 1 ? "inline-flex" : "none";

  syncEdartToggleUi();
  ensureBoardMounted();
  setBanner("Session gestartet – werfe bis zu 3 Darts auf das Ziel.", "");
  renderUI();
}

function pushUndo() {
  state.undoStack.push(JSON.parse(JSON.stringify({
    stageIndex: state.stageIndex,
    turnIndex: state.turnIndex,
    currentTurnDarts: state.currentTurnDarts,
    completedTurnDarts: state.completedTurnDarts,
    waitingForTakeout: state.waitingForTakeout,
    lastBoardThrowsCount: state.lastBoardThrowsCount,
    turnHistory: state.turnHistory
  })));
  if (state.undoStack.length > 60) state.undoStack.shift();
}

function undoLastDart() {
  if (state.phase !== "playing" || !state.undoStack.length) return;
  const prev = state.undoStack.pop();
  state.stageIndex = prev.stageIndex;
  state.turnIndex = prev.turnIndex;
  state.currentTurnDarts = prev.currentTurnDarts;
  state.completedTurnDarts = prev.completedTurnDarts || [];
  state.waitingForTakeout = prev.waitingForTakeout;
  state.lastBoardThrowsCount = Math.max(0, Math.min(state.lastBoardThrowsCount - 1, prev.lastBoardThrowsCount));
  state.turnHistory = prev.turnHistory;
  updateBoardBadge(state.waitingForTakeout ? "takeout" : "ready", state.waitingForTakeout);
  setBanner("Letzter Dart rückgängig gemacht.", "");
  renderUI();
}

function cycleStageManually() {
  const stages = getStages();
  if (stages.length <= 1) return;
  state.stageIndex = (state.stageIndex + 1) % stages.length;
  state.currentTurnDarts = [];
  state.completedTurnDarts = [];
  state.waitingForTakeout = false;
  setBanner(`Ziel gewechselt auf ${getCurrentStage().label}.`, "");
  renderUI();
}

function acceptDart(raw, skipFx = false) {
  if (state.phase !== "playing" || state.waitingForTakeout) return;
  if (!skipFx) pushUndo();

  const norm = engineApi.normalizeDart(raw);
  state.currentTurnDarts.push(norm);
  if (!skipFx) fxAudio.dart(norm.name);

  if (state.currentTurnDarts.length >= 3) {
    completeTurn(skipFx);
  } else {
    renderUI();
  }
}

function computeCentroidTargetOffsetMm(darts, stage) {
  const api = window.ADBoardSvg;
  if (!api || !Array.isArray(darts) || !darts.length) return null;

  const pts = darts
    .filter((d) => !d?.isOutside)
    .map((d) => resolveDartPoint(api, d))
    .filter(Boolean);
  if (!pts.length) return null;

  const targetPt = api.segmentCenter?.(stage?.target);
  if (!targetPt) return null;

  const centroid = {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length
  };
  return Math.hypot(centroid.x - targetPt.x, centroid.y - targetPt.y);
}

function resolveTargetOffsetMm(evalRes, darts, stage) {
  const fallback = computeCentroidTargetOffsetMm(darts, stage);
  const engineOffsetMm = evalRes?.targetOffset != null ? toMmRadius(evalRes.targetOffset) : null;
  if (engineOffsetMm != null && Number.isFinite(engineOffsetMm) && engineOffsetMm <= MAX_PLAUSIBLE_OFFSET_MM) {
    return engineOffsetMm;
  }
  return fallback;
}

function completeTurn(skipFx = false) {
  if (!state.currentTurnDarts.length) return;

  const stage = getCurrentStage();
  const dartsCopy = state.currentTurnDarts.map((d) => ({ ...d }));
  const evalRes = engineApi.evaluateTurn(
    dartsCopy,
    stage,
    config.mode,
    state.turnHistory
  );
  const targetOffsetMm = resolveTargetOffsetMm(evalRes, dartsCopy, stage);

  const entry = {
    sessionId: config.sessionId,
    timestamp: Date.now(),
    mode: config.mode,
    preset: config.targetPreset,
    turnNumber: state.turnHistory.length + 1,
    dartsCount: dartsCopy.length,
    stage,
    ...evalRes,
    targetOffsetMm,
    darts: evalRes?.darts || dartsCopy
  };

  state.turnHistory.push(entry);
  state.turnIndex += 1;
  state.completedTurnDarts = dartsCopy;
  state.currentTurnDarts = [];
  state.waitingForTakeout = true;
  updateBoardBadge("takeout", true);

  if (!skipFx) fxAudio.turn(evalRes.ratingLabel || evalRes.rating || "");

  const stages = getStages();
  if (config.mode === "ring_switch" && stages.length > 1) {
    state.stageIndex = (state.stageIndex + 1) % stages.length;
  }

  const label = entry.ratingLabel || "AUFNAHME";
  const diamText = formatDiameterMm(entry.clusterRadius);
  setBanner(
    `Aufnahme ${entry.turnNumber} (${entry.dartsCount} Darts): Ø ${diamText} · ${label} – Aufnahme bleibt stehen, bitte Pfeile ziehen.`,
    entry.rating === "green" ? "win" : entry.rating === "red" ? "fail" : ""
  );

  renderUI();

  if (state.turnHistory.length >= config.totalTurns) {
    finishSessionNow();
  }
}

function applyGroupingCorrection(idx, preset) {
  const norm = engineApi.normalizeDart(preset);

  if (state.waitingForTakeout && state.turnHistory.length > 0) {
    const last = state.turnHistory[state.turnHistory.length - 1];
    if (!Array.isArray(last.darts) || idx < 0 || idx >= last.darts.length) return;
    pushUndo();

    last.darts[idx] = { ...norm };
    state.completedTurnDarts = last.darts.map((d) => ({ ...d }));

    const prevHistory = state.turnHistory.slice(0, -1);
    const evalRes = engineApi.evaluateTurn(last.darts, last.stage, config.mode, prevHistory);
    const targetOffsetMm = resolveTargetOffsetMm(evalRes, last.darts, last.stage);
    Object.assign(last, evalRes, { darts: last.darts, targetOffsetMm });
    renderUI();
    return;
  }

  if (idx < 0 || idx >= state.currentTurnDarts.length) return;
  pushUndo();
  state.currentTurnDarts[idx] = norm;
  if (state.currentTurnDarts.length === 3 && !state.waitingForTakeout) {
    completeTurn(true);
  } else {
    renderUI();
  }
}

function finishSessionNow() {
  if (!state.turnHistory.length) return;
  const summary = engineApi.summarizeSession(state.turnHistory, config.mode);
  state.sessionSummary = summary;
  state.phase = "finished";

  try {
    const key = "adtrainingsGroupingHistory";
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    list.push({
      sessionId: config.sessionId,
      date: new Date().toLocaleString("de-DE"),
      mode: config.mode,
      preset: config.targetPreset,
      ...summary
    });
    localStorage.setItem(key, JSON.stringify(list));
  } catch {}

  if (typeof showSummaryModal === "function") {
    showSummaryModal(summary);
  }
}

/* ---------- Core SVG-Board Rendering ---------- */
function ensureBoardMounted() {
  const mount = document.getElementById("cloudBoardMount");
  if (!mount) return null;

  const existing = mount.querySelector("svg");
  if (existing) return existing;

  const api = window.ADBoardSvg;
  if (!api || typeof api.svg !== "function") {
    console.error("ADBoardSvg nicht geladen – prüfe ../core/board-svg.js");
    mount.innerHTML = `<div style="color:#ff929a;font-family:'JetBrains Mono',monospace;font-size:12px;text-align:center;padding:16px;">Board-Baustein nicht geladen</div>`;
    return null;
  }

  mount.innerHTML = api.svg({ id: "groupingBoardSvg" });
  return mount.querySelector("svg");
}

function highlightTargetSegment(svg, stage) {
  svg.querySelectorAll("[data-ring].target-on").forEach((el) => el.classList.remove("target-on"));
  if (!stage?.target) return;

  const up = String(stage.target).toUpperCase();
  if (up === "DBULL" || up === "50") {
    svg.querySelector('[data-ring="b"]')?.classList.add("target-on");
    return;
  }
  if (up === "SBULL" || up === "25") {
    svg.querySelector('[data-ring="ob"]')?.classList.add("target-on");
    return;
  }

  const m = up.match(/^([SDT])(\d{1,2})$/);
  if (!m) return;

  const ringMap = { S: "o", D: "d", T: "t" };
  const ring = ringMap[m[1]];
  const seg = svg.querySelector(`.seg[data-n="${m[2]}"] [data-ring="${ring}"]`);
  if (seg) seg.classList.add("target-on");
}

function applyBoardZoom(svg, api, stage) {
  if (!svg) return;
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  if (config.zoomMode !== "focus") {
    svg.setAttribute("viewBox", "-205 -205 410 410");
    return;
  }

  const center = api?.segmentCenter?.(stage?.target) || { x: 0, y: 0 };
  const size = 140;
  const half = size / 2;
  const maxOffset = 205 - half;
  const cx = Math.max(-maxOffset, Math.min(maxOffset, center.x));
  const cy = Math.max(-maxOffset, Math.min(maxOffset, center.y));
  svg.setAttribute("viewBox", `${(cx - half).toFixed(1)} ${(cy - half).toFixed(1)} ${size} ${size}`);
}

function resolveDartPoint(api, dart) {
  const cx = typeof dart?.coordsX === "number"
    ? dart.coordsX
    : (typeof dart?.coords?.x === "number" ? dart.coords.x : null);
  const cy = typeof dart?.coordsY === "number"
    ? dart.coordsY
    : (typeof dart?.coords?.y === "number" ? dart.coords.y : null);

  if (cx !== null && cy !== null && Number.isFinite(cx) && Number.isFinite(cy)) {
    const mag = Math.hypot(cx, cy);
    if (mag <= 1.35) {
      return { x: cx * BOARD_R_OUT, y: -cy * BOARD_R_OUT };
    }
  }
  return api.segmentCenter(dart?.segmentName || dart?.name);
}

function renderCloud(activeDarts, evalRes, stage) {
  const svg = ensureBoardMounted();
  const api = window.ADBoardSvg;
  const wrap = document.getElementById("cloudVizWrap");
  if (!api || !svg) return;

  if (wrap) wrap.classList.toggle("hidden-cloud", !config.showCloud);

  applyBoardZoom(svg, api, stage);
  api.setHighlights(svg, { number: null });
  highlightTargetSegment(svg, stage);
  api.clearOverlay(svg);

  if (!activeDarts || !activeDarts.length) {
    document.getElementById("biasText").textContent = "-";
    document.getElementById("offsetText").textContent = "-";
    return;
  }

  const pts = [];
  activeDarts.forEach((d, idx) => {
    if (d.isOutside) return;
    const pt = resolveDartPoint(api, d);
    if (!pt) return;
    pts.push({ ...pt, dart: d, idx });
  });

  const targetPt = api.segmentCenter(stage?.target);
  const centroid = pts.length
    ? {
        x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
        y: pts.reduce((s, p) => s + p.y, 0) / pts.length
      }
    : null;

  if (targetPt) {
    api.addOverlayEl(svg, "circle", {
      cx: targetPt.x, cy: targetPt.y, r: 11,
      fill: "none", stroke: "#38bdf8", "stroke-width": 1.6, "stroke-dasharray": "3 3"
    });
  }

  if (centroid && pts.length > 1) {
    pts.forEach((p) => {
      api.addOverlayEl(svg, "line", {
        x1: p.x, y1: p.y, x2: centroid.x, y2: centroid.y,
        stroke: "rgba(242, 169, 59, 0.38)", "stroke-width": 1.5
      });
    });
  }

  if (centroid && targetPt) {
    api.addOverlayEl(svg, "line", {
      x1: targetPt.x, y1: targetPt.y, x2: centroid.x, y2: centroid.y,
      stroke: "#070a0f", "stroke-width": 5, opacity: 0.85
    });
    api.addOverlayEl(svg, "line", {
      x1: targetPt.x, y1: targetPt.y, x2: centroid.x, y2: centroid.y,
      stroke: "#f2a93b", "stroke-width": 2.6, "stroke-dasharray": "6 4"
    });
  }

  pts.forEach((p) => {
    const isExact = stage && (p.dart.name === stage.target || p.dart.segmentName === stage.target);
    api.addOverlayEl(svg, "circle", {
      cx: p.x, cy: p.y, r: 8.5,
      fill: isExact ? "#22c55e" : "#f4f7fb",
      stroke: "#070a0f", "stroke-width": 2.2
    });
    const txt = api.addOverlayEl(svg, "text", {
      x: p.x, y: p.y + 3.5,
      "text-anchor": "middle",
      fill: "#070a0f",
      "font-size": "9.5",
      "font-weight": "800",
      "font-family": "JetBrains Mono, monospace"
    });
    if (txt) txt.textContent = String(p.idx + 1);
  });

  if (centroid) {
    const spreadR = pts.length > 1
      ? Math.max(12, Math.hypot(
          pts.reduce((s, p) => s + (p.x - centroid.x), 0) / pts.length,
          pts.reduce((s, p) => s + (p.y - centroid.y), 0) / pts.length
        ) * 1.4)
      : 14;

    api.addOverlayEl(svg, "circle", {
      cx: centroid.x, cy: centroid.y, r: spreadR,
      fill: "rgba(242, 169, 59, 0.12)",
      stroke: "rgba(242, 169, 59, 0.65)",
      "stroke-width": 1.6,
      "stroke-dasharray": "4 3"
    });
    api.addOverlayEl(svg, "circle", {
      cx: centroid.x, cy: centroid.y, r: 15,
      fill: "rgba(242, 169, 59, 0.24)"
    });
    api.addOverlayEl(svg, "line", {
      x1: centroid.x - 12, y1: centroid.y, x2: centroid.x + 12, y2: centroid.y,
      stroke: "#070a0f", "stroke-width": 4
    });
    api.addOverlayEl(svg, "line", {
      x1: centroid.x - 12, y1: centroid.y, x2: centroid.x + 12, y2: centroid.y,
      stroke: "#fbbf24", "stroke-width": 2.2
    });
    api.addOverlayEl(svg, "line", {
      x1: centroid.x, y1: centroid.y - 12, x2: centroid.x, y2: centroid.y + 12,
      stroke: "#070a0f", "stroke-width": 4
    });
    api.addOverlayEl(svg, "line", {
      x1: centroid.x, y1: centroid.y - 12, x2: centroid.x, y2: centroid.y + 12,
      stroke: "#fbbf24", "stroke-width": 2.2
    });
    api.addOverlayEl(svg, "circle", {
      cx: centroid.x, cy: centroid.y, r: 4.5,
      fill: "#fbbf24", stroke: "#070a0f", "stroke-width": 1.8
    });
  }

  const offsetMm =
    typeof evalRes?.targetOffsetMm === "number"
      ? evalRes.targetOffsetMm
      : resolveTargetOffsetMm(evalRes, activeDarts, stage);

  const biasText =
    offsetMm != null && offsetMm < 4 ? "zentriert" : (evalRes?.biasLabel || "-");

  document.getElementById("biasText").textContent = biasText;
  document.getElementById("offsetText").textContent =
    offsetMm != null ? `${Math.round(offsetMm)} mm` : "-";
}

function renderUI() {
  const stages = getStages();
  const stage = getCurrentStage();
  const latest = state.turnHistory.length ? state.turnHistory[state.turnHistory.length - 1] : null;
  const displayDarts = state.waitingForTakeout
    ? (latest?.darts || state.completedTurnDarts)
    : state.currentTurnDarts;
  const cloudStage = state.waitingForTakeout && latest?.stage ? latest.stage : stage;

  document.getElementById("presetLabel").textContent =
    `${config.mode.toUpperCase()} · ${config.targetPreset} · ${state.turnHistory.length}/${config.totalTurns}`;
  document.getElementById("targetLabel").textContent = stage?.label || "-";

  const pills = document.getElementById("stagePills");
  pills.innerHTML = stages
    .map((s, i) => `<span class="stage-pill${i === state.stageIndex ? " active" : ""}">${s.label}</span>`)
    .join("");

  const ratingPill = document.getElementById("lastRatingPill");
  ratingPill.className = "split-tag-mode" + (latest?.rating ? ` ${latest.rating}` : "");
  ratingPill.textContent = latest?.ratingLabel || "BEREIT";

  const radiusVal = latest?.clusterRadius;
  document.getElementById("clusterRadiusVal").textContent =
    radiusVal != null ? `Ø ${formatDiameterMm(radiusVal)} (${formatRadiusMm(radiusVal)})` : "-";
  document.getElementById("hitsVal").textContent = latest
    ? `${latest.exactHits ?? 0} / ${latest.neighborHits ?? 0}`
    : "0 / 0";

  const sessionFlyerQuote = state.turnHistory.length
    ? Math.round(
        state.turnHistory.reduce((sum, t) => sum + (Number(t.flyerRate) || 0), 0) /
          state.turnHistory.length
      )
    : 0;

  document.getElementById("flyerRateVal").textContent = latest
    ? `${latest.flyerRate ?? 0}% Flyer · Ø ${sessionFlyerQuote}%`
    : "0% Flyer";

  for (let i = 0; i < 3; i++) {
    const d = displayDarts[i];
    const slot = document.getElementById("throwBox" + i);
    const label = document.getElementById("throw" + i);
    slot.classList.toggle("editable", Boolean(d));
    label.textContent = d ? (d.name || d.segmentName || "-") : "-";
  }

  renderCloud(displayDarts, latest, cloudStage);
  renderSidebar();
}

function renderSidebar() {
  const summary = engineApi.summarizeSession(state.turnHistory, config.mode);
  document.getElementById("medianRadiusVal").textContent =
    summary.medianRadius != null ? `Ø ${formatDiameterMm(summary.medianRadius)}` : "-";
  document.getElementById("exactTotalVal").textContent = String(summary.totalExact ?? 0);
  document.getElementById("ampelVal").textContent =
    `${summary.greenCount ?? 0}/${summary.goldCount ?? 0}/${summary.redCount ?? 0}`;
  document.getElementById("driftVal").textContent = summary.driftLabel || "-";

  const offsets = state.turnHistory
    .map((t) =>
      typeof t.targetOffsetMm === "number"
        ? t.targetOffsetMm
        : resolveTargetOffsetMm(t, t.darts, t.stage)
    )
    .filter((v) => v != null && Number.isFinite(v) && v <= MAX_PLAUSIBLE_OFFSET_MM);

  const avgOffsetMm = offsets.length
    ? offsets.reduce((sum, v) => sum + v, 0) / offsets.length
    : null;

  const avgOffsetEl = document.getElementById("avgOffsetVal");
  if (avgOffsetEl) {
    avgOffsetEl.textContent = avgOffsetMm != null ? `${Math.round(avgOffsetMm)} mm` : "-";
  }

  const list = document.getElementById("turnHistoryList");
  list.innerHTML = [...state.turnHistory]
    .reverse()
    .slice(0, 20)
    .map((t) => `
      <div class="turn-item ${t.rating || ""}">
        <div>
          <strong>#${t.turnNumber} ${t.stage?.label || ""}</strong>
          <div style="color:var(--text-secondary);">${(t.darts || []).map((d) => d.name).join(" · ")}</div>
        </div>
        <div style="text-align:right;">
          <div>Ø ${formatDiameterMm(t.clusterRadius)}</div>
          <div style="color:var(--text-muted);">${t.ratingLabel || ""}</div>
        </div>
      </div>
    `)
    .join("");
}

function setBanner(text, mode) {
  const el = document.getElementById("gameStatusInfo");
  if (!el) return;
  el.textContent = text;
  el.className = "status-banner" + (mode ? " " + mode : "");
}
