"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const NAMES_STORAGE_KEY = "shanghai_player_names_v1";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const DEFAULT_NAMES = ["Spieler 1", "Spieler 2", "Spieler 3", "Spieler 4", "Spieler 5", "Spieler 6"];
const BOARD_SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

const TARGET_PRESETS = {
    standard20: {
        label: "Standard (1–20)",
        targets: Array.from({ length: 20 }, (_, i) => i + 1)
    },
    bullFinale: {
        label: "Mit Bull-Finale (1–20 + Bull)",
        targets: [...Array.from({ length: 20 }, (_, i) => i + 1), 25]
    },
    short1to7: {
        label: "Kurzmodus (1–7)",
        targets: [1, 2, 3, 4, 5, 6, 7]
    },
    short10to16: {
        label: "Kurzmodus (10–16)",
        targets: [10, 11, 12, 13, 14, 15, 16]
    }
};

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
    setKey: "standard20",
    instantWin: true,      // true = Shanghai Sofortsieg, false = nur nach Punkten
    freeShanghai: false,   // false = gleiche Zahl (S+D+T), true = Freies Shanghai (S+D+T gemischt)
    names: loadNames()
};

let game = {
    active: false,
    targets: [...TARGET_PRESETS.standard20.targets],
    roundIdx: 0,
    playerIdx: 0,
    players: [],
    currentDarts: [],
    turnLocked: false,
    waitingTakeout: false,
    processedCount: 0,
    logs: [],
    winReason: ""
};

let undoStack = [];
let corrState = { idx: null, num: 1 };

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
                applyShanghaiDart(dart, false);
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
    const el = document.getElementById("boardStatusPill");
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

/* ---------- Setup-Dropdowns ---------- */
function closeAllDd() {
    document.querySelectorAll(".dd-field.open").forEach(d => d.classList.remove("open"));
}

function toggleDd(key, ev) {
    if (ev) ev.stopPropagation();
    const map = {
        players: "ddPlayers",
        set: "ddSet",
        winRule: "ddWinRule",
        comboRule: "ddComboRule"
    };
    const field = document.getElementById(map[key]);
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

    const sGrid = document.getElementById("tilesSet");
    sGrid.innerHTML = "";
    Object.entries(TARGET_PRESETS).forEach(([key, preset]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.setKey === key ? " selected" : "");
        b.textContent = preset.label;
        b.onclick = () => {
            config.setKey = key;
            document.getElementById("ddSetVal").textContent = preset.label;
            initSetupUi();
            closeAllDd();
        };
        sGrid.appendChild(b);
    });

    const wGrid = document.getElementById("tilesWinRule");
    wGrid.innerHTML = "";
    [
        { val: true, label: "Shanghai = Sofortsieg" },
        { val: false, label: "Sieg nur nach Punkten" }
    ].forEach(item => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.instantWin === item.val ? " selected" : "");
        b.textContent = item.label;
        b.onclick = () => {
            config.instantWin = item.val;
            document.getElementById("ddWinRuleVal").textContent = item.label;
            initSetupUi();
            closeAllDd();
        };
        wGrid.appendChild(b);
    });

    const cGrid = document.getElementById("tilesComboRule");
    cGrid.innerHTML = "";
    [
        { val: false, label: "Gleiche Zahl (S+D+T)" },
        { val: true, label: "Freies Shanghai (gemischt)" }
    ].forEach(item => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "mini-tile" + (config.freeShanghai === item.val ? " selected" : "");
        b.textContent = item.label;
        b.onclick = () => {
            config.freeShanghai = item.val;
            document.getElementById("ddComboRuleVal").textContent = item.label;
            initSetupUi();
            closeAllDd();
        };
        cGrid.appendChild(b);
    });

    const nameBox = document.getElementById("setupNamesGrid");
    nameBox.innerHTML = "";
    for (let i = 0; i < config.playerCount; i++) {
        const inp = document.createElement("input");
        inp.type = "text";
        inp.maxLength = 15;
        inp.className = "name-inp";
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
    document.getElementById("gameScreen").style.display = "none";
    document.getElementById("setupScreen").style.display = "block";
}

/* ---------- Spielstart & Shanghai-Regeln ---------- */
function startShanghaiGame() {
    closeAllDd();
    document.getElementById("winModal").classList.remove("open");
    document.getElementById("setupScreen").style.display = "none";
    document.getElementById("gameScreen").style.display = "flex";

    const preset = TARGET_PRESETS[config.setKey] || TARGET_PRESETS.standard20;
    const players = [];
    for (let i = 0; i < config.playerCount; i++) {
        players.push({
            name: config.names[i] || DEFAULT_NAMES[i],
            points: 0
        });
    }

    game = {
        active: true,
        targets: [...preset.targets],
        roundIdx: 0,
        playerIdx: 0,
        players,
        currentDarts: [],
        turnLocked: false,
        waitingTakeout: false,
        processedCount: 0,
        logs: [],
        winReason: ""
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

function getComboStatus(darts, activeTarget) {
    const relevant = config.freeShanghai
        ? darts.filter(d => d.num > 0 && d.mult >= 1 && d.mult <= 3)
        : darts.filter(d => d.num === activeTarget && d.mult >= 1 && d.mult <= 3);

    const hasSingle = relevant.some(d => d.mult === 1);
    const hasDouble = relevant.some(d => d.mult === 2);
    const hasTriple = relevant.some(d => d.mult === 3);

    return {
        hasSingle,
        hasDouble,
        hasTriple,
        isShanghai: hasSingle && hasDouble && hasTriple
    };
}

function cloneGameState() {
    return {
        active: game.active,
        targets: [...game.targets],
        roundIdx: game.roundIdx,
        playerIdx: game.playerIdx,
        players: game.players.map(p => ({ ...p })),
        currentDarts: game.currentDarts.map(d => ({ ...d })),
        turnLocked: game.turnLocked,
        waitingTakeout: false,
        processedCount: game.processedCount,
        logs: [...game.logs],
        winReason: game.winReason
    };
}

function pushUndo() {
    if (!game.active) return;
    undoStack.push(cloneGameState());
    if (undoStack.length > 200) undoStack.shift();
}

function undoLastAction() {
    if (undoStack.length === 0) return;
    game = undoStack.pop();
    game.waitingTakeout = false;
    closeCorrection();
    setBoardStatus("ready");
    renderAll();
}

function applyShanghaiDart(dart, skipUndo = false) {
    if (!game.active || game.currentDarts.length >= 3) return;
    if (!skipUndo) pushUndo();

    const parsed = parseDart(dart);
    const activeTarget = game.targets[game.roundIdx];
    const activePlayer = game.players[game.playerIdx];

    let earned = 0;
    if (parsed.num === activeTarget && parsed.mult > 0) {
        earned = activeTarget * parsed.mult;
        activePlayer.points += earned;
    }

    const coords = (typeof dart.x === "number" && typeof dart.y === "number")
        ? { x: dart.x, y: dart.y }
        : dartToBoardCoords(parsed.num, parsed.mult);

    game.currentDarts.push({
        ...parsed,
        earned,
        x: coords.x,
        y: coords.y
    });

    const combo = getComboStatus(game.currentDarts, activeTarget);
    if (config.instantWin && combo.isShanghai) {
        game.active = false;
        game.winReason = config.freeShanghai
            ? `SHANGHAI SOFORTSIEG (Freies Shanghai)!`
            : `SHANGHAI SOFORTSIEG auf der ${activeTarget === 25 ? "BULL" : activeTarget}!`;
        renderAll();
        showWinnerModal(activePlayer);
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
    const curP = game.players[game.playerIdx];
    const targetLbl = game.targets[game.roundIdx] === 25 ? "BULL" : game.targets[game.roundIdx];
    if (curP && game.currentDarts.length > 0) {
        const turnPts = game.currentDarts.reduce((s, d) => s + d.earned, 0);
        const throwsTxt = game.currentDarts.map(d => d.rawName).join(" ");
        game.logs.unshift(`R${game.roundIdx + 1} (${targetLbl}) • ${curP.name}: ${throwsTxt} (+${turnPts})`);
        if (game.logs.length > 8) game.logs.pop();
    }

    game.currentDarts = [];
    game.turnLocked = false;
    game.processedCount = 0;

    game.playerIdx++;
    if (game.playerIdx >= game.players.length) {
        game.playerIdx = 0;
        game.roundIdx++;
    }

    if (game.roundIdx >= game.targets.length) {
        game.active = false;
        game.roundIdx = game.targets.length - 1;
        game.winReason = `Endstand nach ${game.targets.length} Runden`;
        renderAll();
        showWinnerModal(null);
        return;
    }

    renderAll();
}

function showWinnerModal(instantWinner) {
    const sorted = [...game.players].sort((a, b) => b.points - a.points);
    const winner = instantWinner || sorted[0];

    document.getElementById("winSealBadge").textContent = instantWinner ? "上海!" : "勝";
    document.getElementById("winReasonTag").textContent = game.winReason;
    document.getElementById("winTitle").textContent = `${winner.name.toUpperCase()} GEWINNT`;
    document.getElementById("winSub").textContent = instantWinner
        ? `Sofortsieg mit ${winner.points} Punkten`
        : `Höchste Gesamtpunktzahl: ${winner.points} Punkte`;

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
    corrState.num = (game.currentDarts[idx] && game.currentDarts[idx].num) || game.targets[game.roundIdx];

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
        if (game.active) applyShanghaiDart(d, false);
    });
    renderAll();
}

/* ---------- Animierte Scheibe in der Mitte ---------- */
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

function renderAnimatedBoard() {
    const svg = document.getElementById("shanghaiBoardSvg");
    if (!svg) return;

    const activeTarget = game.targets[game.roundIdx];
    const rings = [
        { rIn: 24, rOut: 102, mult: 1, base: "single" },
        { rIn: 102, rOut: 118, mult: 3, base: "ring" },
        { rIn: 118, rOut: 170, mult: 1, base: "single" },
        { rIn: 170, rOut: 186, mult: 2, base: "ring" }
    ];

    const out = [
        `<circle cx="0" cy="0" r="222" fill="#0d0f12" stroke="#e6b44c" stroke-width="2" />`
    ];

    BOARD_SECTORS.forEach((num, idx) => {
        const a1 = idx * 18 - 9;
        const a2 = a1 + 18;
        const even = idx % 2 === 0;
        const isTarget = num === activeTarget;

        rings.forEach(r => {
            let fill;
            if (isTarget) {
                fill = r.base === "single" ? "#b88628" : "#1e824c";
            } else {
                fill = r.base === "single"
                    ? (even ? "#171a1f" : "#25211b")
                    : (even ? "#9e2323" : "#18623a");
            }
            const cls = isTarget ? ` class="active-wedge-glow"` : "";
            const strokeCol = isTarget ? "#ffd97d" : "#444c56";
            const strokeW = isTarget ? "1.6" : "0.9";
            out.push(
                `<path${cls} d="${wedge(r.rIn, r.rOut, a1, a2)}" fill="${fill}" stroke="${strokeCol}" stroke-width="${strokeW}" />`
            );
        });

        const pos = polar(204, idx * 18);
        const txtCol = isTarget ? "#ffd97d" : "#f5ede0";
        const txtSize = isTarget ? "19" : "15";
        out.push(
            `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" fill="${txtCol}" font-size="${txtSize}" font-weight="900" text-anchor="middle" dominant-baseline="central" pointer-events="none">${num}</text>`
        );
    });

    const bullActive = activeTarget === 25;
    out.push(
        `<circle${bullActive ? ' class="active-wedge-glow"' : ""} cx="0" cy="0" r="24" fill="${bullActive ? "#1e824c" : "#18623a"}" stroke="${bullActive ? "#ffd97d" : "#5a6370"}" stroke-width="1.4" />`,
        `<circle${bullActive ? ' class="active-wedge-glow"' : ""} cx="0" cy="0" r="10.5" fill="${bullActive ? "#e6b44c" : "#9e2323"}" stroke="${bullActive ? "#ffd97d" : "#5a6370"}" stroke-width="1.4" />`
    );

    // Geworfene Darts als goldene Marker
    const markers = game.currentDarts.map((d, i) => {
        const pos = (typeof d.x === "number" && typeof d.y === "number")
            ? { x: d.x, y: d.y }
            : dartToBoardCoords(d.num, d.mult);
        return `
            <g transform="translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})" pointer-events="none">
                <circle r="9" fill="#ffd97d" stroke="#0b0c0e" stroke-width="2.4" />
                <text y="0.5" fill="#0b0c0e" font-size="11" font-weight="900" text-anchor="middle" dominant-baseline="central">${i + 1}</text>
            </g>
        `;
    }).join("");

    out.push(markers);
    svg.innerHTML = out.join("");
}

function bindBoardClick() {
    const svg = document.getElementById("shanghaiBoardSvg");
    if (!svg) return;
    svg.addEventListener("click", (ev) => {
        if (!game.active || game.turnLocked || game.waitingTakeout || game.currentDarts.length >= 3) return;
        const pt = svg.createSVGPoint();
        pt.x = ev.clientX;
        pt.y = ev.clientY;
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const loc = pt.matrixTransform(ctm.inverse());
        const hit = coordsToHit(loc.x, loc.y);
        applyShanghaiDart({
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

/* ---------- Gesamte UI aktualisieren ---------- */
function renderAll() {
    if (game.players.length === 0) return;

    const activeTarget = game.targets[game.roundIdx];
    const targetLabel = activeTarget === 25 ? "BULL" : String(activeTarget);
    const preset = TARGET_PRESETS[config.setKey] || TARGET_PRESETS.standard20;

    document.getElementById("modeSubtitle").textContent =
        `${preset.label.toUpperCase()} • ${config.instantWin ? "SOFORTSIEG" : "NUR PUNKTE"}`;
    document.getElementById("roundDisplay").textContent =
        `${String(game.roundIdx + 1).padStart(2, "0")} / ${String(game.targets.length).padStart(2, "0")}`;
    document.getElementById("activeTargetDisplay").textContent = targetLabel;

    // Große Spieler-Karten
    const scoreBar = document.getElementById("playersScoreBar");
    scoreBar.innerHTML = game.players.map((p, idx) => `
        <div class="player-score-card${idx === game.playerIdx ? " active" : ""}">
            <div class="p-card-info">
                <span class="p-card-tag">${idx === game.playerIdx ? "AM ZUG" : `SPIELER ${idx + 1}`}</span>
                <span class="p-card-name">${p.name}</span>
            </div>
            <strong class="p-card-pts">${p.points}</strong>
        </div>
    `).join("");

    const activeP = game.players[game.playerIdx];
    document.getElementById("activePlayerBanner").textContent =
        `${activeP.name.toUpperCase()} • ZIEL: ${targetLabel}`;

    for (let i = 0; i < 3; i++) {
        const d = game.currentDarts[i];
        const slotEl = document.getElementById(`dartVal${i}`).parentElement;
        document.getElementById(`dartVal${i}`).textContent = d ? d.rawName : "-";
        document.getElementById(`dartPts${i}`).textContent = d ? `+${d.earned} Pkt` : "0 Pkt";
        slotEl.classList.toggle("hit-target", Boolean(d && d.earned > 0));
    }

    const turnPts = game.currentDarts.reduce((s, d) => s + d.earned, 0);
    document.getElementById("turnPointsDisplay").textContent = turnPts;

    // Shanghai-Combo-Anzeige (Single / Double / Triple)
    document.getElementById("comboPanelTitle").textContent = config.freeShanghai
        ? "FREIES SHANGHAI (GEMISCHT)"
        : `SHANGHAI COMBO (ZAHL ${targetLabel})`;

    const combo = getComboStatus(game.currentDarts, activeTarget);
    const setLamp = (id, subId, lit) => {
        document.getElementById(id).classList.toggle("lit", lit);
        document.getElementById(subId).textContent = lit ? "GETROFFEN ✓" : "Offen";
    };
    setLamp("lampSingle", "lampSingleSub", combo.hasSingle);
    setLamp("lampDouble", "lampDoubleSub", combo.hasDouble);
    setLamp("lampTriple", "lampTripleSub", combo.hasTriple);

    document.getElementById("recentLogText").textContent =
        game.logs.length > 0 ? game.logs.slice(0, 3).join(" | ") : "Noch keine Würfe in diesem Spiel.";

    document.getElementById("undoBtn").disabled = undoStack.length === 0;
    renderAnimatedBoard();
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
    initSetupUi();
    bindBoardClick();
});