"use strict";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
let ws = null;

const DARTBOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
let lastNumThrows = 0;
let earlyTakeoutPending = false;

const JDC_VISITS = [
    // Teil 1: Shanghai 10-15
    { part: 1, targetNum: 10, type: "number", label: "Zahl 10" },
    { part: 1, targetNum: 11, type: "number", label: "Zahl 11" },
    { part: 1, targetNum: 12, type: "number", label: "Zahl 12" },
    { part: 1, targetNum: 13, type: "number", label: "Zahl 13" },
    { part: 1, targetNum: 14, type: "number", label: "Zahl 14" },
    { part: 1, targetNum: 15, type: "number", label: "Zahl 15" },
    // Teil 2: Doubles 1-20 + Bull (in 7 Aufnahmen à 3 Darts)
    { part: 2, targets: [1, 2, 3], type: "doubles", label: "Double 1 • 2 • 3" },
    { part: 2, targets: [4, 5, 6], type: "doubles", label: "Double 4 • 5 • 6" },
    { part: 2, targets: [7, 8, 9], type: "doubles", label: "Double 7 • 8 • 9" },
    { part: 2, targets: [10, 11, 12], type: "doubles", label: "Double 10 • 11 • 12" },
    { part: 2, targets: [13, 14, 15], type: "doubles", label: "Double 13 • 14 • 15" },
    { part: 2, targets: [16, 17, 18], type: "doubles", label: "Double 16 • 17 • 18" },
    { part: 2, targets: [19, 20, 50], type: "doubles", label: "Double 19 • 20 • Bull" },
    // Teil 3: Shanghai 15-20
    { part: 3, targetNum: 15, type: "number", label: "Zahl 15" },
    { part: 3, targetNum: 16, type: "number", label: "Zahl 16" },
    { part: 3, targetNum: 17, type: "number", label: "Zahl 17" },
    { part: 3, targetNum: 18, type: "number", label: "Zahl 18" },
    { part: 3, targetNum: 19, type: "number", label: "Zahl 19" },
    { part: 3, targetNum: 20, type: "number", label: "Zahl 20" }
];

const STORAGE_KEYS = {
    p1: "jdc_p1_name",
    p2: "jdc_p2_name",
    caller: "jdc_caller_enabled"
};

let config = {
    mode: "solo", // "solo" | "two_players"
    p1Name: "Spieler 1",
    p2Name: "Spieler 2"
};

let state = {
    throws: [],
    p1Throws: [],
    p2Throws: [],
    activePlayer: 0, // 0 = P1, 1 = P2
    waitingForTakeout: false,
    trainingActive: false,
    sessionFinished: false,
    isReplayingCorrection: false
};

/* ---------- Caller & E-Dart FX Wrapper (FX zuerst, dann Caller) ---------- */
const AudioBridge = (() => {
    let queue = Promise.resolve();
    const lastDedup = new Map();
    let callerEnabled = localStorage.getItem(STORAGE_KEYS.caller) !== "off";

    const DEDUP_MS = 1200;
    const FX_TIMEOUT_MS = 1800;

    function isDup(key) {
        const now = Date.now();
        const prev = lastDedup.get(key) || 0;
        lastDedup.set(key, now);
        return now - prev < DEDUP_MS;
    }

    function resetQueue() {
        queue = Promise.resolve();
        lastDedup.clear();
    }

    function isEdartEnabled() {
        const fx = window.ADEdart;
        if (!fx) return false;
        if (typeof fx.isEnabled === "function") return Boolean(fx.isEnabled());
        return fx.mode !== "off";
    }

    function playFx(label) {
        const fx = window.ADEdart;
        if (!fx || !label || !isEdartEnabled()) return Promise.resolve(false);

        const playPromise = typeof fx.playDart === "function"
            ? Promise.resolve(fx.playDart(label))
            : (typeof fx.play === "function" ? Promise.resolve(fx.play(label)) : Promise.resolve(false));

        return Promise.race([
            playPromise.catch(() => false),
            new Promise(resolve => setTimeout(() => resolve(false), FX_TIMEOUT_MS))
        ]);
    }

    function callCaller(method, ...args) {
        if (!callerEnabled) return;
        const api = window.ADCaller;
        if (!api || typeof api[method] !== "function") return;
        if (method === "unlock") {
            api.unlock();
            return;
        }
        if (method === "turn" || method === "gameShot" || method === "bust") {
            const sig = `${method}:${JSON.stringify(args)}`;
            if (isDup(sig)) return;
        }
        api[method](...args);
    }

    function enqueueDart(label, afterFn) {
        if (state.isReplayingCorrection) return;
        queue = queue
            .then(() => playFx(label))
            .then(() => { if (typeof afterFn === "function") afterFn(); })
            .catch(() => { if (typeof afterFn === "function") afterFn(); });
    }

    function toggleEdart() {
        const fx = window.ADEdart;
        if (fx && typeof fx.toggle === "function") {
            fx.toggle();
        } else if (fx) {
            fx.mode = isEdartEnabled() ? "off" : "on";
        }
        syncButtons();
    }

    function toggleCaller() {
        callerEnabled = !callerEnabled;
        localStorage.setItem(STORAGE_KEYS.caller, callerEnabled ? "on" : "off");
        if (callerEnabled) callCaller("unlock");
        syncButtons();
    }

    function syncButtons() {
        const edartOn = isEdartEnabled();
        document.querySelectorAll("[data-edart-toggle]").forEach(btn => {
            btn.textContent = `E-Dart FX: ${edartOn ? "AN" : "AUS"}`;
            btn.classList.toggle("is-on", edartOn);
            btn.classList.toggle("is-off", !edartOn);
        });

        const callerBtn = document.getElementById("callerToggleBtn");
        if (callerBtn) {
            callerBtn.textContent = `Caller: ${callerEnabled ? "AN" : "AUS"}`;
            callerBtn.classList.toggle("is-on", callerEnabled);
            callerBtn.classList.toggle("is-off", !callerEnabled);
        }
    }

    return {
        resetQueue,
        enqueueDart,
        callCaller,
        toggleEdart,
        toggleCaller,
        syncButtons
    };
})();

window.toggleEdartFx = () => AudioBridge.toggleEdart();
window.toggleCaller = () => AudioBridge.toggleCaller();

function isTwoPlayer() {
    return config.mode === "two_players";
}

function getActiveThrows() {
    if (!isTwoPlayer()) return state.throws;
    return state.activePlayer === 0 ? state.p1Throws : state.p2Throws;
}

function getPlayerName(idx) {
    if (!isTwoPlayer()) return "DU";
    return idx === 0 ? config.p1Name : config.p2Name;
}

function selectJdcMode(mode, el) {
    config.mode = mode;
    document.querySelectorAll("#jdcModeSelector .choice-tile").forEach(c => c.classList.remove("selected"));
    if (el) el.classList.add("selected");
    const box = document.getElementById("jdcTwoPlayerNames");
    if (box) box.style.display = mode === "two_players" ? "grid" : "none";
}

function loadSavedNames() {
    const p1El = document.getElementById("jdcP1Name");
    const p2El = document.getElementById("jdcP2Name");
    const s1 = localStorage.getItem(STORAGE_KEYS.p1);
    const s2 = localStorage.getItem(STORAGE_KEYS.p2);
    if (p1El && s1) p1El.value = s1;
    if (p2El && s2) p2El.value = s2;
}

function saveNames(p1, p2) {
    localStorage.setItem(STORAGE_KEYS.p1, p1);
    localStorage.setItem(STORAGE_KEYS.p2, p2);
}

function finalizeEarlyTakeout() {
    const arr = getActiveThrows();
    const missing = (3 - (arr.length % 3)) % 3;
    const whoBefore = state.activePlayer;
    const visitIdx = Math.min(18, Math.floor(Math.max(0, arr.length - 1) / 3));

    for (let k = 0; k < missing && arr.length < 57; k++) {
        arr.push({
            id: crypto.randomUUID(),
            value: "MISS",
            number: 0,
            multiplier: 0,
            score: 0,
            isDouble: false,
            coordsX: 1.1,
            coordsY: 0
        });
    }

    earlyTakeoutPending = false;
    lastNumThrows = 0;

    if (isTwoPlayer()) {
        if (state.p1Throws.length >= 57 && state.p2Throws.length >= 57) {
            state.waitingForTakeout = true;
            updateUI();
            AudioBridge.callCaller("gameShot");
            return;
        }
        const p1Visits = Math.floor(state.p1Throws.length / 3);
        const p2Visits = Math.floor(state.p2Throws.length / 3);
        state.activePlayer = p1Visits > p2Visits ? 1 : 0;
    } else if (arr.length >= 57) {
        state.waitingForTakeout = true;
        updateUI();
        AudioBridge.callCaller("gameShot");
        return;
    }

    updateUI();
    const turnScore = computeVisitScore(arr, visitIdx);
    AudioBridge.callCaller("turn", turnScore, getPlayerName(whoBefore));
    showFlash(
        isTwoPlayer()
            ? `Aufnahme beendet – jetzt ${getPlayerName(state.activePlayer)}`
            : "Aufnahme beendet – nächste Runde"
    );
}

/* ---------- WebSocket ---------- */
function connectWebSocket() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
    }
    ws = new WebSocket(`ws://${boardIp}:3180/api/events`);

    ws.onopen = () => updateBoardStatusUI("ready", state.waitingForTakeout);
    ws.onerror = (err) => console.error("WS Fehler:", err);
    ws.onclose = () => {
        const badge = document.getElementById("boardStatusBadge");
        if (badge) {
            badge.textContent = "Board getrennt";
            badge.className = "status-takeout";
        }
    };

    ws.onmessage = (msg) => {
        let event;
        try { event = JSON.parse(msg.data); } catch { return; }
        if (!event.data || event.type !== "state") return;

        const data = event.data;
        const throws = Array.isArray(data.throws) ? data.throws : [];
        const status = String(data.status || "");

        if (state.waitingForTakeout) {
            if (throws.length === 0 && !status.startsWith("takeout")) {
                state.waitingForTakeout = false;
                earlyTakeoutPending = false;
                lastNumThrows = 0;

                if (isTwoPlayer()) {
                    if (state.p1Throws.length >= 57 && state.p2Throws.length >= 57 && !state.sessionFinished) {
                        finishJDCSession();
                        return;
                    }
                    const p1Visits = Math.floor(state.p1Throws.length / 3);
                    const p2Visits = Math.floor(state.p2Throws.length / 3);
                    state.activePlayer = p1Visits > p2Visits ? 1 : 0;
                } else if (state.throws.length >= 57 && !state.sessionFinished) {
                    finishJDCSession();
                    return;
                }
                updateUI();
            }
            updateBoardStatusUI(status, state.waitingForTakeout);
            return;
        }

        if (!state.trainingActive || state.sessionFinished) {
            updateBoardStatusUI(status, false);
            return;
        }

        // 1. Zuerst IMMER alle neuen Würfe aus dem aktuellen State-Event verarbeiten
        // (auch wenn Autodarts beim 3. Wurf bereits status="takeout" mitsendet)
        if (throws.length < lastNumThrows) lastNumThrows = 0;
        if (throws.length > lastNumThrows) {
            processStateEvent(data);
        }

        const arr = getActiveThrows();
        const midVisitRem = arr.length % 3;

        // 2. Falls nach dem Verarbeiten bereits waitingForTakeout aktiv ist (z. B. 3. Wurf),
        // auf das Ziehen warten und nicht als vorzeitiges Takeout behandeln
        if (state.waitingForTakeout) {
            earlyTakeoutPending = false;
            updateBoardStatusUI(status, true);
            return;
        }

        // 3. Vorzeitiges Ziehen nach 1 oder 2 Pfeilen erkennen
        if (status.startsWith("takeout") && arr.length > 0 && midVisitRem !== 0) {
            earlyTakeoutPending = true;
            updateBoardStatusUI(status, true);
            return;
        }

        // 4. Nach dem Ziehen (Board wieder leer und kein takeout mehr) Aufnahme abschließen
        if (earlyTakeoutPending && throws.length === 0 && !status.startsWith("takeout")) {
            updateBoardStatusUI(status, false);
            finalizeEarlyTakeout();
            return;
        }

        updateBoardStatusUI(status, earlyTakeoutPending);
    };
}

function updateBoardStatusUI(status, isWaitingTakeout) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;
    if (isWaitingTakeout || String(status).startsWith("takeout")) {
        badge.textContent = "Bitte Pfeile ziehen";
        badge.className = "status-takeout";
    } else {
        badge.textContent = "Board: Bereit";
        badge.className = "status-ready";
    }
}

function processStateEvent(data) {
    const throws = data.throws;
    if (!Array.isArray(throws) || state.waitingForTakeout || !state.trainingActive) return;

    while (lastNumThrows < throws.length && !state.waitingForTakeout && !state.sessionFinished) {
        const raw = throws[lastNumThrows];
        lastNumThrows++;
        const parsed = parseSegment(raw);
        if (parsed) registerThrow(parsed);
    }
}

function extractCoords(throwData, parsed) {
    const rawX = typeof throwData?.coordsX === "number"
        ? throwData.coordsX
        : (Array.isArray(throwData?.coords) && typeof throwData.coords[0] === "number" ? throwData.coords[0] : null);
    const rawY = typeof throwData?.coordsY === "number"
        ? throwData.coordsY
        : (Array.isArray(throwData?.coords) && typeof throwData.coords[1] === "number" ? throwData.coords[1] : null);

    if (rawX !== null && rawY !== null) return { coordsX: rawX, coordsY: rawY };

    if (parsed.multiplier === 0 || parsed.number === 0) {
        const a = Math.random() * Math.PI * 2;
        const r = 1.07 + Math.random() * 0.06;
        return { coordsX: Math.cos(a) * r, coordsY: Math.sin(a) * r };
    }
    if (parsed.number === 25 || parsed.number === 50) {
        const a = Math.random() * Math.PI * 2;
        const r = parsed.isDouble ? Math.random() * 0.028 : 0.045 + Math.random() * 0.038;
        return { coordsX: Math.cos(a) * r, coordsY: Math.sin(a) * r };
    }
    const idx = DARTBOARD_ORDER.indexOf(parsed.number);
    const deg = idx >= 0 ? 90 - idx * 18 : 90;
    const rad = ((deg + (Math.random() - 0.5) * 9) * Math.PI) / 180;
    let r = 0.72;
    if (parsed.multiplier === 2) r = 0.968 + (Math.random() - 0.5) * 0.02;
    else if (parsed.multiplier === 3) r = 0.598 + (Math.random() - 0.5) * 0.02;
    else r = Math.random() < 0.5 ? 0.36 + Math.random() * 0.12 : 0.73 + Math.random() * 0.12;
    return { coordsX: Math.cos(rad) * r, coordsY: Math.sin(rad) * r };
}

function parseSegment(throwData) {
    const seg = throwData?.segment || throwData || {};
    const name = String(seg.name || throwData?.segmentName || throwData?.name || "").toUpperCase();
    const bed = String(seg.bed || throwData?.bed || "").toLowerCase();
    let number = Number(seg.number ?? seg.segmentNumber ?? throwData?.segmentNumber ?? 0);
    let multiplier = Number(seg.multiplier ?? throwData?.multiplier ?? 1);

    if (bed === "outside" || !name || name.startsWith("M") || name === "MISS" || multiplier === 0) {
        const base = { display: "MISS", number: 0, multiplier: 0, score: 0, isDouble: false };
        return { ...base, ...extractCoords(throwData, base) };
    }

    if (name.includes("BULL") || number === 25 || number === 50 || name === "25" || name === "50") {
        const isDouble = multiplier === 2 || name === "DBULL" || number === 50 || name === "50";
        const base = {
            display: isDouble ? "DBULL" : "SBULL",
            number: isDouble ? 50 : 25,
            multiplier: isDouble ? 2 : 1,
            score: isDouble ? 50 : 25,
            isDouble
        };
        return { ...base, ...extractCoords(throwData, base) };
    }

    const base = {
        display: name,
        number,
        multiplier,
        score: number * multiplier,
        isDouble: multiplier === 2
    };
    return { ...base, ...extractCoords(throwData, base) };
}

function computeVisitScore(throwsArr, visitIdx) {
    const visitDef = JDC_VISITS[visitIdx];
    if (!visitDef) return 0;
    const vThrows = throwsArr.slice(visitIdx * 3, visitIdx * 3 + 3);
    if (!vThrows.length) return 0;

    if (visitDef.type === "number") {
        let s = 0, hasS = false, hasD = false, hasT = false;
        vThrows.forEach(t => {
            if (t.number === visitDef.targetNum) {
                s += t.score;
                if (t.multiplier === 1) hasS = true;
                if (t.multiplier === 2) hasD = true;
                if (t.multiplier === 3) hasT = true;
            }
        });
        if (hasS && hasD && hasT && vThrows.length === 3) s += 100;
        return s;
    }

    let dScore = 0;
    vThrows.forEach((t, i) => {
        const targetVal = visitDef.targets[i];
        if (targetVal === 50) {
            if (t.isDouble && (t.number === 50 || String(t.value).toUpperCase().includes("DBULL"))) dScore += 100;
        } else if (t.isDouble && t.number === targetVal) {
            dScore += 50;
        }
    });
    return dScore;
}

function registerThrow(hit) {
    if (state.sessionFinished) return;
    const arr = getActiveThrows();
    if (arr.length >= 57) return;

    const whoBefore = state.activePlayer;
    arr.push({
        id: crypto.randomUUID(),
        value: hit.display,
        number: hit.number,
        multiplier: hit.multiplier,
        score: hit.score,
        isDouble: hit.isDouble,
        coordsX: hit.coordsX,
        coordsY: hit.coordsY
    });

    const visitIdx = Math.min(18, Math.floor((arr.length - 1) / 3));
    const visitDef = JDC_VISITS[visitIdx];
    const isVisitEnd = arr.length % 3 === 0 || arr.length >= 57;

    if (visitDef && visitDef.type === "number" && arr.length % 3 === 0) {
        const vThrows = arr.slice(visitIdx * 3, visitIdx * 3 + 3);
        const hasS = vThrows.some(t => t.number === visitDef.targetNum && t.multiplier === 1);
        const hasD = vThrows.some(t => t.number === visitDef.targetNum && t.multiplier === 2);
        const hasT = vThrows.some(t => t.number === visitDef.targetNum && t.multiplier === 3);
        if (hasS && hasD && hasT) {
            showFlash(`SHANGHAI BONUS (${getPlayerName(whoBefore)})! +100 Punkte!`);
        }
    }

    checkProgress();
    updateUI();

    if (!state.isReplayingCorrection) {
        const willFinish = isTwoPlayer()
            ? (state.p1Throws.length >= 57 && state.p2Throws.length >= 57)
            : (state.throws.length >= 57);
        const turnScore = isVisitEnd ? computeVisitScore(arr, visitIdx) : null;

        AudioBridge.enqueueDart(hit.display, () => {
            if (willFinish) {
                AudioBridge.callCaller("gameShot");
            } else if (isVisitEnd) {
                AudioBridge.callCaller("turn", turnScore, getPlayerName(whoBefore));
            }
        });
    }
}

function checkProgress() {
    if (isTwoPlayer()) {
        if (state.p1Throws.length >= 57 && state.p2Throws.length >= 57) {
            state.waitingForTakeout = true;
            showFlash("JDC 2-Player abgeschlossen – Bitte Pfeile ziehen");
        } else if (getActiveThrows().length % 3 === 0) {
            state.waitingForTakeout = true;
            const nextIdx = state.activePlayer === 0 ? 1 : 0;
            showFlash(`Aufnahme beendet – Pfeile ziehen, dann ${getPlayerName(nextIdx)}`);
        }
        return;
    }

    if (state.throws.length >= 57) {
        state.waitingForTakeout = true;
        showFlash("JDC Challenge abgeschlossen – Bitte Pfeile ziehen");
    } else if (state.throws.length % 3 === 0) {
        state.waitingForTakeout = true;
        showFlash("Aufnahme beendet – Bitte Pfeile ziehen");
    }
}

function calculatePlayerStats(throwsArr) {
    let part1 = 0, part2 = 0, part3 = 0;

    for (let vIdx = 0; vIdx < JDC_VISITS.length; vIdx++) {
        const visitDef = JDC_VISITS[vIdx];
        const startIdx = vIdx * 3;
        const vThrows = throwsArr.slice(startIdx, startIdx + 3);
        if (vThrows.length === 0) break;

        const vScore = computeVisitScore(throwsArr, vIdx);
        if (visitDef.part === 1) part1 += vScore;
        else if (visitDef.part === 2) part2 += vScore;
        else part3 += vScore;
    }

    const totalScore = part1 + part2 + part3;
    return { totalScore, part1, part2, part3, shirt: getShirtLevel(totalScore) };
}

function calculateScoreAndStats() {
    const active = getActiveThrows();
    const primary = calculatePlayerStats(active);
    const p1 = calculatePlayerStats(isTwoPlayer() ? state.p1Throws : state.throws);
    const p2 = calculatePlayerStats(isTwoPlayer() ? state.p2Throws : []);
    return { ...primary, p1, p2 };
}

function getShirtLevel(score) {
    if (score >= 850) return { name: "Schwarz (Black)", info: "Elite (850+ Pkt.)", color: "#efe6cf", border: "#efe6cf" };
    if (score >= 700) return { name: "Rot (Red)", info: "Ligaspieler / Semi-Profi (700–849 Pkt.)", color: "#ff5a5f", border: "#ff5a5f" };
    if (score >= 600) return { name: "Blau (Blue)", info: "Erfahrener Kneipenspieler (600–699 Pkt.)", color: "#4aa3ff", border: "#4aa3ff" };
    if (score >= 450) return { name: "Grün (Green)", info: "Solider Gelegenheitsspieler (450–599 Pkt.)", color: "#38d27c", border: "#38d27c" };
    if (score >= 300) return { name: "Gelb (Yellow)", info: "Fortgeschrittener Einsteiger (300–449 Pkt.)", color: "#ffd23f", border: "#ffd23f" };
    if (score >= 150) return { name: "Lila (Purple)", info: "Anfänger mit Grundkenntnissen (150–299 Pkt.)", color: "#b06cff", border: "#b06cff" };
    return { name: "Weiß (White)", info: "Einsteiger (0–149 Pkt.)", color: "#e7e2d6", border: "#e7e2d6" };
}

function updateUI() {
    const stats = calculateScoreAndStats();
    const twoP = isTwoPlayer();

    const p2Bar = document.getElementById("jdcVsBar");
    if (p2Bar) {
        p2Bar.style.display = twoP ? "grid" : "none";
        if (twoP) {
            const diff = stats.p1.totalScore - stats.p2.totalScore;
            document.getElementById("vsP1Name").textContent = config.p1Name;
            document.getElementById("vsP1Score").textContent = stats.p1.totalScore;
            document.getElementById("vsP2Name").textContent = config.p2Name;
            document.getElementById("vsP2Score").textContent = stats.p2.totalScore;
            document.getElementById("vsDiffText").textContent = diff === 0 ? "AUSGLEICH" : (diff > 0 ? `${config.p1Name} +${diff}` : `${config.p2Name} +${Math.abs(diff)}`);
            document.getElementById("vsP1Card").classList.toggle("active-p", state.activePlayer === 0);
            document.getElementById("vsP2Card").classList.toggle("active-p", state.activePlayer === 1);
        }
    }

    document.getElementById("score").innerText = stats.totalScore;
    document.getElementById("part1Score").innerText = stats.part1;
    document.getElementById("part2Score").innerText = stats.part2;
    document.getElementById("part3Score").innerText = stats.part3;

    const shirtEl = document.getElementById("shirtLevel");
    shirtEl.innerText = stats.shirt.name;
    shirtEl.style.color = stats.shirt.border;

    const shirtInfoEl = document.getElementById("shirtInfo");
    if (shirtInfoEl) shirtInfoEl.innerText = stats.shirt.info;

    const arr = getActiveThrows();
    let visitIndex = Math.floor(arr.length / 3);
    if (state.waitingForTakeout && arr.length > 0 && arr.length % 3 === 0) visitIndex -= 1;
    visitIndex = Math.min(18, Math.max(0, visitIndex));

    if (state.trainingActive && !state.sessionFinished) {
        const vDef = JDC_VISITS[visitIndex];
        if (vDef) {
            const whoPrefix = twoP ? `${getPlayerName(state.activePlayer)} • ` : "";
            document.getElementById("partTitleBadge").innerText = `${whoPrefix}TEIL ${vDef.part}: ${vDef.part === 2 ? "DOUBLES 1–20 + BULL" : "SHANGHAI " + (vDef.part === 1 ? "10–15" : "15–20")}`;
            document.getElementById("currentTargetPath").innerText = vDef.part === 2 ? `D${vDef.targets[arr.length % 3] === 50 ? "Bull" : vDef.targets[arr.length % 3]}` : vDef.targetNum;
            document.getElementById("targetInstruction").innerText = `${vDef.label} (Aufnahme ${visitIndex + 1} / 19)`;
        }
    }

    renderCurrentVisitThrows();
}

function renderCurrentVisitThrows() {
    const container = document.getElementById("lastThrows");
    if (!container) return;
    container.innerHTML = "";

    const arr = getActiveThrows();
    let visitIndex = Math.floor(arr.length / 3);
    if (state.waitingForTakeout && arr.length > 0 && arr.length % 3 === 0) visitIndex -= 1;
    visitIndex = Math.min(18, Math.max(0, visitIndex));

    const startIdx = visitIndex * 3;
    const currentThrows = arr.slice(startIdx, startIdx + 3);
    const visitDef = JDC_VISITS[visitIndex];

    for (let i = 0; i < 3; i++) {
        const card = document.createElement("div");
        card.className = "stat-card throw-card";

        const t = currentThrows[i];
        const absoluteIndex = startIdx + i;
        let expectedLabel = `Pfeil ${i + 1}`;
        if (visitDef) {
            if (visitDef.type === "number") expectedLabel = `Zahl ${visitDef.targetNum} (Dart ${i + 1})`;
            else expectedLabel = `Target: D${visitDef.targets[i] === 50 ? "Bull" : visitDef.targets[i]}`;
        }

        if (t) {
            let colorClass = "hit-target";
            if (visitDef.type === "number") {
                if (t.number !== visitDef.targetNum || t.multiplier === 0) colorClass = "hit-miss";
            } else {
                const targetVal = visitDef.targets[i];
                if (targetVal === 50) {
                    if (!t.isDouble || (t.number !== 50 && !String(t.value).toUpperCase().includes("DBULL"))) colorClass = "hit-miss";
                } else if (!t.isDouble || t.number !== targetVal) {
                    colorClass = "hit-miss";
                }
            }
            card.innerHTML = `<div class="stat-label">${expectedLabel}</div><div class="stat-value ${colorClass}">${t.value}</div>`;
            card.onclick = () => openCorrectionModal(t.id, t.value, absoluteIndex);
        } else {
            card.style.opacity = "0.5";
            card.innerHTML = `<div class="stat-label">${expectedLabel}</div><div class="stat-value">-</div>`;
            card.onclick = () => openCorrectionModal(null, "MISS", absoluteIndex);
        }
        container.appendChild(card);
    }
}

let selectedThrowId = null;
let selectedAbsoluteIndex = null;

function populateCorrectionDropdown() {
    const select = document.getElementById("correctionSelect");
    if (!select) return;
    const options = ["MISS", "SBULL", "DBULL"];
    for (let n = 20; n >= 1; n--) options.push(`S${n}`, `D${n}`, `T${n}`);
    select.innerHTML = options.map(opt => `<option value="${opt}">${opt}</option>`).join("");
}

function openCorrectionModal(throwId, currentVal, absoluteIndex) {
    if (state.sessionFinished || !state.trainingActive) return;
    selectedThrowId = throwId;
    selectedAbsoluteIndex = absoluteIndex;
    const select = document.getElementById("correctionSelect");
    if (select && currentVal) select.value = currentVal;
    document.getElementById("correctionModal").classList.remove("hidden");
}

function closeCorrectionModal() {
    selectedThrowId = null;
    selectedAbsoluteIndex = null;
    document.getElementById("correctionModal").classList.add("hidden");
}

function saveCorrection() {
    const newVal = document.getElementById("correctionSelect").value;
    const parsed = parseSegmentFromString(newVal);
    const arr = getActiveThrows();

    state.isReplayingCorrection = true;
    try {
        if (selectedThrowId) {
            const idx = arr.findIndex(t => t.id === selectedThrowId);
            if (idx !== -1) {
                arr[idx] = { ...arr[idx], value: parsed.display, number: parsed.number, multiplier: parsed.multiplier, score: parsed.score, isDouble: parsed.isDouble };
                showFlash("Wurf korrigiert");
            }
        } else if (selectedAbsoluteIndex !== null) {
            while (arr.length < selectedAbsoluteIndex) {
                arr.push({ id: crypto.randomUUID(), value: "MISS", number: 0, multiplier: 0, score: 0, isDouble: false, coordsX: 1.1, coordsY: 0 });
            }
            arr.push({ id: crypto.randomUUID(), value: parsed.display, number: parsed.number, multiplier: parsed.multiplier, score: parsed.score, isDouble: parsed.isDouble, coordsX: 0, coordsY: 0 });
            showFlash("Wurf manuell eingetragen");
        }

        state.waitingForTakeout = false;
        earlyTakeoutPending = false;
        checkProgress();
        updateUI();
        closeCorrectionModal();
    } finally {
        state.isReplayingCorrection = false;
    }
}

function parseSegmentFromString(val) {
    if (val === "MISS") return { display: "MISS", number: 0, multiplier: 0, score: 0, isDouble: false };
    if (val === "SBULL") return { display: "SBULL", number: 25, multiplier: 1, score: 25, isDouble: false };
    if (val === "DBULL") return { display: "DBULL", number: 50, multiplier: 2, score: 50, isDouble: true };
    const prefix = val.charAt(0);
    const num = parseInt(val.slice(1), 10);
    const mult = prefix === "D" ? 2 : prefix === "T" ? 3 : 1;
    return { display: val, number: num, multiplier: mult, score: num * mult, isDouble: mult === 2 };
}

function startGame() {
    config.p1Name = (document.getElementById("jdcP1Name")?.value || "Spieler 1").trim() || "Spieler 1";
    config.p2Name = (document.getElementById("jdcP2Name")?.value || "Spieler 2").trim() || "Spieler 2";
    saveNames(config.p1Name, config.p2Name);

    AudioBridge.resetQueue();
    AudioBridge.callCaller("unlock");

    state.throws = [];
    state.p1Throws = [];
    state.p2Throws = [];
    state.activePlayer = 0;
    state.waitingForTakeout = false;
    state.trainingActive = true;
    state.sessionFinished = false;
    state.isReplayingCorrection = false;
    lastNumThrows = 0;
    earlyTakeoutPending = false;

    const setupBox = document.getElementById("jdcSetupBox");
    if (setupBox) setupBox.style.display = "none";
    document.getElementById("mainGameGrid").style.display = "grid";
    updateUI();
    showFlash(isTwoPlayer() ? `JDC 2-Player gestartet: ${config.p1Name} vs. ${config.p2Name}` : "JDC Challenge gestartet!");
}

function abortTraining() {
    if (!state.trainingActive && getActiveThrows().length === 0) return;
    if (confirm("Aktuelle JDC Challenge wirklich abbrechen?")) {
        AudioBridge.resetQueue();
        AudioBridge.callCaller("clear");
        state.throws = [];
        state.p1Throws = [];
        state.p2Throws = [];
        state.trainingActive = false;
        state.sessionFinished = false;
        lastNumThrows = 0;
        earlyTakeoutPending = false;
        const setupBox = document.getElementById("jdcSetupBox");
        if (setupBox) setupBox.style.display = "block";
        document.getElementById("mainGameGrid").style.display = "none";
        updateUI();
        showFlash("Challenge abgebrochen");
    }
}

function buildVisitScores(throwsArr) {
    const out = [];
    for (let vIdx = 0; vIdx < JDC_VISITS.length; vIdx++) {
        const start = vIdx * 3;
        if (throwsArr.length < start + 3) break;
        out.push(computeVisitScore(throwsArr, vIdx));
    }
    return out;
}

function renderPartsSummaryTable(rows) {
    const head = rows.map(r => `<th style="text-align:right; padding:4px 8px;">${r.label}</th>`).join("");
    const line = (title, getter) =>
        `<tr><td style="padding:4px 8px; color:var(--muted);">${title}</td>` +
        rows.map(r => `<td style="text-align:right; padding:4px 8px; font-weight:700;">${getter(r)}</td>`).join("") +
        `</tr>`;

    return `
      <table style="width:100%; border-collapse:collapse; margin-top:10px; font-size:13px;">
        <thead>
          <tr style="border-bottom:1px solid var(--line); color:var(--muted);">
            <th style="text-align:left; padding:4px 8px;">Bereich</th>
            ${head}
          </tr>
        </thead>
        <tbody>
          ${line("Teil 1 (S10–15)", r => r.part1)}
          ${line("Teil 2 (Doubles)", r => r.part2)}
          ${line("Teil 3 (S15–20)", r => r.part3)}
          <tr style="border-top:1px solid var(--line);">
            <td style="padding:6px 8px; font-weight:700;">Gesamt</td>
            ${rows.map(r => `<td style="text-align:right; padding:6px 8px; font-weight:700; color:var(--green);">${r.totalScore}</td>`).join("")}
          </tr>
        </tbody>
      </table>
    `;
}

function renderMiniTimeline(visits) {
    if (!Array.isArray(visits) || !visits.length) return "";
    const groups = [["TEIL 1", 0, 6], ["TEIL 2", 6, 13], ["TEIL 3", 13, 19]];
    return `<div class="fx-tl" style="margin-top:12px;"><div class="tl-groups">` +
      groups.map(([name, a, b]) => {
        let cells = "";
        for (let v = a; v < b; v++) {
          const done = v < visits.length;
          const sc = done ? visits[v] : 0;
          const cls = done ? (sc === 0 ? "done zero" : sc >= 100 ? "done big" : "done") : "";
          cells += `<div class="pip ${cls}" style="width:24px;height:24px;font-size:10px;">${done ? sc : ""}</div>`;
        }
        return `<div><div class="tl-name">${name}</div><div class="tl-g">${cells}</div></div>`;
      }).join("") +
      `</div></div>`;
}

function buildJdcSummaryHtml(entry) {
    if (entry.mode === "two_players") {
        const p1 = entry.p1, p2 = entry.p2;
        return `
          <div style="text-align:left;">
            <div style="font-size:12px; color:var(--muted); margin-bottom:6px;">${entry.date || ""}</div>
            <div style="font-size:20px; font-weight:700; margin-bottom:8px;">
              Sieger: <span style="color:var(--green);">${entry.winner}</span>
            </div>
            <div style="display:flex; gap:14px; flex-wrap:wrap; margin-bottom:8px; font-size:13px;">
              <div><b>${p1.name}</b>: ${p1.totalScore} Pkt. (${p1.shirt})</div>
              <div><b>${p2.name}</b>: ${p2.totalScore} Pkt. (${p2.shirt})</div>
            </div>
            ${renderPartsSummaryTable([
              { label: p1.name, ...p1 },
              { label: p2.name, ...p2 }
            ])}
            ${p1.visits?.length ? `<div style="margin-top:10px; font-size:12px; color:var(--muted);"><b>${p1.name}</b> Verlauf</div>${renderMiniTimeline(p1.visits)}` : ""}
            ${p2.visits?.length ? `<div style="margin-top:10px; font-size:12px; color:var(--muted);"><b>${p2.name}</b> Verlauf</div>${renderMiniTimeline(p2.visits)}` : ""}
          </div>
        `;
    }

    return `
      <div style="text-align:left;">
        <div style="font-size:12px; color:var(--muted); margin-bottom:6px;">${entry.date || ""}</div>
        <div style="display:flex; justify-content:space-between; align-items:baseline; gap:12px; flex-wrap:wrap;">
          <div style="font-size:24px; font-weight:700; color:var(--green);">${entry.totalScore} Punkte</div>
          <div style="font-size:13px; font-weight:700;">Shirt: ${entry.shirt}</div>
        </div>
        ${renderPartsSummaryTable([{ label: "Score", ...entry }])}
        ${renderMiniTimeline(entry.visits)}
      </div>
    `;
}

function finishJDCSession() {
    state.sessionFinished = true;
    state.trainingActive = false;

    const history = JSON.parse(localStorage.getItem("jdcHistory") || "[]");
    const modal = document.getElementById("sessionFinishedModal");
    const content = modal?.querySelector(".modal-content");
    const resultText = document.getElementById("modalResultText");
    let entry;

    if (isTwoPlayer()) {
        const s1 = calculatePlayerStats(state.p1Throws);
        const s2 = calculatePlayerStats(state.p2Throws);
        const winner = s1.totalScore === s2.totalScore
            ? "Unentschieden"
            : (s1.totalScore > s2.totalScore ? config.p1Name : config.p2Name);

        entry = {
            mode: "two_players",
            date: new Date().toLocaleString("de-DE"),
            winner,
            p1: {
                name: config.p1Name,
                totalScore: s1.totalScore,
                part1: s1.part1,
                part2: s1.part2,
                part3: s1.part3,
                shirt: s1.shirt.name,
                visits: buildVisitScores(state.p1Throws)
            },
            p2: {
                name: config.p2Name,
                totalScore: s2.totalScore,
                part1: s2.part1,
                part2: s2.part2,
                part3: s2.part3,
                shirt: s2.shirt.name,
                visits: buildVisitScores(state.p2Throws)
            }
        };
        if (content) content.style.maxWidth = "640px";
    } else {
        const stats = calculatePlayerStats(state.throws);
        entry = {
            mode: "solo",
            date: new Date().toLocaleString("de-DE"),
            totalScore: stats.totalScore,
            part1: stats.part1,
            part2: stats.part2,
            part3: stats.part3,
            shirt: stats.shirt.name,
            visits: buildVisitScores(state.throws)
        };
        if (content) content.style.maxWidth = "520px";
    }

    history.push(entry);
    localStorage.setItem("jdcHistory", JSON.stringify(history));

    if (resultText) {
        resultText.innerHTML = buildJdcSummaryHtml(entry);
    }

    modal?.classList.remove("hidden");
}


function resetAutodartsBoard() {
    lastNumThrows = 0;
    earlyTakeoutPending = false;
    state.waitingForTakeout = false;
    fetch(`http://${boardIp}:3180/api/reset`, { method: "POST" })
        .then(() => showFlash("Board-Reset gesendet"))
        .catch(() => {
            fetch(`http://${boardIp}:3180/api/command?cmd=reset`, { mode: "no-cors" }).catch(() => {});
            showFlash("Board-Reset ausgelöst");
        });
}

function changeBoardIp() {
    const newIp = prompt("Gib die IP-Adresse deines Autodarts Boardmanagers ein:", boardIp);
    if (newIp && newIp.trim() !== "") {
        localStorage.setItem("autodarts_ip", newIp.trim());
        showFlash("IP gespeichert! Seite wird neu geladen...");
        setTimeout(() => location.reload(), 1000);
    }
}

function openStats() {
    window.location.href = "jdc-stats.html";
}

function showFlash(text) {
    const flash = document.getElementById("flashMessage");
    if (!flash) return;
    flash.textContent = text;
    flash.style.display = "block";
    clearTimeout(flash._timer);
    flash._timer = setTimeout(() => { flash.style.display = "none"; }, 1800);
}

document.addEventListener("DOMContentLoaded", () => {
    loadSavedNames();
    AudioBridge.syncButtons();
    populateCorrectionDropdown();
    document.getElementById("saveCorrectionBtn").addEventListener("click", saveCorrection);
    document.getElementById("cancelCorrectionBtn").addEventListener("click", closeCorrectionModal);
    connectWebSocket();
    updateUI();
});
