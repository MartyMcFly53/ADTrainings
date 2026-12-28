"use strict";

const boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const PRESSURE_STATS_KEY = "adtrainingsPressureHistory";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const BOGEY_NUMBERS = new Set([169, 168, 166, 165, 163, 162, 159]);
const CHECKOUT_TABLE = {
  170: "T20 · T20 · BULL",
  167: "T20 · T19 · BULL",
  164: "T20 · T18 · BULL",
  161: "T20 · T17 · BULL",
  160: "T20 · T20 · D20",
  121: "T20 · T11 · D14",
  100: "T20 · D20",
  81: "T19 · D12",
  80: "T20 · D10",
  60: "S20 · D20",
  50: "BULL",
  40: "D20",
  36: "D18",
  32: "D16",
  24: "D12",
  20: "D10",
  16: "D8",
  8: "D4",
  4: "D2",
  2: "D1"
};

let config = {
  startScore: 170,
  totalRounds: 10, // 0 = Endlos
  dartLimit: 12,
  showCheckoutHint: true,
  sessionId: null
};

let state = {
  phase: "setup", // "setup" | "playing" | "finished"
  waitingForTakeout: false,
  awaitingLegTakeout: false,
  awaitingEndTakeout: false,
  lastBoardThrowsCount: 0,
  isReplayingCorrection: false,

  roundNumber: 1,
  remaining: 170,
  turnStartRemaining: 170,
  legPoints: 0,
  legDarts: 0,
  currentTurnDarts: [],
  turnBusted: false,

  undoStack: [],
  sessionResults: [],
  pendingEndSummary: null
};

/* ---------- Caller & E-Dart FX Queue-Wrapper ---------- */
const fxAudio = (() => {
  let queue = Promise.resolve();
  let lastCallSig = "";
  let lastCallTs = 0;

  function resetQueue() {
    queue = Promise.resolve();
    lastCallSig = "";
    lastCallTs = 0;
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

  function playEdartFx(label) {
    const ed = window.ADEdart;
    if (!ed) return;
    const enabled = typeof ed.isEnabled === "function" ? ed.isEnabled() : ed.mode !== "off";
    if (!enabled) return;

    if (typeof ed.playDart === "function") return ed.playDart(label);
    if (typeof ed.play === "function") return ed.play(label);
  }

  function callCaller(method, ...args) {
    const caller = window.ADCaller;
    if (!caller || typeof caller[method] !== "function") return;
    if (caller.mode === "off") return;

    if (method === "turn" || method === "bust" || method === "gameShot") {
      const sig = `${method}:${args.join("|")}`;
      const now = Date.now();
      if (sig === lastCallSig && now - lastCallTs < 1200) return;
      lastCallSig = sig;
      lastCallTs = now;
    }

    return caller[method](...args);
  }

  function dartThenFx(label) {
    enqueue(() => playEdartFx(label), 1800);
    enqueue(() => callCaller("dart", label), 1800);
  }

  function turnAfterFx(score, remaining) {
    enqueue(() => callCaller("turn", score, remaining), 1800);
  }

  function bustAfterFx() {
    enqueue(() => callCaller("bust"), 1800);
  }

  function gameShotAfterFx() {
    enqueue(() => callCaller("gameShot"), 1800);
  }

  function unlock() {
    if (window.ADCaller && typeof window.ADCaller.unlock === "function") {
      window.ADCaller.unlock();
    }
  }

  return { resetQueue, dartThenFx, turnAfterFx, bustAfterFx, gameShotAfterFx, unlock };
})();

function toggleEdartFx() {
  const ed = window.ADEdart;
  if (ed && typeof ed.toggle === "function") {
    ed.toggle();
  }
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

ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

ws.onmessage = (msg) => {
  let event;
  try {
    event = JSON.parse(msg.data);
  } catch {
    return;
  }
  if (!event.data || event.type !== "state") return;

  const data = event.data;
  const throws = Array.isArray(data.throws) ? data.throws : [];
  const status = String(data.status || "");

  if (state.phase === "setup" || state.phase === "finished") {
    updateBoardBadge(status, false);
    return;
  }

  if (
    state.phase === "playing" &&
    !state.waitingForTakeout &&
    !state.awaitingLegTakeout &&
    !state.awaitingEndTakeout &&
    !state.turnBusted &&
    state.currentTurnDarts.length < 3
  ) {
    if (throws.length > state.lastBoardThrowsCount) {
      while (
        state.lastBoardThrowsCount < throws.length &&
        state.currentTurnDarts.length < 3 &&
        !state.turnBusted &&
        !state.awaitingLegTakeout &&
        !state.awaitingEndTakeout
      ) {
        const raw = throws[state.lastBoardThrowsCount];
        state.lastBoardThrowsCount++;
        processDart(raw);
      }
      if (state.waitingForTakeout || state.awaitingLegTakeout || state.awaitingEndTakeout) {
        updateBoardBadge("takeout", true);
        return;
      }
    }
  }

  if (state.waitingForTakeout || state.awaitingLegTakeout || state.awaitingEndTakeout) {
    updateBoardBadge("takeout", true);

    if (throws.length === 0 && !status.startsWith("takeout")) {
      state.waitingForTakeout = false;
      state.lastBoardThrowsCount = 0;
      updateBoardBadge("ready", false);

      if (state.awaitingEndTakeout) {
        state.awaitingEndTakeout = false;
        state.phase = "finished";
        if (typeof showSessionEndModal === "function" && state.pendingEndSummary) {
          showSessionEndModal(state.pendingEndSummary);
        }
        return;
      }

      if (state.awaitingLegTakeout) {
        state.awaitingLegTakeout = false;
        state.roundNumber += 1;
        beginNewLeg();
        return;
      }

      closeCorrModal();
      state.turnStartRemaining = state.remaining;
      state.currentTurnDarts = [];
      state.turnBusted = false;
      setBanner(`Nächste Aufnahme – noch ${Math.max(0, config.dartLimit - state.legDarts)} Darts.`, "");
      renderUI();
    }
    return;
  }

  updateBoardBadge(status, false);
};

function updateBoardBadge(status, waiting) {
  const badge = document.getElementById("boardStatusBadge");
  if (!badge) return;
  if (state.awaitingEndTakeout) {
    badge.textContent = "Beendet – Bitte Pfeile ziehen";
    badge.className = "status-takeout";
  } else if (waiting || String(status).startsWith("takeout")) {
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
  fetch(`http://${boardIp}:3180/api/reset`, { method: "POST" }).catch(() => {});
}

function toggleCheckoutHint() {
  config.showCheckoutHint = !config.showCheckoutHint;
  const btn = document.getElementById("btnToggleHint");
  if (btn) {
    btn.textContent = config.showCheckoutHint ? "Weg: AN" : "Weg: AUS";
    btn.classList.toggle("active-toggle", config.showCheckoutHint);
  }
  renderUI();
}

function pushUndoSnapshot() {
  const snap = JSON.parse(JSON.stringify({
    remaining: state.remaining,
    turnStartRemaining: state.turnStartRemaining,
    legPoints: state.legPoints,
    legDarts: state.legDarts,
    currentTurnDarts: state.currentTurnDarts,
    turnBusted: state.turnBusted
  }));
  state.undoStack.push(snap);
  if (state.undoStack.length > 50) state.undoStack.shift();
}

function undoLastDart() {
  if (state.phase !== "playing" || state.awaitingLegTakeout || state.awaitingEndTakeout) return;
  if (state.undoStack.length === 0) return;

  const prev = state.undoStack.pop();
  state.remaining = prev.remaining;
  state.turnStartRemaining = prev.turnStartRemaining;
  state.legPoints = prev.legPoints;
  state.legDarts = prev.legDarts;
  state.currentTurnDarts = prev.currentTurnDarts;
  state.turnBusted = prev.turnBusted;
  state.waitingForTakeout = false;
  state.lastBoardThrowsCount = Math.max(0, state.lastBoardThrowsCount - 1);

  updateBoardBadge("ready", false);
  setBanner("Letzter Dart rückgängig gemacht.", "");
  renderUI();
}

function startPressureSession(startScore, totalRounds, dartLimit) {
  fxAudio.unlock();
  fxAudio.resetQueue();

  config.startScore = Number(startScore) || 170;
  config.totalRounds = Number(totalRounds) || 0;
  config.dartLimit = Number(dartLimit) || 12;
  config.sessionId = `pressure_${Date.now()}`;

  state.roundNumber = 1;
  state.sessionResults = [];
  state.pendingEndSummary = null;
  state.awaitingLegTakeout = false;
  state.awaitingEndTakeout = false;
  state.waitingForTakeout = false;
  state.lastBoardThrowsCount = 0;

  document.getElementById("startScreen").style.display = "none";
  document.getElementById("gameInterface").style.display = "block";
  syncEdartToggleUi();
  beginNewLeg();
}

function beginNewLeg() {
  fxAudio.resetQueue();
  state.phase = "playing";
  state.remaining = config.startScore;
  state.turnStartRemaining = config.startScore;
  state.legPoints = 0;
  state.legDarts = 0;
  state.currentTurnDarts = [];
  state.turnBusted = false;
  state.isReplayingCorrection = false;
  state.undoStack = [];
  state.awaitingLegTakeout = false;
  state.waitingForTakeout = false;

  updateBoardBadge("ready", false);
  setBanner(`Runde ${state.roundNumber} gestartet (${config.startScore} / ${config.dartLimit} Darts).`, "");
  renderUI();
}

function skipToNextLeg() {
  if (state.phase !== "playing") return;
  if (config.totalRounds > 0 && state.roundNumber >= config.totalRounds) {
    finishSession();
    return;
  }
  state.awaitingLegTakeout = false;
  state.waitingForTakeout = false;
  state.lastBoardThrowsCount = 0;
  state.roundNumber += 1;
  beginNewLeg();
}

function parseDart(raw) {
  const seg = raw?.segment || raw || {};
  const name = String(seg.name || raw?.segmentName || raw?.name || "MISS").toUpperCase();
  const bed = String(seg.bed || raw?.bed || "").toLowerCase();
  let num = Number(seg.number ?? seg.segmentNumber ?? raw?.segmentNumber ?? 0);
  let mult = Number(seg.multiplier ?? raw?.multiplier ?? 1);

  if (bed === "outside" || mult === 0 || name === "MISS" || /^M\d*$/.test(name)) {
    return { name: "MISS", num: 0, mult: 0, points: 0, isDouble: false };
  }
  if (name.includes("BULL") || name === "25" || name === "50" || num === 25 || num === 50) {
    const isDouble = name === "DBULL" || name === "50" || num === 50 || mult === 2;
    return {
      name: isDouble ? "DBULL" : "SBULL",
      num: 25,
      mult: isDouble ? 2 : 1,
      points: isDouble ? 50 : 25,
      isDouble
    };
  }
  return { name, num, mult, points: num * mult, isDouble: mult === 2 };
}

function processDart(raw, skipSnapshot = false) {
  if (!skipSnapshot) pushUndoSnapshot();

  const d = parseDart(raw);
  const remBefore = state.remaining;
  const nextRem = remBefore - d.points;
  const isBust = nextRem < 0 || nextRem === 1 || (nextRem === 0 && !d.isDouble);
  const isCheckout = nextRem === 0 && d.isDouble;

  state.currentTurnDarts.push({ ...d, bust: isBust });
  state.legDarts += 1;

  if (!state.isReplayingCorrection) {
    fxAudio.dartThenFx(d.name);
  }

  if (isBust) {
    state.turnBusted = true;
    state.remaining = state.turnStartRemaining;
    if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
    if (!state.isReplayingCorrection) fxAudio.bustAfterFx();

    if (state.legDarts >= config.dartLimit) {
      finishLeg(false);
    } else {
      state.waitingForTakeout = true;
      updateBoardBadge("takeout", true);
      setBanner("BUST! Rest bleibt stehen – bitte Pfeile ziehen.", "fail");
    }
    renderUI();
    return;
  }

  state.remaining = nextRem;
  state.legPoints += d.points;

  if (isCheckout) {
    if (typeof triggerPressureFlash === "function") triggerPressureFlash(true);
    if (!state.isReplayingCorrection) fxAudio.gameShotAfterFx();
    finishLeg(true);
    renderUI();
    return;
  }

  if (state.legDarts >= config.dartLimit) {
    if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
    const turnScore = state.turnStartRemaining - state.remaining;
    if (!state.isReplayingCorrection) fxAudio.turnAfterFx(turnScore, state.remaining);
    finishLeg(false);
    renderUI();
    return;
  }

  if (state.currentTurnDarts.length === 3) {
    const turnScore = state.turnStartRemaining - state.remaining;
    if (!state.isReplayingCorrection) fxAudio.turnAfterFx(turnScore, state.remaining);
    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
    setBanner(`Aufnahme beendet · Noch ${config.dartLimit - state.legDarts} Darts – bitte Pfeile ziehen.`, "");
  } else {
    setBanner(`${d.name} · Noch ${config.dartLimit - state.legDarts} Darts.`, "");
  }

  renderUI();
}

function applyPressureCorrection(idx, preset) {
  if (idx < 0 || idx >= state.currentTurnDarts.length || state.phase !== "playing") return;
  const saved = state.currentTurnDarts.map((d) => ({
    name: d.name,
    segmentNumber: d.num,
    multiplier: d.mult
  }));
  saved[idx] = { name: preset.name, segmentNumber: preset.num, multiplier: preset.mult };

  state.legDarts -= state.currentTurnDarts.length;
  state.legPoints -= (state.turnStartRemaining - state.remaining);
  state.remaining = state.turnStartRemaining;
  state.currentTurnDarts = [];
  state.turnBusted = false;
  state.waitingForTakeout = false;

  state.isReplayingCorrection = true;
  saved.forEach((d) => {
    if (!state.turnBusted && !state.awaitingLegTakeout && !state.awaitingEndTakeout) {
      processDart(d, true);
    }
  });
  state.isReplayingCorrection = false;
}

function finishLeg(cleared) {
  const prevSessionEntry = state.sessionResults.length
    ? state.sessionResults[state.sessionResults.length - 1]
    : null;
  const streak = cleared ? (prevSessionEntry && prevSessionEntry.cleared ? prevSessionEntry.streak + 1 : 1) : 0;

  const entry = {
    sessionId: config.sessionId,
    timestamp: Date.now(),
    date: new Date().toLocaleString("de-DE"),
    round: state.roundNumber,
    totalRounds: config.totalRounds,
    startScore: config.startScore,
    dartLimit: config.dartLimit,
    dartsUsed: state.legDarts,
    remaining: state.remaining,
    cleared,
    checkout: cleared ? config.startScore : null,
    streak
  };

  const history = JSON.parse(localStorage.getItem(PRESSURE_STATS_KEY) || "[]");
  history.push(entry);
  localStorage.setItem(PRESSURE_STATS_KEY, JSON.stringify(history));
  state.sessionResults.push(entry);

  if (config.totalRounds > 0 && state.roundNumber >= config.totalRounds) {
    finishSession(cleared);
    return;
  }

  state.awaitingLegTakeout = true;
  state.waitingForTakeout = true;
  updateBoardBadge("takeout", true);
  setBanner(
    cleared
      ? `Runde ${state.roundNumber} gecheckt (${state.legDarts} Darts)! Bitte Pfeile ziehen.`
      : `Runde ${state.roundNumber} nicht geschafft (${state.remaining} Rest). Bitte Pfeile ziehen.`,
    cleared ? "win" : "fail"
  );
}

function finishSession(lastCleared = false) {
  const clears = state.sessionResults.filter((r) => r.cleared).length;
  const bestStreak = state.sessionResults.reduce((m, r) => Math.max(m, r.streak || 0), 0);
  state.pendingEndSummary = {
    clears,
    totalLegs: state.sessionResults.length,
    startScore: config.startScore,
    dartLimit: config.dartLimit,
    bestStreak
  };

  state.awaitingEndTakeout = true;
  state.waitingForTakeout = true;
  updateBoardBadge("takeout", true);
  setBanner(
    lastCleared
      ? "Letzte Runde gecheckt! Bitte Pfeile ziehen für die Auswertung."
      : "Session beendet! Bitte Pfeile ziehen für die Auswertung.",
    lastCleared ? "win" : "fail"
  );
}

function getCheckoutHint(rem) {
  if (BOGEY_NUMBERS.has(rem)) return "BOGEY – Setup";
  if (CHECKOUT_TABLE[rem]) return CHECKOUT_TABLE[rem];
  if (rem <= 40 && rem % 2 === 0) return `D${rem / 2}`;
  return "Scoring / Setup";
}

function renderUI() {
  const roundText = config.totalRounds > 0
    ? `Runde ${state.roundNumber} / ${config.totalRounds} · Restpunkte`
    : `Runde ${state.roundNumber} (Endlos) · Restpunkte`;
  document.getElementById("roundLabel").textContent = roundText;
  document.getElementById("remainingScore").textContent = state.remaining;

  const hintEl = document.getElementById("checkoutHint");
  hintEl.classList.toggle("hidden-hint", !config.showCheckoutHint);
  hintEl.textContent = getCheckoutHint(state.remaining);

  document.getElementById("dartsLeft").textContent = Math.max(0, config.dartLimit - state.legDarts);
  document.getElementById("dartsThrown").textContent = state.legDarts;
  document.getElementById("threeDartAvg").textContent = state.legDarts
    ? ((state.legPoints / state.legDarts) * 3).toFixed(1)
    : "0.0";

  const railsEl = document.getElementById("pressureRails");
  railsEl.innerHTML = "";
  const turnCount = Math.ceil(config.dartLimit / 3);
  const currentTurnIdx = Math.floor(state.legDarts / 3);

  for (let t = 0; t < turnCount; t++) {
    const card = document.createElement("div");
    const isLastTurn = t === turnCount - 1;
    card.className = "rail-card" + (t === currentTurnIdx ? " active-rail" : "") + (isLastTurn ? " danger-rail" : "");

    const title = document.createElement("div");
    title.className = "rail-title";
    title.textContent = `Aufnahme ${t + 1}`;
    card.appendChild(title);

    const pips = document.createElement("div");
    pips.className = "rail-pips";
    for (let d = 0; d < 3; d++) {
      const idx = t * 3 + d;
      if (idx >= config.dartLimit) break;
      const pip = document.createElement("div");
      const remainingAfter = config.dartLimit - idx;
      pip.className = "rail-pip";
      if (idx < state.legDarts) pip.classList.add("used");
      else if (remainingAfter <= 3) pip.classList.add("danger");
      else if (remainingAfter <= 6) pip.classList.add("warn");
      pips.appendChild(pip);
    }
    card.appendChild(pips);
    railsEl.appendChild(card);
  }

  for (let i = 0; i < 3; i++) {
    const slot = document.getElementById("throwBox" + i);
    const label = document.getElementById("throw" + i);
    const d = state.currentTurnDarts[i];
    slot.classList.toggle("editable", Boolean(d));
    label.textContent = d ? (d.bust ? `${d.name} (BUST)` : d.name) : "-";
  }

  renderStatsPanel();
}

function renderStatsPanel() {
  const series = state.sessionResults;
  const clears = series.filter((h) => h.cleared);
  const last = series.length ? series[series.length - 1] : null;
  const currentStreak = last && last.cleared ? last.streak : 0;
  const bestStreak = series.reduce((m, h) => Math.max(m, h.streak || 0), 0);
  const bestDarts = clears.length ? Math.min(...clears.map((c) => c.dartsUsed)) : null;

  document.getElementById("currentStreak").textContent = currentStreak;
  document.getElementById("bestStreak").textContent = bestStreak;
  document.getElementById("clearsRatio").textContent = `${clears.length} / ${series.length}`;
  document.getElementById("bestDarts").textContent = bestDarts ?? "-";

  const dots = document.getElementById("historyDots");
  dots.innerHTML = "";
  series.slice(-28).forEach((h) => {
    const el = document.createElement("div");
    el.className = "history-dot" + (h.cleared ? "" : " fail");
    dots.appendChild(el);
  });
}

function setBanner(text, mode) {
  const el = document.getElementById("gameStatusInfo");
  if (!el) return;
  el.textContent = text;
  el.className = "status-banner" + (mode ? " " + mode : "");
}
