"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const TARGET_STREAK = 30;

let config = {
    targetNumber: 20 // 1..20 oder 25 (Bull)
};

let gameState = {
    started: false,
    finished: false,
    waitingForTakeout: false,
    awaitingWinTakeout: false,
    lastBoardThrowsCount: 0,
    currentTurnThrows: [], // { rawName, hit, mult }
    historyThrows: [],     // Alle abgeschlossenen Aufnahmen für lückenlose Neuberechnung
    currentStreak: 0,
    bestStreakInSession: 0,
    totalAttempts: 0,      // Wie viele Anläufe / Resets gebraucht wurden
    totalDartsThrown: 0
};

let editingThrowIndex = null;

ws.onopen = () => updateBoardStatus("ready", false);
ws.onerror = () => updateBoardStatus("disconnected", false);
ws.onclose = () => updateBoardStatus("disconnected", false);

/* ---------- WebSocket mit doppelter Takeout-Sicherheit ---------- */
ws.onmessage = (msg) => {
    if (!gameState.started || gameState.finished) return;
    const event = JSON.parse(msg.data);
    if (!event.data) return;

    if (event.type === "state") {
        const data = event.data;
        const throws = data.throws || [];
        const status = data.status;

        // 1. Warten auf das Herausziehen der Pfeile
        if (gameState.waitingForTakeout || gameState.awaitingWinTakeout) {
            updateBoardStatus("takeout", true);

            // Doppelte Sicherheit: Board muss 0 Pfeile melden UND Status darf nicht mehr "takeout" sein
            if (throws.length === 0 && status !== "takeout") {
                if (gameState.awaitingWinTakeout) {
                    gameState.awaitingWinTakeout = false;
                    gameState.waitingForTakeout = false;
                    completeChallengeWin();
                    return;
                }

                // Aufnahme ins Archiv verschieben und für neue 3 Darts freigeben
                gameState.historyThrows.push(...gameState.currentTurnThrows);
                gameState.currentTurnThrows = [];
                gameState.waitingForTakeout = false;
                gameState.lastBoardThrowsCount = 0;

                if (typeof closeCorrectionModal === "function") closeCorrectionModal();
                updateBoardStatus("ready", false);
                setStatusText("Neue Aufnahme – halte die Serie!");
                updateUI();
            }
            return;
        }

        updateBoardStatus(status, false);

        // 2. Neue Würfe verarbeiten (nur im aktiven Wurfzustand)
        if (status !== "takeout" && throws.length > gameState.lastBoardThrowsCount && gameState.currentTurnThrows.length < 3) {
            while (gameState.lastBoardThrowsCount < throws.length && gameState.currentTurnThrows.length < 3) {
                const newThrow = throws[gameState.lastBoardThrowsCount];
                gameState.lastBoardThrowsCount++;
                processThrow(newThrow);
            }
        }
    }
};

function updateBoardStatus(status, waiting) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (gameState.awaitingWinTakeout) {
        badge.textContent = "30/30! Bitte Pfeile ziehen";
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

/* ---------- Spielstart ---------- */
function startThirtyDartsChallenge(selectedNum) {
    if (selectedNum) config.targetNumber = selectedNum;

    gameState = {
        started: true,
        finished: false,
        waitingForTakeout: false,
        awaitingWinTakeout: false,
        lastBoardThrowsCount: 0,
        currentTurnThrows: [],
        historyThrows: [],
        currentStreak: 0,
        bestStreakInSession: 0,
        totalAttempts: 1,
        totalDartsThrown: 0
    };

    const startEl = document.getElementById("startScreen");
    const gameEl = document.getElementById("gameInterface");
    if (startEl) startEl.style.display = "none";
    if (gameEl) gameEl.style.display = "block";

    setStatusText("Serie gestartet – triff 30x in Folge!");
    updateUI();
}

/* ---------- Wurfauswertung (Single, Double & Triple zählen) ---------- */
function processThrow(throwData) {
    const rawName = throwData.name || throwData.segmentName || "MISS";
    let num = throwData.segmentNumber || 0;
    let mult = throwData.multiplier || 1;

    const upper = rawName.toUpperCase();
    if (upper.includes("BULL") || num === 25 || num === 50) {
        num = 25;
        mult = (upper === "DBULL" || upper === "50" || throwData.segmentNumber === 50 || mult === 2) ? 2 : 1;
    }

    const isHit = evaluateSegmentHit(num, mult, upper);

    gameState.currentTurnThrows.push({
        rawName: rawName,
        hit: isHit,
        mult: isHit ? mult : 0
    });

    recalculateStreakFromAllThrows();

    if (isHit) {
        setStatusText(`TREFFER! Serie steht bei ${gameState.currentStreak} / ${TARGET_STREAK}`);
    } else {
        setStatusText(`DANEBEN (${rawName})! Serie auf 0 zurückgesetzt!`);
        if (typeof triggerMissResetEffect === "function") triggerMissResetEffect();
    }

    updateUI();
    checkTurnAndWinState();
}

function evaluateSegmentHit(num, mult, upperName) {
    if (upperName === "MISS" || upperName.startsWith("M") || mult === 0) return false;
    return num === config.targetNumber; // Single, Double und Triple sind alle gültig
}

/* ---------- Exakte Serien-Berechnung (inkl. Korrektur-Unterstützung) ---------- */
function recalculateStreakFromAllThrows() {
    const allThrows = [...gameState.historyThrows, ...gameState.currentTurnThrows];
    let streak = 0;
    let best = 0;
    let attempts = 1;

    allThrows.forEach((t, idx) => {
        if (t.hit) {
            streak++;
            if (streak > best) best = streak;
        } else {
            streak = 0;
            // Neuer Versuch beginnt nach jedem Fehlwurf (außer am allerletzten Dart ohne Folgewurf)
            if (idx < allThrows.length - 1) attempts++;
        }
    });

    gameState.totalDartsThrown = allThrows.length;
    gameState.currentStreak = streak;
    gameState.bestStreakInSession = best;
    gameState.totalAttempts = attempts;
}

/* ---------- Rundenende & 30er-Sieg prüfen ---------- */
function checkTurnAndWinState() {
    const isTurnComplete = gameState.currentTurnThrows.length === 3;
    const isChallengeWon = gameState.currentStreak >= TARGET_STREAK;

    if (isChallengeWon) {
        gameState.awaitingWinTakeout = true;
        gameState.waitingForTakeout = true;
        updateBoardStatus("takeout", true);
        setStatusText("GESCHAFFT! 30 IN FOLGE! Pfeile ziehen für Auswertung...");
        if (typeof triggerWinCelebration === "function") triggerWinCelebration();
    } else if (isTurnComplete) {
        gameState.waitingForTakeout = true;
        updateBoardStatus("takeout", true);
        setStatusText("Aufnahme beendet – Pfeile ziehen (oder korrigieren)");
    }
}

/* ---------- Pfeilkorrektur ---------- */
function applyArrowCorrection(index, isHit, labelName, mult = 1) {
    if (index < 0 || index >= gameState.currentTurnThrows.length) return;

    gameState.currentTurnThrows[index] = {
        rawName: labelName,
        hit: isHit,
        mult: isHit ? mult : 0
    };

    recalculateStreakFromAllThrows();

    // Prüfen, ob durch Korrektur die 30 erreicht wurden
    if (gameState.currentStreak >= TARGET_STREAK) {
        gameState.awaitingWinTakeout = true;
        gameState.waitingForTakeout = true;
        setStatusText("KORRIGIERT -> 30 IN FOLGE! Pfeile ziehen für Auswertung...");
    } else {
        gameState.awaitingWinTakeout = false;
        setStatusText(`Pfeil ${index + 1} korrigiert • Aktuelle Serie: ${gameState.currentStreak} / ${TARGET_STREAK}`);
    }

    updateUI();
}

/* ---------- Abschluss nach dem Pfeileziehen ---------- */
function completeChallengeWin() {
    if (gameState.finished) return;
    gameState.finished = true;

    const targetLabel = config.targetNumber === 25 ? "BULL" : String(config.targetNumber);
    const now = new Date();

    const entry = {
        timestamp: now.getTime(),
        date: now.toLocaleString("de-DE"),
        target: targetLabel,
        totalDarts: gameState.totalDartsThrown,
        attempts: gameState.totalAttempts,
        bestStreak: gameState.bestStreakInSession
    };

    const history = JSON.parse(localStorage.getItem("thirtyDartsHistory") || "[]");
    history.push(entry);
    localStorage.setItem("thirtyDartsHistory", JSON.stringify(history));

    if (typeof showEndStatsModal === "function") {
        showEndStatsModal(entry);
    }
}

function setStatusText(text) {
    const el = document.getElementById("gameStatusInfo");
    if (el) el.textContent = text;
}

function updateUI() {
    const streakEl = document.getElementById("currentStreak");
    const bestEl = document.getElementById("bestStreak");
    const dartsEl = document.getElementById("totalDarts");
    const attemptsEl = document.getElementById("totalAttempts");

    if (streakEl) streakEl.textContent = `${gameState.currentStreak} / ${TARGET_STREAK}`;
    if (bestEl) bestEl.textContent = gameState.bestStreakInSession;
    if (dartsEl) dartsEl.textContent = gameState.totalDartsThrown;
    if (attemptsEl) attemptsEl.textContent = gameState.totalAttempts;

    for (let i = 0; i < 3; i++) {
        const valEl = document.getElementById(`throw${i + 1}`);
        const t = gameState.currentTurnThrows[i];
        if (valEl) {
            valEl.textContent = t ? (t.hit ? `${t.rawName} ✓` : `${t.rawName} ✗`) : "-";
        }
    }
}