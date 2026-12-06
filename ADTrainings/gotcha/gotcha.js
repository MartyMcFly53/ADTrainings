"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const STORAGE_NAMES_KEY = "gotcha_player_names_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const PLAYER_COLORS = ["#2dd4bf", "#60a5fa", "#c084fc", "#f472b6", "#fb923c", "#4cd987"];
const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];
const FINISH_THRESHOLD = 170;

function loadSavedNames() {
    try {
        const raw = localStorage.getItem(STORAGE_NAMES_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length === 6) {
                return DEFAULT_NAMES.map((def, i) =>
                    typeof parsed[i] === "string" && parsed[i].trim() !== "" ? parsed[i].trim() : def
                );
            }
        }
    } catch (_) {}
    return [...DEFAULT_NAMES];
}

function saveNamesToStorage(names) {
    try {
        localStorage.setItem(STORAGE_NAMES_KEY, JSON.stringify(names));
    } catch (_) {}
}

let config = {
    playerCount: 3,
    targetMode: 301, // 201 | 301 | 501 | "custom"
    finishRule: "straight", // "straight" | "double_out"
    killRule: "any", // "any" | "behind"
    bustRule: "reset_turn", // "reset_turn" | "subtract_over"
    teamMode: "solo", // "solo" | "teams"
    maxRounds: 0,
    playerNames: loadSavedNames(),
    customTargets: [301, 301, 301, 301, 301, 301]
};

let state = {
    phase: "setup", // "setup" | "playing" | "game_over"
    round: 1,
    activeIdx: 0,
    turnStartScore: 0,
    participants: [], // { name, score, target, color, justKilled }
    currentDarts: [], // { rawName, num, mult, points, killNames }
    turnLocked: false,
    waitingForTakeout: false,
    processedThrowCount: 0,
    lastFeedMessage: ""
};

let undoStack = [];
let corrState = { index: null, num: 20 };

/* ---------- WebSocket ---------- */
ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

ws.onmessage = (msg) => {
    let event;
    try {
        event = JSON.parse(msg.data);
    } catch (_) {
        return;
    }
    if (!event || !event.data || event.type !== "state") return;

    const data = event.data;
    const throws = Array.isArray(data.throws) ? data.throws : [];
    const status = data.status || "ready";

    if (state.phase !== "playing") {
        updateBoardBadge(status, false);
        return;
    }

    if (!state.waitingForTakeout && !state.turnLocked && state.currentDarts.length < 3) {
        if (throws.length > state.processedThrowCount) {
            while (
                state.processedThrowCount < throws.length &&
                state.currentDarts.length < 3 &&
                !state.turnLocked
            ) {
                const dart = throws[state.processedThrowCount];
                state.processedThrowCount++;
                processGotchaDart(dart, false);
            }
        }
    }

    if (state.waitingForTakeout) {
        updateBoardBadge("takeout", true);
        if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.processedThrowCount = 0;
            updateBoardBadge("ready", false);
            closeCorrection();
            advanceToNextPlayer();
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
    countGrid.innerHTML = "";
    [2, 3, 4, 5, 6].forEach(cnt => {
        const tile = document.createElement("div");
        tile.className = "choice-tile" + (cnt === config.playerCount ? " selected" : "");
        tile.textContent = `${cnt} SPIELER`;
        tile.onclick = () => {
            syncNameInputs();
            config.playerCount = cnt;
            countGrid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            tile.classList.add("selected");
            renderNameInputs();
        };
        countGrid.appendChild(tile);
    });
    renderNameInputs();
}

function selectTargetPreset(val, el) {
    syncNameInputs();
    config.targetMode = val;
    document.querySelectorAll("#targetPresetGrid .choice-tile").forEach(t => t.classList.remove("selected"));
    el.classList.add("selected");
    renderNameInputs();
}

function renderNameInputs() {
    const grid = document.getElementById("playerNamesGrid");
    const teamMode = document.getElementById("teamModeSelect").value;
    grid.innerHTML = "";

    for (let i = 0; i < config.playerCount; i++) {
        const currentVal = config.playerNames[i] || DEFAULT_NAMES[i];
        const teamTag = teamMode === "teams" && config.playerCount >= 4
            ? ` • TEAM ${(i % 2) + 1}`
            : "";

        const div = document.createElement("div");
        div.className = "name-field";
        div.innerHTML = `
            <span>SPIELER ${i + 1}${teamTag}</span>
            <input type="text" id="gName_${i}" maxlength="16" value="${currentVal}">
            ${config.targetMode === "custom" ? `
                <div class="custom-target-row">
                    <label>Zielpunkte:</label>
                    <input type="number" id="gTarget_${i}" min="50" max="2000" value="${config.customTargets[i] || 301}">
                </div>
            ` : ""}
        `;

        const inputEl = div.querySelector(`#gName_${i}`);
        inputEl.addEventListener("input", () => {
            config.playerNames[i] = inputEl.value.trim() || DEFAULT_NAMES[i];
            saveNamesToStorage(config.playerNames);
        });

        if (config.targetMode === "custom") {
            const tEl = div.querySelector(`#gTarget_${i}`);
            tEl.addEventListener("input", () => {
                config.customTargets[i] = Math.max(50, Math.min(2000, parseInt(tEl.value, 10) || 301));
            });
        }

        grid.appendChild(div);
    }
}

function syncNameInputs() {
    for (let i = 0; i < 6; i++) {
        const el = document.getElementById(`gName_${i}`);
        if (el) {
            config.playerNames[i] = el.value.trim() || DEFAULT_NAMES[i];
        }
        const tEl = document.getElementById(`gTarget_${i}`);
        if (tEl) {
            config.customTargets[i] = Math.max(50, Math.min(2000, parseInt(tEl.value, 10) || 301));
        }
    }
    saveNamesToStorage(config.playerNames);
}

function openSetupScreen() {
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("gameScreen").style.display = "none";
    document.getElementById("setupScreen").style.display = "block";
    state.phase = "setup";
}

function startGotchaGame() {
    syncNameInputs();
    config.finishRule = document.getElementById("finishRuleSelect").value;
    config.killRule = document.getElementById("killRuleSelect").value;
    config.bustRule = document.getElementById("bustRuleSelect").value;
    config.teamMode = document.getElementById("teamModeSelect").value;
    config.maxRounds = Math.max(0, Math.min(50, parseInt(document.getElementById("maxRoundsInput").value, 10) || 0));

    let participants = [];
    if (config.teamMode === "teams" && config.playerCount >= 4) {
        const t1Members = [];
        const t2Members = [];
        for (let i = 0; i < config.playerCount; i++) {
            const n = config.playerNames[i] || DEFAULT_NAMES[i];
            if (i % 2 === 0) t1Members.push(n);
            else t2Members.push(n);
        }
        const t1Goal = config.targetMode === "custom" ? config.customTargets[0] : Number(config.targetMode);
        const t2Goal = config.targetMode === "custom" ? config.customTargets[1] : Number(config.targetMode);
        participants = [
            { name: `Team 1 (${t1Members.join(" & ")})`, score: 0, target: t1Goal, color: PLAYER_COLORS[0], justKilled: false },
            { name: `Team 2 (${t2Members.join(" & ")})`, score: 0, target: t2Goal, color: PLAYER_COLORS[1], justKilled: false }
        ];
    } else {
        for (let i = 0; i < config.playerCount; i++) {
            const goal = config.targetMode === "custom"
                ? (config.customTargets[i] || 301)
                : Number(config.targetMode);
            participants.push({
                name: config.playerNames[i] || DEFAULT_NAMES[i],
                score: 0,
                target: goal,
                color: PLAYER_COLORS[i % PLAYER_COLORS.length],
                justKilled: false
            });
        }
    }

    state = {
        phase: "playing",
        round: 1,
        activeIdx: 0,
        turnStartScore: 0,
        participants,
        currentDarts: [],
        turnLocked: false,
        waitingForTakeout: false,
        processedThrowCount: 0,
        lastFeedMessage: ""
    };

    undoStack = [];
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    updateUI();
}

/* ---------- Wurf-Parsing ---------- */
function parseDartData(dart) {
    const segObj = dart && typeof dart.segment === "object" && dart.segment !== null ? dart.segment : null;
    const rawName = (dart && (dart.name || dart.segmentName || (segObj && segObj.name))) || "MISS";
    let num = Number((dart && (dart.segmentNumber ?? (segObj && segObj.number))) ?? 0);
    let mult = Number((dart && (dart.multiplier ?? (segObj && segObj.multiplier))) ?? 0);
    const upper = String(rawName).toUpperCase().trim();

    if (upper === "MISS" || upper.startsWith("M") || upper === "0" || mult === 0) {
        return { rawName: "MISS", num: 0, mult: 0, points: 0 };
    }

    if (upper.includes("BULL") || upper === "25" || upper === "50" || num === 25 || num === 50) {
        const isDb = upper === "DBULL" || upper === "50" || num === 50 || mult === 2;
        return {
            rawName: isDb ? "DBULL" : "SBULL",
            num: 25,
            mult: isDb ? 2 : 1,
            points: isDb ? 50 : 25
        };
    }

    const m = upper.match(/^([SDT])\s*(\d{1,2})$/);
    if (m) {
        const pm = m[1] === "T" ? 3 : (m[1] === "D" ? 2 : 1);
        const n = parseInt(m[2], 10);
        const finalMult = mult > 0 ? mult : pm;
        return { rawName: `${m[1]}${n}`, num: n, mult: finalMult, points: n * finalMult };
    }

    if (num >= 1 && num <= 20) {
        const sm = mult >= 1 && mult <= 3 ? mult : 1;
        const pfx = sm === 3 ? "T" : (sm === 2 ? "D" : "S");
        return {
            rawName: rawName.includes(pfx) ? rawName : `${pfx}${num}`,
            num,
            mult: sm,
            points: num * sm
        };
    }

    return { rawName: "MISS", num: 0, mult: 0, points: 0 };
}

function isDoubleFinishDart(parsed) {
    return parsed.mult === 2 && ((parsed.num >= 1 && parsed.num <= 20) || parsed.num === 25);
}

/* ---------- Undo ---------- */
function createSnapshot() {
    return {
        phase: state.phase,
        round: state.round,
        activeIdx: state.activeIdx,
        turnStartScore: state.turnStartScore,
        participants: state.participants.map(p => ({ ...p })),
        currentDarts: state.currentDarts.map(d => ({ ...d, killNames: [...d.killNames] })),
        turnLocked: state.turnLocked,
        waitingForTakeout: false,
        processedThrowCount: state.processedThrowCount,
        lastFeedMessage: state.lastFeedMessage
    };
}

function pushUndoSnapshot() {
    if (state.phase !== "playing") return;
    undoStack.push(createSnapshot());
    if (undoStack.length > 200) undoStack.shift();
}

function undoLastAction() {
    if (undoStack.length === 0) return;
    state = undoStack.pop();
    state.waitingForTakeout = false;
    closeCorrection();
    updateBoardBadge("ready", false);
    updateUI();
}

/* ---------- Kernlogik: Sofort-Kill bei Pfeil 1/2/3 & Double Out ---------- */
function checkAndApplyInstantKills(throwerIdx, scoreBeforeDart, newScore) {
    const killedNames = [];
    state.participants.forEach((other, idx) => {
        if (idx === throwerIdx) return;
        if (other.score <= 0 || other.score !== newScore) return;

        if (config.killRule === "behind" && scoreBeforeDart >= other.score) {
            return;
        }

        other.score = 0;
        other.justKilled = true;
        killedNames.push(other.name);
        setTimeout(() => {
            other.justKilled = false;
        }, 900);
    });
    return killedNames;
}

function processGotchaDart(dart, skipSnapshot = false) {
    if (state.phase !== "playing" || state.currentDarts.length >= 3) return;
    if (!skipSnapshot) pushUndoSnapshot();

    const parsed = parseDartData(dart);
    const active = state.participants[state.activeIdx];
    const scoreBeforeDart = active.score;
    const tentativeScore = scoreBeforeDart + parsed.points;
    const dartNumber = state.currentDarts.length + 1;

    // 1. Exakter Sieg auf die Zielpunktzahl (mit optionalem Double Out)
    if (tentativeScore === active.target) {
        if (config.finishRule === "double_out" && !isDoubleFinishDart(parsed)) {
            if (config.bustRule === "subtract_over") {
                active.score = scoreBeforeDart;
                state.currentDarts.push({ ...parsed, killNames: [] });
                state.lastFeedMessage = `🎯 DOUBLE OUT nötig! ${parsed.rawName} beendet nicht – Stand bleibt ${active.score}.`;
            } else {
                active.score = state.turnStartScore;
                state.currentDarts.push({ ...parsed, killNames: [] });
                state.turnLocked = true;
                state.waitingForTakeout = true;
                state.lastFeedMessage = `🚫 BUST (DOUBLE OUT)! Ziel ${active.target} nur mit Double/DBull – zurück auf ${state.turnStartScore} Punkte.`;
                updateBoardBadge("takeout", true);
                updateUI();
                return;
            }
        } else {
            active.score = active.target;
            state.currentDarts.push({ ...parsed, killNames: [] });
            state.phase = "game_over";
            state.lastFeedMessage = config.finishRule === "double_out"
                ? `🎯 DOUBLE OUT! ${active.name} trifft ${parsed.rawName} und erreicht exakt ${active.target} Punkte!`
                : `🎯 ${active.name} erreicht exakt ${active.target} Punkte!`;
            updateUI();
            showWinnerModal(active, `Exakt ${active.target} Punkte erreicht!`);
            return;
        }
    } else if (tentativeScore > active.target || (config.finishRule === "double_out" && tentativeScore === active.target - 1)) {
        // 2. Bust / Überwerfen (inkl. 1 Punkt vor Ziel bei Double Out)
        const overflow = Math.max(1, tentativeScore - active.target);
        if (config.bustRule === "subtract_over" && tentativeScore > active.target) {
            const reducedScore = Math.max(0, active.target - overflow);
            active.score = reducedScore;
            const killsAfterSubtract = checkAndApplyInstantKills(state.activeIdx, scoreBeforeDart, reducedScore);
            state.currentDarts.push({ ...parsed, killNames: killsAfterSubtract });
            state.lastFeedMessage = killsAfterSubtract.length > 0
                ? `💥 ÜBERWURF (-${overflow} → ${reducedScore}) & SOFORT-KILL gegen ${killsAfterSubtract.join(", ")}!`
                : `⚠️ ÜBERWURF! Differenz (${overflow}) abgezogen → Neuer Stand: ${reducedScore}`;
        } else {
            active.score = state.turnStartScore;
            state.currentDarts.push({ ...parsed, killNames: [] });
            state.turnLocked = true;
            state.waitingForTakeout = true;
            state.lastFeedMessage = tentativeScore === active.target - 1
                ? `🚫 BUST (DOUBLE OUT)! 1 Punkt vor Ziel nicht finishbar – zurück auf ${state.turnStartScore} Punkte.`
                : `🚫 BUST! Über ${active.target} geworfen – zurück auf ${state.turnStartScore} Punkte.`;
            updateBoardBadge("takeout", true);
            updateUI();
            return;
        }
    } else {
        // 3. Regulärer Wurf: Score erhöhen & SOFORT-KILL prüfen (auch bei Dart 1 oder Dart 2!)
        active.score = tentativeScore;
        const killed = parsed.points > 0
            ? checkAndApplyInstantKills(state.activeIdx, scoreBeforeDart, active.score)
            : [];

        state.currentDarts.push({ ...parsed, killNames: killed });

        if (killed.length > 0) {
            state.lastFeedMessage = `💀 GOTCHA-KILL mit Dart ${dartNumber} (${parsed.rawName})! ${killed.join(" & ")} auf 0 gesetzt – Aufnahme läuft normal weiter!`;
        }
    }

    if (state.currentDarts.length >= 3 && state.phase === "playing") {
        state.turnLocked = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
    }

    updateUI();
}

function manualAdvanceTurn() {
    if (state.phase !== "playing") return;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    advanceToNextPlayer();
}

function advanceToNextPlayer() {
    pushUndoSnapshot();
    const total = state.participants.length;
    const nextIdx = (state.activeIdx + 1) % total;

    if (nextIdx === 0) {
        state.round++;
        if (config.maxRounds > 0 && state.round > config.maxRounds) {
            state.round = config.maxRounds;
            state.phase = "game_over";
            const sorted = [...state.participants].sort((a, b) => b.score - a.score);
            updateUI();
            showWinnerModal(sorted[0], `Rundenlimit (${config.maxRounds} Runden) erreicht – höchster Punktestand gewinnt!`);
            return;
        }
    }

    state.activeIdx = nextIdx;
    state.turnStartScore = state.participants[state.activeIdx].score;
    state.currentDarts = [];
    state.turnLocked = false;
    state.processedThrowCount = 0;
    state.lastFeedMessage = "";
    updateUI();
}

function showWinnerModal(winner, reason) {
    const sorted = [...state.participants].sort((a, b) => b.score - a.score);
    document.getElementById("winModalSub").textContent = "GOTCHA ENTSCHIEDEN";
    document.getElementById("winModalTitle").textContent = `${winner.name.toUpperCase()} GEWINNT!`;
    document.getElementById("winModalReason").textContent = reason;
    document.getElementById("winStandings").innerHTML = sorted.map((p, i) => `
        <div class="win-row">
            <span>#${i + 1} ${p.name}</span>
            <span>${p.score} / ${p.target} Pkt</span>
        </div>
    `).join("");
    document.getElementById("winModal").classList.add("open");
}

/* ---------- Korrektur-Modal ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing") return;
    corrState.index = idx;
    corrState.num = (state.currentDarts[idx] && state.currentDarts[idx].num) || 20;

    document.getElementById("corrModalTitle").textContent = idx < state.currentDarts.length
        ? `DART ${idx + 1} KORRIGIEREN`
        : `DART ${idx + 1} NACHTRAGEN`;

    const grid = document.getElementById("corrNumGrid");
    grid.innerHTML = "";
    for (let i = 1; i <= 20; i++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "corr-num-btn" + (corrState.num === i ? " selected" : "");
        b.textContent = i;
        b.onclick = () => {
            corrState.num = i;
            grid.querySelectorAll(".corr-num-btn").forEach(x => x.classList.remove("selected"));
            b.classList.add("selected");
        };
        grid.appendChild(b);
    }

    const bull = document.createElement("button");
    bull.type = "button";
    bull.className = "corr-num-btn" + (corrState.num === 25 ? " selected" : "");
    bull.textContent = "BULL";
    bull.onclick = () => {
        corrState.num = 25;
        grid.querySelectorAll(".corr-num-btn").forEach(x => x.classList.remove("selected"));
        bull.classList.add("selected");
    };
    grid.appendChild(bull);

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
    const pos = corrState.index;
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
    const item = { segmentNumber: num, multiplier: mult, name: rawName };

    if (pos < saved.length) {
        saved[pos] = item;
    } else {
        while (saved.length < pos) saved.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        saved.push(item);
    }

    while (undoStack.length > 0 && state.currentDarts.length > 0) {
        const snap = undoStack.pop();
        state = snap;
        if (state.currentDarts.length === 0) break;
    }

    state.currentDarts = [];
    state.turnLocked = false;
    state.waitingForTakeout = false;
    state.lastFeedMessage = "";
    closeCorrection();

    saved.forEach(d => {
        if (state.phase === "playing") processGotchaDart(d, false);
    });
    updateUI();
}

/* ---------- Hilfsfunktion für Nächster-Kill-Anzeige ---------- */
function getNextKillInfo(playerIdx) {
    const me = state.participants[playerIdx];
    const candidates = state.participants
        .map((other, idx) => ({ other, idx }))
        .filter(({ other, idx }) => idx !== playerIdx && other.score > me.score)
        .sort((a, b) => (a.other.score - me.score) - (b.other.score - me.score));

    if (candidates.length === 0) return null;

    const nearest = candidates[0].other;
    return {
        diff: nearest.score - me.score,
        targetName: nearest.name
    };
}

/* ---------- UI rendern ---------- */
function updateUI() {
    if (state.participants.length === 0) return;

    const finishText = config.finishRule === "double_out" ? "DOUBLE OUT" : "STRAIGHT OUT";
    const killLabel = config.killRule === "behind" ? "KILL NUR VON HINTEN" : "KILL ALLE GEGNER";
    const bustLabel = config.bustRule === "subtract_over" ? "ÜBERWURF ABZIEHEN" : "BUST = AUFNAHME VERFÄLLT";

    document.getElementById("gameFormatBanner").textContent = `GOTCHA • ${finishText} • ${killLabel} • ${bustLabel}`;
    document.getElementById("roundBanner").textContent = config.maxRounds > 0
        ? `RUNDE ${state.round} / ${config.maxRounds}`
        : `RUNDE ${state.round}`;

    const active = state.participants[state.activeIdx];
    document.getElementById("activeTurnBanner").textContent = `Am Zug: ${active.name}`;

    const grid = document.getElementById("playersGrid");
    grid.innerHTML = state.participants.map((p, idx) => {
        const isActive = idx === state.activeIdx;
        const rest = Math.max(0, p.target - p.score);
        const inFinishZone = rest > 0 && rest <= FINISH_THRESHOLD;
        const nextKill = getNextKillInfo(idx);

        const killBadgeHtml = nextKill
            ? `<div class="g-info-chip chip-kill">
                   <span>NÄCHSTER KILL (${nextKill.targetName})</span>
                   <strong>+${nextKill.diff} PKT</strong>
               </div>`
            : `<div class="g-info-chip chip-kill-none">
                   <span>NÄCHSTER KILL</span>
                   <strong>Kein Gegner vor dir</strong>
               </div>`;

        const finishBadgeHtml = inFinishZone
            ? `<div class="g-info-chip chip-finish">
                   <span>FINISHBEREICH • REST</span>
                   <strong>${rest} PKT</strong>
               </div>`
            : "";

        return `
            <div class="gotcha-tile${isActive ? " active-turn" : ""}${p.justKilled ? " just-killed" : ""}"
                 style="border-color:${isActive ? p.color : "var(--border)"};">
                <div class="g-tile-head">
                    <div class="g-player-name">${p.name}</div>
                    <div class="g-target-pill">ZIEL ${p.target}</div>
                </div>

                <div class="g-score-stage">
                    <span class="g-score-big" style="color:${p.color};">${p.score}</span>
                    <span class="g-score-goal">/ ${p.target}</span>
                </div>

                <div class="g-status-badges${inFinishZone ? " two-cols" : ""}">
                    ${killBadgeHtml}
                    ${finishBadgeHtml}
                </div>
            </div>
        `;
    }).join("");

    const turnPts = state.currentDarts.reduce((s, d) => s + d.points, 0);
    document.getElementById("turnLiveSummary").textContent = `Aufnahme: +${turnPts} Pkt`;

    const feedEl = document.getElementById("killFeedBanner");
    if (state.lastFeedMessage) {
        feedEl.style.display = "block";
        feedEl.textContent = state.lastFeedMessage;
    } else {
        feedEl.style.display = "none";
    }

    const hintEl = document.getElementById("finishHintBanner");
    const activeRest = Math.max(0, active.target - active.score);
    if (config.finishRule === "double_out" && activeRest <= FINISH_THRESHOLD) {
        hintEl.style.display = "block";
        hintEl.textContent = `DOUBLE OUT AKTIV: ${active.name} braucht noch ${activeRest} Punkte mit einem Double / DBull zum Sieg.`;
    } else {
        hintEl.style.display = "none";
    }

    for (let i = 0; i < 3; i++) {
        const d = state.currentDarts[i];
        document.getElementById(`throw${i + 1}`).textContent = d ? d.rawName : "-";
        document.getElementById(`throwPts${i + 1}`).textContent = d
            ? (d.killNames.length > 0 ? `+${d.points} Pkt • KILL!` : `+${d.points} Pkt`)
            : "0 Pkt";
    }

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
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