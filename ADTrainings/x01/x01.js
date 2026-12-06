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
    inOutMode: "double_out",
    matchMode: "off",
    targetLegs: 3,
    targetSets: 2,
    legsPerSet: 3,
    maxRounds: 0,
    bullOff: "off",
    opponentType: "bot",     // "solo", "two_players", "bot", "ghost"
    p1Name: "Spieler 1",
    p2Name: "Spieler 2",
    botAvg: 50
};

let ghostProfile = null;
let hideAvgDuringGame = false;
let userUndoStack = [];

let state = {
    phase: "setup",
    bullStep: "user_throw",
    userBullScore: null,
    botBullScore: null,

    waitingForTakeout: false,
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

    // Chalkboard-Verläufe pro Seite: { pointsText, scoreAfter, dartsTotal, isFinish }
    chalkUserRows: [],
    chalkBotRows: [],

    userLegPoints: 0,
    userLegDarts: 0,
    userFirst9Points: 0,
    userFirst9Darts: 0,
    userLegDoubleAttempts: 0,
    userLegCheckoutValue: 0,
    userLeg180s: 0,
    userLeg140Plus: 0,
    userLeg100Plus: 0,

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
    botLegPoints: 0,
    botLegDarts: 0,
    botLastTurnText: "-",
    botLastDartsLabels: ["-", "-", "-"]
};

let corrState = { index: null, num: 20 };

function isTwoPlayerMode() {
    return config.opponentType === "two_players";
}

function getPlayerLabel(who) {
    if (isTwoPlayerMode()) {
        return who === "user" ? config.p1Name : config.p2Name;
    }
    if (who === "user") return "DU";
    if (hideAvgDuringGame) return config.opponentType === "ghost" ? "GHOST" : "BOT";
    return config.opponentType === "ghost" ? `GHOST (${config.botAvg} AVG)` : `BOT (${config.botAvg} AVG)`;
}

function formatNormalDartText(d) {
    if (!d) return "-";
    if (d.bust) return `${d.rawName} (BUST)`;
    if (!d.validIn) return `${d.rawName} (Kein Double)`;
    return `${d.rawName} (${d.points})`;
}

ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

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

    const humanThrowsNow = state.phase === "playing" && (
        state.activePlayer === "user" || (isTwoPlayerMode() && state.activePlayer === "bot")
    );

    if (
        humanThrowsNow &&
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
                processActiveHumanDart(dart);
            }
            if (state.waitingForTakeout || state.awaitingEndTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    if (state.waitingForTakeout || state.awaitingEndTakeout) {
        updateBoardBadge("takeout", true);

        if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);

            if (state.awaitingEndTakeout) {
                state.awaitingEndTakeout = false;
                state.phase = "finished";
                showEndMatchModal(state.pendingEndSummary);
                return;
            }

            if (state.phase === "bull_off" && state.bullStep === "wdf_takeout") {
                if (isTwoPlayerMode()) {
                    state.bullStep = "p2_throw";
                    document.getElementById("bullOffInstruction").textContent =
                        `${config.p2Name}: Wirf 1 Dart auf das Bullseye!`;
                } else {
                    resolveBotBullOff();
                }
                return;
            }

            if (state.phase === "playing") {
                closeCorrection();
                if (config.opponentType === "solo") {
                    continueSoloNextTurn();
                } else if (isTwoPlayerMode()) {
                    switchToOtherHumanTurn(state.activePlayer === "user" ? "bot" : "user");
                } else if (state.activePlayer === "user") {
                    switchToBotTurn();
                } else if (state.activePlayer === "bot") {
                    updateScoreboardUI();
                    document.getElementById("turnStatusMessage").textContent = "Bot wirft...";
                    setTimeout(() => executeBotTurn(), 600);
                }
            }
        }
        return;
    }

    updateBoardBadge(status, false);

    if (state.phase === "bull_off") {
        if (state.bullStep === "user_throw" && throws.length > state.lastBoardThrowsCount) {
            state.lastBoardThrowsCount = throws.length;
            processBullDart("user", throws[throws.length - 1]);
        } else if (isTwoPlayerMode() && state.bullStep === "p2_throw" && throws.length > state.lastBoardThrowsCount) {
            state.lastBoardThrowsCount = throws.length;
            processBullDart("bot", throws[throws.length - 1]);
        }
    }
};

function updateBoardBadge(status, waiting) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (state.awaitingEndTakeout) {
        badge.textContent = "Beendet – Bitte Pfeile ziehen";
        badge.className = "status-takeout";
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

/* ---------- AVG ein-/ausblenden ---------- */
function toggleHideAvg() {
    hideAvgDuringGame = !hideAvgDuringGame;
    const btn = document.getElementById("toggleAvgBtn");
    if (btn) {
        btn.textContent = hideAvgDuringGame ? "AVG einblenden" : "AVG ausblenden";
        btn.classList.toggle("active-toggle", hideAvgDuringGame);
    }
    updatePlayerHeaderLabels();
    updateScoreboardUI();
}

function updatePlayerHeaderLabels() {
    const p1El = document.getElementById("p1DisplayName");
    const p2El = document.getElementById("botDisplayName");
    if (p1El) p1El.textContent = isTwoPlayerMode() ? config.p1Name.toUpperCase() : "DU";
    if (p2El) p2El.textContent = getPlayerLabel("bot").toUpperCase();
}

/* ---------- Undo & Weiter ---------- */
function pushUndoSnapshot() {
    if (state.phase !== "playing") return;
    const snapshot = JSON.parse(JSON.stringify(state));
    snapshot.waitingForTakeout = false;
    snapshot.awaitingEndTakeout = false;
    snapshot.pendingEndSummary = null;
    userUndoStack.push(snapshot);
    if (userUndoStack.length > 50) userUndoStack.shift();
}

function undoLastUserThrow() {
    if (state.phase !== "playing") return;

    if (userUndoStack.length > 0) {
        const prev = userUndoStack.pop();
        const keepBoardThrowsCount = state.lastBoardThrowsCount;

        state = prev;
        state.phase = "playing";
        state.waitingForTakeout = false;
        state.awaitingEndTakeout = false;
        state.pendingEndSummary = null;
        state.lastBoardThrowsCount = Math.max(0, keepBoardThrowsCount - 1);

        closeCorrection();
        updateBoardBadge("ready", false);
        updateMatchHeaderInfo();
        updateScoreboardUI();
        document.getElementById("turnStatusMessage").textContent =
            "Letzter Wurf zurückgesetzt – du kannst jetzt neu werfen oder korrigieren.";
        return;
    }

    if (state.currentTurnDarts.length > 0) {
        state.currentTurnDarts.pop();
        state.turnBusted = false;
        state.waitingForTakeout = false;
        const scoredSoFar = state.currentTurnDarts.reduce((sum, d) => sum + (d.validIn && !d.bust ? d.points : 0), 0);
        if (state.activePlayer === "user") {
            state.userRemaining = state.turnStartRemaining - scoredSoFar;
            state.userOpened = state.turnStartOpened || state.currentTurnDarts.some(d => d.validIn && d.mult === 2);
        } else {
            state.botRemaining = state.turnStartRemaining - scoredSoFar;
            state.botOpened = state.turnStartOpened || state.currentTurnDarts.some(d => d.validIn && d.mult === 2);
        }
        closeCorrection();
        updateBoardBadge("ready", false);
        updateScoreboardUI();
        document.getElementById("turnStatusMessage").textContent =
            "Letzter Pfeil der aktuellen Aufnahme entfernt.";
    }
}

function confirmManualTurnAdvance() {
    if (state.phase !== "playing") return;

    const who = state.activePlayer;
    if (!state.turnBusted && state.currentTurnDarts.length > 0 && state.currentTurnDarts.length < 3) {
        const remNow = who === "user" ? state.userRemaining : state.botRemaining;
        const turnScored = state.turnStartRemaining - remNow;
        const dartsInTurn = state.currentTurnDarts.length;

        if (who === "user") {
            const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;
            applyTurnStatsToUser(turnScored, dartsInTurn, doubleAttemptsInTurn, false);
            state.userLastTurnText = String(turnScored);
            pushChalkRow("user", turnScored, state.userRemaining, state.userLegDarts, false);
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += dartsInTurn;
            state.botLegPoints += turnScored;
            state.botLegDarts += dartsInTurn;
            state.botLastTurnText = String(turnScored);
            pushChalkRow("bot", turnScored, state.botRemaining, state.botLegDarts, false);
        }
    }

    state.waitingForTakeout = false;
    state.lastBoardThrowsCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);

    if (config.opponentType === "solo") {
        continueSoloNextTurn();
    } else if (isTwoPlayerMode()) {
        switchToOtherHumanTurn(who === "user" ? "bot" : "user");
    } else {
        switchToBotTurn();
    }
}

/* ---------- Setup ---------- */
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
        if (avg > 0) ghostProfile = { avg, legsCount: legHistory.length };
    }

    const bGrid = document.getElementById("botGrid");
    const namesBox = document.getElementById("twoPlayerNamesBox");

    const soloTile = document.createElement("div");
    soloTile.className = "choice-tile solo-tile";
    soloTile.innerHTML = `<div>SOLO (OHNE BOT)</div><div style="font-size:11px; opacity:0.85;">Alleine herunterspielen</div>`;
    soloTile.onclick = () => {
        config.opponentType = "solo";
        bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
        soloTile.classList.add("selected");
        namesBox.classList.remove("open");
        document.getElementById("bullOffSection").style.display = "none";
    };
    bGrid.appendChild(soloTile);

    const twoPTile = document.createElement("div");
    twoPTile.className = "choice-tile";
    twoPTile.style.gridColumn = "span 2";
    twoPTile.style.borderColor = "#4cd987";
    twoPTile.innerHTML = `<div>2 SPIELER (LOKAL)</div><div style="font-size:11px; color:var(--cream-dim);">Spieler 1 vs. Spieler 2 am Board</div>`;
    twoPTile.onclick = () => {
        config.opponentType = "two_players";
        bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
        twoPTile.classList.add("selected");
        namesBox.classList.add("open");
        document.getElementById("bullOffSection").style.display = "block";
    };
    bGrid.appendChild(twoPTile);

    BOT_AVERAGES.forEach(avg => {
        const div = document.createElement("div");
        div.className = "choice-tile" + (config.opponentType === "bot" && avg === config.botAvg ? " selected" : "");
        div.innerHTML = `<div>BOT ${avg}</div><div style="font-size:11px;color:var(--cream-dim);">~${avg} Avg</div>`;
        div.onclick = () => {
            config.opponentType = "bot";
            config.botAvg = avg;
            bGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            div.classList.add("selected");
            namesBox.classList.remove("open");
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
            namesBox.classList.remove("open");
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
    config.p1Name = (document.getElementById("p1NameInput").value || "Spieler 1").trim();
    config.p2Name = (document.getElementById("p2NameInput").value || "Spieler 2").trim();

    const isSolo = config.opponentType === "solo";
    const stageEl = document.getElementById("matchStage");
    const botPanel = document.getElementById("panelBot");
    const chalkBot = document.getElementById("chalkColBot");
    const showP2NormalDarts = isTwoPlayerMode();

    document.getElementById("botDartsStrip").style.display = showP2NormalDarts ? "none" : "flex";
    document.getElementById("p2DartsStrip").style.display = showP2NormalDarts ? "flex" : "none";

    if (isSolo) {
        stageEl.classList.add("solo-mode");
        botPanel.style.display = "none";
        chalkBot.style.display = "none";
    } else {
        stageEl.classList.remove("solo-mode");
        botPanel.style.display = "block";
        chalkBot.style.display = "flex";
        updatePlayerHeaderLabels();
        const b1 = document.getElementById("bullP1Name");
        const b2 = document.getElementById("bullP2Name");
        if (b1) b1.textContent = isTwoPlayerMode() ? config.p1Name.toUpperCase() : "DU";
        if (b2) b2.textContent = getPlayerLabel("bot").toUpperCase();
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
        beginNewLeg("user", false);
    }
}

/* ---------- Bull-Off ---------- */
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
    document.getElementById("bullOffInstruction").textContent = isTwoPlayerMode()
        ? `${config.p1Name}: Wirf 1 Dart auf das Bullseye!`
        : "Wirf 1 Dart auf das Bullseye!";
}

function processBullDart(who, dart) {
    const { num, mult, rawName } = parseDartData(dart);
    let score = 0;
    let label = rawName;

    if (num === 25 && mult === 2) { score = 50; label = "BULLSEYE (50)"; }
    else if (num === 25) { score = 25; label = "SINGLE BULL (25)"; }
    else if (mult === 1) { score = 10; label = `${rawName} (Single)`; }
    else { score = 5; label = rawName; }

    if (who === "user") {
        state.userBullScore = score;
        document.getElementById("bullUserResult").textContent = label;

        if (isTwoPlayerMode()) {
            if (config.bullOff === "wdf") {
                state.bullStep = "wdf_takeout";
                state.waitingForTakeout = true;
                updateBoardBadge("takeout", true);
                document.getElementById("bullOffInstruction").textContent =
                    `WDF-Regel: Pfeil ziehen, danach wirft ${config.p2Name}!`;
            } else {
                state.bullStep = "p2_throw";
                document.getElementById("bullOffInstruction").textContent =
                    `${config.p2Name}: Wirf jetzt deinen Bull-Off Dart!`;
            }
        } else if (config.bullOff === "wdf") {
            state.bullStep = "wdf_takeout";
            state.waitingForTakeout = true;
            updateBoardBadge("takeout", true);
            document.getElementById("bullOffInstruction").textContent = "WDF-Regel: Bitte deinen Pfeil ziehen, danach wirft der Bot!";
        } else {
            resolveBotBullOff();
        }
    } else {
        state.botBullScore = score;
        document.getElementById("bullBotResult").textContent = label;
        finishBullOffComparison();
    }
}

function resolveBotBullOff() {
    state.bullStep = "bot_throw";
    const skill = Math.min(1, Math.max(0.1, config.botAvg / 100));
    const r = Math.random();
    let botScore = 10;
    let botLabel = "Single-Segment";

    if (r < skill * 0.24) { botScore = 50; botLabel = "BULLSEYE (50)"; }
    else if (r < skill * 0.62) { botScore = 25; botLabel = "SINGLE BULL (25)"; }

    state.botBullScore = botScore;
    document.getElementById("bullBotResult").textContent = botLabel;
    finishBullOffComparison();
}

function finishBullOffComparison() {
    const p1Title = isTwoPlayerMode() ? config.p1Name : "Du";
    const p2Title = isTwoPlayerMode() ? config.p2Name : "Der Bot";

    if (state.userBullScore === state.botBullScore) {
        document.getElementById("bullOffOutcome").textContent = "Gleichstand! Nochmal ausbullen...";
        setTimeout(() => {
            state.bullStep = "user_throw";
            state.waitingForTakeout = true;
            document.getElementById("bullUserResult").textContent = "-";
            document.getElementById("bullBotResult").textContent = "-";
            document.getElementById("bullOffInstruction").textContent = `Stechen: ${p1Title} wirft erneut 1 Dart auf Bull!`;
        }, 1600);
        return;
    }

    const p1Won = state.userBullScore > state.botBullScore;
    state.legStarter = p1Won ? "user" : "bot";
    document.getElementById("bullOffOutcome").textContent = p1Won
        ? `${p1Title} gewinnt das Ausbullen und wirft an!`
        : `${p2Title} gewinnt das Ausbullen und beginnt!`;

    setTimeout(() => {
        document.getElementById("bullOffScreen").style.display = "none";
        const needsTakeout = config.bullOff === "pdc" && (state.legStarter === "user" || isTwoPlayerMode());
        beginNewLeg(state.legStarter, needsTakeout);
    }, 1800);
}

/* ---------- Neues Leg starten ---------- */
function beginNewLeg(starter, requireInitialTakeout = false) {
    userUndoStack = [];
    state.phase = "playing";
    state.activePlayer = config.opponentType === "solo" ? "user" : starter;
    state.roundNumber = 1;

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

    state.botLegPoints = 0;
    state.botLegDarts = 0;
    state.botLastDartsLabels = ["-", "-", "-"];
    state.chalkUserRows = [];
    state.chalkBotRows = [];
    state.currentTurnDarts = [];
    state.turnBusted = false;

    state.turnStartRemaining = state.activePlayer === "user" ? state.userRemaining : state.botRemaining;
    state.turnStartOpened = state.activePlayer === "user" ? state.userOpened : state.botOpened;

    document.getElementById("matchInterface").style.display = "block";
    updateMatchHeaderInfo();
    updateScoreboardUI();

    if (requireInitialTakeout && (state.activePlayer === "user" || isTwoPlayerMode())) {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "Bitte Pfeile ziehen – dann startet das nächste Leg!";
    } else if (!isTwoPlayerMode() && state.activePlayer === "bot") {
        if (state.waitingForTakeout || state.lastBoardThrowsCount > 0) {
            state.waitingForTakeout = true;
            updateBoardBadge("takeout", true);
            document.getElementById("turnStatusMessage").textContent = "Bitte Pfeile ziehen – danach wirft der Bot!";
        } else {
            state.waitingForTakeout = false;
            updateBoardBadge("ready", false);
            document.getElementById("turnStatusMessage").textContent = "Bot hat Anwurf...";
            setTimeout(() => executeBotTurn(), 800);
        }
    } else {
        state.waitingForTakeout = false;
        updateBoardBadge("ready", false);
        document.getElementById("turnStatusMessage").textContent = `${getPlayerLabel(state.activePlayer)} – wirf deine 3 Darts`;
    }
}

function continueSoloNextTurn() {
    pushUndoSnapshot();
    state.roundNumber++;
    if (checkMaxRoundsReached()) return;

    state.activePlayer = "user";
    state.turnStartRemaining = state.userRemaining;
    state.turnStartOpened = state.userOpened;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.lastBoardThrowsCount = 0;
    updateMatchHeaderInfo();
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Nächste Aufnahme – wirf deine 3 Darts";
}

function switchToOtherHumanTurn(nextWho) {
    pushUndoSnapshot();
    if (nextWho === "user" && state.legStarter === "bot") {
        state.roundNumber++;
    } else if (nextWho === "bot" && state.legStarter === "user") {
        state.roundNumber++;
    }
    if (checkMaxRoundsReached()) return;

    state.activePlayer = nextWho;
    state.turnStartRemaining = nextWho === "user" ? state.userRemaining : state.botRemaining;
    state.turnStartOpened = nextWho === "user" ? state.userOpened : state.botOpened;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.lastBoardThrowsCount = 0;
    updateMatchHeaderInfo();
    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = `${getPlayerLabel(nextWho)} ist am Zug – wirf deine 3 Darts`;
}

function isCheckoutAttemptBeforeDart(remBefore, openedBefore) {
    if (!openedBefore) return false;
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";
    if (!needsDoubleOut) return remBefore <= 60;
    return remBefore === 50 || (remBefore >= 2 && remBefore <= 40 && remBefore % 2 === 0);
}

/* ---------- Wurfverarbeitung für aktiven menschlichen Spieler ---------- */
function processActiveHumanDart(dart, skipSnapshot = false) {
    if (!skipSnapshot) {
        pushUndoSnapshot();
    }

    const who = state.activePlayer;
    const parsed = parseDartData(dart);
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";

    const remBefore = who === "user" ? state.userRemaining : state.botRemaining;
    const openedBefore = who === "user" ? state.userOpened : state.botOpened;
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

    if (tentativeRemaining < 0) isBust = true;
    else if (needsDoubleOut && tentativeRemaining === 1) isBust = true;
    else if (tentativeRemaining === 0) {
        if (needsDoubleOut && parsed.mult !== 2) isBust = true;
        else isLegCheckout = true;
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
        state.turnBusted = true;

        if (who === "user") {
            const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;
            state.userRemaining = state.turnStartRemaining;
            state.userOpened = state.turnStartOpened;
            if (state.userLegDarts < 9) state.userFirst9Darts += Math.min(dartsUsed, 9 - state.userLegDarts);
            state.userLegDarts += dartsUsed;
            state.userTotalDarts += dartsUsed;
            state.userLegDoubleAttempts += doubleAttemptsInTurn;
            state.userTotalDoubleAttempts += doubleAttemptsInTurn;
            state.userLastTurnText = "BUST";
            pushChalkRow("user", "BUST", state.userRemaining, state.userLegDarts, false);
        } else {
            state.botRemaining = state.turnStartRemaining;
            state.botOpened = state.turnStartOpened;
            state.botLegDarts += dartsUsed;
            state.botTotalDarts += dartsUsed;
            state.botLastTurnText = "BUST";
            state.botLastDartsLabels = [0, 1, 2].map(i => formatNormalDartText(state.currentTurnDarts[i]));
            pushChalkRow("bot", "BUST", state.botRemaining, state.botLegDarts, false);
        }

        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "BUST! Punkte zurückgesetzt – bitte Pfeile ziehen";
        updateScoreboardUI();
        return;
    }

    if (who === "user") {
        state.userOpened = openedNow;
        state.userRemaining = tentativeRemaining;
    } else {
        state.botOpened = openedNow;
        state.botRemaining = tentativeRemaining;
        state.botLastDartsLabels = [0, 1, 2].map(i => formatNormalDartText(state.currentTurnDarts[i]));
    }
    updateScoreboardUI();

    if (isLegCheckout) {
        const dartsInTurn = state.currentTurnDarts.length;
        const turnScored = state.turnStartRemaining - tentativeRemaining;

        if (who === "user") {
            const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;
            applyTurnStatsToUser(turnScored, dartsInTurn, doubleAttemptsInTurn, true);
            state.userLastTurnText = `${turnScored} (Check)`;
            state.userLegCheckoutValue = turnScored;
            if (turnScored > state.userBestCheck) state.userBestCheck = turnScored;
            pushChalkRow("user", turnScored, 0, state.userLegDarts, true);
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += dartsInTurn;
            state.botLegPoints += turnScored;
            state.botLegDarts += dartsInTurn;
            state.botLastTurnText = `${turnScored} (Check)`;
            state.botLastDartsLabels = [0, 1, 2].map(i => formatNormalDartText(state.currentTurnDarts[i]));
            pushChalkRow("bot", turnScored, 0, state.botLegDarts, true);
        }

        handleLegWon(who);
        return;
    }

    if (state.currentTurnDarts.length === 3) {
        const turnScored = state.turnStartRemaining - tentativeRemaining;

        if (who === "user") {
            const doubleAttemptsInTurn = state.currentTurnDarts.filter(d => d.wasDoubleAttempt).length;
            applyTurnStatsToUser(turnScored, 3, doubleAttemptsInTurn, false);
            state.userLastTurnText = String(turnScored);
            pushChalkRow("user", turnScored, state.userRemaining, state.userLegDarts, false);
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += 3;
            state.botLegPoints += turnScored;
            state.botLegDarts += 3;
            state.botLastTurnText = String(turnScored);
            pushChalkRow("bot", turnScored, state.botRemaining, state.botLegDarts, false);
        }

        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent =
            `Aufnahme: ${turnScored} Pkt. – Pfeile ziehen`;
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

function pushChalkRow(who, pointsText, scoreAfter, dartsTotal, isFinish) {
    const row = {
        pointsText: String(pointsText),
        scoreAfter,
        dartsTotal,
        isFinish: Boolean(isFinish)
    };
    if (who === "user") state.chalkUserRows.push(row);
    else state.chalkBotRows.push(row);
}

/* ---------- Pfeilkorrektur ---------- */
function openCorrection(idx) {
    const canEdit = state.phase === "playing" && (
        state.activePlayer === "user" || (isTwoPlayerMode() && state.activePlayer === "bot")
    );
    if (!canEdit) return;

    corrState.index = idx;
    corrState.num = (state.currentTurnDarts[idx] && state.currentTurnDarts[idx].num) || 20;

    const isExisting = idx < state.currentTurnDarts.length;
    document.getElementById("corrModalTitle").textContent = isExisting
        ? `PFEIL ${idx + 1} KORRIGIEREN`
        : `PFEIL ${idx + 1} NACHTRAGEN`;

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
    const who = state.activePlayer;
    const targetIdx = corrState.index;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const newDartObj = { segmentNumber: num, multiplier: mult, name: rawName };
    const oldDartsCount = state.currentTurnDarts.length;

    if (who === "user") {
        const oldScored = state.turnStartRemaining - state.userRemaining;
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
            if (state.chalkUserRows.length > 0) state.chalkUserRows.pop();
        }
        state.userRemaining = state.turnStartRemaining;
        state.userOpened = state.turnStartOpened;
    } else {
        const oldScored = state.turnStartRemaining - state.botRemaining;
        if (oldDartsCount === 3 || state.turnBusted) {
            if (!state.turnBusted) {
                state.botLegPoints = Math.max(0, state.botLegPoints - oldScored);
                state.botTotalPoints = Math.max(0, state.botTotalPoints - oldScored);
            }
            state.botLegDarts = Math.max(0, state.botLegDarts - oldDartsCount);
            state.botTotalDarts = Math.max(0, state.botTotalDarts - oldDartsCount);
            if (state.chalkBotRows.length > 0) state.chalkBotRows.pop();
        }
        state.botRemaining = state.turnStartRemaining;
        state.botOpened = state.turnStartOpened;
    }

    const savedDarts = state.currentTurnDarts.map(d => ({
        segmentNumber: d.num,
        multiplier: d.mult,
        name: d.rawName
    }));

    if (targetIdx < savedDarts.length) {
        savedDarts[targetIdx] = newDartObj;
    } else {
        while (savedDarts.length < targetIdx) {
            savedDarts.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        }
        savedDarts.push(newDartObj);
    }

    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.waitingForTakeout = false;

    closeCorrection();
    savedDarts.forEach(d => {
        if (!state.turnBusted && state.phase === "playing") {
            processActiveHumanDart(d, true);
        }
    });

    if (state.phase === "playing" && !state.turnBusted && state.currentTurnDarts.length < 3) {
        updateBoardBadge("ready", false);
        updateScoreboardUI();
        document.getElementById("turnStatusMessage").textContent =
            `Pfeil ${targetIdx + 1} eingetragen (${savedDarts.length}/3 Darts)`;
    }
}

/* ---------- Bot-Zug (wartet auf Herausziehen der Spieler-Pfeile) ---------- */
function switchToBotTurn() {
    pushUndoSnapshot();
    if (checkMaxRoundsReached()) return;

    state.activePlayer = "bot";
    state.currentTurnDarts = [];

    if (state.waitingForTakeout || state.lastBoardThrowsCount > 0) {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateScoreboardUI();
        document.getElementById("turnStatusMessage").textContent =
            "Bitte Pfeile ziehen – danach wirft der Bot!";
        return;
    }

    updateScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Bot wirft...";
    setTimeout(() => executeBotTurn(), 800);
}

function formatPointsAsDartLabel(pts, isDoubleFinish = false) {
    if (pts <= 0) return "MISS";
    if (pts === 50) return "DBULL";
    if (pts === 25) return "SBULL";
    if (isDoubleFinish && pts <= 40 && pts % 2 === 0) return `D${pts / 2}`;
    if (pts <= 20) return `S${pts}`;
    if (pts % 3 === 0 && pts <= 60) return `T${pts / 3}`;
    if (pts % 2 === 0 && pts <= 40) return `D${pts / 2}`;
    return "S20";
}

function executeBotTurn() {
    if (state.phase !== "playing" || state.activePlayer !== "bot" || isTwoPlayerMode() || state.waitingForTakeout) return;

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
    state.botLegPoints += scored;
    state.botLegDarts += dartsUsed;
    state.botLastTurnText = busted ? "BUST" : (checkedOut ? `${scored} (Check)` : String(scored));

    pushChalkRow("bot", busted ? "BUST" : scored, state.botRemaining, state.botLegDarts, checkedOut);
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
    if (isTwoPlayerMode()) return;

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
    const winnerLabel = getPlayerLabel(winner);
    const infoText = byRoundLimit ? "Rundenlimit erreicht!" : `${winnerLabel} checkt das Leg!`;
    document.getElementById("turnStatusMessage").textContent = `${infoText} Nächstes Leg startet...`;

    const needsTakeoutBeforeNextLeg = !byRoundLimit && (winner === "user" || isTwoPlayerMode());

    setTimeout(() => {
        beginNewLeg(state.legStarter, needsTakeoutBeforeNextLeg);
    }, 1300);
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
        : (isTwoPlayerMode() ? `${config.p1Name} vs. ${config.p2Name}`
        : (config.opponentType === "ghost" ? `Ghost (${config.botAvg} Avg)` : `Bot (${config.botAvg} Avg)`));

    const scoreLine = isSolo
        ? `${state.userLegs} Leg(s) gespielt`
        : (config.matchMode === "sets" ? `${state.userSets}:${state.botSets} Sets` : `${state.userLegs}:${state.botLegs} Legs`);

    const entry = {
        timestamp: Date.now(),
        date: new Date().toLocaleString("de-DE"),
        startPoints: config.startPoints,
        inOutMode: config.inOutMode,
        isSolo,
        isTwoPlayer: isTwoPlayerMode(),
        p1Name: config.p1Name,
        p2Name: config.p2Name,
        opponent: opponentName,
        won: isSolo ? null : (matchWinner === "user"),
        winnerWho: matchWinner,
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

    if (!isTwoPlayerMode()) {
        const history = JSON.parse(localStorage.getItem("x01MatchHistory") || "[]");
        history.push(entry);
        localStorage.setItem("x01MatchHistory", JSON.stringify(history));
    }

    state.pendingEndSummary = entry;

    const humanFinished = state.activePlayer === "user" || isTwoPlayerMode();
    if (humanFinished && state.lastBoardThrowsCount > 0) {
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
    document.getElementById("endMatchSub").textContent = `${entry.startPoints} • ${entry.opponent.toUpperCase()} (${entry.resultText})`;
    const titleEl = document.getElementById("endMatchWinner");

    if (entry.isSolo) {
        titleEl.textContent = "SOLO-SESSION BEENDET!";
        titleEl.style.color = "#8ec5ff";
    } else if (entry.isTwoPlayer) {
        const winName = entry.winnerWho === "user" ? entry.p1Name : entry.p2Name;
        titleEl.textContent = `${winName.toUpperCase()} GEWINNT!`;
        titleEl.style.color = "var(--accent-green-bright)";
    } else {
        titleEl.textContent = entry.won ? "DU GEWINNST DAS MATCH!" : "BOT GEWINNT DAS MATCH";
        titleEl.style.color = entry.won ? "var(--accent-green-bright)" : "#ff8585";
    }

    const leftTitle = entry.isTwoPlayer ? `${entry.p1Name.toUpperCase()} AVG` : "DEIN 3-DART-AVG";
    const rightTitle = entry.isTwoPlayer ? `${entry.p2Name.toUpperCase()} AVG` : "CHECKOUT-QUOTE";
    const rightValue = entry.isTwoPlayer ? `${entry.botAvg.toFixed(1)}` : `${entry.checkoutPct.toFixed(1)}%`;

    document.getElementById("endSummaryGrid").innerHTML = `
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">${leftTitle}</div>
            <div style="font-size:24px; font-weight:700; color:var(--accent-gold);">${entry.userAvg.toFixed(1)}</div>
        </div>
        <div class="summary-box">
            <div class="sec-label" style="text-align:center;">${rightTitle}</div>
            <div style="font-size:24px; font-weight:700; color:var(--accent-green-bright);">${rightValue}</div>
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

    const footText = config.matchMode === "legs" ? `Best of ${config.targetLegs * 2 - 1} Legs`
        : (config.matchMode === "sets" ? `First to ${config.targetSets} Sets` : "");
    const f1 = document.getElementById("chalkFootUser");
    const f2 = document.getElementById("chalkFootBot");
    if (f1) f1.textContent = footText;
    if (f2) f2.textContent = footText;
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

    if (isTwoPlayerMode()) {
        for (let i = 0; i < 3; i++) {
            const p2El = document.getElementById(`p2Dart${i + 1}`);
            if (!p2El) continue;
            if (state.activePlayer === "bot") {
                p2El.textContent = formatNormalDartText(state.currentTurnDarts[i]);
            } else {
                p2El.textContent = state.botLastDartsLabels[i] || "-";
            }
        }
    } else {
        for (let i = 0; i < 3; i++) {
            const bDartEl = document.getElementById(`botDart${i + 1}`);
            if (bDartEl) bDartEl.textContent = state.botLastDartsLabels[i] || "-";
        }
    }

    const canEditSlot = state.phase === "playing" && (
        state.activePlayer === "user" || (isTwoPlayerMode() && state.activePlayer === "bot")
    );

    for (let i = 0; i < 3; i++) {
        const box = document.getElementById(`throwBox${i + 1}`);
        const val = document.getElementById(`throw${i + 1}`);
        const d = state.currentTurnDarts[i];
        box.classList.toggle("editable", canEditSlot);
        val.textContent = d ? formatNormalDartText(d) : "-";
    }

    const undoBtn = document.getElementById("undoLastDartBtn");
    if (undoBtn) {
        const canUndo = state.phase === "playing" && (
            userUndoStack.length > 0 ||
            state.currentTurnDarts.length > 0 ||
            state.chalkUserRows.length > 0 ||
            state.chalkBotRows.length > 0
        );
        undoBtn.disabled = !canUndo;
    }

    const nextBtn = document.getElementById("manualNextBtn");
    if (nextBtn) {
        nextBtn.style.display = state.phase === "playing" ? "inline-flex" : "none";
    }

    renderChalkboard();
}

function buildChalkTableHtml(rows) {
    let html = `
        <div class="cb-row">
            <div class="cb-cell"></div>
            <div class="cb-cell start-score">${config.startPoints}</div>
            <div class="cb-cell dart-counter"></div>
        </div>
    `;

    rows.forEach((r, idx) => {
        const isLastRow = idx === rows.length - 1;
        const strikeClass = !isLastRow ? " struck" : "";
        const finishClass = r.isFinish ? " finish-win" : "";
        html += `
            <div class="cb-row">
                <div class="cb-cell${strikeClass}${finishClass}">${r.pointsText}</div>
                <div class="cb-cell${strikeClass}${finishClass}">${r.scoreAfter}</div>
                <div class="cb-cell dart-counter">${r.dartsTotal}</div>
            </div>
        `;
    });

    return html;
}

function renderChalkboard() {
    const userList = document.getElementById("chalkboardListUser");
    const botList = document.getElementById("chalkboardListBot");
    if (userList) userList.innerHTML = buildChalkTableHtml(state.chalkUserRows);
    if (botList) botList.innerHTML = buildChalkTableHtml(state.chalkBotRows);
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