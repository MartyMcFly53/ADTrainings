"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const START_POINTS_OPTIONS = [121, 170, 201, 301, 501, 701, 901, 1001, 1301, 1501, 1801, 2001];
const BOT_AVERAGES = [30, 40, 50, 60, 70, 80, 90, 100];

const CHECKOUT_GUIDE = {
    170: "T20 T20 Bull", 167: "T20 T19 Bull", 164: "T20 T18 Bull", 161: "T20 T17 Bull",
    160: "T20 T20 D20", 158: "T20 T20 D19", 157: "T20 T19 D20", 156: "T20 T20 D18",
    155: "T20 T19 D19", 154: "T20 T18 D20", 153: "T20 T19 D18", 152: "T20 T20 D16",
    151: "T20 T17 D20", 150: "T20 T18 D18", 149: "T20 T19 D16", 148: "T20 T16 D20",
    147: "T20 T17 D18", 146: "T20 T18 D16", 145: "T20 T15 D20", 144: "T20 T20 D12",
    143: "T20 T17 D16", 142: "T20 T14 D20", 141: "T20 T19 D12", 140: "T20 T20 D10",
    136: "T20 T20 D8", 132: "Bull Bull D16", 130: "T20 T20 D5", 121: "T20 T11 D14",
    120: "T20 20 D20", 116: "T20 16 D20", 110: "T20 10 D20", 107: "T19 10 D20",
    104: "T18 10 D20", 101: "T20 1 D20", 100: "T20 D20", 96: "T20 D18",
    92: "T20 D16", 90: "T18 D18", 86: "T18 D16", 85: "T15 D20", 84: "T20 D12",
    82: "Bull D16", 81: "T19 D12", 80: "T20 D10", 76: "T20 D8", 72: "T16 D12",
    70: "T18 D8", 68: "T20 D4", 65: "25 D20", 64: "T16 D8", 61: "25 D18",
    60: "20 D20", 56: "16 D20", 52: "12 D20", 50: "Bull", 48: "16 D16",
    44: "12 D16", 40: "D20", 36: "D18", 32: "D16", 24: "D12", 20: "D10",
    16: "D8", 12: "D6", 10: "D5", 8: "D4", 6: "D3", 4: "D2", 2: "D1"
};

let config = {
    startPoints: 501,
    inOutMode: "double_out", // "single", "double_in", "double_out", "double_in_out"
    matchMode: "off",        // "off", "legs", "sets"
    targetLegs: 3,
    targetSets: 2,
    legsPerSet: 3,
    maxRounds: 0,
    bullOff: "off",          // "off", "wdf", "pdc"
    opponentType: "bot",     // "solo", "bot", "ghost"
    botAvg: 50
};

let ghostProfile = null;
let hideAvgDuringGame = false;
let userUndoStack = []; // Snapshots vor jedem eigenen Wurf für "Zurück zum letzten Wurf"

let state = {
    phase: "setup",
    bullStep: "user_throw",
    userBullScore: null,
    botBullScore: null,

    waitingForTakeout: false,
    manualAdvanceReady: false, // Aktiv nach "Zurück zum letzten Wurf" -> "Weiter"-Button erscheint
    awaitingEndTakeout: false,
    pendingEndSummary: null,
    lastBoardThrowsCount: 0,

    activePlayer: "user",
    legStarter: "user",
    roundNumber: 1,

    userSets: 0,
    botSets: 0,
    userLegs: 0,
    botLegs: 0,

    userRemaining: 501,
    botRemaining: 501,
    userOpened: true,
    botOpened: true,

    turnStartRemaining: 501,
    turnStartOpened: true,
    currentTurnDarts: [],
    turnBusted: false,

    // Chalkboard für aktuelles Leg
    chalkboardEntries: [], // { who: 'user'|'bot', dartsText: string, pointsText: string, remainingAfter: number }

    // Leg-spezifische Metriken für präzise 501-Statistik (10/100/1000 Legs)
    userLegPoints: 0,
    userLegDarts: 0,
    userFirst9Points: 0,
    userFirst9Darts: 0,
    userLegDoubleAttempts: 0,
    userLegCheckoutValue: 0,
    userLeg180s: 0,
    userLeg140Plus: 0,
    userLeg100Plus: 0,

    // Gesamt-Match-Statistiken
    userTotalPoints: 0,
    userTotalDarts: 0,
    userTotalDoubleAttempts: 0,
    userTotalCheckoutsHit: 0,
    userLastTurnText: "-",
    userBestCheck: 0,
    userCount180: 0,
    userCount140Plus: 0,
    userCount100Plus: 0,

    botTotalPoints: 0,
    botTotalDarts: 0,
    botLegDarts: 0,
    botLastTurnText: "-",
    botLastDartsLabels: ["-", "-", "-"]
};

let corrState = { index: null, num: 20 };

ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

/* ---------- WebSocket mit sofortiger Erfassung des 3. Darts ---------- */
ws.onmessage = (msg) => {
    const event = JSON.parse(msg.data);
    if (!event.data || event.type !== "state") return;

    const data = event.data;
    const throws = data.throws || [];
    const status = data.status;

    if (state.phase === "setup" || state.phase === "finished") {
        updateBoardBadge(status, false);
        return;
    }

    // 1. Reguläre Aufnahme des Spielers: Neue Würfe sofort verarbeiten,
    //    auch wenn Autodarts beim 3. Dart direkt im selben Event in "takeout" wechselt.
    if (
        state.phase === "playing" &&
        state.activePlayer === "user" &&
        !state.waitingForTakeout &&
        !state.awaitingEndTakeout &&
        !state.turnBusted &&
        state.currentTurnDarts.length < 3
    ) {
        if (throws.length > state.lastBoardThrowsCount) {
            while (
                state.lastBoardThrowsCount < throws.length &&
                state.currentTurnDarts.length < 3 &&
                !state.turnBusted
            ) {
                const dart = throws[state.lastBoardThrowsCount];
                state.lastBoardThrowsCount++;
                processUserDart(dart);
            }
            if (state.waitingForTakeout || state.awaitingEndTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    // 2. Warten auf Pfeileziehen (Takeout-Sperre)
    if (state.waitingForTakeout || state.awaitingEndTakeout) {
        updateBoardBadge("takeout", true);

        if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.manualAdvanceReady = false;
            state.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);

            if (state.awaitingEndTakeout) {
                state.awaitingEndTakeout = false;
                state.phase = "finished";
                showEndMatchModal(state.pendingEndSummary);
                return;
            }

            if (state.phase === "bull_off" && state.bullStep === "wdf_takeout") {
                resolveBotBullOff();
                return;
            }

            if (state.phase === "playing" && state.activePlayer === "user") {
                closeCorrection();
                if (config.opponentType === "solo") {
                    continueSoloNextTurn();
                } else {
                    switchToBotTurn();
                }
            }
        }
        return;
    }

    updateBoardBadge(status, false);

    // 3. Bull-Off Wurf des Spielers
    if (state.phase === "bull_off" && state.bullStep === "user_throw") {
        if (throws.length > state.lastBoardThrowsCount) {
            state.lastBoardThrowsCount = throws.length;
            processUserBullDart(throws[throws.length - 1]);
        }
    }
};

function updateBoardBadge(status, waiting) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (state.awaitingEndTakeout) {
        badge.textContent = "Beendet – Bitte Pfeile ziehen";
        badge.className = "status-takeout";
    } else if (state.manualAdvanceReady) {
        badge.textContent = "Korrigiert – Weiter klicken";
        badge.className = "status-ready";
    } else if (waiting || status === "takeout") {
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

/* ---------- AVG während dem Spiel ein-/ausblenden ---------- */
function toggleHideAvg() {
    hideAvgDuringGame = !hideAvgDuringGame;
    const btn = document.getElementById("toggleAvgBtn");
    if (btn) {
        btn.textContent = hideAvgDuringGame ? "AVG einblenden" : "AVG ausblenden";
        btn.classList.toggle("active-toggle", hideAvgDuringGame);
    }
    updateBotHeaderLabel();
    updateScoreboardUI();
}

function updateBotHeaderLabel() {
    const el = document.getElementById("botDisplayName");
    if (!el) return;
    if (hideAvgDuringGame) {
        el.textContent = config.opponentType === "ghost" ? "GHOST" : "BOT";
    } else {
        el.textContent = config.opponentType === "ghost"
            ? `GHOST (${config.botAvg} AVG)`
            : `BOT (${config.botAvg} AVG)`;
    }
}

/* ---------- Snapshot-System für "Zurück zum letzten Wurf" ---------- */
function pushUserUndoSnapshot() {
    const snapshot = JSON.parse(JSON.stringify(state));
    // Flüchtige Takeout-/End-Flags bereinigen
    snapshot.waitingForTakeout = false;
    snapshot.awaitingEndTakeout = false;
    snapshot.pendingEndSummary = null;
    userUndoStack.push(snapshot);
    if (userUndoStack.length > 40) userUndoStack.shift();
}

function undoLastUserThrow() {
    if (userUndoStack.length === 0 || state.phase !== "playing") return;

    const prev = userUndoStack.pop();
    const keepBoardThrowsCount = state.lastBoardThrowsCount;

    state = prev;
    state.phase = "playing";
    state.activePlayer = "user";
    state.waitingForTakeout = false;
    state.awaitingEndTakeout = false;
    state.pendingEndSummary = null;
    // Da die Pfeile bereits gezogen wurden (z. B. nach Rundenende oder Bot-Zug),
    // aktivieren wir den "Weiter"-Button und setzen den Board-Zähler sauber.
    state.manualAdvanceReady = true;
    state.lastBoardThrowsCount = keepBoardThrowsCount;

    closeCorrection();
    updateBoardBadge("ready", false);
    updateMatchHeaderInfo();
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent =
        "Letzter Wurf zurückgesetzt – korrigieren, neu werfen oder unten auf „Weiter“ klicken.";
}

function confirmManualTurnAdvance() {
    if (state.phase !== "playing" || state.activePlayer !== "user") return;

    // Falls der Spieler nach dem Zurücksetzen weniger als 3 Darts drin hat (z. B. ein Dart wurde zurückgenommen),
    // wird die bisherige Aufnahme als abgeschlossen verbucht und an den Bot / nächste Runde übergeben.
    if (!state.turnBusted && state.currentTurnDarts.length > 0 && state.currentTurnDarts.length < 3) {
        const turnScored = state.turnStartRemaining - state.userRemaining;
        const dartsInTurn = state.currentTurnDarts.length;
        const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;

        applyTurnStatsToUser(turnScored, dartsInTurn, doubleAttemptsInTurn, false);
        state.userLastTurnText = String(turnScored);
        addChalkboardEntry("user", state.currentTurnDarts.map(d => d.rawName).join(" • "), String(turnScored), state.userRemaining);
    } else if (state.currentTurnDarts.length === 0) {
        // 0 Punkte Aufnahme (3x Miss / übersprungen)
        applyTurnStatsToUser(0, 3, 0, false);
        state.userLastTurnText = "0";
        addChalkboardEntry("user", "MISS • MISS • MISS", "0", state.userRemaining);
    }

    state.waitingForTakeout = false;
    state.manualAdvanceReady = false;
    state.lastBoardThrowsCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);

    if (config.opponentType === "solo") {
        continueSoloNextTurn();
    } else {
        switchToBotTurn();
    }
}

/* ---------- Setup-UI aufbauen ---------- */
function initSetupUI() {
    const pGrid = document.getElementById("pointsGrid");
    START_POINTS_OPTIONS.forEach(pts => {
        const div = document.createElement("div");
        div.className = "choice-tile" + (pts === config.startPoints ? " selected" : "");
        div.textContent = pts;
        div.onclick = () => {
            config.startPoints = pts;
            pGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            div.classList.add("selected");
        };
        pGrid.appendChild(div);
    });

    const legHistory = JSON.parse(localStorage.getItem("x01LegHistory") || "[]");
    if (legHistory.length > 0) {
        const totalPts = legHistory.reduce((s, l) => s + (l.userPoints || 0), 0);
        const totalDarts = legHistory.reduce((s, l) => s + (l.userDarts || 0), 0);
        const avg = totalDarts > 0 ? Number(((totalPts / totalDarts) * 3).toFixed(1)) : 0;
        if (avg > 0) {
            ghostProfile = { avg, legsCount: legHistory.length };
        }
    }

    const bGrid = document.getElementById("botGrid");

    const soloTile = document.createElement("div");
    soloTile.className = "choice-tile solo-tile";
    soloTile.innerHTML = `<div>SOLO (OHNE BOT)</div><div style="font-size:11px; opacity:0.85;">Alleine herunterspielen</div>`;
    soloTile.onclick = () => {
        config.opponentType = "solo";
        bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
        soloTile.classList.add("selected");
        document.getElementById("bullOffSection").style.display = "none";
    };
    bGrid.appendChild(soloTile);

    BOT_AVERAGES.forEach(avg => {
        const div = document.createElement("div");
        div.className = "choice-tile" + (config.opponentType === "bot" && avg === config.botAvg ? " selected" : "");
        div.innerHTML = `<div>BOT ${avg}</div><div style="font-size:11px;color:var(--cream-dim);">~${avg} Avg</div>`;
        div.onclick = () => {
            config.opponentType = "bot";
            config.botAvg = avg;
            bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            div.classList.add("selected");
            document.getElementById("bullOffSection").style.display = "block";
        };
        bGrid.appendChild(div);
    });

    const ghostTile = document.createElement("div");
    ghostTile.className = "choice-tile ghost-tile" + (!ghostProfile ? " disabled" : "");
    ghostTile.innerHTML = ghostProfile
        ? `<div>GHOST-BOT (DU SELBST)</div><div style="font-size:11px;">Dein echter Avg: ${ghostProfile.avg} (${ghostProfile.legsCount} Legs)</div>`
        : `<div>GHOST-BOT (GESPERRT)</div><div style="font-size:11px;">Spiele erst ein X01-Leg für deinen echten Avg</div>`;

    if (ghostProfile) {
        ghostTile.onclick = () => {
            config.opponentType = "ghost";
            config.botAvg = ghostProfile.avg;
            bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            ghostTile.classList.add("selected");
            document.getElementById("bullOffSection").style.display = "block";
        };
    }
    bGrid.appendChild(ghostTile);
}

function selectInOut(mode, el) {
    config.inOutMode = mode;
    el.parentElement.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
}

function selectMatchMode(mode, el) {
    config.matchMode = mode;
    el.parentElement.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");

    document.getElementById("legsTargetWrap").style.display = mode === "legs" ? "flex" : "none";
    document.getElementById("setsTargetWrap").style.display = mode === "sets" ? "flex" : "none";
    document.getElementById("legsPerSetWrap").style.display = mode === "sets" ? "flex" : "none";
}

function selectBullOff(mode, el) {
    config.bullOff = mode;
    el.parentElement.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
}

/* ---------- Match starten ---------- */
function startX01Match() {
    config.targetLegs = Math.max(1, parseInt(document.getElementById("targetLegsInput").value, 10) || 3);
    config.targetSets = Math.max(1, parseInt(document.getElementById("targetSetsInput").value, 10) || 2);
    config.legsPerSet = Math.max(1, parseInt(document.getElementById("legsPerSetInput").value, 10) || 3);
    config.maxRounds = Math.max(0, parseInt(document.getElementById("maxRoundsInput").value, 10) || 0);

    const isSolo = config.opponentType === "solo";
    const gridEl = document.getElementById("scoreboardGrid");
    const botPanel = document.getElementById("panelBot");

if (isSolo) {
        gridEl.classList.add("solo-mode");
        botPanel.style.display = "none";
        document.getElementById("chalkboardGrid").classList.add("solo-mode");
        document.getElementById("chalkColBot").style.display = "none";
    } else {
        gridEl.classList.remove("solo-mode");
        botPanel.style.display = "block";
        document.getElementById("chalkboardGrid").classList.remove("solo-mode");
        document.getElementById("chalkColBot").style.display = "block";
        updateBotHeaderLabel();
        document.getElementById("bullBotName").textContent = config.opponentType === "ghost"
            ? `GHOST (${config.botAvg} AVG)`
            : `BOT (${config.botAvg} AVG)`;
    }

    userUndoStack = [];
    state.userSets = 0;
    state.botSets = 0;
    state.userLegs = 0;
    state.botLegs = 0;
    state.userTotalPoints = 0;
    state.userTotalDarts = 0;
    state.userTotalDoubleAttempts = 0;
    state.userTotalCheckoutsHit = 0;
    state.userBestCheck = 0;
    state.userCount180 = 0;
    state.userCount140Plus = 0;
    state.userCount100Plus = 0;
    state.botTotalPoints = 0;
    state.botTotalDarts = 0;
    state.lastBoardThrowsCount = 0;

    document.getElementById("setupScreen").style.display = "none";

    if (!isSolo && config.bullOff !== "off") {
        startBullOffPhase();
    } else {
        state.legStarter = "user";
        beginNewLeg("user");
    }
}

/* ---------- Bull-Off (WDF / PDC) ---------- */
function startBullOffPhase() {
    state.phase = "bull_off";
    state.bullStep = "user_throw";
    state.userBullScore = null;
    state.botBullScore = null;
    state.waitingForTakeout = false;

    document.getElementById("bullOffScreen").style.display = "block";
    document.getElementById("bullOffModeTitle").textContent = `BULL-OFF (${config.bullOff.toUpperCase()})`;
    document.getElementById("bullUserResult").textContent = "-";
    document.getElementById("bullBotResult").textContent = "-";
    document.getElementById("bullOffOutcome").textContent = "";
    document.getElementById("bullOffInstruction").textContent = "Wirf 1 Dart auf das Bullseye!";
}

function processUserBullDart(dart) {
    const { num, mult, rawName } = parseDartData(dart);
    let score = 0;
    let label = rawName;

    if (num === 25 && mult === 2) { score = 50; label = "BULLSEYE (50)"; }
    else if (num === 25) { score = 25; label = "SINGLE BULL (25)"; }
    else if (mult === 1) { score = 10; label = `${rawName} (Single)`; }
    else { score = 5; label = rawName; }

    state.userBullScore = score;
    document.getElementById("bullUserResult").textContent = label;

    if (config.bullOff === "wdf") {
        state.bullStep = "wdf_takeout";
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("bullOffInstruction").textContent = "WDF-Regel: Bitte deinen Pfeil ziehen, danach wirft der Bot!";
    } else {
        resolveBotBullOff();
    }
}

function resolveBotBullOff() {
    state.bullStep = "bot_throw";
    const skill = Math.min(1, Math.max(0.1, config.botAvg / 100));
    const r = Math.random();
    let botScore = 10;
    let botLabel = "Single-Segment";

    if (r < skill * 0.24) {
        botScore = 50;
        botLabel = "BULLSEYE (50)";
    } else if (r < skill * 0.62) {
        botScore = 25;
        botLabel = "SINGLE BULL (25)";
    }

    state.botBullScore = botScore;
    document.getElementById("bullBotResult").textContent = botLabel;

    if (state.userBullScore === state.botBullScore) {
        document.getElementById("bullOffOutcome").textContent = "Gleichstand! Nochmal ausbullen (Pfeile ziehen & neu werfen)...";
        setTimeout(() => {
            state.bullStep = "user_throw";
            state.waitingForTakeout = true;
            document.getElementById("bullUserResult").textContent = "-";
            document.getElementById("bullBotResult").textContent = "-";
            document.getElementById("bullOffInstruction").textContent = "Stechen: Wirf erneut 1 Dart auf Bull!";
        }, 1600);
        return;
    }

    const userWon = state.userBullScore > state.botBullScore;
    state.legStarter = userWon ? "user" : "bot";
    document.getElementById("bullOffOutcome").textContent = userWon
        ? "Du gewinnst das Ausbullen und wirfst an!"
        : "Der Bot gewinnt das Ausbullen und beginnt!";

    setTimeout(() => {
        document.getElementById("bullOffScreen").style.display = "none";
        beginNewLeg(state.legStarter, config.bullOff === "pdc");
    }, 1800);
}

/* ---------- Neues Leg starten ---------- */
function beginNewLeg(starter, requireInitialTakeout = false) {
    userUndoStack = []; // Undo gilt sauber innerhalb des aktuellen Legs
    state.phase = "playing";
    state.activePlayer = config.opponentType === "solo" ? "user" : starter;
    state.roundNumber = 1;
    state.manualAdvanceReady = false;

    const needsDoubleIn = config.inOutMode === "double_in" || config.inOutMode === "double_in_out";
    state.userRemaining = config.startPoints;
    state.botRemaining = config.startPoints;
    state.userOpened = !needsDoubleIn;
    state.botOpened = !needsDoubleIn;

    state.userLegPoints = 0;
    state.userLegDarts = 0;
    state.userFirst9Points = 0;
    state.userFirst9Darts = 0;
    state.userLegDoubleAttempts = 0;
    state.userLegCheckoutValue = 0;
    state.userLeg180s = 0;
    state.userLeg140Plus = 0;
    state.userLeg100Plus = 0;

    state.botLegDarts = 0;
    state.botLastDartsLabels = ["-", "-", "-"];
    state.chalkboardEntries = [];
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.turnStartRemaining = config.startPoints;
    state.turnStartOpened = state.userOpened;

    document.getElementById("matchInterface").style.display = "block";
    updateMatchHeaderInfo();
    updateScoreboardUI();

    if (state.activePlayer === "bot") {
        document.getElementById("turnStatusMessage").textContent = "Bot hat Anwurf...";
        setTimeout(() => executeBotTurn(), 900);
    } else if (requireInitialTakeout) {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "Bitte Pfeile ziehen – dann startet das nächste Leg!";
    } else {
        state.waitingForTakeout = false;
        document.getElementById("turnStatusMessage").textContent = "Dein Zug – wirf deine 3 Darts";
    }
}

/* ---------- Solo-Modus: Nächste Aufnahme ---------- */
function continueSoloNextTurn() {
    state.roundNumber++;
    if (checkMaxRoundsReached()) return;

    state.activePlayer = "user";
    state.turnStartRemaining = state.userRemaining;
    state.turnStartOpened = state.userOpened;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.manualAdvanceReady = false;
    state.lastBoardThrowsCount = 0;
    updateMatchHeaderInfo();
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Nächste Aufnahme – wirf deine 3 Darts";
}

function isCheckoutAttemptBeforeDart(remBefore, openedBefore) {
    if (!openedBefore) return false;
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";
    if (!needsDoubleOut) return remBefore <= 60;
    return remBefore === 50 || (remBefore >= 2 && remBefore <= 40 && remBefore % 2 === 0);
}

/* ---------- Spieler-Wurfverarbeitung ---------- */
function processUserDart(dart, skipSnapshot = false) {
    if (!skipSnapshot) {
        pushUserUndoSnapshot();
    }

    const parsed = parseDartData(dart);
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";
    const remBefore = state.userRemaining;
    const openedBefore = state.userOpened;

    const wasDoubleAttempt = isCheckoutAttemptBeforeDart(remBefore, openedBefore);

    let openedNow = openedBefore;
    let countedPoints = 0;
    let validIn = true;

    if (!openedNow) {
        if (parsed.mult === 2) {
            openedNow = true;
            countedPoints = parsed.points;
        } else {
            validIn = false;
            countedPoints = 0;
        }
    } else {
        countedPoints = parsed.points;
    }

    const tentativeRemaining = remBefore - countedPoints;
    let isBust = false;
    let isLegCheckout = false;

    if (tentativeRemaining < 0) {
        isBust = true;
    } else if (needsDoubleOut && tentativeRemaining === 1) {
        isBust = true;
    } else if (tentativeRemaining === 0) {
        if (needsDoubleOut && parsed.mult !== 2) {
            isBust = true;
        } else {
            isLegCheckout = true;
        }
    }

    state.currentTurnDarts.push({
        rawName: parsed.rawName,
        num: parsed.num,
        mult: parsed.mult,
        points: countedPoints,
        validIn,
        bust: isBust,
        wasDoubleAttempt
    });

    if (isBust) {
        const dartsUsed = state.currentTurnDarts.length;
        const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;

        state.turnBusted = true;
        state.userRemaining = state.turnStartRemaining;
        state.userOpened = state.turnStartOpened;

        if (state.userLegDarts < 9) {
            state.userFirst9Darts += Math.min(dartsUsed, 9 - state.userLegDarts);
        }

        state.userLegDarts += dartsUsed;
        state.userTotalDarts += dartsUsed;
        state.userLegDoubleAttempts += doubleAttemptsInTurn;
        state.userTotalDoubleAttempts += doubleAttemptsInTurn;
        state.userLastTurnText = "BUST";

        addChalkboardEntry(
            "user",
            state.currentTurnDarts.map(d => d.rawName).join(" • "),
            "BUST",
            state.userRemaining
        );

        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "BUST! Punkte zurückgesetzt – bitte Pfeile ziehen (oder Zurück)";
        updateScoreboardUI();
        return;
    }

    state.userOpened = openedNow;
    state.userRemaining = tentativeRemaining;
    updateScoreboardUI();

    if (isLegCheckout) {
        const dartsInTurn = state.currentTurnDarts.length;
        const turnScored = state.turnStartRemaining - state.userRemaining;
        const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;

        applyTurnStatsToUser(turnScored, dartsInTurn, doubleAttemptsInTurn, true);
        state.userLastTurnText = `${turnScored} (Check)`;
        state.userLegCheckoutValue = turnScored;
        if (turnScored > state.userBestCheck) state.userBestCheck = turnScored;

        addChalkboardEntry(
            "user",
            state.currentTurnDarts.map(d => d.rawName).join(" • "),
            `${turnScored} ✓`,
            0
        );

        handleLegWon("user");
        return;
    }

    if (state.currentTurnDarts.length === 3) {
        const turnScored = state.turnStartRemaining - state.userRemaining;
        const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;

        applyTurnStatsToUser(turnScored, 3, doubleAttemptsInTurn, false);
        state.userLastTurnText = String(turnScored);

        addChalkboardEntry(
            "user",
            state.currentTurnDarts.map(d => d.rawName).join(" • "),
            String(turnScored),
            state.userRemaining
        );

        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent =
            `Aufnahme: ${turnScored} Pkt. – Pfeile ziehen (oder anklicken / Zurück)`;
        updateScoreboardUI();
    }
}

function applyTurnStatsToUser(turnScored, dartsInTurn, doubleAttemptsInTurn, checkedOut) {
    if (state.userLegDarts < 9) {
        const remainingFirst9Slots = 9 - state.userLegDarts;
        if (dartsInTurn <= remainingFirst9Slots) {
            state.userFirst9Points += turnScored;
            state.userFirst9Darts += dartsInTurn;
        } else {
            const firstPartPts = state.currentTurnDarts.slice(0, remainingFirst9Slots).reduce((s, d) => s + d.points, 0);
            state.userFirst9Points += firstPartPts;
            state.userFirst9Darts += remainingFirst9Slots;
        }
    }

    state.userLegPoints += turnScored;
    state.userLegDarts += dartsInTurn;
    state.userTotalPoints += turnScored;
    state.userTotalDarts += dartsInTurn;

    state.userLegDoubleAttempts += doubleAttemptsInTurn;
    state.userTotalDoubleAttempts += doubleAttemptsInTurn;
    if (checkedOut) state.userTotalCheckoutsHit++;

    if (turnScored === 180) {
        state.userLeg180s++;
        state.userCount180++;
    } else if (turnScored >= 140) {
        state.userLeg140Plus++;
        state.userCount140Plus++;
        state.userLeg100Plus++;
        state.userCount100Plus++;
    } else if (turnScored >= 100) {
        state.userLeg100Plus++;
        state.userCount100Plus++;
    }
}

/* ---------- Chalkboard-Eintrag hinzufügen ---------- */
function addChalkboardEntry(who, dartsText, pointsText, remainingAfter) {
    state.chalkboardEntries.unshift({
        who,
        dartsText,
        pointsText,
        remainingAfter
    });
    if (state.chalkboardEntries.length > 30) state.chalkboardEntries.pop();
}

/* ---------- Pfeilkorrektur ---------- */
function openCorrection(idx) {
    if (state.activePlayer !== "user" || idx >= state.currentTurnDarts.length) return;
    corrState.index = idx;
    corrState.num = state.currentTurnDarts[idx].num || 20;

    document.getElementById("corrModalTitle").textContent = `PFEIL ${idx + 1} KORRIGIEREN`;
    const numGrid = document.getElementById("corrNumGrid");
    numGrid.innerHTML = "";

    for (let i = 1; i <= 20; i++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "corr-num-btn" + (corrState.num === i ? " selected" : "");
        btn.textContent = i;
        btn.onclick = () => {
            corrState.num = i;
            numGrid.querySelectorAll(".corr-num-btn").forEach(b => b.classList.remove("selected"));
            btn.classList.add("selected");
        };
        numGrid.appendChild(btn);
    }

    const bullBtn = document.createElement("button");
    bullBtn.type = "button";
    bullBtn.className = "corr-num-btn" + (corrState.num === 25 ? " selected" : "");
    bullBtn.textContent = "BULL";
    bullBtn.onclick = () => {
        corrState.num = 25;
        numGrid.querySelectorAll(".corr-num-btn").forEach(b => b.classList.remove("selected"));
        bullBtn.classList.add("selected");
    };
    numGrid.appendChild(bullBtn);

    document.getElementById("corrMultRow").innerHTML = `
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyUserDartCorrection(1)">SINGLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-green-bright);" onclick="applyUserDartCorrection(2)">DOUBLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyUserDartCorrection(3)">TRIPLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-red);" onclick="applyUserDartCorrection(0)">MISS</button>
    `;

    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.index = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyUserDartCorrection(mult) {
    if (corrState.index === null) return;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const oldScored = state.turnStartRemaining - state.userRemaining;
    const oldDartsCount = state.currentTurnDarts.length;
    const oldDoubles = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;

    if (oldDartsCount === 3 || state.turnBusted) {
        if (!state.turnBusted) {
            state.userLegPoints = Math.max(0, state.userLegPoints - oldScored);
            state.userTotalPoints = Math.max(0, state.userTotalPoints - oldScored);
            if (oldScored === 180) { state.userLeg180s--; state.userCount180--; }
            else if (oldScored >= 140) { state.userLeg140Plus--; state.userCount140Plus--; state.userLeg100Plus--; state.userCount100Plus--; }
            else if (oldScored >= 100) { state.userLeg100Plus--; state.userCount100Plus--; }
        }
        state.userLegDarts = Math.max(0, state.userLegDarts - oldDartsCount);
        state.userTotalDarts = Math.max(0, state.userTotalDarts - oldDartsCount);
        state.userLegDoubleAttempts = Math.max(0, state.userLegDoubleAttempts - oldDoubles);
        state.userTotalDoubleAttempts = Math.max(0, state.userTotalDoubleAttempts - oldDoubles);

        // Letzten eigenen Chalkboard-Eintrag dieser Aufnahme ersetzen
        if (state.chalkboardEntries.length > 0 && state.chalkboardEntries[0].who === "user") {
            state.chalkboardEntries.shift();
        }
    }

    const savedDarts = state.currentTurnDarts.map((d, i) =>
        i === corrState.index ? { segmentNumber: num, multiplier: mult, name: rawName }
            : { segmentNumber: d.num, multiplier: d.mult, name: d.rawName }
    );

    state.userRemaining = state.turnStartRemaining;
    state.userOpened = state.turnStartOpened;
    state.currentTurnDarts = [];
    state.turnBusted = false;

    closeCorrection();
    savedDarts.forEach(d => {
        if (!state.turnBusted) processUserDart(d, true);
    });
}

/* ---------- Bot-Zug mit Einzelpfeil-Darstellung ---------- */
function switchToBotTurn() {
    if (checkMaxRoundsReached()) return;

    state.activePlayer = "bot";
    state.currentTurnDarts = [];
    state.manualAdvanceReady = false;
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Bot wirft...";

    setTimeout(() => executeBotTurn(), 850);
}

function formatPointsAsDartLabel(pts, isDoubleFinish = false) {
    if (pts <= 0) return "MISS";
    if (pts === 50) return "DBULL";
    if (pts === 25) return "SBULL";
    if (isDoubleFinish && pts <= 40 && pts % 2 === 0) return `D${pts / 2}`;
    if (pts <= 20) return `S${pts}`;
    if (pts % 3 === 0 && pts <= 60) return `T${pts / 3}`;
    if (pts % 2 === 0 && pts <= 40) return `D${pts / 2}`;
    return `S20`;
}

function executeBotTurn() {
    if (state.phase !== "playing" || state.activePlayer !== "bot") return;

    const needsDoubleIn = config.inOutMode === "double_in" || config.inOutMode === "double_in_out";
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";

    const startRem = state.botRemaining;
    const startOpen = state.botOpened;
    let rem = startRem;
    let opened = startOpen;
    let dartsUsed = 0;
    let checkedOut = false;
    let busted = false;
    const botThrownLabels = [];

    const avg = config.botAvg;
    const skill = Math.min(0.95, Math.max(0.15, avg / 105));

    for (let d = 1; d <= 3; d++) {
        dartsUsed = d;

        if (!opened) {
            if (Math.random() < skill * 0.45) {
                opened = true;
                const seg = [20, 16, 18, 12, 10][Math.floor(Math.random() * 5)];
                rem -= seg * 2;
                botThrownLabels.push(`D${seg}`);
            } else {
                botThrownLabels.push("S20");
            }
            continue;
        }

        if (rem <= 170 && CHECKOUT_GUIDE[rem]) {
            const checkProb = rem <= 40 ? skill * 0.42 : (rem <= 100 ? skill * 0.24 : skill * 0.1);
            if (Math.random() < checkProb) {
                const guideParts = CHECKOUT_GUIDE[rem].split(" ");
                const finishDart = guideParts[guideParts.length - 1] || formatPointsAsDartLabel(rem, true);
                botThrownLabels.push(finishDart);
                rem = 0;
                checkedOut = true;
                break;
            } else {
                const step = rem > 40 ? Math.min(rem - 32, Math.round((avg / 3) * (0.7 + Math.random() * 0.6))) : 0;
                if (rem - step >= 2 && step > 0) {
                    rem -= step;
                    botThrownLabels.push(formatPointsAsDartLabel(step, false));
                } else {
                    botThrownLabels.push("MISS");
                }
            }
            continue;
        }

        const dartTarget = (avg / 3) * (0.55 + Math.random() * 0.9);
        const pts = Math.min(60, Math.max(0, Math.round(dartTarget)));
        const nextRem = rem - pts;

        if (nextRem < 0 || (needsDoubleOut && nextRem === 1)) {
            busted = true;
            botThrownLabels.push(formatPointsAsDartLabel(pts, false));
            rem = startRem;
            opened = startOpen;
            break;
        } else if (nextRem === 0) {
            if (!needsDoubleOut || Math.random() < skill * 0.35) {
                botThrownLabels.push(formatPointsAsDartLabel(pts, needsDoubleOut));
                rem = 0;
                checkedOut = true;
                break;
            } else {
                busted = true;
                botThrownLabels.push(formatPointsAsDartLabel(pts, false));
                rem = startRem;
                opened = startOpen;
                break;
            }
        } else {
            rem = nextRem;
            botThrownLabels.push(formatPointsAsDartLabel(pts, false));
        }
    }

    while (botThrownLabels.length < 3) botThrownLabels.push("-");
    state.botLastDartsLabels = botThrownLabels;

    const scored = busted ? 0 : (startRem - rem);
    state.botRemaining = rem;
    state.botOpened = opened;
    state.botTotalPoints += scored;
    state.botTotalDarts += dartsUsed;
    state.botLegDarts += dartsUsed;
    state.botLastTurnText = busted ? "BUST" : (checkedOut ? `${scored} (Check)` : String(scored));

    addChalkboardEntry(
        "bot",
        botThrownLabels.filter(x => x !== "-").join(" • "),
        busted ? "BUST" : (checkedOut ? `${scored} ✓` : String(scored)),
        state.botRemaining
    );

    updateScoreboardUI();

    if (checkedOut) {
        handleLegWon("bot");
        return;
    }

    if (state.legStarter === "user") {
        state.roundNumber++;
    }
    if (checkMaxRoundsReached()) return;

    state.activePlayer = "user";
    state.turnStartRemaining = state.userRemaining;
    state.turnStartOpened = state.userOpened;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.manualAdvanceReady = false;
    state.lastBoardThrowsCount = 0;
    updateMatchHeaderInfo();
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = `Bot wirft ${scored} Pkt. – Dein Zug!`;
}

/* ---------- Rundenlimit, Leg-Speicherung & Match-Ende ---------- */
function checkMaxRoundsReached() {
    if (config.maxRounds > 0 && state.roundNumber > config.maxRounds) {
        if (config.opponentType === "solo") {
            handleLegWon("user", true);
        } else {
            const legWinner = state.userRemaining <= state.botRemaining ? "user" : "bot";
            handleLegWon(legWinner, true);
        }
        return true;
    }
    return false;
}

function saveCompletedLegRecord(winner, byRoundLimit) {
    const isSolo = config.opponentType === "solo";
    const userWonLeg = winner === "user" && !byRoundLimit;
    const legAvg = state.userLegDarts > 0 ? Number(((state.userLegPoints / state.userLegDarts) * 3).toFixed(1)) : 0.0;
    const first9Avg = state.userFirst9Darts > 0 ? Number(((state.userFirst9Points / state.userFirst9Darts) * 3).toFixed(1)) : 0.0;

    const doubleAttempts = Math.max(state.userLegDoubleAttempts, userWonLeg ? 1 : 0);

    const legRecord = {
        timestamp: Date.now(),
        startPoints: config.startPoints,
        inOutMode: config.inOutMode,
        isSolo: isSolo,
        won: isSolo ? null : (winner === "user"),
        checkedOut: userWonLeg,
        userPoints: state.userLegPoints,
        userDarts: state.userLegDarts,
        first9Points: state.userFirst9Points,
        first9Darts: state.userFirst9Darts,
        legAvg: legAvg,
        first9Avg: first9Avg,
        doubleAttempts: doubleAttempts,
        checkoutHit: userWonLeg ? 1 : 0,
        checkoutValue: userWonLeg ? state.userLegCheckoutValue : 0,
        count180: state.userLeg180s,
        count140Plus: state.userLeg140Plus,
        count100Plus: state.userLeg100Plus
    };

    const legHistory = JSON.parse(localStorage.getItem("x01LegHistory") || "[]");
    legHistory.push(legRecord);
    localStorage.setItem("x01LegHistory", JSON.stringify(legHistory));
}

function handleLegWon(winner, byRoundLimit = false) {
    saveCompletedLegRecord(winner, byRoundLimit);

    if (winner === "user") state.userLegs++;
    else state.botLegs++;

    let matchFinished = false;
    let matchWinner = null;

    if (config.matchMode === "off") {
        matchFinished = true;
        matchWinner = winner;
    } else if (config.matchMode === "legs") {
        if (state.userLegs >= config.targetLegs) { matchFinished = true; matchWinner = "user"; }
        else if (state.botLegs >= config.targetLegs) { matchFinished = true; matchWinner = "bot"; }
    } else if (config.matchMode === "sets") {
        if (state.userLegs >= config.legsPerSet) {
            state.userSets++;
            state.userLegs = 0;
            state.botLegs = 0;
        } else if (state.botLegs >= config.legsPerSet) {
            state.botSets++;
            state.userLegs = 0;
            state.botLegs = 0;
        }
        if (state.userSets >= config.targetSets) { matchFinished = true; matchWinner = "user"; }
        else if (state.botSets >= config.targetSets) { matchFinished = true; matchWinner = "bot"; }
    }

    updateScoreboardUI();

    if (matchFinished) {
        finalizeMatchAndSave(matchWinner);
        return;
    }

    state.legStarter = config.opponentType === "solo" ? "user" : (state.legStarter === "user" ? "bot" : "user");
    const infoText = byRoundLimit ? "Rundenlimit erreicht!" : (winner === "user" ? "Leg gecheckt!" : "Bot checkt das Leg!");
    document.getElementById("turnStatusMessage").textContent = `${infoText} Nächstes Leg startet...`;

    setTimeout(() => {
        beginNewLeg(state.legStarter, winner === "user");
    }, 1400);
}

function finalizeMatchAndSave(matchWinner) {
    const isSolo = config.opponentType === "solo";
    const userAvg = state.userTotalDarts > 0 ? Number(((state.userTotalPoints / state.userTotalDarts) * 3).toFixed(1)) : 0.0;
    const botAvg = state.botTotalDarts > 0 ? Number(((state.botTotalPoints / state.botTotalDarts) * 3).toFixed(1)) : 0.0;
    const checkoutPct = state.userTotalDoubleAttempts > 0
        ? Number(((state.userTotalCheckoutsHit / state.userTotalDoubleAttempts) * 100).toFixed(1))
        : 0.0;

    const opponentName = isSolo
        ? "Solo (Ohne Bot)"
        : (config.opponentType === "ghost" ? `Ghost (${config.botAvg} Avg)` : `Bot (${config.botAvg} Avg)`);

    const scoreLine = isSolo
        ? `${state.userLegs} Leg(s) gespielt`
        : (config.matchMode === "sets" ? `${state.userSets}:${state.botSets} Sets` : `${state.userLegs}:${state.botLegs} Legs`);

    const entry = {
        timestamp: Date.now(),
        date: new Date().toLocaleString("de-DE"),
        startPoints: config.startPoints,
        inOutMode: config.inOutMode,
        isSolo,
        opponent: opponentName,
        won: isSolo ? null : (matchWinner === "user"),
        resultText: scoreLine,
        userAvg,
        botAvg,
        checkoutPct,
        userPoints: state.userTotalPoints,
        userDarts: state.userTotalDarts,
        bestCheckout: state.userBestCheck,
        count180: state.userCount180,
        count140Plus: state.userCount140Plus,
        count100Plus: state.userCount100Plus
    };

    const history = JSON.parse(localStorage.getItem("x01MatchHistory") || "[]");
    history.push(entry);
    localStorage.setItem("x01MatchHistory", JSON.stringify(history));

    state.pendingEndSummary = entry;

    if (state.activePlayer === "user" && state.lastBoardThrowsCount > 0) {
        state.awaitingEndTakeout = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "Geschafft! Bitte Pfeile ziehen für die Auswertung...";
    } else {
        state.phase = "finished";
        showEndMatchModal(entry);
    }
}

function showEndMatchModal(entry) {
    // Am Ende steht wieder alles offen da (unabhängig von "AVG ausblenden")
    document.getElementById("endMatchSub").textContent = `${entry.startPoints} • ${entry.opponent.toUpperCase()} (${entry.resultText})`;
    const titleEl = document.getElementById("endMatchWinner");

    if (entry.isSolo) {
        titleEl.textContent = "SOLO-SESSION BEENDET!";
        titleEl.style.color = "#8ec5ff";
    } else {
        titleEl.textContent = entry.won ? "DU GEWINNST DAS MATCH!" : "BOT GEWINNT DAS MATCH";
        titleEl.style.color = entry.won ? "var(--accent-green-bright)" : "#ff8585";
    }

    document.getElementById("endSummaryGrid").innerHTML = `
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">DEIN 3-DART-AVG</div>
            <div style="font-size:24px; font-weight:700; color:var(--accent-gold);">${entry.userAvg.toFixed(1)}</div>
        </div>
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">CHECKOUT-QUOTE</div>
            <div style="font-size:24px; font-weight:700; color:var(--accent-green-bright);">${entry.checkoutPct.toFixed(1)}%</div>
        </div>
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">100+ / 140+ / 180ER</div>
            <div style="font-size:19px; font-weight:700;">${entry.count100Plus} / ${entry.count140Plus} / ${entry.count180}</div>
        </div>
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">HÖCHSTER CHECK</div>
            <div style="font-size:20px; font-weight:700;">${entry.bestCheckout || "-"}</div>
        </div>
    `;

    document.getElementById("endMatchModal").classList.add("open");
}

/* ---------- Hilfsfunktionen & UI-Update ---------- */
function parseDartData(dart) {
    const rawName = dart.name || dart.segmentName || "MISS";
    let num = dart.segmentNumber || 0;
    let mult = dart.multiplier || 1;
    const upper = rawName.toUpperCase();

    if (upper === "MISS" || upper.startsWith("M") || mult === 0) {
        return { rawName: "MISS", num: 0, mult: 0, points: 0 };
    }
    if (upper.includes("BULL") || num === 25 || num === 50) {
        num = 25;
        mult = (upper === "DBULL" || upper === "50" || dart.segmentNumber === 50 || mult === 2) ? 2 : 1;
        return { rawName: mult === 2 ? "DBULL" : "SBULL", num: 25, mult, points: mult === 2 ? 50 : 25 };
    }
    return { rawName, num, mult, points: num * mult };
}

function updateMatchHeaderInfo() {
    const modeLabels = {
        single: "SINGLE IN/OUT",
        double_in: "DOUBLE IN",
        double_out: "DOUBLE OUT",
        double_in_out: "DOUBLE IN + DOUBLE OUT"
    };
    const matchText = config.matchMode === "off" ? "1 LEG"
        : (config.matchMode === "legs" ? `FIRST TO ${config.targetLegs} LEGS`
        : `FIRST TO ${config.targetSets} SETS (À ${config.legsPerSet})`);

    document.getElementById("matchFormatInfo").textContent = `${config.startPoints} • ${modeLabels[config.inOutMode]} • ${matchText}`;
    document.getElementById("roundCounterInfo").textContent = config.maxRounds > 0
        ? `Runde ${state.roundNumber} / ${config.maxRounds}`
        : `Runde ${state.roundNumber}`;
}

function updateScoreboardUI() {
    document.getElementById("panelUser").classList.toggle("active-turn", state.activePlayer === "user");
    document.getElementById("panelBot").classList.toggle("active-turn", state.activePlayer === "bot");

    document.getElementById("userScore").textContent = state.userRemaining;
    document.getElementById("botScore").textContent = state.botRemaining;

    document.getElementById("userInLock").style.display = state.userOpened ? "none" : "inline-block";
    document.getElementById("botInLock").style.display = state.botOpened ? "none" : "inline-block";

    const showSets = config.matchMode === "sets";
    document.getElementById("userSetsBadge").style.display = showSets ? "inline-block" : "none";
    document.getElementById("botSetsBadge").style.display = showSets ? "inline-block" : "none";
    document.getElementById("userSetsBadge").textContent = `Sets: ${state.userSets}`;
    document.getElementById("botSetsBadge").textContent = `Sets: ${state.botSets}`;
    document.getElementById("userLegsBadge").textContent = `Legs: ${state.userLegs}`;
    document.getElementById("botLegsBadge").textContent = `Legs: ${state.botLegs}`;

    const isDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";
    document.getElementById("userCheckoutHint").textContent = (isDoubleOut && state.userOpened && CHECKOUT_GUIDE[state.userRemaining])
        ? `Finish: ${CHECKOUT_GUIDE[state.userRemaining]}` : "";
    document.getElementById("botCheckoutHint").textContent = (isDoubleOut && state.botOpened && CHECKOUT_GUIDE[state.botRemaining])
        ? `Finish: ${CHECKOUT_GUIDE[state.botRemaining]}` : "";

    // Averages (Match & aktuelles Leg)
    const uMatchAvg = state.userTotalDarts > 0 ? ((state.userTotalPoints / state.userTotalDarts) * 3).toFixed(1) : "0.0";
    const uLegAvg = state.userLegDarts > 0 ? ((state.userLegPoints / state.userLegDarts) * 3).toFixed(1) : "0.0";
    const bAvg = state.botTotalDarts > 0 ? ((state.botTotalPoints / state.botTotalDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("userMatchAvg").textContent = hideAvgDuringGame ? "•••" : uMatchAvg;
    document.getElementById("userLegAvg").textContent = hideAvgDuringGame ? "•••" : uLegAvg;
    document.getElementById("userDarts").textContent = state.userLegDarts;
    document.getElementById("userLastTurn").textContent = state.userLastTurnText;

    document.getElementById("botAvg").textContent = hideAvgDuringGame ? "•••" : bAvg;
    document.getElementById("botDarts").textContent = state.botLegDarts;
    document.getElementById("botLastTurn").textContent = state.botLastTurnText;

    // Einzelne geworfene Bot-Pfeile
    for (let i = 0; i < 3; i++) {
        const bDartEl = document.getElementById(`botDart${i + 1}`);
        if (bDartEl) bDartEl.textContent = state.botLastDartsLabels[i] || "-";
    }

    // Aktuelle Aufnahme des Spielers
    for (let i = 0; i < 3; i++) {
        const box = document.getElementById(`throwBox${i + 1}`);
        const val = document.getElementById(`throw${i + 1}`);
        const d = state.currentTurnDarts[i];
        if (d) {
            box.classList.toggle("editable", state.activePlayer === "user");
            val.textContent = d.bust ? `${d.rawName} (BUST)` : (!d.validIn ? `${d.rawName} (Kein Double)` : `${d.rawName} (${d.points})`);
        } else {
            box.classList.remove("editable");
            val.textContent = "-";
        }
    }

    // Buttons: "Zurück zum letzten Wurf" & "Weiter"
    const undoBtn = document.getElementById("undoLastDartBtn");
    if (undoBtn) {
        undoBtn.disabled = userUndoStack.length === 0 || state.phase !== "playing";
    }

    const nextBtn = document.getElementById("manualNextBtn");
    if (nextBtn) {
        const showNext = state.phase === "playing" && state.activePlayer === "user" && state.manualAdvanceReady;
        nextBtn.style.display = showNext ? "inline-flex" : "none";
    }

    renderChalkboard();
}

function renderChalkboard() {
    const userList = document.getElementById("chalkboardListUser");
    const botList = document.getElementById("chalkboardListBot");
    if (!userList || !botList) return;

    const userEntries = state.chalkboardEntries.filter(e => e.who === "user");
    const botEntries = state.chalkboardEntries.filter(e => e.who === "bot");

    if (userEntries.length === 0) {
        userList.innerHTML = `<div style="font-size: 13px; color: var(--cream-dim);">Noch keine Aufnahmen.</div>`;
    } else {
        userList.innerHTML = userEntries.map(entry => `
            <div class="chalk-row">
                <span class="chalk-who user">DU</span>
                <span class="chalk-darts">${entry.dartsText}</span>
                <span class="chalk-pts">${entry.pointsText}</span>
                <span class="chalk-rem">Rest: ${entry.remainingAfter}</span>
            </div>
        `).join("");
    }

    if (botEntries.length === 0) {
        botList.innerHTML = `<div style="font-size: 13px; color: var(--cream-dim);">Noch keine Aufnahmen.</div>`;
    } else {
        botList.innerHTML = botEntries.map(entry => `
            <div class="chalk-row">
                <span class="chalk-who bot">BOT</span>
                <span class="chalk-darts">${entry.dartsText}</span>
                <span class="chalk-pts">${entry.pointsText}</span>
                <span class="chalk-rem">Rest: ${entry.remainingAfter}</span>
            </div>
        `).join("");
    }
}

function abortMatch() {
    if (state.phase === "setup" || confirm("Aktuelles X01-Spiel wirklich abbrechen?")) {
        location.reload();
    }
}

function resetAutodartsBoard() {
    fetch(`http://${boardIp}:3180/api/reset`, { method: "POST" }).catch(() => {});
}

function changeBoardIp() {
    const newIp = prompt("Gib die IP-Adresse deines Autodarts Boardmanagers ein:", boardIp);
    if (newIp && newIp.trim() !== "") {
        localStorage.setItem("autodarts_ip", newIp.trim());
        location.reload();
    }
}

document.addEventListener("DOMContentLoaded", initSetupUI);