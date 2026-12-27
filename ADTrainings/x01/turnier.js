"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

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

/* ---------- 15 Fiktive Tour-Bots mit Comic-Avatar & Wappen-Parametern ---------- */
const DEFAULT_TOUR_BOTS = [
    { id: "bot_1", seed: 1, name: "Liam Brooks", nick: "THE VOLTAGE", style: "Power Scorer", rating: 1.00, color: "#e0a82e", jersey: "#d97706", skin: "#f1c27d", hair: "#2b1b17", hairStyle: "spike", beard: "stubble", glasses: false, emblem: "bolt" },
    { id: "bot_2", seed: 2, name: "Hendrik van Berg", nick: "ORANGE STORM", style: "Allrounder", rating: 0.96, color: "#f97316", jersey: "#ea580c", skin: "#ffdbac", hair: "#c68642", hairStyle: "short", beard: "none", glasses: false, emblem: "crown" },
    { id: "bot_3", seed: 3, name: "Kieran Reid", nick: "THE MACHINE", style: "Doppel-Killer", rating: 0.92, color: "#4cd987", jersey: "#15803d", skin: "#f1c27d", hair: "#1c1917", hairStyle: "bald", beard: "full", glasses: true, emblem: "target" },
    { id: "bot_4", seed: 4, name: "Bastian Weber", nick: "THUNDER EAGLE", style: "High Finish", rating: 0.88, color: "#60a5fa", jersey: "#1d4ed8", skin: "#ffdbac", hair: "#4a3728", hairStyle: "quiff", beard: "goatee", glasses: false, emblem: "shield" },
    { id: "bot_5", seed: 5, name: "Callum MacLeod", nick: "HIGHLAND ACE", style: "Power Scorer", rating: 0.84, color: "#38bdf8", jersey: "#0369a1", skin: "#ffdbac", hair: "#9a3412", hairStyle: "mohawk", beard: "full", glasses: false, emblem: "star" },
    { id: "bot_6", seed: 6, name: "Mateo Navarro", nick: "EL MATADOR", style: "Rhythmus-Spieler", rating: 0.80, color: "#f43f5e", jersey: "#be123c", skin: "#d2996c", hair: "#18181b", hairStyle: "slick", beard: "mustache", glasses: false, emblem: "flame" },
    { id: "bot_7", seed: 7, name: "Ruben De Vries", nick: "THE ARCHITECT", style: "Checkout-Profi", rating: 0.76, color: "#a78bfa", jersey: "#6d28d9", skin: "#f1c27d", hair: "#713f12", hairStyle: "short", beard: "stubble", glasses: true, emblem: "diamond" },
    { id: "bot_8", seed: 8, name: "Declan Byrne", nick: "CELTIC ARROW", style: "Allrounder", rating: 0.72, color: "#34d399", jersey: "#047857", skin: "#ffdbac", hair: "#b45309", hairStyle: "spike", beard: "none", glasses: false, emblem: "arrow" },
    { id: "bot_9", seed: 9, name: "Lukas Lindner", nick: "IRON NERVE", style: "Konstant", rating: 0.66, color: "#fbbf24", jersey: "#b45309", skin: "#f1c27d", hair: "#292524", hairStyle: "quiff", beard: "none", glasses: false, emblem: "shield" },
    { id: "bot_10", seed: 10, name: "Noah Kowalski", nick: "WHITE WOLF", style: "Power Scorer", rating: 0.60, color: "#94a3b8", jersey: "#334155", skin: "#ffdbac", hair: "#e2e8f0", hairStyle: "short", beard: "goatee", glasses: false, emblem: "bolt" },
    { id: "bot_11", seed: 11, name: "Owen Gallagher", nick: "DOUBLE TROUBLE", style: "Doppel-Killer", rating: 0.54, color: "#2dd4bf", jersey: "#0f766e", skin: "#f1c27d", hair: "#3f2e21", hairStyle: "bald", beard: "mustache", glasses: false, emblem: "target" },
    { id: "bot_12", seed: 12, name: "Tobias Hartmann", nick: "THE FOX", style: "Taktiker", rating: 0.48, color: "#fb923c", jersey: "#c2410c", skin: "#ffdbac", hair: "#78350f", hairStyle: "slick", beard: "stubble", glasses: true, emblem: "crown" },
    { id: "bot_13", seed: 13, name: "Sander Bakker", nick: "DUTCH DYNAMO", style: "Schnellwerfer", rating: 0.42, color: "#f87171", jersey: "#b91c1c", skin: "#f1c27d", hair: "#d97706", hairStyle: "spike", beard: "none", glasses: false, emblem: "flame" },
    { id: "bot_14", seed: 14, name: "Finn O'Connor", nick: "LUCKY STRIKE", style: "Außenseiter", rating: 0.35, color: "#4ade80", jersey: "#166534", skin: "#ffdbac", hair: "#1c1917", hairStyle: "short", beard: "full", glasses: false, emblem: "star" },
    { id: "bot_15", seed: 15, name: "Jonas Bergmann", nick: "THE ROOKIE", style: "Newcomer", rating: 0.28, color: "#38bdf8", jersey: "#0284c7", skin: "#f1c27d", hair: "#57534e", hairStyle: "quiff", beard: "none", glasses: false, emblem: "arrow" }
];

const DIFFICULTY_RANGES = {
    amateur: { min: 38, max: 56, prizeWin: 5000 },
    pro: { min: 55, max: 75, prizeWin: 25000 },
    premier: { min: 74, max: 96, prizeWin: 100000 }
};

let tourSetup = {
    format: "et_ko",
    difficulty: "amateur",
    lengthScale: "standard",
    humanName: "DU",
    humanNick: "THE CONTENDER"
};

let activeTour = null;
let currentMatchRef = null;
let userUndoStack = [];
let corrState = { index: null, num: 20 };

let matchState = {
    phase: "idle", // "idle", "bull_off", "playing", "finished"
    bullStep: "user_throw", // "user_throw", "pdc_takeout", "end_takeout"
    userBullMm: null,
    botBullMm: null,

    waitingForTakeout: false,
    awaitingLegTakeout: false,
    awaitingEndTakeout: false,
    lastBoardThrowsCount: 0,

    activePlayer: "user",
    legStarter: "user",
    roundNumber: 1,

    isSetMode: false,
    targetLegs: 3,
    targetSets: 2,
    legsPerSet: 3,

    userSets: 0,
    botSets: 0,
    userLegs: 0,
    botLegs: 0,

    userRemaining: 501,
    botRemaining: 501,
    currentTurnDarts: [],
    turnStartRemaining: 501,
    turnBusted: false,

    chalkUserRows: [],
    chalkBotRows: [],

    userTotalPoints: 0,
    userTotalDarts: 0,
    userLegPoints: 0,
    userLegDarts: 0,
    userLastTurnText: "-",

    botTotalPoints: 0,
    botTotalDarts: 0,
    botLegPoints: 0,
    botLegDarts: 0,
    botLastTurnText: "-",
    botLastDartsLabels: ["-", "-", "-"],
    opponent: null
};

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

function mountCallerInTournament(containerId = "callerMount") {
    const engine = getCallerEngine();
    const mount = document.getElementById(containerId);
    if (!engine || !mount) return null;
    if (typeof engine.mountUI === "function") engine.mountUI(mount);
    if (typeof engine.syncUI === "function") engine.syncUI();
    return engine;
}

/* ---------- SVG Comic-Avatar & Wappen-Logo Generator ---------- */
function renderClubEmblemSvg(emblem, color, size = 24) {
    const shapes = {
        bolt: `<polygon points="14,2 5,14 12,14 10,22 19,10 12,10" fill="${color}"/>`,
        crown: `<path d="M3 18h18l-1.5-9-4.5 4-3-6-3 6-4.5-4z" fill="${color}"/>`,
        target: `<circle cx="12" cy="12" r="9" fill="none" stroke="${color}" stroke-width="2.5"/><circle cx="12" cy="12" r="4.5" fill="${color}"/>`,
        shield: `<path d="M12 2L4 5v6c0 5.2 3.4 9.9 8 11 4.6-1.1 8-5.8 8-11V5l-8-3z" fill="${color}"/>`,
        star: `<polygon points="12,2 14.9,8.5 22,9.3 16.7,14 18.2,21 12,17.3 5.8,21 7.3,14 2,9.3 9.1,8.5" fill="${color}"/>`,
        flame: `<path d="M13 2c1 4-2 6-2 9 0 1.7 1.3 3 3 3s3-1.3 3-3c0-1.5-.8-2.8-1.5-3.8 2.8 1.2 4.5 4 4.5 7.3 0 4.4-3.6 8-8 8s-8-3.6-8-8c0-4.8 3.6-8.7 9-12.5z" fill="${color}"/>`,
        diamond: `<polygon points="12,2 21,12 12,22 3,12" fill="${color}"/>`,
        arrow: `<path d="M4 20L19 5M11 5h8v8" fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`
    };
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${shapes[emblem] || shapes.target}</svg>`;
}

function renderComicAvatarSvg(player) {
    if (player.isHuman) {
        return `
        <svg viewBox="0 0 100 100" width="100%" height="100%">
          <defs>
            <linearGradient id="bgHum" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#1e824c"/>
              <stop offset="100%" stop-color="#0f291e"/>
            </linearGradient>
          </defs>
          <rect width="100" height="100" fill="url(#bgHum)"/>
          <path d="M18 98 C22 74, 78 74, 82 98 Z" fill="#1e824c" stroke="#4cd987" stroke-width="2.5"/>
          <rect x="42" y="60" width="16" height="16" rx="6" fill="#f1c27d"/>
          <ellipse cx="50" cy="44" rx="21" ry="24" fill="#f1c27d" stroke="#18181b" stroke-width="2.5"/>
          <path d="M29 36 C30 17, 70 17, 71 36 C65 26, 35 26, 29 36 Z" fill="#292524"/>
          <circle cx="42" cy="43" r="2.8" fill="#111"/>
          <circle cx="58" cy="43" r="2.8" fill="#111"/>
          <path d="M36 37 L46 39 M54 39 L64 37" stroke="#18181b" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M42 54 Q50 60 58 54" fill="none" stroke="#18181b" stroke-width="2.5" stroke-linecap="round"/>
          <polygon points="50,6 53,13 60,13 54,17 56,24 50,20 44,24 46,17 40,13 47,13" fill="#e0a82e"/>
        </svg>`;
    }

    const hairShapes = {
        spike: `<path d="M28 36 L33 17 L41 27 L50 14 L59 27 L67 17 L72 36 C64 28, 36 28, 28 36 Z" fill="${player.hair}" stroke="#111" stroke-width="2"/>`,
        short: `<path d="M29 38 C29 18, 71 18, 71 38 C64 27, 36 27, 29 38 Z" fill="${player.hair}" stroke="#111" stroke-width="2"/>`,
        bald: `<path d="M36 25 Q50 21 64 25" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="2" stroke-linecap="round"/>`,
        quiff: `<path d="M29 38 C28 15, 62 10, 72 34 C62 25, 38 26, 29 38 Z" fill="${player.hair}" stroke="#111" stroke-width="2"/>`,
        mohawk: `<path d="M44 30 L45 10 L55 10 L56 30 Z" fill="${player.hair}" stroke="#111" stroke-width="2"/>`,
        slick: `<path d="M29 37 C31 19, 69 19, 71 37 C60 29, 40 29, 29 37 Z" fill="${player.hair}" stroke="#111" stroke-width="2"/>`
    };

    const beardShapes = {
        full: `<path d="M31 48 C31 68, 69 68, 69 48 C63 54, 37 54, 31 48 Z" fill="${player.hair}" opacity="0.9"/>`,
        goatee: `<path d="M42 55 C42 66, 58 66, 58 55 Z" fill="${player.hair}"/>`,
        mustache: `<path d="M39 51 Q50 47 61 51" fill="none" stroke="${player.hair}" stroke-width="3.5" stroke-linecap="round"/>`,
        stubble: `<path d="M33 50 C35 64, 65 64, 67 50" fill="none" stroke="rgba(0,0,0,0.28)" stroke-width="4" stroke-dasharray="2 2"/>`,
        none: ``
    };

    const glassesSvg = player.glasses
        ? `<rect x="34" y="38" width="13" height="9" rx="2" fill="none" stroke="#111" stroke-width="2.2"/>
           <rect x="53" y="38" width="13" height="9" rx="2" fill="none" stroke="#111" stroke-width="2.2"/>
           <line x1="47" y1="42" x2="53" y2="42" stroke="#111" stroke-width="2.2"/>`
        : ``;

    return `
    <svg viewBox="0 0 100 100" width="100%" height="100%">
      <rect width="100" height="100" fill="#151920"/>
      <circle cx="50" cy="50" r="44" fill="${player.color}" opacity="0.16"/>
      <path d="M16 98 C20 73, 80 73, 84 98 Z" fill="${player.jersey}" stroke="#111" stroke-width="2.5"/>
      <path d="M42 74 L50 86 L58 74" fill="none" stroke="#fff" stroke-width="2"/>
      <rect x="42" y="59" width="16" height="16" rx="6" fill="${player.skin}"/>
      <ellipse cx="50" cy="44" rx="20" ry="23" fill="${player.skin}" stroke="#111" stroke-width="2.5"/>
      ${hairShapes[player.hairStyle] || hairShapes.short}
      ${beardShapes[player.beard] || ""}
      <circle cx="41" cy="43" r="2.6" fill="#111"/>
      <circle cx="59" cy="43" r="2.6" fill="#111"/>
      <path d="M35 37 L46 39 M54 39 L65 37" stroke="#111" stroke-width="2.3" stroke-linecap="round"/>
      ${glassesSvg}
      <path d="M43 54 Q50 58 57 54" fill="none" stroke="#111" stroke-width="2.3" stroke-linecap="round"/>
    </svg>`;
}

function buildPlayerCardHtml(player) {
    return `
      <div class="player-trading-card ${player.isHuman ? "is-human" : ""}" style="--card-accent: ${player.color};">
        <div class="ptc-top">
          <span class="ptc-seed">${player.isHuman ? "SPIELER" : `SEED #${player.seed}`}</span>
          <span class="ptc-club-badge">${renderClubEmblemSvg(player.emblem, player.color, 18)} ${player.style}</span>
        </div>
        <div class="ptc-body">
          <div class="ptc-avatar-wrap">${renderComicAvatarSvg(player)}</div>
          <div class="ptc-info">
            <div class="ptc-name">${player.name}</div>
            <div class="ptc-nick">"${player.nick}"</div>
            <div class="ptc-stats-row">
              <span class="ptc-pill">${player.isHuman ? "DEIN BOARD" : `~${player.avg} AVG`}</span>
              <span class="ptc-pill" style="color: ${player.color};">501 D-OUT</span>
            </div>
          </div>
        </div>
      </div>
    `;
}

/* ---------- Bot-Roster & Averages ---------- */
function getBotRosterWithAverages(difficulty) {
    const savedCustom = JSON.parse(localStorage.getItem("tourCustomBots") || "null");
    const baseList = Array.isArray(savedCustom) && savedCustom.length === 15 ? savedCustom : DEFAULT_TOUR_BOTS;
    const range = DIFFICULTY_RANGES[difficulty] || DIFFICULTY_RANGES.amateur;

    return baseList.map(bot => {
        const calcAvg = Math.round(range.min + bot.rating * (range.max - range.min));
        return {
            ...bot,
            isHuman: false,
            avg: calcAvg
        };
    });
}

function getHumanParticipant() {
    const name = (document.getElementById("humanNameInput")?.value || tourSetup.humanName || "DU").trim() || "DU";
    const nick = (document.getElementById("humanNickInput")?.value || tourSetup.humanNick || "THE CONTENDER").trim() || "THE CONTENDER";
    return {
        id: "human",
        seed: 16,
        isHuman: true,
        name,
        nick,
        style: "Cowtails",
        avg: 0,
        color: "#4cd987",
        emblem: "star"
    };
}

function refreshSetupPreview() {
    const bots = getBotRosterWithAverages(tourSetup.difficulty);
    const human = getHumanParticipant();
    const all16 = [human, ...bots];
    const grid = document.getElementById("setupCardsPreview");
    if (grid) {
        grid.innerHTML = all16.map(p => buildPlayerCardHtml(p)).join("");
    }
    const prize = Number(localStorage.getItem("tourCareerPrize") || "0");
    const prizeEl = document.getElementById("careerPrizeDisplay");
    if (prizeEl) prizeEl.textContent = `£${prize.toLocaleString("de-DE")}`;
}

function updateLastTourButtonVisibility() {
    const btn = document.getElementById("viewLastTourBtn");
    if (!btn) return;
    btn.style.display = localStorage.getItem("lastCompletedX01Tournament") ? "inline-flex" : "none";
}

function selectTourFormat(fmt, el) {
    tourSetup.format = fmt;
    el.parentElement.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
}

function selectDifficulty(diff, el) {
    tourSetup.difficulty = diff;
    el.parentElement.querySelectorAll(".choice-tile").forEach(c => c.classList.remove("selected"));
    el.classList.add("selected");
    refreshSetupPreview();
}

/* ---------- Bot-Roster Modal ---------- */
function openRosterModal() {
    const bots = getBotRosterWithAverages(tourSetup.difficulty);
    const grid = document.getElementById("rosterEditorGrid");
    grid.innerHTML = bots.map((b, idx) => `
      <div class="roster-edit-item">
        <div class="ptc-avatar-wrap" style="width: 68px; height: 68px; --card-accent: ${b.color};">
          ${renderComicAvatarSvg(b)}
        </div>
        <div class="roster-edit-fields">
          <div style="font-size: 12px; color: ${b.color}; font-weight: 700;">SEED #${b.seed} • Aktuell ~${b.avg} AVG</div>
          <input type="text" id="editBotName_${idx}" value="${b.name}" placeholder="Name">
          <input type="text" id="editBotNick_${idx}" value="${b.nick}" placeholder="Spitzname">
        </div>
      </div>
    `).join("");
    document.getElementById("rosterModal").classList.add("open");
}

function closeRosterModal() {
    document.getElementById("rosterModal").classList.remove("open");
}

function saveBotRosterEdits() {
    const savedCustom = JSON.parse(localStorage.getItem("tourCustomBots") || "null");
    const baseList = Array.isArray(savedCustom) && savedCustom.length === 15
        ? savedCustom
        : JSON.parse(JSON.stringify(DEFAULT_TOUR_BOTS));

    baseList.forEach((b, idx) => {
        const nVal = document.getElementById(`editBotName_${idx}`)?.value.trim();
        const kVal = document.getElementById(`editBotNick_${idx}`)?.value.trim();
        if (nVal) b.name = nVal;
        if (kVal) b.nick = kVal;
    });

    localStorage.setItem("tourCustomBots", JSON.stringify(baseList));
    closeRosterModal();
    refreshSetupPreview();
    if (activeTour) {
        baseList.forEach(b => {
            if (activeTour.participants[b.id]) {
                activeTour.participants[b.id].name = b.name;
                activeTour.participants[b.id].nick = b.nick;
            }
        });
        saveActiveTournament();
        renderTourHub();
    }
}

function resetBotRosterDefaults() {
    localStorage.removeItem("tourCustomBots");
    if (activeTour) {
        DEFAULT_TOUR_BOTS.forEach(b => {
            if (activeTour.participants[b.id]) {
                activeTour.participants[b.id].name = b.name;
                activeTour.participants[b.id].nick = b.nick;
            }
        });
        saveActiveTournament();
    }
    openRosterModal();
    refreshSetupPreview();
    if (activeTour) renderTourHub();
}

/* ---------- Turnier-Erstellung & Struktur ---------- */
function getRoundTargets(format, scale) {
    const mult = scale === "short" ? -1 : (scale === "long" ? 1 : 0);
    const clamp = (v) => Math.max(1, v + mult);

    if (format === "wc_sets") {
        return {
            isSetMode: true,
            legsPerSet: 3,
            rounds: [
                { name: "ACHTELFINALE", target: clamp(2) },
                { name: "VIERTELFINALE", target: clamp(3) },
                { name: "HALBFINALE", target: clamp(4) },
                { name: "WM-FINALE", target: clamp(5) }
            ]
        };
    }

    return {
        isSetMode: false,
        legsPerSet: 1,
        groupTarget: clamp(3),
        rounds: [
            { name: "ACHTELFINALE", target: clamp(3) },
            { name: "VIERTELFINALE", target: clamp(4) },
            { name: "HALBFINALE", target: clamp(5) },
            { name: "FINALE", target: clamp(6) }
        ]
    };
}

function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function createAndStartTournament() {
    callCaller("unlock");

    tourSetup.humanName = (document.getElementById("humanNameInput").value || "DU").trim() || "DU";
    tourSetup.humanNick = (document.getElementById("humanNickInput").value || "THE CONTENDER").trim() || "THE CONTENDER";
    tourSetup.lengthScale = document.getElementById("lengthScaleSelect").value || "standard";

    const human = getHumanParticipant();
    const bots = getBotRosterWithAverages(tourSetup.difficulty);
    const participants = [human, ...bots];
    const pMap = {};
    participants.forEach(p => { pMap[p.id] = p; });

    const targets = getRoundTargets(tourSetup.format, tourSetup.lengthScale);
    const formatTitles = {
        et_ko: "EUROPEAN TOUR CHAMPIONSHIP",
        grand_slam: "GRAND SLAM OF DARTS",
        wc_sets: "WORLD DARTS CHAMPIONSHIP (SET-MODUS)"
    };

    const tour = {
        id: Date.now(),
        title: formatTitles[tourSetup.format],
        format: tourSetup.format,
        difficulty: tourSetup.difficulty,
        isSetMode: targets.isSetMode,
        legsPerSet: targets.legsPerSet,
        participants: pMap,
        stage: tourSetup.format === "grand_slam" ? "groups" : "ko",
        groups: [],
        koRounds: [],
        userStats: {
            matchesPlayed: 0,
            matchesWon: 0,
            totalPoints: 0,
            totalDarts: 0,
            count180: 0,
            bestCheckout: 0,
            earnedPrize: 0,
            matchHistory: []
        },
        championId: null
    };

    if (tourSetup.format === "grand_slam") {
        const topSeeds = [bots[0], bots[1], bots[2], bots[3]];
        const midSeeds = shuffleArray([bots[4], bots[5], bots[6], bots[7]]);
        const lowSeeds = shuffleArray([bots[8], bots[9], bots[10], bots[11]]);
        const unseeded = shuffleArray([human, bots[12], bots[13], bots[14]]);
        const groupLetters = ["A", "B", "C", "D"];

        tour.groups = groupLetters.map((letter, gIdx) => {
            const members = [topSeeds[gIdx].id, midSeeds[gIdx].id, lowSeeds[gIdx].id, unseeded[gIdx].id];
            const pairings = [
                [0, 1], [2, 3],
                [0, 2], [1, 3],
                [0, 3], [1, 2]
            ];
            const matches = pairings.map((pair, mIdx) => ({
                id: `G${letter}_M${mIdx + 1}`,
                phaseName: `GRUPPE ${letter}`,
                p1Id: members[pair[0]],
                p2Id: members[pair[1]],
                p1Score: 0,
                p2Score: 0,
                winnerId: null,
                target: targets.groupTarget,
                isSetMode: false,
                legsPerSet: 1
            }));
            return { name: `Gruppe ${letter}`, memberIds: members, matches };
        });

        tour.koRounds = [
            {
                name: "VIERTELFINALE",
                matches: Array.from({ length: 4 }, (_, i) => ({
                    id: `QF_${i + 1}`,
                    phaseName: "VIERTELFINALE",
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[1].target,
                    isSetMode: false,
                    legsPerSet: 1
                }))
            },
            {
                name: "HALBFINALE",
                matches: Array.from({ length: 2 }, (_, i) => ({
                    id: `SF_${i + 1}`,
                    phaseName: "HALBFINALE",
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[2].target,
                    isSetMode: false,
                    legsPerSet: 1
                }))
            },
            {
                name: "FINALE",
                matches: [{
                    id: "FINAL_1",
                    phaseName: "FINALE",
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[3].target,
                    isSetMode: false,
                    legsPerSet: 1
                }]
            }
        ];
    } else {
        const unseededPool = shuffleArray([
            human.id,
            bots[8].id, bots[9].id, bots[10].id, bots[11].id, bots[12].id, bots[13].id, bots[14].id
        ]);
        const seedOrder = [0, 7, 4, 3, 2, 5, 6, 1];
        const r16Matches = seedOrder.map((sIdx, mIdx) => ({
            id: `R16_${mIdx + 1}`,
            phaseName: targets.rounds[0].name,
            p1Id: bots[sIdx].id,
            p2Id: unseededPool[mIdx],
            p1Score: 0,
            p2Score: 0,
            winnerId: null,
            target: targets.rounds[0].target,
            isSetMode: targets.isSetMode,
            legsPerSet: targets.legsPerSet
        }));

        tour.koRounds = [
            { name: targets.rounds[0].name, matches: r16Matches },
            {
                name: targets.rounds[1].name,
                matches: Array.from({ length: 4 }, (_, i) => ({
                    id: `QF_${i + 1}`,
                    phaseName: targets.rounds[1].name,
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[1].target,
                    isSetMode: targets.isSetMode,
                    legsPerSet: targets.legsPerSet
                }))
            },
            {
                name: targets.rounds[2].name,
                matches: Array.from({ length: 2 }, (_, i) => ({
                    id: `SF_${i + 1}`,
                    phaseName: targets.rounds[2].name,
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[2].target,
                    isSetMode: targets.isSetMode,
                    legsPerSet: targets.legsPerSet
                }))
            },
            {
                name: targets.rounds[3].name,
                matches: [{
                    id: "FINAL_1",
                    phaseName: targets.rounds[3].name,
                    p1Id: null,
                    p2Id: null,
                    p1Score: 0,
                    p2Score: 0,
                    winnerId: null,
                    target: targets.rounds[3].target,
                    isSetMode: targets.isSetMode,
                    legsPerSet: targets.legsPerSet
                }]
            }
        ];
    }

    activeTour = tour;
    saveActiveTournament();
    showTourHub();
}

function saveActiveTournament() {
    if (activeTour) {
        localStorage.setItem("activeX01Tournament", JSON.stringify(activeTour));
    }
}

function resumeSavedTournament() {
    const raw = localStorage.getItem("activeX01Tournament");
    if (!raw) return;
    activeTour = JSON.parse(raw);
    showTourHub();
}

function discardSavedTournament() {
    localStorage.removeItem("activeX01Tournament");
    document.getElementById("resumeTourBanner").style.display = "none";
}

function abortTournament() {
    if (confirm("Laufendes Turnier wirklich abbrechen?")) {
        localStorage.removeItem("activeX01Tournament");
        activeTour = null;
        resetToTourSetup();
    }
}

function resetToTourSetup() {
    document.getElementById("tourHubScreen").style.display = "none";
    document.getElementById("bullOffScreen").style.display = "none";
    document.getElementById("matchInterface").style.display = "none";
    document.getElementById("tourFinishScreen").style.display = "none";
    document.getElementById("tourSetupScreen").style.display = "block";
    refreshSetupPreview();
    updateLastTourButtonVisibility();
}

/* ---------- Bot-gegen-Bot Simulation ---------- */
function simulateSingleLegBotVsBot(avg1, avg2) {
    const darts1 = Math.max(12, Math.round((501 / Math.max(25, avg1)) * 3 + (Math.random() - 0.5) * 6));
    const darts2 = Math.max(12, Math.round((501 / Math.max(25, avg2)) * 3 + (Math.random() - 0.5) * 6));
    return darts1 <= darts2 ? 1 : 2;
}

function simulateBotMatchResult(match) {
    const p1 = activeTour.participants[match.p1Id];
    const p2 = activeTour.participants[match.p2Id];
    let s1 = 0, s2 = 0;

    while (s1 < match.target && s2 < match.target) {
        if (match.isSetMode) {
            let l1 = 0, l2 = 0;
            while (l1 < match.legsPerSet && l2 < match.legsPerSet) {
                if (simulateSingleLegBotVsBot(p1.avg, p2.avg) === 1) l1++;
                else l2++;
            }
            if (l1 > l2) s1++;
            else s2++;
        } else {
            if (simulateSingleLegBotVsBot(p1.avg, p2.avg) === 1) s1++;
            else s2++;
        }
    }

    match.p1Score = s1;
    match.p2Score = s2;
    match.winnerId = s1 > s2 ? p1.id : p2.id;
}

function computeGroupStandings(group) {
    const rows = group.memberIds.map(id => ({
        player: activeTour.participants[id],
        played: 0,
        won: 0,
        legsFor: 0,
        legsAgainst: 0,
        pts: 0
    }));
    const byId = {};
    rows.forEach(r => { byId[r.player.id] = r; });

    group.matches.forEach(m => {
        if (!m.winnerId) return;
        const r1 = byId[m.p1Id];
        const r2 = byId[m.p2Id];
        r1.played++;
        r2.played++;
        r1.legsFor += m.p1Score;
        r1.legsAgainst += m.p2Score;
        r2.legsFor += m.p2Score;
        r2.legsAgainst += m.p1Score;
        if (m.winnerId === m.p1Id) {
            r1.won++;
            r1.pts += 2;
        } else {
            r2.won++;
            r2.pts += 2;
        }
    });

    rows.sort((a, b) => {
        if (b.pts !== a.pts) return b.pts - a.pts;
        const diffA = a.legsFor - a.legsAgainst;
        const diffB = b.legsFor - b.legsAgainst;
        if (diffB !== diffA) return diffB - diffA;
        return b.legsFor - a.legsFor;
    });

    return rows;
}

function advanceTournamentProgression() {
    if (!activeTour) return;

    if (activeTour.stage === "groups") {
        const allGroupDone = activeTour.groups.every(g => g.matches.every(m => Boolean(m.winnerId)));
        if (allGroupDone) {
            const standings = activeTour.groups.map(g => computeGroupStandings(g));
            const qf = activeTour.koRounds[0].matches;
            qf[0].p1Id = standings[0][0].player.id; qf[0].p2Id = standings[1][1].player.id;
            qf[1].p1Id = standings[2][0].player.id; qf[1].p2Id = standings[3][1].player.id;
            qf[2].p1Id = standings[1][0].player.id; qf[2].p2Id = standings[0][1].player.id;
            qf[3].p1Id = standings[3][0].player.id; qf[3].p2Id = standings[2][1].player.id;
            activeTour.stage = "ko";
        }
    }

    if (activeTour.stage === "ko") {
        for (let r = 0; r < activeTour.koRounds.length - 1; r++) {
            const curMatches = activeTour.koRounds[r].matches;
            const nextMatches = activeTour.koRounds[r + 1].matches;
            for (let i = 0; i < nextMatches.length; i++) {
                const m1 = curMatches[i * 2];
                const m2 = curMatches[i * 2 + 1];
                if (m1 && m1.winnerId && !nextMatches[i].p1Id) nextMatches[i].p1Id = m1.winnerId;
                if (m2 && m2.winnerId && !nextMatches[i].p2Id) nextMatches[i].p2Id = m2.winnerId;
            }
        }

        const finalMatch = activeTour.koRounds[activeTour.koRounds.length - 1].matches[0];
        if (finalMatch && finalMatch.winnerId) {
            activeTour.championId = finalMatch.winnerId;
            activeTour.stage = "completed";
        }
    }

    saveActiveTournament();
}

function findNextPlayableUserMatch() {
    if (!activeTour || activeTour.stage === "completed") return null;

    if (activeTour.stage === "groups") {
        for (let gIdx = 0; gIdx < activeTour.groups.length; gIdx++) {
            const m = activeTour.groups[gIdx].matches.find(
                x => !x.winnerId && (x.p1Id === "human" || x.p2Id === "human")
            );
            if (m) return { scope: "group", groupIndex: gIdx, match: m };
        }
    }

    if (activeTour.stage === "ko") {
        for (let rIdx = 0; rIdx < activeTour.koRounds.length; rIdx++) {
            const m = activeTour.koRounds[rIdx].matches.find(
                x => !x.winnerId && x.p1Id && x.p2Id && (x.p1Id === "human" || x.p2Id === "human")
            );
            if (m) return { scope: "ko", roundIndex: rIdx, match: m };
        }
    }

    return null;
}

function simulateAllRemainingBotMatches() {
    if (!activeTour) return;

    if (activeTour.stage === "groups") {
        activeTour.groups.forEach(g => {
            g.matches.forEach(m => {
                if (!m.winnerId && m.p1Id !== "human" && m.p2Id !== "human") {
                    simulateBotMatchResult(m);
                }
            });
        });
        advanceTournamentProgression();
    }

    if (activeTour.stage === "ko") {
        for (let r = 0; r < activeTour.koRounds.length; r++) {
            activeTour.koRounds[r].matches.forEach(m => {
                if (!m.winnerId && m.p1Id && m.p2Id && m.p1Id !== "human" && m.p2Id !== "human") {
                    simulateBotMatchResult(m);
                }
            });
            advanceTournamentProgression();
        }
    }

    renderTourHub();
}

/* ---------- KO-Turnierbaum Rendering ---------- */
function renderBracketTreeHtml(tour) {
    const humanLiveAvg = tour.userStats && tour.userStats.totalDarts > 0
        ? ((tour.userStats.totalPoints / tour.userStats.totalDarts) * 3).toFixed(1)
        : "0.0";

    return tour.koRounds.map((round, rIdx) => {
        const isFinalRound = rIdx === tour.koRounds.length - 1;
        const sampleDist = round.matches[0]
            ? (round.matches[0].isSetMode ? `Ft${round.matches[0].target} Sets` : `Ft${round.matches[0].target} Legs`)
            : "";

        return `
        <div class="bracket-round-col">
          <div class="bracket-round-title">
            <span>${isFinalRound ? "🏆 " : ""}${round.name}</span>
            <span style="font-size: 12px; color: var(--cream-dim);">${sampleDist}</span>
          </div>
          <div class="bracket-round-matches">
            ${round.matches.map(m => {
                const p1 = m.p1Id ? tour.participants[m.p1Id] : null;
                const p2 = m.p2Id ? tour.participants[m.p2Id] : null;
                const isUser = m.p1Id === "human" || m.p2Id === "human";
                const hasWinner = Boolean(m.winnerId);
                const statusBadge = hasWinner
                    ? "BEENDET"
                    : (p1 && p2 ? (isUser ? "DEIN MATCH" : "BEREIT") : "WARTE AUF SIEGER");

                const renderRow = (player, score, isWin, isLoss) => {
                    const avgLabel = player
                        ? (player.isHuman ? `(${humanLiveAvg} AVG)` : `(${player.avg} AVG)`)
                        : "";
                    return `
                      <div class="bm-row ${isWin ? "winner-row" : ""} ${isLoss ? "loser-row" : ""}">
                        <div class="bm-player ${isWin ? "winner" : ""}">
                          ${player ? `<div class="bm-mini-ava" style="--p-color: ${player.color};">${renderComicAvatarSvg(player)}</div>` : ""}
                          ${player ? `<span class="bm-seed-tag">${player.isHuman ? "DU" : `#${player.seed}`}</span>` : ""}
                          <span class="bm-name-text">${player ? `${player.name} ${avgLabel}` : "TBD"}</span>
                        </div>
                        <span class="bm-score">${p1 && p2 ? score : "-"}</span>
                      </div>
                    `;
                };

                return `
                  <div class="bracket-match-slot">
                    <div class="bracket-match-box ${isUser ? "user-match" : ""} ${isFinalRound ? "final-match" : ""}">
                      <div class="bm-meta">
                        <span>${m.id.replace("_", " ")}</span>
                        <span style="color: ${isUser && !hasWinner ? "var(--accent-green-bright)" : "var(--cream-dim)"};">${statusBadge}</span>
                      </div>
                      ${renderRow(p1, m.p1Score, hasWinner && m.winnerId === m.p1Id, hasWinner && m.winnerId !== m.p1Id)}
                      ${renderRow(p2, m.p2Score, hasWinner && m.winnerId === m.p2Id, hasWinner && m.winnerId !== m.p2Id)}
                    </div>
                  </div>
                `;
            }).join("")}
          </div>
        </div>
      `;
    }).join("");
}

/* ---------- Turnier-Hub UI ---------- */
function showTourHub() {
    advanceTournamentProgression();
    document.getElementById("tourSetupScreen").style.display = "none";
    document.getElementById("bullOffScreen").style.display = "none";
    document.getElementById("matchInterface").style.display = "none";
    document.getElementById("tourFinishScreen").style.display = "none";
    document.getElementById("tourHubScreen").style.display = "block";
    renderTourHub();
}

function backToTourHub() {
    showTourHub();
}

function renderTourHub() {
    if (!activeTour) return;

    document.getElementById("hubTourTitle").textContent = activeTour.title;
    const diffLabels = { amateur: "CHALLENGER / AMATEUR", pro: "PRO TOUR CARD", premier: "PREMIER LEAGUE" };
    document.getElementById("hubTourSub").textContent =
        `${diffLabels[activeTour.difficulty]} • 501 DOUBLE OUT • ${activeTour.isSetMode ? "SET-MODUS" : "LEG-MODUS"}`;

    const nextUser = findNextPlayableUserMatch();
    const heroCard = document.getElementById("nextMatchHeroCard");

    if (activeTour.stage === "completed") {
        const champ = activeTour.participants[activeTour.championId];
        heroCard.innerHTML = `
          <div class="sec-label" style="text-align: center; color: var(--accent-gold);">TURNIER ABGESCHLOSSEN</div>
          <h2 style="font-family: 'Cinzel', serif; font-size: 30px; margin: 8px 0 14px;">SIEGER: ${champ.name.toUpperCase()}</h2>
          <button type="button" class="next-turn-btn" onclick="openTournamentFinishScreen(false)">Siegerehrung &amp; Stats öffnen</button>
        `;
    } else if (nextUser) {
        const m = nextUser.match;
        const oppId = m.p1Id === "human" ? m.p2Id : m.p1Id;
        const human = activeTour.participants.human;
        const opp = activeTour.participants[oppId];
        const distLabel = m.isSetMode ? `First to ${m.target} Sets (à ${m.legsPerSet} Legs)` : `First to ${m.target} Legs`;

        heroCard.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <span class="sec-label" style="margin: 0; color: var(--accent-green-bright);">DEIN NÄCHSTES TURNIERMATCH • ${m.phaseName}</span>
            <span style="font-size: 15px; font-weight: 700; color: var(--accent-gold);">${distLabel}</span>
          </div>
          <div class="hero-duel-grid">
            ${buildPlayerCardHtml(human)}
            <div class="hero-vs">VS</div>
            ${buildPlayerCardHtml(opp)}
          </div>
          <button type="button" class="start-btn" onclick="launchNextUserTourMatch()">MATCH STARTEN (PDC BULL-OFF)</button>
        `;
    } else {
        heroCard.innerHTML = `
          <div class="sec-label" style="text-align: center; color: var(--accent-gold);">DU BIST AUSGESCHIEDEN – RESTLICHE TURNIERSPIELE LAUFEN</div>
          <p style="color: var(--cream-dim); margin: 10px 0 16px;">Simuliere die übrigen Partien bis zum Finale, um den Turniersieger zu ermitteln.</p>
          <button type="button" class="next-turn-btn" onclick="simulateAllRemainingBotMatches()">Restliches Turnier simulieren →</button>
        `;
    }

    const groupsSec = document.getElementById("groupsSection");
    if (activeTour.format === "grand_slam") {
        groupsSec.style.display = "block";
        document.getElementById("groupsGrid").innerHTML = activeTour.groups.map(g => {
            const standings = computeGroupStandings(g);
            return `
              <div class="group-box">
                <div style="font-weight: 700; font-size: 18px; color: var(--accent-gold);">${g.name.toUpperCase()}</div>
                <table class="group-table">
                  <thead>
                    <tr>
                      <th>Spieler</th>
                      <th>Sp.</th>
                      <th>S</th>
                      <th>Legs</th>
                      <th>Diff</th>
                      <th>Pkt</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${standings.map((r, idx) => `
                      <tr class="${idx < 2 ? "group-qual" : ""}">
                        <td style="color: ${r.player.isHuman ? "var(--accent-green-bright)" : "var(--cream)"};">
                          ${r.player.name} <span style="font-size: 12px; color: var(--cream-dim);">(${r.player.isHuman ? "DU" : `~${r.player.avg}`})</span>
                        </td>
                        <td>${r.played}</td>
                        <td>${r.won}</td>
                        <td>${r.legsFor}:${r.legsAgainst}</td>
                        <td>${r.legsFor - r.legsAgainst >= 0 ? "+" : ""}${r.legsFor - r.legsAgainst}</td>
                        <td style="color: var(--accent-gold);">${r.pts}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `;
        }).join("");
    } else {
        groupsSec.style.display = "none";
    }

    const bracketEl = document.getElementById("bracketContainer");
    bracketEl.innerHTML = renderBracketTreeHtml(activeTour);
}

/* ---------- Live-Match im Turnier starten ---------- */
function launchNextUserTourMatch() {
    const nextUser = findNextPlayableUserMatch();
    if (!nextUser) return;

    callCaller("unlock");

    currentMatchRef = nextUser;
    const m = nextUser.match;
    const oppId = m.p1Id === "human" ? m.p2Id : m.p1Id;
    const opp = activeTour.participants[oppId];
    const human = activeTour.participants.human;

    userUndoStack = [];
    matchState.isSetMode = m.isSetMode;
    matchState.targetLegs = m.target;
    matchState.targetSets = m.target;
    matchState.legsPerSet = m.legsPerSet || 3;

    matchState.userSets = 0;
    matchState.botSets = 0;
    matchState.userLegs = 0;
    matchState.botLegs = 0;

    matchState.userTotalPoints = 0;
    matchState.userTotalDarts = 0;
    matchState.botTotalPoints = 0;
    matchState.botTotalDarts = 0;
    matchState.lastBoardThrowsCount = 0;
    matchState.awaitingLegTakeout = false;
    matchState.awaitingEndTakeout = false;
    matchState.opponent = opp;

    document.getElementById("tourHubScreen").style.display = "none";

    document.getElementById("userCardHeader").innerHTML = `
      <div class="live-mini-avatar" style="--card-accent: ${human.color};">${renderComicAvatarSvg(human)}</div>
      <div>
        <div style="font-size: 18px; font-weight: 700;">${human.name.toUpperCase()}</div>
        <div style="font-size: 13px; color: var(--accent-green-bright); font-weight: 700;">"${human.nick}"</div>
      </div>
    `;

    document.getElementById("botCardHeader").innerHTML = `
      <div class="live-mini-avatar" style="--card-accent: ${opp.color};">${renderComicAvatarSvg(opp)}</div>
      <div>
        <div style="font-size: 18px; font-weight: 700;">${opp.name.toUpperCase()} (${opp.avg} AVG)</div>
        <div style="font-size: 13px; color: ${opp.color}; font-weight: 700;">"${opp.nick}"</div>
      </div>
    `;

    startBullOffPhase(human, opp);
}

/* ---------- PDC Bull-Off (< 3.0 mm Stechen + Pflicht-Takeout vor Matchstart) ---------- */
function startBullOffPhase(human, opp) {
    matchState.phase = "bull_off";
    matchState.bullStep = "user_throw";
    matchState.userBullMm = null;
    matchState.botBullMm = null;
    matchState.waitingForTakeout = false;

    document.getElementById("bullOffScreen").style.display = "block";
    document.getElementById("bullOffOutcome").textContent = "";
    document.getElementById("bullOffInstruction").textContent = `${human.name}: Wirf 1 Dart auf das Bullseye!`;

    document.getElementById("bullCardUser").innerHTML = `
      <div style="font-weight: 700; font-size: 18px; margin-bottom: 8px;">${human.name.toUpperCase()}</div>
      <div id="bullUserResult" style="font-size: 26px; font-weight: 700; color: var(--accent-gold);">-</div>
    `;

    document.getElementById("bullCardBot").innerHTML = `
      <div style="font-weight: 700; font-size: 18px; margin-bottom: 8px;">${opp.name.toUpperCase()} (${opp.avg})</div>
      <div id="bullBotResult" style="font-size: 26px; font-weight: 700; color: var(--accent-gold);">-</div>
    `;
}

function evaluateBullDartResult(dart, parsed) {
    const rawX = typeof dart.coordsX === "number" ? dart.coordsX : (Array.isArray(dart.coords) ? dart.coords[0] : null);
    const rawY = typeof dart.coordsY === "number" ? dart.coordsY : (Array.isArray(dart.coords) ? dart.coords[1] : null);
    let distMm = 45.0;

    if (typeof rawX === "number" && typeof rawY === "number") {
        distMm = Number((Math.hypot(rawX, rawY) * 170).toFixed(1));
    } else if (parsed.num === 25 && parsed.mult === 2) {
        distMm = Number((Math.random() * 6.0).toFixed(1));
    } else if (parsed.num === 25) {
        distMm = Number((6.5 + Math.random() * 9.0).toFixed(1));
    } else {
        distMm = Number((22 + Math.random() * 60).toFixed(1));
    }

    let label = `${distMm.toFixed(1)} mm (${parsed.rawName})`;
    if (distMm <= 6.35) label = `DBULL (${distMm.toFixed(1)} mm)`;
    else if (distMm <= 16.0) label = `SBULL (${distMm.toFixed(1)} mm)`;

    return { distMm, label };
}

function processBullDart(dart) {
    const parsed = parseDartData(dart);
    const { distMm, label } = evaluateBullDartResult(dart, parsed);
    matchState.userBullMm = distMm;
    document.getElementById("bullUserResult").textContent = label;

    const skill = Math.min(1, Math.max(0.15, matchState.opponent.avg / 100));
    const r = Math.random();
    let botMm = r < skill * 0.25
        ? Number((Math.random() * 6.35).toFixed(1))
        : (r < skill * 0.6 ? Number((6.5 + Math.random() * 9.5).toFixed(1)) : Number((17 + (1 - skill) * 45 + Math.random() * 22).toFixed(1)));

    let botLabel = `${botMm.toFixed(1)} mm`;
    if (botMm <= 6.35) botLabel = `DBULL (${botMm.toFixed(1)} mm)`;
    else if (botMm <= 16.0) botLabel = `SBULL (${botMm.toFixed(1)} mm)`;

    matchState.botBullMm = botMm;
    document.getElementById("bullBotResult").textContent = botLabel;

    const diffMm = Math.abs(matchState.userBullMm - matchState.botBullMm);
    if (diffMm < 3.0) {
        document.getElementById("bullOffOutcome").textContent = `Differenz ${diffMm.toFixed(1)} mm (< 3.0 mm) – Stechen!`;
        matchState.bullStep = "pdc_takeout";
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("bullOffInstruction").textContent = "PDC-Regel: Pfeil ziehen für das Stechen!";
        return;
    }

    const userWon = matchState.userBullMm < matchState.botBullMm;
    matchState.legStarter = userWon ? "user" : "bot";
    matchState.bullStep = "end_takeout";
    matchState.waitingForTakeout = true;
    updateBoardBadge("takeout", true);

    document.getElementById("bullOffOutcome").textContent = userWon
        ? `${activeTour.participants.human.name} gewinnt das Ausbullen (${matchState.userBullMm.toFixed(1)} mm) und wirft an!`
        : `${matchState.opponent.name} gewinnt das Ausbullen (${matchState.botBullMm.toFixed(1)} mm) und wirft an!`;
    document.getElementById("bullOffInstruction").textContent =
        "Bitte Pfeil ziehen – danach startet das Match!";
}

/* ---------- X01 501 Double Out Leg-Logik im Turnier ---------- */
function beginNewTourLeg(starter, requireTakeout) {
    callCaller("clear");

    userUndoStack = [];
    matchState.phase = "playing";
    matchState.activePlayer = starter;
    matchState.roundNumber = 1;
    matchState.userRemaining = 501;
    matchState.botRemaining = 501;
    matchState.userLegPoints = 0;
    matchState.userLegDarts = 0;
    matchState.botLegPoints = 0;
    matchState.botLegDarts = 0;
    matchState.botLastDartsLabels = ["-", "-", "-"];
    matchState.chalkUserRows = [];
    matchState.chalkBotRows = [];
    matchState.currentTurnDarts = [];
    matchState.turnBusted = false;
    matchState.turnStartRemaining = 501;
    matchState.lastBoardThrowsCount = 0;
    matchState.awaitingLegTakeout = false;

    const m = currentMatchRef.match;
    const dist = m.isSetMode ? `FIRST TO ${m.target} SETS (À ${m.legsPerSet} LEGS)` : `FIRST TO ${m.target} LEGS`;
    document.getElementById("matchRoundBadge").textContent = `${m.phaseName} • 501 DOUBLE OUT • ${dist}`;
    document.getElementById("matchInterface").style.display = "block";
    updateTourScoreboardUI();

    if (requireTakeout) {
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "Bitte Pfeil ziehen – dann startet dein Anwurf!";
    } else if (starter === "bot") {
        matchState.waitingForTakeout = false;
        updateBoardBadge("ready", false);
        document.getElementById("turnStatusMessage").textContent = `${matchState.opponent.name} hat Anwurf...`;
        setTimeout(() => executeTourBotTurn(), 800);
    } else {
        matchState.waitingForTakeout = false;
        updateBoardBadge("ready", false);
        document.getElementById("turnStatusMessage").textContent = "Dein Zug – wirf deine 3 Darts";
    }
}

function pushTourUndoSnapshot() {
    if (matchState.phase !== "playing") return;
    const snap = JSON.parse(JSON.stringify(matchState));
    snap.waitingForTakeout = false;
    snap.awaitingLegTakeout = false;
    snap.awaitingEndTakeout = false;
    userUndoStack.push(snap);
    if (userUndoStack.length > 40) userUndoStack.shift();
}

function undoLastUserThrow() {
    if (matchState.phase !== "playing" || userUndoStack.length === 0) return;
    const prev = userUndoStack.pop();
    const keepCount = matchState.lastBoardThrowsCount;
    matchState = prev;
    matchState.waitingForTakeout = false;
    matchState.awaitingLegTakeout = false;
    matchState.lastBoardThrowsCount = Math.max(0, keepCount - 1);
    closeCorrection();
    updateBoardBadge("ready", false);
    updateTourScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = "Letzter Wurf zurückgesetzt.";
}

function confirmManualTurnAdvance() {
    if (matchState.phase !== "playing" || matchState.activePlayer !== "user" || matchState.awaitingLegTakeout) return;
    if (!matchState.turnBusted && matchState.currentTurnDarts.length > 0 && matchState.currentTurnDarts.length < 3) {
        const scored = matchState.turnStartRemaining - matchState.userRemaining;
        const darts = matchState.currentTurnDarts.length;
        matchState.userLegPoints += scored;
        matchState.userLegDarts += darts;
        matchState.userTotalPoints += scored;
        matchState.userTotalDarts += darts;
        activeTour.userStats.totalPoints += scored;
        activeTour.userStats.totalDarts += darts;
        matchState.userLastTurnText = String(scored);
        matchState.chalkUserRows.push({ pointsText: String(scored), scoreAfter: matchState.userRemaining, dartsTotal: matchState.userLegDarts, isFinish: false });
        callCaller("turn", scored, matchState.userRemaining);
    }
    matchState.waitingForTakeout = false;
    matchState.lastBoardThrowsCount = 0;
    closeCorrection();
    switchToTourBotTurn();
}

function processHumanTourDart(dart, skipSnapshot = false) {
    callCaller("unlock");
    if (!skipSnapshot) pushTourUndoSnapshot();
    const parsed = parseDartData(dart);
    const remBefore = matchState.userRemaining;
    const tentative = remBefore - parsed.points;
    let isBust = false;
    let isCheckout = false;

    if (tentative < 0 || tentative === 1) isBust = true;
    else if (tentative === 0) {
        if (parsed.mult !== 2) isBust = true;
        else isCheckout = true;
    }

    matchState.currentTurnDarts.push({
        rawName: parsed.rawName,
        num: parsed.num,
        mult: parsed.mult,
        points: parsed.points,
        bust: isBust
    });

    if (isBust) {
        const used = matchState.currentTurnDarts.length;
        matchState.turnBusted = true;
        matchState.userRemaining = matchState.turnStartRemaining;
        matchState.userLegDarts += used;
        matchState.userTotalDarts += used;
        activeTour.userStats.totalDarts += used;
        matchState.userLastTurnText = "BUST";
        matchState.chalkUserRows.push({ pointsText: "BUST", scoreAfter: matchState.userRemaining, dartsTotal: matchState.userLegDarts, isFinish: false });
        callCaller("bust");
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "BUST! Bitte Pfeile ziehen";
        updateTourScoreboardUI();
        return;
    }

    matchState.userRemaining = tentative;
    updateTourScoreboardUI();

    if (isCheckout) {
        const used = matchState.currentTurnDarts.length;
        const scored = matchState.turnStartRemaining;
        matchState.userLegPoints += scored;
        matchState.userLegDarts += used;
        matchState.userTotalPoints += scored;
        matchState.userTotalDarts += used;
        activeTour.userStats.totalPoints += scored;
        activeTour.userStats.totalDarts += used;
        if (scored > activeTour.userStats.bestCheckout) activeTour.userStats.bestCheckout = scored;
        if (scored === 180) activeTour.userStats.count180++;
        matchState.userLastTurnText = `${scored} (Check)`;
        matchState.chalkUserRows.push({ pointsText: String(scored), scoreAfter: 0, dartsTotal: matchState.userLegDarts, isFinish: true });
        callCaller("gameShot");
        handleTourLegWon("user");
        return;
    }

    if (matchState.currentTurnDarts.length === 3) {
        const scored = matchState.turnStartRemaining - tentative;
        matchState.userLegPoints += scored;
        matchState.userLegDarts += 3;
        matchState.userTotalPoints += scored;
        matchState.userTotalDarts += 3;
        activeTour.userStats.totalPoints += scored;
        activeTour.userStats.totalDarts += 3;
        if (scored === 180) activeTour.userStats.count180++;
        matchState.userLastTurnText = String(scored);
        matchState.chalkUserRows.push({ pointsText: String(scored), scoreAfter: matchState.userRemaining, dartsTotal: matchState.userLegDarts, isFinish: false });
        callCaller("turn", scored, matchState.userRemaining);
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = `Aufnahme: ${scored} Pkt. – Pfeile ziehen`;
        updateTourScoreboardUI();
    }
}

function switchToTourBotTurn() {
    pushTourUndoSnapshot();
    matchState.activePlayer = "bot";
    matchState.currentTurnDarts = [];
    if (matchState.waitingForTakeout || matchState.lastBoardThrowsCount > 0) {
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        updateTourScoreboardUI();
        document.getElementById("turnStatusMessage").textContent = `Bitte Pfeile ziehen – danach wirft ${matchState.opponent.name}!`;
        return;
    }
    updateTourScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = `${matchState.opponent.name} wirft...`;
    setTimeout(() => executeTourBotTurn(), 750);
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

function executeTourBotTurn() {
    if (matchState.phase !== "playing" || matchState.activePlayer !== "bot" || matchState.waitingForTakeout || matchState.awaitingLegTakeout) return;

    const startRem = matchState.botRemaining;
    let rem = startRem;
    let dartsUsed = 0;
    let checkedOut = false;
    let busted = false;
    const labels = [];

    const avg = matchState.opponent.avg;
    const skill = Math.min(0.95, Math.max(0.15, avg / 105));

    for (let d = 1; d <= 3; d++) {
        dartsUsed = d;
        if (rem <= 170 && CHECKOUT_GUIDE[rem]) {
            const checkProb = rem <= 40 ? skill * 0.42 : (rem <= 100 ? skill * 0.24 : skill * 0.1);
            if (Math.random() < checkProb) {
                const parts = CHECKOUT_GUIDE[rem].split(" ");
                labels.push(parts[parts.length - 1] || formatPointsAsDartLabel(rem, true));
                rem = 0;
                checkedOut = true;
                break;
            } else {
                const step = rem > 40 ? Math.min(rem - 32, Math.round((avg / 3) * (0.7 + Math.random() * 0.6))) : 0;
                if (rem - step >= 2 && step > 0) {
                    rem -= step;
                    labels.push(formatPointsAsDartLabel(step, false));
                } else {
                    labels.push("MISS");
                }
            }
            continue;
        }

        const pts = Math.min(60, Math.max(0, Math.round((avg / 3) * (0.55 + Math.random() * 0.9))));
        const nextRem = rem - pts;
        if (nextRem < 0 || nextRem === 1) {
            busted = true;
            labels.push(formatPointsAsDartLabel(pts, false));
            rem = startRem;
            break;
        } else if (nextRem === 0) {
            if (Math.random() < skill * 0.35) {
                labels.push(formatPointsAsDartLabel(pts, true));
                rem = 0;
                checkedOut = true;
                break;
            } else {
                busted = true;
                labels.push(formatPointsAsDartLabel(pts, false));
                rem = startRem;
                break;
            }
        } else {
            rem = nextRem;
            labels.push(formatPointsAsDartLabel(pts, false));
        }
    }

    while (labels.length < 3) labels.push("-");
    matchState.botLastDartsLabels = labels;

    const scored = busted ? 0 : (startRem - rem);
    matchState.botRemaining = rem;
    matchState.botTotalPoints += scored;
    matchState.botTotalDarts += dartsUsed;
    matchState.botLegPoints += scored;
    matchState.botLegDarts += dartsUsed;
    matchState.botLastTurnText = busted ? "BUST" : (checkedOut ? `${scored} (Check)` : String(scored));
    matchState.chalkBotRows.push({ pointsText: busted ? "BUST" : String(scored), scoreAfter: rem, dartsTotal: matchState.botLegDarts, isFinish: checkedOut });
    updateTourScoreboardUI();

    if (checkedOut) {
        callCaller("gameShot");
        handleTourLegWon("bot");
        return;
    }

    if (busted) callCaller("bust");
    else callCaller("turn", scored, rem);

    if (matchState.legStarter === "user") matchState.roundNumber++;
    matchState.activePlayer = "user";
    matchState.turnStartRemaining = matchState.userRemaining;
    matchState.currentTurnDarts = [];
    matchState.turnBusted = false;
    matchState.lastBoardThrowsCount = 0;
    updateTourScoreboardUI();
    document.getElementById("turnStatusMessage").textContent = `${matchState.opponent.name} wirft ${scored} Pkt. – Dein Zug!`;
}

function handleTourLegWon(winner) {
    if (winner === "user") matchState.userLegs++;
    else matchState.botLegs++;

    let matchWonBy = null;
    if (matchState.isSetMode) {
        if (matchState.userLegs >= matchState.legsPerSet) {
            matchState.userSets++;
            matchState.userLegs = 0;
            matchState.botLegs = 0;
        } else if (matchState.botLegs >= matchState.legsPerSet) {
            matchState.botSets++;
            matchState.userLegs = 0;
            matchState.botLegs = 0;
        }
        if (matchState.userSets >= matchState.targetSets) matchWonBy = "user";
        else if (matchState.botSets >= matchState.targetSets) matchWonBy = "bot";
    } else {
        if (matchState.userLegs >= matchState.targetLegs) matchWonBy = "user";
        else if (matchState.botLegs >= matchState.targetLegs) matchWonBy = "bot";
    }

    updateTourScoreboardUI();

    if (matchWonBy) {
        finalizeTourUserMatch(matchWonBy);
        return;
    }

    matchState.legStarter = matchState.legStarter === "user" ? "bot" : "user";
    const whoName = winner === "user" ? activeTour.participants.human.name : matchState.opponent.name;

    if (winner === "user" || matchState.lastBoardThrowsCount > 0) {
        matchState.awaitingLegTakeout = true;
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent =
            `${whoName} checkt das Leg! Bitte Pfeile ziehen – danach startet das nächste Leg!`;
    } else {
        document.getElementById("turnStatusMessage").textContent =
            `${whoName} checkt das Leg! Nächstes Leg startet...`;
        setTimeout(() => beginNewTourLeg(matchState.legStarter, false), 1300);
    }
}

function finalizeTourUserMatch(winner) {
    const m = currentMatchRef.match;
    const humanIsP1 = m.p1Id === "human";
    const uScore = matchState.isSetMode ? matchState.userSets : matchState.userLegs;
    const bScore = matchState.isSetMode ? matchState.botSets : matchState.botLegs;

    m.p1Score = humanIsP1 ? uScore : bScore;
    m.p2Score = humanIsP1 ? bScore : uScore;
    m.winnerId = winner === "user" ? "human" : matchState.opponent.id;

    activeTour.userStats.matchesPlayed++;
    if (winner === "user") activeTour.userStats.matchesWon++;

    const matchAvg = matchState.userTotalDarts > 0
        ? ((matchState.userTotalPoints / matchState.userTotalDarts) * 3).toFixed(1)
        : "0.0";
    if (!Array.isArray(activeTour.userStats.matchHistory)) activeTour.userStats.matchHistory = [];
    activeTour.userStats.matchHistory.push({
        phase: m.phaseName,
        opponentName: matchState.opponent.name,
        opponentAvg: matchState.opponent.avg,
        userScore: uScore,
        oppScore: bScore,
        won: winner === "user",
        avg: matchAvg
    });

    if (currentMatchRef.scope === "group") {
        activeTour.groups.forEach(g => {
            g.matches.forEach(gm => {
                if (!gm.winnerId && gm.p1Id !== "human" && gm.p2Id !== "human") {
                    simulateBotMatchResult(gm);
                }
            });
        });
    } else if (currentMatchRef.scope === "ko") {
        const roundObj = activeTour.koRounds[currentMatchRef.roundIndex];
        roundObj.matches.forEach(km => {
            if (!km.winnerId && km.p1Id && km.p2Id && km.p1Id !== "human" && km.p2Id !== "human") {
                simulateBotMatchResult(km);
            }
        });
    }

    advanceTournamentProgression();

    if (winner === "user" && matchState.lastBoardThrowsCount > 0) {
        matchState.awaitingEndTakeout = true;
        matchState.waitingForTakeout = true;
        updateBoardBadge("takeout", true);
        document.getElementById("turnStatusMessage").textContent = "Match gewonnen! Bitte Pfeile ziehen...";
    } else {
        matchState.phase = "idle";
        if (activeTour.stage === "completed") openTournamentFinishScreen(false);
        else showTourHub();
    }
}

/* ---------- Turnier-Abschluss, Podium & Archiv ---------- */
function getTournamentPodium(tour) {
    const finalRound = tour.koRounds[tour.koRounds.length - 1];
    const finalMatch = finalRound?.matches[0];
    const champion = finalMatch?.winnerId ? tour.participants[finalMatch.winnerId] : null;

    let runnerUp = null;
    if (finalMatch && champion) {
        const runnerId = finalMatch.p1Id === champion.id ? finalMatch.p2Id : finalMatch.p1Id;
        runnerUp = tour.participants[runnerId] || null;
    }

    const semiRound = tour.koRounds[tour.koRounds.length - 2];
    const thirdPlacePlayers = [];
    if (semiRound) {
        semiRound.matches.forEach(sm => {
            if (sm.winnerId) {
                const loserId = sm.p1Id === sm.winnerId ? sm.p2Id : sm.p1Id;
                if (loserId && tour.participants[loserId]) {
                    thirdPlacePlayers.push(tour.participants[loserId]);
                }
            }
        });
    }

    return { champion, runnerUp, thirdPlacePlayers };
}

function getUserPlacementLabel(tour) {
    if (tour.championId === "human") return "🏆 TURNIERSIEGER (1. PLATZ)";
    const finalMatch = tour.koRounds[tour.koRounds.length - 1]?.matches[0];
    if (finalMatch && (finalMatch.p1Id === "human" || finalMatch.p2Id === "human")) return "🥈 FINALIST (2. PLATZ)";
    const semiRound = tour.koRounds[tour.koRounds.length - 2];
    if (semiRound && semiRound.matches.some(m => m.p1Id === "human" || m.p2Id === "human")) return "🥉 HALBFINALE (3. PLATZ)";
    for (let r = tour.koRounds.length - 3; r >= 0; r--) {
        if (tour.koRounds[r].matches.some(m => m.p1Id === "human" || m.p2Id === "human")) {
            return `AUS IM ${tour.koRounds[r].name}`;
        }
    }
    return "GRUPPENPHASE";
}

function openTournamentFinishScreen(fromArchive = false) {
    document.getElementById("tourSetupScreen").style.display = "none";
    document.getElementById("tourHubScreen").style.display = "none";
    document.getElementById("matchInterface").style.display = "none";
    document.getElementById("tourFinishScreen").style.display = "block";

    const tour = activeTour;
    const { champion, runnerUp, thirdPlacePlayers } = getTournamentPodium(tour);
    document.getElementById("tourChampionTitle").textContent = `${tour.title} – ${champion ? champion.name.toUpperCase() : "BEENDET"}`;

    if (!fromArchive) {
        const range = DIFFICULTY_RANGES[tour.difficulty] || DIFFICULTY_RANGES.amateur;
        const earned = champion && champion.isHuman
            ? range.prizeWin
            : Math.round(range.prizeWin * 0.2 * tour.userStats.matchesWon);

        tour.userStats.earnedPrize = earned;
        const prevCareer = Number(localStorage.getItem("tourCareerPrize") || "0");
        localStorage.setItem("tourCareerPrize", String(prevCareer + earned));
        localStorage.setItem("lastCompletedX01Tournament", JSON.stringify(tour));
        const hist = JSON.parse(localStorage.getItem("x01TournamentHistory") || "[]");
        if (!hist.some(x => x.id === tour.id)) hist.unshift(tour);
        localStorage.setItem("x01TournamentHistory", JSON.stringify(hist.slice(0, 30)));
        localStorage.removeItem("activeX01Tournament");
    }

    const earnedDisplay = tour.userStats.earnedPrize || 0;
    const podiumEl = document.getElementById("tourPodiumGrid");
    podiumEl.innerHTML = `
      <div class="podium-card place-1">
        <span class="podium-rank-badge" style="background: rgba(224,168,46,0.22); color: #e0a82e;">🥇 1. PLATZ • CHAMPION</span>
        ${champion ? buildPlayerCardHtml(champion) : ""}
      </div>
      <div class="podium-card place-2">
        <span class="podium-rank-badge" style="background: rgba(203,213,225,0.18); color: #e2e8f0;">🥈 2. PLATZ • FINALIST</span>
        ${runnerUp ? buildPlayerCardHtml(runnerUp) : ""}
      </div>
      <div class="podium-card place-3">
        <span class="podium-rank-badge" style="background: rgba(205,127,50,0.2); color: #f59e0b;">🥉 3. PLATZ • HALBFINALISTEN</span>
        <div style="display: grid; gap: 10px;">
          ${thirdPlacePlayers.map(p => buildPlayerCardHtml(p)).join("")}
        </div>
      </div>
    `;

    const tourAvg = tour.userStats.totalDarts > 0
        ? ((tour.userStats.totalPoints / tour.userStats.totalDarts) * 3).toFixed(1)
        : "0.0";

    document.getElementById("tourSummaryStats").innerHTML = `
      <div class="summary-box">
        <div class="sec-label" style="text-align: center;">PLATZIERUNG</div>
        <div style="font-size: 20px; font-weight: 700; color: var(--accent-gold);">${getUserPlacementLabel(tour)}</div>
      </div>
      <div class="summary-box">
        <div class="sec-label" style="text-align: center;">MATCH-BILANZ</div>
        <div style="font-size: 24px; font-weight: 700; color: var(--accent-green-bright);">${tour.userStats.matchesWon} / ${tour.userStats.matchesPlayed} Siege</div>
      </div>
      <div class="summary-box">
        <div class="sec-label" style="text-align: center;">DEIN TURNIER-AVG</div>
        <div style="font-size: 24px; font-weight: 700; color: var(--cream);">${tourAvg}</div>
      </div>
      <div class="summary-box">
        <div class="sec-label" style="text-align: center;">HIGH FINISH / 180ER</div>
        <div style="font-size: 22px; font-weight: 700;">${tour.userStats.bestCheckout || "-"} / ${tour.userStats.count180}</div>
      </div>
      <div class="summary-box">
        <div class="sec-label" style="text-align: center;">PREISGELD</div>
        <div style="font-size: 24px; font-weight: 700; color: var(--accent-gold);">+£${earnedDisplay.toLocaleString("de-DE")}</div>
      </div>
    `;

    const history = tour.userStats.matchHistory || [];
    document.getElementById("tourUserMatchLog").innerHTML = history.length > 0
        ? history.map(h => `
            <div class="uml-row">
              <strong style="color: var(--accent-gold);">${h.phase}</strong>
              <span>vs. <strong>${h.opponentName}</strong> (~${h.opponentAvg} AVG)</span>
              <span>Dein AVG: <strong>${h.avg}</strong></span>
              <strong style="color: ${h.won ? "var(--accent-green-bright)" : "#ff8585"};">
                ${h.won ? "SIEG" : "NIEDERLAGE"} (${h.userScore}:${h.oppScore})
              </strong>
            </div>
          `).join("")
        : "";

    const archGroups = document.getElementById("archiveGroupsSection");
    if (tour.format === "grand_slam" && Array.isArray(tour.groups)) {
        archGroups.style.display = "block";
        document.getElementById("archiveGroupsGrid").innerHTML = tour.groups.map(g => {
            const standings = computeGroupStandings(g);
            return `
              <div class="group-box">
                <div style="font-weight: 700; font-size: 18px; color: var(--accent-gold);">${g.name.toUpperCase()}</div>
                <table class="group-table">
                  <thead><tr><th>Spieler</th><th>Sp.</th><th>S</th><th>Legs</th><th>Diff</th><th>Pkt</th></tr></thead>
                  <tbody>
                    ${standings.map((r, idx) => `
                      <tr class="${idx < 2 ? "group-qual" : ""}">
                        <td style="color: ${r.player.isHuman ? "var(--accent-green-bright)" : "var(--cream)"};">${r.player.name}</td>
                        <td>${r.played}</td><td>${r.won}</td><td>${r.legsFor}:${r.legsAgainst}</td>
                        <td>${r.legsFor - r.legsAgainst >= 0 ? "+" : ""}${r.legsFor - r.legsAgainst}</td>
                        <td style="color: var(--accent-gold);">${r.pts}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `;
        }).join("");
    } else {
        archGroups.style.display = "none";
    }

    document.getElementById("archiveBracketContainer").innerHTML = renderBracketTreeHtml(tour);
}

function openLastCompletedTournament() {
    const raw = localStorage.getItem("lastCompletedX01Tournament");
    if (!raw) return;
    activeTour = JSON.parse(raw);
    openTournamentFinishScreen(true);
}

/* ---------- Pfeilkorrektur & UI ---------- */
function openCorrection(idx) {
    if (matchState.phase !== "playing" || matchState.activePlayer !== "user" || matchState.awaitingLegTakeout) return;
    corrState.index = idx;
    corrState.num = (matchState.currentTurnDarts[idx] && matchState.currentTurnDarts[idx].num) || 20;
    document.getElementById("corrModalTitle").textContent = `PFEIL ${idx + 1} KORRIGIEREN`;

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
      <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyTourDartCorrection(1)">SINGLE</button>
      <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-green-bright);" onclick="applyTourDartCorrection(2)">DOUBLE</button>
      <button type="button" class="hdr-btn" style="justify-content:center;" onclick="applyTourDartCorrection(3)">TRIPLE</button>
      <button type="button" class="hdr-btn" style="justify-content:center; border-color:var(--accent-red);" onclick="applyTourDartCorrection(0)">MISS</button>
    `;
    document.getElementById("corrModal").classList.add("open");
}

function closeCorrection() {
    corrState.index = null;
    document.getElementById("corrModal").classList.remove("open");
}

function applyTourDartCorrection(mult) {
    if (corrState.index === null) return;
    const idx = corrState.index;
    const num = mult === 0 ? 0 : corrState.num;
    if (num === 25 && mult === 3) mult = 2;
    const rawName = mult === 0 ? "MISS" : (num === 25 ? (mult === 2 ? "DBULL" : "SBULL") : `${mult === 3 ? "T" : (mult === 2 ? "D" : "S")}${num}`);
    const newObj = { segmentNumber: num, multiplier: mult, name: rawName };

    const oldCount = matchState.currentTurnDarts.length;
    const oldScored = matchState.turnStartRemaining - matchState.userRemaining;
    if (oldCount === 3 || matchState.turnBusted) {
        if (!matchState.turnBusted) {
            matchState.userLegPoints = Math.max(0, matchState.userLegPoints - oldScored);
            matchState.userTotalPoints = Math.max(0, matchState.userTotalPoints - oldScored);
            activeTour.userStats.totalPoints = Math.max(0, activeTour.userStats.totalPoints - oldScored);
        }
        matchState.userLegDarts = Math.max(0, matchState.userLegDarts - oldCount);
        matchState.userTotalDarts = Math.max(0, matchState.userTotalDarts - oldCount);
        activeTour.userStats.totalDarts = Math.max(0, activeTour.userStats.totalDarts - oldCount);
        if (matchState.chalkUserRows.length > 0) matchState.chalkUserRows.pop();
    }

    matchState.userRemaining = matchState.turnStartRemaining;
    const saved = matchState.currentTurnDarts.map(d => ({ segmentNumber: d.num, multiplier: d.mult, name: d.rawName }));
    if (idx < saved.length) saved[idx] = newObj;
    else {
        while (saved.length < idx) saved.push({ segmentNumber: 0, multiplier: 0, name: "MISS" });
        saved.push(newObj);
    }

    matchState.currentTurnDarts = [];
    matchState.turnBusted = false;
    matchState.waitingForTakeout = false;
    closeCorrection();

    saved.forEach(d => {
        if (!matchState.turnBusted && matchState.phase === "playing") processHumanTourDart(d, true);
    });
    updateTourScoreboardUI();
}

function updateTourScoreboardUI() {
    document.getElementById("panelUser").classList.toggle("active-turn", matchState.activePlayer === "user");
    document.getElementById("panelBot").classList.toggle("active-turn", matchState.activePlayer === "bot");

    document.getElementById("userScore").textContent = matchState.userRemaining;
    document.getElementById("botScore").textContent = matchState.botRemaining;

    document.getElementById("userSetsBadge").style.display = matchState.isSetMode ? "inline-block" : "none";
    document.getElementById("botSetsBadge").style.display = matchState.isSetMode ? "inline-block" : "none";
    document.getElementById("userSetsBadge").textContent = `Sets: ${matchState.userSets}`;
    document.getElementById("botSetsBadge").textContent = `Sets: ${matchState.botSets}`;
    document.getElementById("userLegsBadge").textContent = `Legs: ${matchState.userLegs}`;
    document.getElementById("botLegsBadge").textContent = `Legs: ${matchState.botLegs}`;

    const isUserStarter = matchState.phase === "playing" && matchState.legStarter === "user";
    const isBotStarter = matchState.phase === "playing" && matchState.legStarter === "bot";
    document.getElementById("userStarterBadge").style.display = isUserStarter ? "inline-flex" : "none";
    document.getElementById("botStarterBadge").style.display = isBotStarter ? "inline-flex" : "none";

    document.getElementById("userCheckoutHint").textContent = CHECKOUT_GUIDE[matchState.userRemaining] ? `Finish: ${CHECKOUT_GUIDE[matchState.userRemaining]}` : "";
    document.getElementById("botCheckoutHint").textContent = CHECKOUT_GUIDE[matchState.botRemaining] ? `Finish: ${CHECKOUT_GUIDE[matchState.botRemaining]}` : "";

    const uMatchAvg = matchState.userTotalDarts > 0 ? ((matchState.userTotalPoints / matchState.userTotalDarts) * 3).toFixed(1) : "0.0";
    const uLegAvg = matchState.userLegDarts > 0 ? ((matchState.userLegPoints / matchState.userLegDarts) * 3).toFixed(1) : "0.0";
    const bAvg = matchState.botTotalDarts > 0 ? ((matchState.botTotalPoints / matchState.botTotalDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("userMatchAvg").textContent = uMatchAvg;
    document.getElementById("userLegAvg").textContent = uLegAvg;
    document.getElementById("userDarts").textContent = matchState.userLegDarts;
    document.getElementById("userLastTurn").textContent = matchState.userLastTurnText;

    document.getElementById("botAvg").textContent = bAvg;
    document.getElementById("botDarts").textContent = matchState.botLegDarts;
    document.getElementById("botLastTurn").textContent = matchState.botLastTurnText;
    document.getElementById("roundCounterInfo").textContent = `Runde ${matchState.roundNumber}`;

    const m = currentMatchRef && currentMatchRef.match;
    let footText = "";
    if (m) {
        if (m.isSetMode) {
            const legBo = (m.legsPerSet || 3) * 2 - 1;
            const setBo = m.target * 2 - 1;
            footText = `Best of ${legBo} Legs / Set (Best of ${setBo} Sets)`;
        } else {
            footText = `Best of ${m.target * 2 - 1} Legs`;
        }
    }
    const footUserEl = document.getElementById("chalkFootUser");
    const footBotEl = document.getElementById("chalkFootBot");
    if (footUserEl) footUserEl.textContent = footText;
    if (footBotEl) footBotEl.textContent = footText;

    for (let i = 0; i < 3; i++) {
        const bEl = document.getElementById(`botDart${i + 1}`);
        if (bEl) bEl.textContent = matchState.botLastDartsLabels[i] || "-";
        const tEl = document.getElementById(`throw${i + 1}`);
        const d = matchState.currentTurnDarts[i];
        if (tEl) tEl.textContent = d ? (d.bust ? `${d.rawName} (BUST)` : `${d.rawName} (${d.points})`) : "-";
    }

    document.getElementById("undoLastDartBtn").disabled = userUndoStack.length === 0 || matchState.awaitingLegTakeout;
    const userListEl = document.getElementById("chalkboardListUser");
    const botListEl = document.getElementById("chalkboardListBot");
    userListEl.innerHTML = buildChalkHtml(matchState.chalkUserRows);
    botListEl.innerHTML = buildChalkHtml(matchState.chalkBotRows);

    requestAnimationFrame(() => {
        userListEl.scrollTop = userListEl.scrollHeight;
        botListEl.scrollTop = botListEl.scrollHeight;
    });
}

function buildChalkHtml(rows) {
    let html = `<div class="cb-row"><div class="cb-cell"></div><div class="cb-cell start-score">501</div><div class="cb-cell dart-counter"></div></div>`;
    rows.forEach((r, idx) => {
        const struck = idx < rows.length - 1 ? " struck" : "";
        const fin = r.isFinish ? " finish-win" : "";
        html += `<div class="cb-row"><div class="cb-cell${struck}${fin}">${r.pointsText}</div><div class="cb-cell${struck}${fin}">${r.scoreAfter}</div><div class="cb-cell dart-counter">${r.dartsTotal}</div></div>`;
    });
    return html;
}

function parseDartData(dart) {
    const rawName = dart.name || dart.segmentName || "MISS";
    let num = dart.segmentNumber || 0;
    let mult = dart.multiplier || 1;
    const upper = rawName.toUpperCase();
    if (upper === "MISS" || upper.startsWith("M") || mult === 0) return { rawName: "MISS", num: 0, mult: 0, points: 0 };
    if (upper.includes("BULL") || num === 25 || num === 50) {
        num = 25;
        mult = (upper === "DBULL" || upper === "50" || dart.segmentNumber === 50 || mult === 2) ? 2 : 1;
        return { rawName: mult === 2 ? "DBULL" : "SBULL", num: 25, mult, points: mult === 2 ? 50 : 25 };
    }
    return { rawName, num, mult, points: num * mult };
}

/* ---------- WebSocket & Board-Steuerung ---------- */
ws.onopen = () => updateBoardBadge("ready", false);
ws.onerror = () => updateBoardBadge("disconnected", false);
ws.onclose = () => updateBoardBadge("disconnected", false);

ws.onmessage = (msg) => {
    const event = JSON.parse(msg.data);
    if (!event.data || event.type !== "state") return;
    const throws = event.data.throws || [];
    const status = event.data.status;

    if (matchState.phase === "idle") {
        updateBoardBadge(status, false);
        return;
    }

    if (matchState.phase === "playing" && matchState.activePlayer === "user" && !matchState.waitingForTakeout && !matchState.awaitingLegTakeout && !matchState.awaitingEndTakeout && !matchState.turnBusted && matchState.currentTurnDarts.length < 3) {
        if (throws.length > matchState.lastBoardThrowsCount) {
            while (matchState.lastBoardThrowsCount < throws.length && matchState.currentTurnDarts.length < 3 && !matchState.turnBusted && !matchState.awaitingLegTakeout && !matchState.awaitingEndTakeout) {
                const dart = throws[matchState.lastBoardThrowsCount++];
                processHumanTourDart(dart);
            }
            if (matchState.waitingForTakeout || matchState.awaitingLegTakeout || matchState.awaitingEndTakeout) {
                updateBoardBadge("takeout", true);
                return;
            }
        }
    }

    if (matchState.waitingForTakeout || matchState.awaitingLegTakeout || matchState.awaitingEndTakeout) {
        updateBoardBadge("takeout", true);
        if (throws.length === 0 && status !== "takeout") {
            matchState.waitingForTakeout = false;
            matchState.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);

            if (matchState.awaitingEndTakeout) {
                matchState.awaitingEndTakeout = false;
                matchState.phase = "idle";
                if (activeTour.stage === "completed") openTournamentFinishScreen(false);
                else showTourHub();
                return;
            }

            if (matchState.awaitingLegTakeout) {
                matchState.awaitingLegTakeout = false;
                beginNewTourLeg(matchState.legStarter, false);
                return;
            }

            if (matchState.phase === "bull_off" && matchState.bullStep === "end_takeout") {
                document.getElementById("bullOffScreen").style.display = "none";
                beginNewTourLeg(matchState.legStarter, false);
                return;
            }

            if (matchState.phase === "bull_off" && matchState.bullStep === "pdc_takeout") {
                matchState.bullStep = "user_throw";
                document.getElementById("bullUserResult").textContent = "-";
                document.getElementById("bullBotResult").textContent = "-";
                document.getElementById("bullOffOutcome").textContent = "";
                document.getElementById("bullOffInstruction").textContent = "Stechen: Wirf erneut 1 Dart auf das Bullseye!";
                return;
            }

            if (matchState.phase === "playing") {
                closeCorrection();
                if (matchState.activePlayer === "user") switchToTourBotTurn();
                else setTimeout(() => executeTourBotTurn(), 600);
            }
        }
        return;
    }

    updateBoardBadge(status, false);

    if (matchState.phase === "bull_off" && matchState.bullStep === "user_throw" && throws.length > matchState.lastBoardThrowsCount) {
        matchState.lastBoardThrowsCount = throws.length;
        processBullDart(throws[throws.length - 1]);
    }
};

function updateBoardBadge(status, waiting) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (matchState.awaitingEndTakeout) {
        badge.textContent = "Beendet – Bitte Pfeile ziehen";
        badge.className = "status-takeout";
    } else if (waiting || status === "takeout") {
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

function saveHumanProfile() {
    const nameVal = (document.getElementById("humanNameInput")?.value || "").trim() || "DU";
    const nickVal = (document.getElementById("humanNickInput")?.value || "").trim() || "THE CONTENDER";
    tourSetup.humanName = nameVal;
    tourSetup.humanNick = nickVal;
    localStorage.setItem("tourHumanProfile", JSON.stringify({ name: nameVal, nick: nickVal }));
}

function loadHumanProfile() {
    const raw = localStorage.getItem("tourHumanProfile");
    if (!raw) return;
    try {
        const parsed = JSON.parse(raw);
        if (parsed.name) tourSetup.humanName = parsed.name;
        if (parsed.nick) tourSetup.humanNick = parsed.nick;
        const nameInput = document.getElementById("humanNameInput");
        const nickInput = document.getElementById("humanNickInput");
        if (nameInput) nameInput.value = tourSetup.humanName;
        if (nickInput) nickInput.value = tourSetup.humanNick;
    } catch (e) {}
}

function changeBoardIp() {
    const newIp = prompt("Gib die IP-Adresse deines Autodarts Boardmanagers ein:", boardIp);
    if (newIp && newIp.trim() !== "") {
        localStorage.setItem("autodarts_ip", newIp.trim());
        location.reload();
    }
}

document.addEventListener("DOMContentLoaded", () => {
    mountCallerInTournament("callerMount");
    loadHumanProfile();
    refreshSetupPreview();
    updateLastTourButtonVisibility();

    document.getElementById("humanNameInput").addEventListener("input", () => {
        saveHumanProfile();
        refreshSetupPreview();
    });
    document.getElementById("humanNickInput").addEventListener("input", () => {
        saveHumanProfile();
        refreshSetupPreview();
    });

    const savedTourRaw = localStorage.getItem("activeX01Tournament");
    if (savedTourRaw) {
        try {
            const parsed = JSON.parse(savedTourRaw);
            if (parsed && parsed.title) {
                document.getElementById("resumeTourBanner").style.display = "flex";
                document.getElementById("resumeTourText").textContent = `${parsed.title} (${parsed.difficulty.toUpperCase()})`;
            }
        } catch (e) {}
    }
});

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
