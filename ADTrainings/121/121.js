"use strict";

/* ==========================================
   121 CHECKOUT SOLO (20 LEGS) - Autodarts
========================================== */

const MAX_LEGS = 20;
const BOARD_NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

let boardIp = localStorage.getItem("autodarts_ip") || "192.168.2.91";
let ws = null;
let lastNumThrows = 0;

function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
    }
    return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

/* ==========================================
   SYNTHETISCHER SOUND (Web Audio API)
========================================== */
const soundEngine = {
    ctx: null,
    enabled: localStorage.getItem("dart121_sound") !== "false",

    initOnFirstClick() {
        const unlock = () => {
            if (!this.ctx) {
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx) this.ctx = new AudioCtx();
            }
            if (this.ctx && this.ctx.state === "suspended") {
                this.ctx.resume().catch(() => {});
            }
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
        };
        window.addEventListener("pointerdown", unlock);
        window.addEventListener("keydown", unlock);
    },

    tone(freq, duration, type = "sine", gainVal = 0.14, delay = 0) {
        if (!this.enabled || !this.ctx || this.ctx.state !== "running") return;
        const now = this.ctx.currentTime + delay;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);
    },

    playHit() {
        this.tone(587.33, 0.11, "triangle", 0.15, 0);
        this.tone(880, 0.16, "sine", 0.12, 0.05);
    },

    playMiss() {
        this.tone(185, 0.14, "sawtooth", 0.1, 0);
        this.tone(138.59, 0.22, "sawtooth", 0.09, 0.08);
    },

    playRoundCleared() {
        this.tone(523.25, 0.14, "triangle", 0.16, 0);
        this.tone(659.25, 0.14, "triangle", 0.16, 0.1);
        this.tone(783.99, 0.28, "triangle", 0.18, 0.2);
    },

    playStreak() {
        this.tone(587.33, 0.12, "triangle", 0.16, 0);
        this.tone(739.99, 0.12, "triangle", 0.16, 0.09);
        this.tone(880.00, 0.12, "triangle", 0.16, 0.18);
        this.tone(1174.66, 0.34, "sine", 0.18, 0.27);
    },

    playGameEnd() {
        const notes = [523.25, 659.25, 783.99, 1046.50, 783.99, 1046.50];
        notes.forEach((n, idx) => {
            this.tone(n, idx === notes.length - 1 ? 0.45 : 0.14, "triangle", 0.17, idx * 0.11);
        });
    }
};

function toggleSound() {
    soundEngine.enabled = !soundEngine.enabled;
    localStorage.setItem("dart121_sound", String(soundEngine.enabled));
    updateSoundButtonUI();
    if (soundEngine.enabled) {
        setTimeout(() => soundEngine.playHit(), 30);
    }
}

function updateSoundButtonUI() {
    const btn = document.getElementById("soundToggleBtn");
    if (!btn) return;
    if (soundEngine.enabled) {
        btn.textContent = "🔊 Ton: An";
        btn.className = "sound-on";
    } else {
        btn.textContent = "🔇 Ton: Aus";
        btn.className = "sound-off";
    }
}

/* ==========================================
   CHECKOUT-WEGE
========================================== */
const CHECKOUT_PATHS = {
    170: "T20 • T20 • DBULL", 167: "T20 • T19 • DBULL", 164: "T20 • T18 • DBULL",
    161: "T20 • T17 • DBULL", 160: "T20 • T20 • D20",   158: "T20 • T20 • D19",
    157: "T20 • T19 • D20",   156: "T20 • T20 • D18",   155: "T20 • T19 • D19",
    154: "T20 • T18 • D20",   153: "T20 • T19 • D18",   152: "T20 • T20 • D16",
    151: "T20 • T17 • D20",   150: "T20 • T18 • D18",   149: "T20 • T19 • D16",
    148: "T20 • T16 • D20",   147: "T20 • T17 • D18",   146: "T20 • T18 • D16",
    145: "T20 • T15 • D20",   144: "T20 • T20 • D12",   143: "T20 • T17 • D16",
    142: "T20 • T14 • D20",   141: "T20 • T19 • D12",   140: "T20 • T20 • D10",
    139: "T19 • T14 • D20",   138: "T20 • T18 • D12",   137: "T20 • T19 • D10",
    136: "T20 • T20 • D8",    135: "SBULL • T20 • DBULL",134: "T20 • T14 • D16",
    133: "T20 • T19 • D8",    132: "SBULL • SBULL • D16",131: "T20 • T13 • D16",
    130: "T20 • T20 • D5",    129: "T19 • T16 • D12",   128: "T18 • T14 • D16",
    127: "T20 • T17 • D8",    126: "T19 • T19 • D6",    125: "SBULL • T20 • D20",
    124: "T20 • T16 • D8",    123: "T19 • T16 • D9",    122: "T18 • T20 • D4",
    121: "T20 • T11 • D14",   120: "T20 • 20 • D20",    119: "T19 • T12 • D13",
    118: "T20 • 18 • D20",    117: "T20 • 17 • D20",    116: "T20 • 16 • D20",
    115: "T20 • 15 • D20",    114: "T20 • 14 • D20",    113: "T20 • 13 • D20",
    112: "T20 • 12 • D20",    111: "T20 • 19 • D16",    110: "T20 • 10 • D20",
    109: "T20 • 9 • D20",     108: "T20 • 16 • D16",    107: "T19 • 10 • D20",
    106: "T20 • 6 • D20",     105: "T20 • 13 • D16",    104: "T18 • 10 • D20",
    103: "T20 • 3 • D20",     102: "T20 • 10 • D16",    101: "T17 • 10 • D20",
    100: "T20 • D20",         99: "T19 • 10 • D16",     98: "T20 • D19",
    97: "T19 • D20",          96: "T20 • D18",          95: "T19 • D19",
    94: "T18 • D20",          93: "T19 • D18",          92: "T20 • D16",
    91: "T17 • D20",          90: "T18 • D18",          89: "T19 • D16",
    88: "T16 • D20",          87: "T17 • D18",          86: "T18 • D16",
    85: "T15 • D20",          84: "T20 • D12",          83: "T17 • D16",
    82: "DBULL • D16",        81: "T19 • D12",          80: "T20 • D10",
    79: "T13 • D20",          78: "T18 • D12",          77: "T19 • D10",
    76: "T20 • D8",           75: "T17 • D12",          74: "T14 • D16",
    73: "T19 • D8",           72: "T16 • D12",          71: "T13 • D16",
    70: "T10 • D20",          69: "T19 • D6",           68: "T20 • D4",
    67: "T17 • D8",           66: "T10 • D18",          65: "SBULL • D20",
    64: "T16 • D8",           63: "T13 • D12",          62: "T10 • D16",
    61: "SBULL • D18",        60: "20 • D20",           59: "19 • D20",
    58: "18 • D20",           57: "17 • D20",           56: "16 • D20",
    55: "15 • D20",           54: "14 • D20",           53: "13 • D20",
    52: "12 • D20",           51: "11 • D20",           50: "DBULL (oder 10 • D20)",
    49: "9 • D20",            48: "16 • D16",           47: "15 • D16",
    46: "6 • D20",            45: "13 • D16",           44: "12 • D16",
    43: "11 • D16",           42: "10 • D16",           41: "9 • D16"
};

const state = {
    currentTargetLevel: 121,
    highestCheckout: 0,
    legsWon: 0,
    legsLost: 0,
    winStreak: 0,
    doubleAttempts: 0,
    doubleHits: 0,
    legThrows: [],
    waitingForTakeout: false,
    pendingLegResult: null,
    sessionFinished: false
};

/* ==========================================
   LIVE-DARTBOARD SVG GENERATOR & UPDATER
========================================== */
const segmentCenters = {};

function polarToCartesian(cx, cy, r, angleDeg) {
    const rad = (angleDeg - 90) * Math.PI / 180.0;
    return {
        x: cx + r * Math.cos(rad),
        y: cy + r * Math.sin(rad)
    };
}

function createRingSectorPath(cx, cy, rInner, rOuter, startAngle, endAngle) {
    const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
    const p3 = polarToCartesian(cx, cy, rInner, endAngle);
    const p4 = polarToCartesian(cx, cy, rInner, startAngle);
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} ` +
           `A ${rOuter} ${rOuter} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} ` +
           `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} ` +
           `A ${rInner} ${rInner} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`;
}

function buildLiveDartboard() {
    const svg = document.getElementById("liveDartboardSvg");
    if (!svg) return;
    svg.innerHTML = "";

    const cx = 200;
    const cy = 200;
    const ns = "http://www.w3.org/2000/svg";

    const outerRing = document.createElementNS(ns, "circle");
    outerRing.setAttribute("cx", cx);
    outerRing.setAttribute("cy", cy);
    outerRing.setAttribute("r", "194");
    outerRing.setAttribute("fill", "#121214");
    outerRing.setAttribute("stroke", "rgba(244,239,230,0.16)");
    outerRing.setAttribute("stroke-width", "1.5");
    outerRing.setAttribute("id", "seg-MISS");
    outerRing.setAttribute("class", "dart-seg");
    svg.appendChild(outerRing);

    const rBullDouble = 11;
    const rBullSingle = 24;
    const rTrebleInner = 94;
    const rTrebleOuter = 108;
    const rDoubleInner = 152;
    const rDoubleOuter = 166;
    const rNumbers = 181;

    BOARD_NUMBERS.forEach((num, i) => {
        const startAngle = i * 18 - 9;
        const endAngle = i * 18 + 9;
        const midAngle = i * 18;
        const isDark = i % 2 === 0;

        const singleFill = isDark ? "#18181b" : "#262522";
        const ringFill = isDark ? "#2f2c27" : "#3a3630";

        const rings = [
            { id: `S${num}`, rIn: rBullSingle, rOut: rTrebleInner, fill: singleFill, rMid: (rBullSingle + rTrebleInner) / 2 },
            { id: `T${num}`, rIn: rTrebleInner, rOut: rTrebleOuter, fill: ringFill, rMid: (rTrebleInner + rTrebleOuter) / 2 },
            { id: `S${num}_OUT`, rIn: rTrebleOuter, rOut: rDoubleInner, fill: singleFill, rMid: (rTrebleOuter + rDoubleInner) / 2, alias: `S${num}` },
            { id: `D${num}`, rIn: rDoubleInner, rOut: rDoubleOuter, fill: ringFill, rMid: (rDoubleInner + rDoubleOuter) / 2 }
        ];

        rings.forEach(r => {
            const path = document.createElementNS(ns, "path");
            path.setAttribute("d", createRingSectorPath(cx, cy, r.rIn, r.rOut, startAngle, endAngle));
            path.setAttribute("fill", r.fill);
            path.setAttribute("stroke", "rgba(244,239,230,0.22)");
            path.setAttribute("stroke-width", "0.8");
            path.setAttribute("id", `seg-${r.id}`);
            path.setAttribute("class", "dart-seg");
            path.dataset.segKey = r.alias || r.id;
            svg.appendChild(path);

            if (!r.alias || r.id === `S${num}_OUT`) {
                segmentCenters[r.alias || r.id] = polarToCartesian(cx, cy, r.rMid, midAngle);
            }
        });

        const labelPos = polarToCartesian(cx, cy, rNumbers, midAngle);
        const text = document.createElementNS(ns, "text");
        text.setAttribute("x", labelPos.x.toFixed(1));
        text.setAttribute("y", labelPos.y.toFixed(1));
        text.setAttribute("fill", "#f4efe6");
        text.setAttribute("font-family", "Barlow Condensed, Arial Narrow, sans-serif");
        text.setAttribute("font-size", "14");
        text.setAttribute("font-weight", "700");
        text.setAttribute("text-anchor", "middle");
        text.setAttribute("dominant-baseline", "central");
        text.textContent = num;
        svg.appendChild(text);
    });

    const sbull = document.createElementNS(ns, "circle");
    sbull.setAttribute("cx", cx);
    sbull.setAttribute("cy", cy);
    sbull.setAttribute("r", rBullSingle);
    sbull.setAttribute("fill", "#262522");
    sbull.setAttribute("stroke", "rgba(244,239,230,0.35)");
    sbull.setAttribute("stroke-width", "1");
    sbull.setAttribute("id", "seg-SBULL");
    sbull.dataset.segKey = "SBULL";
    sbull.setAttribute("class", "dart-seg");
    svg.appendChild(sbull);
    segmentCenters["SBULL"] = { x: cx + 17, y: cy };

    const dbull = document.createElementNS(ns, "circle");
    dbull.setAttribute("cx", cx);
    dbull.setAttribute("cy", cy);
    dbull.setAttribute("r", rBullDouble);
    dbull.setAttribute("fill", "#34302b");
    dbull.setAttribute("stroke", "rgba(244,239,230,0.45)");
    dbull.setAttribute("stroke-width", "1");
    dbull.setAttribute("id", "seg-DBULL");
    dbull.dataset.segKey = "DBULL";
    dbull.setAttribute("class", "dart-seg");
    svg.appendChild(dbull);
    segmentCenters["DBULL"] = { x: cx, y: cy };
    segmentCenters["MISS"] = { x: 200, y: 12 };

    const pinsLayer = document.createElementNS(ns, "g");
    pinsLayer.setAttribute("id", "dartPinsLayer");
    svg.appendChild(pinsLayer);
}

function getNextTargetSegment(remaining) {
    const suggestion = getCheckoutSuggestion(remaining);
    if (!suggestion) return null;
    const firstStep = suggestion.split("•")[0].trim();
    const match = firstStep.match(/^(T\d+|D\d+|DBULL|SBULL|\d+)/);
    if (!match) return null;
    const token = match[1];
    if (/^\d+$/.test(token)) return `S${token}`;
    return token;
}

function updateLiveDartboard(remaining) {
    const svg = document.getElementById("liveDartboardSvg");
    if (!svg) return;

    svg.querySelectorAll(".dart-seg").forEach(el => {
        el.classList.remove("seg-target", "seg-hit", "seg-miss");
    });

    const pinsLayer = document.getElementById("dartPinsLayer");
    if (pinsLayer) pinsLayer.innerHTML = "";

    if (!state.waitingForTakeout && !state.sessionFinished && remaining > 0) {
        const targetSeg = getNextTargetSegment(remaining);
        if (targetSeg) {
            svg.querySelectorAll(`[data-seg-key="${targetSeg}"]`).forEach(el => {
                el.classList.add("seg-target");
            });
        }
    }

    let visitIndex = Math.floor(state.legThrows.length / 3);
    if (state.waitingForTakeout && state.legThrows.length > 0 && state.legThrows.length % 3 === 0) {
        visitIndex -= 1;
    }
    const startIdx = Math.max(0, visitIndex * 3);
    const currentThrows = state.legThrows.slice(startIdx, startIdx + 3);
    const ns = "http://www.w3.org/2000/svg";

    currentThrows.forEach((t, idx) => {
        const isMissOrBust = t.value === "MISS" || t.value === "BUST" || t.status === "bust" || t.score === 0;
        const segKey = (t.value === "MISS" || t.value === "BUST") ? "MISS" : t.value;

        if (segKey === "MISS") {
            const missRing = document.getElementById("seg-MISS");
            if (missRing) missRing.classList.add("seg-miss");
        } else {
            svg.querySelectorAll(`[data-seg-key="${segKey}"]`).forEach(el => {
                el.classList.remove("seg-target");
                el.classList.add(isMissOrBust ? "seg-miss" : "seg-hit");
            });
        }

        const basePos = segmentCenters[segKey] || { x: 200, y: 200 };
        const offsetAngle = idx * 2.1;
        const px = basePos.x + Math.cos(offsetAngle) * 4;
        const py = basePos.y + Math.sin(offsetAngle) * 4;

        if (pinsLayer) {
            const pin = document.createElementNS(ns, "circle");
            pin.setAttribute("cx", px.toFixed(1));
            pin.setAttribute("cy", py.toFixed(1));
            pin.setAttribute("r", "6");
            pin.setAttribute("fill", isMissOrBust ? "#ef4444" : "#22c55e");
            pin.setAttribute("stroke", "#0f0f10");
            pin.setAttribute("stroke-width", "2");
            pinsLayer.appendChild(pin);
        }
    });
}

/* ==========================================
   WEBSOCKET & SPIELLOGIK
========================================== */
function connectWebSocket() {
    try {
        ws = new WebSocket(`ws://${boardIp}:3180/api/events`);
    } catch (e) {
        console.error("WS Init Fehler:", e);
        return;
    }

    ws.onopen = () => {
        updateBoardStatusUI("ready", false);
    };

    ws.onerror = (err) => console.error("WS Fehler:", err);

    ws.onclose = () => {
        const badge = document.getElementById("boardStatusBadge");
        if (badge) {
            badge.textContent = "🔴 Board getrennt";
            badge.className = "status-offline";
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

            if (state.waitingForTakeout) {
                if (throws.length === 0) {
                    state.waitingForTakeout = false;
                    lastNumThrows = 0;

                    if (state.pendingLegResult) {
                        finalizeLeg(state.pendingLegResult);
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
}

function updateBoardStatusUI(status, isWaitingTakeout) {
    const badge = document.getElementById("boardStatusBadge");
    if (!badge) return;

    if (isWaitingTakeout || status === "takeout") {
        badge.textContent = "🎯 Bitte Pfeile ziehen (Takeout)";
        badge.className = "status-takeout";
    } else if (status === "throw" || status === "throwDetected" || status === "waitingForThrow" || status === "ready" || status === "idle") {
        badge.textContent = "🟢 Bereit zum Werfen";
        badge.className = "status-ready";
    } else {
        badge.textContent = `⚡ Status: ${status || "Verbunden"}`;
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
    const name = throwData.segmentName || "";
    const number = throwData.segmentNumber;
    const multiplier = throwData.multiplier;

    if (!name || name.startsWith("M") || name === "MISS" || multiplier === 0) {
        return { display: "MISS", number: 0, multiplier: 0, score: 0, isDouble: false };
    }

    if (name.toUpperCase().includes("BULL") || number === 25 || number === 50 || name === "25" || name === "50") {
        const isDouble = (multiplier === 2 || name.toUpperCase() === "DBULL" || number === 50 || name === "50");
        return {
            display: isDouble ? "DBULL" : "SBULL",
            number: 25,
            multiplier: isDouble ? 2 : 1,
            score: isDouble ? 50 : 25,
            isDouble: isDouble
        };
    }

    return {
        display: name,
        number: number,
        multiplier: multiplier,
        score: number * multiplier,
        isDouble: multiplier === 2
    };
}

function isDoubleFinishPossible(score) {
    return (score === 50) || (score >= 2 && score <= 40 && score % 2 === 0);
}

function registerThrow(hit) {
    if (state.legThrows.length >= 9 || state.pendingLegResult || state.sessionFinished) return;

    const scoreBeforeThrow = getCurrentRemaining();
    const wasOnDouble = isDoubleFinishPossible(scoreBeforeThrow);

    state.legThrows.push({
        id: generateId(),
        value: hit.display,
        score: hit.score,
        isDouble: hit.isDouble,
        wasOnDouble: wasOnDouble
    });

    evaluateLegState(true);
}

function evaluateLegState(playAudio = false) {
    let isLegWon = false;
    let runningScore = state.currentTargetLevel;
    const latestThrow = state.legThrows[state.legThrows.length - 1];

    for (let v = 0; v < 3; v++) {
        const startIdx = v * 3;
        const vThrows = state.legThrows.slice(startIdx, startIdx + 3);
        if (vThrows.length === 0) break;

        let vStart = runningScore;
        let vBust = false;

        for (let t of vThrows) {
            if (vBust || t.value === "BUST") {
                t.status = "bust";
                t.score = 0;
                t.isDouble = false;
                continue;
            }
            const next = runningScore - t.score;
            if (next === 0 && t.isDouble) {
                t.status = "checkout";
                runningScore = 0;
                isLegWon = true;
                break;
            } else if (next < 0 || next === 1 || (next === 0 && !t.isDouble)) {
                vBust = true;
                t.status = "bust";
                runningScore = vStart;
                break;
            } else {
                t.status = "valid";
                runningScore = next;
            }
        }
        if (isLegWon) break;
    }

    if (playAudio && latestThrow) {
        if (isLegWon) {
            if (state.winStreak + 1 >= 2) {
                soundEngine.playStreak();
            } else {
                soundEngine.playRoundCleared();
            }
        } else if (latestThrow.status === "bust" || latestThrow.value === "MISS" || latestThrow.score === 0) {
            soundEngine.playMiss();
        } else {
            soundEngine.playHit();
        }
    }

    if (isLegWon) {
        state.pendingLegResult = "WIN";
        state.waitingForTakeout = true;
        showFlash(`🎯 CHECKOUT! ${state.currentTargetLevel} gecheckt! – Bitte Pfeile ziehen`);
    } else if (state.legThrows.length >= 9) {
        state.pendingLegResult = "LOSS";
        state.waitingForTakeout = true;
        showFlash(`❌ Nicht gecheckt (Rest: ${runningScore}) – Bitte Pfeile ziehen`);
    } else if (state.legThrows.length % 3 === 0) {
        state.waitingForTakeout = true;
        showFlash(`Aufnahme beendet – Bitte Pfeile ziehen`);
    }

    updateUI();
}

function finalizeLeg(result) {
    state.legThrows.forEach(t => {
        if (t.value !== "BUST" && t.wasOnDouble) {
            state.doubleAttempts++;
            if (t.status === "checkout") {
                state.doubleHits++;
            }
        }
    });

    if (result === "WIN") {
        state.legsWon++;
        state.winStreak++;
        if (state.currentTargetLevel > state.highestCheckout) {
            state.highestCheckout = state.currentTargetLevel;
        }
        state.currentTargetLevel += 1;
    } else if (result === "LOSS") {
        state.legsLost++;
        state.winStreak = 0;
        state.currentTargetLevel = Math.max(121, state.currentTargetLevel - 1);
    }

    state.legThrows = [];
    state.pendingLegResult = null;

    const playedLegs = state.legsWon + state.legsLost;
    if (playedLegs >= MAX_LEGS) {
        finish20LegSession();
    } else if (result === "WIN") {
        const streakTxt = state.winStreak >= 2 ? ` • 🔥 ${state.winStreak}er Serie` : "";
        showFlash(`⬆️ Leg ${playedLegs + 1}/${MAX_LEGS} • Neues Ziel: ${state.currentTargetLevel}${streakTxt}`);
    } else {
        showFlash(`⬇️ Leg ${playedLegs + 1}/${MAX_LEGS} • Neues Ziel: ${state.currentTargetLevel}`);
    }
}

function finish20LegSession() {
    state.sessionFinished = true;
    soundEngine.playGameEnd();

    const totalLegs = state.legsWon + state.legsLost;
    const legCheckoutRate = totalLegs > 0 ? ((state.legsWon / totalLegs) * 100).toFixed(1) : "0.0";
    const doubleDartRate = state.doubleAttempts > 0 ? ((state.doubleHits / state.doubleAttempts) * 100).toFixed(1) : "0.0";

    const sessionRecord = {
        id: Date.now() + "-" + Math.random().toString(36).slice(2),
        date: new Date().toLocaleDateString() + " " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        legsWon: state.legsWon,
        legsLost: state.legsLost,
        totalLegs: totalLegs,
        checkoutRate: parseFloat(legCheckoutRate),
        doubleDartRate: parseFloat(doubleDartRate),
        highestCheckout: state.highestCheckout,
        endLevel: state.currentTargetLevel
    };

    let history = JSON.parse(localStorage.getItem("checkout121History") || "[]");
    history.push(sessionRecord);
    history.sort((a, b) => (b.checkoutRate - a.checkoutRate) || (b.highestCheckout - a.highestCheckout));
    localStorage.setItem("checkout121History", JSON.stringify(history));

    const rank = history.findIndex(item => item.id === sessionRecord.id) + 1;

    const resultText = document.getElementById("modalResultText");
    if (resultText) {
        resultText.innerHTML = `
            Du hast <b style="color:#22c55e;">${state.legsWon} von ${MAX_LEGS} Legs</b> gecheckt!<br>
            Checkout-Quote: <b style="color:#f59e0b;">${legCheckoutRate}%</b> • Doppel-Quote: <b>${doubleDartRate}%</b><br>
            Höchstes Finish: <b style="color:#22c55e;">${state.highestCheckout || "-"}</b> • Platz <b>#${rank}</b>
        `;
    }

    const hsContainer = document.getElementById("modalHighscoreList");
    if (hsContainer) {
        hsContainer.innerHTML = "";
        history.slice(0, 10).forEach((entry, idx) => {
            const row = document.createElement("div");
            row.style.cssText = "display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px solid rgba(244,239,230,0.08); font-size: 12px;";
            if (entry.id === sessionRecord.id) {
                row.style.color = "#f59e0b";
                row.style.fontWeight = "bold";
            }
            row.innerHTML = `
                <span>#${idx + 1} (${entry.date})</span>
                <span><b>${entry.checkoutRate.toFixed(1)}%</b> (${entry.legsWon}/${entry.totalLegs}) • Max: ${entry.highestCheckout || "-"}</span>
            `;
            hsContainer.appendChild(row);
        });
    }

    document.getElementById("sessionFinishedModal").classList.remove("hidden");
    updateUI();
}

function startNewSessionAfterFinish() {
    document.getElementById("sessionFinishedModal").classList.add("hidden");
    state.currentTargetLevel = 121;
    state.highestCheckout = 0;
    state.legsWon = 0;
    state.legsLost = 0;
    state.winStreak = 0;
    state.doubleAttempts = 0;
    state.doubleHits = 0;
    state.legThrows = [];
    state.waitingForTakeout = false;
    state.pendingLegResult = null;
    state.sessionFinished = false;
    updateUI();
}

function getCurrentRemaining() {
    let remaining = state.currentTargetLevel;
    for (let v = 0; v < 3; v++) {
        const startIdx = v * 3;
        const vThrows = state.legThrows.slice(startIdx, startIdx + 3);
        if (vThrows.length === 0) break;
        let vStart = remaining;
        let vBust = false;

        for (let t of vThrows) {
            if (vBust || t.value === "BUST") continue;
            const next = remaining - t.score;
            if (next === 0 && t.isDouble) {
                remaining = 0;
                break;
            } else if (next < 0 || next === 1 || (next === 0 && !t.isDouble)) {
                vBust = true;
                remaining = vStart;
                break;
            } else {
                remaining = next;
            }
        }
    }
    return Math.max(0, remaining);
}

function getCheckoutSuggestion(score) {
    if (score === 0) return "CHECKED!";
    if (score > 170 || [169, 168, 166, 165, 163, 162, 159].includes(score)) {
        return "Kein Finish möglich – Stellen!";
    }
    if (CHECKOUT_PATHS[score]) return CHECKOUT_PATHS[score];
    if (score <= 40 && score % 2 === 0) return `D${score / 2}`;
    if (score <= 40 && score % 2 === 1) return `1 • D${(score - 1) / 2}`;
    return "Stellen auf Doppel";
}

function getPlayerLevelText(rate, totalLegs) {
    if (totalLegs === 0) return "Niveau: Noch keine Legs gespielt";
    if (rate > 60) return "Niveau: 🏆 Profispieler (> 60%)";
    if (rate >= 40) return "Niveau: 🎯 Vereins-/Ligaspieler (40–50%)";
    if (rate >= 25) return "Niveau: 🍺 Guter Kneipenspieler (25–35%)";
    if (rate >= 10) return "Niveau: 🌱 Anfänger (10–20%)";
    return "Niveau: 🔥 Warm-Up (< 10%)";
}

function updateUI() {
    const remaining = getCurrentRemaining();
    const playedLegs = state.legsWon + state.legsLost;
    const legRate = playedLegs > 0 ? ((state.legsWon / playedLegs) * 100).toFixed(1) : "0.0";

    let liveDoubleAttempts = state.doubleAttempts;
    let liveDoubleHits = state.doubleHits;
    state.legThrows.forEach(t => {
        if (t.value !== "BUST" && t.wasOnDouble) {
            liveDoubleAttempts++;
            if (t.status === "checkout") liveDoubleHits++;
        }
    });
    const doubleRate = liveDoubleAttempts > 0 ? ((liveDoubleHits / liveDoubleAttempts) * 100).toFixed(1) : "0.0";

    const currentLegDisplay = Math.min(MAX_LEGS, playedLegs + 1);
    const legBadge = document.getElementById("legCounterBadge");
    if (legBadge) {
        legBadge.textContent = state.sessionFinished
            ? `Beendet (${MAX_LEGS} / ${MAX_LEGS} Legs)`
            : `Leg ${currentLegDisplay} / ${MAX_LEGS}`;
    }

    document.getElementById("checkoutRate").textContent = `${legRate}%`;
    document.getElementById("playerLevelBadge").textContent = getPlayerLevelText(parseFloat(legRate), playedLegs);
    document.getElementById("currentLevelTarget").textContent = state.currentTargetLevel;
    document.getElementById("highestCheckout").textContent = state.highestCheckout > 0 ? state.highestCheckout : "-";
    document.getElementById("legsWon").textContent = state.legsWon;
    document.getElementById("legsLost").textContent = state.legsLost;
    document.getElementById("doubleDartRate").textContent = `${doubleRate}%`;

    document.getElementById("remainingScore").textContent = remaining;
    document.getElementById("checkoutGuide").textContent = getCheckoutSuggestion(remaining);

    const dartsUsed = state.legThrows.length;
    const dartsLeft = Math.max(0, 9 - dartsUsed);
    const currentVisitNum = Math.min(3, Math.floor(dartsUsed / 3) + 1);

    document.getElementById("dartsLeftText").textContent = `${dartsLeft} / 9 Darts (Aufnahme ${currentVisitNum}/3)`;
    document.getElementById("dartsLeftBar").style.width = `${(dartsLeft / 9) * 100}%`;

    updateLiveDartboard(remaining);
    renderVisitList();
    renderCurrentVisitThrows();
}

function renderVisitList() {
    const container = document.getElementById("visitList");
    if (!container) return;
    container.innerHTML = "";

    let runningScore = state.currentTargetLevel;

    for (let v = 0; v < 3; v++) {
        const startIdx = v * 3;
        const visitThrows = state.legThrows.slice(startIdx, startIdx + 3);
        const row = document.createElement("div");
        row.className = "visit-row";

        const isCurrentVisit = Math.floor(state.legThrows.length / 3) === v && !state.pendingLegResult && !state.waitingForTakeout;
        if (isCurrentVisit) row.classList.add("active");

        if (visitThrows.length === 0) {
            row.innerHTML = `<span>Aufnahme ${v + 1}</span><span>- / - / -</span><span>${v === 0 ? "Start: " + state.currentTargetLevel : "-"}</span>`;
        } else {
            const labels = [0, 1, 2].map(i => visitThrows[i] ? visitThrows[i].value : "-").join(" / ");
            const hasBust = visitThrows.some(t => t.status === "bust");

            if (hasBust) {
                row.classList.add("bust");
                row.innerHTML = `<span>Aufnahme ${v + 1}</span><span>${labels}</span><span>BUST (${runningScore})</span>`;
            } else {
                const scored = visitThrows.reduce((sum, t) => sum + (t.value === "BUST" ? 0 : t.score), 0);
                runningScore -= scored;
                row.innerHTML = `<span>Aufnahme ${v + 1}</span><span>${labels}</span><span>Rest: ${runningScore}</span>`;
            }
        }
        container.appendChild(row);
    }
}

function renderCurrentVisitThrows() {
    const container = document.getElementById("lastThrows");
    if (!container) return;
    container.innerHTML = "";

    let visitIndex = Math.floor(state.legThrows.length / 3);
    if (state.waitingForTakeout && state.legThrows.length > 0 && state.legThrows.length % 3 === 0) {
        visitIndex -= 1;
    }

    const startIdx = Math.max(0, visitIndex * 3);
    const currentThrows = state.legThrows.slice(startIdx, startIdx + 3);
    const currentSlotOffset = startIdx;

    for (let i = 0; i < 3; i++) {
        const card = document.createElement("div");
        card.className = "throw-card";
        const t = currentThrows[i];
        const absoluteIndex = currentSlotOffset + i;

        if (t) {
            const isMiss = t.value === "MISS" || t.score === 0;
            if (t.status === "checkout") card.classList.add("checkout-throw");
            else if (t.status === "bust") card.classList.add("bust-throw");
            else if (isMiss) card.classList.add("miss-throw");
            else card.classList.add("valid-throw");

            card.innerHTML = `
                <div class="throw-hit">${t.value}</div>
                <div class="throw-score">${t.score} Pkt</div>
            `;
            card.onclick = () => openCorrectionModal(t.id, t.value, absoluteIndex);
        } else {
            card.classList.add("empty-slot");
            card.innerHTML = `
                <div class="throw-hit">-</div>
                <div class="throw-score">Pfeil ${i + 1}</div>
            `;
            card.onclick = () => openCorrectionModal(null, "MISS", absoluteIndex);
        }
        container.appendChild(card);
    }
}

function undoLastThrow() {
    if (state.legThrows.length === 0 || state.sessionFinished) return;

    state.legThrows.pop();
    state.pendingLegResult = null;
    state.waitingForTakeout = false;
    evaluateLegState(false);
    showFlash("Letzter Wurf zurückgenommen");
}

function resetSession() {
    if (confirm("Aktuelle 20-Legs-Einheit wirklich abbrechen? Es wird nichts in der Statistik gespeichert.")) {
        startNewSessionAfterFinish();
        showFlash("Einheit abgebrochen & zurückgesetzt");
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
let selectedAbsoluteIndex = null;

function populateCorrectionDropdown() {
    const select = document.getElementById("correctionSelect");
    if (!select) return;

    const options = ["MISS", "SBULL", "DBULL"];
    for (let n = 20; n >= 1; n--) {
        options.push(`S${n}`, `D${n}`, `T${n}`);
    }
    select.innerHTML = options.map(opt => `<option value="${opt}">${opt}</option>`).join("");
}

function openCorrectionModal(throwId, currentVal, absoluteIndex) {
    if (state.sessionFinished) return;
    selectedThrowId = throwId;
    selectedAbsoluteIndex = absoluteIndex;
    const select = document.getElementById("correctionSelect");
    if (select && currentVal !== "BUST") {
        select.value = currentVal;
    }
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

    if (selectedThrowId) {
        const idx = state.legThrows.findIndex(t => t.id === selectedThrowId);
        if (idx !== -1) {
            state.legThrows[idx].value = parsed.display;
            state.legThrows[idx].score = parsed.score;
            state.legThrows[idx].isDouble = parsed.isDouble;
            showFlash("Wurf korrigiert");
        }
    } else if (selectedAbsoluteIndex !== null) {
        while (state.legThrows.length < selectedAbsoluteIndex) {
            const scoreBefore = getCurrentRemaining();
            const wasOnDouble = isDoubleFinishPossible(scoreBefore);
            state.legThrows.push({
                id: generateId(),
                value: "MISS",
                score: 0,
                isDouble: false,
                wasOnDouble: wasOnDouble
            });
        }
        const scoreBefore = getCurrentRemaining();
        const wasOnDouble = isDoubleFinishPossible(scoreBefore);
        state.legThrows.push({
            id: generateId(),
            value: parsed.display,
            score: parsed.score,
            isDouble: parsed.isDouble,
            wasOnDouble: wasOnDouble
        });
        showFlash("Wurf manuell eingetragen");
    }

    state.pendingLegResult = null;
    state.waitingForTakeout = false;
    evaluateLegState(true);
    closeCorrectionModal();
}

function parseSegmentFromString(val) {
    if (val === "MISS") return { display: "MISS", score: 0, isDouble: false };
    if (val === "SBULL") return { display: "SBULL", score: 25, isDouble: false };
    if (val === "DBULL") return { display: "DBULL", score: 50, isDouble: true };

    const prefix = val.charAt(0);
    const num = parseInt(val.slice(1), 10);
    const mult = prefix === "D" ? 2 : prefix === "T" ? 3 : 1;
    return {
        display: val,
        score: num * mult,
        isDouble: mult === 2
    };
}

document.addEventListener("DOMContentLoaded", () => {
    soundEngine.initOnFirstClick();
    updateSoundButtonUI();
    buildLiveDartboard();
    populateCorrectionDropdown();
    document.getElementById("saveCorrectionBtn").addEventListener("click", saveCorrection);
    document.getElementById("cancelCorrectionBtn").addEventListener("click", closeCorrectionModal);
    updateUI();
    connectWebSocket();
});
