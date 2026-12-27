"use strict";

/* ==========================================
   POWER SCORING (Scolia Layout) - Autodarts
   Mit Zwei-Bedingungen-Prinzip & jederzeitiger Korrektur/Manuelleingabe
========================================== */

const MAX_ROUNDS = 10;
const POWER_SOUND_KEY = "powerScoringSoundEnabled";

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
const ws = new WebSocket(`ws://${boardIp}:3180/api/events`);
let lastNumThrows = 0;

const state = {
    currentRound: 1,      // 1 bis 10
    throws: [],           // Alle Würfe der aktuellen Einheit
    waitingForTakeout: false,
    sessionFinished: false,
    soundEnabled: localStorage.getItem(POWER_SOUND_KEY) !== "false"
};

let audioCtx = null;

/* ---------- CALLER & SOUND (Power-Scoring-Variante) ---------- */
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
    if (!state.soundEnabled) return;
    const engine = getCallerEngine();
    if (!engine || typeof engine[method] !== "function") return;
    try {
        engine[method](...args);
    } catch (_) {}
}

function mountCallerInPower(containerId = "callerMount") {
    const engine = getCallerEngine();
    const mount = document.getElementById(containerId);
    if (!engine || !mount) return null;
    if (typeof engine.mountUI === "function") engine.mountUI(mount);
    if (typeof engine.syncUI === "function") engine.syncUI();
    return engine;
}

function ensureAudioContext() {
    if (!state.soundEnabled) return null;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
    }
    return audioCtx;
}

function playTone(freq, duration = 0.12, type = "triangle", gainPeak = 0.12, delay = 0) {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.02);
}

function playPowerCue(cue, visitSum = 0) {
    if (!state.soundEnabled) return;

    const engine = getCallerEngine();
    if (engine) {
        const totalScore = state.throws.reduce((s, t) => s + t.score, 0);
        if (cue === "dart_triple") callCaller("dart", "T");
        else if (cue === "dart_bull") callCaller("dart", "BULL");
        else if (cue === "visit_180") callCaller("turn", 180, totalScore);
        else if (cue === "visit_high") callCaller("turn", visitSum, totalScore);
        else if (cue === "visit_low") callCaller("turn", visitSum, totalScore);
        else if (cue === "session_done") callCaller("gameShot");
        return;
    }

    if (cue === "dart_triple") {
        playTone(740, 0.09, "sine", 0.11);
    } else if (cue === "dart_bull") {
        playTone(880, 0.11, "triangle", 0.12);
    } else if (cue === "visit_180") {
        playTone(587.33, 0.12, "triangle", 0.14, 0);
        playTone(783.99, 0.12, "triangle", 0.14, 0.11);
        playTone(1046.5, 0.26, "triangle", 0.16, 0.22);
    } else if (cue === "visit_high") {
        playTone(659.25, 0.11, "triangle", 0.12, 0);
        playTone(880, 0.18, "triangle", 0.13, 0.1);
    } else if (cue === "visit_low") {
        playTone(260, 0.16, "sine", 0.09, 0);
    } else if (cue === "session_done") {
        playTone(523.25, 0.13, "triangle", 0.13, 0);
        playTone(659.25, 0.13, "triangle", 0.13, 0.13);
        playTone(783.99, 0.13, "triangle", 0.13, 0.26);
        playTone(1046.5, 0.35, "triangle", 0.15, 0.39);
    }
}

function updateSoundButtonUI() {
    const btn = document.getElementById("soundToggleBtn");
    if (!btn) return;
    btn.textContent = state.soundEnabled ? "Sound: AN" : "Sound: AUS";
    btn.classList.toggle("muted", !state.soundEnabled);
}

function togglePowerSound() {
    state.soundEnabled = !state.soundEnabled;
    localStorage.setItem(POWER_SOUND_KEY, String(state.soundEnabled));
    updateSoundButtonUI();
    if (state.soundEnabled) {
        callCaller("unlock");
        playTone(660, 0.08, "sine", 0.09);
        showFlash("Power-Scoring Sound aktiviert");
    } else {
        showFlash("Power-Scoring Sound stummgeschaltet");
    }
}

ws.onopen = () => {
    updateBoardStatusUI("ready", false);
};
ws.onerror = (err) => console.error("WS Fehler:", err);
ws.onclose = () => {
    const badge = document.getElementById("boardStatusBadge");
    if (badge) {
        badge.textContent = "Board getrennt";
        badge.className = "";
    }
};

ws.onmessage = (msg) => {
    if (state.sessionFinished) return;
    const event = JSON.parse(msg.data);
    if (!event.data) return;

    if (event.type === "state") {
        const data = event.data;
        const throws = data.throws || [];
        const status = data.status;

        // BEDINGUNG 2: Board ist physisch leer (Takeout erfolgt)
        if (state.waitingForTakeout) {
            if (throws.length === 0) {
                state.waitingForTakeout = false;
                lastNumThrows = 0;

                const roundThrows = getCurrentRoundThrows();
                if (roundThrows.length === 3 && state.currentRound < MAX_ROUNDS) {
                    state.currentRound++;
                    callCaller("clear");
                } else if (roundThrows.length === 3 && state.currentRound === MAX_ROUNDS) {
                    finishPowerSession();
                }
                updateUI();
            }
        }

        updateBoardStatusUI(status, state.waitingForTakeout);

        if (state.waitingForTakeout || state.sessionFinished) return;

        if (throws.length > 0) {
            processStateEvent(data);
        }
    }
};

function updateBoardStatusUI(status, isWaitingTakeout) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;

    if (isWaitingTakeout || status === "takeout") {
        badge.textContent = "Bitte Pfeile ziehen (Takeout)";
        badge.className = "status-takeout";
    } else if (status === "throw" || status === "throwDetected" || status === "waitingForThrow" || status === "ready" || status === "idle") {
        badge.textContent = "Bereit zum Werfen";
        badge.className = "status-ready";
    } else {
        badge.textContent = `Status: ${status || "Verbunden"}`;
        badge.className = "status-ready";
    }
}

function processStateEvent(data) {
    const throws = data.throws;
    if (!Array.isArray(throws) || state.waitingForTakeout) return;

    if (throws.length < lastNumThrows) {
        lastNumThrows = 0;
    }
    if (throws.length <= lastNumThrows) return;

    lastNumThrows = throws.length;
    const lastThrow = throws[throws.length - 1];
    const parsed = parseSegment(lastThrow);
    if (parsed) registerThrow(parsed);
}

function parseSegment(throwData) {
    if (!throwData || typeof throwData !== "object") {
        return { display: "MISS", score: 0, isTriple: false };
    }

    const rawName = String(
        throwData.segmentName ?? throwData.name ?? throwData.segment ?? ""
    ).trim();
    const upper = rawName.toUpperCase();

    const number = Number(
        throwData.segmentNumber ?? throwData.number ?? throwData.bedNumber ?? 0
    );
    const rawMult = throwData.multiplier ?? throwData.mult;
    const multiplier = rawMult !== undefined ? Number(rawMult) : null;

    if (
        upper === "MISS" ||
        upper === "M" ||
        /^M\d*$/.test(upper) ||
        multiplier === 0 ||
        (!rawName && !number)
    ) {
        return { display: "MISS", score: 0, isTriple: false };
    }

    if (upper.includes("BULL") || number === 25 || number === 50 || upper === "25" || upper === "50") {
        const isDouble =
            multiplier === 2 ||
            upper === "DBULL" ||
            upper === "50" ||
            number === 50;
        return {
            display: isDouble ? "DBULL" : "SBULL",
            score: isDouble ? 50 : 25,
            isTriple: false
        };
    }

    let mult = multiplier;
    let num = number;

    if (!num || mult === null || Number.isNaN(mult)) {
        const match = upper.match(/^([SDT])(\d{1,2})$/);
        if (match) {
            mult = match[1] === "T" ? 3 : match[1] === "D" ? 2 : 1;
            num = Number(match[2]);
        } else {
            mult = 1;
        }
    }

    const display = rawName || `${mult === 3 ? "T" : mult === 2 ? "D" : "S"}${num}`;
    return {
        display,
        score: num * mult,
        isTriple: mult === 3
    };
}

function getCurrentRoundThrows() {
    const startIdx = (state.currentRound - 1) * 3;
    return state.throws.slice(startIdx, startIdx + 3);
}

function registerThrow(hit) {
    const roundThrows = getCurrentRoundThrows();
    if (roundThrows.length >= 3 || state.sessionFinished) return;

    callCaller("unlock");

    state.throws.push({
        id: crypto.randomUUID(),
        value: hit.display,
        score: hit.score,
        isTriple: hit.isTriple
    });

    const updatedRoundThrows = getCurrentRoundThrows();
    if (updatedRoundThrows.length < 3) {
        if (hit.display === "DBULL" || hit.display === "SBULL") playPowerCue("dart_bull");
        else if (hit.isTriple) playPowerCue("dart_triple");
    }

    checkRoundCompletion();
    updateUI();
}

function checkRoundCompletion() {
    const updatedRoundThrows = getCurrentRoundThrows();
    if (updatedRoundThrows.length === 3) {
        state.waitingForTakeout = true;
        const visitSum = updatedRoundThrows.reduce((s, t) => s + t.score, 0);

        if (visitSum === 180) playPowerCue("visit_180", visitSum);
        else if (visitSum >= 100) playPowerCue("visit_high", visitSum);
        else if (visitSum === 0) playPowerCue("visit_low", visitSum);
        else callCaller("turn", visitSum, state.throws.reduce((s, t) => s + t.score, 0));

        showFlash(`Aufnahme ${state.currentRound}: ${visitSum} Punkte – Bitte Pfeile ziehen`);
    }
}

function finishPowerSession() {
    state.sessionFinished = true;
    playPowerCue("session_done");

    const totalScore = state.throws.reduce((sum, t) => sum + t.score, 0);
    const totalDarts = state.throws.length;
    const threeDartAvg = totalDarts > 0 ? ((totalScore / totalDarts) * 3).toFixed(1) : "0.0";
    const triples = state.throws.filter(t => t.isTriple).length;

    const sessionRecord = {
        id: Date.now() + "-" + Math.random().toString(36).slice(2),
        date: new Date().toLocaleDateString() + " " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        timestamp: Date.now(),
        totalScore: totalScore,
        average: parseFloat(threeDartAvg),
        triples: triples
    };

    let history = JSON.parse(localStorage.getItem("powerScoringHistory") || "[]");
    history.push(sessionRecord);
    history.sort((a, b) => b.totalScore - a.totalScore);
    localStorage.setItem("powerScoringHistory", JSON.stringify(history));

    const rank = history.findIndex(item => item.id === sessionRecord.id) + 1;

    const resultText = document.getElementById("modalResultText");
    if (resultText) {
        resultText.innerHTML = `
            Gesamtscore: <b style="color:#3ddc97; font-size:18px;">${totalScore} Punkte</b><br>
            3-Dart Average: <b style="color:#ffc83d; font-size:18px;">${threeDartAvg}</b><br>
            Platz in Bestenliste: <b>#${rank}</b>
        `;
    }

    const hsContainer = document.getElementById("modalHighscoreList");
    if (hsContainer) {
        hsContainer.innerHTML = "";
        history.slice(0, 10).forEach((entry, idx) => {
            const row = document.createElement("div");
            row.style.cssText = "display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 13px;";
            if (entry.id === sessionRecord.id) {
                row.style.color = "#ffc83d";
                row.style.fontWeight = "bold";
            }
            row.innerHTML = `<span>#${idx + 1} (${entry.date})</span> <span><b>${entry.totalScore} Pkt.</b></span>`;
            hsContainer.appendChild(row);
        });
    }

    document.getElementById("sessionFinishedModal").classList.remove("hidden");
    updateUI();
}

function startNewPowerSession() {
    callCaller("unlock");
    callCaller("clear");
    document.getElementById("sessionFinishedModal").classList.add("hidden");
    state.currentRound = 1;
    state.throws = [];
    state.waitingForTakeout = false;
    state.sessionFinished = false;
    updateUI();
}

function updateUI() {
    const totalScore = state.throws.reduce((sum, t) => sum + t.score, 0);
    const totalDarts = state.throws.length;
    const avg = totalDarts > 0 ? ((totalScore / totalDarts) * 3).toFixed(1) : "0.0";

    document.getElementById("totalScore").textContent = totalScore;
    document.getElementById("averageDisplay").textContent = avg;

    renderArcGauge();
    renderRoundsGrid();
    renderCurrentVisitThrows();
    updateFooterStats();
}

function polarToCartesian(cx, cy, r, angleInDegrees) {
    const angleInRadians = (angleInDegrees * Math.PI) / 180.0;
    return {
        x: cx + r * Math.cos(angleInRadians),
        y: cy + r * Math.sin(angleInRadians)
    };
}

function describeArcSegment(cx, cy, r, startAngle, endAngle) {
    const start = polarToCartesian(cx, cy, r, endAngle);
    const end = polarToCartesian(cx, cy, r, startAngle);
    const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
    return ["M", start.x.toFixed(2), start.y.toFixed(2), "A", r, r, 0, largeArcFlag, 0, end.x.toFixed(2), end.y.toFixed(2)].join(" ");
}

function renderArcGauge() {
    const group = document.getElementById("scoliaArcSegments");
    if (!group) return;

    const cx = 210;
    const cy = 195;
    const radius = 165;
    const totalStartAngle = 185;
    const totalEndAngle = 355;
    const totalSpan = totalEndAngle - totalStartAngle;
    const gapAngle = 4.2;
    const segmentSpan = (totalSpan - gapAngle * (MAX_ROUNDS - 1)) / MAX_ROUNDS;

    if (group.children.length !== MAX_ROUNDS) {
        group.innerHTML = "";
        for (let r = 1; r <= MAX_ROUNDS; r++) {
            const segStart = totalStartAngle + (r - 1) * (segmentSpan + gapAngle);
            const segEnd = segStart + segmentSpan;
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("d", describeArcSegment(cx, cy, radius, segStart, segEnd));
            path.setAttribute("class", "arc-segment");
            path.dataset.round = String(r);
            group.appendChild(path);
        }
    }

    Array.from(group.children).forEach((path) => {
        const r = Number(path.dataset.round);
        const startIdx = (r - 1) * 3;
        const roundThrows = state.throws.slice(startIdx, startIdx + 3);
        const isCompleted = roundThrows.length === 3;
        const isActive = !isCompleted && r === state.currentRound && !state.sessionFinished;

        path.classList.toggle("completed", isCompleted);
        path.classList.toggle("active", isActive);
    });
}

function renderRoundsGrid() {
    const container = document.getElementById("scoliaRoundsGrid");
    if (!container) return;
    container.innerHTML = "";

    for (let r = 1; r <= MAX_ROUNDS; r++) {
        const startIdx = (r - 1) * 3;
        const roundThrows = state.throws.slice(startIdx, startIdx + 3);
        const card = document.createElement("div");
        card.className = "scolia-round-card";

        if (r === state.currentRound && !state.sessionFinished) {
            card.classList.add("active");
        }

        const sum = roundThrows.reduce((s, t) => s + t.score, 0);
        const displayScore = roundThrows.length > 0 ? sum : 0;
        const percent = Math.min(100, (displayScore / 180) * 100);

        card.innerHTML = `
            <div class="scolia-round-bar" style="height: ${percent}%;"></div>
            <div class="scolia-round-score">${displayScore}</div>
            <div class="scolia-round-label">Runde ${r}</div>
        `;
        container.appendChild(card);
    }
}

function renderCurrentVisitThrows() {
    const container = document.getElementById("lastThrows");
    if (!container) return;
    container.innerHTML = "";

    const currentThrows = getCurrentRoundThrows();

    for (let i = 0; i < 3; i++) {
        const card = document.createElement("div");
        card.className = "throw-card";
        const t = currentThrows[i];

        if (t) {
            card.innerHTML = `
                <div class="throw-hit">${t.value}</div>
                <div class="throw-score">${t.score} Punkte</div>
            `;
            card.onclick = () => openCorrectionModal(t.id, t.value, i);
        } else {
            card.style.opacity = "0.45";
            card.innerHTML = `
                <div class="throw-hit">-</div>
                <div class="throw-score">Pfeil ${i + 1} (Klick zum Eintragen)</div>
            `;
            card.onclick = () => openCorrectionModal(null, "MISS", i);
        }
        container.appendChild(card);
    }
}

function updateFooterStats() {
    const history = JSON.parse(localStorage.getItem("powerScoringHistory") || "[]");
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const todayStr = now.toLocaleDateString();

    let bestToday = 0;
    let bestMonth = 0;
    let bestAllTime = 0;

    if (history.length > 0) {
        bestAllTime = Math.max(...history.map(s => s.totalScore));

        const todayEntries = history.filter(s => new Date(s.timestamp || s.date).toLocaleDateString() === todayStr);
        if (todayEntries.length > 0) {
            bestToday = Math.max(...todayEntries.map(s => s.totalScore));
        }

        const monthEntries = history.filter(s => {
            const d = new Date(s.timestamp || s.date);
            return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
        });
        if (monthEntries.length > 0) {
            bestMonth = Math.max(...monthEntries.map(s => s.totalScore));
        }
    }

    const monthNames = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
    document.getElementById("statMonthLabel").textContent = monthNames[currentMonth];

    document.getElementById("statToday").textContent = bestToday;
    document.getElementById("statMonth").textContent = bestMonth;
    document.getElementById("statAllTime").textContent = bestAllTime;
}

function undoLastThrow() {
    if (state.throws.length === 0 || state.sessionFinished) return;

    state.throws.pop();
    state.currentRound = Math.floor(state.throws.length / 3) + 1;
    state.waitingForTakeout = false;

    updateUI();
    showFlash("Letzter Wurf zurückgenommen");
}

function resetPowerSession() {
    if (confirm("Aktuelle Einheit wirklich abbrechen?")) {
        startNewPowerSession();
        showFlash("Einheit abgebrochen");
    }
}

function resetAutodartsBoard() {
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

function showFlash(text) {
    const flash = document.getElementById("flashMessage");
    if (!flash) return;
    flash.textContent = text;
    flash.style.display = "block";
    clearTimeout(flash._timer);
    flash._timer = setTimeout(() => { flash.style.display = "none"; }, 1800);
}

let selectedThrowId = null;
let selectedSlotIndex = null;

function populateCorrectionDropdown() {
    const select = document.getElementById("correctionSelect");
    if (!select) return;

    const options = ["MISS", "SBULL", "DBULL"];
    for (let n = 20; n >= 1; n--) {
        options.push(`S${n}`, `D${n}`, `T${n}`);
    }
    select.innerHTML = options.map(opt => `<option value="${opt}">${opt}</option>`).join("");
}

function openCorrectionModal(throwId, currentVal, slotIndex) {
    if (state.sessionFinished) return;
    selectedThrowId = throwId;
    selectedSlotIndex = slotIndex;
    const select = document.getElementById("correctionSelect");
    if (select) select.value = currentVal;
    document.getElementById("correctionModal").classList.remove("hidden");
}

function closeCorrectionModal() {
    selectedThrowId = null;
    selectedSlotIndex = null;
    document.getElementById("correctionModal").classList.add("hidden");
}

function saveCorrection() {
    const newVal = document.getElementById("correctionSelect").value;
    const parsed = parseSegmentFromString(newVal);

    if (selectedThrowId) {
        const t = state.throws.find(item => item.id === selectedThrowId);
        if (t) {
            t.value = parsed.display;
            t.score = parsed.score;
            t.isTriple = parsed.isTriple;
            showFlash("Wurf korrigiert");
        }
    } else if (selectedSlotIndex !== null) {
        while (getCurrentRoundThrows().length < selectedSlotIndex) {
            state.throws.push({
                id: crypto.randomUUID(),
                value: "MISS",
                score: 0,
                isTriple: false
            });
        }
        state.throws.push({
            id: crypto.randomUUID(),
            value: parsed.display,
            score: parsed.score,
            isTriple: parsed.isTriple
        });

        checkRoundCompletion();
        showFlash("Wurf manuell eingetragen");
    }

    updateUI();
    closeCorrectionModal();
}

function parseSegmentFromString(val) {
    if (val === "MISS") return { display: "MISS", score: 0, isTriple: false };
    if (val === "SBULL") return { display: "SBULL", score: 25, isTriple: false };
    if (val === "DBULL") return { display: "DBULL", score: 50, isTriple: false };

    const prefix = val.charAt(0);
    const num = parseInt(val.slice(1), 10);
    const mult = prefix === "D" ? 2 : prefix === "T" ? 3 : 1;
    return {
        display: val,
        score: num * mult,
        isTriple: mult === 3
    };
}

document.addEventListener("DOMContentLoaded", () => {
    mountCallerInPower("callerMount");
    updateSoundButtonUI();
    populateCorrectionDropdown();
    document.getElementById("saveCorrectionBtn").addEventListener("click", saveCorrection);
    document.getElementById("cancelCorrectionBtn").addEventListener("click", closeCorrectionModal);
    updateUI();
});

/* ---------- ADEdart + Caller Reihenfolge-Wrapper (Power Scoring) ---------- */
(() => {
    if (window.__ADPowerEdartWrapped) return;
    window.__ADPowerEdartWrapped = true;

    const fxEnabled = () => {
        const fx = window.ADEdart;
        return Boolean(fx && (typeof fx.isEnabled === "function" ? fx.isEnabled() : fx.mode === "on"));
    };

    const playFx = (label) => {
        const fx = window.ADEdart;
        if (!fx || !label || !fxEnabled()) return Promise.resolve(false);
        const fn = typeof fx.playDart === "function" ? fx.playDart.bind(fx) : fx.play.bind(fx);
        const playPromise = Promise.resolve().then(() => fn(label)).catch(() => false);
        const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(false), 1800));
        return Promise.race([playPromise, timeoutPromise]);
    };

    let queue = Promise.resolve();
    let lastTurnSig = "";
    let lastTurnAt = 0;

    const enqueue = (task) => {
        queue = queue.then(task, task);
        return queue;
    };

    const origNew = startNewPowerSession;
    startNewPowerSession = function (...args) {
        queue = Promise.resolve();
        lastTurnSig = "";
        lastTurnAt = 0;
        return origNew.apply(this, args);
    };

    const origRegister = registerThrow;
    registerThrow = function (hit) {
        const countBefore = state.throws.length;
        const res = origRegister.call(this, hit);
        if (state.throws.length > countBefore && hit && hit.display) {
            enqueue(() => playFx(hit.display));
        }
        return res;
    };

    const origCallCaller = callCaller;
    callCaller = function (method, ...args) {
        if (method === "turn" || method === "gameShot" || method === "bust") {
            const now = Date.now();
            const sig = `${method}:${args.join(",")}:${state.currentRound}:${state.throws.length}`;
            if (sig === lastTurnSig && now - lastTurnAt < 1200) return;
            lastTurnSig = sig;
            lastTurnAt = now;

            enqueue(() => {
                origCallCaller(method, ...args);
            });
            return;
        }
        return origCallCaller(method, ...args);
    };
})();
