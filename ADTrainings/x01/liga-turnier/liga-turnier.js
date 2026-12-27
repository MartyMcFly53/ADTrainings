"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const LIGA_SESSION_KEY = "activeLigaTurnierSession";
const LIGA_HISTORY_KEY = "ligaTurnierSessionHistory";
const LIGA_PROFILE_KEY = "ligaHumanProfileName";

const DARTBOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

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

let allLigaPlayers = [];
let teamsMap = new Map();

const ligaSetup = {
    humanName: "DU",
    mode: "single",       // "single" | "team4"
    targetLegs: 2,
    selectedTeam: "",
    selectedPlayers: []
};

let activeLigaSession = null;
let undoStack = [];
let botTimer = null;
let corrState = { index: null, num: 20 };

const egUiState = {
    matchObj: null,
    selectedLeg: "all",
    rightTab: "throws",
    boardMode: "heatmap"
};

let state = {
    phase: "setup",
    waitingForTakeout: false,
    awaitingLegTakeout: false,
    lastBoardThrowsCount: 0,

    activePlayer: "user",
    legStarter: "user",
    legNumber: 1,
    roundNumber: 1,

    userRemaining: 501,
    botRemaining: 501,
    turnStartRemaining: 501,
    currentTurnDarts: [],
    turnBusted: false,

    chalkUserRows: [],
    chalkBotRows: [],

    userLegPoints: 0,
    userLegDarts: 0,
    userLastTurnText: "-",

    botLegPoints: 0,
    botLegDarts: 0,
    botLastTurnText: "-",
    botLastDartsLabels: ["-", "-", "-"]
};

/* ---------- WEBSOCKET ---------- */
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

    const humanThrowsNow = state.phase === "playing" && state.activePlayer === "user";

    if (
        humanThrowsNow &&
        !state.waitingForTakeout &&
        !state.awaitingLegTakeout &&
        !state.turnBusted &&
        state.currentTurnDarts.length < 3
    ) {
        if (throws.length > state.lastBoardThrowsCount) {
            while (
                state.lastBoardThrowsCount < throws.length &&
                state.currentTurnDarts.length < 3 &&
                !state.turnBusted &&
                !state.awaitingLegTakeout
            ) {
                const dart = throws[state.lastBoardThrowsCount];
                state.lastBoardThrowsCount++;
                processLigaUserDart(dart);
            }
            if (state.waitingForTakeout || state.awaitingLegTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    if (state.waitingForTakeout || state.awaitingLegTakeout) {
        updateBoardBadge("takeout", true);

        if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);

            if (state.awaitingLegTakeout) {
                state.awaitingLegTakeout = false;
                beginNextLegInMatch(state.legStarter);
                return;
            }

            if (state.phase === "playing") {
                closeCorrection();
                if (state.activePlayer === "user") {
                    switchToBotTurn();
                } else if (state.activePlayer === "bot") {
                    updateMatchScoreboardUI();
                    scheduleLigaBotTurn();
                }
            }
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

/* ---------- CALLER LOKAL ---------- */
function getCallerEngine() {
    return (
        window.ADCaller ||
        window.callerEngine ||
        Object.values(window).find(
            (v) => v && typeof v === "object" && v.constructor && v.constructor.name === "CallerEngine"
        ) ||
        null
    );
}

function callCaller(method, ...args) {
    const engine = getCallerEngine();
    if (!engine || typeof engine[method] !== "function") return;
    try {
        engine[method](...args);
    } catch (_) {}
}

function mountCallerInLiga(containerId = "callerMount") {
    const engine = getCallerEngine();
    const mount = document.getElementById(containerId);
    if (!engine || !mount) return null;
    if (typeof engine.mountUI === "function") engine.mountUI(mount);
    if (typeof engine.syncUI === "function") engine.syncUI();
    return engine;
}

/* ---------- JSON UPLOAD ---------- */
function handleManualJsonUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const parsed = JSON.parse(String(reader.result || "[]"));
            initLigaDataset(parsed, file.name);
        } catch (e) {
            alert("Ungültige JSON-Datei.");
        }
    };
    reader.readAsText(file);
    event.target.value = "";
}

function initLigaDataset(rawList, sourceLabel) {
    if (!Array.isArray(rawList) || rawList.length === 0) {
        alert("Die JSON-Datei enthält keine gültige Liste an Liga Spielern.");
        return;
    }

    ligaSetup.selectedPlayers = [];
    ligaSetup.selectedTeam = "";

    allLigaPlayers = rawList.map((p, idx) => ({
        id: `liga_spieler_${idx}_${String(p.name || idx).replace(/\s+/g, "_")}`,
        name: String(p.name || `Liga Spieler ${idx + 1}`),
        team: String(p.team || "Unbekannt"),
        matches: Number(p.matches || 0),
        avg: Number(p.avg || 45),
        phases: p.phases || {},
        perMatch: p.perMatch || {},
        botConfig: {
            sigma: Number(p.botConfig?.sigma ?? 15.0),
            dailyFormSwing: Number(p.botConfig?.dailyFormSwing ?? 4.5),
            checkoutRate: Number(p.botConfig?.checkoutRate ?? 0.14),
            pressureSwing: Number(p.botConfig?.pressureSwing ?? 2.5),
            setupAccuracy: Number(p.botConfig?.setupAccuracy ?? 0.65),
            visitDelayMs: Array.isArray(p.botConfig?.visitDelayMs) ? p.botConfig.visitDelayMs : [900, 1600]
        }
    }));

    teamsMap = new Map();
    allLigaPlayers.forEach(player => {
        if (!teamsMap.has(player.team)) teamsMap.set(player.team, []);
        teamsMap.get(player.team).push(player);
    });
    teamsMap.forEach(list => list.sort((a, b) => b.avg - a.avg));

    const statusEl = document.getElementById("jsonStatusBadge");
    statusEl.style.color = "var(--accent-green-bright)";
    statusEl.textContent = `✓ ${allLigaPlayers.length} Liga Spieler aus ${teamsMap.size} Teams geladen (${sourceLabel})`;

    const firstTeam = Array.from(teamsMap.keys())[0] || "";
    renderTeamsGrid();
    if (firstTeam) {
        selectOpponentTeam(firstTeam);
    } else {
        document.getElementById("teamPlayersGrid").innerHTML = "";
        updateSelectionUi(ligaSetup.mode === "team4" ? 4 : 1);
    }
}

/* ---------- SETUP INTERAKTION ---------- */
function resetToSetupView() {
    clearTimeout(botTimer);
    state.phase = "setup";
    document.getElementById("ligaHubView").style.display = "none";
    document.getElementById("ligaLiveMatchView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "none";
    document.getElementById("ligaSetupView").style.display = "block";
}

function selectLigaMode(mode, btnEl) {
    ligaSetup.mode = mode;
    ligaSetup.selectedPlayers = [];
    document.querySelectorAll("#ligaModePills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const maxSel = mode === "team4" ? 4 : 1;
    document.getElementById("rosterStepTitle").textContent =
        mode === "team4"
            ? "5. AUFSTELLUNG WÄHLEN (4 LIGA SPIELER DES TEAMS)"
            : "5. LIGA SPIELER AUSWÄHLEN (1 LIGA SPIELER)";
    updateSelectionUi(maxSel);
    renderTeamPlayersGrid();
}

function selectLigaLegs(legs, btnEl) {
    ligaSetup.targetLegs = legs;
    document.querySelectorAll("#ligaLegsPills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
}

function renderTeamsGrid() {
    const grid = document.getElementById("teamSelectGrid");
    if (teamsMap.size === 0) {
        grid.innerHTML = `<div style="font-size: 15px; color: var(--cream-dim);">Noch keine Liga-Spieler-JSON hochgeladen.</div>`;
        return;
    }

    grid.innerHTML = Array.from(teamsMap.entries()).map(([teamName, players]) => {
        const teamAvg = (players.reduce((s, p) => s + p.avg, 0) / Math.max(1, players.length)).toFixed(1);
        const isActive = ligaSetup.selectedTeam === teamName;
        return `
          <button type="button" class="team-card-btn ${isActive ? "active" : ""}" onclick="selectOpponentTeam('${teamName.replace(/'/g, "\\'")}')">
            <div style="font-size: 17px; font-weight: 700;">${teamName}</div>
            <div style="font-size: 13px; color: var(--cream-dim); margin-top: 4px;">
              ${players.length} Liga Spieler • Team-Ø ${teamAvg}
            </div>
          </button>
        `;
    }).join("");
}

function selectOpponentTeam(teamName) {
    ligaSetup.selectedTeam = teamName;
    ligaSetup.selectedPlayers = [];
    renderTeamsGrid();
    renderTeamPlayersGrid();
    updateSelectionUi(ligaSetup.mode === "team4" ? 4 : 1);
}

function renderTeamPlayersGrid() {
    const grid = document.getElementById("teamPlayersGrid");
    const players = teamsMap.get(ligaSetup.selectedTeam) || [];
    const maxSel = ligaSetup.mode === "team4" ? 4 : 1;

    grid.innerHTML = players.map(p => {
        const selIdx = ligaSetup.selectedPlayers.findIndex(sp => sp.id === p.id);
        const isSel = selIdx !== -1;
        const coPct = (p.botConfig.checkoutRate * 100).toFixed(1);
        const d9Txt = p.phases?.d9 ? Number(p.phases.d9).toFixed(1) : "-";
        const s180 = p.perMatch?.s180 ?? 0;
        const s100 = p.perMatch?.s100plus ?? 0;

        return `
          <div class="liga-player-card ${isSel ? "selected" : ""}" onclick="toggleSelectLigaPlayer('${p.id}')">
            ${isSel ? `<span class="lpc-order-badge">${maxSel === 4 ? `Brett ${selIdx + 1}` : "Liga Spieler"}</span>` : ""}
            <div class="lpc-name">${p.name}</div>
            <div class="lpc-avg-row">
              <span class="lpc-avg-main">${p.avg.toFixed(1)}</span>
              <span style="font-size: 13px; color: var(--cream-dim);">AVG (${p.matches} Sp.)</span>
            </div>
            <div class="lpc-stats-mini">
              <span>Checkout: <strong>${coPct}%</strong></span>
              <span>First-9: <strong>${d9Txt}</strong></span>
              <span>Sigma: <strong>±${p.botConfig.sigma}</strong></span>
              <span>100+/180: <strong>${s100}/${s180}</strong></span>
            </div>
          </div>
        `;
    }).join("");
}

function toggleSelectLigaPlayer(playerId) {
    const players = teamsMap.get(ligaSetup.selectedTeam) || [];
    const player = players.find(p => p.id === playerId);
    if (!player) return;

    const maxSel = ligaSetup.mode === "team4" ? 4 : 1;
    const existingIdx = ligaSetup.selectedPlayers.findIndex(p => p.id === playerId);

    if (existingIdx !== -1) {
        ligaSetup.selectedPlayers.splice(existingIdx, 1);
    } else if (maxSel === 1) {
        ligaSetup.selectedPlayers = [player];
    } else if (ligaSetup.selectedPlayers.length < maxSel) {
        ligaSetup.selectedPlayers.push(player);
    } else {
        ligaSetup.selectedPlayers.shift();
        ligaSetup.selectedPlayers.push(player);
    }

    renderTeamPlayersGrid();
    updateSelectionUi(maxSel);
}

function updateSelectionUi(maxSel) {
    const count = ligaSetup.selectedPlayers.length;
    document.getElementById("selectionCounterBadge").textContent = `${count} / ${maxSel} gewählt`;
    document.getElementById("startLigaBtn").disabled = count !== maxSel;
}

/* ---------- SESSION STARTEN & HUB ---------- */
function createEmptyPlayerDetail() {
    return {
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
    };
}

function startLigaSession() {
    const maxSel = ligaSetup.mode === "team4" ? 4 : 1;
    if (ligaSetup.selectedPlayers.length !== maxSel) return;

    callCaller("unlock");

    const humanName = (document.getElementById("ligaHumanNameInput").value || "").trim() || "DU";
    localStorage.setItem(LIGA_PROFILE_KEY, humanName);

    const matches = ligaSetup.selectedPlayers.map((opp, idx) => {
        const swing = (Math.random() * 2 - 1) * (opp.botConfig.dailyFormSwing || 4.5);
        const effectiveAvg = Math.max(22, Number((opp.avg + swing).toFixed(1)));
        return {
            matchIndex: idx,
            boardLabel: ligaSetup.mode === "team4" ? `Einzel ${idx + 1}` : "Einzel-Match",
            opponent: opp,
            dailyFormDelta: Number(swing.toFixed(1)),
            effectiveAvg,
            humanLegs: 0,
            botLegs: 0,
            winner: null,
            legsDetail: [],
            startedAt: null,
            durationFormatted: "-",
            humanStats: {
                points: 0,
                darts: 0,
                count180: 0,
                bestCheckout: 0
            }
        };
    });

    activeLigaSession = {
        id: Date.now(),
        date: new Date().toLocaleString("de-DE"),
        humanName,
        mode: ligaSetup.mode,
        teamName: ligaSetup.selectedTeam,
        targetLegs: ligaSetup.targetLegs,
        matches,
        currentMatchIdx: 0,
        completed: false
    };

    saveActiveLigaSession();
    openLigaHub();
}

function saveActiveLigaSession() {
    if (!activeLigaSession) return;
    localStorage.setItem(LIGA_SESSION_KEY, JSON.stringify(activeLigaSession));
}

function resumeSavedLigaSession() {
    const raw = localStorage.getItem(LIGA_SESSION_KEY);
    if (!raw) return;
    try {
        activeLigaSession = JSON.parse(raw);
        openLigaHub();
    } catch (e) {}
}

function discardSavedLigaSession() {
    localStorage.removeItem(LIGA_SESSION_KEY);
    document.getElementById("resumeLigaBanner").style.display = "none";
}

function abortLigaSession() {
    if (!confirm("Aktuelle Liga-Session wirklich beenden?")) return;
    clearTimeout(botTimer);
    state.phase = "setup";
    localStorage.removeItem(LIGA_SESSION_KEY);
    activeLigaSession = null;
    document.getElementById("ligaHubView").style.display = "none";
    document.getElementById("ligaLiveMatchView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "none";
    document.getElementById("ligaSetupView").style.display = "block";
}

function openLigaHub() {
    state.phase = "setup";
    document.getElementById("ligaSetupView").style.display = "none";
    document.getElementById("ligaLiveMatchView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "none";
    document.getElementById("ligaHubView").style.display = "block";
    renderLigaHub();
}

function renderLigaHub() {
    if (!activeLigaSession) return;

    const s = activeLigaSession;
    const humanWins = s.matches.filter(m => m.winner === "human").length;
    const botWins = s.matches.filter(m => m.winner === "bot").length;

    document.getElementById("hubModeBadge").textContent =
        s.mode === "team4"
            ? `4ER-TEAM-DUELL • FIRST TO ${s.targetLegs} LEGS`
            : `EINZEL-TURNIER • FIRST TO ${s.targetLegs} LEGS`;
    document.getElementById("hubTeamTitle").textContent = `${s.humanName} vs. ${s.teamName}`;
    document.getElementById("tsbHumanLabel").textContent = s.humanName;
    document.getElementById("tsbHumanScore").textContent = humanWins;
    document.getElementById("tsbTeamScore").textContent = botWins;
    document.getElementById("tsbTeamLabel").textContent = s.teamName;

    const nextMatch = s.matches.find(m => !m.winner);
    const nextBox = document.getElementById("nextMatchCard");

    if (nextMatch) {
        const opp = nextMatch.opponent;
        const formTxt = nextMatch.dailyFormDelta >= 0 ? `+${nextMatch.dailyFormDelta}` : `${nextMatch.dailyFormDelta}`;
        nextBox.innerHTML = `
          <div>
            <div style="font-size: 13px; color: var(--accent-green-bright); font-weight: 700;">
              NÄCHSTES MATCH: ${nextMatch.boardLabel.toUpperCase()}
            </div>
            <div style="font-size: 24px; font-weight: 700; margin-top: 4px;">
              ${s.humanName} vs. ${opp.name}
            </div>
            <div style="font-size: 14px; color: var(--cream-dim); margin-top: 4px;">
              Liga-AVG: ${opp.avg.toFixed(1)} • Tagesform: ${formTxt} (Spiel-AVG ~${nextMatch.effectiveAvg}) • Checkout: ${(opp.botConfig.checkoutRate * 100).toFixed(1)}%
            </div>
          </div>
          <button type="button" class="start-btn" onclick="startNextLigaMatch(${nextMatch.matchIndex})">
            MATCH STARTEN
          </button>
        `;
    } else {
        const wonSession = humanWins > botWins;
        const titleMsg = humanWins === botWins
            ? "UNENTSCHIEDEN GEGEN DAS TEAM!"
            : wonSession
                ? "GESAMTSIEG GEGEN DAS TEAM!"
                : "TEAM-DUELL BEENDET";
        nextBox.innerHTML = `
          <div>
            <div style="font-size: 13px; color: var(--accent-gold); font-weight: 700;">SESSION ABGESCHLOSSEN</div>
            <div style="font-size: 24px; font-weight: 700; margin-top: 4px;">
              ${titleMsg} (${humanWins} : ${botWins})
            </div>
          </div>
          <button type="button" class="hdr-btn" style="background: var(--accent-green); border-color: var(--accent-green-bright);" onclick="finishAndResetToSetup()">
            Neues Liga-Turnier
          </button>
        `;
    }

    document.getElementById("ligaMatchesList").innerHTML = s.matches.map(m => {
        const opp = m.opponent;
        const hAvg = m.humanStats?.darts > 0 ? ((m.humanStats.points / m.humanStats.darts) * 3).toFixed(1) : "-";
        const cls = m.winner === "human" ? "win" : m.winner === "bot" ? "loss" : (nextMatch && nextMatch.matchIndex === m.matchIndex ? "current" : "");
        const statusTxt = m.winner === "human"
            ? `SIEG (${m.humanLegs}:${m.botLegs})`
            : m.winner === "bot"
                ? `NIEDERLAGE (${m.humanLegs}:${m.botLegs})`
                : "OFFEN";

        return `
          <div class="lm-row ${cls}">
            <div>
              <strong style="color: var(--accent-gold); margin-right: 8px;">${m.boardLabel}</strong>
              <strong>${opp.name}</strong>
              <span style="font-size: 14px; color: var(--cream-dim); margin-left: 8px;">
                (Liga-AVG ${opp.avg.toFixed(1)} • Tages-AVG ~${m.effectiveAvg})
              </span>
            </div>
            <div style="display: flex; align-items: center; gap: 16px;">
              <span style="font-size: 14px; color: var(--cream-dim);">Dein AVG: <strong>${hAvg}</strong></span>
              <strong style="color: ${m.winner === "human" ? "var(--accent-green-bright)" : m.winner === "bot" ? "#ff8585" : "var(--cream)"};">
                ${statusTxt}
              </strong>
            </div>
          </div>
        `;
    }).join("");
}

function finishAndResetToSetup() {
    if (activeLigaSession) {
        const hist = JSON.parse(localStorage.getItem(LIGA_HISTORY_KEY) || "[]");
        hist.unshift(activeLigaSession);
        localStorage.setItem(LIGA_HISTORY_KEY, JSON.stringify(hist.slice(0, 50)));
    }
    localStorage.removeItem(LIGA_SESSION_KEY);
    activeLigaSession = null;
    state.phase = "setup";
    document.getElementById("ligaHubView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "none";
    document.getElementById("ligaSetupView").style.display = "block";
}

/* ---------- LIVE MATCH STARTEN & LEGS ---------- */
function startNextLigaMatch(matchIdx) {
    const m = activeLigaSession.matches[matchIdx];
    if (!m) return;

    callCaller("unlock");

    activeLigaSession.currentMatchIdx = matchIdx;
    m.startedAt = Date.now();
    m.durationFormatted = "-";
    m.legsDetail = [];
    m.humanStats = { points: 0, darts: 0, count180: 0, bestCheckout: 0 };

    undoStack = [];

    state.legNumber = 1;
    state.legStarter = "user";
    state.lastBoardThrowsCount = 0;
    state.awaitingLegTakeout = false;
    state.waitingForTakeout = false;

    document.getElementById("ligaHubView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "none";
    document.getElementById("ligaLiveMatchView").style.display = "block";

    document.getElementById("p1DisplayName").textContent = activeLigaSession.humanName.toUpperCase();
    document.getElementById("botDisplayName").textContent = m.opponent.name.toUpperCase();
    document.getElementById("matchFormatInfo").textContent =
        `501 • DOUBLE OUT • ${activeLigaSession.teamName} • ${m.boardLabel} • FIRST TO ${activeLigaSession.targetLegs} LEGS`;
    document.getElementById("chalkFootUser").textContent = `Best of ${activeLigaSession.targetLegs * 2 - 1} Legs`;
    document.getElementById("chalkFootBot").textContent = `Best of ${activeLigaSession.targetLegs * 2 - 1} Legs`;

    beginNextLegInMatch("user");
}

function ensureCurrentLegRecord(m) {
    if (!Array.isArray(m.legsDetail)) m.legsDetail = [];
    let leg = m.legsDetail.find(l => l.legNumber === state.legNumber);
    if (!leg) {
        leg = {
            legNumber: state.legNumber,
            starter: state.legStarter,
            winner: null,
            user: createEmptyPlayerDetail(),
            bot: createEmptyPlayerDetail()
        };
        m.legsDetail.push(leg);
    }
    return leg;
}

function backToLigaHubFromMatch() {
    clearTimeout(botTimer);
    closeCorrection();
    openLigaHub();
}

function beginNextLegInMatch(starter) {
    if (!activeLigaSession) return;
    callCaller("clear");
    undoStack = [];
    state.phase = "playing";
    state.legStarter = starter;
    state.activePlayer = starter;
    state.roundNumber = 1;
    state.awaitingLegTakeout = false;

    state.userRemaining = 501;
    state.botRemaining = 501;
    state.turnStartRemaining = 501;
    state.currentTurnDarts = [];
    state.turnBusted = false;

    state.chalkUserRows = [];
    state.chalkBotRows = [];
    state.userLegPoints = 0;
    state.userLegDarts = 0;
    state.botLegPoints = 0;
    state.botLegDarts = 0;
    state.botLastDartsLabels = ["-", "-", "-"];

    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    ensureCurrentLegRecord(m);

    updateMatchScoreboardUI();

    if (state.activePlayer === "bot") {
        if (state.waitingForTakeout || state.lastBoardThrowsCount > 0) {
            state.waitingForTakeout = true;
            updateBoardBadge("takeout", true);
            document.getElementById("turnStatusMessage").textContent = "Bitte Pfeile ziehen – danach wirft der Liga Spieler!";
        } else {
            state.waitingForTakeout = false;
            updateBoardBadge("ready", false);
            scheduleLigaBotTurn();
        }
    } else {
        state.waitingForTakeout = false;
        updateBoardBadge("ready", false);
        document.getElementById("turnStatusMessage").textContent = "Dein Zug – wirf deine 3 Darts";
    }
}

function pushLigaUndo() {
    if (state.phase !== "playing") return;
    const snap = JSON.parse(JSON.stringify(state));
    snap.waitingForTakeout = false;
    snap.awaitingLegTakeout = false;
    undoStack.push(snap);
    if (undoStack.length > 50) undoStack.shift();
}

function undoLastUserThrow() {
    if (state.phase !== "playing" || state.awaitingLegTakeout) return;
    if (undoStack.length === 0) return;

    const keepThrows = state.lastBoardThrowsCount;
    state = undoStack.pop();
    state.phase = "playing";
    state.waitingForTakeout = false;
    state.awaitingLegTakeout = false;
    state.lastBoardThrowsCount = Math.max(0, keepThrows - 1);

    closeCorrection();
    updateBoardBadge("ready", false);
    updateMatchScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Letzter Wurf zurückgesetzt.";
}

function applyScoringBuckets(pDetail, scoredPts) {
    if (scoredPts >= 60) pDetail.count60Plus += 1;
    if (scoredPts >= 80) pDetail.count80Plus += 1;
    if (scoredPts >= 100) pDetail.count100Plus += 1;
    if (scoredPts >= 140) pDetail.count140Plus += 1;
    if (scoredPts === 180) pDetail.count180 += 1;
}

function recordLegTurn(pDetail, scoredPts, dartsUsed, remainingAfter, isCheckout) {
    const legDartsBefore = pDetail.darts;
    pDetail.points += scoredPts;
    pDetail.darts += dartsUsed;

    if (legDartsBefore < 9) {
        const slots = 9 - legDartsBefore;
        const counted = Math.min(dartsUsed, slots);
        const ratio = dartsUsed > 0 ? counted / dartsUsed : 0;
        pDetail.first9Darts += counted;
        pDetail.first9Points += scoredPts * ratio;
    }

    if (scoredPts > 0) applyScoringBuckets(pDetail, scoredPts);

    if (isCheckout && scoredPts > (pDetail.highestFinish || 0)) {
        pDetail.highestFinish = scoredPts;
    }

    pDetail.turns.push({
        scored: scoredPts,
        dartsUsed,
        totalDarts: pDetail.darts,
        remainingAfter
    });
}

function confirmManualTurnAdvance() {
    if (state.phase !== "playing" || state.awaitingLegTakeout) return;

    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    const leg = ensureCurrentLegRecord(m);

    if (!state.turnBusted && state.currentTurnDarts.length > 0 && state.currentTurnDarts.length < 3) {
        const scored = state.turnStartRemaining - state.userRemaining;
        const dartsUsed = state.currentTurnDarts.length;

        state.userLegPoints += scored;
        state.userLegDarts += dartsUsed;
        m.humanStats.points += scored;
        m.humanStats.darts += dartsUsed;
        if (scored === 180) m.humanStats.count180 += 1;

        recordLegTurn(leg.user, scored, dartsUsed, state.userRemaining, false);
        callCaller("turn", scored, state.userRemaining);

        state.userLastTurnText = String(scored);
        state.chalkUserRows.push({
            pointsText: String(scored),
            scoreAfter: state.userRemaining,
            dartsTotal: state.userLegDarts,
            isFinish: false
        });
    }

    state.waitingForTakeout = false;
    state.lastBoardThrowsCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    switchToBotTurn();
}

/* ---------- BOT-ZUG ---------- */
function switchToBotTurn() {
    pushLigaUndo();
    state.activePlayer = "bot";
    state.currentTurnDarts = [];

    if (state.waitingForTakeout || state.lastBoardThrowsCount > 0) {
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateMatchScoreboardUI();
        document.getElementById("turnStatusMessage").textContent =
            "Bitte Pfeile ziehen – danach wirft der Liga Spieler!";
        return;
    }

    updateMatchScoreboardUI();
    scheduleLigaBotTurn();
}

function scheduleLigaBotTurn() {
    clearTimeout(botTimer);
    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    document.getElementById("turnStatusMessage").textContent = `${m.opponent.name} wirft...`;
    const [minMs, maxMs] = m.opponent.botConfig.visitDelayMs || [900, 1600];
    const delay = Math.round(minMs + Math.random() * Math.max(200, maxMs - minMs));
    botTimer = setTimeout(() => executeLigaBotTurn(), delay);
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

function gaussianRandom() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function executeLigaBotTurn() {
    if (state.phase !== "playing" || state.activePlayer !== "bot" || state.waitingForTakeout || state.awaitingLegTakeout) return;

    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    const leg = ensureCurrentLegRecord(m);
    const opp = m.opponent;
    const cfg = opp.botConfig;
    const startRem = state.botRemaining;
    let rem = startRem;
    let checkedOut = false;
    let busted = false;
    const labels = [];

    const BOGEY = new Set([169, 168, 166, 165, 163, 162, 159]);
    const canFinishDirect = (rem === 50) || (rem <= 40 && rem % 2 === 0);
    const canFinishGuide = rem <= 170 && !BOGEY.has(rem);

    if (canFinishGuide) {
        const pressureFactor = state.userRemaining <= 100
            ? Math.max(0.7, 1 - (cfg.pressureSwing || 2.5) * 0.02)
            : 1;
        const baseRate = Math.max(cfg.checkoutRate || 0.14, 0.16);
        const prob = canFinishDirect
            ? Math.min(0.65, baseRate * 2.2 * pressureFactor)
            : rem <= 100
                ? Math.min(0.35, baseRate * 0.95 * pressureFactor)
                : Math.min(0.12, baseRate * 0.3);

        leg.bot.checkoutAttempts += 1;
        if (Math.random() < prob) {
            const guide = CHECKOUT_GUIDE[rem];
            if (guide) {
                const parts = guide.split(" ");
                labels.push(parts[0] || "T20", parts[1] || "T20", parts[2] || formatPointsAsDartLabel(rem, true));
            } else {
                labels.push("S20", "S20", formatPointsAsDartLabel(rem, true));
            }
            rem = 0;
            checkedOut = true;
            leg.bot.checkoutHits += 1;
        }
    }

    if (!checkedOut) {
        const rawScore = Math.round(m.effectiveAvg + gaussianRandom() * (cfg.sigma * 0.75));
        let scored = Math.max(0, Math.min(180, rawScore));

        if (rem - scored < 0 || rem - scored === 1) {
            if (rem > 40 && Math.random() < cfg.setupAccuracy) {
                scored = Math.max(0, rem - 32);
            } else if (rem <= 40 && Math.random() < 0.45) {
                scored = rem > 2 ? Math.min(scored, rem - 2) : 0;
            } else {
                busted = true;
                scored = 0;
            }
        }

        if (!busted) {
            rem -= scored;
            const d1 = Math.min(60, Math.max(0, Math.round(scored / 3)));
            const d2 = Math.min(60, Math.max(0, Math.round((scored - d1) / 2)));
            const d3 = Math.max(0, scored - d1 - d2);
            labels.push(
                formatPointsAsDartLabel(d1, false),
                formatPointsAsDartLabel(d2, false),
                formatPointsAsDartLabel(d3, false)
            );
        } else {
            labels.push("S20", "T20", "BUST");
            rem = startRem;
        }
    }

    const visitPts = busted ? 0 : (startRem - rem);
    state.botRemaining = rem;
    state.botLegPoints += visitPts;
    state.botLegDarts += 3;
    state.botLastTurnText = busted ? "BUST" : (checkedOut ? `${visitPts} (Check)` : String(visitPts));
    state.botLastDartsLabels = labels;

    recordLegTurn(leg.bot, visitPts, 3, state.botRemaining, checkedOut);

    if (checkedOut) callCaller("gameShot");
    else if (busted) callCaller("bust");
    else callCaller("turn", visitPts, state.botRemaining);

    state.chalkBotRows.push({
        pointsText: busted ? "BUST" : String(visitPts),
        scoreAfter: state.botRemaining,
        dartsTotal: state.botLegDarts,
        isFinish: checkedOut
    });

    updateMatchScoreboardUI();

    if (checkedOut) {
        handleLigaLegWon("bot");
        return;
    }

    if (state.legStarter === "user") {
        state.roundNumber += 1;
    }

    state.activePlayer = "user";
    state.turnStartRemaining = state.userRemaining;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.lastBoardThrowsCount = 0;

    updateMatchScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = `${opp.name} wirft ${visitPts} Pkt. – Dein Zug!`;
}

/* ---------- WURFVERARBEITUNG DU ---------- */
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

function estimateCoordsForDart(parsed) {
    const idx = DARTBOARD_ORDER.indexOf(parsed.num);
    if (idx === -1 || parsed.mult === 0) {
        return { coordsX: 0.96, coordsY: -0.96 };
    }
    const angleDeg = idx * 18;
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    let rNorm = 0.52;
    if (parsed.num === 25) {
        rNorm = parsed.mult === 2 ? 0.03 : 0.11;
    } else if (parsed.mult === 3) {
        rNorm = 0.58;
    } else if (parsed.mult === 2) {
        rNorm = 0.97;
    } else {
        rNorm = 0.78;
    }
    const jitterAngle = ((Math.random() - 0.5) * 8 * Math.PI) / 180;
    const jitterR = (Math.random() - 0.5) * 0.04;
    const finalR = Math.max(0.01, rNorm + jitterR);
    return {
        coordsX: Number((Math.cos(rad + jitterAngle) * finalR).toFixed(3)),
        coordsY: Number((-Math.sin(rad + jitterAngle) * finalR).toFixed(3))
    };
}

function processLigaUserDart(dart, skipSnapshot = false) {
    callCaller("unlock");
    if (!skipSnapshot) pushLigaUndo();

    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    const leg = ensureCurrentLegRecord(m);
    const parsed = parseDartData(dart);
    const coords = estimateCoordsForDart(parsed);
    const nextRem = state.userRemaining - parsed.points;

    let isBust = false;
    let isCheckout = false;

    if (nextRem < 0 || nextRem === 1) {
        isBust = true;
    } else if (nextRem === 0) {
        if (parsed.mult !== 2) isBust = true;
        else isCheckout = true;
    }

    const dartEntry = {
        rawName: parsed.rawName,
        num: parsed.num,
        mult: parsed.mult,
        points: parsed.points,
        bust: isBust,
        coordsX: coords.coordsX,
        coordsY: coords.coordsY
    };
    state.currentTurnDarts.push(dartEntry);
    leg.user.throws.push(dartEntry);

    if (state.turnStartRemaining <= 170 && state.currentTurnDarts.length === 1 && !isBust && !isCheckout) {
        leg.user.checkoutAttempts += 1;
    }

    if (isBust) {
        const dartsUsed = state.currentTurnDarts.length;
        state.turnBusted = true;
        state.userRemaining = state.turnStartRemaining;
        state.userLegDarts += dartsUsed;
        m.humanStats.darts += dartsUsed;

        recordLegTurn(leg.user, 0, dartsUsed, state.userRemaining, false);
        callCaller("bust");

        state.userLastTurnText = "BUST";
        state.chalkUserRows.push({
            pointsText: "BUST",
            scoreAfter: state.userRemaining,
            dartsTotal: state.userLegDarts,
            isFinish: false
        });
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateMatchScoreboardUI();
        document.getElementById("turnStatusMessage").textContent = "BUST! Punkte zurückgesetzt – bitte Pfeile ziehen";
        return;
    }

    state.userRemaining = nextRem;
    updateMatchScoreboardUI();

    if (isCheckout) {
        const scored = state.turnStartRemaining;
        const dartsUsed = state.currentTurnDarts.length;
        state.userLegPoints += scored;
        state.userLegDarts += dartsUsed;
        m.humanStats.points += scored;
        m.humanStats.darts += dartsUsed;
        if (scored === 180) m.humanStats.count180 += 1;
        if (scored > (m.humanStats.bestCheckout || 0)) m.humanStats.bestCheckout = scored;

        leg.user.checkoutHits += 1;
        if (state.turnStartRemaining <= 170 && dartsUsed === 1) {
            leg.user.checkoutAttempts += 1;
        }
        recordLegTurn(leg.user, scored, dartsUsed, 0, true);
        callCaller("gameShot");

        state.userLastTurnText = `${scored} (Check)`;
        state.chalkUserRows.push({
            pointsText: String(scored),
            scoreAfter: 0,
            dartsTotal: state.userLegDarts,
            isFinish: true
        });
        handleLigaLegWon("user");
        return;
    }

    if (state.currentTurnDarts.length === 3) {
        const scored = state.turnStartRemaining - state.userRemaining;
        state.userLegPoints += scored;
        state.userLegDarts += 3;
        m.humanStats.points += scored;
        m.humanStats.darts += 3;
        if (scored === 180) m.humanStats.count180 += 1;

        recordLegTurn(leg.user, scored, 3, state.userRemaining, false);
        callCaller("turn", scored, state.userRemaining);

        state.userLastTurnText = String(scored);
        state.chalkUserRows.push({
            pointsText: String(scored),
            scoreAfter: state.userRemaining,
            dartsTotal: state.userLegDarts,
            isFinish: false
        });
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateMatchScoreboardUI();
        document.getElementById("turnStatusMessage").textContent = `Aufnahme: ${scored} Pkt. – Pfeile ziehen`;
    }
}

function formatDuration(ms) {
    const sec = Math.max(1, Math.round(ms / 1000));
    const min = Math.floor(sec / 60);
    const remSec = sec % 60;
    return `${min}:${String(remSec).padStart(2, "0")}`;
}

function handleLigaLegWon(winner) {
    clearTimeout(botTimer);
    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    const leg = ensureCurrentLegRecord(m);
    leg.winner = winner;
    leg.user.won = winner === "user";
    leg.bot.won = winner === "bot";

    if (winner === "user") m.humanLegs += 1;
    else m.botLegs += 1;

    updateMatchScoreboardUI();

    if (m.humanLegs >= activeLigaSession.targetLegs || m.botLegs >= activeLigaSession.targetLegs) {
        m.winner = m.humanLegs > m.botLegs ? "human" : "bot";
        m.durationFormatted = m.startedAt ? formatDuration(Date.now() - m.startedAt) : "-";
        state.phase = "finished";
        saveActiveLigaSession();
        openLigaEndgameView(m);
        return;
    }

    state.legNumber += 1;
    state.legStarter = state.legStarter === "user" ? "bot" : "user";
    saveActiveLigaSession();

    const needsTakeout = winner === "user" || state.lastBoardThrowsCount > 0;
    if (needsTakeout) {
        state.awaitingLegTakeout = true;
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent =
            "Leg beendet! Bitte Pfeile ziehen – danach startet das nächste Leg!";
    } else {
        document.getElementById("turnStatusMessage").textContent = "Nächstes Leg startet...";
        setTimeout(() => beginNextLegInMatch(state.legStarter), 1100);
    }
}

/* ---------- PFEILKORREKTUR ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing" || state.activePlayer !== "user" || state.awaitingLegTakeout) return;
    corrState.index = idx;
    corrState.num = state.currentTurnDarts[idx]?.num || 20;

    document.getElementById("corrModalTitle").textContent = idx < state.currentTurnDarts.length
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
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyLigaDartCorrection(1)">SINGLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-green-bright);" onclick="applyLigaDartCorrection(2)">DOUBLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyLigaDartCorrection(3)">TRIPLE</button>
        <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-red);" onclick="applyLigaDartCorrection(0)">MISS</button>
    `;

    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.index = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyLigaDartCorrection(mult) {
    if (corrState.index === null || state.phase !== "playing") return;
    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];
    const leg = ensureCurrentLegRecord(m);
    const targetIdx = corrState.index;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const oldCount = state.currentTurnDarts.length;
    if (oldCount > 0) {
        leg.user.throws.splice(leg.user.throws.length - oldCount, oldCount);
    }
    if (oldCount === 3 || state.turnBusted) {
        const lastTurn = leg.user.turns.pop();
        if (lastTurn) {
            leg.user.points = Math.max(0, leg.user.points - lastTurn.scored);
            leg.user.darts = Math.max(0, leg.user.darts - lastTurn.dartsUsed);
        }
        if (!state.turnBusted) {
            const oldScored = state.turnStartRemaining - state.userRemaining;
            state.userLegPoints = Math.max(0, state.userLegPoints - oldScored);
            m.humanStats.points = Math.max(0, m.humanStats.points - oldScored);
        }
        state.userLegDarts = Math.max(0, state.userLegDarts - oldCount);
        m.humanStats.darts = Math.max(0, m.humanStats.darts - oldCount);
        if (state.chalkUserRows.length > 0) state.chalkUserRows.pop();
    }

    const saved = state.currentTurnDarts.map(d => ({
        segmentNumber: d.num,
        multiplier: d.mult,
        name: d.rawName
    }));
    const newDart = { segmentNumber: num, multiplier: mult, name: rawName };

    if (targetIdx < saved.length) {
        saved[targetIdx] = newDart;
    } else {
        while (saved.length < targetIdx) saved.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        saved.push(newDart);
    }

    state.userRemaining = state.turnStartRemaining;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.waitingForTakeout = false;

    closeCorrection();
    saved.forEach(d => {
        if (!state.turnBusted && state.phase === "playing") processLigaUserDart(d, true);
    });
    updateMatchScoreboardUI();
}

/* ---------- X01-ENDGAME-ANSICHT (WIE X01) ---------- */
function openLigaEndgameView(matchObj) {
    clearTimeout(botTimer);
    closeCorrection();
    state.phase = "finished";

    egUiState.matchObj = matchObj;
    egUiState.selectedLeg = "all";
    egUiState.rightTab = "throws";
    egUiState.boardMode = "heatmap";

    document.getElementById("ligaSetupView").style.display = "none";
    document.getElementById("ligaHubView").style.display = "none";
    document.getElementById("ligaLiveMatchView").style.display = "none";
    document.getElementById("ligaEndgameView").style.display = "block";

    const won = matchObj.winner === "human";
    const resultStr = `${won ? "Sieg" : "Niederlage"} (${matchObj.humanLegs}:${matchObj.botLegs})`;

    document.getElementById("egMetaList").innerHTML = `
      <div class="gs-meta-item"><span>Modus</span><strong>501 • First to ${activeLigaSession.targetLegs} Legs • D-Out</strong></div>
      <div class="gs-meta-item"><span>Team / Brett</span><strong>${activeLigaSession.teamName} • ${matchObj.boardLabel}</strong></div>
      <div class="gs-meta-item"><span>Dauer</span><strong>${matchObj.durationFormatted || "-"}</strong></div>
      <div class="gs-meta-item"><span>Ergebnis</span><strong>${resultStr}</strong></div>
    `;

    const legs = matchObj.legsDetail || [];
    let tabsHtml = `<button type="button" class="gs-leg-tab active" onclick="selectEgLeg('all', this)">Alle Legs</button>`;
    legs.forEach((l, idx) => {
        tabsHtml += `<button type="button" class="gs-leg-tab" onclick="selectEgLeg(${idx}, this)">Leg ${l.legNumber || idx + 1}</button>`;
    });
    document.getElementById("egLegTabs").innerHTML = tabsHtml;

    document.querySelectorAll("#egSubTabs .gs-subtab").forEach((b, idx) => b.classList.toggle("active", idx === 0));
    document.querySelectorAll("#egHeatmapModeToggle .gs-mode-btn").forEach((b, idx) => b.classList.toggle("active", idx === 0));
    document.getElementById("egHeatmapModeToggle").style.display = "flex";
    document.getElementById("egTabThrows").style.display = "block";
    document.getElementById("egTabScoring").style.display = "none";
    document.getElementById("egTabProgression").style.display = "none";

    renderLigaEndgameView();
}

function continueFromEndgameToHub() {
    document.getElementById("ligaEndgameView").style.display = "none";
    openLigaHub();
}

function selectEgLeg(sel, btnEl) {
    egUiState.selectedLeg = sel;
    document.querySelectorAll("#egLegTabs .gs-leg-tab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderLigaEndgameView();
}

function stepEgLeg(delta) {
    const legs = (egUiState.matchObj && egUiState.matchObj.legsDetail) || [];
    if (legs.length === 0) return;
    const cur = egUiState.selectedLeg === "all" ? 0 : Number(egUiState.selectedLeg);
    const next = Math.max(0, Math.min(legs.length - 1, cur + delta));
    if (next === cur && egUiState.selectedLeg !== "all") return;
    egUiState.selectedLeg = next;
    document.querySelectorAll("#egLegTabs .gs-leg-tab").forEach((b, i) => b.classList.toggle("active", i === next + 1));
    renderLigaEndgameView();
}

function switchEgRightTab(tab, btnEl) {
    egUiState.rightTab = tab;
    document.querySelectorAll("#egSubTabs .gs-subtab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    document.getElementById("egHeatmapModeToggle").style.display = tab === "throws" ? "flex" : "none";
    document.getElementById("egTabThrows").style.display = tab === "throws" ? "block" : "none";
    document.getElementById("egTabScoring").style.display = tab === "scoring" ? "block" : "none";
    document.getElementById("egTabProgression").style.display = tab === "progression" ? "block" : "none";
    renderLigaEndgameView();
}

function switchEgHeatmapMode(mode, btnEl) {
    egUiState.boardMode = mode;
    document.querySelectorAll("#egHeatmapModeToggle .gs-mode-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderLigaEndgameView();
}

function aggregateEgPlayer(legs, key) {
    let legsWon = 0, darts = 0, points = 0, first9Darts = 0, first9Points = 0;
    let checkoutAttempts = 0, checkoutHits = 0, highestFinish = 0, bestLegDarts = null;
    let count60Plus = 0, count80Plus = 0, count100Plus = 0, count140Plus = 0, count180 = 0;
    const allThrows = [];

    legs.forEach(leg => {
        const p = leg[key];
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

    return {
        legsWon,
        darts,
        points,
        avg: darts > 0 ? ((points / darts) * 3).toFixed(2) : "0.00",
        first9Avg: first9Darts > 0 ? ((first9Points / first9Darts) * 3).toFixed(2) : "0.00",
        checkoutPct: checkoutAttempts > 0 ? `${((checkoutHits / checkoutAttempts) * 100).toFixed(2)}%` : "0%",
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

function renderEgLegBreakdown(leg) {
    const wrap = document.getElementById("egLegBreakdownWrap");
    if (!leg || !leg.user || !Array.isArray(leg.user.turns) || leg.user.turns.length === 0) {
        wrap.style.display = "none";
        wrap.innerHTML = "";
        return;
    }

    wrap.style.display = "block";
    const uTurns = leg.user.turns || [];
    const bTurns = (leg.bot && Array.isArray(leg.bot.turns)) ? leg.bot.turns : [];
    const maxTurns = Math.max(uTurns.length, bTurns.length);

    let html = `<div class="gs-breakdown-box"><div class="gs-breakdown-title">Leg-Aufschlüsselung</div>`;
    html += `
      <div class="gs-bd-row">
        <div class="gs-bd-side p1">
          <span>${leg.starter === "user" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
          <span class="gs-bd-rem">501</span>
        </div>
        <div class="gs-bd-round">0</div>
        <div class="gs-bd-side p2">
          <span class="gs-bd-rem">501</span>
          <span>${leg.starter === "bot" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
        </div>
      </div>
    `;

    for (let i = 0; i < maxTurns; i++) {
        const ut = uTurns[i];
        const bt = bTurns[i];
        html += `
          <div class="gs-bd-row">
            <div class="gs-bd-side p1">
              ${ut ? `<span class="gs-bd-pts">${ut.scored}</span><span class="gs-bd-rem">${ut.remainingAfter}</span>` : `<span></span><span></span>`}
            </div>
            <div class="gs-bd-round">${i + 1}</div>
            <div class="gs-bd-side p2">
              ${bt ? `<span class="gs-bd-rem">${bt.remainingAfter}</span><span class="gs-bd-pts">${bt.scored}</span>` : `<span></span><span></span>`}
            </div>
          </div>
        `;
    }

    html += `</div>`;
    wrap.innerHTML = html;
}

function renderLigaEndgameView() {
    const matchObj = egUiState.matchObj;
    if (!matchObj) return;

    const allLegs = matchObj.legsDetail || [];
    const isSingleLeg = egUiState.selectedLeg !== "all" && Boolean(allLegs[egUiState.selectedLeg]);
    const activeLegs = isSingleLeg ? [allLegs[egUiState.selectedLeg]] : allLegs;

    document.getElementById("egLeftTitle").textContent = isSingleLeg
        ? `STATISTIKEN FÜR LEG ${Number(egUiState.selectedLeg) + 1}`
        : "STATISTIKEN FÜR ALLE LEGS";

    const p1Name = activeLigaSession.humanName;
    const p2Name = matchObj.opponent.name;
    const p1 = aggregateEgPlayer(activeLegs, "user");
    const p2 = aggregateEgPlayer(activeLegs, "bot");

    document.getElementById("egPlayersHead").innerHTML = `
      <div class="gs-p-badge p1">${p1Name}</div>
      <div class="gs-m-label">VS</div>
      <div class="gs-p-badge p2">${p2Name}</div>
    `;

    const rows = [
        { label: "Legs gewonnen", v1: p1.legsWon, v2: p2.legsWon },
        { label: "Schnitt", v1: p1.avg, v2: p2.avg },
        { label: "Erster-9-AVG", v1: p1.first9Avg, v2: p2.first9Avg },
        { label: "Checkout", v1: p1.checkoutPct, v2: p2.checkoutPct },
        { label: "Checkout-Rate", v1: p1.checkoutRateStr, v2: p2.checkoutRateStr },
        { label: "Höchstes Finish", v1: p1.highestFinish, v2: p2.highestFinish },
        { label: "Würfe", v1: p1.darts, v2: p2.darts },
        { label: "Bestes Leg", v1: p1.bestLegDarts ?? "-", v2: p2.bestLegDarts ?? "-" },
        { label: "60+", v1: p1.count60Plus, v2: p2.count60Plus },
        { label: "80+", v1: p1.count80Plus, v2: p2.count80Plus },
        { label: "100+", v1: p1.count100Plus, v2: p2.count100Plus },
        { label: "140+", v1: p1.count140Plus, v2: p2.count140Plus },
        { label: "180", v1: p1.count180, v2: p2.count180 }
    ];

    document.getElementById("egMetricsTable").innerHTML = rows.map(r => `
      <div class="gs-metric-row">
        <div class="gs-m-val p1">${r.v1}</div>
        <div class="gs-m-label">${r.label}</div>
        <div class="gs-m-val p2">${r.v2}</div>
      </div>
    `).join("");

    renderEgLegBreakdown(isSingleLeg ? activeLegs[0] : null);

    if (egUiState.rightTab === "throws") {
        renderEgThrowsTab(p1Name, p2Name, p1, p2);
    } else if (egUiState.rightTab === "scoring") {
        renderEgScoringTab(p1Name, p2Name, p1, p2);
    } else {
        renderEgProgressionTab(p1Name, p2Name, allLegs, activeLegs);
    }
}

function renderEgThrowsTab(p1Name, p2Name, p1, p2) {
    document.getElementById("egBoardsGrid").innerHTML = `
      <div class="gs-board-col">
        <div class="gs-board-player-title p1">${p1Name}</div>
        <canvas id="egBoardCanvas1" class="gs-board-canvas"></canvas>
      </div>
      <div class="gs-board-col">
        <div class="gs-board-player-title p2">${p2Name}</div>
        <canvas id="egBoardCanvas2" class="gs-board-canvas"></canvas>
      </div>
    `;

    drawEgDartboard("egBoardCanvas1", p1.throws, egUiState.boardMode, "#e0a82e");
    drawEgDartboard("egBoardCanvas2", p2.throws, egUiState.boardMode, "#60a5fa");

    const modeLabel = egUiState.boardMode === "heatmap" ? "Wärmekarte" : "Einzelne Trefferpunkte";
    document.getElementById("egBoardNote").textContent =
        `${p1.throws.length} erfasste Wurf-Koordinaten (${modeLabel})`;
}

function drawEgDartboard(canvasId, throwsArr, mode, pointColor) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const size = Math.max(200, Math.round(rect.width || 340));
    canvas.width = size * dpr;
    canvas.height = size * dpr;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2, cy = size / 2;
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

        const midAng = ((i * 18 - 90) * Math.PI) / 180;
        ctx.fillStyle = "#a89f8e";
        ctx.font = "700 12px 'Chakra Petch', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(DARTBOARD_ORDER[i]), cx + Math.cos(midAng) * numberRingR, cy + Math.sin(midAng) * numberRingR);
    }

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

function renderEgScoringTab(p1Name, p2Name, p1, p2) {
    const categories = [
        { label: "60+", v1: p1.count60Plus, v2: p2.count60Plus },
        { label: "80+", v1: p1.count80Plus, v2: p2.count80Plus },
        { label: "100+", v1: p1.count100Plus, v2: p2.count100Plus },
        { label: "140+", v1: p1.count140Plus, v2: p2.count140Plus },
        { label: "180", v1: p1.count180, v2: p2.count180 }
    ];
    const maxVal = Math.max(1, ...categories.map(c => Math.max(c.v1, c.v2)));

    document.getElementById("egScoringContent").innerHTML = categories.map(cat => {
        const w1 = Math.round((cat.v1 / maxVal) * 100);
        const w2 = Math.round((cat.v2 / maxVal) * 100);
        return `
          <div class="gs-score-bar-item">
            <div class="gs-score-bar-head">
              <span>${p1Name}: ${cat.v1}</span>
              <span>${cat.label}</span>
              <span>${p2Name}: ${cat.v2}</span>
            </div>
            <div class="gs-score-track-dual">
              <div class="gs-score-fill p1" style="width:${w1}%"></div>
              <div class="gs-score-fill p2" style="width:${w2}%"></div>
            </div>
          </div>
        `;
    }).join("");
}

function renderEgProgressionTab(p1Name, p2Name, allLegs, activeLegs) {
    const canvas = document.getElementById("egProgressionCanvas");
    const navEl = document.getElementById("egProgNav");
    const allTitleEl = document.getElementById("egProgressionAllTitle");
    const titleEl = document.getElementById("egProgressionTitle");
    const legendEl = document.getElementById("egProgLegend");
    if (!canvas) return;

    const isSingleLeg = egUiState.selectedLeg !== "all" && activeLegs.length === 1;
    if (isSingleLeg) {
        const legIdx = Number(egUiState.selectedLeg);
        navEl.style.display = "flex";
        allTitleEl.style.display = "none";
        titleEl.textContent = `Leg ${legIdx + 1}`;
        document.getElementById("egPrevLegBtn").disabled = legIdx <= 0;
        document.getElementById("egNextLegBtn").disabled = legIdx >= allLegs.length - 1;
    } else {
        navEl.style.display = "none";
        allTitleEl.style.display = "block";
        allTitleEl.textContent = "3-DART-AVERAGE PRO LEG IM MATCH";
    }

    legendEl.innerHTML = `
      <span><i class="gs-leg-dot" style="background:#4cd987;"></i>${p1Name}</span>
      <span><i class="gs-leg-dot" style="background:#ff7b7b;"></i>${p2Name}</span>
    `;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width || 640);
    const height = 270;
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
        const pts1 = [{ darts: 0, rem: 501 }];
        (leg.user.turns || []).forEach(t => pts1.push({ darts: t.totalDarts, rem: t.remainingAfter }));
        const pts2 = [{ darts: 0, rem: 501 }];
        (leg.bot.turns || []).forEach(t => pts2.push({ darts: t.totalDarts, rem: t.remainingAfter }));

        const maxDarts = Math.max(3, ...pts1.map(p => p.darts), ...pts2.map(p => p.darts));
        const yMax = 501;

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

        function drawSeries(arr, color) {
            if (!arr.length) return;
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
        }
        drawSeries(pts1, "#4cd987");
        drawSeries(pts2, "#ff7b7b");
        return;
    }

    const s1 = activeLegs.map(l => (l.user.darts > 0 ? Number(((l.user.points / l.user.darts) * 3).toFixed(1)) : 0));
    const s2 = activeLegs.map(l => (l.bot.darts > 0 ? Number(((l.bot.points / l.bot.darts) * 3).toFixed(1)) : 0));
    const labels = activeLegs.map((l, idx) => `Leg ${l.legNumber || idx + 1}`);
    const maxAvg = Math.max(60, ...s1, ...s2);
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
    const steps = Math.max(1, labels.length - 1);
    labels.forEach((lbl, idx) => {
        const x = labels.length === 1 ? padL + plotW / 2 : padL + (idx / steps) * plotW;
        ctx.fillStyle = "#a89f8e";
        ctx.fillText(lbl, x, padT + plotH + 8);
    });

    function drawAvgLine(vals, color) {
        if (!vals.length) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        vals.forEach((v, idx) => {
            const x = vals.length === 1 ? padL + plotW / 2 : padL + (idx / Math.max(1, labels.length - 1)) * plotW;
            const y = padT + plotH - (v / Math.max(1, yMax)) * plotH;
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();
    }
    drawAvgLine(s1, "#4cd987");
    drawAvgLine(s2, "#ff7b7b");
}

/* ---------- UI-UPDATE ---------- */
function formatDartPillText(d) {
    if (!d) return "-";
    if (d.bust) return `${d.rawName} (BUST)`;
    return `${d.rawName} (${d.points})`;
}

function updateMatchScoreboardUI() {
    if (!activeLigaSession) return;
    const m = activeLigaSession.matches[activeLigaSession.currentMatchIdx];

    document.getElementById("roundCounterInfo").textContent = `Leg ${state.legNumber} • Runde ${state.roundNumber}`;

    document.getElementById("panelUser").classList.toggle("active-turn", state.activePlayer === "user");
    document.getElementById("panelBot").classList.toggle("active-turn", state.activePlayer === "bot");

    document.getElementById("userStarterBadge").style.display = state.legStarter === "user" ? "inline-flex" : "none";
    document.getElementById("botStarterBadge").style.display = state.legStarter === "bot" ? "inline-flex" : "none";

    document.getElementById("userLegsBadge").textContent = `Legs: ${m.humanLegs}`;
    document.getElementById("botLegsBadge").textContent = `Legs: ${m.botLegs}`;

    document.getElementById("userScore").textContent = state.userRemaining;
    document.getElementById("botScore").textContent = state.botRemaining;

    document.getElementById("userCheckoutHint").textContent = CHECKOUT_GUIDE[state.userRemaining]
        ? `Finish: ${CHECKOUT_GUIDE[state.userRemaining]}` : "";
    document.getElementById("botCheckoutHint").textContent = CHECKOUT_GUIDE[state.botRemaining]
        ? `Finish: ${CHECKOUT_GUIDE[state.botRemaining]}` : "";

    const uMatchAvg = m.humanStats.darts > 0 ? ((m.humanStats.points / m.humanStats.darts) * 3).toFixed(1) : "0.0";
    const uLegAvg = state.userLegDarts > 0 ? ((state.userLegPoints / state.userLegDarts) * 3).toFixed(1) : "0.0";
    const bLegAvg = state.botLegDarts > 0 ? ((state.botLegPoints / state.botLegDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("userMatchAvg").textContent = uMatchAvg;
    document.getElementById("userLegAvg").textContent = uLegAvg;
    document.getElementById("userDarts").textContent = state.userLegDarts;
    document.getElementById("userLastTurn").textContent = state.userLastTurnText;

    document.getElementById("botMatchAvg").textContent = m.effectiveAvg.toFixed(1);
    document.getElementById("botLegAvg").textContent = bLegAvg;
    document.getElementById("botDarts").textContent = state.botLegDarts;
    document.getElementById("botLastTurn").textContent = state.botLastTurnText;

    for (let i = 0; i < 3; i++) {
        const el = document.getElementById(`botDart${i + 1}`);
        if (el) el.textContent = state.botLastDartsLabels[i] || "-";
    }

    const canEdit = state.phase === "playing" && state.activePlayer === "user" && !state.awaitingLegTakeout;
    for (let i = 0; i < 3; i++) {
        const box = document.getElementById(`throwBox${i + 1}`);
        const val = document.getElementById(`throw${i + 1}`);
        const d = state.currentTurnDarts[i];
        box.classList.toggle("editable", canEdit);
        val.textContent = d ? formatDartPillText(d) : "-";
    }

    const undoBtn = document.getElementById("undoLastDartBtn");
    if (undoBtn) undoBtn.disabled = !(undoStack.length > 0 && !state.awaitingLegTakeout);

    const nextBtn = document.getElementById("manualNextBtn");
    if (nextBtn) nextBtn.style.display = (state.phase === "playing" && !state.awaitingLegTakeout) ? "inline-flex" : "none";

    renderChalkboards();
}

function buildChalkHtml(rows) {
    let html = `
      <div class="cb-row">
        <div class="cb-cell"></div>
        <div class="cb-cell start-score">501</div>
        <div class="cb-cell dart-counter"></div>
      </div>
    `;
    rows.forEach((r, idx) => {
        const strike = idx < rows.length - 1 ? " struck" : "";
        const win = r.isFinish ? " finish-win" : "";
        html += `
          <div class="cb-row">
            <div class="cb-cell${strike}${win}">${r.pointsText}</div>
            <div class="cb-cell${strike}${win}">${r.scoreAfter}</div>
            <div class="cb-cell dart-counter">${r.dartsTotal}</div>
          </div>
        `;
    });
    return html;
}

function renderChalkboards() {
    const uCol = document.getElementById("chalkboardListUser");
    const bCol = document.getElementById("chalkboardListBot");
    if (uCol) uCol.innerHTML = buildChalkHtml(state.chalkUserRows);
    if (bCol) bCol.innerHTML = buildChalkHtml(state.chalkBotRows);
    requestAnimationFrame(() => {
        if (uCol) uCol.scrollTop = uCol.scrollHeight;
        if (bCol) bCol.scrollTop = bCol.scrollHeight;
    });
}

window.addEventListener("resize", () => {
    if (state.phase === "finished" && egUiState.matchObj) {
        renderLigaEndgameView();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    mountCallerInLiga("callerMount");

    const savedName = localStorage.getItem(LIGA_PROFILE_KEY);
    if (savedName) {
        ligaSetup.humanName = savedName;
        document.getElementById("ligaHumanNameInput").value = savedName;
    }

    const savedSessionRaw = localStorage.getItem(LIGA_SESSION_KEY);
    if (savedSessionRaw) {
        try {
            const parsed = JSON.parse(savedSessionRaw);
            if (parsed && parsed.teamName) {
                document.getElementById("resumeLigaBanner").style.display = "flex";
                document.getElementById("resumeLigaText").textContent =
                    `${parsed.teamName} (${parsed.mode === "team4" ? "4er-Team" : "Einzel"})`;
            }
        } catch (e) {}
    }
});
/* ---------- ADEdart + Caller Reihenfolge-Wrapper (Liga-Turnier) ---------- */
(() => {
    if (window.__ADLigaEdartWrapped) return;
    window.__ADLigaEdartWrapped = true;

    const fxEnabled = () => {
        const fx = window.ADEdart;
        return Boolean(fx && (typeof fx.isEnabled === "function" ? fx.isEnabled() : fx.mode === "on"));
    };

    const playFx = (label) => {
        const fx = window.ADEdart;
        if (!fx || !label || !fxEnabled()) return Promise.resolve(false);
        const fn = typeof fx.playDart === "function" ? fx.playDart.bind(fx) : fx.play.bind(fx);
        return Promise.resolve(fn(label)).catch(() => false);
    };

    let queue = Promise.resolve();
    let legEndedThisTurn = false;
    let isReplayingCorrection = false;

    const runAfterFx = (label, fn) => {
        queue = queue
            .then(() => playFx(label))
            .then(() => { if (fn) fn(); })
            .catch(() => { if (fn) fn(); });
    };

    const origStartSession = startLigaSession;
    startLigaSession = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origStartSession.apply(this, args);
    };

    const origStartMatch = startNextLigaMatch;
    startNextLigaMatch = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origStartMatch.apply(this, args);
    };

    const origUserDart = processLigaUserDart;
    processLigaUserDart = function (dart, skipSnapshot = false) {
        const countBefore = state.currentTurnDarts.length;
        const wasBustedBefore = state.turnBusted;
        const parsed = parseDartData(dart);

        const res = origUserDart.call(this, dart, skipSnapshot);

        const added = state.currentTurnDarts.length > countBefore || (!wasBustedBefore && state.turnBusted);
        if (added && !skipSnapshot && !isReplayingCorrection) {
            queue = queue.then(() => playFx(parsed.rawName));
        }
        return res;
    };

    const origApplyCorr = applyLigaDartCorrection;
    if (typeof origApplyCorr === "function") {
        applyLigaDartCorrection = function (...args) {
            isReplayingCorrection = true;
            try {
                return origApplyCorr.apply(this, args);
            } finally {
                isReplayingCorrection = false;
            }
        };
    }

    const origLegWon = handleLigaLegWon;
    handleLigaLegWon = function (winner, ...rest) {
        legEndedThisTurn = true;
        const res = origLegWon.call(this, winner, ...rest);
        queueMicrotask(() => { legEndedThisTurn = false; });
        return res;
    };

    const origManualNext = confirmManualTurnAdvance;
    confirmManualTurnAdvance = function (...args) {
        const res = origManualNext.apply(this, args);
        if (!legEndedThisTurn) {
            runAfterFx(null, () => {});
        }
        return res;
    };
})();
