"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const STORAGE_NAMES_KEY = "halveit_player_names_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const PLAYER_COLORS = ["#4cd987", "#8ec5ff", "#e0a82e", "#ff8585", "#c084fc", "#2dd4bf"];
const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];

const CLASSIC_TARGETS = [
    { type: "num", num: 20, label: "20" },
    { type: "num", num: 19, label: "19" },
    { type: "num", num: 18, label: "18" },
    { type: "num", num: 17, label: "17" },
    { type: "num", num: 16, label: "16" },
    { type: "num", num: 15, label: "15" },
    { type: "exact", num: 14, mult: 2, label: "D14" },
    { type: "exact", num: 13, mult: 3, label: "T13" },
    { type: "bull", num: 25, label: "BULL" }
];

const CUSTOM_POOL = [
    ...Array.from({ length: 20 }, (_, i) => {
        const n = 20 - i;
        return { type: "num", num: n, label: String(n) };
    }),
    { type: "any_double", label: "DOUBLE" },
    { type: "any_triple", label: "TRIPLE" },
    { type: "exact", num: 14, mult: 2, label: "D14" },
    { type: "exact", num: 13, mult: 3, label: "T13" },
    { type: "bull", num: 25, label: "BULL" }
];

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
    playerCount: 2,
    gameMode: "classic",       // "classic" | "random" | "custom"
    penaltyMode: "halve",      // "halve" | "minus50"
    doubleOrNothingEnabled: false,
    customTargets: CLASSIC_TARGETS.map(t => ({ ...t })),
    playerNames: loadSavedNames()
};

let state = {
    phase: "setup",            // "setup" | "playing" | "game_over"
    targets: [],
    roundIndex: 0,
    activeIdx: 0,
    players: [],
    currentDarts: [],
    doubleOrNothingActive: false,
    turnLocked: false,
    waitingForTakeout: false,
    processedThrowCount: 0,
    bannerTitle: "",
    bannerSub: "",
    rollerOffsetIndex: 0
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
                processHalveDart(dart, false);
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
            finalizeTurnAndAdvance();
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
        badge.className = "status-badge status-takeout";
    } else if (status === "disconnected") {
        badge.textContent = "Board getrennt";
        badge.className = "status-badge status-disconnected";
    } else {
        badge.textContent = "Board: Bereit";
        badge.className = "status-badge status-ready";
    }
}

/* ---------- Setup & Dropdown-Kacheln ---------- */
function closeAllDropdowns() {
    document.querySelectorAll(".dd-field.open").forEach(f => f.classList.remove("open"));
}

function toggleDropdown(key, ev) {
    if (ev) ev.stopPropagation();
    const map = {
        playerCount: "ddPlayerCount",
        gameMode: "ddGameMode",
        penaltyMode: "ddPenaltyMode",
        customTarget: "ddCustomTarget"
    };
    const el = document.getElementById(map[key]);
    if (!el) return;
    const wasOpen = el.classList.contains("open");
    closeAllDropdowns();
    if (!wasOpen) el.classList.add("open");
}

document.addEventListener("click", (e) => {
    if (!e.target.closest(".dd-field")) {
        closeAllDropdowns();
    }
});

function initSetup() {
    renderPlayerCountTiles();
    renderGameModeTiles();
    renderPenaltyModeTiles();
    renderCustomTargetTiles();
    renderCustomSelectedChips();
    renderNameInputs();
    updateDonConfigChip();
    initTableRollerInteractions();
}

function renderPlayerCountTiles() {
    const grid = document.getElementById("tilesPlayerCount");
    grid.innerHTML = "";
    for (let c = 1; c <= 6; c++) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "mini-tile" + (config.playerCount === c ? " selected" : "");
        tile.textContent = `${c}`;
        tile.onclick = () => {
            config.playerCount = c;
            document.getElementById("ddPlayerCountVal").textContent = `${c} Spieler`;
            renderPlayerCountTiles();
            renderNameInputs();
            closeAllDropdowns();
        };
        grid.appendChild(tile);
    }
}

function renderGameModeTiles() {
    const modes = [
        { id: "classic", label: "Classic", text: "Classic (9 Runden)" },
        { id: "random", label: "Random", text: "Random (9 Runden)" },
        { id: "custom", label: "Custom", text: "Custom (Eigene Ziele)" }
    ];
    const grid = document.getElementById("tilesGameMode");
    grid.innerHTML = "";
    modes.forEach(m => {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "mini-tile" + (config.gameMode === m.id ? " selected" : "");
        tile.textContent = m.label;
        tile.onclick = () => {
            config.gameMode = m.id;
            document.getElementById("ddGameModeVal").textContent = m.text;
            document.getElementById("customTargetsBlock").style.display = m.id === "custom" ? "block" : "none";
            renderGameModeTiles();
            closeAllDropdowns();
        };
        grid.appendChild(tile);
    });
}

function renderPenaltyModeTiles() {
    const penalties = [
        { id: "halve", label: "Halbieren ÷2", text: "Halbieren (÷2)" },
        { id: "minus50", label: "No-Halve -50", text: "No-Halve (-50)" }
    ];
    const grid = document.getElementById("tilesPenaltyMode");
    grid.innerHTML = "";
    penalties.forEach(p => {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "mini-tile" + (config.penaltyMode === p.id ? " selected" : "");
        tile.textContent = p.label;
        tile.onclick = () => {
            config.penaltyMode = p.id;
            document.getElementById("ddPenaltyModeVal").textContent = p.text;
            renderPenaltyModeTiles();
            closeAllDropdowns();
        };
        grid.appendChild(tile);
    });
}

function renderCustomTargetTiles() {
    const grid = document.getElementById("tilesCustomTarget");
    grid.innerHTML = "";
    CUSTOM_POOL.forEach(item => {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "mini-tile";
        tile.textContent = item.label;
        tile.onclick = () => {
            config.customTargets.push({ ...item });
            renderCustomSelectedChips();
        };
        grid.appendChild(tile);
    });
}

function renderCustomSelectedChips() {
    const list = document.getElementById("selectedTargetsList");
    list.innerHTML = "";
    if (config.customTargets.length === 0) {
        list.innerHTML = `<span style="font-size:12px; color:var(--cream-dim);">Noch keine Ziele gewählt – klicke oben auf „Ziel-Kacheln wählen“.</span>`;
        return;
    }
    config.customTargets.forEach((t, idx) => {
        const chip = document.createElement("span");
        chip.className = "target-chip";
        chip.innerHTML = `<span>${idx + 1}. ${t.label}</span><button type="button" onclick="removeCustomTarget(${idx})">×</button>`;
        list.appendChild(chip);
    });
}

function removeCustomTarget(idx) {
    config.customTargets.splice(idx, 1);
    renderCustomSelectedChips();
}

function resetCustomToClassic() {
    config.customTargets = CLASSIC_TARGETS.map(t => ({ ...t }));
    renderCustomSelectedChips();
}

function clearCustomTargets() {
    config.customTargets = [];
    renderCustomSelectedChips();
}

function toggleDoubleOrNothingConfig() {
    config.doubleOrNothingEnabled = !config.doubleOrNothingEnabled;
    updateDonConfigChip();
}

function updateDonConfigChip() {
    const chip = document.getElementById("donConfigChip");
    if (chip) chip.classList.toggle("active", config.doubleOrNothingEnabled);
}

function renderNameInputs() {
    const grid = document.getElementById("playerNamesGrid");
    grid.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const val = config.playerNames[i] || DEFAULT_NAMES[i];
        const box = document.createElement("div");
        box.className = "name-input-box";
        box.innerHTML = `<span>SPIELER ${i + 1}</span><input type="text" maxlength="16" value="${val}">`;
        const inp = box.querySelector("input");
        inp.addEventListener("input", () => {
            config.playerNames[i] = inp.value.trim() || DEFAULT_NAMES[i];
            saveNamesToStorage(config.playerNames);
        });
        grid.appendChild(box);
    }
}

function buildRoundTargets() {
    if (config.gameMode === "custom") {
        if (config.customTargets.length > 0) {
            return config.customTargets.map(t => ({ ...t }));
        }
        return CLASSIC_TARGETS.map(t => ({ ...t }));
    }
    if (config.gameMode === "random") {
        const pool = [...CUSTOM_POOL];
        const picked = [];
        for (let i = 0; i < 9; i++) {
            const idx = Math.floor(Math.random() * pool.length);
            picked.push({ ...pool[idx] });
        }
        return picked;
    }
    return CLASSIC_TARGETS.map(t => ({ ...t }));
}

function startHalveItGame() {
    closeAllDropdowns();
    const targets = buildRoundTargets();
    const roundsCount = targets.length;

    state.phase = "playing";
    state.targets = targets;
    state.roundIndex = 0;
    state.activeIdx = 0;
    state.currentDarts = [];
    state.doubleOrNothingActive = false;
    state.turnLocked = false;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    state.rollerOffsetIndex = 0;
    state.players = [];

    for (let i = 0; i < config.playerCount; i++) {
        state.players.push({
            name: config.playerNames[i] || DEFAULT_NAMES[i],
            color: PLAYER_COLORS[i % PLAYER_COLORS.length],
            score: 0,
            roundScores: Array(roundsCount).fill(null)
        });
    }

    buildDrumSlots();
    syncTurnBanner();
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    updateUI();
}

function restartSameSetup() {
    document.getElementById("endModal").classList.remove("open");
    startHalveItGame();
}

/* ---------- Stromzähler-Walze (Ziele) ---------- */
function buildDrumSlots() {
    const track = document.getElementById("targetDrumTrack");
    if (!track) return;
    track.innerHTML = state.targets.map((t, idx) => `
        <div class="drum-slot" data-slot-idx="${idx}">
            <div class="drum-slot-round">RUNDE ${idx + 1}</div>
            <div class="drum-slot-val">${t.label}</div>
            <div class="drum-slot-tag" id="drumTag_${idx}">NÄCHSTES</div>
        </div>
    `).join("");
}

function updateTargetDrum() {
    const track = document.getElementById("targetDrumTrack");
    const viewport = document.getElementById("targetDrumViewport");
    if (!track || !viewport) return;

    const firstSlot = track.querySelector(".drum-slot");
    const slotWidth = firstSlot ? firstSlot.offsetWidth : 184;
    const activeRound = Math.min(state.roundIndex, state.targets.length - 1);

    const offsetPx = -(activeRound * slotWidth + slotWidth / 2);
    track.style.transform = `translateX(${offsetPx}px)`;

    track.querySelectorAll(".drum-slot").forEach((slot, idx) => {
        slot.classList.remove("is-prev", "is-active", "is-next", "is-far");
        const tagEl = document.getElementById(`drumTag_${idx}`);

        if (idx === activeRound) {
            slot.classList.add("is-active");
            if (tagEl) tagEl.textContent = "AKTIV";
        } else if (idx === activeRound - 1) {
            slot.classList.add("is-prev");
            if (tagEl) tagEl.textContent = "VORHER";
        } else if (idx === activeRound + 1) {
            slot.classList.add("is-next");
            if (tagEl) tagEl.textContent = "DANACH";
        } else {
            slot.classList.add("is-far");
            if (tagEl) tagEl.textContent = idx < activeRound ? "ERLEDIGT" : `RUNDE ${idx + 1}`;
        }
    });
}

window.addEventListener("resize", () => {
    if (state.phase === "playing") {
        updateTargetDrum();
        applyTableRollerTransform(false);
    }
});

/* ---------- Drehbare Rundentafel-Walze ---------- */
function getMaxRollerOffset() {
    return Math.max(0, state.targets.length - 3);
}

function spinTableRoller(delta) {
    const maxOff = getMaxRollerOffset();
    state.rollerOffsetIndex = Math.max(0, Math.min(maxOff, state.rollerOffsetIndex + delta));
    applyTableRollerTransform(false);
}

function syncTableRollerToActive() {
    const maxOff = getMaxRollerOffset();
    state.rollerOffsetIndex = Math.max(0, Math.min(maxOff, state.roundIndex - 1));
    applyTableRollerTransform(false);
}

function applyTableRollerTransform(isDragging, extraPx = 0) {
    const track = document.getElementById("tableRollerTrack");
    if (!track) return;
    track.classList.toggle("dragging", Boolean(isDragging));
    const rowH = 52;
    const y = -(state.rollerOffsetIndex * rowH) + extraPx;
    track.style.transform = `translateY(${y}px)`;
}

function initTableRollerInteractions() {
    const viewport = document.getElementById("tableRollerViewport");
    if (!viewport) return;

    viewport.addEventListener("wheel", (e) => {
        if (state.phase !== "playing") return;
        e.preventDefault();
        spinTableRoller(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    let dragging = false;
    let startY = 0;
    let currentDeltaPx = 0;

    viewport.addEventListener("pointerdown", (e) => {
        if (state.phase !== "playing") return;
        dragging = true;
        startY = e.clientY;
        currentDeltaPx = 0;
        viewport.setPointerCapture(e.pointerId);
    });

    viewport.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        currentDeltaPx = e.clientY - startY;
        applyTableRollerTransform(true, currentDeltaPx);
    });

    const finishDrag = () => {
        if (!dragging) return;
        dragging = false;
        const rowH = 52;
        const stepShift = -Math.round(currentDeltaPx / rowH);
        const maxOff = getMaxRollerOffset();
        state.rollerOffsetIndex = Math.max(0, Math.min(maxOff, state.rollerOffsetIndex + stepShift));
        applyTableRollerTransform(false, 0);
    };

    viewport.addEventListener("pointerup", finishDrag);
    viewport.addEventListener("pointercancel", finishDrag);
}

/* ---------- Dart-Auswertung ---------- */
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
        const isDoubleBull = upper === "DBULL" || upper === "50" || num === 50 || mult === 2;
        return {
            rawName: isDoubleBull ? "DBULL" : "SBULL",
            num: 25,
            mult: isDoubleBull ? 2 : 1
        };
    }

    const prefixMatch = upper.match(/^([SDT])\s*(\d{1,2})$/);
    if (prefixMatch) {
        const prefixMult = prefixMatch[1] === "T" ? 3 : (prefixMatch[1] === "D" ? 2 : 1);
        const parsedNum = parseInt(prefixMatch[2], 10);
        return {
            rawName: `${prefixMatch[1]}${parsedNum}`,
            num: parsedNum,
            mult: mult > 0 ? mult : prefixMult
        };
    }

    if (num >= 1 && num <= 20) {
        const safeMult = mult >= 1 && mult <= 3 ? mult : 1;
        const prefix = safeMult === 3 ? "T" : (safeMult === 2 ? "D" : "S");
        return {
            rawName: rawName.includes(prefix) ? rawName : `${prefix}${num}`,
            num,
            mult: safeMult
        };
    }

    return { rawName: "MISS", num: 0, mult: 0 };
}

function evaluateDartAgainstTarget(parsed, target) {
    if (!target || parsed.num === 0 || parsed.mult === 0) {
        return { hit: false, pts: 0 };
    }

    if (target.type === "num") {
        if (parsed.num === target.num && parsed.num >= 1 && parsed.num <= 20) {
            return { hit: true, pts: parsed.num * parsed.mult };
        }
        return { hit: false, pts: 0 };
    }

    if (target.type === "exact") {
        if (parsed.num === target.num && parsed.mult === target.mult) {
            return { hit: true, pts: parsed.num * parsed.mult };
        }
        return { hit: false, pts: 0 };
    }

    if (target.type === "bull") {
        if (parsed.num === 25) {
            return { hit: true, pts: parsed.mult === 2 ? 50 : 25 };
        }
        return { hit: false, pts: 0 };
    }

    if (target.type === "any_double") {
        if (parsed.mult === 2 && parsed.num >= 1 && parsed.num <= 20) {
            return { hit: true, pts: parsed.num * 2 };
        }
        return { hit: false, pts: 0 };
    }

    if (target.type === "any_triple") {
        if (parsed.mult === 3 && parsed.num >= 1 && parsed.num <= 20) {
            return { hit: true, pts: parsed.num * 3 };
        }
        return { hit: false, pts: 0 };
    }

    return { hit: false, pts: 0 };
}

function describeTargetRule(target) {
    if (!target) return "";
    if (target.type === "num") return `Single, Double oder Triple auf ${target.num} zählt`;
    if (target.type === "exact") {
        return target.mult === 2
            ? `Nur Double ${target.num} zählt (${target.num * 2} Pkt)`
            : `Nur Triple ${target.num} zählt (${target.num * 3} Pkt)`;
    }
    if (target.type === "bull") return "Single Bull = 25 Pkt • Double Bull = 50 Pkt";
    if (target.type === "any_double") return "Jedes Double (D1–D20) zählt doppelt";
    if (target.type === "any_triple") return "Jedes Triple (T1–T20) zählt dreifach";
    return "";
}

/* ---------- Undo & Zuglogik ---------- */
function createSnapshot() {
    return {
        phase: state.phase,
        targets: state.targets.map(t => ({ ...t })),
        roundIndex: state.roundIndex,
        activeIdx: state.activeIdx,
        players: state.players.map(p => ({
            name: p.name,
            color: p.color,
            score: p.score,
            roundScores: [...p.roundScores]
        })),
        currentDarts: state.currentDarts.map(d => ({ ...d })),
        doubleOrNothingActive: state.doubleOrNothingActive,
        turnLocked: state.turnLocked,
        waitingForTakeout: false,
        processedThrowCount: state.processedThrowCount,
        bannerTitle: state.bannerTitle,
        bannerSub: state.bannerSub,
        rollerOffsetIndex: state.rollerOffsetIndex
    };
}

function pushUndo() {
    if (state.phase !== "playing") return;
    undoStack.push(createSnapshot());
    if (undoStack.length > 150) undoStack.shift();
}

function undoLastAction() {
    if (state.phase !== "playing" || undoStack.length === 0) return;
    state = undoStack.pop();
    state.waitingForTakeout = false;
    closeCorrection();
    updateBoardBadge("ready", false);
    updateUI();
}

function toggleTurnDoubleOrNothing() {
    if (!config.doubleOrNothingEnabled || state.phase !== "playing" || state.currentDarts.length > 0 || state.turnLocked) {
        return;
    }
    pushUndo();
    state.doubleOrNothingActive = !state.doubleOrNothingActive;
    syncTurnBanner();
    updateUI();
}

function processHalveDart(dart, skipSnapshot = false) {
    if (!skipSnapshot) pushUndo();

    const parsed = parseDartData(dart);
    const target = state.targets[state.roundIndex];
    const evalRes = evaluateDartAgainstTarget(parsed, target);
    const label = evalRes.hit ? `${parsed.rawName} (+${evalRes.pts})` : `${parsed.rawName} (0)`;

    state.currentDarts.push({
        ...parsed,
        pts: evalRes.pts,
        hit: evalRes.hit,
        label
    });

    if (state.currentDarts.length >= 3) {
        state.turnLocked = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        state.bannerSub = "3 Darts geworfen – bitte Pfeile ziehen (oder Weiter klicken).";
    }

    updateUI();
}

function manualAdvanceTurn() {
    if (state.phase !== "playing") return;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    finalizeTurnAndAdvance();
}

function finalizeTurnAndAdvance() {
    const prevRound = state.roundIndex;
    pushUndo();

    const player = state.players[state.activeIdx];
    const anyHit = state.currentDarts.some(d => d.hit);
    let rawRoundPts = state.currentDarts.reduce((sum, d) => sum + d.pts, 0);

    if (anyHit) {
        if (state.doubleOrNothingActive) {
            rawRoundPts *= 2;
        }
        player.score += rawRoundPts;
        player.roundScores[state.roundIndex] = `+${rawRoundPts}`;
    } else {
        const before = player.score;
        if (config.penaltyMode === "minus50") {
            player.score = Math.max(0, before - 50);
            player.roundScores[state.roundIndex] = `-${before - player.score}`;
        } else {
            const after = state.doubleOrNothingActive
                ? Math.floor(before / 4)
                : Math.floor(before / 2);
            player.score = after;
            player.roundScores[state.roundIndex] = `÷${state.doubleOrNothingActive ? 4 : 2} (${after})`;
        }
    }

    const nextPlayerIdx = state.activeIdx + 1;
    if (nextPlayerIdx < state.players.length) {
        state.activeIdx = nextPlayerIdx;
    } else {
        state.activeIdx = 0;
        state.roundIndex++;
    }

    if (state.roundIndex !== prevRound && state.roundIndex < state.targets.length) {
        state.rollerOffsetIndex = Math.max(0, Math.min(getMaxRollerOffset(), state.roundIndex - 1));
    }

    state.currentDarts = [];
    state.doubleOrNothingActive = false;
    state.turnLocked = false;
    state.processedThrowCount = 0;

    if (state.roundIndex >= state.targets.length) {
        finishGame();
        return;
    }

    syncTurnBanner();
    updateUI();
}

function syncTurnBanner() {
    const p = state.players[state.activeIdx];
    const t = state.targets[state.roundIndex];
    const donText = state.doubleOrNothingActive ? " • DOUBLE OR NOTHING AKTIV" : "";
    state.bannerTitle = `${p.name} ist am Zug • Ziel ${t.label}${donText}`;
    state.bannerSub = `Aktueller Stand von ${p.name}: ${p.score} Punkte.`;
}

function finishGame() {
    state.phase = "game_over";
    updateUI();

    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    const topScore = sorted[0].score;
    const winners = sorted.filter(p => p.score === topScore);

    document.getElementById("endWinnerTitle").textContent = winners.length > 1
        ? `UNENTSCHIEDEN (${topScore} PKT)`
        : `${winners[0].name.toUpperCase()} GEWINNT!`;
    document.getElementById("endWinnerSub").textContent = `Endergebnis nach ${state.targets.length} Runden: ${topScore} Punkte`;

    document.getElementById("endStandings").innerHTML = sorted.map((p, idx) => `
        <div class="standing-row">
            <span>#${idx + 1} ${p.name}</span>
            <span>${p.score} Pkt</span>
        </div>
    `).join("");

    document.getElementById("endModal").classList.add("open");
}

/* ---------- Korrektur-Modal ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing") return;
    corrState.index = idx;
    corrState.num = (state.currentDarts[idx] && state.currentDarts[idx].num) || 20;

    document.getElementById("corrModalTitle").textContent = idx < state.currentDarts.length
        ? `DART ${idx + 1} KORRIGIEREN`
        : `DART ${idx + 1} NACHTRAGEN`;

    const numGrid = document.getElementById("corrNumGrid");
    numGrid.innerHTML = "";
    for (let n = 1; n <= 20; n++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "corr-num-btn" + (corrState.num === n ? " selected" : "");
        b.textContent = n;
        b.onclick = () => {
            corrState.num = n;
            numGrid.querySelectorAll(".corr-num-btn").forEach(x => x.classList.remove("selected"));
            b.classList.add("selected");
        };
        numGrid.appendChild(b);
    }

    const bullBtn = document.createElement("button");
    bullBtn.type = "button";
    bullBtn.className = "corr-num-btn" + (corrState.num === 25 ? " selected" : "");
    bullBtn.textContent = "BULL";
    bullBtn.onclick = () => {
        corrState.num = 25;
        numGrid.querySelectorAll(".corr-num-btn").forEach(x => x.classList.remove("selected"));
        bullBtn.classList.add("selected");
    };
    numGrid.appendChild(bullBtn);

    document.getElementById("corrMultRow").innerHTML = `
        <button type="button" class="hdr-btn" onclick="applyDartCorrection(1)">SINGLE</button>
        <button type="button" class="hdr-btn" onclick="applyDartCorrection(2)">DOUBLE</button>
        <button type="button" class="hdr-btn" onclick="applyDartCorrection(3)">TRIPLE</button>
        <button type="button" class="hdr-btn" onclick="applyDartCorrection(0)">MISS</button>
    `;

    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.index = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyDartCorrection(mult) {
    if (corrState.index === null) return;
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

    while (undoStack.length > 0 && state.currentDarts.length > 0) {
        const snap = undoStack.pop();
        state = snap;
        if (state.currentDarts.length === 0) break;
    }

    state.currentDarts = [];
    state.turnLocked = false;
    state.waitingForTakeout = false;
    closeCorrection();

    saved.forEach(d => {
        if (state.phase === "playing") {
            processHalveDart(d, false);
        }
    });
    updateUI();
}

/* ---------- UI-Rendering ---------- */
function updateUI() {
    if (state.phase === "setup") return;

    const modeLabel = config.gameMode.toUpperCase();
    const penLabel = config.penaltyMode === "minus50" ? "NO-HALVE (-50)" : "HALBIEREN (÷2)";
    document.getElementById("gameFormatBanner").textContent =
        `HALVE-IT • ${modeLabel} • ${penLabel}`;

    const activePlayer = state.players[state.activeIdx];
    const activeTarget = state.targets[Math.min(state.roundIndex, state.targets.length - 1)];

    document.getElementById("activeTurnBanner").textContent = `Am Zug: ${activePlayer.name}`;
    document.getElementById("targetRoundMeta").textContent = `RUNDE ${Math.min(state.roundIndex + 1, state.targets.length)} VON ${state.targets.length}`;
    document.getElementById("targetHeroRule").textContent = describeTargetRule(activeTarget);

    const donTag = document.getElementById("targetDonTag");
    const centerFrame = document.getElementById("drumCenterFrame");
    if (donTag) donTag.style.display = state.doubleOrNothingActive ? "inline-block" : "none";
    if (centerFrame) centerFrame.classList.toggle("don-mode", state.doubleOrNothingActive);

    updateTargetDrum();

    document.getElementById("boardActionTitle").textContent = state.bannerTitle;
    document.getElementById("boardActionSub").textContent = state.bannerSub;
    document.getElementById("roundTargetBadge").textContent = `ZIEL: ${activeTarget.label}`;

    const donBtn = document.getElementById("donTurnBtn");
    donBtn.style.display = config.doubleOrNothingEnabled ? "inline-flex" : "none";
    donBtn.classList.toggle("active", state.doubleOrNothingActive);
    donBtn.disabled = state.currentDarts.length > 0 || state.turnLocked;

    const baseRoundPts = state.currentDarts.reduce((s, d) => s + d.pts, 0);
    const previewPts = baseRoundPts * (state.doubleOrNothingActive ? 2 : 1);

    // Große Spieler-Kacheln (ohne Herzen)
    document.getElementById("playersScoreCards").innerHTML = state.players.map((p, idx) => {
        const isActive = idx === state.activeIdx && state.phase === "playing";
        const lastCompleted = [...p.roundScores].reverse().find(v => v !== null && v !== undefined);
        const lastCls = lastCompleted ? (String(lastCompleted).startsWith("+") ? "hit" : "halved") : "";
        const lastText = lastCompleted ? `Letzte: ${lastCompleted}` : "Bereit";
        const liveGain = isActive && previewPts > 0 ? `<span class="p-round-preview">+${previewPts}</span>` : "";

        return `
            <div class="p-score-card${isActive ? " active" : ""}">
                <div class="p-card-top">
                    <div class="p-score-name" style="color:${p.color};">${p.name}</div>
                    ${isActive ? `<span class="p-active-tag">AM ZUG</span>` : ""}
                </div>
                <div class="p-card-mid">
                    <div>
                        <span class="p-score-pts">${p.score}</span><span class="p-score-unit">PKT</span>
                    </div>
                    ${liveGain}
                </div>
                <div class="p-last-row">
                    <span>Runde ${Math.min(state.roundIndex + 1, state.targets.length)}/${state.targets.length}</span>
                    <span class="${lastCls}">${lastText}</span>
                </div>
            </div>
        `;
    }).join("");

    // Aktuelle Aufnahme (3 Dart-Slots mit Korrektur)
    for (let i = 0; i < 3; i++) {
        const d = state.currentDarts[i];
        document.getElementById(`dartVal${i}`).textContent = d ? d.label : "-";
    }

    document.getElementById("turnSummaryBox").innerHTML =
        `Rundenpunkte: <strong>${previewPts}</strong> • Aktueller Stand: <strong>${activePlayer.score}</strong>`;

    // Drehbare Rundentafel-Walze
    const colTemplate = `92px repeat(${state.players.length}, minmax(74px, 1fr))`;
    const rollerTrack = document.getElementById("tableRollerTrack");
    rollerTrack.innerHTML = state.targets.map((t, rIdx) => {
        const isCurrent = rIdx === state.roundIndex && state.phase === "playing";
        const cellsHtml = state.players.map(p => {
            const val = p.roundScores[rIdx];
            if (val === null || val === undefined) {
                return `<div class="roller-cell">-</div>`;
            }
            const cls = String(val).startsWith("+") ? "hit" : "halved";
            return `<div class="roller-cell ${cls}">${val}</div>`;
        }).join("");

        return `
            <div class="roller-row${isCurrent ? " is-active-round" : ""}" style="grid-template-columns:${colTemplate};">
                <div class="roller-target">R${rIdx + 1}: ${t.label}</div>
                ${cellsHtml}
            </div>
        `;
    }).join("");

    state.rollerOffsetIndex = Math.max(0, Math.min(getMaxRollerOffset(), state.rollerOffsetIndex));
    applyTableRollerTransform(false, 0);

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
}

function abortGame() {
    if (state.phase === "setup" || confirm("Aktuelles Halve-It-Spiel wirklich abbrechen?")) {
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