"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const STORAGE_NAMES_KEY = "snakes_player_names_v2";
const BEST_SOLO_KEY = "snakes_best_solo_rounds_v2";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const PLAYER_COLORS = ["#2dd4bf", "#60a5fa", "#c084fc", "#f472b6", "#fb923c", "#4cd987"];
const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];

// 21 Stufen: Index 0..19 = 1..20, Index 20 = BULL (Bullseye / DBULL)
function buildStagesForVariant(variant) {
    const prefix = variant === "singles" ? "S" : (variant === "trebles" ? "T" : "D");
    const list = [];
    for (let i = 0; i < 20; i++) {
        const lbl = `${prefix}${i + 1}`;
        list.push({
            index: i,
            number: i + 1,
            shortLabel: lbl,
            fullLabel: `${lbl} (${variant === "singles" ? `Single ${i + 1}` : (variant === "trebles" ? `Triple ${i + 1}` : `Doppel ${i + 1}`)})`
        });
    }
    list.push({
        index: 20,
        number: 25,
        shortLabel: "BULL",
        fullLabel: "BULLSEYE (DBULL 50)"
    });
    return list;
}

let config = {
    playerCount: 1,
    variant: "doubles", // "doubles" | "singles" | "trebles" | "nicholson"
    parRule: "standard", // "standard" | "easy_par" | "soft_snake"
    playerNames: loadSavedNames()
};

let activeStages = buildStagesForVariant("doubles");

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

function getBestSoloRounds() {
    const val = parseInt(localStorage.getItem(BEST_SOLO_KEY), 10);
    return Number.isFinite(val) && val > 0 ? val : null;
}

function saveBestSoloRounds(rounds) {
    const cur = getBestSoloRounds();
    if (cur === null || rounds < cur) {
        localStorage.setItem(BEST_SOLO_KEY, String(rounds));
    }
}

function createPlayerObj(name, color) {
    return {
        name,
        color,
        stageIdx: 0,
        highestStageIdx: 0,
        roundsPlayed: 0,
        totalDarts: 0,
        totalHits: 0,
        snakeRounds: 0,
        perStage: Array.from({ length: 21 }, () => ({ attempts: 0, hits: 0 }))
    };
}

let state = {
    phase: "setup", // "setup" | "playing" | "finished"
    activeIdx: 0,
    players: [],
    currentDarts: [], // { rawName, num, mult, isHit }
    roundEvaluated: false,
    waitingForTakeout: false,
    processedThrowCount: 0,
    feedbackText: "Wirf 3 Darts auf dein aktuelles Zielfeld!"
};

let undoStack = [];
let corrState = { index: null, num: 1 };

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

    if (!state.waitingForTakeout && !state.roundEvaluated && state.currentDarts.length < 3) {
        if (throws.length > state.processedThrowCount) {
            while (
                state.processedThrowCount < throws.length &&
                state.currentDarts.length < 3 &&
                !state.roundEvaluated
            ) {
                const dart = throws[state.processedThrowCount];
                state.processedThrowCount++;
                processSnakesDart(dart, false);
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
            advanceToNextTurn();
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
    const grid = document.getElementById("playerCountGrid");
    grid.innerHTML = "";
    [1, 2, 3, 4, 5, 6].forEach(cnt => {
        const tile = document.createElement("div");
        tile.className = "choice-tile" + (cnt === config.playerCount ? " selected" : "");
        tile.textContent = cnt === 1 ? "SOLO (1 SPIELER)" : `${cnt} SPIELER`;
        tile.onclick = () => {
            syncNameInputs();
            config.playerCount = cnt;
            grid.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
            tile.classList.add("selected");
            renderNameInputs();
        };
        grid.appendChild(tile);
    });
    renderNameInputs();
    updateSetupRuleHint();
}

function updateSetupRuleHint() {
    const v = document.getElementById("variantSelect").value;
    const p = document.getElementById("parRuleSelect").value;
    const hint = document.getElementById("setupRuleHint");

    if (v === "nicholson") {
        hint.innerHTML = `
            <div><b>Paul-Nicholson-Variante:</b> Ziel ist Doppel 1–20 + Bullseye. Schon <b>ab 1 Treffer</b> in der Aufnahme geht es eine Stufe vorwärts; bei <b>0 Treffern</b> 1 Stufe zurück (nie unter D1). Das Spiel endet, sobald die Bullseye-Stufe erreicht/abgeschlossen wird.</div>
        `;
        return;
    }

    const zielArt = v === "singles" ? "Single-Felder (S1–S20)" : (v === "trebles" ? "Triple-Felder (T1–T20)" : "Doppelfelder (D1–D20)");
    const skalaText = p === "easy_par"
        ? "<b>2–3 Treffer:</b> +1 Stufe • <b>1 Treffer:</b> Par (bleiben) • <b>0 Treffer:</b> −1 Stufe"
        : (p === "soft_snake"
            ? "<b>3 Treffer:</b> +1 Stufe • <b>2 Treffer:</b> Par • <b>1 Treffer:</b> −1 Stufe • <b>0 Treffer:</b> −1 Stufe (milde Schlange)"
            : "<b>3 Treffer:</b> +1 Stufe • <b>2 Treffer:</b> Par • <b>1 Treffer:</b> −1 Stufe • <b>0 Treffer:</b> −2 Stufen");

    hint.innerHTML = `
        <div><b>Ziele:</b> ${zielArt} und auf Stufe 21 das <b>Bullseye (DBULL 50)</b>. Untergrenze ist immer Feld 1.</div>
        <div><b>Skala:</b> ${skalaText}</div>
    `;
}

function renderNameInputs() {
    const box = document.getElementById("playerNamesGrid");
    box.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const val = config.playerNames[i] || DEFAULT_NAMES[i];
        const div = document.createElement("div");
        div.className = "name-field";
        div.innerHTML = `
            <span>SPIELER ${i + 1}</span>
            <input type="text" id="sName_${i}" maxlength="16" value="${val}">
        `;
        const inp = div.querySelector("input");
        inp.addEventListener("input", () => {
            config.playerNames[i] = inp.value.trim() || DEFAULT_NAMES[i];
            saveNamesToStorage(config.playerNames);
        });
        box.appendChild(div);
    }
}

function syncNameInputs() {
    for (let i = 0; i < 6; i++) {
        const el = document.getElementById(`sName_${i}`);
        if (el) {
            config.playerNames[i] = el.value.trim() || DEFAULT_NAMES[i];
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

function startSnakesGame() {
    syncNameInputs();
    config.variant = document.getElementById("variantSelect").value;
    config.parRule = document.getElementById("parRuleSelect").value;
    activeStages = buildStagesForVariant(config.variant);

    const players = [];
    for (let i = 0; i < config.playerCount; i++) {
        players.push(createPlayerObj(
            config.playerNames[i] || DEFAULT_NAMES[i],
            PLAYER_COLORS[i % PLAYER_COLORS.length]
        ));
    }

    state = {
        phase: "playing",
        activeIdx: 0,
        players,
        currentDarts: [],
        roundEvaluated: false,
        waitingForTakeout: false,
        processedThrowCount: 0,
        feedbackText: `${players[0].name} startet auf ${activeStages[0].shortLabel} – 3 Darts werfen!`
    };

    undoStack = [];
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    buildBoardGridOnce();
    updateUI();
}

/* ---------- Wurf-Parsing & Trefferprüfung ---------- */
function parseDartData(dart) {
    const segObj = dart && typeof dart.segment === "object" && dart.segment !== null ? dart.segment : null;
    const rawName = (dart && (dart.name || dart.segmentName || (segObj && segObj.name))) || "MISS";
    let num = Number((dart && (dart.segmentNumber ?? (segObj && segObj.number))) ?? 0);
    let mult = Number((dart && (dart.multiplier ?? (segObj && segObj.multiplier))) ?? 0);
    const upper = String(rawName).toUpperCase().trim();

    if (upper === "MISS" || upper.startsWith("M") || upper === "0" || mult === 0) {
        return { rawName: "MISS", num: 0, mult: 0 };
    }

    if (upper.includes("BULL") || upper === "25" || upper === "50" || num === 25 || num === 50) {
        const isDb = upper === "DBULL" || upper === "50" || num === 50 || mult === 2;
        return {
            rawName: isDb ? "DBULL" : "SBULL",
            num: 25,
            mult: isDb ? 2 : 1
        };
    }

    const m = upper.match(/^([SDT])\s*(\d{1,2})$/);
    if (m) {
        const pm = m[1] === "T" ? 3 : (m[1] === "D" ? 2 : 1);
        const n = parseInt(m[2], 10);
        return {
            rawName: `${m[1]}${n}`,
            num: n,
            mult: mult > 0 ? mult : pm
        };
    }

    if (num >= 1 && num <= 20) {
        const sm = mult >= 1 && mult <= 3 ? mult : 1;
        const pfx = sm === 3 ? "T" : (sm === 2 ? "D" : "S");
        return {
            rawName: rawName.includes(pfx) ? rawName : `${pfx}${num}`,
            num,
            mult: sm
        };
    }

    return { rawName: "MISS", num: 0, mult: 0 };
}

function isHitForStage(parsed, stageIdx) {
    const targetStage = activeStages[Math.min(20, Math.max(0, stageIdx))];
    // Bull-Stufe (Index 20): zählt nur Bullseye (DBULL, num 25, mult 2)
    if (targetStage.index === 20) {
        return parsed.num === 25 && parsed.mult === 2;
    }

    if (config.variant === "singles") {
        // Akzeptiert Single (mult 1) – oder bei 1..20 jedes Feld der Zahl? Laut Regel: Single-Feld (mult 1)
        return parsed.num === targetStage.number && parsed.mult === 1;
    }
    if (config.variant === "trebles") {
        return parsed.num === targetStage.number && parsed.mult === 3;
    }
    // doubles & nicholson
    return parsed.num === targetStage.number && parsed.mult === 2;
}

function computeStageDelta(hits, stageBefore) {
    if (config.variant === "nicholson") {
        if (hits >= 1) return 1;
        return -1;
    }

    if (config.parRule === "easy_par") {
        if (hits >= 2) return 1;
        if (hits === 1) return 0;
        return -1;
    }

    if (config.parRule === "soft_snake") {
        if (hits === 3) return 1;
        if (hits === 2) return 0;
        return -1;
    }

    // Standard-Skala: 3 = +1, 2 = 0, 1 = -1, 0 = -2
    if (hits === 3) return 1;
    if (hits === 2) return 0;
    if (hits === 1) return -1;
    return -2;
}

/* ---------- Undo ---------- */
function createSnapshot() {
    return {
        phase: state.phase,
        activeIdx: state.activeIdx,
        players: state.players.map(p => ({
            ...p,
            perStage: p.perStage.map(s => ({ ...s }))
        })),
        currentDarts: state.currentDarts.map(d => ({ ...d })),
        roundEvaluated: state.roundEvaluated,
        waitingForTakeout: false,
        processedThrowCount: state.processedThrowCount,
        feedbackText: state.feedbackText
    };
}

function pushUndo() {
    if (state.phase !== "playing") return;
    undoStack.push(createSnapshot());
    if (undoStack.length > 250) undoStack.shift();
}

function undoLastAction() {
    if (undoStack.length === 0) return;
    state = undoStack.pop();
    state.waitingForTakeout = false;
    closeCorrection();
    updateBoardBadge("ready", false);
    updateUI();
}

/* ---------- Runden- und Stufenlogik ---------- */
function processSnakesDart(dart, skipSnapshot = false) {
    if (state.phase !== "playing" || state.roundEvaluated || state.currentDarts.length >= 3) return;
    if (!skipSnapshot) pushUndo();

    const parsed = parseDartData(dart);
    const active = state.players[state.activeIdx];
    const hit = isHitForStage(parsed, active.stageIdx);

    state.currentDarts.push({ ...parsed, isHit: hit });

    if (state.currentDarts.length === 3) {
        evaluateCompletedRound();
    } else {
        updateUI();
    }
}

function evaluateCompletedRound() {
    if (state.roundEvaluated) return;
    const active = state.players[state.activeIdx];
    const stageBefore = active.stageIdx;
    const dartsCount = state.currentDarts.length;
    const hits = state.currentDarts.filter(d => d.isHit).length;

    active.roundsPlayed += 1;
    active.totalDarts += dartsCount;
    active.totalHits += hits;
    active.perStage[stageBefore].attempts += dartsCount;
    active.perStage[stageBefore].hits += hits;

    if (hits === 0 || hits === 1) {
        active.snakeRounds += 1;
    }

    const delta = computeStageDelta(hits, stageBefore);
    const clampedNext = Math.max(0, stageBefore + delta);

    active.stageIdx = clampedNext;
    if (clampedNext > active.highestStageIdx) {
        active.highestStageIdx = clampedNext;
    }

    state.roundEvaluated = true;

    if (clampedNext >= 21) {
        state.phase = "finished";
        state.feedbackText = `${active.name} schließt das Spiel in ${active.roundsPlayed} Runden ab!`;
        if (state.players.length === 1) {
            saveBestSoloRounds(active.roundsPlayed);
        }
        updateUI();
        showFinishModal(active);
        return;
    }

    const fromLbl = activeStages[stageBefore].shortLabel;
    const toLbl = activeStages[clampedNext].shortLabel;

    if (delta > 0) {
        state.feedbackText = `LEITER! ${hits}/3 Treffer auf ${fromLbl} → Aufstieg auf ${toLbl}!`;
    } else if (delta === 0) {
        state.feedbackText = `PAR! ${hits}/3 Treffer auf ${fromLbl} → Du bleibst auf ${toLbl}.`;
    } else if (stageBefore === 0) {
        state.feedbackText = `${hits}/3 Treffer auf ${fromLbl} → Untergrenze erreicht, du bleibst auf ${fromLbl}.`;
    } else {
        state.feedbackText = `SCHLANGE (${delta})! ${hits}/3 Treffer auf ${fromLbl} → Zurück auf ${toLbl}.`;
    }

    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
    updateUI();
}

function manualAdvanceTurn() {
    if (state.phase !== "playing") return;
    if (!state.roundEvaluated) {
        pushUndo();
        while (state.currentDarts.length < 3) {
            state.currentDarts.push({ rawName: "MISS", num: 0, mult: 0, isHit: false });
        }
        evaluateCompletedRound();
        if (state.phase !== "playing") return;
    }
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    advanceToNextTurn();
}

function advanceToNextTurn() {
    pushUndo();
    state.activeIdx = (state.activeIdx + 1) % state.players.length;
    state.currentDarts = [];
    state.roundEvaluated = false;
    state.processedThrowCount = 0;

    const nextP = state.players[state.activeIdx];
    const targetLbl = activeStages[nextP.stageIdx].fullLabel;
    state.feedbackText = `${nextP.name} ist am Zug • Ziel: ${targetLbl}`;
    updateUI();
}

/* ---------- Statistik ---------- */
function getPlayerStats(p) {
    const doublePct = p.totalDarts > 0
        ? ((p.totalHits / p.totalDarts) * 100).toFixed(1)
        : "0.0";

    let weakestLabel = "-";
    let lowestRate = Infinity;
    p.perStage.forEach((entry, idx) => {
        if (entry.attempts > 0) {
            const rate = entry.hits / entry.attempts;
            if (rate < lowestRate) {
                lowestRate = rate;
                weakestLabel = `${activeStages[idx].shortLabel} (${Math.round(rate * 100)}%)`;
            }
        }
    });

    const clearedCount = Math.min(21, p.highestStageIdx);
    return {
        rounds: p.roundsPlayed,
        darts: p.totalDarts,
        doublePct,
        snakeRounds: p.snakeRounds,
        weakestLabel,
        clearedCount
    };
}

function showFinishModal(winner) {
    const isSolo = state.players.length === 1;
    const bestSolo = getBestSoloRounds();

    document.getElementById("winModalSub").textContent = isSolo
        ? "SOLO-ÜBUNG ABGESCHLOSSEN"
        : "SIEGER STEHT FEST";
    document.getElementById("winModalTitle").textContent = `${winner.name.toUpperCase()} SCHAFFT DAS BULLSEYE!`;
    document.getElementById("winModalReason").textContent = isSolo
        ? `Abgeschlossen in ${winner.roundsPlayed} Runden (${winner.totalDarts} Darts)${bestSolo ? ` • Rekord: ${bestSolo} Runden` : ""}`
        : `${winner.name} hat den Parcours bis zum Bullseye als Erster gemeistert!`;

    const ranked = [...state.players].sort((a, b) => {
        if (b.stageIdx !== a.stageIdx) return b.stageIdx - a.stageIdx;
        return a.roundsPlayed - b.roundsPlayed;
    });

    document.getElementById("winStatsTable").innerHTML = ranked.map((p, idx) => {
        const st = getPlayerStats(p);
        return `
            <div class="win-stat-row">
                <strong>#${idx + 1} ${p.name} • ${p.stageIdx >= 21 ? "ABGESCHLOSSEN" : activeStages[p.stageIdx].shortLabel}</strong>
                <span>Runden: <b>${st.rounds}</b> (${st.darts} Darts) • Quote: <b>${st.doublePct}%</b> • Schlangen-Runden: <b>${st.snakeRounds}</b> • Schwächstes Ziel: <b>${st.weakestLabel}</b> • Höchste Stufe: <b>${st.clearedCount}/21</b></span>
            </div>
        `;
    }).join("");

    document.getElementById("winModal").classList.add("open");
}

/* ---------- Korrektur-Modal ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing") return;
    corrState.index = idx;
    const active = state.players[state.activeIdx];
    const defaultNum = activeStages[Math.min(20, active.stageIdx)].number;
    corrState.num = (state.currentDarts[idx] && state.currentDarts[idx].num) || defaultNum;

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
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-green-bright);" onclick="applyDartCorrection(2)">DOUBLE / DBULL</button>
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
    state.roundEvaluated = false;
    state.waitingForTakeout = false;
    closeCorrection();

    saved.forEach(d => {
        if (state.phase === "playing") processSnakesDart(d, false);
    });
    updateUI();
}

/* ---------- Leitern & Schlangen auf dem 21er-Pfad ---------- */
// Leiter-Startfeld -> Ziel-Stufe (Bonus-Aufstieg, wenn das Startfeld in der Runde getroffen wurde)
const BOARD_LADDERS = [
    { from: 2,  to: 6,  color: "#ff9f1c" },
    { from: 7,  to: 12, color: "#3a86ff" },
    { from: 11, to: 16, color: "#9b5de5" },
    { from: 15, to: 19, color: "#ffd166" }
];

// Schlangen-Kopf -> Schwanz-Stufe (zieht zurück, wenn man dort landet oder die Runde verfehlt)
const BOARD_SNAKES = [
    { head: 5,  tail: 1,  body: "#b5179e", stripe: "#ffd6ff" },
    { head: 10, tail: 6,  body: "#f77f00", stripe: "#fff3b0" },
    { head: 14, tail: 9,  body: "#9e2a2b", stripe: "#ffccd5" },
    { head: 18, tail: 14, body: "#e03e3e", stripe: "#ffe082" }
];

function evaluateCompletedRound() {
    if (state.roundEvaluated) return;
    const active = state.players[state.activeIdx];
    const stageBefore = active.stageIdx;
    const dartsCount = state.currentDarts.length;
    const hits = state.currentDarts.filter(d => d.isHit).length;

    active.roundsPlayed += 1;
    active.totalDarts += dartsCount;
    active.totalHits += hits;
    active.perStage[stageBefore].attempts += dartsCount;
    active.perStage[stageBefore].hits += hits;

    if (hits === 0 || hits === 1) {
        active.snakeRounds += 1;
    }

    const delta = computeStageDelta(hits, stageBefore);
    let nextIdx = Math.max(0, stageBefore + delta);
    let eventNote = "";

    // Wenn auf einem Leiter-Feld (0-basiert) ein Treffer gelandet wurde -> Leiter hoch!
    const ladderHit = BOARD_LADDERS.find(l => l.from === stageBefore && hits >= 1);
    if (nextIdx < 21 && ladderHit && delta >= 0) {
        nextIdx = Math.max(nextIdx, ladderHit.to);
        eventNote = ` Leiter (${activeStages[ladderHit.from].shortLabel} → ${activeStages[ladderHit.to].shortLabel})!`;
    }

    // Wenn man auf dem Kopf einer Schlange landet (oder durch Rückschlag auf einen Schlangenkopf rutscht)
    const snakeHit = BOARD_SNAKES.find(s => s.head === nextIdx && delta < 0);
    if (nextIdx < 21 && snakeHit) {
        nextIdx = Math.max(0, snakeHit.tail);
        eventNote = ` Schlange rutscht dich bis ${activeStages[nextIdx].shortLabel}!`;
    }

    active.stageIdx = nextIdx;
    if (nextIdx > active.highestStageIdx) {
        active.highestStageIdx = nextIdx;
    }

    state.roundEvaluated = true;

    if (nextIdx >= 21) {
        state.phase = "finished";
        state.feedbackText = `${active.name} schließt das Spiel in ${active.roundsPlayed} Runden ab!`;
        if (state.players.length === 1) {
            saveBestSoloRounds(active.roundsPlayed);
        }
        updateUI();
        showFinishModal(active);
        return;
    }

    const fromLbl = activeStages[stageBefore].shortLabel;
    const toLbl = activeStages[nextIdx].shortLabel;

    if (delta > 0 || ladderHit) {
        state.feedbackText = `${hits}/3 auf ${fromLbl} → Jetzt auf ${toLbl}.${eventNote}`;
    } else if (delta === 0) {
        state.feedbackText = `PAR! ${hits}/3 auf ${fromLbl} → Bleibt auf ${toLbl}.`;
    } else if (stageBefore === 0 && nextIdx === 0) {
        state.feedbackText = `${hits}/3 auf ${fromLbl} → Untergrenze, bleibt auf ${fromLbl}.`;
    } else {
        state.feedbackText = `${hits}/3 auf ${fromLbl} → Zurück auf ${toLbl}.${eventNote}`;
    }

    state.waitingForTakeout = true;
    updateBoardBadge("takeout", true);
    updateUI();
}

/* ---------- Geschlängelter Brettspielplan (SVG) wie im Bild ---------- */
// 21 Punkte entlang einer geschwungenen Spielschlange von unten rechts (Start = 0) nach oben links (Bull = 20)
const SNAKE_PATH_POINTS = [
    { x: 745, y: 332 }, // 0: D1 / Start
    { x: 668, y: 336 }, // 1: D2
    { x: 590, y: 326 }, // 2: D3
    { x: 512, y: 314 }, // 3: D4
    { x: 434, y: 318 }, // 4: D5
    { x: 356, y: 330 }, // 5: D6
    { x: 278, y: 336 }, // 6: D7
    { x: 200, y: 326 }, // 7: D8
    { x: 122, y: 306 }, // 8: D9
    { x: 96,  y: 246 }, // 9: D10
    { x: 166, y: 214 }, // 10: D11
    { x: 248, y: 206 }, // 11: D12
    { x: 330, y: 218 }, // 12: D13
    { x: 412, y: 224 }, // 13: D14
    { x: 494, y: 208 }, // 14: D15
    { x: 576, y: 184 }, // 15: D16
    { x: 658, y: 162 }, // 16: D17
    { x: 734, y: 132 }, // 17: D18
    { x: 682, y: 82  }, // 18: D19
    { x: 598, y: 74  }, // 19: D20
    { x: 512, y: 74  }  // 20: BULL (Kopf)
];

function getCellCenter(stageIdx) {
    const idx = Math.min(20, Math.max(0, stageIdx));
    const pt = SNAKE_PATH_POINTS[idx];
    return { x: pt.x - 32, y: pt.y - 24, cx: pt.x, cy: pt.y, w: 64, h: 48 };
}

function drawLadderBetween(fromIdx, toIdx, color) {
    const a = getCellCenter(fromIdx);
    const b = getCellCenter(toIdx);
    const dx = b.cx - a.cx;
    const dy = b.cy - a.cy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 10;
    const ny = (dx / len) * 10;

    const r1x1 = a.cx + nx, r1y1 = a.cy + ny, r1x2 = b.cx + nx, r1y2 = b.cy + ny;
    const r2x1 = a.cx - nx, r2y1 = a.cy - ny, r2x2 = b.cx - nx, r2y2 = b.cy - ny;

    let rungs = "";
    for (let s = 1; s < 6; s++) {
        const t = s / 6;
        const xA = r1x1 + (r1x2 - r1x1) * t;
        const yA = r1y1 + (r1y2 - r1y1) * t;
        const xB = r2x1 + (r2x2 - r2x1) * t;
        const yB = r2y1 + (r2y2 - r2y1) * t;
        rungs += `<line x1="${xA.toFixed(1)}" y1="${yA.toFixed(1)}" x2="${xB.toFixed(1)}" y2="${yB.toFixed(1)}" stroke="${color}" stroke-width="3.5" stroke-linecap="round" />`;
    }

    return `
        <g pointer-events="none">
            <line x1="${r1x1.toFixed(1)}" y1="${r1y1.toFixed(1)}" x2="${r1x2.toFixed(1)}" y2="${r1y2.toFixed(1)}" stroke="#111" stroke-width="7" stroke-linecap="round" />
            <line x1="${r2x1.toFixed(1)}" y1="${r2y1.toFixed(1)}" x2="${r2x2.toFixed(1)}" y2="${r2y2.toFixed(1)}" stroke="#111" stroke-width="7" stroke-linecap="round" />
            <line x1="${r1x1.toFixed(1)}" y1="${r1y1.toFixed(1)}" x2="${r1x2.toFixed(1)}" y2="${r1y2.toFixed(1)}" stroke="${color}" stroke-width="4" stroke-linecap="round" />
            <line x1="${r2x1.toFixed(1)}" y1="${r2y1.toFixed(1)}" x2="${r2x2.toFixed(1)}" y2="${r2y2.toFixed(1)}" stroke="${color}" stroke-width="4" stroke-linecap="round" />
            ${rungs}
        </g>
    `;
}

function drawSnakeCurve(headIdx, tailIdx, bodyColor, stripeColor) {
    const h = getCellCenter(headIdx);
    const t = getCellCenter(tailIdx);
    const mx = (h.cx + t.cx) / 2;
    const my = (h.cy + t.cy) / 2;
    const d = `M ${h.cx} ${h.cy} Q ${mx + 26} ${my - 18}, ${mx} ${my} T ${t.cx} ${t.cy}`;

    return `
        <g pointer-events="none">
            <path d="${d}" fill="none" stroke="#141414" stroke-width="13" stroke-linecap="round" />
            <path d="${d}" fill="none" stroke="${bodyColor}" stroke-width="9" stroke-linecap="round" />
            <path d="${d}" fill="none" stroke="${stripeColor}" stroke-width="2.6" stroke-dasharray="6 8" stroke-linecap="round" />
            <circle cx="${h.cx}" cy="${h.cy}" r="9" fill="${bodyColor}" stroke="#141414" stroke-width="2.5" />
            <circle cx="${h.cx - 3}" cy="${h.cy - 2}" r="2" fill="#fff" />
            <circle cx="${h.cx + 3}" cy="${h.cy - 2}" r="2" fill="#fff" />
        </g>
    `;
}

function buildBoardGridOnce() {
    const svg = document.getElementById("snakesBoardSvg");
    if (!svg) return;

    // Durchgängige grüne Brettspiel-Schlange wie auf dem Bild
    const spineD = SNAKE_PATH_POINTS.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
    const headPt = SNAKE_PATH_POINTS[20];
    const startPt = SNAKE_PATH_POINTS[0];

    const snakeBodyAndHead = `
        <rect x="0" y="0" width="840" height="390" rx="10" fill="#18221d" />
        <path d="${spineD}" fill="none" stroke="#4d7c1a" stroke-width="58" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${spineD}" fill="none" stroke="#99d930" stroke-width="48" stroke-linecap="round" stroke-linejoin="round" />
        <!-- Start-Badge unten rechts -->
        <rect x="${startPt.x - 28}" y="${startPt.y + 22}" width="56" height="22" rx="6" fill="#ffe600" stroke="#1a1a1a" stroke-width="2" />
        <text x="${startPt.x}" y="${startPt.y + 37}" fill="#141414" font-size="12" font-weight="900" text-anchor="middle">START</text>
        <!-- Schlangenkopf oben links bei BULL -->
        <g transform="translate(${headPt.x - 52}, ${headPt.y})">
            <ellipse cx="0" cy="0" rx="34" ry="26" fill="#8fd12b" stroke="#3c6612" stroke-width="3" />
            <circle cx="-8" cy="-10" r="9" fill="#fff36b" stroke="#222" stroke-width="2" />
            <circle cx="8" cy="-10" r="9" fill="#fff36b" stroke="#222" stroke-width="2" />
            <circle cx="-8" cy="-10" r="3.5" fill="#111" />
            <circle cx="8" cy="-10" r="3.5" fill="#111" />
            <path d="M -26 14 L -38 24 M -32 19 L -42 18" stroke="#e63946" stroke-width="2.5" stroke-linecap="round" />
        </g>
    `;

    const cellsMarkup = activeStages.map((st, idx) => {
        const box = getCellCenter(idx);
        const isBull = idx === 20;
        const fill = isBull ? "#ff9f1c" : "#a8e638";

        return `
            <g id="boardCell_${idx}">
                <rect id="boardRect_${idx}" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="8"
                      fill="${fill}" stroke="#3e6b13" stroke-width="2.5" />
                <text x="${box.cx}" y="${box.cy - 4}" fill="#2b4c0c" font-size="10" font-weight="900" text-anchor="middle">#${idx + 1}</text>
                <text x="${box.cx}" y="${box.cy + 13}" fill="#111812" font-size="${isBull ? "14" : "16"}" font-weight="900" text-anchor="middle">${st.shortLabel}</text>
            </g>
        `;
    }).join("");

    const snakesMarkup = BOARD_SNAKES.map(s => drawSnakeCurve(s.head, s.tail, s.body, s.stripe)).join("");
    const laddersMarkup = BOARD_LADDERS.map(l => drawLadderBetween(l.from, l.to, l.color)).join("");

    const tokensMarkup = state.players.map((p, idx) => {
        const startPos = getCellCenter(0);
        const offsetX = (idx % 3 - 1) * 16;
        const offsetY = idx >= 3 ? 20 : 14;
        return `
            <g id="playerToken_${idx}" class="player-token-group"
               transform="translate(${startPos.cx + offsetX}, ${startPos.cy + offsetY})">
                <circle r="12" fill="${p.color}" stroke="#111" stroke-width="2.8" />
                <text y="1" fill="#111" font-size="10" font-weight="900" text-anchor="middle" dominant-baseline="central">P${idx + 1}</text>
            </g>
        `;
    }).join("");

    svg.innerHTML = snakeBodyAndHead + cellsMarkup + snakesMarkup + laddersMarkup + tokensMarkup;
}

function updateBoardVisuals() {
    const active = state.players[state.activeIdx];
    const activeCellIdx = Math.min(20, active.stageIdx);

    activeStages.forEach((_, idx) => {
        const rect = document.getElementById(`boardRect_${idx}`);
        if (!rect) return;
        if (idx === activeCellIdx) {
            rect.setAttribute("stroke", "#ffffff");
            rect.setAttribute("stroke-width", "4");
        } else {
            rect.setAttribute("stroke", "#3e6b13");
            rect.setAttribute("stroke-width", "2.5");
        }
    });

    state.players.forEach((p, idx) => {
        const tok = document.getElementById(`playerToken_${idx}`);
        if (!tok) return;
        const box = getCellCenter(p.stageIdx);
        const offsetX = (idx % 3 - 1) * 16;
        const offsetY = idx >= 3 ? 20 : 14;
        tok.setAttribute("transform", `translate(${box.cx + offsetX}, ${box.cy + offsetY})`);
    });
}

function updateBoardVisuals() {
    const active = state.players[state.activeIdx];
    const activeCellIdx = Math.min(20, active.stageIdx);

    activeStages.forEach((_, idx) => {
        const rect = document.getElementById(`boardRect_${idx}`);
        if (!rect) return;
        if (idx === activeCellIdx) {
            rect.setAttribute("stroke", "#ffffff");
            rect.setAttribute("stroke-width", "4.5");
        } else {
            rect.setAttribute("stroke", "#18201c");
            rect.setAttribute("stroke-width", "3");
        }
    });

    state.players.forEach((p, idx) => {
        const tok = document.getElementById(`playerToken_${idx}`);
        if (!tok) return;
        const box = getCellCenter(p.stageIdx);
        const offsetX = (idx % 3 - 1) * 20;
        const offsetY = idx >= 3 ? 32 : 26;
        tok.setAttribute("transform", `translate(${box.cx + offsetX}, ${box.cy + offsetY})`);
    });
}

/* ---------- UI aktualisieren ---------- */
function updateUI() {
    if (state.players.length === 0) return;

    const active = state.players[state.activeIdx];
    const targetStage = activeStages[Math.min(20, active.stageIdx)];
    const varLabel = config.variant.toUpperCase();

    document.getElementById("headerSubtitle").textContent =
        `${varLabel} • ${config.variant === "nicholson" ? "1+ TREFFER = +1 • 0 TREFFER = -1 • BIS BULLSEYE" : "3 TREFFER = +1 LEITER • 2 = PAR • 1 = -1 • 0 = -2"}`;
    document.getElementById("gameModeBanner").textContent =
        `SNAKES & LADDERS • ${varLabel} • ${state.players.length === 1 ? "SOLO" : `${state.players.length} SPIELER`}`;
    document.getElementById("activePlayerBanner").textContent = `Am Zug: ${active.name}`;
    document.getElementById("roundCounterBanner").textContent = `RUNDE ${active.roundsPlayed + 1}`;

    document.getElementById("heroTargetLabel").textContent = targetStage.shortLabel;
    document.getElementById("heroStageSub").textContent = targetStage.index === 20
        ? "Feld 21 / 21 • Bullseye (DBULL 50)"
        : `Feld ${targetStage.index + 1} / 21 • ${targetStage.fullLabel}`;

    document.getElementById("moveFeedbackBanner").textContent = state.feedbackText;

    document.getElementById("playersCardsGrid").innerHTML = state.players.map((p, idx) => {
        const isAct = idx === state.activeIdx;
        const stLbl = p.stageIdx >= 21 ? "ZIEL!" : activeStages[p.stageIdx].shortLabel;
        return `
            <div class="snakes-player-tile${isAct ? " active" : ""}"
                 style="border-color:${isAct ? p.color : "var(--border)"};">
                <div class="sp-top">
                    <span class="sp-name">${p.name}</span>
                    <span class="sp-dot" style="background:${p.color};"></span>
                </div>
                <div class="sp-stage-big" style="color:${p.color};">${stLbl}</div>
                <div class="sp-meta">Feld ${Math.min(21, p.stageIdx + 1)}/21 • Runden: ${p.roundsPlayed}</div>
            </div>
        `;
    }).join("");

    const stats = getPlayerStats(active);
    const bestSolo = state.players.length === 1 ? getBestSoloRounds() : null;
    document.getElementById("liveStatsGrid").innerHTML = `
        <div class="stat-tile">
            <span>TREFFERQUOTE</span>
            <strong>${stats.doublePct}% (${active.totalHits}/${active.totalDarts})</strong>
        </div>
        <div class="stat-tile">
            <span>SCHLANGEN-RUNDEN (0–1)</span>
            <strong>${stats.snakeRounds}</strong>
        </div>
        <div class="stat-tile">
            <span>SCHWÄCHSTES ZIEL</span>
            <strong>${stats.weakestLabel}</strong>
        </div>
        <div class="stat-tile">
            <span>${bestSolo ? "ERREICHT / REKORD" : "ERREICHTE POSITION"}</span>
            <strong>${stats.clearedCount}/21${bestSolo ? ` • Best: ${bestSolo} Rd.` : ""}</strong>
        </div>
    `;

    const hitsSoFar = state.currentDarts.filter(d => d.isHit).length;
    document.getElementById("turnHitsPreview").textContent = `Treffer in dieser Runde: ${hitsSoFar} / 3`;

    for (let i = 0; i < 3; i++) {
        const d = state.currentDarts[i];
        const box = document.getElementById(`throw${i + 1}`).parentElement;
        document.getElementById(`throw${i + 1}`).textContent = d ? d.rawName : "-";
        document.getElementById(`throwState${i + 1}`).textContent = d
            ? (d.isHit ? `TREFFER (${targetStage.shortLabel})` : "Kein Treffer")
            : "Offen";
        box.classList.toggle("is-hit", Boolean(d && d.isHit));
    }

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
    updateBoardVisuals();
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