"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const STORAGE_NAMES_KEY = "bob27_player_names_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const PLAYER_COLORS = ["#4cd987", "#6fb6ff", "#e8b02d", "#ff7b7b", "#c084fc", "#2dd4bf"];
const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];
const BOARD_SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

const STANDARD_DOUBLES = [
    ...Array.from({ length: 20 }, (_, i) => {
        const n = i + 1;
        return { type: "double", num: n, label: `D${n}`, value: n * 2 };
    }),
    { type: "bull", num: 25, label: "BULL", value: 50 }
];

const CHECKOUT_DOUBLES = [
    { type: "double", num: 20, label: "D20", value: 40 },
    { type: "double", num: 16, label: "D16", value: 32 },
    { type: "double", num: 10, label: "D10", value: 20 },
    { type: "double", num: 8, label: "D8", value: 16 },
    { type: "double", num: 4, label: "D4", value: 8 },
    { type: "double", num: 2, label: "D2", value: 4 },
    { type: "bull", num: 25, label: "BULL", value: 50 }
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
    playerCount: 1,
    startScore: 27,
    bustRule: "gameover",        // "gameover" | "continue"
    bullRule: "dbull_only",      // "dbull_only" | "bull_and_dbull"
    routePreset: "standard",     // "standard" | "checkout" | "custom"
    routeTargets: STANDARD_DOUBLES.map(d => ({ ...d })),
    playerNames: loadSavedNames()
};

let state = {
    phase: "setup",            // "setup" | "playing" | "game_over"
    targets: [],
    roundIndex: 0,
    activeIdx: 0,
    viewedPlayerIdx: 0,
    players: [],               // { name, color, score, eliminated, results, totalDarts, hitDarts, history }
    currentDarts: [],          // { rawName, num, mult, isDoubleHit, x, y }
    turnLocked: false,
    waitingForTakeout: false,
    processedThrowCount: 0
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
                processBobDart(dart, false);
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
        startScore: "ddStartScore",
        bustRule: "ddBustRule",
        bullRule: "ddBullRule",
        routePreset: "ddRoutePreset",
        customDouble: "ddCustomDouble"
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
    renderStartScoreTiles();
    renderBustRuleTiles();
    renderBullRuleTiles();
    renderRoutePresetTiles();
    renderCustomDoubleTiles();
    renderRouteChips();
    renderNameInputs();
    buildSvgDartboard();
}

function renderPlayerCountTiles() {
    const grid = document.getElementById("tilesPlayerCount");
    grid.innerHTML = "";
    for (let c = 1; c <= 6; c++) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.playerCount === c ? " selected" : "");
        b.textContent = `${c}`;
        b.onclick = () => {
            config.playerCount = c;
            document.getElementById("ddPlayerCountVal").textContent = `${c} ${c === 1 ? "Spieler" : "Spieler"}`;
            renderPlayerCountTiles();
            renderNameInputs();
            closeAllDropdowns();
        };
        grid.appendChild(b);
    }
}

function renderStartScoreTiles() {
    const opts = [
        { val: 27, label: "27 (Standard)" },
        { val: 15, label: "15 (Hart)" },
        { val: 10, label: "10 (Extrem)" },
        { val: 50, label: "50 (Locker)" }
    ];
    const grid = document.getElementById("tilesStartScore");
    grid.innerHTML = "";
    opts.forEach(o => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.startScore === o.val ? " selected" : "");
        b.textContent = o.label;
        b.onclick = () => {
            config.startScore = o.val;
            document.getElementById("ddStartScoreVal").textContent = `${o.val} Punkte`;
            renderStartScoreTiles();
            closeAllDropdowns();
        };
        grid.appendChild(b);
    });
}

function renderBustRuleTiles() {
    const opts = [
        { id: "gameover", label: "Game Over ≤ 0" },
        { id: "continue", label: "Weiterspielen" }
    ];
    const grid = document.getElementById("tilesBustRule");
    grid.innerHTML = "";
    opts.forEach(o => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.bustRule === o.id ? " selected" : "");
        b.textContent = o.label;
        b.onclick = () => {
            config.bustRule = o.id;
            document.getElementById("ddBustRuleVal").textContent = o.label;
            renderBustRuleTiles();
            closeAllDropdowns();
        };
        grid.appendChild(b);
    });
}

function renderBullRuleTiles() {
    const opts = [
        { id: "dbull_only", label: "Nur DBull (50)" },
        { id: "bull_and_dbull", label: "SBull + DBull" }
    ];
    const grid = document.getElementById("tilesBullRule");
    grid.innerHTML = "";
    opts.forEach(o => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.bullRule === o.id ? " selected" : "");
        b.textContent = o.label;
        b.onclick = () => {
            config.bullRule = o.id;
            document.getElementById("ddBullRuleVal").textContent = o.label;
            renderBullRuleTiles();
            closeAllDropdowns();
        };
        grid.appendChild(b);
    });
}

function renderRoutePresetTiles() {
    const opts = [
        { id: "standard", label: "D1–D20 + Bull (21)", list: STANDARD_DOUBLES },
        { id: "checkout", label: "Checkout-Doppel (7)", list: CHECKOUT_DOUBLES }
    ];
    const grid = document.getElementById("tilesRoutePreset");
    grid.innerHTML = "";
    opts.forEach(o => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.routePreset === o.id ? " selected" : "");
        b.textContent = o.label;
        b.onclick = () => {
            config.routePreset = o.id;
            config.routeTargets = o.list.map(x => ({ ...x }));
            document.getElementById("ddRoutePresetVal").textContent = o.label;
            renderRoutePresetTiles();
            renderRouteChips();
            closeAllDropdowns();
        };
        grid.appendChild(b);
    });
}

function renderCustomDoubleTiles() {
    const grid = document.getElementById("tilesCustomDouble");
    grid.innerHTML = "";
    STANDARD_DOUBLES.forEach(item => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile";
        b.textContent = item.label;
        b.onclick = () => {
            config.routePreset = "custom";
            config.routeTargets.push({ ...item });
            document.getElementById("ddRoutePresetVal").textContent = `Custom (${config.routeTargets.length})`;
            renderRoutePresetTiles();
            renderRouteChips();
        };
        grid.appendChild(b);
    });
}

function renderRouteChips() {
    document.getElementById("routeCountLabel").textContent = config.routeTargets.length;
    const wrap = document.getElementById("routeChipsList");
    wrap.innerHTML = config.routeTargets.map((t, idx) => `
        <span class="target-chip">
            <span>${t.label}</span>
            ${config.routeTargets.length > 1 ? `<button type="button" onclick="removeRouteItem(${idx})">×</button>` : ""}
        </span>
    `).join("");
}

function removeRouteItem(idx) {
    if (config.routeTargets.length <= 1) return;
    config.routePreset = "custom";
    config.routeTargets.splice(idx, 1);
    document.getElementById("ddRoutePresetVal").textContent = `Custom (${config.routeTargets.length})`;
    renderRoutePresetTiles();
    renderRouteChips();
}

function resetRouteToStandard() {
    config.routePreset = "standard";
    config.routeTargets = STANDARD_DOUBLES.map(d => ({ ...d }));
    document.getElementById("ddRoutePresetVal").textContent = "D1–D20 + Bull (21)";
    renderRoutePresetTiles();
    renderRouteChips();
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

/* ---------- Spielstart ---------- */
function startBob27Game() {
    closeAllDropdowns();
    const targets = config.routeTargets.length > 0
        ? config.routeTargets.map(t => ({ ...t }))
        : STANDARD_DOUBLES.map(d => ({ ...d }));

    state.phase = "playing";
    state.targets = targets;
    state.roundIndex = 0;
    state.activeIdx = 0;
    state.viewedPlayerIdx = 0;
    state.currentDarts = [];
    state.turnLocked = false;
    state.waitingForTakeout = false;
    state.processedThrowCount = 0;
    state.players = [];

    for (let i = 0; i < config.playerCount; i++) {
        state.players.push({
            name: config.playerNames[i] || DEFAULT_NAMES[i],
            color: PLAYER_COLORS[i % PLAYER_COLORS.length],
            score: config.startScore,
            eliminated: false,
            results: Array(targets.length).fill(null),
            totalDarts: 0,
            hitDarts: 0,
            history: []
        });
    }

    undoStack = [];
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "block";
    updateUI();
}

function restartSameSetup() {
    document.getElementById("endModal").classList.remove("open");
    startBob27Game();
}

/* ---------- Interaktives SVG-Dartboard ---------- */
function polarToCartesian(r, deg) {
    const rad = (deg - 90) * (Math.PI / 180);
    return { x: r * Math.cos(rad), y: r * Math.sin(rad) };
}

function wedgePath(rInner, rOuter, startDeg, endDeg) {
    const p1 = polarToCartesian(rOuter, startDeg);
    const p2 = polarToCartesian(rOuter, endDeg);
    const p3 = polarToCartesian(rInner, endDeg);
    const p4 = polarToCartesian(rInner, startDeg);
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    return [
        `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
        `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
        `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
        "Z"
    ].join(" ");
}

function buildSvgDartboard() {
    const svg = document.getElementById("dartboardSvg");
    if (!svg) return;

    const ringDefs = [
        { id: "inner-single", rIn: 24, rOut: 102, mult: 1 },
        { id: "triple", rIn: 102, rOut: 118, mult: 3 },
        { id: "outer-single", rIn: 118, rOut: 170, mult: 1 },
        { id: "double", rIn: 170, rOut: 186, mult: 2 }
    ];

    let parts = [
        `<circle cx="0" cy="0" r="222" fill="#0d0f13" stroke="#2c323e" stroke-width="2" />`
    ];

    BOARD_SECTORS.forEach((num, idx) => {
        const startDeg = idx * 18 - 9;
        const endDeg = startDeg + 18;
        const isEven = idx % 2 === 0;

        ringDefs.forEach(ring => {
            let fill = "#16191f";
            if (ring.id === "inner-single" || ring.id === "outer-single") {
                fill = isEven ? "#181c22" : "#efe6d5";
            } else {
                fill = isEven ? "#c92a2a" : "#1e824c";
            }
            const segId = `seg-${num}-${ring.mult}`;
            parts.push(
                `<path id="${segId}" d="${wedgePath(ring.rIn, ring.rOut, startDeg, endDeg)}" fill="${fill}" stroke="#3a404c" stroke-width="0.9" data-num="${num}" data-mult="${ring.mult}" />`
            );
        });

        const labelPos = polarToCartesian(204, idx * 18);
        parts.push(
            `<text x="${labelPos.x.toFixed(1)}" y="${labelPos.y.toFixed(1)}" fill="#f4ecdc" font-size="14" font-weight="700" text-anchor="middle" dominant-baseline="central" pointer-events="none">${num}</text>`
        );
    });

    // Single Bull (25) & Double Bull (50)
    parts.push(`<circle id="seg-25-1" cx="0" cy="0" r="24" fill="#1e824c" stroke="#3a404c" stroke-width="1" data-num="25" data-mult="1" />`);
    parts.push(`<circle id="seg-25-2" cx="0" cy="0" r="10.5" fill="#c92a2a" stroke="#3a404c" stroke-width="1" data-num="25" data-mult="2" />`);
    parts.push(`<g id="boardMarkersLayer" pointer-events="none"></g>`);

    svg.innerHTML = parts.join("");

    svg.addEventListener("click", (ev) => {
        if (state.phase !== "playing" || state.turnLocked || state.waitingForTakeout || state.currentDarts.length >= 3) {
            return;
        }
        const pt = svg.createSVGPoint();
        pt.x = ev.clientX;
        pt.y = ev.clientY;
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const local = pt.matrixTransform(ctm.inverse());
        const hit = coordsToDartHit(local.x, local.y);
        processBobDart({
            segmentNumber: hit.num,
            multiplier: hit.mult,
            name: hit.rawName,
            x: local.x,
            y: local.y
        }, false);
    });
}

function coordsToDartHit(x, y) {
    const r = Math.hypot(x, y);
    if (r > 186) return { num: 0, mult: 0, rawName: "MISS" };
    if (r <= 10.5) return { num: 25, mult: 2, rawName: "DBULL" };
    if (r <= 24) return { num: 25, mult: 1, rawName: "SBULL" };

    let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const sectorIdx = Math.floor(((deg + 9) % 360) / 18);
    const num = BOARD_SECTORS[sectorIdx] || 20;

    let mult = 1;
    if (r >= 102 && r <= 118) mult = 3;
    else if (r >= 170 && r <= 186) mult = 2;

    const prefix = mult === 3 ? "T" : (mult === 2 ? "D" : "S");
    return { num, mult, rawName: `${prefix}${num}` };
}

function dartToBoardCoords(num, mult) {
    if (num === 25) {
        return mult === 2 ? { x: 0, y: 0 } : polarToCartesian(17, 0);
    }
    const idx = BOARD_SECTORS.indexOf(num);
    if (idx < 0) return { x: 0, y: -206 };
    const deg = idx * 18;
    const r = mult === 3 ? 110 : (mult === 2 ? 178 : 65);
    return polarToCartesian(r, deg);
}

function highlightTargetOnBoard(target) {
    const svg = document.getElementById("dartboardSvg");
    if (!svg) return;

    svg.querySelectorAll("path, circle").forEach(el => {
        if (el.id === "boardMarkersLayer") return;
        el.removeAttribute("stroke-width");
        el.style.filter = "";
    });

    if (!target) return;

    if (target.type === "bull") {
        const db = document.getElementById("seg-25-2");
        if (db) {
            db.setAttribute("stroke-width", "2.5");
            db.style.filter = "brightness(1.45)";
        }
        if (config.bullRule === "bull_and_dbull") {
            const sb = document.getElementById("seg-25-1");
            if (sb) {
                sb.setAttribute("stroke-width", "2");
                sb.style.filter = "brightness(1.3)";
            }
        }
    } else if (target.type === "double") {
        const dSeg = document.getElementById(`seg-${target.num}-2`);
        if (dSeg) {
            dSeg.setAttribute("stroke-width", "2.6");
            dSeg.style.filter = "brightness(1.5)";
        }
    }
}

function renderDartMarkersOnBoard() {
    const layer = document.getElementById("boardMarkersLayer");
    if (!layer) return;

    layer.innerHTML = state.currentDarts.map((d, idx) => {
        const pos = (typeof d.x === "number" && typeof d.y === "number")
            ? { x: d.x, y: d.y }
            : dartToBoardCoords(d.num, d.mult);
        const fill = d.isDoubleHit ? "#4cd987" : "#ffd43b";
        return `
            <g transform="translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})">
                <circle r="7.5" fill="${fill}" stroke="#0c0e11" stroke-width="2" />
                <text y="0.5" fill="#0c0e11" font-size="9" font-weight="700" text-anchor="middle" dominant-baseline="central">${idx + 1}</text>
            </g>
        `;
    }).join("");
}

/* ---------- Dart-Parsen & Trefferprüfung ---------- */
function parseBobDart(dart) {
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

function isTargetHit(parsed, target) {
    if (!target || parsed.num === 0 || parsed.mult === 0) return false;
    if (target.type === "double") {
        return parsed.num === target.num && parsed.mult === 2;
    }
    if (target.type === "bull") {
        if (parsed.num !== 25) return false;
        if (config.bullRule === "bull_and_dbull") {
            return parsed.mult === 1 || parsed.mult === 2;
        }
        return parsed.mult === 2;
    }
    return false;
}

/* ---------- Undo & Zuglogik ---------- */
function createSnapshot() {
    return {
        phase: state.phase,
        targets: state.targets.map(t => ({ ...t })),
        roundIndex: state.roundIndex,
        activeIdx: state.activeIdx,
        viewedPlayerIdx: state.viewedPlayerIdx,
        players: state.players.map(p => ({
            name: p.name,
            color: p.color,
            score: p.score,
            eliminated: p.eliminated,
            results: [...p.results],
            totalDarts: p.totalDarts,
            hitDarts: p.hitDarts,
            history: p.history.map(h => ({ ...h }))
        })),
        currentDarts: state.currentDarts.map(d => ({ ...d })),
        turnLocked: state.turnLocked,
        waitingForTakeout: false,
        processedThrowCount: state.processedThrowCount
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

function processBobDart(dart, skipSnapshot = false) {
    if (!skipSnapshot) pushUndo();

    const parsed = parseBobDart(dart);
    const target = state.targets[state.roundIndex];
    const hit = isTargetHit(parsed, target);
    const coords = (typeof dart.x === "number" && typeof dart.y === "number")
        ? { x: dart.x, y: dart.y }
        : dartToBoardCoords(parsed.num, parsed.mult);

    state.currentDarts.push({
        ...parsed,
        isDoubleHit: hit,
        x: coords.x,
        y: coords.y
    });

    if (state.currentDarts.length >= 3) {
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
    finalizeTurnAndAdvance();
}

function finalizeTurnAndAdvance() {
    pushUndo();

    const player = state.players[state.activeIdx];
    const target = state.targets[state.roundIndex];
    const dartsThrown = state.currentDarts.length;
    const hits = state.currentDarts.filter(d => d.isDoubleHit).length;

    player.totalDarts += dartsThrown;
    player.hitDarts += hits;

    let delta = 0;
    if (hits > 0) {
        delta = target.value * hits;
        player.score += delta;
        player.results[state.roundIndex] = { hit: true, delta: `+${delta}`, target: target.label };
    } else {
        delta = -target.value;
        player.score += delta;
        if (player.score <= 0 && config.bustRule === "gameover") {
            player.score = 0;
            player.eliminated = true;
        }
        player.results[state.roundIndex] = { hit: false, delta: `${delta}`, target: target.label };
    }

    player.history.unshift({
        round: state.roundIndex + 1,
        target: target.label,
        hits,
        delta,
        hit: hits > 0
    });

    state.currentDarts = [];
    state.turnLocked = false;
    state.processedThrowCount = 0;

    // Nächsten noch aktiven Spieler suchen
    const nextIdx = findNextActivePlayer(state.activeIdx);
    if (nextIdx !== null) {
        state.activeIdx = nextIdx;
        state.viewedPlayerIdx = nextIdx;
        if (nextIdx === 0) {
            state.roundIndex++;
        }
    } else {
        finishGame();
        return;
    }

    if (state.roundIndex >= state.targets.length) {
        finishGame();
        return;
    }

    updateUI();
}

function findNextActivePlayer(currentIdx) {
    const n = state.players.length;
    for (let step = 1; step <= n; step++) {
        const cand = (currentIdx + step) % n;
        if (!state.players[cand].eliminated) {
            return cand;
        }
    }
    return null;
}

function finishGame() {
    state.phase = "game_over";
    updateUI();

    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    const best = sorted[0];

    document.getElementById("endTitle").textContent = `${best.name.toUpperCase()} – ${best.score} PKT`;
    document.getElementById("endSub").textContent = `Startscore: ${config.startScore} • Max. möglich (D1–D20 + Bull): 1437 Pkt`;

    document.getElementById("endStandings").innerHTML = sorted.map((p, idx) => {
        const quote = p.totalDarts > 0 ? ((p.hitDarts / p.totalDarts) * 100).toFixed(1) : "0.0";
        return `
            <div class="standing-row">
                <span>#${idx + 1} ${p.name} ${p.eliminated ? "(AUS)" : ""}</span>
                <span>${p.score} Pkt • ${quote}%</span>
            </div>
        `;
    }).join("");

    document.getElementById("endModal").classList.add("open");
}

/* ---------- Korrektur-Modal ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing") return;
    corrState.index = idx;
    corrState.num = (state.currentDarts[idx] && state.currentDarts[idx].num) || 20;

    document.getElementById("corrModalTitle").textContent = idx < state.currentDarts.length
        ? `PFEIL ${idx + 1} KORRIGIEREN`
        : `PFEIL ${idx + 1} NACHTRAGEN`;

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
            processBobDart(d, false);
        }
    });
    updateUI();
}

/* ---------- UI-Rendering ---------- */
function updateUI() {
    if (state.phase === "setup") return;

    const bustLabel = config.bustRule === "gameover" ? "GAME OVER ≤ 0" : "WEITERSPIELEN";
    document.getElementById("gameFormatBanner").textContent =
        `BOB'S 27 • START ${config.startScore} • ${bustLabel}`;

    const activePlayer = state.players[state.activeIdx];
    const viewedPlayer = state.players[state.viewedPlayerIdx] || activePlayer;
    const target = state.targets[Math.min(state.roundIndex, state.targets.length - 1)];

    // Spieler-Tabs links
    document.getElementById("playerTabsRow").innerHTML = state.players.map((p, idx) => `
        <button type="button" class="p-tab-btn${idx === state.viewedPlayerIdx ? " active" : ""}" onclick="state.viewedPlayerIdx=${idx}; updateUI();">
            ${p.name}${p.eliminated ? " ✕" : ""}
        </button>
    `).join("");

    const scoreEl = document.getElementById("activeScoreDisplay");
    scoreEl.textContent = viewedPlayer.score;
    scoreEl.classList.toggle("eliminated", viewedPlayer.eliminated);

    document.getElementById("activePlayerSub").textContent =
        `${viewedPlayer.name}${idxOrTurnText(state.activeIdx, viewedPlayer)}`;

    document.getElementById("hitPointsPreview").textContent = `+${target.value}`;
    document.getElementById("missPenaltyPreview").textContent = `-${target.value}`;

    const quote = viewedPlayer.totalDarts > 0
        ? ((viewedPlayer.hitDarts / viewedPlayer.totalDarts) * 100).toFixed(1)
        : "0.0";
    document.getElementById("hitRateDisplay").textContent = `${quote}%`;

    // Mitte: Ziel & SVG-Board
    document.getElementById("roundMetaText").textContent =
        `— ZIEL ${Math.min(state.roundIndex + 1, state.targets.length)} / ${state.targets.length} • ${activePlayer.name.toUpperCase()} —`;

    const bigLbl = document.getElementById("targetBigLabel");
    bigLbl.textContent = target.label;

    document.getElementById("targetRuleHint").textContent =
        `Treffer: +${target.value} Pkt pro Dart • 0 Treffer: -${target.value} Pkt`;

    document.getElementById("turnStatusLine").textContent =
        `Aufnahme ${state.roundIndex + 1} • Pfeil ${Math.min(state.currentDarts.length + 1, 3)} / 3`;

    highlightTargetOnBoard(target);
    renderDartMarkersOnBoard();

    // Rechts: Doppel-Karte
    document.getElementById("doublesMapGrid").innerHTML = state.targets.map((t, idx) => {
        const res = viewedPlayer.results[idx];
        let cls = "";
        if (res) cls = res.hit ? "hit" : "miss";
        else if (idx === state.roundIndex && state.phase === "playing") cls = "active";
        return `<div class="dbl-cell ${cls}">${t.label}</div>`;
    }).join("");

    // Aktuelle Aufnahme (3 Dart-Slots)
    for (let i = 0; i < 3; i++) {
        const d = state.currentDarts[i];
        const el = document.getElementById(`dartVal${i}`);
        if (!d) {
            el.textContent = "-";
            el.style.color = "var(--cream)";
        } else {
            el.textContent = d.isDoubleHit ? `${d.rawName} (+${target.value})` : `${d.rawName}`;
            el.style.color = d.isDoubleHit ? "var(--accent-green-bright)" : "var(--cream)";
        }
    }

    // Letzte Runden
    const resBox = document.getElementById("recentResultsBox");
    if (!viewedPlayer.history || viewedPlayer.history.length === 0) {
        resBox.textContent = "Noch keine Runden abgeschlossen.";
    } else {
        resBox.innerHTML = viewedPlayer.history.slice(0, 8).map(h => `
            <span class="res-pill ${h.hit ? "hit" : "miss"}">
                R${h.round} ${h.target}: ${h.delta >= 0 ? `+${h.delta}` : h.delta} (${h.hits}×)
            </span>
        `).join("");
    }

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
}

function idxOrTurnText(activeIdx, viewedPlayer) {
    if (viewedPlayer.eliminated) return " • Ausgeschieden";
    return state.players[activeIdx] === viewedPlayer ? " • Am Zug" : "";
}

function abortGame() {
    if (state.phase === "setup" || confirm("Aktuelles Bob's-27-Spiel wirklich abbrechen?")) {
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