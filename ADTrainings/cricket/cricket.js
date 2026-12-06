"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const NAMES_STORAGE_KEY = "cricket_player_names_v1";
const SOUND_STORAGE_KEY = "cricket_sound_enabled_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];
const BOARD_SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

const TARGET_SETS = {
    standard: [20, 19, 18, 17, 16, 15, 25],
    extended: [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 25]
};

const SOUND_FILES = {
    t17: "sounds/t17.mp3",
    t18: "sounds/t18.mp3",
    t19: "sounds/t19.mp3",
    bullseye: "sounds/bullseye.mp3"
};

let soundEnabled = localStorage.getItem(SOUND_STORAGE_KEY) !== "false";

function playCricketSound(parsed) {
    if (!soundEnabled || !parsed) return;
    let file = null;
    if (parsed.num === 25 && parsed.mult >= 1) {
        file = SOUND_FILES.bullseye;
    } else if (parsed.mult === 3 && parsed.num === 17) {
        file = SOUND_FILES.t17;
    } else if (parsed.mult === 3 && parsed.num === 18) {
        file = SOUND_FILES.t18;
    } else if (parsed.mult === 3 && parsed.num === 19) {
        file = SOUND_FILES.t19;
    }
    if (!file) return;

    try {
        const audio = new Audio(file);
        audio.play().catch(() => {});
    } catch (_) {}
}

function updateSoundButton() {
    const btn = document.getElementById("soundToggleBtn");
    if (!btn) return;
    btn.textContent = soundEnabled ? "SOUND: AN" : "SOUND: AUS";
    btn.classList.toggle("sound-muted", !soundEnabled);
}

function toggleSound() {
    soundEnabled = !soundEnabled;
    try {
        localStorage.setItem(SOUND_STORAGE_KEY, String(soundEnabled));
    } catch (_) {}
    updateSoundButton();
}

function loadNames() {
    try {
        const raw = localStorage.getItem(NAMES_STORAGE_KEY);
        if (raw) {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr) && arr.length === 6) {
                return DEFAULT_NAMES.map((d, i) =>
                    typeof arr[i] === "string" && arr[i].trim() !== "" ? arr[i].trim() : d
                );
            }
        }
    } catch (_) {}
    return [...DEFAULT_NAMES];
}

function saveNames(list) {
    try {
        localStorage.setItem(NAMES_STORAGE_KEY, JSON.stringify(list));
    } catch (_) {}
}

let config = {
    playerCount: 2,
    mode: "standard",
    targetPreset: "standard",
    names: loadNames()
};

let game = {
    active: false,
    targets: [...TARGET_SETS.standard],
    round: 1,
    currentIdx: 0,
    players: [],
    currentDarts: [],
    turnLocked: false,
    waitingTakeout: false,
    processedCount: 0
};

let undoStack = [];
let corrState = { idx: null, num: 20 };

/* ---------- WebSocket ---------- */
ws.onopen = () => setBoardStatus("ready");
ws.onerror = () => setBoardStatus("off");
ws.onclose = () => setBoardStatus("off");

ws.onmessage = (ev) => {
    let msg;
    try {
        msg = JSON.parse(ev.data);
    } catch (_) {
        return;
    }
    if (!msg || !msg.data || msg.type !== "state") return;

    const throws = Array.isArray(msg.data.throws) ? msg.data.throws : [];
    const status = msg.data.status || "ready";

    if (!game.active) {
        setBoardStatus(status === "disconnected" ? "off" : "ready");
        return;
    }

    if (!game.waitingTakeout && !game.turnLocked && game.currentDarts.length < 3) {
        if (throws.length > game.processedCount) {
            while (game.processedCount < throws.length && game.currentDarts.length < 3 && !game.turnLocked) {
                const dart = throws[game.processedCount];
                game.processedCount++;
                applyCricketDart(dart, false);
            }
        }
    }

    if (game.waitingTakeout) {
        setBoardStatus("takeout");
        if (throws.length === 0 && status !== "takeout") {
            game.waitingTakeout = false;
            game.processedCount = 0;
            setBoardStatus("ready");
            closeCorrection();
            advancePlayerTurn();
        }
        return;
    }

    setBoardStatus(status === "disconnected" ? "off" : "ready");
};

function setBoardStatus(mode) {
    const el = document.getElementById("boardConnStatus");
    if (!el) return;
    if (mode === "takeout") {
        el.textContent = "Pfeile ziehen";
        el.className = "conn-pill takeout";
    } else if (mode === "off") {
        el.textContent = "Board getrennt";
        el.className = "conn-pill off";
    } else {
        el.textContent = "Board bereit";
        el.className = "conn-pill on";
    }
}

/* ---------- Eigene Auswahlseite am Anfang ---------- */
function closeAllDd() {
    document.querySelectorAll(".dd-field.open").forEach(d => d.classList.remove("open"));
}

function toggleDd(key, ev) {
    if (ev) ev.stopPropagation();
    const idMap = { players: "ddPlayers", mode: "ddMode", targets: "ddTargets" };
    const field = document.getElementById(idMap[key]);
    if (!field) return;
    const wasOpen = field.classList.contains("open");
    closeAllDd();
    if (!wasOpen) field.classList.add("open");
}

document.addEventListener("click", (e) => {
    if (!e.target.closest(".dd-field")) closeAllDd();
});

function initSetupUi() {
    const pGrid = document.getElementById("tilesPlayers");
    pGrid.innerHTML = "";
    for (let n = 1; n <= 6; n++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.playerCount === n ? " selected" : "");
        b.textContent = `${n}`;
        b.onclick = () => {
            config.playerCount = n;
            document.getElementById("ddPlayersVal").textContent = `${n} Spieler`;
            initSetupUi();
            closeAllDd();
        };
        pGrid.appendChild(b);
    }

    const mGrid = document.getElementById("tilesMode");
    mGrid.innerHTML = "";
    [
        { id: "standard", label: "Standard Cricket" },
        { id: "cutthroat", label: "Cut-Throat" }
    ].forEach(m => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.mode === m.id ? " selected" : "");
        b.textContent = m.label;
        b.onclick = () => {
            config.mode = m.id;
            document.getElementById("ddModeVal").textContent = m.label;
            initSetupUi();
            closeAllDd();
        };
        mGrid.appendChild(b);
    });

    const tGrid = document.getElementById("tilesTargets");
    tGrid.innerHTML = "";
    [
        { id: "standard", label: "20–15 + Bull" },
        { id: "extended", label: "20–10 + Bull" }
    ].forEach(t => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.targetPreset === t.id ? " selected" : "");
        b.textContent = t.label;
        b.onclick = () => {
            config.targetPreset = t.id;
            document.getElementById("ddTargetsVal").textContent = t.label;
            initSetupUi();
            closeAllDd();
        };
        tGrid.appendChild(b);
    });

    const nameBox = document.getElementById("setupNamesGrid");
    nameBox.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const inp = document.createElement("input");
        inp.type = "text";
        inp.maxLength = 14;
        inp.className = "mini-name-inp";
        inp.value = config.names[i] || DEFAULT_NAMES[i];
        inp.placeholder = `Spieler ${i + 1}`;
        inp.addEventListener("input", () => {
            config.names[i] = inp.value.trim() || DEFAULT_NAMES[i];
            saveNames(config.names);
        });
        nameBox.appendChild(inp);
    }
}

function openSetupScreen() {
    closeAllDd();
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("cabinetScreen").style.display = "none";
    document.getElementById("setupScreen").style.display = "flex";
}

/* ---------- Spielstart & Cricket-Logik ---------- */
function startCricketGame() {
    closeAllDd();
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("cabinetScreen").style.display = "block";

    const targets = TARGET_SETS[config.targetPreset] || TARGET_SETS.standard;
    const players = [];
    for (let i = 0; i < config.playerCount; i++) {
        const marks = {};
        targets.forEach(t => { marks[t] = 0; });
        players.push({
            name: config.names[i] || DEFAULT_NAMES[i],
            points: 0,
            marks,
            history: []
        });
    }

    game = {
        active: true,
        targets: [...targets],
        round: 1,
        currentIdx: 0,
        players,
        currentDarts: [],
        turnLocked: false,
        waitingTakeout: false,
        processedCount: 0
    };
    undoStack = [];
    renderAll();
}

function parseDart(dart) {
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
        return { rawName: isDb ? "DBULL" : "SBULL", num: 25, mult: isDb ? 2 : 1 };
    }
    const m = upper.match(/^([SDT])\s*(\d{1,2})$/);
    if (m) {
        const pm = m[1] === "T" ? 3 : (m[1] === "D" ? 2 : 1);
        const n = parseInt(m[2], 10);
        return { rawName: `${m[1]}${n}`, num: n, mult: mult > 0 ? mult : pm };
    }
    if (num >= 1 && num <= 20) {
        const sm = mult >= 1 && mult <= 3 ? mult : 1;
        const pfx = sm === 3 ? "T" : (sm === 2 ? "D" : "S");
        return { rawName: rawName.includes(pfx) ? rawName : `${pfx}${num}`, num, mult: sm };
    }
    return { rawName: "MISS", num: 0, mult: 0 };
}

function isClosedForAll(num) {
    return game.players.every(p => (p.marks[num] || 0) >= 3);
}

function cloneGameState() {
    return {
        active: game.active,
        targets: [...game.targets],
        round: game.round,
        currentIdx: game.currentIdx,
        players: game.players.map(p => ({
            name: p.name,
            points: p.points,
            marks: { ...p.marks },
            history: [...p.history]
        })),
        currentDarts: game.currentDarts.map(d => ({ ...d })),
        turnLocked: game.turnLocked,
        waitingTakeout: false,
        processedCount: game.processedCount
    };
}

function pushUndo() {
    if (!game.active) return;
    undoStack.push(cloneGameState());
    if (undoStack.length > 160) undoStack.shift();
}

function undoLastAction() {
    if (undoStack.length === 0) return;
    game = undoStack.pop();
    game.waitingTakeout = false;
    closeCorrection();
    setBoardStatus("ready");
    renderAll();
}

function applyCricketDart(dart, skipUndo = false) {
    if (!game.active || game.currentDarts.length >= 3) return;
    if (!skipUndo) pushUndo();

    const parsed = parseDart(dart);
    playCricketSound(parsed);

    const activeP = game.players[game.currentIdx];
    const isTarget = game.targets.includes(parsed.num);

    let marksAdded = 0;
    let pointsDelta = 0;

    if (isTarget && parsed.mult > 0) {
        const prevMarks = activeP.marks[parsed.num] || 0;
        const neededToClose = Math.max(0, 3 - prevMarks);
        const usedToClose = Math.min(parsed.mult, neededToClose);
        const extraHits = parsed.mult - usedToClose;

        activeP.marks[parsed.num] = prevMarks + usedToClose;
        marksAdded = usedToClose;

        if (extraHits > 0 && !isClosedForAll(parsed.num)) {
            const unitPts = parsed.num === 25 ? 25 : parsed.num;
            const totalPts = unitPts * extraHits;

            if (config.mode === "standard") {
                activeP.points += totalPts;
                pointsDelta = totalPts;
            } else {
                game.players.forEach((other, idx) => {
                    if (idx !== game.currentIdx && (other.marks[parsed.num] || 0) < 3) {
                        other.points += totalPts;
                    }
                });
                pointsDelta = totalPts;
            }
        }
    }

    const coords = (typeof dart.x === "number" && typeof dart.y === "number")
        ? { x: dart.x, y: dart.y }
        : dartToBoardCoords(parsed.num, parsed.mult);

    game.currentDarts.push({
        ...parsed,
        marksAdded,
        pointsDelta,
        x: coords.x,
        y: coords.y
    });

    if (checkWinner()) {
        game.active = false;
        renderAll();
        showWinnerModal();
        return;
    }

    if (game.currentDarts.length >= 3) {
        game.turnLocked = true;
        game.waitingTakeout = true;
        setBoardStatus("takeout");
    }

    renderAll();
}

function manualAdvanceTurn() {
    if (game.players.length === 0) return;
    game.waitingTakeout = false;
    game.processedCount = 0;
    closeCorrection();
    setBoardStatus("ready");
    advancePlayerTurn();
}

function advancePlayerTurn() {
    pushUndo();
    const curP = game.players[game.currentIdx];
    if (curP && game.currentDarts.length > 0) {
        const summary = game.currentDarts.map(d => d.rawName).join(" ");
        curP.history.unshift(`${curP.name}: ${summary}`);
        if (curP.history.length > 12) curP.history.pop();
    }

    game.currentDarts = [];
    game.turnLocked = false;
    game.processedCount = 0;

    game.currentIdx++;
    if (game.currentIdx >= game.players.length) {
        game.currentIdx = 0;
        game.round++;
    }
    renderAll();
}

function checkWinner() {
    if (game.players.length === 0) return false;
    const allClosedByPlayer = (p) => game.targets.every(t => (p.marks[t] || 0) >= 3);

    if (game.players.length === 1) {
        return allClosedByPlayer(game.players[0]);
    }

    for (let i = 0; i < game.players.length; i++) {
        const p = game.players[i];
        if (!allClosedByPlayer(p)) continue;

        if (config.mode === "standard") {
            const maxPts = Math.max(...game.players.map(x => x.points));
            if (p.points >= maxPts) return true;
        } else {
            const minPts = Math.min(...game.players.map(x => x.points));
            if (p.points <= minPts) return true;
        }
    }
    return false;
}

function showWinnerModal() {
    const sorted = [...game.players].sort((a, b) =>
        config.mode === "standard" ? b.points - a.points : a.points - b.points
    );
    const winner = sorted[0];

    document.getElementById("winTitle").textContent = `${winner.name.toUpperCase()} GEWINNT`;
    document.getElementById("winSub").textContent =
        `${config.mode === "standard" ? "Standard Cricket" : "Cut-Throat"} • Runde ${game.round}`;

    document.getElementById("winStandings").innerHTML = sorted.map((p, idx) => `
        <div class="win-row">
            <span>#${idx + 1} ${p.name}</span>
            <span>${p.points} Pkt</span>
        </div>
    `).join("");

    document.getElementById("winModal").classList.add("open");
}

function closeWinModal() {
    document.getElementById("winModal").classList.remove("open");
}

/* ---------- Korrektur-Modal ---------- */
function openCorrection(idx) {
    if (!game.active) return;
    corrState.idx = idx;
    corrState.num = (game.currentDarts[idx] && game.currentDarts[idx].num) || 20;

    document.getElementById("corrModalTitle").textContent = idx < game.currentDarts.length
        ? `DART ${idx + 1} KORRIGIEREN`
        : `DART ${idx + 1} NACHTRAGEN`;

    const grid = document.getElementById("corrNumGrid");
    grid.innerHTML = "";
    for (let n = 1; n <= 20; n++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "corr-num-btn" + (corrState.num === n ? " selected" : "");
        b.textContent = n;
        b.onclick = () => {
            corrState.num = n;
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

    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.idx = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyDartCorrection(mult) {
    if (corrState.idx === null) return;
    const pos = corrState.idx;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const saved = game.currentDarts.map(d => ({
        segmentNumber: d.num,
        multiplier: d.mult,
        name: d.rawName
    }));
    const item = { segmentNumber: num, multiplier: mult, name: rawName };

    if (pos < saved.length) saved[pos] = item;
    else {
        while (saved.length < pos) saved.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        saved.push(item);
    }

    while (undoStack.length > 0 && game.currentDarts.length > 0) {
        const snap = undoStack.pop();
        game = snap;
        if (game.currentDarts.length === 0) break;
    }

    game.currentDarts = [];
    game.turnLocked = false;
    game.waitingTakeout = false;
    closeCorrection();

    saved.forEach(d => {
        if (game.active) applyCricketDart(d, false);
    });
    renderAll();
}

/* ---------- E-Dart Automaten-SVG-Board ---------- */
function polar(r, deg) {
    const rad = (deg - 90) * (Math.PI / 180);
    return { x: r * Math.cos(rad), y: r * Math.sin(rad) };
}

function wedge(rIn, rOut, d1, d2) {
    const p1 = polar(rOut, d1);
    const p2 = polar(rOut, d2);
    const p3 = polar(rIn, d2);
    const p4 = polar(rIn, d1);
    const la = d2 - d1 > 180 ? 1 : 0;
    return [
        `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
        `A ${rOut} ${rOut} 0 ${la} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
        `A ${rIn} ${rIn} 0 ${la} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
        "Z"
    ].join(" ");
}

function buildEdartBoard() {
    const svg = document.getElementById("cricketBoardSvg");
    if (!svg) return;

    const rings = [
        { rIn: 24, rOut: 102, mult: 1, base: "single" },
        { rIn: 102, rOut: 118, mult: 3, base: "ring" },
        { rIn: 118, rOut: 170, mult: 1, base: "single" },
        { rIn: 170, rOut: 186, mult: 2, base: "ring" }
    ];

    const out = [
        `<defs>
            <pattern id="edartHoles" width="5" height="5" patternUnits="userSpaceOnUse">
                <circle cx="2.5" cy="2.5" r="0.9" fill="#07090d" opacity="0.55" />
            </pattern>
        </defs>`,
        `<circle cx="0" cy="0" r="222" fill="#08090c" stroke="#323947" stroke-width="2.5" />`
    ];

    BOARD_SECTORS.forEach((num, idx) => {
        const a1 = idx * 18 - 9;
        const a2 = a1 + 18;
        const even = idx % 2 === 0;

        rings.forEach(r => {
            const fill = r.base === "single"
                ? (even ? "#d92626" : "#1d4ed8")
                : (even ? "#1d4ed8" : "#d92626");
            const dPath = wedge(r.rIn, r.rOut, a1, a2);
            out.push(
                `<path d="${dPath}" fill="${fill}" stroke="#e6dec8" stroke-width="1.4" data-num="${num}" data-mult="${r.mult}" />`,
                `<path d="${dPath}" fill="url(#edartHoles)" pointer-events="none" />`
            );
        });

        const pos = polar(204, idx * 18);
        out.push(
            `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" fill="#f4ecdc" font-size="16" font-weight="700" text-anchor="middle" dominant-baseline="central" pointer-events="none">${num}</text>`
        );
    });

    out.push(`<circle cx="0" cy="0" r="24" fill="#1d4ed8" stroke="#e6dec8" stroke-width="1.5" data-num="25" data-mult="1" />`);
    out.push(`<circle cx="0" cy="0" r="10.5" fill="#d92626" stroke="#e6dec8" stroke-width="1.5" data-num="25" data-mult="2" />`);
    out.push(`<g id="edartMarkers" pointer-events="none"></g>`);

    svg.innerHTML = out.join("");

    svg.addEventListener("click", (ev) => {
        if (!game.active || game.turnLocked || game.waitingTakeout || game.currentDarts.length >= 3) return;
        const pt = svg.createSVGPoint();
        pt.x = ev.clientX;
        pt.y = ev.clientY;
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const loc = pt.matrixTransform(ctm.inverse());
        const hit = coordsToHit(loc.x, loc.y);
        applyCricketDart({
            segmentNumber: hit.num,
            multiplier: hit.mult,
            name: hit.rawName,
            x: loc.x,
            y: loc.y
        }, false);
    });
}

function coordsToHit(x, y) {
    const r = Math.hypot(x, y);
    if (r > 186) return { num: 0, mult: 0, rawName: "MISS" };
    if (r <= 10.5) return { num: 25, mult: 2, rawName: "DBULL" };
    if (r <= 24) return { num: 25, mult: 1, rawName: "SBULL" };

    let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const idx = Math.floor(((deg + 9) % 360) / 18);
    const num = BOARD_SECTORS[idx] || 20;

    let mult = 1;
    if (r >= 102 && r <= 118) mult = 3;
    else if (r >= 170 && r <= 186) mult = 2;

    const pfx = mult === 3 ? "T" : (mult === 2 ? "D" : "S");
    return { num, mult, rawName: `${pfx}${num}` };
}

function dartToBoardCoords(num, mult) {
    if (num === 25) return mult === 2 ? { x: 0, y: 0 } : polar(17, 0);
    const idx = BOARD_SECTORS.indexOf(num);
    if (idx < 0) return { x: 0, y: -206 };
    const r = mult === 3 ? 110 : (mult === 2 ? 178 : 65);
    return polar(r, idx * 18);
}

function renderBoardMarkers() {
    const layer = document.getElementById("edartMarkers");
    if (!layer) return;
    layer.innerHTML = game.currentDarts.map((d, i) => {
        const pos = (typeof d.x === "number" && typeof d.y === "number")
            ? { x: d.x, y: d.y }
            : dartToBoardCoords(d.num, d.mult);
        return `
            <g transform="translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})">
                <circle r="8.5" fill="#ffca28" stroke="#08090c" stroke-width="2.2" />
                <text y="0.5" fill="#08090c" font-size="10" font-weight="900" text-anchor="middle" dominant-baseline="central">${i + 1}</text>
            </g>
        `;
    }).join("");
}

/* ---------- Automaten-Anzeigen rendern ---------- */
function markSymbol(val) {
    if (val >= 3) return "⊗";
    if (val === 2) return "X";
    if (val === 1) return "/";
    return "·";
}

function renderAll() {
    if (game.players.length === 0) return;

    // Links: Spieler 1 (oben) & Spieler 3 (unten) | Rechts: Spieler 2 (oben) & Spieler 4 (unten)
    for (let slot = 0; slot < 4; slot++) {
        const unit = document.getElementById(`ledUnit${slot}`);
        const nameEl = document.getElementById(`ledName${slot}`);
        const scoreEl = document.getElementById(`ledScore${slot}`);
        const p = game.players[slot];
        if (p) {
            nameEl.textContent = p.name.toUpperCase();
            scoreEl.textContent = p.points;
            unit.classList.toggle("active-p", game.currentIdx === slot);
            unit.style.opacity = "1";
        } else {
            nameEl.textContent = "-";
            scoreEl.textContent = "-";
            unit.classList.remove("active-p");
            unit.style.opacity = "0.38";
        }
    }

    const extraBar = document.getElementById("extraPlayersBar");
    if (game.players.length > 4) {
        extraBar.innerHTML = game.players.slice(4).map((p, idx) => {
            const realIdx = idx + 4;
            return `<div class="extra-p-chip${game.currentIdx === realIdx ? " active-p" : ""}"><span>${realIdx + 1} • ${p.name.toUpperCase()}</span><strong>${p.points}</strong></div>`;
        }).join("");
    } else {
        extraBar.innerHTML = "";
    }

    document.getElementById("ledModeTag").textContent = config.mode === "standard" ? "STANDARD" : "CUT-THROAT";
    document.getElementById("ledRound").textContent = String(game.round).padStart(2, "0");
    document.getElementById("ledCenterInfo").textContent = `P${game.currentIdx + 1}`;

    const allIndexed = game.players.map((player, idx) => ({ player, idx }));
    const leftGroup = allIndexed.filter(x => x.idx % 2 === 0);
    const rightGroup = allIndexed.filter(x => x.idx % 2 === 1);

    const renderHeads = (entries) => `
        <span>FELD</span>
        <div class="matrix-col-heads-vals">
            ${entries.map(({ idx }) => `<span>P${idx + 1}</span>`).join("")}
        </div>
    `;

    document.getElementById("leftMatrixCols").innerHTML = renderHeads(leftGroup);
    document.getElementById("rightMatrixCols").innerHTML =
        renderHeads(rightGroup.length > 0 ? rightGroup : leftGroup);

    const buildMatrixHtml = (playerEntries) => game.targets.map(t => {
        const lbl = t === 25 ? "BULL" : String(t);
        const closedAll = isClosedForAll(t);
        const groups = playerEntries.map(({ player, idx }) => {
            const v = player.marks[t] || 0;
            const d1 = v >= 1 ? "lit-1" : "";
            const d2 = v >= 2 ? "lit-2" : "";
            const d3 = v >= 3 ? "lit-3" : "";
            const symCls = v >= 3 ? "s3" : (v === 2 ? "s2" : (v === 1 ? "s1" : ""));
            return `
                <div class="c-player-mark-group" title="${player.name}">
                    <span class="c-led-dots">
                        <i class="c-led-dot ${d1}"></i>
                        <i class="c-led-dot ${d2}"></i>
                        <i class="c-led-dot ${d3}"></i>
                    </span>
                    <span class="c-mark-sym ${symCls}">${markSymbol(v)}</span>
                </div>
            `;
        }).join("");
        return `
            <div class="c-row${closedAll ? " closed-all" : ""}">
                <span class="c-num">${lbl}</span>
                <div class="c-marks">${groups}</div>
            </div>
        `;
    }).join("");

    document.getElementById("leftCricketMatrix").innerHTML = buildMatrixHtml(leftGroup);
    document.getElementById("rightCricketMatrix").innerHTML =
        buildMatrixHtml(rightGroup.length > 0 ? rightGroup : leftGroup);

    const activeP = game.players[game.currentIdx];
    document.getElementById("activeTurnBanner").textContent =
        `RUNDE ${game.round} • SPIELER ${game.currentIdx + 1} (${activeP.name.toUpperCase()}) • DART ${Math.min(game.currentDarts.length + 1, 3)} / 3`;

    for (let i = 0; i < 3; i++) {
        const d = game.currentDarts[i];
        document.getElementById(`dartVal${i}`).textContent = d ? d.rawName : "-";
    }

    const allLogs = game.players.flatMap(p => p.history);
    document.getElementById("lastMovesLog").textContent =
        allLogs.length > 0 ? allLogs.slice(0, 3).join("  |  ") : "Noch keine Aufnahmen geworfen.";

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
    renderBoardMarkers();
}

function resetAutodartsBoard() {
    fetch(`http://${boardIp}:3180/api/reset`, { method: "POST" }).catch(() => {});
}

function changeBoardIp() {
    const next = prompt("Gib die IP-Adresse deines Autodarts Boardmanagers ein:", boardIp);
    if (next && next.trim() !== "") {
        localStorage.setItem("autodarts_ip", next.trim());
        location.reload();
    }
}

document.addEventListener("DOMContentLoaded", () => {
    updateSoundButton();
    initSetupUi();
    buildEdartBoard();
});