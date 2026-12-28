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
  158: "T20 · T20 · D19",
  157: "T20 · T19 · D20",
  156: "T20 · T20 · D18",
  155: "T20 · T19 · D19",
  154: "T20 · T18 · D20",
  153: "T20 · T19 · D18",
  152: "T20 · T20 · D16",
  151: "T20 · T17 · D20",
  150: "T20 · T18 · D18",
  149: "T20 · T19 · D16",
  148: "T20 · T16 · D20",
  147: "T20 · T17 · D18",
  146: "T20 · T18 · D16",
  145: "T20 · T15 · D20",
  144: "T20 · T20 · D12",
  143: "T20 · T17 · D16",
  142: "T20 · T14 · D20",
  141: "T20 · T19 · D12",
  140: "T20 · T20 · D10",
  139: "T19 · T14 · D20",
  138: "T20 · T18 · D12",
  137: "T20 · T19 · D10",
  136: "T20 · T20 · D8",
  135: "BULL · T15 · D20",
  134: "T20 · T14 · D16",
  133: "T20 · T19 · D8",
  132: "BULL · BULL · D16",
  131: "T20 · T13 · D16",
  130: "T20 · T20 · D5",
  129: "T19 · T16 · D12",
  128: "T18 · T14 · D16",
  127: "T20 · T17 · D8",
  126: "T19 · T19 · D6",
  125: "BULL · T20 · D10",
  124: "T20 · T16 · D8",
  123: "T19 · T16 · D9",
  122: "T18 · T18 · D7",
  121: "T20 · T11 · D14",
  120: "T20 · S20 · D20",
  119: "T19 · T12 · D13",
  118: "T20 · S18 · D20",
  117: "T20 · S17 · D20",
  116: "T20 · S16 · D20",
  115: "T20 · S15 · D20",
  114: "T20 · S14 · D20",
  113: "T20 · S13 · D20",
  112: "T20 · S12 · D20",
  111: "T20 · S19 · D16",
  110: "T20 · BULL",
  109: "T20 · S9 · D20",
  108: "T20 · S16 · D16",
  107: "T19 · BULL",
  106: "T20 · S14 · D16",
  105: "T20 · S13 · D16",
  104: "T18 · BULL",
  103: "T20 · S11 · D16",
  102: "T20 · S10 · D16",
  101: "T20 · S9 · D16",
  100: "T20 · D20",
  99: "T19 · S10 · D16",
  98: "T20 · D19",
  97: "T19 · D20",
  96: "T20 · D18",
  95: "T19 · D19",
  94: "T18 · D20",
  93: "T19 · D18",
  92: "T20 · D16",
  91: "T17 · D20",
  90: "T20 · D15",
  89: "T19 · D16",
  88: "T20 · D14",
  87: "T17 · D18",
  86: "T18 · D16",
  85: "T15 · D20",
  84: "T20 · D12",
  83: "T17 · D16",
  82: "BULL · D16",
  81: "T19 · D12",
  80: "T20 · D10",
  79: "T19 · D11",
  78: "T18 · D12",
  77: "T19 · D10",
  76: "T20 · D8",
  75: "T17 · D12",
  74: "T14 · D16",
  73: "T19 · D8",
  72: "T16 · D12",
  71: "T13 · D16",
  70: "T18 · D8",
  69: "T19 · D6",
  68: "T20 · D4",
  67: "T17 · D8",
  66: "T10 · D18",
  65: "S25 · D20",
  64: "T16 · D8",
  63: "T13 · D12",
  62: "T10 · D16",
  61: "T15 · D8",
  60: "S20 · D20",
  59: "S19 · D20",
  58: "S18 · D20",
  57: "S17 · D20",
  56: "S16 · D20",
  55: "S15 · D20",
  54: "S14 · D20",
  53: "S13 · D20",
  52: "S12 · D20",
  51: "S11 · D20",
  50: "BULL",
  49: "S9 · D20",
  48: "S16 · D16",
  47: "S15 · D16",
  46: "S14 · D16",
  45: "S13 · D16",
  44: "S12 · D16",
  43: "S11 · D16",
  42: "S10 · D16",
  41: "S9 · D16",
  40: "D20",
  39: "S7 · D16",
  38: "D19",
  37: "S5 · D16",
  36: "D18",
  35: "S3 · D16",
  34: "D17",
  33: "S1 · D16",
  32: "D16",
  31: "S15 · D8",
  30: "D15",
  29: "S13 · D8",
  28: "D14",
  27: "S11 · D8",
  26: "D13",
  25: "S9 · D8",
  24: "D12",
  23: "S7 · D8",
  22: "D11",
  21: "S5 · D8",
  20: "D10",
  19: "S3 · D8",
  18: "D9",
  17: "S1 · D8",
  16: "D8",
  15: "S7 · D4",
  14: "D7",
  13: "S5 · D4",
  12: "D6",
  11: "S3 · D4",
  10: "D5",
  9: "S1 · D4",
  8: "D4",
  7: "S3 · D2",
  6: "D3",
  5: "S1 · D2",
  4: "D2",
  3: "S1 · D1",
  2: "D1"
};

let config = {
  startScore: 170,
  totalRounds: 10, // 0 = Endlos
  dartLimit: 12,
  deductionMode: "instant", // "instant" | "turn"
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
  turnStartDarts: 0,
  turnStartPoints: 0,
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

function makeMissRaw() {
  return { name: "MISS", segmentNumber: 0, multiplier: 0, bed: "outside" };
}

function getTargetTurnDarts() {
  const remainingLegDarts = Math.max(0, config.dartLimit - state.turnStartDarts);
  return Math.min(3, remainingLegDarts);
}

function fillRemainingTurnWithMisses() {
  if (state.phase !== "playing" || state.awaitingLegTakeout || state.awaitingEndTakeout) return;
  if (state.currentTurnDarts.length === 0) return;

  const targetTurnDarts = getTargetTurnDarts();
  while (state.currentTurnDarts.length < targetTurnDarts) {
    processDart(makeMissRaw(), true, true);
  }
}

function finalizeTurnOnTakeout() {
  if (state.phase !== "playing" || state.awaitingLegTakeout || state.awaitingEndTakeout) return;

  const targetTurnDarts = getTargetTurnDarts();
  const actualThrowsInTurn = Math.min(targetTurnDarts, state.currentTurnDarts.length);

  if (state.turnBusted) {
    // Bei Bust zählen für das Dart-Limit alle Darts der Aufnahme (inkl. Auto-Fill bis 3 bzw. Limit)
    state.legDarts = Math.min(config.dartLimit, state.turnStartDarts + Math.max(actualThrowsInTurn, targetTurnDarts));
    state.remaining = state.turnStartRemaining;
    state.legPoints = state.turnStartPoints;

    if (state.legDarts >= config.dartLimit) {
      finishLeg(false);
    } else {
      state.waitingForTakeout = true;
      updateBoardBadge("takeout", true);
    }
    renderUI();
    return;
  }

  if (config.deductionMode === "turn") {
    const evalTurn = evaluateTurnDeduction();
    state.legDarts = Math.min(config.dartLimit, state.turnStartDarts + Math.min(evalTurn.countedDarts, targetTurnDarts));

    if (evalTurn.isBust) {
      state.turnBusted = true;
      state.remaining = state.turnStartRemaining;
      state.legPoints = state.turnStartPoints;
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
      fxAudio.bustAfterFx();

      if (state.legDarts >= config.dartLimit) {
        finishLeg(false);
      } else {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        setBanner("BUST nach Aufnahme! Rest bleibt stehen – bitte Pfeile ziehen.", "fail");
      }
      renderUI();
      return;
    }

    state.remaining = evalTurn.remaining;
    state.legPoints = state.turnStartPoints + evalTurn.turnScore;

    if (evalTurn.isCheckout) {
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(true);
      fxAudio.gameShotAfterFx();
      finishLeg(true);
      renderUI();
      return;
    }

    if (state.legDarts >= config.dartLimit) {
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
      fxAudio.turnAfterFx(evalTurn.turnScore, state.remaining);
      finishLeg(false);
      renderUI();
      return;
    }

    fxAudio.turnAfterFx(evalTurn.turnScore, state.remaining);
    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
    setBanner(
      `Aufnahme verrechnet (-${evalTurn.turnScore}) · Noch ${config.dartLimit - state.legDarts} Darts – bitte Pfeile ziehen.`,
      ""
    );
    renderUI();
    return;
  }

  // Im Sofort-Modus wurde der geworfene Dart schon auf legDarts addiert;
  // beim vorzeitigen Takeout auf das volle Aufnahme-Limit (max. 3) auffüllen.
  const paddedDarts = Math.min(config.dartLimit, state.turnStartDarts + targetTurnDarts);
  if (state.legDarts < paddedDarts) {
    state.legDarts = paddedDarts;
  }

  if (state.legDarts >= config.dartLimit) {
    if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
    const turnScore = state.turnStartRemaining - state.remaining;
    fxAudio.turnAfterFx(turnScore, state.remaining);
    finishLeg(false);
  } else {
    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
  }
  renderUI();
}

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
    state.currentTurnDarts.length < 3
  ) {
    if (!state.turnBusted && throws.length > state.lastBoardThrowsCount) {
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

    // Vorzeitiges Takeout (auch nach Bust!) -> Rest als MISS auffüllen & Aufnahme sauber abschließen
    if (
      status.startsWith("takeout") &&
      state.currentTurnDarts.length > 0 &&
      state.currentTurnDarts.length < getTargetTurnDarts()
    ) {
      fillRemainingTurnWithMisses();
      finalizeTurnOnTakeout();
      return;
    }

    // Bust mitten in der Aufnahme: falls Board bereits in Takeout ist, sofort abschließen
    if (state.turnBusted && status.startsWith("takeout")) {
      finalizeTurnOnTakeout();
      return;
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
      state.turnStartDarts = state.legDarts;
      state.turnStartPoints = state.legPoints;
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
    turnStartDarts: state.turnStartDarts,
    turnStartPoints: state.turnStartPoints,
    legPoints: state.legPoints,
    legDarts: state.legDarts,
    currentTurnDarts: state.currentTurnDarts,
    turnBusted: state.turnBusted,
    lastBoardThrowsCount: state.lastBoardThrowsCount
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
  state.turnStartDarts = prev.turnStartDarts;
  state.turnStartPoints = prev.turnStartPoints;
  state.legPoints = prev.legPoints;
  state.legDarts = prev.legDarts;
  state.currentTurnDarts = prev.currentTurnDarts;
  state.turnBusted = prev.turnBusted;
  state.lastBoardThrowsCount = prev.lastBoardThrowsCount ?? Math.max(0, state.lastBoardThrowsCount - 1);
  state.waitingForTakeout = false;

  updateBoardBadge("ready", false);
  setBanner("Letzter Dart rückgängig gemacht.", "");
  renderUI();
}

function startPressureSession(startScore, totalRounds, dartLimit, deductionMode = "instant") {
  fxAudio.unlock();
  fxAudio.resetQueue();

  config.startScore = Number(startScore) || 170;
  config.totalRounds = Number(totalRounds) || 0;
  config.dartLimit = Number(dartLimit) || 12;
  config.deductionMode = deductionMode === "turn" ? "turn" : "instant";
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
  state.turnStartDarts = 0;
  state.turnStartPoints = 0;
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

function evaluateTurnDeduction() {
  let simRem = state.turnStartRemaining;
  let simPoints = 0;
  let bustIdx = -1;
  let checkoutIdx = -1;

  for (let i = 0; i < state.currentTurnDarts.length; i++) {
    const d = state.currentTurnDarts[i];
    const nextRem = simRem - d.points;
    if (nextRem < 0 || nextRem === 1 || (nextRem === 0 && !d.isDouble)) {
      bustIdx = i;
      break;
    }
    simRem = nextRem;
    simPoints += d.points;
    if (nextRem === 0 && d.isDouble) {
      checkoutIdx = i;
      break;
    }
  }

  state.currentTurnDarts.forEach((d, idx) => {
    d.bust = bustIdx !== -1 && idx >= bustIdx;
  });

  if (bustIdx !== -1) {
    return {
      isBust: true,
      isCheckout: false,
      remaining: state.turnStartRemaining,
      turnScore: 0,
      countedDarts: state.currentTurnDarts.length
    };
  }

  if (checkoutIdx !== -1) {
    return {
      isBust: false,
      isCheckout: true,
      remaining: 0,
      turnScore: simPoints,
      countedDarts: checkoutIdx + 1
    };
  }

  return {
    isBust: false,
    isCheckout: false,
    remaining: simRem,
    turnScore: simPoints,
    countedDarts: state.currentTurnDarts.length
  };
}

function processDart(raw, skipSnapshot = false, isAutoFillMiss = false) {
  if (!skipSnapshot) pushUndoSnapshot();

  const d = parseDart(raw);
  state.currentTurnDarts.push({ ...d, bust: false });

  if (!state.isReplayingCorrection && !isAutoFillMiss) {
    fxAudio.dartThenFx(d.name);
  }

  if (config.deductionMode === "turn") {
    const evalTurn = evaluateTurnDeduction();
    const targetTurnDarts = getTargetTurnDarts();
    const turnComplete =
      state.currentTurnDarts.length >= targetTurnDarts ||
      evalTurn.isCheckout ||
      evalTurn.isBust;

    if (!turnComplete) {
      setBanner(
        `${d.name} erfasst · Abzug nach der Aufnahme (${state.currentTurnDarts.length}/${targetTurnDarts} Darts).`,
        ""
      );
      renderUI();
      return;
    }

    if (evalTurn.isBust) {
      state.turnBusted = true;
      state.remaining = state.turnStartRemaining;
      state.legPoints = state.turnStartPoints;
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
      if (!state.isReplayingCorrection) fxAudio.bustAfterFx();

      // Bei Bust im 2. Dart auf Takeout warten (damit Auto-Fill/Ziehen die Aufnahme sauber abschließt)
      if (state.currentTurnDarts.length < targetTurnDarts) {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        setBanner("BUST! Bitte Pfeile ziehen – restliche Darts der Aufnahme werden gewertet.", "fail");
        renderUI();
        return;
      }

      state.legDarts = Math.min(config.dartLimit, state.turnStartDarts + evalTurn.countedDarts);
      if (state.legDarts >= config.dartLimit) {
        finishLeg(false);
      } else {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        setBanner("BUST nach Aufnahme! Rest bleibt stehen – bitte Pfeile ziehen.", "fail");
      }
      renderUI();
      return;
    }

    const counted = Math.min(evalTurn.countedDarts, targetTurnDarts);
    state.legDarts = Math.min(config.dartLimit, state.turnStartDarts + counted);
    state.remaining = evalTurn.remaining;
    state.legPoints = state.turnStartPoints + evalTurn.turnScore;

    if (evalTurn.isCheckout) {
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(true);
      if (!state.isReplayingCorrection) fxAudio.gameShotAfterFx();
      finishLeg(true);
      renderUI();
      return;
    }

    if (state.legDarts >= config.dartLimit) {
      if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
      if (!state.isReplayingCorrection) fxAudio.turnAfterFx(evalTurn.turnScore, state.remaining);
      finishLeg(false);
      renderUI();
      return;
    }

    if (!state.isReplayingCorrection) fxAudio.turnAfterFx(evalTurn.turnScore, state.remaining);
    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
    setBanner(
      `Aufnahme verrechnet (-${evalTurn.turnScore}) · Noch ${config.dartLimit - state.legDarts} Darts – bitte Pfeile ziehen.`,
      ""
    );
    renderUI();
    return;
  }

  // Sofort-Abzug (Dart für Dart)
  const remBefore = state.remaining;
  const nextRem = remBefore - d.points;
  const isBust = nextRem < 0 || nextRem === 1 || (nextRem === 0 && !d.isDouble);
  const isCheckout = nextRem === 0 && d.isDouble;

  state.currentTurnDarts[state.currentTurnDarts.length - 1].bust = isBust;
  state.legDarts = Math.min(config.dartLimit, state.legDarts + 1);

  if (isBust) {
    state.turnBusted = true;
    state.remaining = state.turnStartRemaining;
    state.legPoints = state.turnStartPoints;
    if (typeof triggerPressureFlash === "function") triggerPressureFlash(false);
    if (!state.isReplayingCorrection) fxAudio.bustAfterFx();

    const targetTurnDarts = getTargetTurnDarts();
    if (state.currentTurnDarts.length < targetTurnDarts) {
      state.waitingForTakeout = true;
      updateBoardBadge("takeout", true);
      setBanner("BUST! Bitte Pfeile ziehen – restliche Darts der Aufnahme werden gewertet.", "fail");
      renderUI();
      return;
    }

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

  state.legDarts = state.turnStartDarts;
  state.legPoints = state.turnStartPoints;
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
  if (rem <= 0) return "FINISH";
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
