"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

const LT_SESSION_KEY = "activeLocalTournamentV1";
const LT_ROSTER_KEY = "localTournamentSavedRosterV1";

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

const ltSetup = {
    startScore: 501,
    seeding: "random",
    format: "grandslam", // grandslam | grandslam_b | single_ko | double_ko | round_robin
    groupCount: "auto",
    thirdPlace: true,
    players: []
};

let activeTournament = null;
let currentHubTab = "groups";
let undoStack = [];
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

    activePlayer: "p1", // "p1" | "p2"
    legStarter: "p1",
    legNumber: 1,
    roundNumber: 1,

    p1Remaining: 501,
    p2Remaining: 501,
    turnStartRemaining: 501,
    currentTurnDarts: [],
    turnBusted: false,

    chalkP1Rows: [],
    chalkP2Rows: [],

    p1LegPoints: 0,
    p1LegDarts: 0,
    p1LastTurnText: "-",

    p2LegPoints: 0,
    p2LegDarts: 0,
    p2LastTurnText: "-"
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

    if (state.phase !== "playing") {
        updateBoardBadge(status, false);
        return;
    }

    if (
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
                processMatchDart(dart);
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
                advanceToOtherPlayerTurn();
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

function mountCallerInLocalTournament(containerId = "callerMount") {
    const engine = getCallerEngine();
    const mount = document.getElementById(containerId);
    if (!engine || !mount) return null;
    if (typeof engine.mountUI === "function") engine.mountUI(mount);
    if (typeof engine.syncUI === "function") engine.syncUI();
    return engine;
}

/* ---------- SETUP & TEILNEHMER ---------- */
function resetToSetupView() {
    state.phase = "setup";
    document.getElementById("ltHubView").style.display = "none";
    document.getElementById("ltLiveMatchView").style.display = "none";
    document.getElementById("ltEndgameView").style.display = "none";
    document.getElementById("ltSetupView").style.display = "block";
    validateSetupState();
}

function selectStartScore(score, btnEl) {
    ltSetup.startScore = score;
    document.querySelectorAll("#ltStartScorePills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
}

function selectSeeding(seed, btnEl) {
    ltSetup.seeding = seed;
    document.querySelectorAll("#ltSeedPills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
}

function selectFormat(fmt, btnEl) {
    ltSetup.format = fmt;
    document.querySelectorAll("#ltFormatGrid .format-card").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");

    const maxP = fmt === "double_ko" ? 16 : 32;
    document.getElementById("maxPlayersLabel").textContent = String(maxP);
    if (ltSetup.players.length > maxP) {
        ltSetup.players = ltSetup.players.slice(0, maxP);
        renderParticipantsGrid();
    }

    const hasGroups = fmt === "grandslam" || fmt === "grandslam_b";
    const isRr = fmt === "round_robin";
    document.getElementById("ltGroupConfigBox").style.display = hasGroups ? "block" : "none";
    document.getElementById("ltThirdPlaceBox").style.display = (fmt === "grandslam" || fmt === "single_ko") ? "block" : "none";

    document.getElementById("distGroupWrap").style.display = (hasGroups || isRr) ? "flex" : "none";
    document.getElementById("distKoWrap").style.display = !isRr ? "flex" : "none";
    document.getElementById("distSemiWrap").style.display = !isRr ? "flex" : "none";
    document.getElementById("distFinalWrap").style.display = !isRr ? "flex" : "none";

    validateSetupState();
}

function selectGroupCount(cnt, btnEl) {
    ltSetup.groupCount = cnt;
    document.querySelectorAll("#ltGroupCountPills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    validateSetupState();
}

function selectThirdPlace(val, btnEl) {
    ltSetup.thirdPlace = val;
    document.querySelectorAll("#ltThirdPlacePills .pill-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
}

function getSavedRoster() {
    try {
        return JSON.parse(localStorage.getItem(LT_ROSTER_KEY) || "[]");
    } catch (e) {
        return [];
    }
}

function saveNameToRoster(name) {
    const clean = name.trim();
    if (!clean) return;
    const list = getSavedRoster();
    if (!list.some(n => n.toLowerCase() === clean.toLowerCase())) {
        list.unshift(clean);
        localStorage.setItem(LT_ROSTER_KEY, JSON.stringify(list.slice(0, 40)));
    }
    renderSavedRosterChips();
}

function renderSavedRosterChips() {
    const roster = getSavedRoster();
    const wrap = document.getElementById("savedRosterWrap");
    const box = document.getElementById("savedRosterChips");
    if (!roster.length) {
        wrap.style.display = "none";
        return;
    }
    wrap.style.display = "block";
    box.innerHTML = roster.map(n =>
        `<button type="button" class="roster-chip" onclick="addPlayerName('${n.replace(/'/g, "\\'")}')">+ ${n}</button>`
    ).join("");
}

function addPlayerFromInput() {
    const input = document.getElementById("newPlayerNameInput");
    const name = (input.value || "").trim();
    if (!name) return;
    addPlayerName(name);
    saveNameToRoster(name);
    input.value = "";
    input.focus();
}

function addPlayerName(name) {
    const maxP = ltSetup.format === "double_ko" ? 16 : 32;
    if (ltSetup.players.length >= maxP) {
        alert(`Maximal ${maxP} Spieler in diesem Modus möglich.`);
        return;
    }
    const clean = name.trim();
    if (!clean) return;
    if (ltSetup.players.some(p => p.name.toLowerCase() === clean.toLowerCase())) {
        alert("Dieser Spielername ist bereits auf der Liste.");
        return;
    }
    ltSetup.players.push({
        id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: clean
    });
    renderParticipantsGrid();
    validateSetupState();
}

function addDemoPlayers(count) {
    const sampleNames = [
        "Markus", "Stefan", "Tobias", "Daniel", "Christian", "Michael", "Andreas", "Patrick",
        "Sebastian", "Matthias", "Florian", "Lukas", "Kevin", "Dennis", "Alexander", "Jan"
    ];
    for (let i = 0; i < sampleNames.length && ltSetup.players.length < count; i++) {
        if (!ltSetup.players.some(p => p.name === sampleNames[i])) {
            ltSetup.players.push({
                id: `p_${Date.now()}_${i}`,
                name: sampleNames[i]
            });
        }
    }
    renderParticipantsGrid();
    validateSetupState();
}

function clearAllPlayers() {
    ltSetup.players = [];
    renderParticipantsGrid();
    validateSetupState();
}

function movePlayer(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= ltSetup.players.length) return;
    const tmp = ltSetup.players[idx];
    ltSetup.players[idx] = ltSetup.players[target];
    ltSetup.players[target] = tmp;
    renderParticipantsGrid();
}

function removePlayer(idx) {
    ltSetup.players.splice(idx, 1);
    renderParticipantsGrid();
    validateSetupState();
}

function renderParticipantsGrid() {
    const grid = document.getElementById("participantsGrid");
    grid.innerHTML = ltSetup.players.map((p, idx) => `
      <div class="participant-pill">
        <div><span class="participant-seed">#${idx + 1}</span>${p.name}</div>
        <div class="participant-actions">
          <button type="button" class="mini-icon-btn" title="Nach oben" onclick="movePlayer(${idx}, -1)">↑</button>
          <button type="button" class="mini-icon-btn" title="Nach unten" onclick="movePlayer(${idx}, 1)">↓</button>
          <button type="button" class="mini-icon-btn del" title="Entfernen" onclick="removePlayer(${idx})">✕</button>
        </div>
      </div>
    `).join("");
}

function resolveGroupCount(playerCount) {
    if (ltSetup.groupCount !== "auto") return Number(ltSetup.groupCount);
    if (playerCount <= 7) return 2;
    if (playerCount <= 15) return 4;
    return 8;
}

function validateSetupState() {
    const n = ltSetup.players.length;
    const maxP = ltSetup.format === "double_ko" ? 16 : 32;
    document.getElementById("playerCountBadge").textContent = `${n} / ${maxP} Spieler`;

    const hintEl = document.getElementById("setupValidationHint");
    const btn = document.getElementById("startTournamentBtn");

    let minReq = 2;
    if (ltSetup.format === "double_ko" || ltSetup.format === "round_robin") minReq = 3;
    if (ltSetup.format === "grandslam") minReq = Math.max(4, resolveGroupCount(n) * 2);
    if (ltSetup.format === "grandslam_b") minReq = Math.max(6, resolveGroupCount(n) * 3);

    if (n < minReq) {
        hintEl.textContent = `Noch mindestens ${minReq - n} Spieler hinzufügen (Minimum für diesen Modus: ${minReq}).`;
        btn.disabled = true;
        return;
    }

    if (ltSetup.format === "grandslam" || ltSetup.format === "grandslam_b") {
        const gCount = resolveGroupCount(n);
        hintEl.textContent = `✓ Bereit: ${n} Spieler in ${gCount} Gruppen (Top 2 pro Gruppe im A-Pokal${ltSetup.format === "grandslam_b" ? ", Rest im B-Pokal" : ""}).`;
    } else if (ltSetup.format === "single_ko") {
        const size = nextPowerOf2(n);
        const byes = size - n;
        hintEl.textContent = `✓ Bereit: ${size}er Single-K.O.-Baum (${byes > 0 ? `${byes} Freilose in Runde 1` : "volles Feld"}).`;
    } else if (ltSetup.format === "double_ko") {
        const size = nextPowerOf2(n);
        hintEl.textContent = `✓ Bereit: ${size}er Doppel-K.O. (Winner- & Loser-Bracket).`;
    } else {
        const totalGames = (n * (n - 1)) / 2;
        hintEl.textContent = `✓ Bereit: Jeder gegen Jeden (${totalGames} Spiele insgesamt).`;
    }

    btn.disabled = false;
}

/* ---------- TURNIER-GENERATOR ---------- */
function nextPowerOf2(n) {
    let p = 2;
    while (p < n) p *= 2;
    return p;
}

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function createMatchObject(opts) {
    return {
        id: opts.id,
        stage: opts.stage,         // "group" | "rr" | "ko_a" | "ko_b" | "wb" | "lb" | "gf"
        roundIndex: opts.roundIndex || 0,
        roundName: opts.roundName || "",
        groupIndex: opts.groupIndex ?? null,
        targetLegs: opts.targetLegs || 2,
        p1Id: opts.p1Id || null,
        p2Id: opts.p2Id || null,
        p1Source: opts.p1Source || null,
        p2Source: opts.p2Source || null,
        p1Legs: 0,
        p2Legs: 0,
        winnerId: null,
        loserId: null,
        isBye: false,
        legsDetail: [],
        startedAt: null,
        durationFormatted: "-"
    };
}

function getRoundTitle(roundSize, isThirdPlace = false) {
    if (isThirdPlace) return "Spiel um Platz 3";
    if (roundSize === 2) return "Finale";
    if (roundSize === 4) return "Halbfinale";
    if (roundSize === 8) return "Viertelfinale";
    if (roundSize === 16) return "Achtelfinale";
    return "1. Runde (Top 32)";
}

function getTargetLegsForRoundSize(roundSize, dist) {
    if (roundSize === 2) return dist.final;
    if (roundSize === 4) return dist.semi;
    return dist.ko;
}

function buildSingleKoMatches(stageKey, prefix, entrants, dist, includeThirdPlace) {
    const n = entrants.length;
    const size = nextPowerOf2(Math.max(2, n));
    const matches = [];
    const roundsCount = Math.log2(size);

    function seedOrder(sz) {
        let ord = [1, 2];
        while (ord.length < sz) {
            const next = [];
            const sum = ord.length * 2 + 1;
            ord.forEach(s => {
                next.push(s);
                next.push(sum - s);
            });
            ord = next;
        }
        return ord;
    }

    const slots = seedOrder(size).map(seedNum => entrants[seedNum - 1] || null);

    const r1Count = size / 2;
    const r1Ids = [];
    for (let i = 0; i < r1Count; i++) {
        const e1 = slots[i * 2];
        const e2 = slots[i * 2 + 1];
        const id = `${prefix}_r0_m${i}`;
        r1Ids.push(id);
        matches.push(createMatchObject({
            id,
            stage: stageKey,
            roundIndex: 0,
            roundName: getRoundTitle(size),
            targetLegs: getTargetLegsForRoundSize(size, dist),
            p1Id: e1?.id || null,
            p2Id: e2?.id || null,
            p1Source: e1?.source || null,
            p2Source: e2?.source || null
        }));
    }

    let prevIds = r1Ids;
    for (let r = 1; r < roundsCount; r++) {
        const roundSize = size / Math.pow(2, r);
        const mCount = roundSize / 2;
        const curIds = [];
        for (let i = 0; i < mCount; i++) {
            const id = `${prefix}_r${r}_m${i}`;
            curIds.push(id);
            matches.push(createMatchObject({
                id,
                stage: stageKey,
                roundIndex: r,
                roundName: getRoundTitle(roundSize),
                targetLegs: getTargetLegsForRoundSize(roundSize, dist),
                p1Source: { type: "winner", matchId: prevIds[i * 2] },
                p2Source: { type: "winner", matchId: prevIds[i * 2 + 1] }
            }));
        }

        if (roundSize === 2 && includeThirdPlace && prevIds.length === 2) {
            matches.push(createMatchObject({
                id: `${prefix}_third`,
                stage: stageKey,
                roundIndex: r,
                roundName: "Spiel um Platz 3",
                targetLegs: dist.semi,
                p1Source: { type: "loser", matchId: prevIds[0] },
                p2Source: { type: "loser", matchId: prevIds[1] }
            }));
        }

        prevIds = curIds;
    }

    return matches;
}

function buildDoubleKoMatches(entrants, dist) {
    const size = nextPowerOf2(Math.max(4, entrants.length));
    const matches = [];
    const wbRounds = Math.log2(size);

    const wbRoundIds = [];
    const r0Count = size / 2;
    const r0Ids = [];
    for (let i = 0; i < r0Count; i++) {
        const e1 = entrants[i * 2] || null;
        const e2 = entrants[i * 2 + 1] || null;
        const id = `wb_r0_m${i}`;
        r0Ids.push(id);
        matches.push(createMatchObject({
            id,
            stage: "wb",
            roundIndex: 0,
            roundName: "WB Runde 1",
            targetLegs: dist.ko,
            p1Id: e1?.id || null,
            p2Id: e2?.id || null
        }));
    }
    wbRoundIds.push(r0Ids);

    for (let r = 1; r < wbRounds; r++) {
        const prev = wbRoundIds[r - 1];
        const cnt = prev.length / 2;
        const ids = [];
        for (let i = 0; i < cnt; i++) {
            const id = `wb_r${r}_m${i}`;
            ids.push(id);
            matches.push(createMatchObject({
                id,
                stage: "wb",
                roundIndex: r,
                roundName: cnt === 1 ? "WB Finale" : `WB Runde ${r + 1}`,
                targetLegs: cnt === 1 ? dist.semi : dist.ko,
                p1Source: { type: "winner", matchId: prev[i * 2] },
                p2Source: { type: "winner", matchId: prev[i * 2 + 1] }
            }));
        }
        wbRoundIds.push(ids);
    }

    let lbPrevIds = [];
    let lbRoundIdx = 0;

    const wbR0 = wbRoundIds[0];
    const lb0Ids = [];
    for (let i = 0; i < wbR0.length / 2; i++) {
        const id = `lb_r${lbRoundIdx}_m${i}`;
        lb0Ids.push(id);
        matches.push(createMatchObject({
            id,
            stage: "lb",
            roundIndex: lbRoundIdx,
            roundName: `LB Runde ${lbRoundIdx + 1}`,
            targetLegs: dist.ko,
            p1Source: { type: "loser", matchId: wbR0[i * 2] },
            p2Source: { type: "loser", matchId: wbR0[i * 2 + 1] }
        }));
    }
    lbPrevIds = lb0Ids;
    lbRoundIdx++;

    for (let w = 1; w < wbRounds; w++) {
        const wbDropIds = wbRoundIds[w];
        const dropIds = [];
        for (let i = 0; i < lbPrevIds.length; i++) {
            const id = `lb_r${lbRoundIdx}_m${i}`;
            dropIds.push(id);
            matches.push(createMatchObject({
                id,
                stage: "lb",
                roundIndex: lbRoundIdx,
                roundName: lbPrevIds.length === 1 ? "LB Finale" : `LB Runde ${lbRoundIdx + 1}`,
                targetLegs: lbPrevIds.length === 1 ? dist.semi : dist.ko,
                p1Source: { type: "winner", matchId: lbPrevIds[i] },
                p2Source: { type: "loser", matchId: wbDropIds[wbDropIds.length - 1 - i] }
            }));
        }
        lbPrevIds = dropIds;
        lbRoundIdx++;

        if (lbPrevIds.length > 1) {
            const halfIds = [];
            for (let i = 0; i < lbPrevIds.length / 2; i++) {
                const id = `lb_r${lbRoundIdx}_m${i}`;
                halfIds.push(id);
                matches.push(createMatchObject({
                    id,
                    stage: "lb",
                    roundIndex: lbRoundIdx,
                    roundName: `LB Runde ${lbRoundIdx + 1}`,
                    targetLegs: dist.ko,
                    p1Source: { type: "winner", matchId: lbPrevIds[i * 2] },
                    p2Source: { type: "winner", matchId: lbPrevIds[i * 2 + 1] }
                }));
            }
            lbPrevIds = halfIds;
            lbRoundIdx++;
        }
    }

    const wbFinalId = wbRoundIds[wbRoundIds.length - 1][0];
    const lbFinalId = lbPrevIds[0];
    matches.push(createMatchObject({
        id: "gf_final",
        stage: "gf",
        roundIndex: 0,
        roundName: "Grand Final",
        targetLegs: dist.final,
        p1Source: { type: "winner", matchId: wbFinalId },
        p2Source: { type: "winner", matchId: lbFinalId }
    }));

    return matches;
}

function createAndStartTournament() {
    callCaller("unlock");

    const orderedPlayers = ltSetup.seeding === "random"
        ? shuffleArray(ltSetup.players)
        : [...ltSetup.players];

    const dist = {
        group: Number(document.getElementById("distGroupLegs").value || 2),
        ko: Number(document.getElementById("distKoLegs").value || 2),
        semi: Number(document.getElementById("distSemiLegs").value || 3),
        final: Number(document.getElementById("distFinalLegs").value || 4)
    };

    const title = (document.getElementById("ltTitleInput").value || "").trim() || "Lokales Turnier";
    const fmt = ltSetup.format;

    const groups = [];
    let matches = [];

    if (fmt === "round_robin") {
        groups.push({
            index: 0,
            name: "Liga-Tabelle",
            playerIds: orderedPlayers.map(p => p.id)
        });
        let mIdx = 0;
        for (let i = 0; i < orderedPlayers.length; i++) {
            for (let j = i + 1; j < orderedPlayers.length; j++) {
                matches.push(createMatchObject({
                    id: `rr_m${mIdx++}`,
                    stage: "rr",
                    roundIndex: 0,
                    roundName: "Liga-Spieltag",
                    groupIndex: 0,
                    targetLegs: dist.group,
                    p1Id: orderedPlayers[i].id,
                    p2Id: orderedPlayers[j].id
                }));
            }
        }
    } else if (fmt === "single_ko") {
        const entrants = orderedPlayers.map(p => ({ id: p.id }));
        matches = buildSingleKoMatches("ko_a", "koa", entrants, dist, ltSetup.thirdPlace);
    } else if (fmt === "double_ko") {
        const entrants = orderedPlayers.map(p => ({ id: p.id }));
        matches = buildDoubleKoMatches(entrants, dist);
    } else if (fmt === "grandslam" || fmt === "grandslam_b") {
        const gCount = resolveGroupCount(orderedPlayers.length);
        const letters = ["A", "B", "C", "D", "E", "F", "G", "H"];
        for (let g = 0; g < gCount; g++) {
            groups.push({ index: g, name: `Gruppe ${letters[g]}`, playerIds: [] });
        }
        orderedPlayers.forEach((p, idx) => {
            const cycle = Math.floor(idx / gCount);
            const rem = idx % gCount;
            const gIdx = cycle % 2 === 0 ? rem : (gCount - 1 - rem);
            groups[gIdx].playerIds.push(p.id);
        });

        let gmIdx = 0;
        groups.forEach(grp => {
            for (let i = 0; i < grp.playerIds.length; i++) {
                for (let j = i + 1; j < grp.playerIds.length; j++) {
                    matches.push(createMatchObject({
                        id: `grp_${grp.index}_m${gmIdx++}`,
                        stage: "group",
                        roundIndex: 0,
                        roundName: grp.name,
                        groupIndex: grp.index,
                        targetLegs: dist.group,
                        p1Id: grp.playerIds[i],
                        p2Id: grp.playerIds[j]
                    }));
                }
            }
        });

        const aEntrants = [];
        for (let g = 0; g < gCount; g += 2) {
            if (g + 1 < gCount) {
                aEntrants.push({ source: { type: "group", groupIndex: g, rank: 1 } });
                aEntrants.push({ source: { type: "group", groupIndex: g + 1, rank: 2 } });
                aEntrants.push({ source: { type: "group", groupIndex: g + 1, rank: 1 } });
                aEntrants.push({ source: { type: "group", groupIndex: g, rank: 2 } });
            } else {
                aEntrants.push({ source: { type: "group", groupIndex: g, rank: 1 } });
                aEntrants.push({ source: { type: "group", groupIndex: g, rank: 2 } });
            }
        }
        matches.push(...buildSingleKoMatches("ko_a", "koa", aEntrants, dist, fmt === "grandslam" && ltSetup.thirdPlace));

        if (fmt === "grandslam_b") {
            const bEntrants = [];
            groups.forEach(grp => {
                if (grp.playerIds.length >= 3) bEntrants.push({ source: { type: "group", groupIndex: grp.index, rank: 3 } });
                if (grp.playerIds.length >= 4) bEntrants.push({ source: { type: "group", groupIndex: grp.index, rank: 4 } });
            });
            if (bEntrants.length >= 2) {
                matches.push(...buildSingleKoMatches("ko_b", "kob", bEntrants, dist, false));
            }
        }
    }

    activeTournament = {
        id: Date.now(),
        title,
        startScore: ltSetup.startScore,
        format: fmt,
        players: orderedPlayers,
        groups,
        matches,
        activeMatchId: null
    };

    propagateTournamentProgress();
    saveTournament();

    currentHubTab = groups.length > 0 ? "groups" : "bracket";
    openTournamentHub();
}

function saveTournament() {
    if (!activeTournament) return;
    localStorage.setItem(LT_SESSION_KEY, JSON.stringify(activeTournament));
}

function resumeSavedTournament() {
    const raw = localStorage.getItem(LT_SESSION_KEY);
    if (!raw) return;
    try {
        activeTournament = JSON.parse(raw);
        propagateTournamentProgress();
        currentHubTab = activeTournament.groups.length > 0 ? "groups" : "bracket";
        openTournamentHub();
    } catch (e) {}
}

function discardSavedTournament() {
    localStorage.removeItem(LT_SESSION_KEY);
    document.getElementById("resumeLtBanner").style.display = "none";
}

function abortTournament() {
    if (!confirm("Aktuelles Turnier wirklich beenden und verwerfen?")) return;
    state.phase = "setup";
    localStorage.removeItem(LT_SESSION_KEY);
    activeTournament = null;
    resetToSetupView();
}

/* ---------- TABELLEN & TURNIERBAUM-FORTSCHRITT ---------- */
function getPlayerName(id) {
    if (!id || !activeTournament) return "TBD";
    return activeTournament.players.find(p => p.id === id)?.name || "TBD";
}

function computeGroupStandings(groupObj) {
    const groupMatches = activeTournament.matches.filter(
        m => (m.stage === "group" || m.stage === "rr") && m.groupIndex === groupObj.index
    );

    const rows = groupObj.playerIds.map(pid => ({
        playerId: pid,
        name: getPlayerName(pid),
        played: 0,
        wins: 0,
        losses: 0,
        points: 0,
        legsFor: 0,
        legsAgainst: 0,
        legDiff: 0,
        darts: 0,
        scoredPoints: 0,
        avg: 0
    }));

    const map = new Map(rows.map(r => [r.playerId, r]));

    groupMatches.forEach(m => {
        if (!m.winnerId) return;
        const r1 = map.get(m.p1Id);
        const r2 = map.get(m.p2Id);
        if (!r1 || !r2) return;

        r1.played += 1;
        r2.played += 1;
        r1.legsFor += m.p1Legs;
        r1.legsAgainst += m.p2Legs;
        r2.legsFor += m.p2Legs;
        r2.legsAgainst += m.p1Legs;

        if (m.winnerId === m.p1Id) {
            r1.wins += 1;
            r1.points += 2;
            r2.losses += 1;
        } else {
            r2.wins += 1;
            r2.points += 2;
            r1.losses += 1;
        }

        (m.legsDetail || []).forEach(leg => {
            r1.darts += leg.p1?.darts || 0;
            r1.scoredPoints += leg.p1?.points || 0;
            r2.darts += leg.p2?.darts || 0;
            r2.scoredPoints += leg.p2?.points || 0;
        });
    });

    rows.forEach(r => {
        r.legDiff = r.legsFor - r.legsAgainst;
        r.avg = r.darts > 0 ? Number(((r.scoredPoints / r.darts) * 3).toFixed(1)) : 0;
    });

    rows.sort((a, b) => {
        if (b.points !== a.points) return b.points - a.points;
        if (b.legDiff !== a.legDiff) return b.legDiff - a.legDiff;
        if (b.legsFor !== a.legsFor) return b.legsFor - a.legsFor;
        return b.avg - a.avg;
    });

    return rows;
}

function resolveSourcePlayerId(src) {
    if (!src) return null;
    if (src.type === "winner" || src.type === "loser") {
        const ref = activeTournament.matches.find(m => m.id === src.matchId);
        if (!ref || !ref.winnerId) return null;
        return src.type === "winner" ? ref.winnerId : ref.loserId;
    }
    if (src.type === "group") {
        const grp = activeTournament.groups.find(g => g.index === src.groupIndex);
        if (!grp) return null;
        const grpMatches = activeTournament.matches.filter(m => m.stage === "group" && m.groupIndex === grp.index);
        if (grpMatches.some(m => !m.winnerId)) return null;
        const standings = computeGroupStandings(grp);
        return standings[src.rank - 1]?.playerId || null;
    }
    return null;
}

function formatSourceLabel(src) {
    if (!src) return "Freilos";
    if (src.type === "group") {
        const grp = activeTournament.groups.find(g => g.index === src.groupIndex);
        return `${src.rank}. ${grp ? grp.name : `Gr. ${src.groupIndex + 1}`}`;
    }
    if (src.type === "winner") return "Sieger HF/VF";
    if (src.type === "loser") return "Verlierer";
    return "TBD";
}

function propagateTournamentProgress() {
    if (!activeTournament) return;
    let changed = true;
    let guard = 0;

    while (changed && guard < 20) {
        changed = false;
        guard++;

        activeTournament.matches.forEach(m => {
            if (!m.p1Id && m.p1Source) {
                const resolved1 = resolveSourcePlayerId(m.p1Source);
                if (resolved1) {
                    m.p1Id = resolved1;
                    changed = true;
                }
            }
            if (!m.p2Id && m.p2Source) {
                const resolved2 = resolveSourcePlayerId(m.p2Source);
                if (resolved2) {
                    m.p2Id = resolved2;
                    changed = true;
                }
            }

            if (!m.winnerId) {
                const p1Empty = !m.p1Id && !m.p1Source;
                const p2Empty = !m.p2Id && !m.p2Source;

                if (m.p1Id && p2Empty) {
                    m.winnerId = m.p1Id;
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                } else if (m.p2Id && p1Empty) {
                    m.winnerId = m.p2Id;
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                } else if (p1Empty && p2Empty) {
                    m.winnerId = "__BYE__";
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                } else if (m.p1Id === "__BYE__" && m.p2Id && m.p2Id !== "__BYE__") {
                    m.winnerId = m.p2Id;
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                } else if (m.p2Id === "__BYE__" && m.p1Id && m.p1Id !== "__BYE__") {
                    m.winnerId = m.p1Id;
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                } else if (m.p1Id === "__BYE__" && m.p2Id === "__BYE__") {
                    m.winnerId = "__BYE__";
                    m.loserId = null;
                    m.isBye = true;
                    changed = true;
                }
            }
        });
    }
}

/* ---------- TURNIER-LEITSTAND RENDERN ---------- */
function openTournamentHub() {
    state.phase = "setup";
    document.getElementById("ltSetupView").style.display = "none";
    document.getElementById("ltLiveMatchView").style.display = "none";
    document.getElementById("ltEndgameView").style.display = "none";
    document.getElementById("ltHubView").style.display = "block";
    renderTournamentHub();
}

function switchHubTab(tabKey) {
    currentHubTab = tabKey;
    renderTournamentHub();
}

function renderTournamentHub() {
    if (!activeTournament) return;
    propagateTournamentProgress();

    const t = activeTournament;
    const formatLabels = {
        grandslam: "GRAND SLAM (GRUPPEN + K.O.)",
        grandslam_b: "GRUPPEN + A- & B-POKAL",
        single_ko: "SINGLE-K.O. BRACKET",
        double_ko: "DOPPEL-K.O. (WINNER & LOSER)",
        round_robin: "ROUND ROBIN (LIGA)"
    };

    document.getElementById("hubFormatBadge").textContent =
        `${formatLabels[t.format] || "TURNIER"} • ${t.startScore} DOUBLE OUT • ${t.players.length} SPIELER`;
    document.getElementById("hubTournamentTitle").textContent = t.title;

    const realMatches = t.matches.filter(m => !m.isBye);
    const doneCount = realMatches.filter(m => Boolean(m.winnerId)).length;
    document.getElementById("hubProgressPill").innerHTML = `
      <span>Gespielte Matches:</span>
      <strong style="color: var(--accent-green-bright); font-size: 22px;">${doneCount} / ${realMatches.length}</strong>
    `;

    const playableMatches = realMatches.filter(m => !m.winnerId && m.p1Id && m.p2Id);
    const nextMatch = playableMatches[0] || null;
    const nextBanner = document.getElementById("nextMatchBanner");
    const podiumBanner = document.getElementById("podiumBanner");

    if (nextMatch) {
        podiumBanner.style.display = "none";
        nextBanner.style.display = "flex";
        nextBanner.innerHTML = `
          <div>
            <div style="font-size: 13px; color: var(--accent-green-bright); font-weight: 700;">
              NÄCHSTE PAARUNG • ${nextMatch.roundName.toUpperCase()} (FIRST TO ${nextMatch.targetLegs} LEGS)
            </div>
            <div style="font-size: 24px; font-weight: 700; margin-top: 4px;">
              ${getPlayerName(nextMatch.p1Id)} vs. ${getPlayerName(nextMatch.p2Id)}
            </div>
          </div>
          <button type="button" class="start-btn" onclick="startTournamentMatch('${nextMatch.id}')">
            MATCH STARTEN
          </button>
        `;
    } else if (doneCount === realMatches.length && realMatches.length > 0) {
        nextBanner.style.display = "none";
        renderPodiumBanner(podiumBanner);
    } else {
        nextBanner.style.display = "none";
        podiumBanner.style.display = "none";
    }

    const tabs = [];
    if (t.groups.length > 0) {
        tabs.push({ key: "groups", label: t.format === "round_robin" ? "Liga-Tabelle" : "Gruppenphase" });
    }
    if (t.format !== "round_robin") {
        tabs.push({ key: "bracket", label: t.format === "double_ko" ? "Winner- & Loser-Baum" : "K.O.-Turnierbaum" });
    }
    tabs.push({ key: "matches", label: `Alle Spiele (${realMatches.length})` });

    if (!tabs.some(tb => tb.key === currentHubTab)) {
        currentHubTab = tabs[0].key;
    }

    document.getElementById("hubViewTabs").innerHTML = tabs.map(tb => `
      <button type="button" class="hub-tab-btn ${currentHubTab === tb.key ? "active" : ""}" onclick="switchHubTab('${tb.key}')">
        ${tb.label}
      </button>
    `).join("");

    document.getElementById("hubGroupsSection").style.display = currentHubTab === "groups" ? "block" : "none";
    document.getElementById("hubBracketSection").style.display = currentHubTab === "bracket" ? "block" : "none";
    document.getElementById("hubAllMatchesSection").style.display = currentHubTab === "matches" ? "block" : "none";

    if (currentHubTab === "groups") renderGroupsSection();
    if (currentHubTab === "bracket") renderBracketSection();
    if (currentHubTab === "matches") renderAllMatchesSection();
}

function renderPodiumBanner(el) {
    const t = activeTournament;
    let first = "-", second = "-", third = null;

    if (t.format === "round_robin") {
        const st = computeGroupStandings(t.groups[0]);
        first = st[0]?.name || "-";
        second = st[1]?.name || "-";
        third = st[2]?.name || null;
    } else if (t.format === "double_ko") {
        const gf = t.matches.find(m => m.id === "gf_final");
        if (gf) {
            first = getPlayerName(gf.winnerId);
            second = getPlayerName(gf.loserId);
        }
    } else {
        const koA = t.matches.filter(m => m.stage === "ko_a" && m.roundName === "Finale");
        const fin = koA[0];
        if (fin) {
            first = getPlayerName(fin.winnerId);
            second = getPlayerName(fin.loserId);
        }
        const thirdM = t.matches.find(m => m.id === "koa_third");
        if (thirdM && thirdM.winnerId) {
            third = getPlayerName(thirdM.winnerId);
        }
    }

    el.style.display = "block";
    el.innerHTML = `
      <div style="font-size: 13px; color: var(--accent-gold); font-weight: 700; letter-spacing: 2px;">TURNIER ABGESCHLOSSEN</div>
      <h3 style="font-family: 'Cinzel', serif; font-size: 28px; margin-top: 4px;">SIEGEREHRUNG</h3>
      <div class="podium-places">
        <div class="podium-box first"><div style="font-size: 13px; color: var(--accent-gold);">🥇 1. PLATZ</div><strong style="font-size: 22px;">${first}</strong></div>
        <div class="podium-box"><div style="font-size: 13px; color: var(--cream-dim);">🥈 2. PLATZ</div><strong style="font-size: 20px;">${second}</strong></div>
        ${third ? `<div class="podium-box"><div style="font-size: 13px; color: var(--cream-dim);">🥉 3. PLATZ</div><strong style="font-size: 20px;">${third}</strong></div>` : ""}
      </div>
    `;
}

function renderGroupsSection() {
    const t = activeTournament;
    document.getElementById("groupsTablesGrid").innerHTML = t.groups.map(grp => {
        const rows = computeGroupStandings(grp);
        return `
          <div class="group-table-card">
            <div class="gt-header">
              <span>${grp.name}</span>
              <span style="font-size: 12px; color: var(--cream-dim);">${t.format === "round_robin" ? "Liga" : "Top 2 → A-Pokal"}</span>
            </div>
            <table class="gt-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Spieler</th>
                  <th>Sp.</th>
                  <th>Legs</th>
                  <th>Diff</th>
                  <th>AVG</th>
                  <th>Pkt</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map((r, idx) => {
                    const rowCls = t.format === "round_robin"
                        ? (idx === 0 ? "gt-row-qual" : "")
                        : (idx < 2 ? "gt-row-qual" : (t.format === "grandslam_b" ? "gt-row-b" : ""));
                    const diffTxt = r.legDiff > 0 ? `+${r.legDiff}` : String(r.legDiff);
                    return `
                      <tr class="${rowCls}">
                        <td><strong>${idx + 1}</strong></td>
                        <td><strong>${r.name}</strong></td>
                        <td>${r.played}</td>
                        <td>${r.legsFor}:${r.legsAgainst}</td>
                        <td>${diffTxt}</td>
                        <td>${r.avg.toFixed(1)}</td>
                        <td><strong style="color: var(--accent-gold);">${r.points}</strong></td>
                      </tr>
                    `;
                }).join("")}
              </tbody>
            </table>
          </div>
        `;
    }).join("");

    const groupMatches = t.matches.filter(m => m.stage === "group" || m.stage === "rr");
    document.getElementById("groupMatchesList").innerHTML = groupMatches.map(renderMatchRowHtml).join("");
}

function renderBracketSection() {
    const t = activeTournament;
    let html = "";

    if (t.format === "double_ko") {
        html += renderBracketBlock("WINNER-BRACKET", t.matches.filter(m => m.stage === "wb"));
        html += renderBracketBlock("LOSER-BRACKET", t.matches.filter(m => m.stage === "lb"));
        html += renderBracketBlock("GRAND FINAL", t.matches.filter(m => m.stage === "gf"));
    } else {
        const koA = t.matches.filter(m => m.stage === "ko_a");
        html += renderBracketBlock(t.format === "grandslam_b" ? "A-POKAL (MEISTER-BAUM)" : "K.O.-TURNIERBAUM", koA);

        const koB = t.matches.filter(m => m.stage === "ko_b");
        if (koB.length > 0) {
            html += renderBracketBlock("B-POKAL (TROSTRUNDE)", koB);
        }
    }

    document.getElementById("bracketContainer").innerHTML = html;
}

function renderBracketBlock(title, stageMatches) {
    if (!stageMatches.length) return "";
    const maxR = Math.max(...stageMatches.map(m => m.roundIndex));
    let colsHtml = "";

    for (let r = 0; r <= maxR; r++) {
        const rMatches = stageMatches.filter(m => m.roundIndex === r);
        const headName = rMatches[0]?.roundName || `Runde ${r + 1}`;
        colsHtml += `
          <div class="bracket-round-col">
            <div class="bracket-round-head">${headName}</div>
            <div class="bracket-matches-col">
              ${rMatches.map(m => {
                  const p1Txt = m.p1Id && m.p1Id !== "__BYE__" ? getPlayerName(m.p1Id) : formatSourceLabel(m.p1Source);
                  const p2Txt = m.p2Id && m.p2Id !== "__BYE__" ? getPlayerName(m.p2Id) : formatSourceLabel(m.p2Source);
                  const isPlayable = !m.winnerId && !m.isBye && m.p1Id && m.p2Id;
                  const p1Win = m.winnerId && m.winnerId === m.p1Id;
                  const p2Win = m.winnerId && m.winnerId === m.p2Id;

                  return `
                    <div class="bm-card ${isPlayable ? "playable" : (m.winnerId ? "done" : "")}">
                      <div class="bm-top">
                        <span>${m.roundName}</span>
                        <span>First to ${m.targetLegs}</span>
                      </div>
                      <div class="bm-slot ${p1Win ? "winner" : (p2Win ? "loser" : "")}">
                        <span>${p1Txt}</span>
                        <span>${m.isBye ? (p1Win ? "Freilos" : "-") : (m.winnerId || m.p1Legs > 0 || m.p2Legs > 0 ? m.p1Legs : "-")}</span>
                      </div>
                      <div class="bm-slot ${p2Win ? "winner" : (p1Win ? "loser" : "")}">
                        <span>${p2Txt}</span>
                        <span>${m.isBye ? (p2Win ? "Freilos" : "-") : (m.winnerId || m.p1Legs > 0 || m.p2Legs > 0 ? m.p2Legs : "-")}</span>
                      </div>
                      ${isPlayable ? `<button type="button" class="bm-play-btn" onclick="startTournamentMatch('${m.id}')">Match spielen →</button>` : ""}
                    </div>
                  `;
              }).join("")}
            </div>
          </div>
        `;
    }

    return `
      <div style="margin-bottom: 24px;">
        <div class="bracket-section-title">${title}</div>
        <div class="bracket-rounds-row">${colsHtml}</div>
      </div>
    `;
}

function renderAllMatchesSection() {
    const realMatches = activeTournament.matches.filter(m => !m.isBye);
    document.getElementById("allMatchesList").innerHTML = realMatches.map(renderMatchRowHtml).join("");
}

function renderMatchRowHtml(m) {
    const p1Txt = m.p1Id ? getPlayerName(m.p1Id) : formatSourceLabel(m.p1Source);
    const p2Txt = m.p2Id ? getPlayerName(m.p2Id) : formatSourceLabel(m.p2Source);
    const isPlayable = !m.winnerId && m.p1Id && m.p2Id;
    const cls = m.winnerId ? "done" : (isPlayable ? "ready" : "");

    return `
      <div class="lm-row ${cls}">
        <div>
          <strong style="color: var(--accent-gold); margin-right: 10px;">${m.roundName}</strong>
          <strong>${p1Txt}</strong>
          <span style="color: var(--cream-dim); margin: 0 8px;">vs.</span>
          <strong>${p2Txt}</strong>
        </div>
        <div style="display: flex; align-items: center; gap: 14px;">
          ${m.winnerId
            ? `<strong style="color: var(--accent-green-bright);">${m.p1Legs} : ${m.p2Legs}</strong>`
            : isPlayable
              ? `<button type="button" class="next-turn-btn" style="padding: 7px 14px; font-size: 13px;" onclick="startTournamentMatch('${m.id}')">Spielen →</button>`
              : `<span style="font-size: 13px; color: var(--cream-dim);">Wartet auf Vorrunde</span>`
          }
        </div>
      </div>
    `;
}

/* ---------- LIVE MATCH STARTEN & LEGS ---------- */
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

function startTournamentMatch(matchId) {
    const m = activeTournament.matches.find(x => x.id === matchId);
    if (!m || !m.p1Id || !m.p2Id) return;

    callCaller("unlock");

    activeTournament.activeMatchId = matchId;
    m.startedAt = Date.now();
    m.durationFormatted = "-";
    m.p1Legs = 0;
    m.p2Legs = 0;
    m.legsDetail = [];

    undoStack = [];
    state.legNumber = 1;
    state.legStarter = "p1";
    state.lastBoardThrowsCount = 0;
    state.awaitingLegTakeout = false;
    state.waitingForTakeout = false;

    document.getElementById("ltHubView").style.display = "none";
    document.getElementById("ltEndgameView").style.display = "none";
    document.getElementById("ltLiveMatchView").style.display = "block";

    document.getElementById("p1DisplayName").textContent = getPlayerName(m.p1Id).toUpperCase();
    document.getElementById("p2DisplayName").textContent = getPlayerName(m.p2Id).toUpperCase();
    document.getElementById("matchFormatInfo").textContent =
        `${activeTournament.startScore} • DOUBLE OUT • ${m.roundName.toUpperCase()} • FIRST TO ${m.targetLegs} LEGS`;
    document.getElementById("chalkFootP1").textContent = `First to ${m.targetLegs} Legs`;
    document.getElementById("chalkFootP2").textContent = `First to ${m.targetLegs} Legs`;

    beginNextLegInMatch("p1");
}

function ensureCurrentLegRecord(m) {
    if (!Array.isArray(m.legsDetail)) m.legsDetail = [];
    let leg = m.legsDetail.find(l => l.legNumber === state.legNumber);
    if (!leg) {
        leg = {
            legNumber: state.legNumber,
            starter: state.legStarter,
            winner: null,
            p1: createEmptyPlayerDetail(),
            p2: createEmptyPlayerDetail()
        };
        m.legsDetail.push(leg);
    }
    return leg;
}

function backToHubFromMatch() {
    closeCorrection();
    openTournamentHub();
}

function beginNextLegInMatch(starter) {
    if (!activeTournament) return;
    callCaller("clear");
    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    const startPts = activeTournament.startScore;

    undoStack = [];
    state.phase = "playing";
    state.legStarter = starter;
    state.activePlayer = starter;
    state.roundNumber = 1;
    state.awaitingLegTakeout = false;
    state.waitingForTakeout = false;

    state.p1Remaining = startPts;
    state.p2Remaining = startPts;
    state.turnStartRemaining = startPts;
    state.currentTurnDarts = [];
    state.turnBusted = false;

    state.chalkP1Rows = [];
    state.chalkP2Rows = [];
    state.p1LegPoints = 0;
    state.p1LegDarts = 0;
    state.p2LegPoints = 0;
    state.p2LegDarts = 0;

    ensureCurrentLegRecord(m);
    updateBoardBadge("ready", false);
    updateMatchScoreboardUI();

    const activeName = starter === "p1" ? getPlayerName(m.p1Id) : getPlayerName(m.p2Id);
    document.getElementById("turnStatusMessage").textContent = `${activeName} ist am Zug – wirf deine 3 Darts`;
}

function pushUndoSnapshot() {
    if (state.phase !== "playing") return;
    const snap = JSON.parse(JSON.stringify(state));
    snap.waitingForTakeout = false;
    snap.awaitingLegTakeout = false;
    undoStack.push(snap);
    if (undoStack.length > 50) undoStack.shift();
}

function undoLastThrow() {
    if (state.phase !== "playing" || state.awaitingLegTakeout || undoStack.length === 0) return;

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

    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    const leg = ensureCurrentLegRecord(m);
    const isP1 = state.activePlayer === "p1";

    if (!state.turnBusted && state.currentTurnDarts.length > 0 && state.currentTurnDarts.length < 3) {
        const remAfter = isP1 ? state.p1Remaining : state.p2Remaining;
        const scored = state.turnStartRemaining - remAfter;
        const dartsUsed = state.currentTurnDarts.length;

        if (isP1) {
            state.p1LegPoints += scored;
            state.p1LegDarts += dartsUsed;
            state.p1LastTurnText = String(scored);
            state.chalkP1Rows.push({ pointsText: String(scored), scoreAfter: remAfter, dartsTotal: state.p1LegDarts, isFinish: false });
            recordLegTurn(leg.p1, scored, dartsUsed, remAfter, false);
        } else {
            state.p2LegPoints += scored;
            state.p2LegDarts += dartsUsed;
            state.p2LastTurnText = String(scored);
            state.chalkP2Rows.push({ pointsText: String(scored), scoreAfter: remAfter, dartsTotal: state.p2LegDarts, isFinish: false });
            recordLegTurn(leg.p2, scored, dartsUsed, remAfter, false);
        }
        callCaller("turn", scored, remAfter);
    }

    state.waitingForTakeout = false;
    state.lastBoardThrowsCount = 0;
    closeCorrection();
    updateBoardBadge("ready", false);
    advanceToOtherPlayerTurn();
}

function advanceToOtherPlayerTurn() {
    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    if (state.activePlayer !== state.legStarter) {
        state.roundNumber += 1;
    }
    state.activePlayer = state.activePlayer === "p1" ? "p2" : "p1";
    state.turnStartRemaining = state.activePlayer === "p1" ? state.p1Remaining : state.p2Remaining;
    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.lastBoardThrowsCount = 0;

    updateMatchScoreboardUI();
    const nextName = state.activePlayer === "p1" ? getPlayerName(m.p1Id) : getPlayerName(m.p2Id);
    document.getElementById("turnStatusMessage").textContent = `${nextName} ist am Zug – wirf deine 3 Darts`;
}

/* ---------- WURFVERARBEITUNG ---------- */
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
    let rNorm = 0.78;
    if (parsed.num === 25) rNorm = parsed.mult === 2 ? 0.03 : 0.11;
    else if (parsed.mult === 3) rNorm = 0.58;
    else if (parsed.mult === 2) rNorm = 0.97;

    const jitterAngle = ((Math.random() - 0.5) * 8 * Math.PI) / 180;
    const jitterR = (Math.random() - 0.5) * 0.04;
    const finalR = Math.max(0.01, rNorm + jitterR);
    return {
        coordsX: Number((Math.cos(rad + jitterAngle) * finalR).toFixed(3)),
        coordsY: Number((-Math.sin(rad + jitterAngle) * finalR).toFixed(3))
    };
}

function processMatchDart(dart, skipSnapshot = false) {
    callCaller("unlock");
    if (!skipSnapshot) pushUndoSnapshot();

    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    const leg = ensureCurrentLegRecord(m);
    const isP1 = state.activePlayer === "p1";
    const pDetail = isP1 ? leg.p1 : leg.p2;

    const parsed = parseDartData(dart);
    const coords = estimateCoordsForDart(parsed);
    const curRem = isP1 ? state.p1Remaining : state.p2Remaining;
    const nextRem = curRem - parsed.points;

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
    pDetail.throws.push(dartEntry);

    if (state.turnStartRemaining <= 170 && state.currentTurnDarts.length === 1 && !isBust && !isCheckout) {
        pDetail.checkoutAttempts += 1;
    }

    if (isBust) {
        const dartsUsed = state.currentTurnDarts.length;
        state.turnBusted = true;
        if (isP1) {
            state.p1Remaining = state.turnStartRemaining;
            state.p1LegDarts += dartsUsed;
            state.p1LastTurnText = "BUST";
            state.chalkP1Rows.push({ pointsText: "BUST", scoreAfter: state.p1Remaining, dartsTotal: state.p1LegDarts, isFinish: false });
        } else {
            state.p2Remaining = state.turnStartRemaining;
            state.p2LegDarts += dartsUsed;
            state.p2LastTurnText = "BUST";
            state.chalkP2Rows.push({ pointsText: "BUST", scoreAfter: state.p2Remaining, dartsTotal: state.p2LegDarts, isFinish: false });
        }
        recordLegTurn(pDetail, 0, dartsUsed, state.turnStartRemaining, false);
        callCaller("bust");
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateMatchScoreboardUI();
        document.getElementById("turnStatusMessage").textContent = "BUST! Punkte zurückgesetzt – bitte Pfeile ziehen";
        return;
    }

    if (isP1) state.p1Remaining = nextRem;
    else state.p2Remaining = nextRem;
    updateMatchScoreboardUI();

    if (isCheckout) {
        const scored = state.turnStartRemaining;
        const dartsUsed = state.currentTurnDarts.length;
        pDetail.checkoutHits += 1;
        if (state.turnStartRemaining <= 170 && dartsUsed === 1) {
            pDetail.checkoutAttempts += 1;
        }
        recordLegTurn(pDetail, scored, dartsUsed, 0, true);
        callCaller("gameShot");

        if (isP1) {
            state.p1LegPoints += scored;
            state.p1LegDarts += dartsUsed;
            state.p1LastTurnText = `${scored} (Check)`;
            state.chalkP1Rows.push({ pointsText: String(scored), scoreAfter: 0, dartsTotal: state.p1LegDarts, isFinish: true });
        } else {
            state.p2LegPoints += scored;
            state.p2LegDarts += dartsUsed;
            state.p2LastTurnText = `${scored} (Check)`;
            state.chalkP2Rows.push({ pointsText: String(scored), scoreAfter: 0, dartsTotal: state.p2LegDarts, isFinish: true });
        }
        handleMatchLegWon(state.activePlayer);
        return;
    }

    if (state.currentTurnDarts.length === 3) {
        const scored = state.turnStartRemaining - nextRem;
        recordLegTurn(pDetail, scored, 3, nextRem, false);
        callCaller("turn", scored, nextRem);

        if (isP1) {
            state.p1LegPoints += scored;
            state.p1LegDarts += 3;
            state.p1LastTurnText = String(scored);
            state.chalkP1Rows.push({ pointsText: String(scored), scoreAfter: nextRem, dartsTotal: state.p1LegDarts, isFinish: false });
        } else {
            state.p2LegPoints += scored;
            state.p2LegDarts += 3;
            state.p2LastTurnText = String(scored);
            state.chalkP2Rows.push({ pointsText: String(scored), scoreAfter: nextRem, dartsTotal: state.p2LegDarts, isFinish: false });
        }
        state.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateMatchScoreboardUI();
        document.getElementById("turnStatusMessage").textContent = `Aufnahme: ${scored} Pkt. – Pfeile ziehen`;
    }
}

function formatDuration(ms) {
    const sec = Math.max(1, Math.round(ms / 1000));
    const min = Math.floor(sec / 60);
    return `${min}:${String(sec % 60).padStart(2, "0")}`;
}

function handleMatchLegWon(winnerSide) {
    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    const leg = ensureCurrentLegRecord(m);
    leg.winner = winnerSide;
    leg.p1.won = winnerSide === "p1";
    leg.p2.won = winnerSide === "p2";

    if (winnerSide === "p1") m.p1Legs += 1;
    else m.p2Legs += 1;

    updateMatchScoreboardUI();

    if (m.p1Legs >= m.targetLegs || m.p2Legs >= m.targetLegs) {
        m.winnerId = m.p1Legs > m.p2Legs ? m.p1Id : m.p2Id;
        m.loserId = m.p1Legs > m.p2Legs ? m.p2Id : m.p1Id;
        m.durationFormatted = m.startedAt ? formatDuration(Date.now() - m.startedAt) : "-";
        activeTournament.activeMatchId = null;
        state.phase = "finished";

        propagateTournamentProgress();
        saveTournament();
        openTournamentEndgameView(m);
        return;
    }

    state.legNumber += 1;
    state.legStarter = state.legStarter === "p1" ? "p2" : "p1";
    state.awaitingLegTakeout = true;
    state.waitingForTakeout = true;
    saveTournament();

    updateBoardBadge("takeout", true);
    document.getElementById("turnStatusMessage").textContent =
        "Leg beendet! Bitte Pfeile ziehen – danach startet das nächste Leg!";
}

/* ---------- PFEILKORREKTUR ---------- */
function openCorrection(idx) {
    if (state.phase !== "playing" || state.awaitingLegTakeout) return;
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
    if (corrState.index === null || state.phase !== "playing") return;
    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    const leg = ensureCurrentLegRecord(m);
    const isP1 = state.activePlayer === "p1";
    const pDetail = isP1 ? leg.p1 : leg.p2;

    const targetIdx = corrState.index;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;

    const rawName = mult === 0 ? "MISS"
        : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL")
        : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);

    const oldCount = state.currentTurnDarts.length;
    if (oldCount > 0) {
        pDetail.throws.splice(pDetail.throws.length - oldCount, oldCount);
    }
    if (oldCount === 3 || state.turnBusted) {
        const lastTurn = pDetail.turns.pop();
        if (lastTurn) {
            pDetail.points = Math.max(0, pDetail.points - lastTurn.scored);
            pDetail.darts = Math.max(0, pDetail.darts - lastTurn.dartsUsed);
        }
        if (isP1) {
            if (!state.turnBusted) state.p1LegPoints = Math.max(0, state.p1LegPoints - (state.turnStartRemaining - state.p1Remaining));
            state.p1LegDarts = Math.max(0, state.p1LegDarts - oldCount);
            if (state.chalkP1Rows.length > 0) state.chalkP1Rows.pop();
        } else {
            if (!state.turnBusted) state.p2LegPoints = Math.max(0, state.p2LegPoints - (state.turnStartRemaining - state.p2Remaining));
            state.p2LegDarts = Math.max(0, state.p2LegDarts - oldCount);
            if (state.chalkP2Rows.length > 0) state.chalkP2Rows.pop();
        }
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

    if (isP1) state.p1Remaining = state.turnStartRemaining;
    else state.p2Remaining = state.turnStartRemaining;

    state.currentTurnDarts = [];
    state.turnBusted = false;
    state.waitingForTakeout = false;

    closeCorrection();
    saved.forEach(d => {
        if (!state.turnBusted && state.phase === "playing") processMatchDart(d, true);
    });
    updateMatchScoreboardUI();
}

/* ---------- X01-ENDGAME-ANSICHT ---------- */
function openTournamentEndgameView(matchObj) {
    closeCorrection();
    state.phase = "finished";

    egUiState.matchObj = matchObj;
    egUiState.selectedLeg = "all";
    egUiState.rightTab = "throws";
    egUiState.boardMode = "heatmap";

    document.getElementById("ltSetupView").style.display = "none";
    document.getElementById("ltHubView").style.display = "none";
    document.getElementById("ltLiveMatchView").style.display = "none";
    document.getElementById("ltEndgameView").style.display = "block";

    const winnerName = getPlayerName(matchObj.winnerId);
    const resultStr = `${winnerName} gewinnt (${matchObj.p1Legs}:${matchObj.p2Legs})`;

    document.getElementById("egMetaList").innerHTML = `
      <div class="gs-meta-item"><span>Modus</span><strong>${activeTournament.startScore} • First to ${matchObj.targetLegs} • D-Out</strong></div>
      <div class="gs-meta-item"><span>Runde</span><strong>${matchObj.roundName}</strong></div>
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

    renderTournamentEndgameView();
}

function continueFromEndgameToHub() {
    document.getElementById("ltEndgameView").style.display = "none";
    openTournamentHub();
}

function selectEgLeg(sel, btnEl) {
    egUiState.selectedLeg = sel;
    document.querySelectorAll("#egLegTabs .gs-leg-tab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderTournamentEndgameView();
}

function stepEgLeg(delta) {
    const legs = (egUiState.matchObj && egUiState.matchObj.legsDetail) || [];
    if (!legs.length) return;
    const cur = egUiState.selectedLeg === "all" ? 0 : Number(egUiState.selectedLeg);
    const next = Math.max(0, Math.min(legs.length - 1, cur + delta));
    if (next === cur && egUiState.selectedLeg !== "all") return;
    egUiState.selectedLeg = next;
    document.querySelectorAll("#egLegTabs .gs-leg-tab").forEach((b, i) => b.classList.toggle("active", i === next + 1));
    renderTournamentEndgameView();
}

function switchEgRightTab(tab, btnEl) {
    egUiState.rightTab = tab;
    document.querySelectorAll("#egSubTabs .gs-subtab").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    document.getElementById("egHeatmapModeToggle").style.display = tab === "throws" ? "flex" : "none";
    document.getElementById("egTabThrows").style.display = tab === "throws" ? "block" : "none";
    document.getElementById("egTabScoring").style.display = tab === "scoring" ? "block" : "none";
    document.getElementById("egTabProgression").style.display = tab === "progression" ? "block" : "none";
    renderTournamentEndgameView();
}

function switchEgHeatmapMode(mode, btnEl) {
    egUiState.boardMode = mode;
    document.querySelectorAll("#egHeatmapModeToggle .gs-mode-btn").forEach(b => b.classList.remove("active"));
    if (btnEl) btnEl.classList.add("active");
    renderTournamentEndgameView();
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
    if (!leg || !leg.p1 || !Array.isArray(leg.p1.turns) || leg.p1.turns.length === 0) {
        wrap.style.display = "none";
        wrap.innerHTML = "";
        return;
    }

    wrap.style.display = "block";
    const startPts = activeTournament.startScore;
    const t1 = leg.p1.turns || [];
    const t2 = (leg.p2 && Array.isArray(leg.p2.turns)) ? leg.p2.turns : [];
    const maxTurns = Math.max(t1.length, t2.length);

    let html = `<div class="gs-breakdown-box"><div class="gs-breakdown-title">Leg-Aufschlüsselung</div>`;
    html += `
      <div class="gs-bd-row">
        <div class="gs-bd-side p1">
          <span>${leg.starter === "p1" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
          <span class="gs-bd-rem">${startPts}</span>
        </div>
        <div class="gs-bd-round">0</div>
        <div class="gs-bd-side p2">
          <span class="gs-bd-rem">${startPts}</span>
          <span>${leg.starter === "p2" ? `<span class="gs-starter-pill">Starter</span>` : ""}</span>
        </div>
      </div>
    `;

    for (let i = 0; i < maxTurns; i++) {
        const u1 = t1[i];
        const u2 = t2[i];
        html += `
          <div class="gs-bd-row">
            <div class="gs-bd-side p1">
              ${u1 ? `<span class="gs-bd-pts">${u1.scored}</span><span class="gs-bd-rem">${u1.remainingAfter}</span>` : `<span></span><span></span>`}
            </div>
            <div class="gs-bd-round">${i + 1}</div>
            <div class="gs-bd-side p2">
              ${u2 ? `<span class="gs-bd-rem">${u2.remainingAfter}</span><span class="gs-bd-pts">${u2.scored}</span>` : `<span></span><span></span>`}
            </div>
          </div>
        `;
    }

    html += `</div>`;
    wrap.innerHTML = html;
}

function renderTournamentEndgameView() {
    const matchObj = egUiState.matchObj;
    if (!matchObj) return;

    const allLegs = matchObj.legsDetail || [];
    const isSingleLeg = egUiState.selectedLeg !== "all" && Boolean(allLegs[egUiState.selectedLeg]);
    const activeLegs = isSingleLeg ? [allLegs[egUiState.selectedLeg]] : allLegs;

    document.getElementById("egLeftTitle").textContent = isSingleLeg
        ? `STATISTIKEN FÜR LEG ${Number(egUiState.selectedLeg) + 1}`
        : "STATISTIKEN FÜR ALLE LEGS";

    const p1Name = getPlayerName(matchObj.p1Id);
    const p2Name = getPlayerName(matchObj.p2Id);
    const p1 = aggregateEgPlayer(activeLegs, "p1");
    const p2 = aggregateEgPlayer(activeLegs, "p2");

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
        document.getElementById("egBoardNote").textContent = `${p1.throws.length + p2.throws.length} erfasste Darts (${modeLabel})`;
    } else if (egUiState.rightTab === "scoring") {
        renderEgScoringTab(p1Name, p2Name, p1, p2);
    } else {
        renderEgProgressionTab(p1Name, p2Name, allLegs, activeLegs);
    }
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
    if (!validPoints.length) return;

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
    const startPts = activeTournament.startScore;

    if (isSingleLeg) {
        const leg = activeLegs[0];
        const pts1 = [{ darts: 0, rem: startPts }];
        (leg.p1.turns || []).forEach(t => pts1.push({ darts: t.totalDarts, rem: t.remainingAfter }));
        const pts2 = [{ darts: 0, rem: startPts }];
        (leg.p2.turns || []).forEach(t => pts2.push({ darts: t.totalDarts, rem: t.remainingAfter }));

        const maxDarts = Math.max(3, ...pts1.map(p => p.darts), ...pts2.map(p => p.darts));
        const yMax = startPts;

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

    const s1 = activeLegs.map(l => (l.p1.darts > 0 ? Number(((l.p1.points / l.p1.darts) * 3).toFixed(1)) : 0));
    const s2 = activeLegs.map(l => (l.p2.darts > 0 ? Number(((l.p2.points / l.p2.darts) * 3).toFixed(1)) : 0));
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

/* ---------- UI-UPDATE LIVE MATCH ---------- */
function formatDartPillText(d) {
    if (!d) return "-";
    if (d.bust) return `${d.rawName} (BUST)`;
    return `${d.rawName} (${d.points})`;
}

function updateMatchScoreboardUI() {
    if (!activeTournament || !activeTournament.activeMatchId) return;
    const m = activeTournament.matches.find(x => x.id === activeTournament.activeMatchId);
    if (!m) return;

    document.getElementById("roundCounterInfo").textContent = `Leg ${state.legNumber} • Runde ${state.roundNumber}`;

    document.getElementById("panelP1").classList.toggle("active-turn", state.activePlayer === "p1");
    document.getElementById("panelP2").classList.toggle("active-turn", state.activePlayer === "p2");

    document.getElementById("p1StarterBadge").style.display = state.legStarter === "p1" ? "inline-flex" : "none";
    document.getElementById("p2StarterBadge").style.display = state.legStarter === "p2" ? "inline-flex" : "none";

    document.getElementById("p1LegsBadge").textContent = `Legs: ${m.p1Legs}`;
    document.getElementById("p2LegsBadge").textContent = `Legs: ${m.p2Legs}`;

    document.getElementById("p1Score").textContent = state.p1Remaining;
    document.getElementById("p2Score").textContent = state.p2Remaining;

    document.getElementById("p1CheckoutHint").textContent = CHECKOUT_GUIDE[state.p1Remaining]
        ? `Finish: ${CHECKOUT_GUIDE[state.p1Remaining]}` : "";
    document.getElementById("p2CheckoutHint").textContent = CHECKOUT_GUIDE[state.p2Remaining]
        ? `Finish: ${CHECKOUT_GUIDE[state.p2Remaining]}` : "";

    const p1Agg = aggregateEgPlayer(m.legsDetail || [], "p1");
    const p2Agg = aggregateEgPlayer(m.legsDetail || [], "p2");

    const p1LegAvg = state.p1LegDarts > 0 ? ((state.p1LegPoints / state.p1LegDarts) * 3).toFixed(1) : "0.0";
    const p2LegAvg = state.p2LegDarts > 0 ? ((state.p2LegPoints / state.p2LegDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("p1MatchAvg").textContent = Number(p1Agg.avg).toFixed(1);
    document.getElementById("p1LegAvg").textContent = p1LegAvg;
    document.getElementById("p1Darts").textContent = state.p1LegDarts;
    document.getElementById("p1LastTurn").textContent = state.p1LastTurnText;

    document.getElementById("p2MatchAvg").textContent = Number(p2Agg.avg).toFixed(1);
    document.getElementById("p2LegAvg").textContent = p2LegAvg;
    document.getElementById("p2Darts").textContent = state.p2LegDarts;
    document.getElementById("p2LastTurn").textContent = state.p2LastTurnText;

    const canEdit = state.phase === "playing" && !state.awaitingLegTakeout;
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
    const startPts = activeTournament ? activeTournament.startScore : 501;
    let html = `
      <div class="cb-row">
        <div class="cb-cell"></div>
        <div class="cb-cell start-score">${startPts}</div>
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
    const col1 = document.getElementById("chalkboardListP1");
    const col2 = document.getElementById("chalkboardListP2");
    if (col1) col1.innerHTML = buildChalkHtml(state.chalkP1Rows);
    if (col2) col2.innerHTML = buildChalkHtml(state.chalkP2Rows);
    requestAnimationFrame(() => {
        if (col1) col1.scrollTop = col1.scrollHeight;
        if (col2) col2.scrollTop = col2.scrollHeight;
    });
}

window.addEventListener("resize", () => {
    if (state.phase === "finished" && egUiState.matchObj) {
        renderTournamentEndgameView();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    mountCallerInLocalTournament("callerMount");
    renderSavedRosterChips();
    validateSetupState();

    const savedRaw = localStorage.getItem(LT_SESSION_KEY);
    if (savedRaw) {
        try {
            const parsed = JSON.parse(savedRaw);
            if (parsed && parsed.title && Array.isArray(parsed.players)) {
                document.getElementById("resumeLtBanner").style.display = "flex";
                document.getElementById("resumeLtText").textContent =
                    `${parsed.title} (${parsed.players.length} Spieler)`;
            }
        } catch (e) {}
    }
});

/* ---------- ADEdart + Caller Reihenfolge-Wrapper (Lokalturnier) ---------- */
(() => {
    if (window.__ADLokalEdartWrapped) return;
    window.__ADLokalEdartWrapped = true;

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

    const origStartTournament = createAndStartTournament;
    createAndStartTournament = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origStartTournament.apply(this, args);
    };

    const origStartMatch = startTournamentMatch;
    startTournamentMatch = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origStartMatch.apply(this, args);
    };

    const origMatchDart = processMatchDart;
    processMatchDart = function (dart, skipSnapshot = false) {
        const countBefore = state.currentTurnDarts.length;
        const wasBustedBefore = state.turnBusted;
        const parsed = parseDartData(dart);

        const res = origMatchDart.call(this, dart, skipSnapshot);

        const added = state.currentTurnDarts.length > countBefore || (!wasBustedBefore && state.turnBusted);
        if (added && !skipSnapshot && !isReplayingCorrection) {
            queue = queue.then(() => playFx(parsed.rawName));
        }
        return res;
    };

    const origApplyCorr = applyDartCorrection;
    if (typeof origApplyCorr === "function") {
        applyDartCorrection = function (...args) {
            isReplayingCorrection = true;
            try {
                return origApplyCorr.apply(this, args);
            } finally {
                isReplayingCorrection = false;
            }
        };
    }

    const origLegWon = handleMatchLegWon;
    handleMatchLegWon = function (winnerSide, ...rest) {
        legEndedThisTurn = true;
        const res = origLegWon.call(this, winnerSide, ...rest);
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

/* ---------- ADEdart + Caller Reihenfolge-Wrapper (Turnier) ---------- */
(() => {
    if (window.__ADTourEdartWrapped) return;
    window.__ADTourEdartWrapped = true;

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

    const origCreateTour = createAndStartTournament;
    createAndStartTournament = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origCreateTour.apply(this, args);
    };

    const origLaunchMatch = launchNextUserTourMatch;
    launchNextUserTourMatch = function (...args) {
        legEndedThisTurn = false;
        isReplayingCorrection = false;
        queue = Promise.resolve();
        return origLaunchMatch.apply(this, args);
    };

    const origBullDart = processBullDart;
    processBullDart = function (dart, ...args) {
        const parsed = parseDartData(dart);
        const res = origBullDart.call(this, dart, ...args);
        if (!isReplayingCorrection) {
            queue = queue.then(() => playFx(parsed.rawName));
        }
        return res;
    };

    const origHumanDart = processHumanTourDart;
    processHumanTourDart = function (dart, skipSnapshot = false) {
        const countBefore = matchState.currentTurnDarts.length;
        const wasBustedBefore = matchState.turnBusted;
        const parsed = parseDartData(dart);

        const res = origHumanDart.call(this, dart, skipSnapshot);

        const added = matchState.currentTurnDarts.length > countBefore || (!wasBustedBefore && matchState.turnBusted);
        if (added && !skipSnapshot && !isReplayingCorrection) {
            queue = queue.then(() => playFx(parsed.rawName));
        }
        return res;
    };

    const origApplyCorr = applyTourDartCorrection;
    if (typeof origApplyCorr === "function") {
        applyTourDartCorrection = function (...args) {
            isReplayingCorrection = true;
            try {
                return origApplyCorr.apply(this, args);
            } finally {
                isReplayingCorrection = false;
            }
        };
    }

    const origLegWon = handleTourLegWon;
    handleTourLegWon = function (winner, ...rest) {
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
