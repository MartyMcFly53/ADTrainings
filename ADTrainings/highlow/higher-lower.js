"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

let config = {
    playerCount: 4,
    playerNames: ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"],
    startLives: 5,
    startLow: 23,
    startHigh: 32,
    targetLegs: 1
};

let undoStack = [];
let corrState = { index: null, num: 20 };
let animFrameId = null;
let displayedScore = 0;

let state = {
    phase: "setup",             // "setup", "playing", "leg_over", "match_over"
    players: [],                // { name, lives, legs, currentScore, lastDarts: ["-", "-", "-"], eliminated }
    activeIdx: 0,
    legStarterIdx: 0,
    low: 23,
    high: 32,
    currentDarts: [],           // { rawName, num, mult, points }
    turnResolved: false,
    lastOutcomeType: "neutral", // "neutral", "safe", "danger", "win180"
    lastOutcomeText: "Wirf deine 3 Darts",
    waitingForTakeout: false,
    lastBoardThrowsCount: 0
};

/* ---------- WebSocket ---------- */
ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

ws.onmessage = (msg) => {
    const event = JSON.parse(msg.data);
    if (!event.data || event.type !== "state") return;

    const data = event.data;
    const throws = data.throws || [];
    const status = data.status;

    if (state.phase !== "playing") {
        updateBoardBadge(status, false);
        return;
    }

    if (!state.waitingForTakeout && !state.turnResolved && state.currentDarts.length < 3) {
        if (throws.length > state.lastBoardThrowsCount) {
            while (
                state.lastBoardThrowsCount < throws.length &&
                state.currentDarts.length < 3 &&
                !state.turnResolved
            ) {
                const dart = throws[state.lastBoardThrowsCount];
                state.lastBoardThrowsCount++;
                processDartThrow(dart);
            }
            if (state.waitingForTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    if (state.waitingForTakeout) {
        updateBoardBadge("takeout", true);
        if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);
            closeCorrection();
            advanceToNextActivePlayer();
        }
        return;
    }

    updateBoardBadge(status, false);
};

function updateBoardBadge(status, waiting) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (waiting || status === "takeout") {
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

/* ---------- Setup ---------- */
function initSetup() {
    const countGrid = document.getElementById("playerCountGrid");
    [2, 3, 4, 5, 6].forEach(cnt => {
        const tile = document.createElement("div");
        tile.className = "choice-tile" + (cnt === config.playerCount ? " selected" : "");
        tile.textContent = `${cnt} SPIELER`;
        tile.onclick = () => {
            config.playerCount = cnt;
            countGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            tile.classList.add("selected");
            renderNameInputs();
        };
        countGrid.appendChild(tile);
    });
    renderNameInputs();
}

function renderNameInputs() {
    const grid = document.getElementById("playerNamesGrid");
    grid.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const wrap = document.createElement("div");
        wrap.className = "name-field";
        wrap.innerHTML = `
            <span>SPIELER ${i + 1}</span>
            <input type="text" id="pName_${i}" maxlength="18" value="${config.playerNames[i] || `Spieler ${i + 1}`}">
        `;
        grid.appendChild(wrap);
    }
}

function startHigherLower() {
    for (let i = 0; i < config.playerCount; i++) {
        const inp = document.getElementById(`pName_${i}`);
        config.playerNames[i] = (inp && inp.value.trim()) ? inp.value.trim() : `Spieler ${i + 1}`;
    }

    config.startLives = Math.max(1, Math.min(15, parseInt(document.getElementById("startLivesInput").value, 10) || 5));
    config.startLow = Math.max(1, Math.min(170, parseInt(document.getElementById("startLowInput").value, 10) || 23));
    config.startHigh = Math.max(config.startLow + 1, Math.min(179, parseInt(document.getElementById("startHighInput").value, 10) || 32));
    config.targetLegs = Math.max(1, Math.min(15, parseInt(document.getElementById("targetLegsInput").value, 10) || 1));

    state.players = [];
    for (let i = 0; i < config.playerCount; i++) {
        state.players.push({
            name: config.playerNames[i],
            lives: config.startLives,
            legs: 0,
            currentScore: 0,
            lastDarts: ["-", "-", "-"],
            eliminated: false
        });
    }

    state.legStarterIdx = 0;
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    startNewLeg();
}

function startNewLeg() {
    undoStack = [];
    state.phase = "playing";
    state.low = config.startLow;
    state.high = config.startHigh;
    state.activeIdx = state.legStarterIdx % state.players.length;
    state.currentDarts = [];
    state.turnResolved = false;
    state.waitingForTakeout = false;
    state.lastBoardThrowsCount = 0;
    state.lastOutcomeType = "neutral";
    state.lastOutcomeText = "Wirf deine 3 Darts";

    state.players.forEach(p => {
        p.lives = config.startLives;
        p.currentScore = 0;
        p.lastDarts = ["-", "-", "-"];
        p.eliminated = false;
    });

    displayedScore = 0;
    updateUI(true);
}

/* ---------- Beschriftungslogik unter der Skala ---------- */
function buildInTurnBannerText(playerName, sum, dartsThrown, low, high) {
    const dartsLeft = 3 - dartsThrown;
    const dartWord = dartsLeft === 1 ? "Dart" : "Darts";

    if (sum > high) {
        if (dartsLeft > 0) {
            return `Bereits über ${high}! Noch ${dartsLeft} ${dartWord} – 180 wäre Sofortsieg`;
        }
        return `Bereits über ${high}! Neues High ist jetzt ${sum}`;
    }

    if (sum < low) {
        if (dartsLeft > 0) {
            return `Aktuell unter ${low} (${sum}) – noch ${dartsLeft} ${dartWord} (auch über ${high} möglich)`;
        }
        return `Unter ${low} (${sum})! Neues Low ist jetzt ${sum}`;
    }

    if (dartsLeft > 0) {
        return `Zwischenstand ${sum} – noch ${dartsLeft} ${dartWord} für < ${low} oder > ${high}`;
    }
    return `Endstand ${sum} liegt zwischen ${low} und ${high}`;
}

/* ---------- Undo & Manueller Weiter-Button ---------- */
function pushUndoSnapshot() {
    if (state.phase !== "playing") return;
    const snap = JSON.parse(JSON.stringify(state));
    snap.waitingForTakeout = false;
    undoStack.push(snap);
    if (undoStack.length > 50) undoStack.shift();
}

function undoLastAction() {
    if (state.phase !== "playing") return;

    if (undoStack.length > 0) {
        const prev = undoStack.pop();
        const keepCount = state.lastBoardThrowsCount;
        state = prev;
        state.waitingForTakeout = false;
        state.lastBoardThrowsCount = Math.max(0, keepCount - 1);
        closeCorrection();
        updateBoardBadge("ready", false);
        updateUI(true);
        return;
    }

    if (state.currentDarts.length > 0) {
        state.currentDarts.pop();
        state.turnResolved = false;
        state.waitingForTakeout = false;
        const p = state.players[state.activeIdx];
        p.currentScore = state.currentDarts.reduce((s, d) => s + d.points, 0);
        p.lastDarts = [0, 1, 2].map(i => state.currentDarts[i] ? state.currentDarts[i].rawName : "-");
        state.lastOutcomeType = "neutral";
        state.lastOutcomeText = state.currentDarts.length === 0
            ? "Wirf deine 3 Darts"
            : buildInTurnBannerText(p.name, p.currentScore, state.currentDarts.length, state.low, state.high);
        closeCorrection();
        updateBoardBadge("ready", false);
        updateUI(true);
    }
}

function manualAdvanceTurn() {
    if (state.phase !== "playing") return;

    if (!state.turnResolved && state.currentDarts.length > 0) {
        evaluateCompletedTurn();
        if (state.phase !== "playing") return;
    }

    state.waitingForTakeout = false;
    state.lastBoardThrowsCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    advanceToNextActivePlayer();
}

/* ---------- Wurf-Auswertung ---------- */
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

function processDartThrow(dart, skipSnapshot = false) {
    if (!skipSnapshot) pushUndoSnapshot();

    const parsed = parseDartData(dart);
    state.currentDarts.push(parsed);

    const p = state.players[state.activeIdx];
    const sum = state.currentDarts.reduce((acc, d) => acc + d.points, 0);
    p.currentScore = sum;
    p.lastDarts = [0, 1, 2].map(i => state.currentDarts[i] ? state.currentDarts[i].rawName : "-");

    // 180 = Sofortsieg!
    if (sum === 180) {
        state.turnResolved = true;
        state.lastOutcomeType = "win180";
        state.lastOutcomeText = `180 MAXIMUM! SOFORTSIEG FÜR ${p.name.toUpperCase()}!`;
        updateUI(false);
        setTimeout(() => {
            if (state.phase === "playing") {
                handleLegWon(state.activeIdx, `${p.name} wirft 180 und gewinnt das Leg sofort!`);
            }
        }, 900);
        return;
    }

    if (state.currentDarts.length < 3) {
        if (sum > state.high || sum < state.low) {
            state.lastOutcomeType = "safe";
        } else {
            state.lastOutcomeType = "danger";
        }
        state.lastOutcomeText = buildInTurnBannerText(p.name, sum, state.currentDarts.length, state.low, state.high);
        updateUI(false);
        return;
    }

    evaluateCompletedTurn();
}

function evaluateCompletedTurn() {
    state.turnResolved = true;
    const p = state.players[state.activeIdx];
    const sum = p.currentScore;

    if (sum === 180) {
        state.lastOutcomeType = "win180";
        state.lastOutcomeText = `180 MAXIMUM! SOFORTSIEG FÜR ${p.name.toUpperCase()}!`;
        updateUI(false);
        setTimeout(() => {
            if (state.phase === "playing") {
                handleLegWon(state.activeIdx, `${p.name} wirft 180 und gewinnt das Leg sofort!`);
            }
        }, 900);
        return;
    }

    if (sum < state.low) {
        state.low = sum;
        state.lastOutcomeType = "safe";
        state.lastOutcomeText = `GESCHAFFT! Neues Low ist jetzt ${state.low} – Pfeile ziehen`;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateUI(false);
        return;
    }

    if (sum > state.high) {
        state.high = sum;
        state.lastOutcomeType = "safe";
        state.lastOutcomeText = `GESCHAFFT! Neues High ist jetzt ${state.high} – Pfeile ziehen`;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateUI(false);
        return;
    }

    // Nicht unterboten und nicht überboten -> 1 Leben Abzug
    p.lives = Math.max(0, p.lives - 1);
    if (p.lives === 0) {
        p.eliminated = true;
        state.lastOutcomeType = "danger";
        state.lastOutcomeText = `NICHT GESCHAFFT (${sum})! ${p.name} hat 0 Leben und ist raus!`;
    } else {
        state.lastOutcomeType = "danger";
        state.lastOutcomeText = `NICHT GESCHAFFT (${sum})! -1 Leben (${p.lives} übrig) – Pfeile ziehen`;
    }

    updateUI(false);

    const alivePlayers = state.players
        .map((pl, idx) => ({ pl, idx }))
        .filter(item => !item.pl.eliminated);

    if (alivePlayers.length === 1) {
        const survivor = alivePlayers[0];
        setTimeout(() => {
            if (state.phase === "playing") {
                handleLegWon(survivor.idx, `${survivor.pl.name} überlebt als letzter Spieler!`);
            }
        }, 950);
        return;
    }

    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
}

function advanceToNextActivePlayer() {
    pushUndoSnapshot();
    const total = state.players.length;
    for (let step = 1; step <= total; step++) {
        const candidateIdx = (state.activeIdx + step) % total;
        if (!state.players[candidateIdx].eliminated) {
            state.activeIdx = candidateIdx;
            break;
        }
    }

    const nextPlayer = state.players[state.activeIdx];
    nextPlayer.currentScore = 0;
    nextPlayer.lastDarts = ["-", "-", "-"];
    state.currentDarts = [];
    state.turnResolved = false;
    state.lastBoardThrowsCount = 0;
    state.lastOutcomeType = "neutral";
    state.lastOutcomeText = `${nextPlayer.name}: Wirf deine 3 Darts`;

    displayedScore = 0;
    updateUI(true);
}

function handleLegWon(winnerIdx, reasonText) {
    const winner = state.players[winnerIdx];
    winner.legs++;

    const matchOver = winner.legs >= config.targetLegs;
    state.phase = matchOver ? "match_over" : "leg_over";
    state.waitingForTakeout = false;
    updateUI(true);

    document.getElementById("winModalSub").textContent = matchOver
        ? `MATCH BEENDET (FIRST TO ${config.targetLegs})`
        : `LEG GEWONNEN (${winner.legs}/${config.targetLegs})`;
    document.getElementById("winModalTitle").textContent = matchOver
        ? `${winner.name.toUpperCase()} GEWINNT DAS MATCH!`
        : `${winner.name.toUpperCase()} GEWINNT DAS LEG!`;
    document.getElementById("winModalReason").textContent = reasonText;

    const actions = document.getElementById("winModalActions");
    if (matchOver) {
        actions.innerHTML = `
            <button type="button" class="start-btn" style="font-size:14px; padding:12px 24px;" onclick="location.reload()">Neues Spiel</button>
        `;
    } else {
        actions.innerHTML = `
            <button type="button" class="next-turn-btn" onclick="continueNextLeg()">Nächstes Leg starten →</button>
        `;
    }

    document.getElementById("winModal").classList.add("open");
}

function continueNextLeg() {
    document.getElementById("winModal").classList.remove("open");
    state.legStarterIdx = (state.legStarterIdx + 1) % state.players.length;
    startNewLeg();
}

/* ---------- Pfeilkorrektur ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing") return;
    corrState.index = idx;
    corrState.num = (state.currentDarts[idx] && state.currentDarts[idx].num) || 20;

    document.getElementById("corrModalTitle").textContent = idx < state.currentDarts.length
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
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyDartCorrection(1)">SINGLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-green-bright);" onclick="applyDartCorrection(2)">DOUBLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyDartCorrection(3)">TRIPLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-red);" onclick="applyDartCorrection(0)">MISS</button>
    `;

    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.index = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyDartCorrection(mult) {
    if (corrState.index === null) return;

    if (state.turnResolved && undoStack.length > 0) {
        const beforeResolve = undoStack.pop();
        const keepCount = state.lastBoardThrowsCount;
        state = beforeResolve;
        state.lastBoardThrowsCount = keepCount;
    }

    const targetIdx = corrState.index;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const saved = state.currentDarts.map(d => ({
        segmentNumber: d.num,
        multiplier: d.mult,
        name: d.rawName
    }));

    const replacement = { segmentNumber: num, multiplier: mult, name: rawName };
    if (targetIdx < saved.length) {
        saved[targetIdx] = replacement;
    } else {
        while (saved.length < targetIdx) {
            saved.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        }
        saved.push(replacement);
    }

    state.currentDarts = [];
    state.turnResolved = false;
    state.waitingForTakeout = false;
    state.players[state.activeIdx].currentScore = 0;
    state.players[state.activeIdx].lastDarts = ["-", "-", "-"];

    closeCorrection();
    saved.forEach(d => {
        if (state.phase === "playing" && !state.turnResolved) {
            processDartThrow(d, true);
        }
    });
}

/* ---------- UI & Halbrunde Balken-Skala (Vorlage) ---------- */
function updateUI(instant) {
    document.getElementById("gameFormatBanner").textContent =
        `HIGHER & LOWER • ${config.startLives} LEBEN • FIRST TO ${config.targetLegs} LEG${config.targetLegs > 1 ? "S" : ""}`;

    const activePlayer = state.players[state.activeIdx];
    document.getElementById("activeTurnBanner").textContent = `Am Zug: ${activePlayer.name}`;
    document.getElementById("displayLow").textContent = `↓ ${state.low}`;
    document.getElementById("displayHigh").textContent = `↑ ${state.high}`;

    // Hinweistext über den Pfeil-Boxen ebenfalls logisch an High > sum anpassen
    const hintEl = document.getElementById("turnHintText");
    if (activePlayer.currentScore > state.high && activePlayer.currentScore < 180) {
        hintEl.textContent = `Bereits über High (${state.high})! 180 = Sofortsieg`;
    } else {
        hintEl.textContent = `Ziel: < ${state.low} oder > ${state.high} (180 = Sofortsieg)`;
    }

    const statusBanner = document.getElementById("gaugeStatusText");
    statusBanner.textContent = state.lastOutcomeText;
    statusBanner.className = "gauge-status-banner " + (state.lastOutcomeType !== "neutral" ? state.lastOutcomeType : "");

    const grid = document.getElementById("playersGrid");
    grid.innerHTML = state.players.map((p, idx) => {
        const isActive = idx === state.activeIdx && !p.eliminated;
        let pipsHtml = "";
        for (let l = 0; l < config.startLives; l++) {
            pipsHtml += `<span class="life-pip${l >= p.lives ? " lost" : ""}"></span>`;
        }
        return `
            <div class="hl-player-card${isActive ? " active-turn" : ""}${p.eliminated ? " eliminated" : ""}">
                <div>
                    <div class="hl-p-top">
                        <span class="hl-legs-tag">LEGS: ${p.legs}/${config.targetLegs}</span>
                        <span style="font-size:11px; font-weight:700; color:${p.eliminated ? "#ff8585" : (isActive ? "var(--accent-green-bright)" : "var(--cream-dim)")};">
                            ${p.eliminated ? "AUSGESCHIEDEN" : (isActive ? "● AKTIV" : `${p.lives} LEBEN`)}
                        </span>
                    </div>
                    <div class="hl-p-name">${p.name}</div>
                    <div class="lives-row">${pipsHtml}</div>
                </div>
                <div>
                    <div class="hl-p-score">${p.currentScore}</div>
                    <div class="hl-p-darts">
                        <div class="hl-mini-dart">${p.lastDarts[0]}</div>
                        <div class="hl-mini-dart">${p.lastDarts[1]}</div>
                        <div class="hl-mini-dart">${p.lastDarts[2]}</div>
                    </div>
                </div>
            </div>
        `;
    }).join("");

    for (let i = 0; i < 3; i++) {
        const el = document.getElementById(`throw${i + 1}`);
        const d = state.currentDarts[i];
        el.textContent = d ? `${d.rawName} (${d.points})` : "-";
    }

    const undoBtn = document.getElementById("undoBtn");
    undoBtn.disabled = state.phase !== "playing" || (undoStack.length === 0 && state.currentDarts.length === 0);

    animateBarGaugeTo(activePlayer.currentScore, instant);
}

function animateBarGaugeTo(targetScore, instant) {
    if (animFrameId) cancelAnimationFrame(animFrameId);

    const startVal = displayedScore;
    if (instant || Math.abs(targetScore - startVal) < 0.05) {
        displayedScore = targetScore;
        drawBarGauge(displayedScore, targetScore);
        return;
    }

    const delta = Math.abs(targetScore - startVal);
    // Langsameres, gut nachvollziehbares Hochzählen (~750ms bis 1150ms)
    const duration = Math.min(1150, Math.max(750, delta * 14));
    const startTime = performance.now();

    const frame = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        // Sanftes Ease-Out, damit man das Hochlaufen deutlich sieht
        const eased = 1 - Math.pow(1 - progress, 2.2);
        displayedScore = startVal + (targetScore - startVal) * eased;

        drawBarGauge(displayedScore, targetScore);

        if (progress < 1) {
            animFrameId = requestAnimationFrame(frame);
        } else {
            displayedScore = targetScore;
            drawBarGauge(displayedScore, targetScore);
        }
    };

    animFrameId = requestAnimationFrame(frame);
}

function drawBarGauge(animVal, finalScore) {
    const canvas = document.getElementById("hlGaugeCanvas");
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width || 440);
    const height = Math.max(210, rect.height || 270);
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height - 28;
    const innerR = Math.min(width * 0.30, height - 92);
    const outerR = innerR + 28;
    const maxScale = 180;
    const barCount = 72; // Viele einzelne radiale Balken im Halbkreis

    const valToAngle = (v) => {
        const clamped = Math.max(0, Math.min(maxScale, v));
        return Math.PI + (clamped / maxScale) * Math.PI;
    };

    // 1. Äußere Markierungsbögen für Low (Orange/Gold) und High (Blau/Emerald) wie auf Vorlage
    const aLow = valToAngle(state.low);
    const aHigh = valToAngle(state.high);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR + 9, Math.PI, Math.max(Math.PI + 0.04, aLow));
    ctx.strokeStyle = "#e0a82e";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, outerR + 9, Math.min(Math.PI * 2 - 0.04, aHigh), Math.PI * 2);
    ctx.strokeStyle = "#3b9eff";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();

    // 2. Einzelne Balken (Segments) im Halbkreis zeichnen
    for (let i = 0; i < barCount; i++) {
        const fracStart = i / barCount;
        const fracMid = (i + 0.5) / barCount;
        const barVal = fracMid * maxScale;
        const ang = Math.PI + fracMid * Math.PI;

        const inDangerZone = barVal >= state.low && barVal <= state.high;
        const isReachedByAnim = barVal <= animVal && animVal > 0.2;

        let color = "#2e3540";
        if (isReachedByAnim) {
            color = animVal >= 180 ? "#e0a82e" : (inDangerZone ? "#ff4d4d" : "#4cd987");
        } else if (inDangerZone) {
            color = "rgba(217, 56, 58, 0.72)";
        } else if (barVal > state.high) {
            color = "rgba(76, 217, 135, 0.24)";
        } else {
            color = "rgba(224, 168, 46, 0.22)";
        }

        const x1 = cx + Math.cos(ang) * innerR;
        const y1 = cy + Math.sin(ang) * innerR;
        const x2 = cx + Math.cos(ang) * outerR;
        const y2 = cy + Math.sin(ang) * outerR;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(3, (Math.PI * innerR) / barCount - 2.2);
        ctx.lineCap = "butt";
        if (isReachedByAnim) {
            ctx.shadowColor = color;
            ctx.shadowBlur = 8;
        }
        ctx.stroke();
        ctx.restore();
    }

    // 3. Skalenwerte entlang des Bogens (0, 30, 60, 90, 120, 150, 180)
    const ticks = [0, 30, 60, 90, 120, 150, 180];
    ctx.font = "700 11px 'Chakra Petch', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    ticks.forEach(t => {
        const ang = valToAngle(t);
        const labelR = innerR - 14;
        const lx = cx + Math.cos(ang) * labelR;
        const ly = cy + Math.sin(ang) * labelR;
        ctx.fillStyle = "#a89f8e";
        ctx.fillText(String(t), lx, ly);
    });

    // 4. Langsam hochzählende große Zahl in der Mitte
    const shownNumber = Math.round(animVal);
    const isSafeZone = shownNumber < state.low || shownNumber > state.high;
    const numberColor = shownNumber === 180
        ? "#e0a82e"
        : (shownNumber === 0 ? "#f4ecdc" : (isSafeZone ? "#4cd987" : "#ff4d4d"));

    ctx.fillStyle = numberColor;
    ctx.font = "700 50px 'Chakra Petch', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(String(shownNumber), cx, cy - 18);

    ctx.fillStyle = "#a89f8e";
    ctx.font = "700 11px 'Chakra Petch', sans-serif";
    ctx.fillText(finalScore === 180 ? "MAXIMUM WIN" : "AUFNAHME", cx, cy + 4);
}

window.addEventListener("resize", () => {
    if (state.phase === "playing" || state.phase === "leg_over" || state.phase === "match_over") {
        drawBarGauge(displayedScore, state.players[state.activeIdx].currentScore);
    }
});

function abortGame() {
    if (state.phase === "setup" || confirm("Aktuelles Higher & Lower Spiel wirklich abbrechen?")) {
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

document.addEventListener("DOMContentLoaded", initSetup);