"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const DARTBOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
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
let completedLegsDetail = [];
let currentLegRecord = null;
let matchStartedAt = Date.now();

const gsUiState = {
    summary: null,
    selectedLeg: "all",
    rightTab: "throws",
    boardMode: "heatmap"
};

let state = {
    phase: "setup",
    bullStep: "user_throw",
    bullNextStarter: null,
    userBullScore: null,
    botBullScore: null,

    waitingForTakeout: false,
    awaitingLegTakeout: false,
    awaitingEndTakeout: false,
    pendingEndSummary: null,
    lastBoardThrowsCount: 0,

    activePlayer: "user",
    legStarter: "user",
    legNumber: 1,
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

function createLegDetailSkeleton(legNum, starter) {
    return {
        legNumber: legNum,
        starter,
        winner: null,
        user: {
            darts: 0,
            points: 0,
            first9Darts: 0,
            first9Points: 0,
            checkoutAttempts: 0,
            checkoutHits: 0,
            highestFinish: 0,
            count60Plus: 0,
            count80Plus: 0,
            count100Plus: 0,
            count140Plus: 0,
            count180: 0,
            won: false,
            throws: [],
            turns: []
        },
        bot: {
            darts: 0,
            points: 0,
            first9Darts: 0,
            first9Points: 0,
            checkoutAttempts: 0,
            checkoutHits: 0,
            highestFinish: 0,
            count60Plus: 0,
            count80Plus: 0,
            count100Plus: 0,
            count140Plus: 0,
            count180: 0,
            won: false,
            throws: [],
            turns: []
        }
    };
}

function extractDartCoords(dart, parsed) {
    const rawX = typeof dart.coordsX === "number"
        ? dart.coordsX
        : (Array.isArray(dart.coords) && typeof dart.coords[0] === "number" ? dart.coords[0] : null);
    const rawY = typeof dart.coordsY === "number"
        ? dart.coordsY
        : (Array.isArray(dart.coords) && typeof dart.coords[1] === "number" ? dart.coords[1] : null);

    if (rawX !== null && rawY !== null) {
        return { coordsX: rawX, coordsY: rawY };
    }

    if (parsed.mult === 0 || parsed.num === 0) {
        const ang = Math.random() * Math.PI * 2;
        const r = 1.06 + Math.random() * 0.08;
        return { coordsX: Math.cos(ang) * r, coordsY: Math.sin(ang) * r };
    }

    if (parsed.num === 25) {
        const ang = Math.random() * Math.PI * 2;
        const r = parsed.mult === 2 ? Math.random() * 0.025 : 0.045 + Math.random() * 0.04;
        return { coordsX: Math.cos(ang) * r, coordsY: Math.sin(ang) * r };
    }

    const idx = DARTBOARD_ORDER.indexOf(parsed.num);
    const deg = idx >= 0 ? 90 - idx * 18 : 90;
    const rad = ((deg + (Math.random() - 0.5) * 10) * Math.PI) / 180;
    let r = 0.72;
    if (parsed.mult === 2) r = 0.968 + (Math.random() - 0.5) * 0.02;
    else if (parsed.mult === 3) r = 0.598 + (Math.random() - 0.5) * 0.02;
    else r = Math.random() < 0.5 ? 0.34 + Math.random() * 0.14 : 0.72 + Math.random() * 0.14;

    return { coordsX: Math.cos(rad) * r, coordsY: Math.sin(rad) * r };
}

function recordLegTurnSummary(who, scored, remainingAfter, totalDarts, wonLeg = false) {
    if (!currentLegRecord) return;
    const p = currentLegRecord[who];
    if (!p) return;

    p.turns.push({
        scored,
        remainingAfter,
        totalDarts,
        won: Boolean(wonLeg)
    });

    if (scored >= 60) p.count60Plus += 1;
    if (scored >= 80) p.count80Plus += 1;
    if (scored >= 100) p.count100Plus += 1;
    if (scored >= 140) p.count140Plus += 1;
    if (scored === 180) p.count180 += 1;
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
                const dart = throws[state.lastBoardThrowsCount];
                state.lastBoardThrowsCount++;
                processActiveHumanDart(dart);
            }
            if (state.waitingForTakeout || state.awaitingLegTakeout || state.awaitingEndTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    if (state.waitingForTakeout || state.awaitingLegTakeout || state.awaitingEndTakeout) {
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

            if (state.awaitingLegTakeout) {
                state.awaitingLegTakeout = false;
                beginNewLeg(state.legStarter, false);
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

            if (state.phase === "bull_off" && state.bullStep === "pdc_takeout") {
                state.bullStep = state.bullNextStarter || "user_throw";
                state.bullNextStarter = null;
                document.getElementById("bullUserResult").textContent = "-";
                document.getElementById("bullBotResult").textContent = "-";
                document.getElementById("bullOffOutcome").textContent = "";
                document.getElementById("bullOffInstruction").textContent = state.bullStep === "p2_throw"
                    ? `Stechen: ${config.p2Name} wirft zuerst 1 Dart auf Bull!`
                    : "Stechen: Wirf erneut 1 Dart auf das Bullseye!";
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
    snapshot.awaitingLegTakeout = false;
    snapshot.awaitingEndTakeout = false;
    snapshot.pendingEndSummary = null;
    userUndoStack.push({
        stateSnap: snapshot,
        legSnap: currentLegRecord ? JSON.parse(JSON.stringify(currentLegRecord)) : null
    });
    if (userUndoStack.length > 50) userUndoStack.shift();
}

function undoLastUserThrow() {
    if (state.phase !== "playing" || state.awaitingLegTakeout) return;

    if (userUndoStack.length > 0) {
        const entry = userUndoStack.pop();
        const prev = entry.stateSnap ? entry.stateSnap : entry;
        if (entry.legSnap) {
            currentLegRecord = entry.legSnap;
        }
        const keepBoardThrowsCount = state.lastBoardThrowsCount;

        state = prev;
        state.phase = "playing";
        state.waitingForTakeout = false;
        state.awaitingLegTakeout = false;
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
        if (currentLegRecord && currentLegRecord[state.activePlayer] && currentLegRecord[state.activePlayer].throws.length > 0) {
            currentLegRecord[state.activePlayer].throws.pop();
        }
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
    if (state.phase !== "playing" || state.awaitingLegTakeout) return;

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
            if (currentLegRecord) {
                currentLegRecord.user.darts = state.userLegDarts;
                currentLegRecord.user.points = state.userLegPoints;
                currentLegRecord.user.first9Darts = state.userFirst9Darts;
                currentLegRecord.user.first9Points = state.userFirst9Points;
                recordLegTurnSummary("user", turnScored, state.userRemaining, state.userLegDarts, false);
            }
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += dartsInTurn;
            state.botLegPoints += turnScored;
            state.botLegDarts += dartsInTurn;
            state.botLastTurnText = String(turnScored);
            pushChalkRow("bot", turnScored, state.botRemaining, state.botLegDarts, false);
            if (currentLegRecord) {
                currentLegRecord.bot.darts = state.botLegDarts;
                currentLegRecord.bot.points = state.botLegPoints;
                recordLegTurnSummary("bot", turnScored, state.botRemaining, state.botLegDarts, false);
            }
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
        botPanel.style.display = "flex";
        chalkBot.style.display = "flex";
        updatePlayerHeaderLabels();
        const b1 = document.getElementById("bullP1Name");
        const b2 = document.getElementById("bullP2Name");
        if (b1) b1.textContent = isTwoPlayerMode() ? config.p1Name.toUpperCase() : "DU";
        if (b2) b2.textContent = getPlayerLabel("bot").toUpperCase();
    }

    matchStartedAt = Date.now();
    completedLegsDetail = [];
    currentLegRecord = null;
    userUndoStack = [];
    state.legNumber = 1;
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
    state.awaitingLegTakeout = false;
    state.awaitingEndTakeout = false;

    document.getElementById("setupScreen").style.display = "none";
    const postScreen = document.getElementById("postMatchStatsScreen");
    if (postScreen) postScreen.style.display = "none";

    if (!isSolo && config.bullOff !== "off") {
        startBullOffPhase();
    } else {
        state.legStarter = "user";
        beginNewLeg("user", false);
    }
}

function evaluateBullDartResult(dart, parsed) {
    const coords = extractDartCoords(dart, parsed);
    const distMm = Number((Math.hypot(coords.coordsX, coords.coordsY) * 170).toFixed(1));

    let tag = `${distMm.toFixed(1)} mm`;
    if (distMm <= 6.35) {
        tag = `DBULL (${distMm.toFixed(1)} mm)`;
    } else if (distMm <= 16.0) {
        tag = `SBULL (${distMm.toFixed(1)} mm)`;
    } else if (parsed.rawName && parsed.rawName !== "MISS") {
        tag = `${distMm.toFixed(1)} mm (${parsed.rawName})`;
    }

    return { distMm, label: tag };
}

/* ---------- Bull-Off ---------- */
function startBullOffPhase() {
    state.phase = "bull_off";
    state.bullStep = "user_throw";
    state.userBullScore = null;
    state.botBullScore = null;
    state.bullNextStarter = null;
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
    const parsed = parseDartData(dart);
    const { distMm, label } = evaluateBullDartResult(dart, parsed);

    if (who === "user") {
        state.userBullScore = distMm;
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
                    `${config.p2Name}: Wirf jetzt deinen Bull-Off Dart (Pfeil von Spieler 1 bleibt stecken)!`;
            }
        } else if (config.bullOff === "wdf") {
            state.bullStep = "wdf_takeout";
            state.waitingForTakeout = true;
            updateBoardBadge("takeout", true);
            document.getElementById("bullOffInstruction").textContent =
                "WDF-Regel: Bitte deinen Pfeil ziehen, danach wirft der Bot!";
        } else {
            resolveBotBullOff();
        }
    } else {
        state.botBullScore = distMm;
        document.getElementById("bullBotResult").textContent = label;
        finishBullOffComparison();
    }
}

function resolveBotBullOff() {
    state.bullStep = "bot_throw";
    const skill = Math.min(1, Math.max(0.1, config.botAvg / 100));
    const r = Math.random();
    let botMm = 0;

    if (r < skill * 0.25) {
        botMm = Number((Math.random() * 6.35).toFixed(1));
    } else if (r < skill * 0.6) {
        botMm = Number((6.4 + Math.random() * 9.6).toFixed(1));
    } else {
        botMm = Number((16.5 + (1 - skill) * 45 + Math.random() * 25).toFixed(1));
    }

    let botLabel = `${botMm.toFixed(1)} mm`;
    if (botMm <= 6.35) botLabel = `DBULL (${botMm.toFixed(1)} mm)`;
    else if (botMm <= 16.0) botLabel = `SBULL (${botMm.toFixed(1)} mm)`;

    state.botBullScore = botMm;
    document.getElementById("bullBotResult").textContent = botLabel;
    finishBullOffComparison();
}

function finishBullOffComparison() {
    const p1Title = isTwoPlayerMode() ? config.p1Name : "Du";
    const p2Title = isTwoPlayerMode() ? config.p2Name : "Der Bot";
    const diffMm = Math.abs(state.userBullScore - state.botBullScore);

    if (diffMm < 3.0) {
        document.getElementById("bullOffOutcome").textContent =
            `Differenz nur ${diffMm.toFixed(1)} mm (< 3.0 mm) – Stechen!`;

        if (config.bullOff === "pdc") {
            state.bullStep = "pdc_takeout";
            state.bullNextStarter = isTwoPlayerMode() ? "p2_throw" : "user_throw";
            state.waitingForTakeout = true;
            updateBoardBadge("takeout", true);
            document.getElementById("bullOffInstruction").textContent =
                "PDC-Regel: Bitte Pfeile ziehen für das Stechen!";
        } else {
            setTimeout(() => {
                state.bullStep = "user_throw";
                state.userBullScore = null;
                state.botBullScore = null;
                state.waitingForTakeout = false;
                document.getElementById("bullUserResult").textContent = "-";
                document.getElementById("bullBotResult").textContent = "-";
                document.getElementById("bullOffInstruction").textContent =
                    `Stechen: ${p1Title} wirft erneut 1 Dart auf Bull!`;
            }, 1500);
        }
        return;
    }

    const p1Won = state.userBullScore < state.botBullScore;
    state.legStarter = p1Won ? "user" : "bot";
    document.getElementById("bullOffOutcome").textContent = p1Won
        ? `${p1Title} ist näher dran (${state.userBullScore.toFixed(1)} mm vs. ${state.botBullScore.toFixed(1)} mm) und beginnt!`
        : `${p2Title} ist näher dran (${state.botBullScore.toFixed(1)} mm vs. ${state.userBullScore.toFixed(1)} mm) und beginnt!`;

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
    state.legStarter = config.opponentType === "solo" ? "user" : starter;
    state.activePlayer = state.legStarter;
    state.roundNumber = 1;
    state.awaitingLegTakeout = false;

    currentLegRecord = createLegDetailSkeleton(state.legNumber, state.legStarter);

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
    const coords = extractDartCoords(dart, parsed);
    const needsDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";

    const remBefore = who === "user" ? state.userRemaining : state.botRemaining;
    const openedBefore = who === "user" ? state.userOpened : state.botOpened;
    const wasDoubleAttempt = isCheckoutAttemptBeforeDart(remBefore, openedBefore);

    if (wasDoubleAttempt && currentLegRecord && currentLegRecord[who]) {
        currentLegRecord[who].checkoutAttempts += 1;
    }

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

    const dartEntry = {
        rawName: parsed.rawName,
        segmentName: parsed.rawName,
        num: parsed.num,
        segmentNumber: parsed.num,
        mult: parsed.mult,
        multiplier: parsed.mult,
        points: countedPoints,
        validIn,
        bust: isBust,
        wasDoubleAttempt,
        coordsX: coords.coordsX,
        coordsY: coords.coordsY
    };

    state.currentTurnDarts.push(dartEntry);
    if (currentLegRecord && currentLegRecord[who]) {
        currentLegRecord[who].throws.push(dartEntry);
    }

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
            if (currentLegRecord) {
                currentLegRecord.user.darts = state.userLegDarts;
                currentLegRecord.user.points = state.userLegPoints;
                currentLegRecord.user.first9Darts = state.userFirst9Darts;
                currentLegRecord.user.first9Points = state.userFirst9Points;
                currentLegRecord.user.turns.push({
                    scored: 0,
                    remainingAfter: state.userRemaining,
                    totalDarts: state.userLegDarts,
                    bust: true
                });
            }
        } else {
            state.botRemaining = state.turnStartRemaining;
            state.botOpened = state.turnStartOpened;
            state.botLegDarts += dartsUsed;
            state.botTotalDarts += dartsUsed;
            state.botLastTurnText = "BUST";
            state.botLastDartsLabels = [0, 1, 2].map(i => formatNormalDartText(state.currentTurnDarts[i]));
            pushChalkRow("bot", "BUST", state.botRemaining, state.botLegDarts, false);
            if (currentLegRecord) {
                currentLegRecord.bot.darts = state.botLegDarts;
                currentLegRecord.bot.points = state.botLegPoints;
                currentLegRecord.bot.turns.push({
                    scored: 0,
                    remainingAfter: state.botRemaining,
                    totalDarts: state.botLegDarts,
                    bust: true
                });
            }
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
            if (currentLegRecord) {
                currentLegRecord.user.darts = state.userLegDarts;
                currentLegRecord.user.points = state.userLegPoints;
                currentLegRecord.user.first9Darts = state.userFirst9Darts;
                currentLegRecord.user.first9Points = state.userFirst9Points;
                currentLegRecord.user.checkoutHits += 1;
                currentLegRecord.user.won = true;
                if (turnScored > currentLegRecord.user.highestFinish) {
                    currentLegRecord.user.highestFinish = turnScored;
                }
                recordLegTurnSummary("user", turnScored, 0, state.userLegDarts, true);
            }
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += dartsInTurn;
            state.botLegPoints += turnScored;
            state.botLegDarts += dartsInTurn;
            state.botLastTurnText = `${turnScored} (Check)`;
            state.botLastDartsLabels = [0, 1, 2].map(i => formatNormalDartText(state.currentTurnDarts[i]));
            pushChalkRow("bot", turnScored, 0, state.botLegDarts, true);
            if (currentLegRecord) {
                currentLegRecord.bot.darts = state.botLegDarts;
                currentLegRecord.bot.points = state.botLegPoints;
                currentLegRecord.bot.checkoutHits += 1;
                currentLegRecord.bot.won = true;
                if (turnScored > currentLegRecord.bot.highestFinish) {
                    currentLegRecord.bot.highestFinish = turnScored;
                }
                recordLegTurnSummary("bot", turnScored, 0, state.botLegDarts, true);
            }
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
            if (currentLegRecord) {
                currentLegRecord.user.darts = state.userLegDarts;
                currentLegRecord.user.points = state.userLegPoints;
                currentLegRecord.user.first9Darts = state.userFirst9Darts;
                currentLegRecord.user.first9Points = state.userFirst9Points;
                recordLegTurnSummary("user", turnScored, state.userRemaining, state.userLegDarts, false);
            }
        } else {
            state.botTotalPoints += turnScored;
            state.botTotalDarts += 3;
            state.botLegPoints += turnScored;
            state.botLegDarts += 3;
            state.botLastTurnText = String(turnScored);
            pushChalkRow("bot", turnScored, state.botRemaining, state.botLegDarts, false);
            if (currentLegRecord) {
                currentLegRecord.bot.darts = state.botLegDarts;
                currentLegRecord.bot.points = state.botLegPoints;
                recordLegTurnSummary("bot", turnScored, state.botRemaining, state.botLegDarts, false);
            }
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
    const canEdit = state.phase === "playing" && !state.awaitingLegTakeout && (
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

    if (currentLegRecord && currentLegRecord[who] && oldDartsCount > 0) {
        currentLegRecord[who].throws.splice(-oldDartsCount);
    }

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
            if (currentLegRecord && currentLegRecord.user.turns.length > 0) currentLegRecord.user.turns.pop();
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
            if (currentLegRecord && currentLegRecord.bot.turns.length > 0) currentLegRecord.bot.turns.pop();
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
    if (state.phase !== "playing" || state.activePlayer !== "bot" || isTwoPlayerMode() || state.waitingForTakeout || state.awaitingLegTakeout) return;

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
    if (currentLegRecord) {
        currentLegRecord.bot.darts = state.botLegDarts;
        currentLegRecord.bot.points = state.botLegPoints;
        if (checkedOut) {
            currentLegRecord.bot.won = true;
            currentLegRecord.bot.checkoutHits += 1;
            if (scored > currentLegRecord.bot.highestFinish) {
                currentLegRecord.bot.highestFinish = scored;
            }
        }
        recordLegTurnSummary("bot", busted ? 0 : scored, state.botRemaining, state.botLegDarts, checkedOut);
    }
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
    if (currentLegRecord) {
        currentLegRecord.winner = winner;
        currentLegRecord.user.darts = state.userLegDarts;
        currentLegRecord.user.points = state.userLegPoints;
        currentLegRecord.user.first9Darts = state.userFirst9Darts;
        currentLegRecord.user.first9Points = state.userFirst9Points;
        currentLegRecord.user.won = winner === "user" && !byRoundLimit;
        currentLegRecord.bot.darts = state.botLegDarts;
        currentLegRecord.bot.points = state.botLegPoints;
        currentLegRecord.bot.won = winner === "bot" && !byRoundLimit;
        completedLegsDetail.push(currentLegRecord);
    }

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

    state.legNumber++;
    state.legStarter = config.opponentType === "solo" ? "user" : (state.legStarter === "user" ? "bot" : "user");
    const winnerLabel = getPlayerLabel(winner);
    const infoText = byRoundLimit ? "Rundenlimit erreicht!" : `${winnerLabel} checkt das Leg!`;

    const needsTakeoutBeforeNextLeg = !byRoundLimit && (winner === "user" || isTwoPlayerMode() || state.lastBoardThrowsCount > 0);
    if (needsTakeoutBeforeNextLeg) {
        state.awaitingLegTakeout = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent =
            `${infoText} Bitte Pfeile ziehen – danach startet das nächste Leg!`;
    } else {
        document.getElementById("turnStatusMessage").textContent = `${infoText} Nächstes Leg startet...`;
        setTimeout(() => {
            beginNewLeg(state.legStarter, false);
        }, 1300);
    }
}

function formatDurationMs(ms) {
    const totalSec = Math.max(1, Math.round(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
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

    const nowTs = Date.now();
    const entry = {
        timestamp: nowTs,
        date: new Date(nowTs).toLocaleString("de-DE"),
        durationFormatted: formatDurationMs(nowTs - matchStartedAt),
        startPoints: config.startPoints,
        inOutMode: config.inOutMode,
        matchMode: config.matchMode,
        targetLegs: config.targetLegs,
        targetSets: config.targetSets,
        isSolo,
        isTwoPlayer: isTwoPlayerMode(),
        p1Name: isTwoPlayerMode() ? config.p1Name : "DU",
        p2Name: getPlayerLabel("bot"),
        opponent: opponentName,
        won: isSolo ? null : (matchWinner === "user"),
        winnerWho: matchWinner,
        resultText: scoreLine,
        legsWonUser: state.userLegs,
        legsWonBot: state.botLegs,
        setsWonUser: state.userSets,
        setsWonBot: state.botSets,
        userAvg,
        botAvg,
        checkoutPct,
        userPoints: state.userTotalPoints,
        userDarts: state.userTotalDarts,
        bestCheckout: state.userBestCheck,
        count180: state.userCount180,
        count140Plus: state.userCount140Plus,
        count100Plus: state.userCount100Plus,
        legsDetail: completedLegsDetail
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
    const postScreen = document.getElementById("postMatchStatsScreen");
    if (!postScreen) return;

    document.getElementById("matchInterface").style.display = "none";
    document.getElementById("bullOffScreen").style.display = "none";
    document.getElementById("setupScreen").style.display = "none";
    postScreen.style.display = "block";

    gsUiState.summary = entry;
    gsUiState.selectedLeg = "all";
    gsUiState.rightTab = "throws";
    gsUiState.boardMode = "heatmap";

    const legText = entry.matchMode === "sets"
        ? `First to ${entry.targetSets} Sets`
        : entry.targetLegs === 1
            ? "1 Leg"
            : `First to ${entry.targetLegs} Legs`;
    const outText = (entry.inOutMode === "double_out" || entry.inOutMode === "double_in_out") ? "D-Out" : "S-Out";

    const metaList = document.getElementById("gsMetaList");
    if (metaList) {
        metaList.innerHTML = `
            <div class="gs-meta-item"><span>Modus</span><strong>${entry.startPoints} • ${legText} • ${outText}</strong></div>
            <div class="gs-meta-item"><span>Datum</span><strong>${entry.date}</strong></div>
            <div class="gs-meta-item"><span>Dauer</span><strong>${entry.durationFormatted || "-"}</strong></div>
            <div class="gs-meta-item"><span>Ergebnis</span><strong>${entry.resultText}</strong></div>
        `;
    }

    const legTabsEl = document.getElementById("gsLegTabs");
    if (legTabsEl) {
        const legs = entry.legsDetail || [];
        let html = `<button type="button" class="gs-leg-tab active" onclick="selectGsLeg('all', this)">Alle Legs</button>`;
        legs.forEach((l, idx) => {
            html += `<button type="button" class="gs-leg-tab" onclick="selectGsLeg(${idx}, this)">Leg ${l.legNumber || idx + 1}</button>`;
        });
        legTabsEl.innerHTML = html;
    }

    document.querySelectorAll("#gsSubTabs .gs-subtab").forEach((b, idx) => b.classList.toggle("active", idx === 0));
    document.querySelectorAll("#gsHeatmapModeToggle .gs-mode-btn").forEach((b, idx) => b.classList.toggle("active", idx === 0));
    document.getElementById("gsHeatmapModeToggle").style.display = "flex";
    document.getElementById("gsTabThrows").style.display = "block";
    document.getElementById("gsTabScoring").style.display = "none";
    document.getElementById("gsTabProgression").style.display = "none";

    renderPostMatchStatsView();
}

function closePostMatchStats() {
    state.phase = "setup";
    const postScreen = document.getElementById("postMatchStatsScreen");
    if (postScreen) postScreen.style.display = "none";
    document.getElementById("matchInterface").style.display = "none";
    document.getElementById("bullOffScreen").style.display = "none";
    document.getElementById("setupScreen").style.display = "block";
}

function selectGsLeg(legSelector, btnEl) {
    gsUiState.selectedLeg = legSelector;
    document.querySelectorAll(".gs-leg-tab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderPostMatchStatsView();
}

function stepGsLeg(delta) {
    const entry = gsUiState.summary;
    const legs = (entry && entry.legsDetail) || [];
    if (legs.length === 0) return;

    const currentIdx = gsUiState.selectedLeg === "all" ? 0 : Number(gsUiState.selectedLeg);
    const nextIdx = Math.max(0, Math.min(legs.length - 1, currentIdx + delta));
    if (nextIdx === currentIdx && gsUiState.selectedLeg !== "all") return;

    gsUiState.selectedLeg = nextIdx;
    document.querySelectorAll(".gs-leg-tab").forEach((btn, idx) => {
        btn.classList.toggle("active", idx === nextIdx + 1);
    });
    renderPostMatchStatsView();
}

function switchGsRightTab(tabName, btnEl) {
    gsUiState.rightTab = tabName;
    document.querySelectorAll("#gsSubTabs .gs-subtab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const modeToggle = document.getElementById("gsHeatmapModeToggle");
    if (modeToggle) modeToggle.style.display = tabName === "throws" ? "flex" : "none";

    document.getElementById("gsTabThrows").style.display = tabName === "throws" ? "block" : "none";
    document.getElementById("gsTabScoring").style.display = tabName === "scoring" ? "block" : "none";
    document.getElementById("gsTabProgression").style.display = tabName === "progression" ? "block" : "none";

    renderPostMatchStatsView();
}

function switchGsHeatmapMode(mode, btnEl) {
    gsUiState.boardMode = mode;
    document.querySelectorAll("#gsHeatmapModeToggle .gs-mode-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderPostMatchStatsView();
}

function aggregatePlayerFromLegs(legs, playerKey) {
    let legsWon = 0;
    let darts = 0;
    let points = 0;
    let first9Darts = 0;
    let first9Points = 0;
    let checkoutAttempts = 0;
    let checkoutHits = 0;
    let highestFinish = 0;
    let bestLegDarts = null;
    let count60Plus = 0;
    let count80Plus = 0;
    let count100Plus = 0;
    let count140Plus = 0;
    let count180 = 0;
    const allThrows = [];

    legs.forEach(leg => {
        const p = leg[playerKey];
        if (!p) return;
        if (p.won) {
            legsWon += 1;
            if (bestLegDarts === null || p.darts < bestLegDarts) bestLegDarts = p.darts;
        }
        darts += p.darts || 0;
        points += p.points || 0;
        first9Darts += p.first9Darts || 0;
        first9Points += p.first9Points || 0;
        checkoutAttempts += p.checkoutAttempts || 0;
        checkoutHits += p.checkoutHits || 0;
        if ((p.highestFinish || 0) > highestFinish) highestFinish = p.highestFinish;
        count60Plus += p.count60Plus || 0;
        count80Plus += p.count80Plus || 0;
        count100Plus += p.count100Plus || 0;
        count140Plus += p.count140Plus || 0;
        count180 += p.count180 || 0;
        if (Array.isArray(p.throws)) allThrows.push(...p.throws);
    });

    const avg = darts > 0 ? ((points / darts) * 3).toFixed(2) : "0.00";
    const first9Avg = first9Darts > 0 ? ((first9Points / first9Darts) * 3).toFixed(2) : "0.00";
    const checkoutPct = checkoutAttempts > 0 ? `${((checkoutHits / checkoutAttempts) * 100).toFixed(2)}%` : "0%";

    return {
        legsWon,
        darts,
        points,
        avg,
        first9Avg,
        checkoutPct,
        checkoutRateStr: `${checkoutHits} / ${checkoutAttempts}`,
        highestFinish,
        bestLegDarts,
        count60Plus,
        count80Plus,
        count100Plus,
        count140Plus,
        count180,
        throws: allThrows
    };
}

function renderGsLegBreakdown(entry, leg) {
    const wrap = document.getElementById("gsLegBreakdownWrap");
    if (!wrap) return;

    if (!leg) {
        wrap.style.display = "none";
        wrap.innerHTML = "";
        return;
    }

    wrap.style.display = "block";
    const uTurns = leg.user && Array.isArray(leg.user.turns) ? leg.user.turns : [];
    const bTurns = leg.bot && Array.isArray(leg.bot.turns) ? leg.bot.turns : [];
    const maxTurns = Math.max(uTurns.length, bTurns.length);

    let html = `<div class="gs-breakdown-box"><div class="gs-breakdown-title">Leg-Aufschlüsselung</div>`;

    html += `
        <div class="gs-bd-row">
            <div class="gs-bd-side p1">
                <span>${leg.starter === "user" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
                <span class="gs-bd-rem">${entry.startPoints}</span>
            </div>
            <div class="gs-bd-round">0</div>
            <div class="gs-bd-side p2">
                <span class="gs-bd-rem">${entry.isSolo ? "" : entry.startPoints}</span>
                <span>${!entry.isSolo && leg.starter === "bot" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
            </div>
        </div>
    `;

    for (let i = 0; i < maxTurns; i++) {
        const ut = uTurns[i];
        const bt = bTurns[i];

        const uPtsHtml = ut ? `<span class="gs-bd-pts">${ut.scored}</span>` : `<span></span>`;
        const uRemHtml = ut ? `<span class="gs-bd-rem">${ut.remainingAfter}</span>` : `<span></span>`;
        const bPtsHtml = (!entry.isSolo && bt) ? `<span class="gs-bd-pts">${bt.scored}</span>` : `<span></span>`;
        const bRemHtml = (!entry.isSolo && bt) ? `<span class="gs-bd-rem">${bt.remainingAfter}</span>` : `<span></span>`;

        html += `
            <div class="gs-bd-row">
                <div class="gs-bd-side p1">${uPtsHtml}${uRemHtml}</div>
                <div class="gs-bd-round">${i + 1}</div>
                <div class="gs-bd-side p2">${bRemHtml}${bPtsHtml}</div>
            </div>
        `;
    }

    html += `</div>`;
    wrap.innerHTML = html;
}

function renderPostMatchStatsView() {
    const entry = gsUiState.summary;
    if (!entry) return;

    const allLegs = entry.legsDetail || [];
    const isSingleLeg = gsUiState.selectedLeg !== "all" && Boolean(allLegs[gsUiState.selectedLeg]);
    const activeLegs = isSingleLeg ? [allLegs[gsUiState.selectedLeg]] : allLegs;

    document.getElementById("gsLeftTitle").textContent = isSingleLeg
        ? `STATISTIKEN FÜR LEG ${Number(gsUiState.selectedLeg) + 1}`
        : "STATISTIKEN FÜR ALLE LEGS";

    const p1 = aggregatePlayerFromLegs(activeLegs, "user");
    const p2 = entry.isSolo ? null : aggregatePlayerFromLegs(activeLegs, "bot");

    const headEl = document.getElementById("gsPlayersHead");
    const tableEl = document.getElementById("gsMetricsTable");

    if (entry.isSolo) {
        headEl.className = "gs-players-head solo-head";
        headEl.innerHTML = `
            <div class="gs-p-badge p1">${entry.p1Name}</div>
            <div class="gs-m-label">KENNZAHL</div>
        `;
    } else {
        headEl.className = "gs-players-head";
        headEl.innerHTML = `
            <div class="gs-p-badge p1">${entry.p1Name}</div>
            <div class="gs-m-label">VS</div>
            <div class="gs-p-badge p2">${entry.p2Name}</div>
        `;
    }

    const rows = [
        { label: "Legs gewonnen", v1: p1.legsWon, v2: p2 ? p2.legsWon : "-" },
        { label: "Schnitt", v1: p1.avg, v2: p2 ? p2.avg : "-" },
        { label: "Erster-9-AVG", v1: p1.first9Avg, v2: p2 ? p2.first9Avg : "-" },
        { label: "Checkout", v1: p1.checkoutPct, v2: p2 ? p2.checkoutPct : "-" },
        { label: "Checkout-Rate", v1: p1.checkoutRateStr, v2: p2 ? p2.checkoutRateStr : "-" },
        { label: "Höchstes Finish", v1: p1.highestFinish, v2: p2 ? p2.highestFinish : "-" },
        { label: "Würfe", v1: p1.darts, v2: p2 ? p2.darts : "-" },
        { label: "Bestes Leg", v1: p1.bestLegDarts ?? "-", v2: p2 ? (p2.bestLegDarts ?? "-") : "-" },
        { label: "60+", v1: p1.count60Plus, v2: p2 ? p2.count60Plus : "-" },
        { label: "80+", v1: p1.count80Plus, v2: p2 ? p2.count80Plus : "-" },
        { label: "100+", v1: p1.count100Plus, v2: p2 ? p2.count100Plus : "-" },
        { label: "140+", v1: p1.count140Plus, v2: p2 ? p2.count140Plus : "-" },
        { label: "180", v1: p1.count180, v2: p2 ? p2.count180 : "-" }
    ];

    tableEl.innerHTML = rows.map(r => {
        if (entry.isSolo) {
            return `
                <div class="gs-metric-row solo-row">
                    <div class="gs-m-val p1">${r.v1}</div>
                    <div class="gs-m-label">${r.label}</div>
                </div>
            `;
        }
        return `
            <div class="gs-metric-row">
                <div class="gs-m-val p1">${r.v1}</div>
                <div class="gs-m-label">${r.label}</div>
                <div class="gs-m-val p2">${r.v2}</div>
            </div>
        `;
    }).join("");

    renderGsLegBreakdown(entry, isSingleLeg ? activeLegs[0] : null);

    if (gsUiState.rightTab === "throws") {
        renderGsThrowsAnalysis(entry, p1, p2);
    } else if (gsUiState.rightTab === "scoring") {
        renderGsScoringTab(entry, p1, p2);
    } else if (gsUiState.rightTab === "progression") {
        renderGsProgressionTab(entry, allLegs, activeLegs);
    }
}

function renderGsThrowsAnalysis(entry, p1, p2) {
    const gridEl = document.getElementById("gsBoardsGrid");
    if (!gridEl) return;

    if (entry.isSolo) {
        gridEl.className = "gs-boards-grid solo-boards";
        gridEl.innerHTML = `
            <div class="gs-board-col">
                <div class="gs-board-player-title p1">${entry.p1Name}</div>
                <canvas id="gsBoardCanvas1" class="gs-board-canvas"></canvas>
            </div>
        `;
        drawDartboardWithData("gsBoardCanvas1", p1.throws, gsUiState.boardMode, "#e0a82e");
    } else {
        gridEl.className = "gs-boards-grid";
        gridEl.innerHTML = `
            <div class="gs-board-col">
                <div class="gs-board-player-title p1">${entry.p1Name}</div>
                <canvas id="gsBoardCanvas1" class="gs-board-canvas"></canvas>
            </div>
            <div class="gs-board-col">
                <div class="gs-board-player-title p2">${entry.p2Name}</div>
                <canvas id="gsBoardCanvas2" class="gs-board-canvas"></canvas>
            </div>
        `;
        drawDartboardWithData("gsBoardCanvas1", p1.throws, gsUiState.boardMode, "#e0a82e");
        drawDartboardWithData("gsBoardCanvas2", p2.throws, gsUiState.boardMode, "#60a5fa");
    }

    const noteEl = document.getElementById("gsBoardNote");
    if (noteEl) {
        const modeLabel = gsUiState.boardMode === "heatmap" ? "Wärmekarte" : "Einzelne Trefferpunkte";
        noteEl.textContent = `${p1.throws.length} erfasste Wurf-Koordinaten vom Autodarts-Board (${modeLabel})`;
    }
}

function drawDartboardWithData(canvasId, throwsArr, mode, pointColor) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(200, Math.round(rect.width || 360));
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const doubleOuterR = size * 0.375;
    const doubleInnerR = doubleOuterR * (160 / 170);
    const tripleOuterR = doubleOuterR * (107 / 170);
    const tripleInnerR = doubleOuterR * (97 / 170);
    const singleBullR = doubleOuterR * (16 / 170);
    const bullseyeR = doubleOuterR * (6.35 / 170);
    const numberRingR = size * 0.442;

    ctx.fillStyle = "#121518";
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.485, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 20; i++) {
        const startAng = ((i * 18 - 99) * Math.PI) / 180;
        const endAng = ((i * 18 - 81) * Math.PI) / 180;
        const isEven = i % 2 === 0;

        ctx.fillStyle = isEven ? "#181c20" : "#24292f";
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, doubleInnerR, startAng, endAng);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isEven ? "rgba(201, 42, 42, 0.55)" : "rgba(30, 130, 76, 0.55)";
        ctx.beginPath();
        ctx.arc(cx, cy, doubleOuterR, startAng, endAng);
        ctx.arc(cx, cy, doubleInnerR, endAng, startAng, true);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = isEven ? "rgba(201, 42, 42, 0.55)" : "rgba(30, 130, 76, 0.55)";
        ctx.beginPath();
        ctx.arc(cx, cy, tripleOuterR, startAng, endAng);
        ctx.arc(cx, cy, tripleInnerR, endAng, startAng, true);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = "rgba(244, 236, 220, 0.16)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(startAng) * singleBullR, cy + Math.sin(startAng) * singleBullR);
        ctx.lineTo(cx + Math.cos(startAng) * doubleOuterR, cy + Math.sin(startAng) * doubleOuterR);
        ctx.stroke();

        const midAng = ((i * 18 - 90) * Math.PI) / 180;
        ctx.fillStyle = "#a89f8e";
        ctx.font = "700 12px 'Chakra Petch', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(DARTBOARD_ORDER[i]), cx + Math.cos(midAng) * numberRingR, cy + Math.sin(midAng) * numberRingR);
    }

    [doubleOuterR, doubleInnerR, tripleOuterR, tripleInnerR, singleBullR].forEach(r => {
        ctx.strokeStyle = "rgba(244, 236, 220, 0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
    });

    ctx.fillStyle = "rgba(30, 130, 76, 0.72)";
    ctx.beginPath();
    ctx.arc(cx, cy, singleBullR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(201, 42, 42, 0.85)";
    ctx.beginPath();
    ctx.arc(cx, cy, bullseyeR, 0, Math.PI * 2);
    ctx.fill();

    const validPoints = throwsArr.filter(t => typeof t.coordsX === "number" && typeof t.coordsY === "number");
    if (validPoints.length === 0) return;

    if (mode === "heatmap") {
        const pxSize = Math.round(size * dpr);
        const heatCanvas = document.createElement("canvas");
        heatCanvas.width = pxSize;
        heatCanvas.height = pxSize;
        const hCtx = heatCanvas.getContext("2d");

        validPoints.forEach(pt => {
            const px = (cx + pt.coordsX * doubleOuterR) * dpr;
            const py = (cy - pt.coordsY * doubleOuterR) * dpr;
            const radius = 18 * dpr;
            const grad = hCtx.createRadialGradient(px, py, 1, px, py, radius);
            grad.addColorStop(0, "rgba(0, 0, 0, 0.36)");
            grad.addColorStop(1, "rgba(0, 0, 0, 0)");
            hCtx.fillStyle = grad;
            hCtx.beginPath();
            hCtx.arc(px, py, radius, 0, Math.PI * 2);
            hCtx.fill();
        });

        const imgData = hCtx.getImageData(0, 0, pxSize, pxSize);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
            const alpha = data[i + 3];
            if (alpha > 8) {
                const norm = Math.min(1, alpha / 190);
                let r = 0, g = 0, b = 0;
                if (norm < 0.45) {
                    const t = norm / 0.45;
                    r = Math.round(40 + t * 200);
                    g = Math.round(190 + t * 50);
                    b = Math.round(90 * (1 - t));
                } else {
                    const t = (norm - 0.45) / 0.55;
                    r = 245;
                    g = Math.round(230 * (1 - t));
                    b = 15;
                }
                data[i] = r;
                data[i + 1] = g;
                data[i + 2] = b;
                data[i + 3] = Math.min(215, Math.round(norm * 225));
            }
        }
        hCtx.putImageData(imgData, 0, 0);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(heatCanvas, 0, 0);
        ctx.restore();
    } else {
        validPoints.forEach(pt => {
            const px = cx + pt.coordsX * doubleOuterR;
            const py = cy - pt.coordsY * doubleOuterR;

            ctx.fillStyle = pointColor;
            ctx.beginPath();
            ctx.arc(px, py, 4.2, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = "#0b0d0f";
            ctx.lineWidth = 1.2;
            ctx.stroke();
        });
    }
}

function renderGsScoringTab(entry, p1, p2) {
    const container = document.getElementById("gsScoringContent");
    if (!container) return;

    const categories = [
        { label: "60+", v1: p1.count60Plus, v2: p2 ? p2.count60Plus : 0 },
        { label: "80+", v1: p1.count80Plus, v2: p2 ? p2.count80Plus : 0 },
        { label: "100+", v1: p1.count100Plus, v2: p2 ? p2.count100Plus : 0 },
        { label: "140+", v1: p1.count140Plus, v2: p2 ? p2.count140Plus : 0 },
        { label: "180", v1: p1.count180, v2: p2 ? p2.count180 : 0 }
    ];

    const maxVal = Math.max(1, ...categories.map(c => Math.max(c.v1, c.v2)));

    container.innerHTML = categories.map(cat => {
        const w1 = Math.round((cat.v1 / maxVal) * 100);
        const w2 = Math.round((cat.v2 / maxVal) * 100);

        if (entry.isSolo) {
            return `
                <div class="gs-score-bar-item">
                    <div class="gs-score-bar-head">
                        <span>${cat.label}</span>
                        <span>${cat.v1}x</span>
                    </div>
                    <div class="gs-score-track">
                        <div class="gs-score-fill p1" style="width:${w1}%"></div>
                    </div>
                </div>
            `;
        }

        return `
            <div class="gs-score-bar-item">
                <div class="gs-score-bar-head">
                    <span>${entry.p1Name}: ${cat.v1}</span>
                    <span>${cat.label}</span>
                    <span>${entry.p2Name}: ${cat.v2}</span>
                </div>
                <div class="gs-score-track-dual">
                    <div class="gs-score-fill p1" style="width:${w1}%"></div>
                    <div class="gs-score-fill p2" style="width:${w2}%"></div>
                </div>
            </div>
        `;
    }).join("");
}

function renderGsProgressionTab(entry, allLegs, activeLegs) {
    const canvas = document.getElementById("gsProgressionCanvas");
    const navEl = document.getElementById("gsProgNav");
    const allTitleEl = document.getElementById("gsProgressionAllTitle");
    const titleEl = document.getElementById("gsProgressionTitle");
    const legendEl = document.getElementById("gsProgLegend");
    if (!canvas) return;

    const isSingleLeg = gsUiState.selectedLeg !== "all" && activeLegs.length === 1;

    if (isSingleLeg) {
        const legIdx = Number(gsUiState.selectedLeg);
        if (navEl) navEl.style.display = "flex";
        if (allTitleEl) allTitleEl.style.display = "none";
        if (titleEl) titleEl.textContent = `Leg ${legIdx + 1}`;
        const prevBtn = document.getElementById("gsPrevLegBtn");
        const nextBtn = document.getElementById("gsNextLegBtn");
        if (prevBtn) prevBtn.disabled = legIdx <= 0;
        if (nextBtn) nextBtn.disabled = legIdx >= allLegs.length - 1;
    } else {
        if (navEl) navEl.style.display = "none";
        if (allTitleEl) {
            allTitleEl.style.display = "block";
            allTitleEl.textContent = "3-DART-AVERAGE PRO LEG IM MATCH";
        }
    }

    if (legendEl) {
        legendEl.innerHTML = entry.isSolo
            ? `<span><i class="gs-leg-dot" style="background:#e0a82e;"></i>${entry.p1Name}</span>`
            : `<span><i class="gs-leg-dot" style="background:#4cd987;"></i>${entry.p1Name}</span><span><i class="gs-leg-dot" style="background:#ff7b7b;"></i>${entry.p2Name}</span>`;
    }

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width || 640);
    const height = 280;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const padL = 46, padR = 24, padT = 18, padB = 38;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    if (isSingleLeg) {
        const leg = activeLegs[0];
        const pts1 = [{ darts: 0, rem: entry.startPoints }];
        (leg.user.turns || []).forEach(t => {
            pts1.push({ darts: t.totalDarts, rem: t.remainingAfter });
        });

        const pts2 = [{ darts: 0, rem: entry.startPoints }];
        if (!entry.isSolo) {
            (leg.bot.turns || []).forEach(t => {
                pts2.push({ darts: t.totalDarts, rem: t.remainingAfter });
            });
        }

        const maxDarts = Math.max(3, ...pts1.map(p => p.darts), ...(entry.isSolo ? [0] : pts2.map(p => p.darts)));
        const yMax = entry.startPoints;

        ctx.font = "700 11px 'Chakra Petch', sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (let i = 0; i <= 4; i++) {
            const val = (yMax * i) / 4;
            const y = padT + plotH - (val / yMax) * plotH;
            ctx.strokeStyle = "rgba(244, 236, 220, 0.12)";
            ctx.beginPath();
            ctx.moveTo(padL, y);
            ctx.lineTo(padL + plotW, y);
            ctx.stroke();

            ctx.fillStyle = "#a89f8e";
            ctx.fillText(String(Math.round(val)), padL - 8, y);
        }

        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        for (let d = 0; d <= maxDarts; d += 3) {
            const x = padL + (d / maxDarts) * plotW;
            ctx.fillStyle = "#a89f8e";
            ctx.fillText(String(d), x, padT + plotH + 8);
        }
        ctx.fillStyle = "#a89f8e";
        ctx.fillText("Würfe", padL + plotW / 2, padT + plotH + 24);

        function drawDartSeries(arr, color) {
            if (arr.length === 0) return;
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            arr.forEach((pt, idx) => {
                const x = padL + (pt.darts / maxDarts) * plotW;
                const y = padT + plotH - (pt.rem / yMax) * plotH;
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();

            arr.forEach(pt => {
                const x = padL + (pt.darts / maxDarts) * plotW;
                const y = padT + plotH - (pt.rem / yMax) * plotH;
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y, 3.8, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        drawDartSeries(pts1, "#4cd987");
        if (!entry.isSolo) drawDartSeries(pts2, "#ff7b7b");
        return;
    }

    const series1 = activeLegs.map(l => (l.user.darts > 0 ? Number(((l.user.points / l.user.darts) * 3).toFixed(1)) : 0));
    const series2 = entry.isSolo ? [] : activeLegs.map(l => (l.bot.darts > 0 ? Number(((l.bot.points / l.bot.darts) * 3).toFixed(1)) : 0));
    const xLabels = activeLegs.map((l, idx) => `Leg ${l.legNumber || idx + 1}`);
    const maxAvg = Math.max(60, ...series1, ...series2);
    const yMax = Math.ceil((maxAvg + 10) / 10) * 10;

    ctx.font = "700 11px 'Chakra Petch', sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
        const val = (yMax * i) / 4;
        const y = padT + plotH - (i / 4) * plotH;
        ctx.strokeStyle = "rgba(244, 236, 220, 0.12)";
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = "#a89f8e";
        ctx.fillText(String(Math.round(val)), padL - 8, y);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const totalSteps = Math.max(1, xLabels.length - 1);
    xLabels.forEach((lbl, idx) => {
        const x = xLabels.length === 1 ? padL + plotW / 2 : padL + (idx / totalSteps) * plotW;
        ctx.fillStyle = "#a89f8e";
        ctx.fillText(lbl, x, padT + plotH + 8);
    });

    function drawLegAvgLine(vals, color) {
        if (!vals.length) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        vals.forEach((v, idx) => {
            const x = vals.length === 1 ? padL + plotW / 2 : padL + (idx / Math.max(1, xLabels.length - 1)) * plotW;
            const y = padT + plotH - (v / Math.max(1, yMax)) * plotH;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        vals.forEach((v, idx) => {
            const x = vals.length === 1 ? padL + plotW / 2 : padL + (idx / Math.max(1, xLabels.length - 1)) * plotW;
            const y = padT + plotH - (v / Math.max(1, yMax)) * plotH;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, 4, 0, Math.PI * 2);
            ctx.fill();
        });
    }

    drawLegAvgLine(series1, "#4cd987");
    if (!entry.isSolo) drawLegAvgLine(series2, "#ff7b7b");
}

window.addEventListener("resize", () => {
    const postMatchScreen = document.getElementById("postMatchStatsScreen");
    if (postMatchScreen && postMatchScreen.style.display !== "none" && gsUiState.summary) {
        renderPostMatchStatsView();
    }
});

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

    const showStarter = config.opponentType !== "solo";
    const userStarterEl = document.getElementById("userStarterBadge");
    const botStarterEl = document.getElementById("botStarterBadge");
    if (userStarterEl) {
        userStarterEl.style.display = showStarter && state.legStarter === "user" ? "inline-flex" : "none";
    }
    if (botStarterEl) {
        botStarterEl.style.display = showStarter && state.legStarter === "bot" ? "inline-flex" : "none";
    }

    const isDoubleOut = config.inOutMode === "double_out" || config.inOutMode === "double_in_out";
    document.getElementById("userCheckoutHint").textContent = (isDoubleOut && state.userOpened && CHECKOUT_GUIDE[state.userRemaining])
        ? `Finish: ${CHECKOUT_GUIDE[state.userRemaining]}` : "";
    document.getElementById("botCheckoutHint").textContent = (isDoubleOut && state.botOpened && CHECKOUT_GUIDE[state.botRemaining])
        ? `Finish: ${CHECKOUT_GUIDE[state.botRemaining]}` : "";

    const uMatchAvg = state.userTotalDarts > 0 ? ((state.userTotalPoints / state.userTotalDarts) * 3).toFixed(1) : "0.0";
    const uLegAvg = state.userLegDarts > 0 ? ((state.userLegPoints / state.userLegDarts) * 3).toFixed(1) : "0.0";
    const bMatchAvg = state.botTotalDarts > 0 ? ((state.botTotalPoints / state.botTotalDarts) * 3).toFixed(1) : "0.0";
    const bLegAvg = state.botLegDarts > 0 ? ((state.botLegPoints / state.botLegDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("userMatchAvg").textContent = hideAvgDuringGame ? "•••" : uMatchAvg;
    document.getElementById("userLegAvg").textContent = hideAvgDuringGame ? "•••" : uLegAvg;
    document.getElementById("userDarts").textContent = state.userLegDarts;
    document.getElementById("userLastTurn").textContent = state.userLastTurnText;

    document.getElementById("botMatchAvg").textContent = hideAvgDuringGame ? "•••" : bMatchAvg;
    document.getElementById("botLegAvg").textContent = hideAvgDuringGame ? "•••" : bLegAvg;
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

    const canEditSlot = state.phase === "playing" && !state.awaitingLegTakeout && (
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
        const canUndo = state.phase === "playing" && !state.awaitingLegTakeout && (
            userUndoStack.length > 0 ||
            state.currentTurnDarts.length > 0 ||
            state.chalkUserRows.length > 0 ||
            state.chalkBotRows.length > 0
        );
        undoBtn.disabled = !canUndo;
    }

    const nextBtn = document.getElementById("manualNextBtn");
    if (nextBtn) {
        nextBtn.style.display = (state.phase === "playing" && !state.awaitingLegTakeout) ? "inline-flex" : "none";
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

    requestAnimationFrame(() => {
        if (userList) userList.scrollTop = userList.scrollHeight;
        if (botList) botList.scrollTop = botList.scrollHeight;
    });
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

/* ---------- ADCaller + ADEdart Integration ---------- */
(() => {
    const callCaller = (fn, ...args) => {
        const api = window.ADCaller;
        if (api && typeof api[fn] === "function") api[fn](...args);
    };

    const playFx = (label) => {
        const fx = window.ADEdart;
        if (!fx || !label) return Promise.resolve(false);
        const enabled = typeof fx.isEnabled === "function" ? fx.isEnabled() : fx.mode === "on";
        if (!enabled) return Promise.resolve(false);
        if (typeof fx.playDart === "function") return Promise.resolve(fx.playDart(label)).catch(() => false);
        if (typeof fx.play === "function") return Promise.resolve(fx.play(label)).catch(() => false);
        return Promise.resolve(false);
    };

    let queue = Promise.resolve();
    let legEndedThisTurn = false;

    const runAfterFx = (label, fn) => {
        queue = queue
            .then(() => playFx(label))
            .then(() => { if (fn) fn(); })
            .catch(() => { if (fn) fn(); });
    };

    const origStart = startX01Match;
    startX01Match = function (...args) {
        legEndedThisTurn = false;
        queue = Promise.resolve();
        callCaller("unlock");
        return origStart.apply(this, args);
    };

    const origHumanDart = processActiveHumanDart;
    processActiveHumanDart = function (dart, skipSnapshot = false) {
        const whoBefore = state.activePlayer;
        const countBefore = state.currentTurnDarts.length;
        const startRem = state.turnStartRemaining;
        const wasBustedBefore = state.turnBusted;
        const parsed = parseDartData(dart);

        const res = origHumanDart.call(this, dart, skipSnapshot);

        const added = state.currentTurnDarts.length > countBefore || (!wasBustedBefore && state.turnBusted);
        if (whoBefore !== "user" || !added || skipSnapshot) return res;

        if (legEndedThisTurn) {
            runAfterFx(parsed.rawName, null);
            return res;
        }

        if (!wasBustedBefore && state.turnBusted) {
            runAfterFx(parsed.rawName, () => callCaller("bust"));
        } else if (state.waitingForTakeout && state.currentTurnDarts.length === 3) {
            const scored = Math.max(0, startRem - state.userRemaining);
            runAfterFx(parsed.rawName, () => callCaller("turn", scored));
        } else {
            runAfterFx(parsed.rawName, null);
        }
        return res;
    };

    const origManualNext = confirmManualTurnAdvance;
    confirmManualTurnAdvance = function (...args) {
        const whoBefore = state.activePlayer;
        const startRem = state.turnStartRemaining;
        const dartsCount = state.currentTurnDarts.length;
        const res = origManualNext.apply(this, args);
        if (!legEndedThisTurn && whoBefore === "user" && !state.turnBusted && dartsCount > 0 && dartsCount < 3) {
            runAfterFx(null, () => callCaller("turn", Math.max(0, startRem - state.userRemaining)));
        }
        return res;
    };

    const origLegWon = handleLegWon;
    handleLegWon = function (winner, byRoundLimit = false) {
        legEndedThisTurn = true;
        const res = origLegWon.apply(this, arguments);
        if (!byRoundLimit) {
            runAfterFx(null, () => callCaller("gameShot"));
        }
        queueMicrotask(() => { legEndedThisTurn = false; });
        return res;
    };

    const origBotTurn = executeBotTurn;
    executeBotTurn = function (...args) {
        const prevBotText = state.botLastTurnText;
        const res = origBotTurn.apply(this, args);
        if (!legEndedThisTurn && state.botLastTurnText !== prevBotText) {
            if (state.botLastTurnText === "BUST") {
                runAfterFx(null, () => callCaller("bust"));
            } else {
                const pts = Number.parseInt(String(state.botLastTurnText || ""), 10);
                if (Number.isFinite(pts)) runAfterFx(null, () => callCaller("turn", pts));
            }
        }
        return res;
    };
})();



