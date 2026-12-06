"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const STORAGE_NAMES_KEY = "killer_player_names_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const PLAYER_COLORS = ["#2dd4bf", "#60a5fa", "#c084fc", "#f472b6", "#fb923c", "#4cd987"];
const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];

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
    hitMode: "all", // "all" | "double_only" | "triple_only"
    playerNames: loadSavedNames(),
    maxLives: 5,
    targetLegs: 1
};

let undoStack = [];
let corrState = { index: null, num: 20 };
let animFrameId = null;
let floatingPopups = [];
let pulseWaves = [];
let legWonTimeout = null;

/*
 * Spielphasen & Zähler:
 * - stage: "selection" (Segmentauswahl) | "battle" (Aufbau, Leben & Killer)
 * - roundBuild: Rundenzähler (nur aktuelle Aufnahme, wird beim Spielerwechsel auf 0 gesetzt)
 * - totalBuild: Gesamtaufbau (0 .. maxLives, schaltet ab maxLives auf KILLER)
 * - Killer-Regel: Geht verloren, sobald lives < config.maxLives.
 *   Mit eigenem Segment zuerst fehlende Leben auffüllen -> bei vollen Leben wieder KILLER.
 */
let state = {
    phase: "setup",      // "setup" | "playing" | "leg_over" | "match_over"
    stage: "selection",  // "selection" | "battle"
    battleRound: 1,
    players: [],         // { name, target, color, lives, roundBuild, totalBuild, legs, isKiller, eliminated, lastDarts }
    activeIdx: 0,
    legStarterIdx: 0,
    currentDarts: [],
    turnLocked: false,
    waitingForTakeout: false,
    processedThrowCount: 0,
    bannerTitle: "Segmentauswahl",
    bannerSub: ""
};

function syncKillerStatus(player) {
    if (player.eliminated) {
        player.isKiller = false;
        return;
    }
    const fullLives = player.lives >= config.maxLives;
    const buildComplete = player.totalBuild >= config.maxLives;
    player.isKiller = fullLives && buildComplete;
}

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
                processKillerDart(dart, false);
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

function selectHitMode(mode, el) {
    config.hitMode = mode;
    document.querySelectorAll("#hitModeGrid .choice-tile").forEach(t => t.classList.remove("selected"));
    el.classList.add("selected");
}

function renderNameInputs() {
    const grid = document.getElementById("playerNamesGrid");
    grid.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const currentVal = config.playerNames[i] || DEFAULT_NAMES[i];
        const div = document.createElement("div");
        div.className = "name-field";
        div.innerHTML = `
            <span>SPIELER ${i + 1}</span>
            <input type="text" id="kName_${i}" maxlength="16" value="${currentVal}">
        `;
        const inputEl = div.querySelector("input");
        inputEl.addEventListener("input", () => {
            config.playerNames[i] = inputEl.value.trim() || DEFAULT_NAMES[i];
            saveNamesToStorage(config.playerNames);
        });
        grid.appendChild(div);
    }
}

function syncNameInputs() {
    for (let i = 0; i < 6; i++) {
        const el = document.getElementById(`kName_${i}`);
        if (el) {
            config.playerNames[i] = el.value.trim() || DEFAULT_NAMES[i];
        } else if (!config.playerNames[i]) {
            config.playerNames[i] = DEFAULT_NAMES[i];
        }
    }
    saveNamesToStorage(config.playerNames);
}

function startKillerGame() {
    syncNameInputs();
    config.maxLives = Math.max(1, Math.min(10, parseInt(document.getElementById("maxLivesInput").value, 10) || 5));
    config.targetLegs = Math.max(1, Math.min(15, parseInt(document.getElementById("targetLegsInput").value, 10) || 1));

    state.players = [];
    for (let i = 0; i < config.playerCount; i++) {
        state.players.push({
            name: config.playerNames[i] || DEFAULT_NAMES[i],
            target: null,
            color: PLAYER_COLORS[i % PLAYER_COLORS.length],
            lives: config.maxLives,
            roundBuild: 0,
            totalBuild: 0,
            legs: 0,
            isKiller: false,
            eliminated: false,
            lastDarts: ["-", "-", "-"]
        });
    }

    state.legStarterIdx = 0;
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    startNewLeg();
}

function startNewLeg() {
    if (legWonTimeout) {
        clearTimeout(legWonTimeout);
        legWonTimeout = null;
    }
    undoStack = [];
    floatingPopups = [];
    pulseWaves = [];

    state.phase = "playing";
    state.stage = "selection";
    state.battleRound = 1;
    state.activeIdx = state.legStarterIdx % state.players.length;
    state.currentDarts = [];
    state.turnLocked = false;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;

    state.players.forEach(p => {
        p.target = null;
        p.lives = config.maxLives;
        p.roundBuild = 0;
        p.totalBuild = 0;
        p.isKiller = false;
        p.eliminated = false;
        p.lastDarts = ["-", "-", "-"];
    });

    const starter = state.players[state.activeIdx];
    state.bannerTitle = `Segmentauswahl: ${starter.name} ist am Zug`;
    state.bannerSub = `Triff ein freies Segment (1–20) – Aufbau startet nach der Auswahl bei 0/${config.maxLives}.`;

    updateUI();
    ensureAnimationLoop();
}

/* ---------- Wurf-Parsing & Trefferwert ---------- */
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

function getHitWeight(num, mult) {
    if (num < 1 || num > 20 || mult < 1 || mult > 3) return 0;
    if (config.hitMode === "double_only") return mult === 2 ? 2 : 0;
    if (config.hitMode === "triple_only") return mult === 3 ? 3 : 0;
    return mult; // Single = 1, Double = 2, Triple = 3
}

function isSegmentTakenByOther(segNum, playerIdx) {
    return state.players.some((p, idx) => idx !== playerIdx && !p.eliminated && p.target === segNum);
}

function spawnPopup(segment, text, color) {
    floatingPopups.push({ segment, text, color, alpha: 1, rise: 0 });
}

function spawnPulse(segment, color) {
    pulseWaves.push({ segment, color, radiusScale: 0.35, alpha: 0.92 });
}

/* ---------- Vollständiges Undo (inkl. Killer-Status, Aufbau, Segment, Leben) ---------- */
function createStateSnapshot() {
    return {
        phase: state.phase,
        stage: state.stage,
        battleRound: state.battleRound,
        players: state.players.map(p => ({
            name: p.name,
            target: p.target,
            color: p.color,
            lives: p.lives,
            roundBuild: p.roundBuild,
            totalBuild: p.totalBuild,
            legs: p.legs,
            isKiller: p.isKiller,
            eliminated: p.eliminated,
            lastDarts: [...p.lastDarts]
        })),
        activeIdx: state.activeIdx,
        legStarterIdx: state.legStarterIdx,
        currentDarts: state.currentDarts.map(d => ({ ...d })),
        turnLocked: state.turnLocked,
        waitingForTakeout: false,
        processedThrowCount: state.processedThrowCount,
        bannerTitle: state.bannerTitle,
        bannerSub: state.bannerSub
    };
}

function pushUndoSnapshot() {
    if (state.phase !== "playing") return;
    undoStack.push(createStateSnapshot());
    if (undoStack.length > 150) undoStack.shift();
}

function undoLastAction() {
    if (state.phase !== "playing") return;
    if (legWonTimeout) {
        clearTimeout(legWonTimeout);
        legWonTimeout = null;
    }

    if (undoStack.length > 0) {
        const snapshot = undoStack.pop();
        state = snapshot;
        state.waitingForTakeout = false;
        state.players.forEach(syncKillerStatus);
        closeCorrection();
        updateBoardBadge("ready", false);
        updateUI();
        return;
    }

    if (state.currentDarts.length > 0) {
        state.currentDarts.pop();
        state.turnLocked = false;
        state.waitingForTakeout = false;
        const p = state.players[state.activeIdx];
        p.lastDarts = [0, 1, 2].map(i => state.currentDarts[i] ? state.currentDarts[i].label : "-");
        syncKillerStatus(p);
        closeCorrection();
        updateBoardBadge("ready", false);
        updateUI();
    }
}

function manualAdvanceTurn() {
    if (state.phase !== "playing") return;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    advanceToNextPlayer();
}

/* ---------- Kernlogik: Segmentauswahl, Leben auffüllen & Killer ---------- */
function processKillerDart(dart, skipSnapshot = false) {
    if (!skipSnapshot) pushUndoSnapshot();

    const parsed = parseDartData(dart);
    const activePlayer = state.players[state.activeIdx];
    const dartValue = getHitWeight(parsed.num, parsed.mult);

    let dartLabel = parsed.rawName;
    let checkWinner = false;

    if (state.stage === "selection") {
        if (activePlayer.target !== null) {
            dartLabel = `${parsed.rawName} (Zählt nichts)`;
            state.bannerTitle = `${activePlayer.name}: Segment ${activePlayer.target} steht fest`;
            state.bannerSub = "Weitere Würfe in der Auswahl zählen nichts – bitte Pfeile ziehen.";
        } else if (dartValue > 0) {
            if (isSegmentTakenByOther(parsed.num, state.activeIdx)) {
                dartLabel = `${parsed.rawName} (Belegt!)`;
                state.bannerTitle = `Segment ${parsed.num} ist schon belegt!`;
                state.bannerSub = `${activePlayer.name} muss ein anderes freies Segment treffen.`;
                spawnPopup(parsed.num, "BELEGT!", "#ff6b6b");
            } else {
                activePlayer.target = parsed.num;
                activePlayer.roundBuild = 0;
                activePlayer.totalBuild = 0;
                activePlayer.isKiller = false;
                dartLabel = `${parsed.rawName} → Seg ${parsed.num}`;
                state.bannerTitle = `${activePlayer.name} wählt Segment ${parsed.num}!`;
                state.bannerSub = "Segment fest! Bitte Pfeile ziehen (oder Korrektur anklicken).";
                spawnPulse(parsed.num, activePlayer.color);
                spawnPopup(parsed.num, `SEG ${parsed.num}`, activePlayer.color);

                state.turnLocked = true;
                state.waitingForTakeout = true;
                updateBoardBadge("takeout", true);
            }
        } else {
            dartLabel = `${parsed.rawName} (0)`;
            state.bannerTitle = `${activePlayer.name}: Noch kein Segment gewählt`;
            state.bannerSub = "Triff ein freies Segment (1–20) im gewählten Modus.";
        }
    } else {
        if (activePlayer.target === null && dartValue > 0) {
            if (isSegmentTakenByOther(parsed.num, state.activeIdx)) {
                dartLabel = `${parsed.rawName} (Belegt!)`;
                state.bannerTitle = `Segment ${parsed.num} ist schon belegt!`;
                state.bannerSub = `${activePlayer.name} muss ein anderes freies Segment treffen.`;
                spawnPopup(parsed.num, "BELEGT!", "#ff6b6b");
            } else {
                activePlayer.target = parsed.num;
                activePlayer.roundBuild = 0;
                dartLabel = `${parsed.rawName} → Seg ${parsed.num}`;
                state.bannerTitle = `${activePlayer.name} sichert Segment ${parsed.num}!`;
                state.bannerSub = `Zug: 0 • Aufbau: ${activePlayer.totalBuild}/${config.maxLives} • Leben: ${activePlayer.lives}/${config.maxLives}.`;
                spawnPulse(parsed.num, activePlayer.color);
                spawnPopup(parsed.num, `SEG ${parsed.num}`, activePlayer.color);
            }
        } else if (dartValue > 0 && parsed.num === activePlayer.target) {
            spawnPulse(parsed.num, activePlayer.color);

            // 1. Zuerst fehlende Leben mit dem eigenen Segment auffüllen
            if (activePlayer.lives < config.maxLives) {
                const missingLives = config.maxLives - activePlayer.lives;
                const healed = Math.min(missingLives, dartValue);
                activePlayer.lives += healed;

                // Falls noch Trefferwert übrig bleibt und Aufbau noch nicht komplett ist, restlichen Wert auf Aufbau geben
                const leftover = dartValue - healed;
                let addedBuild = 0;
                if (leftover > 0 && activePlayer.totalBuild < config.maxLives) {
                    addedBuild = Math.min(config.maxLives - activePlayer.totalBuild, leftover);
                    activePlayer.roundBuild += addedBuild;
                    activePlayer.totalBuild += addedBuild;
                }

                syncKillerStatus(activePlayer);

                if (activePlayer.isKiller) {
                    dartLabel = `${parsed.rawName} (+${healed} Leben → KILLER!)`;
                    state.bannerTitle = `${activePlayer.name} IST WIEDER KILLER!`;
                    state.bannerSub = `Leben voll (${activePlayer.lives}/${config.maxLives}) – greife Gegner an!`;
                    spawnPopup(parsed.num, "KILLER!", "#38bdf8");
                } else {
                    const extraText = addedBuild > 0 ? ` • +${addedBuild} Aufbau` : "";
                    dartLabel = `${parsed.rawName} (+${healed} Leben)`;
                    state.bannerTitle = `${activePlayer.name} füllt Leben auf (${activePlayer.lives}/${config.maxLives})`;
                    state.bannerSub = `Noch ${config.maxLives - activePlayer.lives} Leben bis zum KILLER-Status${extraText}.`;
                    spawnPopup(parsed.num, `+${healed} ❤️`, "#4cd987");
                }
            } else if (!activePlayer.isKiller) {
                // Leben sind voll -> Aufbau bis maxLives
                const spaceLeft = Math.max(0, config.maxLives - activePlayer.totalBuild);
                const points = Math.min(spaceLeft, dartValue);
                activePlayer.roundBuild += points;
                activePlayer.totalBuild += points;
                syncKillerStatus(activePlayer);

                if (activePlayer.isKiller) {
                    dartLabel = `${parsed.rawName} (+${points} KILLER!)`;
                    state.bannerTitle = `${activePlayer.name} IST JETZT KILLER!`;
                    state.bannerSub = `Zug: +${activePlayer.roundBuild} • Aufbau: ${activePlayer.totalBuild}/${config.maxLives}.`;
                    spawnPopup(parsed.num, "KILLER!", "#38bdf8");
                } else {
                    dartLabel = `${parsed.rawName} (+${points})`;
                    state.bannerTitle = `${activePlayer.name} baut auf (${activePlayer.totalBuild}/${config.maxLives})`;
                    state.bannerSub = `Zug: +${activePlayer.roundBuild} • Aufbau: ${activePlayer.totalBuild}/${config.maxLives}.`;
                    spawnPopup(parsed.num, `+${points}`, "#4cd987");
                }
            } else {
                dartLabel = `${parsed.rawName} (Voll)`;
                state.bannerTitle = `${activePlayer.name} trifft eigenes volles Segment`;
                state.bannerSub = "Kein Effekt – greife ein Gegner-Segment an!";
                spawnPopup(parsed.num, "VOLL", "#a89f8e");
            }
        } else if (dartValue > 0) {
            const victimIdx = state.players.findIndex(
                (pl, idx) => idx !== state.activeIdx && !pl.eliminated && pl.target === parsed.num
            );
            if (victimIdx !== -1 && activePlayer.isKiller) {
                const victim = state.players[victimIdx];
                const damage = Math.min(victim.lives, dartValue);
                victim.lives = Math.max(0, victim.lives - dartValue);
                spawnPulse(parsed.num, "#ff4d4d");

                if (victim.lives === 0) {
                    victim.eliminated = true;
                    victim.isKiller = false;
                    dartLabel = `${parsed.rawName} (-${damage} KO!)`;
                    state.bannerTitle = `${activePlayer.name} eliminiert ${victim.name}!`;
                    state.bannerSub = `${victim.name} hat 0 Leben und ist AUSGESCHIEDEN.`;
                    spawnPopup(parsed.num, `-${damage} KO!`, "#ff6b6b");
                    checkWinner = true;
                } else {
                    // Opfer hat jetzt weniger als volle Leben -> Killer-Status geht verloren
                    victim.isKiller = false;
                    dartLabel = `${parsed.rawName} (-${damage})`;
                    state.bannerTitle = `${activePlayer.name} trifft ${victim.name} (-${damage} Leben)`;
                    state.bannerSub = `${victim.name} verliert Killer-Status und hat noch ${victim.lives}/${config.maxLives} Leben.`;
                    spawnPopup(parsed.num, `-${damage}`, "#ff6b6b");
                }
            } else if (victimIdx !== -1 && !activePlayer.isKiller) {
                dartLabel = `${parsed.rawName} (Kein Killer)`;
                state.bannerTitle = `${activePlayer.name} ist kein Killer`;
                state.bannerSub = activePlayer.lives < config.maxLives
                    ? `Zuerst eigenes Segment (${activePlayer.target}) auf ${config.maxLives}/${config.maxLives} Leben auffüllen!`
                    : `Aufbau: ${activePlayer.totalBuild}/${config.maxLives} auf Segment ${activePlayer.target}.`;
                spawnPopup(parsed.num, "KEIN KILLER", "#a89f8e");
            } else {
                dartLabel = `${parsed.rawName} (0)`;
                state.bannerTitle = `${activePlayer.name}: ${parsed.rawName}`;
                state.bannerSub = activePlayer.isKiller
                    ? "Ziele auf ein aktives Gegner-Segment!"
                    : (activePlayer.lives < config.maxLives
                        ? `Fülle zuerst deine Leben auf Segment ${activePlayer.target} auf!`
                        : `Ziele auf dein Segment ${activePlayer.target}!`);
            }
        } else {
            dartLabel = `${parsed.rawName} (0)`;
            state.bannerTitle = `${activePlayer.name}: ${parsed.rawName}`;
            state.bannerSub = config.hitMode === "double_only"
                ? "Nur Double-Treffer zählen in diesem Modus."
                : (config.hitMode === "triple_only" ? "Nur Triple-Treffer zählen in diesem Modus." : "Kein gewerteter Segmenttreffer.");
        }
    }

    state.currentDarts.push({ ...parsed, label: dartLabel });
    activePlayer.lastDarts = [0, 1, 2].map(i => state.currentDarts[i] ? state.currentDarts[i].label : "-");

    updateUI();

    if (checkWinner) {
        const alive = state.players.map((pl, idx) => ({ pl, idx })).filter(x => !x.pl.eliminated);
        if (alive.length === 1) {
            state.turnLocked = true;
            legWonTimeout = setTimeout(() => {
                if (state.phase === "playing") {
                    handleLegWon(alive[0].idx, `${alive[0].pl.name} bleibt als letzter Spieler im Leg!`);
                }
            }, 850);
            return;
        }
    }

    if (state.currentDarts.length >= 3 && !state.waitingForTakeout) {
        state.turnLocked = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        state.bannerSub = "Aufnahme beendet – bitte Pfeile ziehen.";
        updateUI();
    }
}

function advanceToNextPlayer() {
    pushUndoSnapshot();
    const total = state.players.length;
    const firstAliveIdx = state.players.findIndex(p => !p.eliminated);
    let nextIdx = state.activeIdx;

    for (let step = 1; step <= total; step++) {
        const idx = (state.activeIdx + step) % total;
        if (!state.players[idx].eliminated) {
            nextIdx = idx;
            break;
        }
    }

    state.players.forEach(pl => {
        pl.roundBuild = 0;
        syncKillerStatus(pl);
    });

    if (state.stage === "selection") {
        const allSelected = state.players.every(pl => pl.eliminated || pl.target !== null);
        if (allSelected) {
            state.stage = "battle";
            state.battleRound = 1;
            state.players.forEach(pl => {
                pl.roundBuild = 0;
                pl.totalBuild = 0;
                pl.isKiller = false;
            });
        }
    } else if (firstAliveIdx !== -1 && nextIdx === firstAliveIdx) {
        state.battleRound++;
    }

    state.activeIdx = nextIdx;
    state.currentDarts = [];
    state.turnLocked = false;
    state.processedThrowCount = 0;

    const p = state.players[state.activeIdx];
    p.lastDarts = ["-", "-", "-"];

    if (state.stage === "selection") {
        state.bannerTitle = `Segmentauswahl: ${p.name} ist am Zug`;
        state.bannerSub = "Triff ein freies Segment (1–20) – nach Treffer bitte Pfeile ziehen.";
    } else if (p.target === null) {
        state.bannerTitle = `${p.name} sucht noch sein Segment`;
        state.bannerSub = "Triff ein freies Segment (1–20), um deine Zahl festzulegen.";
    } else if (p.isKiller) {
        state.bannerTitle = `${p.name} (KILLER): Greife einen Gegner an!`;
        state.bannerSub = "Triff ein Gegner-Segment, um Leben abzuziehen (S=-1, D=-2, T=-3).";
    } else if (p.lives < config.maxLives) {
        state.bannerTitle = `${p.name}: Fülle deine Leben auf Segment ${p.target} auf`;
        state.bannerSub = `Leben: ${p.lives}/${config.maxLives} – erst bei vollen Leben bist du wieder KILLER.`;
    } else {
        state.bannerTitle = `${p.name}: Triff dein Segment (${p.target})`;
        state.bannerSub = `Zug: 0 • Aufbau: ${p.totalBuild}/${config.maxLives} • Leben: ${p.lives}/${config.maxLives}.`;
    }

    updateUI();
}

function handleLegWon(winnerIdx, reasonText) {
    const winner = state.players[winnerIdx];
    winner.legs++;
    const matchOver = winner.legs >= config.targetLegs;
    state.phase = matchOver ? "match_over" : "leg_over";
    state.waitingForTakeout = false;
    updateUI();

    document.getElementById("winModalSub").textContent = matchOver
        ? `MATCH BEENDET (FIRST TO ${config.targetLegs})`
        : `LEG GEWONNEN (${winner.legs}/${config.targetLegs})`;
    document.getElementById("winModalTitle").textContent = matchOver
        ? `${winner.name.toUpperCase()} GEWINNT!`
        : `${winner.name.toUpperCase()} GEWINNT LEG!`;
    document.getElementById("winModalReason").textContent = reasonText;

    document.getElementById("winModalActions").innerHTML = matchOver
        ? `<button type="button" class="start-btn" style="font-size:14px; padding:12px 24px;" onclick="location.reload()">Neues Spiel</button>`
        : `<button type="button" class="next-turn-btn" onclick="continueNextLeg()">Nächstes Leg starten →</button>`;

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
    if (legWonTimeout) {
        clearTimeout(legWonTimeout);
        legWonTimeout = null;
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

    while (undoStack.length > 0 && state.currentDarts.length > 0) {
        const snap = undoStack.pop();
        state = snap;
        if (state.currentDarts.length === 0) break;
    }

    const wasWaitingForTakeout = state.waitingForTakeout;
    state.currentDarts = [];
    state.turnLocked = false;
    state.waitingForTakeout = false;
    state.players[state.activeIdx].roundBuild = 0;
    state.players[state.activeIdx].lastDarts = ["-", "-", "-"];

    closeCorrection();
    saved.forEach(d => {
        if (state.phase === "playing") {
            processKillerDart(d, false);
        }
    });

    if (state.stage === "selection" && state.players[state.activeIdx].target !== null) {
        state.turnLocked = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
    } else if (wasWaitingForTakeout && state.currentDarts.length >= 3) {
        state.turnLocked = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
    }
    updateUI();
}

/* ---------- UI & Dartboard ---------- */
function renderHeartSvg(filled) {
    return filled
        ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`
        : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
}

function updateUI() {
    const modeText = config.hitMode === "all"
        ? "ALLE (S=1, D=2, T=3)"
        : (config.hitMode === "double_only" ? "NUR DOUBLE (2)" : "NUR TRIPLE (3)");
    const phaseLabel = state.stage === "selection"
        ? "SEGMENTAUSWAHL"
        : `RUNDE ${state.battleRound}`;

    document.getElementById("gameFormatBanner").textContent =
        `KILLER • ${phaseLabel} • ${modeText} • ${config.maxLives} LEBEN`;

    const activePlayer = state.players[state.activeIdx];
    document.getElementById("activeTurnBanner").textContent = `Am Zug: ${activePlayer.name}`;
    document.getElementById("boardActionTitle").textContent = state.bannerTitle;
    document.getElementById("boardActionSub").textContent = state.bannerSub;

    if (state.stage === "selection") {
        document.getElementById("turnRuleHint").textContent = activePlayer.target !== null
            ? `Gewählt: Segment ${activePlayer.target} – bitte Pfeile ziehen (oder zur Korrektur anklicken)`
            : "Segmentauswahl: Triff ein freies Segment (1–20)";
    } else if (activePlayer.target === null) {
        document.getElementById("turnRuleHint").textContent = "Noch kein Segment – triff ein freies Segment (1–20)";
    } else if (activePlayer.isKiller) {
        document.getElementById("turnRuleHint").textContent = `KILLER (Seg ${activePlayer.target}) – greife Gegner an!`;
    } else if (activePlayer.lives < config.maxLives) {
        document.getElementById("turnRuleHint").textContent =
            `Leben auffüllen auf Seg ${activePlayer.target} (${activePlayer.lives}/${config.maxLives})`;
    } else {
        document.getElementById("turnRuleHint").textContent =
            `Dein Segment: ${activePlayer.target} • Zug: +${activePlayer.roundBuild} • Aufbau: ${activePlayer.totalBuild}/${config.maxLives}`;
    }

    const grid = document.getElementById("playersGrid");
    grid.innerHTML = state.players.map((p, idx) => {
        const isActive = idx === state.activeIdx && !p.eliminated;
        const segDisplay = p.target !== null ? p.target : "?";

        let heartsHtml = "";
        for (let h = 0; h < config.maxLives; h++) {
            const isFilled = !p.eliminated && h < p.lives;
            const isBroken = p.eliminated && h === config.maxLives - 1;
            heartsHtml += `<span class="heart-icon ${isFilled ? "filled" : "empty"}${isBroken ? " broken" : ""}">${renderHeartSvg(isFilled)}</span>`;
        }

        let badgeHtml = "";
        if (p.eliminated) {
            badgeHtml = `<span class="k-badge-pill pill-out">AUSGESCHIEDEN</span>`;
        } else if (p.isKiller) {
            badgeHtml = `<span class="k-badge-pill pill-killer">KILLER</span>`;
        } else if (p.lives < config.maxLives) {
            badgeHtml = `<span class="k-badge-pill pill-build">LEBEN ${p.lives}/${config.maxLives}</span>`;
        } else {
            badgeHtml = `<span class="k-badge-pill pill-build">AUFBAU ${p.totalBuild}/${config.maxLives}</span>`;
        }

        return `
            <div class="killer-row-card${isActive ? " active-turn" : ""}${p.eliminated ? " eliminated" : ""}"
                 style="border-color:${isActive ? p.color : (p.eliminated ? "rgba(255,77,77,0.35)" : "var(--border)")};">
                <div class="k-row-top">
                    <div class="k-title-seg">
                        ${p.name} · <span class="seg-num" style="color:${p.target !== null ? p.color : "var(--cream-dim)"};">${segDisplay}</span>
                    </div>
                    <div class="k-status-line">
                        <div class="hearts-group" title="Leben: ${p.lives}/${config.maxLives}">${heartsHtml}</div>
                        <span class="k-divider"></span>
                        ${badgeHtml}
                    </div>
                </div>
                <div class="k-mini-darts-row">
                    <div class="k-mini-dart">${p.lastDarts[0]}</div>
                    <div class="k-mini-dart">${p.lastDarts[1]}</div>
                    <div class="k-mini-dart">${p.lastDarts[2]}</div>
                </div>
            </div>
        `;
    }).join("");

    for (let i = 0; i < 3; i++) {
        const el = document.getElementById(`throw${i + 1}`);
        const d = state.currentDarts[i];
        el.textContent = d ? d.label : "-";
    }

    const undoBtn = document.getElementById("undoBtn");
    undoBtn.disabled = state.phase !== "playing" || (undoStack.length === 0 && state.currentDarts.length === 0);
}

function ensureAnimationLoop() {
    if (animFrameId) return;

    const tick = (now) => {
        floatingPopups = floatingPopups.filter(pop => {
            pop.rise += 0.9;
            pop.alpha -= 0.016;
            return pop.alpha > 0;
        });

        pulseWaves = pulseWaves.filter(w => {
            w.radiusScale += 0.025;
            w.alpha -= 0.028;
            return w.alpha > 0;
        });

        drawKillerBoard(now);
        animFrameId = requestAnimationFrame(tick);
    };

    animFrameId = requestAnimationFrame(tick);
}

function drawKillerBoard(now) {
    const canvas = document.getElementById("killerBoardCanvas");
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width || 480);
    const height = Math.max(320, rect.height || 440);
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const cx = width / 2;
    const cy = height / 2 + 8;
    const outerRingR = Math.min(width, height) * 0.39;
    const doubleOuterR = outerRingR * 0.84;
    const doubleInnerR = outerRingR * 0.77;
    const tripleOuterR = outerRingR * 0.54;
    const tripleInnerR = outerRingR * 0.47;
    const bullOuterR = outerRingR * 0.12;
    const bullInnerR = outerRingR * 0.055;

    const sliceAngle = (Math.PI * 2) / 20;
    const pulse = 0.5 + 0.5 * Math.sin((now || 0) * 0.005);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerRingR, 0, Math.PI * 2);
    ctx.fillStyle = "#090b0d";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#3a414d";
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 20; i++) {
        const segNum = BOARD_ORDER[i];
        const startA = -Math.PI / 2 - sliceAngle / 2 + i * sliceAngle;
        const endA = startA + sliceAngle;
        const midA = (startA + endA) / 2;

        const ownerIdx = state.players.findIndex(p => !p.eliminated && p.target === segNum);
        const owner = ownerIdx !== -1 ? state.players[ownerIdx] : null;
        const isActiveTarget = state.players[state.activeIdx] && state.players[state.activeIdx].target === segNum;

        const drawRingSlice = (rIn, rOut, fillStyle, alpha = 1) => {
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, rOut, startA, endA);
            ctx.arc(cx, cy, rIn, endA, startA, true);
            ctx.closePath();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = fillStyle;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.lineWidth = isActiveTarget ? 2.2 : 1;
            ctx.strokeStyle = isActiveTarget ? "#4cd987" : "rgba(220, 225, 232, 0.22)";
            ctx.stroke();
            ctx.restore();
        };

        const evenSeg = i % 2 === 0;
        const singleCol = evenSeg ? "#181c22" : "#242933";
        const ringHighlightCol = evenSeg ? "#9e1c20" : "#166534";

        if (!owner) {
            drawRingSlice(bullOuterR, tripleInnerR, singleCol, 1);
            drawRingSlice(tripleInnerR, tripleOuterR, ringHighlightCol, 0.65);
            drawRingSlice(tripleOuterR, doubleInnerR, singleCol, 1);
            drawRingSlice(doubleInnerR, doubleOuterR, ringHighlightCol, 0.65);
        } else {
            const progRatio = Math.max(0.15, Math.min(1, owner.totalBuild / config.maxLives));
            const baseAlpha = owner.isKiller ? (0.48 + pulse * 0.25) : (0.22 + progRatio * 0.45);
            drawRingSlice(bullOuterR, tripleInnerR, owner.color, baseAlpha * 0.72);
            drawRingSlice(tripleInnerR, tripleOuterR, owner.color, Math.min(0.95, baseAlpha + 0.15));
            drawRingSlice(tripleOuterR, doubleInnerR, owner.color, baseAlpha * 0.78);
            drawRingSlice(doubleInnerR, doubleOuterR, owner.color, Math.min(0.98, baseAlpha + 0.22));
        }

        const labelR = (doubleOuterR + outerRingR) / 2;
        const lx = cx + Math.cos(midA) * labelR;
        const ly = cy + Math.sin(midA) * labelR;

        ctx.save();
        ctx.font = isActiveTarget ? "700 13px 'Chakra Petch', sans-serif" : "700 12px 'Chakra Petch', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = owner ? owner.color : "#f4ecdc";
        ctx.fillText(String(segNum), lx, ly);

        if (owner && owner.isKiller) {
            const badgeR = outerRingR + 14;
            const bx = cx + Math.cos(midA) * badgeR;
            const by = cy + Math.sin(midA) * badgeR;
            ctx.fillStyle = "#38bdf8";
            ctx.font = "700 9px 'Chakra Petch', sans-serif";
            ctx.fillText("KILLER", bx, by);
        }
        ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, bullOuterR, 0, Math.PI * 2);
    ctx.fillStyle = "#166534";
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(244, 236, 220, 0.3)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, bullInnerR, 0, Math.PI * 2);
    ctx.fillStyle = "#b91c1c";
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    pulseWaves.forEach(w => {
        const idx = BOARD_ORDER.indexOf(w.segment);
        if (idx === -1) return;
        const midA = -Math.PI / 2 + idx * sliceAngle;
        const wx = cx + Math.cos(midA) * (doubleOuterR * 0.72);
        const wy = cy + Math.sin(midA) * (doubleOuterR * 0.72);

        ctx.save();
        ctx.beginPath();
        ctx.arc(wx, wy, outerRingR * w.radiusScale, 0, Math.PI * 2);
        ctx.strokeStyle = w.color;
        ctx.globalAlpha = Math.max(0, w.alpha);
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    });

    floatingPopups.forEach(pop => {
        const idx = BOARD_ORDER.indexOf(pop.segment);
        if (idx === -1) return;
        const midA = -Math.PI / 2 + idx * sliceAngle;
        const px = cx + Math.cos(midA) * (doubleOuterR * 0.7);
        const py = cy + Math.sin(midA) * (doubleOuterR * 0.7) - pop.rise;

        ctx.save();
        ctx.globalAlpha = Math.max(0, pop.alpha);
        ctx.font = "700 15px 'Chakra Petch', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = pop.color;
        ctx.shadowColor = "#000";
        ctx.shadowBlur = 6;
        ctx.fillText(pop.text, px, py);
        ctx.restore();
    });
}

window.addEventListener("resize", () => {
    if (state.phase !== "setup") drawKillerBoard(performance.now());
});

function abortGame() {
    if (state.phase === "setup" || confirm("Aktuelles Killer-Spiel wirklich abbrechen?")) {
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