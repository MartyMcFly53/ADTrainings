(() => {
  const STORAGE_KEY = "adtrainings_finishing50_stats_v1";

  const CHECKOUT_HINTS = {
    170: "T20 → T20 → Bull", 167: "T20 → T19 → Bull", 164: "T20 → T18 → Bull",
    161: "T20 → T17 → Bull", 160: "T20 → T20 → D20", 158: "T20 → T20 → D19",
    157: "T20 → T19 → D20", 156: "T20 → T20 → D18", 150: "T20 → T18 → D18",
    140: "T20 → T20 → D10", 130: "T20 → T20 → D5", 121: "T20 → T11 → D14",
    120: "T20 → S20 → D20", 110: "T20 → S18 → D16", 100: "T20 → D20",
    90: "T20 → D15", 85: "T15 → D20", 80: "T20 → D10", 75: "T17 → D12",
    70: "T10 → D20", 65: "S25 → D20", 60: "S20 → D20", 55: "S15 → D20",
    52: "S20 → D16", 50: "S18 → D16", 48: "S16 → D16", 45: "S13 → D16",
    40: "D20", 36: "D18", 32: "D16", 30: "D15", 24: "D12", 20: "D10",
    16: "D8", 12: "D6", 10: "D5", 8: "D4", 4: "D2", 2: "D1"
  };

  const state = {
    cfg: { startFinish: 50, step: 5, rounds: 15, maxDarts: 3, safeFloor: true, boardIp: "localhost" },
    round: 1,
    target: 50,
    remaining: 50,
    carriedDarts: [],
    currentTurnDarts: [],
    lastBoardThrowsCount: 0,
    waitingForTakeout: false,
    pendingOutcome: null,
    roundTransitioning: false,
    checkedCount: 0,
    streak: 0,
    bestStreak: 0,
    peak: 50,
    dartsOnCheckouts: [],
    history: [],
    soundOn: true,
    hintOn: true,
    active: false,
    editIndex: null,
    editMult: 1
  };

  const $ = (id) => document.getElementById(id);

  function getStoredIp() {
    try {
      return (localStorage.getItem("autodarts_ip") || "").trim() || "localhost";
    } catch (_) {
      return "localhost";
    }
  }

  function syncIpButtonLabel(ip) {
    const btn = $("btn-ip");
    if (!btn) return;
    const host = (ip || getStoredIp())
      .replace(/^wss?:\/\//i, "")
      .replace(/^https?:\/\//i, "")
      .split("/")[0];
    btn.textContent = `🌐 IP: ${host || "localhost"}`;
    btn.title = `Board-IP ändern (aktuell: ${host || "localhost"})`;
  }

  function parseDart(dart) {
    const segObj = dart && typeof dart.segment === "object" && dart.segment !== null ? dart.segment : null;
    const rawName = String(
      (dart && (dart.name || dart.segmentName || (segObj && segObj.name))) || "MISS"
    ).toUpperCase();
    const mult = Number((dart && (dart.multiplier ?? dart.mult ?? (segObj && segObj.multiplier))) ?? 0);
    let num = Number((dart && (dart.segmentNumber ?? dart.num ?? (segObj && segObj.number))) ?? 0);

    if (rawName === "MISS" || rawName.startsWith("M") || rawName === "0" || mult === 0 || dart.bed === "outside") {
      return { label: "MISS", value: 0, mult: 0, score: 0, isDouble: false };
    }
    if (rawName.includes("BULL") || num === 25 || num === 50) {
      const isDouble = rawName === "DBULL" || rawName === "D25" || num === 50 || mult === 2;
      return { label: isDouble ? "D25" : "S25", value: 25, mult: isDouble ? 2 : 1, score: isDouble ? 50 : 25, isDouble };
    }
    const score = Number(dart.points ?? 0) > 0 ? Number(dart.points) : num * mult;
    const prefix = mult === 3 ? "T" : mult === 2 ? "D" : "S";
    return { label: `${prefix}${num}`, value: num, mult, score, isDouble: mult === 2 };
  }

  function clearTakeoutState(throwsLen = 0) {
    state.waitingForTakeout = false;
    state.pendingOutcome = null;
    state.lastBoardThrowsCount = throwsLen;
    $("edit-modal").classList.add("hidden");
    state.editIndex = null;
    updateBoardBadge("ready", false);
  }

  function handleEarlyTakeout() {
    if (!state.active || state.roundTransitioning) return;

    const combined = [...state.carriedDarts, ...state.currentTurnDarts];
    if (combined.length === 0) {
      clearTakeoutState(0);
      state.remaining = state.target;
      render();
      return;
    }

    const evalRes = recomputeFromDarts(combined);
    state.remaining = evalRes.remaining;

    if (evalRes.outcome) {
      clearTakeoutState(0);
      resolveRound(evalRes.outcome.win, evalRes.outcome.text);
      return;
    }

    if (state.cfg.maxDarts === 6 && state.carriedDarts.length === 0) {
      state.carriedDarts = state.currentTurnDarts.slice(0, 3);
      state.currentTurnDarts = [];
      clearTakeoutState(0);
      $("status-banner").textContent = `Aufnahme abgebrochen (${state.carriedDarts.length}/3) — Nächste 3 Darts (Rest ${state.remaining})`;
      render();
      return;
    }

    clearTakeoutState(0);
    resolveRound(false, `Aufnahme vorzeitig beendet (Rest ${state.remaining}) (-${state.cfg.step})`);
  }

  const board = new window.AutodartsBoardAdapter(
    {
      onState({ throws, status }) {
        if (!state.active) {
          updateBoardBadge(status, false);
          return;
        }

        if (state.roundTransitioning) {
          updateBoardBadge(status, false);
          return;
        }

        const maxTurnDarts = Math.min(3, state.cfg.maxDarts - state.carriedDarts.length);
        if (!state.waitingForTakeout && !state.pendingOutcome && state.currentTurnDarts.length < maxTurnDarts) {
          if (throws.length < state.lastBoardThrowsCount) {
            state.lastBoardThrowsCount = throws.length;
          }
          if (throws.length > state.lastBoardThrowsCount) {
            while (
              state.lastBoardThrowsCount < throws.length &&
              state.currentTurnDarts.length < maxTurnDarts &&
              !state.pendingOutcome
            ) {
              const parsed = parseDart(throws[state.lastBoardThrowsCount]);
              state.lastBoardThrowsCount += 1;
              processDart(parsed);
            }
          }
        }

        if (state.waitingForTakeout) {
          updateBoardBadge("takeout", true);
          if (throws.length === 0 && status !== "takeout") {
            state.waitingForTakeout = false;
            state.lastBoardThrowsCount = 0;
            updateBoardBadge("ready", false);
            advanceAfterTakeout();
          }
          return;
        }

        // Wie in X01 / Shanghai: vorzeitiges Herausziehen nach 1-2 Darts schließt die Aufnahme ab
        if (throws.length === 0 && status !== "takeout") {
          state.lastBoardThrowsCount = 0;
          if (state.currentTurnDarts.length > 0) {
            handleEarlyTakeout();
          }
          return;
        }

        updateBoardBadge(status, false);
      }
    },
    (status, waiting) => updateBoardBadge(status, waiting)
  );

  function updateBoardBadge(status, waiting) {
    const el = $("boardStatusBadge");
    if (!el) return;
    el.classList.remove("online", "takeout");
    if (waiting || status === "takeout") {
      el.classList.add("takeout");
      el.querySelector(".label").textContent = "Bitte Pfeile ziehen";
    } else if (status === "disconnected") {
      el.querySelector(".label").textContent = "Board getrennt";
    } else {
      el.classList.add("online");
      el.querySelector(".label").textContent = "Board: Bereit";
    }
  }

  function recomputeFromDarts(darts) {
    let rem = state.target;
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      const next = rem - d.score;
      if (next === 0 && d.isDouble) {
        return { remaining: 0, outcome: { win: true, dartsUsed: i + 1, text: `Geknackt mit ${d.label}! (+${state.cfg.step})` } };
      }
      if (next < 0 || next === 1 || (next === 0 && !d.isDouble)) {
        return { remaining: state.target, outcome: { win: false, dartsUsed: darts.length, text: `Bust (${d.label})! (-${state.cfg.step})` } };
      }
      rem = next;
    }
    return { remaining: rem, outcome: null };
  }

  function processDart(parsed) {
    state.currentTurnDarts.push(parsed);
    const combined = [...state.carriedDarts, ...state.currentTurnDarts];
    const evalRes = recomputeFromDarts(combined);
    state.remaining = evalRes.remaining;

    if (evalRes.outcome) {
      state.pendingOutcome = evalRes.outcome;
      state.waitingForTakeout = true;
      $("status-banner").textContent = `${evalRes.outcome.text} — Bitte Pfeile ziehen`;
      render();
      return;
    }

    const maxTurnDarts = Math.min(3, state.cfg.maxDarts - state.carriedDarts.length);
    if (state.currentTurnDarts.length >= maxTurnDarts) {
      if (state.cfg.maxDarts === 6 && state.carriedDarts.length === 0) {
        state.pendingOutcome = { mode: "carry6", text: `3/6 Darts (Rest ${state.remaining}) — Bitte Pfeile ziehen` };
      } else {
        state.pendingOutcome = { win: false, dartsUsed: combined.length, text: `Rest ${state.remaining} (-${state.cfg.step})` };
      }
      state.waitingForTakeout = true;
      $("status-banner").textContent = state.pendingOutcome.text;
      render();
      return;
    }

    $("status-banner").textContent = `${combined.length}/${state.cfg.maxDarts} Darts — Rest ${state.remaining}`;
    render();
  }

  function advanceAfterTakeout() {
    const out = state.pendingOutcome;
    state.pendingOutcome = null;

    if (out && out.mode === "carry6") {
      state.carriedDarts = state.currentTurnDarts.slice(0, 3);
      state.currentTurnDarts = [];
      $("status-banner").textContent = `Nächste 3 Darts (4–6) — Rest ${state.remaining}`;
      render();
      return;
    }

    if (out) {
      resolveRound(out.win, out.text);
      return;
    }

    handleEarlyTakeout();
  }

  function resolveRound(win, message) {
    state.roundTransitioning = true;
    const card = $("vault-card");
    card.classList.remove("state-win", "state-fail");
    const prevTarget = state.target;

    if (win) {
      state.checkedCount += 1;
      state.streak += 1;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
      state.peak = Math.max(state.peak, prevTarget);
      state.target = Math.min(170, prevTarget + state.cfg.step);
      card.classList.add("state-win");
    } else {
      state.streak = 0;
      const floor = state.cfg.safeFloor ? state.cfg.startFinish : 2;
      state.target = Math.max(floor, prevTarget - state.cfg.step);
      card.classList.add("state-fail");
    }

    state.history.push({ round: state.round, target: prevTarget, win });
    $("vault-state-label").textContent = win ? "● ENTRIEGELT ●" : "● FEHLGESCHLAGEN ●";
    $("status-banner").textContent = message;
    render();

    setTimeout(() => {
      card.classList.remove("state-win", "state-fail");
      state.roundTransitioning = false;
      if (state.round >= state.cfg.rounds) {
        finishSession();
        return;
      }
      state.round += 1;
      state.remaining = state.target;
      state.carriedDarts = [];
      state.currentTurnDarts = [];
      state.lastBoardThrowsCount = 0;
      state.waitingForTakeout = false;
      state.pendingOutcome = null;
      $("vault-state-label").textContent = "● VERRIEGELT ●";
      $("status-banner").textContent = `Runde ${state.round} — Ziel: ${state.target}`;
      render();
    }, 900);
  }

  function openEditModal(index) {
    if (!state.active || state.roundTransitioning) return;
    state.editIndex = index;
    state.editMult = 1;
    $("edit-title").textContent = `Dart #${index + 1} korrigieren`;
    document.querySelectorAll("#edit-mult-row .chip").forEach((b) => b.classList.toggle("active", Number(b.dataset.mult) === 1));
    $("edit-modal").classList.remove("hidden");
  }

  function applyCorrection(value, mult) {
    if (state.editIndex === null) return;
    const isDouble = value !== 0 && mult === 2;
    const label = value === 0 ? "MISS" : value === 25 ? (isDouble ? "D25" : "S25") : `${mult === 3 ? "T" : mult === 2 ? "D" : "S"}${value}`;
    const entry = { label, value, mult: value === 0 ? 0 : mult, score: value === 0 ? 0 : value * mult, isDouble };

    const combined = [...state.carriedDarts, ...state.currentTurnDarts];
    while (combined.length <= state.editIndex) combined.push({ label: "MISS", value: 0, mult: 0, score: 0, isDouble: false });
    combined[state.editIndex] = entry;

    if (state.cfg.maxDarts === 6 && state.carriedDarts.length > 0) {
      state.carriedDarts = combined.slice(0, 3);
      state.currentTurnDarts = combined.slice(3, 6);
    } else {
      state.carriedDarts = [];
      state.currentTurnDarts = combined.slice(0, 3);
    }

    const evalRes = recomputeFromDarts(combined);
    state.remaining = evalRes.remaining;
    state.pendingOutcome = evalRes.outcome;
    $("edit-modal").classList.add("hidden");
    state.editIndex = null;
    render();
  }

  function finishSession() {
    state.active = false;
    state.roundTransitioning = false;
    const rate = Math.round((state.checkedCount / state.cfg.rounds) * 100);
    $("res-checked").textContent = `${state.checkedCount} / ${state.cfg.rounds}`;
    $("res-rate").textContent = `${rate}%`;
    $("res-peak").textContent = state.peak;
    $("res-streak").textContent = state.bestStreak;
    $("res-avg").textContent = "—";
    $("res-end").textContent = state.target;
    $("result-modal").classList.remove("hidden");

    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      list.unshift({ date: new Date().toISOString(), rounds: state.cfg.rounds, checked: state.checkedCount, rate, peak: state.peak, bestStreak: state.bestStreak });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
    } catch (_) {}
  }

  function render() {
    $("hud-round").textContent = `${state.round} / ${state.cfg.rounds}`;
    $("hud-target").textContent = state.target;
    $("hud-step").textContent = `±${state.cfg.step}`;
    $("hud-checked").textContent = state.checkedCount;
    $("hud-streak").textContent = state.streak;
    $("hud-peak").textContent = state.peak;
    $("remaining-display").textContent = state.remaining;
    $("hint-display").textContent = state.hintOn ? (CHECKOUT_HINTS[state.remaining] || "") : "";

    const isSecondTurn = state.cfg.maxDarts === 6 && state.carriedDarts.length > 0;
    const firstTurnBar = $("first-turn-bar");
    if (firstTurnBar) {
      if (isSecondTurn) {
        const labels = state.carriedDarts.map((d) => d.label).join(" · ");
        firstTurnBar.innerHTML = `<span class="ft-label">1. Aufnahme:</span><span>${labels}</span>`;
        firstTurnBar.classList.remove("hidden");
      } else {
        firstTurnBar.innerHTML = "";
        firstTurnBar.classList.add("hidden");
      }
    }

    const offset = isSecondTurn ? 3 : 0;
    const visibleDarts = state.currentTurnDarts.slice(0, 3);
    const rack = $("dart-slots");
    rack.innerHTML = "";

    for (let i = 0; i < 3; i++) {
      const d = visibleDarts[i];
      const globalIndex = offset + i;
      const slot = document.createElement("button");
      slot.type = "button";
      slot.className = "dart-slot" + (d ? " filled" : "");
      slot.innerHTML = d ? `${d.label}<small>D${globalIndex + 1}</small>` : `—<small>D${globalIndex + 1}</small>`;
      slot.addEventListener("click", () => openEditModal(globalIndex));
      rack.appendChild(slot);
    }

    $("btn-force-takeout").classList.toggle("hidden", !state.waitingForTakeout);

    const hist = $("history-chips");
    hist.innerHTML = "";
    state.history.slice(-14).forEach((h) => {
      const el = document.createElement("span");
      el.className = `h-chip ${h.win ? "win" : "fail"}`;
      el.textContent = `#${h.round} ${h.target} ${h.win ? "✓" : "✕"}`;
      hist.appendChild(el);
    });
  }

  function initUI() {
    state.cfg.boardIp = getStoredIp();
    syncIpButtonLabel(state.cfg.boardIp);
    board.connect(state.cfg.boardIp);

    $("btn-ip").addEventListener("click", () => {
      const current = getStoredIp();
      const input = prompt(
        "Board-IP / Host eingeben (leer = Fallback localhost):",
        current === "localhost" ? "" : current
      );
      if (input === null) return;

      const nextIp = input.trim() || "localhost";
      try { localStorage.setItem("autodarts_ip", nextIp); } catch (_) {}

      state.cfg.boardIp = nextIp;
      state.lastBoardThrowsCount = 0;
      syncIpButtonLabel(nextIp);
      board.connect(nextIp);
    });

    window.addEventListener("storage", (evt) => {
      if (evt.key === "autodarts_ip" || evt.key === null) {
        state.cfg.boardIp = getStoredIp();
        syncIpButtonLabel(state.cfg.boardIp);
        board.reconnectIfChanged();
      }
    });

    document.querySelectorAll("[data-step-target]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.stepTarget);
        inp.value = Math.min(Number(inp.max), Math.max(Number(inp.min), (parseInt(inp.value, 10) || 0) + parseInt(btn.dataset.delta, 10)));
      });
    });
    document.querySelectorAll("#cfg-step-group .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("#cfg-step-group .chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.cfg.step = parseInt(chip.dataset.val, 10);
      });
    });
    document.querySelectorAll("#cfg-darts-group .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        document.querySelectorAll("#cfg-darts-group .chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.cfg.maxDarts = parseInt(chip.dataset.val, 10);
      });
    });

    const numGrid = $("edit-num-grid");
    for (let i = 1; i <= 20; i++) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.textContent = i;
      b.addEventListener("click", () => applyCorrection(i, state.editMult));
      numGrid.appendChild(b);
    }
    document.querySelectorAll("#edit-mult-row .chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.editMult = Number(btn.dataset.mult);
        document.querySelectorAll("#edit-mult-row .chip").forEach((b) => b.classList.toggle("active", b === btn));
      });
    });
    document.querySelectorAll("[data-special]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sp = Number(btn.dataset.special);
        if (sp === 0) applyCorrection(0, 0);
        else if (sp === 25) applyCorrection(25, 1);
        else applyCorrection(25, 2);
      });
    });
    $("btn-edit-cancel").addEventListener("click", () => $("edit-modal").classList.add("hidden"));

    $("btn-start").addEventListener("click", () => {
      state.cfg.boardIp = getStoredIp();
      syncIpButtonLabel(state.cfg.boardIp);
      state.cfg.startFinish = Math.min(170, Math.max(2, parseInt($("cfg-start").value, 10) || 50));
      state.cfg.rounds = Math.min(200, Math.max(1, parseInt($("cfg-rounds").value, 10) || 15));
      state.cfg.safeFloor = $("cfg-floor").checked;

      state.round = 1;
      state.target = state.cfg.startFinish;
      state.remaining = state.target;
      state.carriedDarts = [];
      state.currentTurnDarts = [];
      state.lastBoardThrowsCount = 0;
      state.waitingForTakeout = false;
      state.pendingOutcome = null;
      state.roundTransitioning = false;
      state.checkedCount = 0;
      state.streak = 0;
      state.bestStreak = 0;
      state.peak = state.target;
      state.history = [];
      state.active = true;

      $("setup-screen").classList.add("hidden");
      $("game-screen").classList.remove("hidden");
      $("vault-state-label").textContent = "● VERRIEGELT ●";
      $("status-banner").textContent = `Runde 1 — Ziel: ${state.target}`;

      board.connect(state.cfg.boardIp);
      render();
    });

    $("btn-force-takeout").addEventListener("click", () => {
      if (!state.active || state.roundTransitioning) return;
      if (state.waitingForTakeout) {
        state.waitingForTakeout = false;
        state.lastBoardThrowsCount = 0;
        updateBoardBadge("ready", false);
        advanceAfterTakeout();
      } else if (state.currentTurnDarts.length > 0 || state.carriedDarts.length > 0) {
        handleEarlyTakeout();
      }
    });

    $("btn-reset-board").addEventListener("click", () => {
      board.resetBoard();
      if (!state.active) return;
      state.carriedDarts = [];
      state.currentTurnDarts = [];
      state.remaining = state.target;
      state.roundTransitioning = false;
      clearTakeoutState(0);
      $("vault-card").classList.remove("state-win", "state-fail");
      $("vault-state-label").textContent = "● VERRIEGELT ●";
      $("status-banner").textContent = `Aufnahme zurückgesetzt — Ziel: ${state.target}`;
      render();
    });

    $("btn-play-again").addEventListener("click", () => { $("result-modal").classList.add("hidden"); $("btn-start").click(); });
    $("btn-back-setup").addEventListener("click", () => { state.active = false; state.roundTransitioning = false; $("game-screen").classList.add("hidden"); $("setup-screen").classList.remove("hidden"); });
    $("btn-sound").addEventListener("click", (e) => { state.soundOn = !state.soundOn; e.currentTarget.classList.toggle("off", !state.soundOn); });
    $("btn-hint").addEventListener("click", (e) => { state.hintOn = !state.hintOn; e.currentTarget.classList.toggle("off", !state.hintOn); render(); });
  }

  document.addEventListener("DOMContentLoaded", initUI);
})();

