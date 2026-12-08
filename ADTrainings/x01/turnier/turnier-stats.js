"use strict";

let tournamentArchiveCache = [];

function loadTournamentArchive() {
    let list = [];
    const histRaw = localStorage.getItem("x01TournamentHistory");
    if (histRaw) {
        try {
            const parsed = JSON.parse(histRaw);
            if (Array.isArray(parsed)) list = parsed;
        } catch (e) {}
    }

    const lastRaw = localStorage.getItem("lastCompletedX01Tournament");
    if (lastRaw) {
        try {
            const lastTour = JSON.parse(lastRaw);
            if (lastTour && !list.some(t => t.id === lastTour.id)) {
                list.unshift(lastTour);
            }
        } catch (e) {}
    }

    return list;
}

function getTourPlacementInfo(tour) {
    const finalMatch = tour.koRounds?.[tour.koRounds.length - 1]?.matches?.[0];
    const semiRound = tour.koRounds?.[tour.koRounds.length - 2];

    if (tour.championId === "human") {
        return { label: "🏆 TURNIERSIEGER (1. PLATZ)", rowClass: "champ", color: "var(--accent-gold)" };
    }
    if (finalMatch && (finalMatch.p1Id === "human" || finalMatch.p2Id === "human")) {
        return { label: "🥈 FINALIST (2. PLATZ)", rowClass: "podium", color: "var(--accent-green-bright)" };
    }
    if (semiRound && semiRound.matches.some(m => m.p1Id === "human" || m.p2Id === "human")) {
        return { label: "🥉 HALBFINALE (3. PLATZ)", rowClass: "podium", color: "var(--accent-green-bright)" };
    }
    for (let r = (tour.koRounds?.length || 0) - 3; r >= 0; r--) {
        if (tour.koRounds[r].matches.some(m => m.p1Id === "human" || m.p2Id === "human")) {
            return { label: `AUS IM ${tour.koRounds[r].name}`, rowClass: "out", color: "#ff8585" };
        }
    }
    return { label: "GRUPPENPHASE", rowClass: "out", color: "#ff8585" };
}

function renderCareerOverview(tours) {
    const totalTours = tours.length;
    const wins = tours.filter(t => t.championId === "human").length;
    let totalPts = 0, totalDarts = 0, total180 = 0, bestCo = 0, matchesWon = 0, matchesPlayed = 0;

    tours.forEach(t => {
        const s = t.userStats || {};
        totalPts += s.totalPoints || 0;
        totalDarts += s.totalDarts || 0;
        total180 += s.count180 || 0;
        matchesWon += s.matchesWon || 0;
        matchesPlayed += s.matchesPlayed || 0;
        if ((s.bestCheckout || 0) > bestCo) bestCo = s.bestCheckout;
    });

    const careerAvg = totalDarts > 0 ? ((totalPts / totalDarts) * 3).toFixed(1) : "0.0";
    const prize = Number(localStorage.getItem("tourCareerPrize") || "0");

    document.getElementById("careerStatsGrid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-title">TURNIERE GESPIELT</div>
        <div class="kpi-val">${totalTours}</div>
        <div class="kpi-sub">${matchesWon} / ${matchesPlayed} Match-Siege</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-title">TURNIERSIEGE</div>
        <div class="kpi-val" style="color: var(--accent-gold);">${wins}</div>
        <div class="kpi-sub">${totalTours > 0 ? ((wins / totalTours) * 100).toFixed(0) : 0}% Siegrate</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-title">KARRIERE-AVG</div>
        <div class="kpi-val" style="color: var(--accent-green-bright);">${careerAvg}</div>
        <div class="kpi-sub">Über alle Turnier-Darts</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-title">HIGH FINISH / 180ER</div>
        <div class="kpi-val">${bestCo || "-"} / ${total180}</div>
        <div class="kpi-sub">Bestes Checkout &amp; 180er</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-title">GESAMT-PREISGELD</div>
        <div class="kpi-val" style="color: var(--accent-gold);">£${prize.toLocaleString("de-DE")}</div>
        <div class="kpi-sub">Order of Merit</div>
      </div>
    `;
}

function renderTournamentList() {
    const listEl = document.getElementById("tournamentHistoryList");
    listEl.innerHTML = "";

    if (tournamentArchiveCache.length === 0) {
        listEl.innerHTML = "<div class='card' style='color: var(--cream-dim);'>Noch keine abgeschlossenen Turniere in der Chronik gespeichert.</div>";
        return;
    }

    tournamentArchiveCache.forEach((tour, idx) => {
        const s = tour.userStats || {};
        const avg = s.totalDarts > 0 ? ((s.totalPoints / s.totalDarts) * 3).toFixed(1) : "0.0";
        const place = getTourPlacementInfo(tour);
        const champ = tour.championId ? tour.participants?.[tour.championId] : null;
        const dateStr = tour.id ? new Date(Number(tour.id)).toLocaleDateString("de-DE") : "-";

        const row = document.createElement("div");
        row.className = `tour-row ${place.rowClass}`;
        row.onclick = () => openTourDetailModal(idx);
        row.innerHTML = `
          <div>
            <div style="font-size: 12px; color: var(--cream-dim); margin-bottom: 4px;">
              ${dateStr} • ${tour.difficulty.toUpperCase()} • Sieger: ${champ ? champ.name : "-"}
            </div>
            <div style="font-size: 18px; font-weight: 700; color: ${place.color};">
              ${place.label} • ${tour.title}
            </div>
            <div style="font-size: 13px; color: var(--cream-dim); margin-top: 4px;">
              Matches: ${s.matchesWon || 0}/${s.matchesPlayed || 0} Siege • 180er: ${s.count180 || 0} • High Finish: ${s.bestCheckout || "-"} • Preisgeld: +£${(s.earnedPrize || 0).toLocaleString("de-DE")}
            </div>
            <div class="tour-open-hint">Siegertreppchen, Stats &amp; Turnierbaum öffnen →</div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 11px; color: var(--cream-dim); text-transform: uppercase;">Turnier-AVG</div>
            <div style="font-size: 26px; font-weight: 700; color: var(--accent-gold);">${avg}</div>
          </div>
        `;
        listEl.appendChild(row);
    });
}

function renderAvatarSvg(player) {
    if (!player) return "";
    if (player.isHuman) {
        return `<svg viewBox="0 0 100 100" width="100%" height="100%">
          <rect width="100" height="100" fill="#133824"/>
          <path d="M18 98 C22 74, 78 74, 82 98 Z" fill="#1e824c" stroke="#4cd987" stroke-width="2.5"/>
          <rect x="42" y="60" width="16" height="16" rx="6" fill="#f1c27d"/>
          <ellipse cx="50" cy="44" rx="21" ry="24" fill="#f1c27d" stroke="#18181b" stroke-width="2.5"/>
          <path d="M29 36 C30 17, 70 17, 71 36 C65 26, 35 26, 29 36 Z" fill="#292524"/>
          <circle cx="42" cy="43" r="2.8" fill="#111"/>
          <circle cx="58" cy="43" r="2.8" fill="#111"/>
          <path d="M42 54 Q50 60 58 54" fill="none" stroke="#18181b" stroke-width="2.5" stroke-linecap="round"/>
        </svg>`;
    }
    return `<svg viewBox="0 0 100 100" width="100%" height="100%">
      <rect width="100" height="100" fill="#151920"/>
      <circle cx="50" cy="50" r="44" fill="${player.color || "#e0a82e"}" opacity="0.16"/>
      <path d="M16 98 C20 73, 80 73, 84 98 Z" fill="${player.jersey || "#334155"}" stroke="#111" stroke-width="2.5"/>
      <rect x="42" y="59" width="16" height="16" rx="6" fill="${player.skin || "#f1c27d"}"/>
      <ellipse cx="50" cy="44" rx="20" ry="23" fill="${player.skin || "#f1c27d"}" stroke="#111" stroke-width="2.5"/>
      <path d="M29 38 C29 18, 71 18, 71 38 C64 27, 36 27, 29 38 Z" fill="${player.hair || "#292524"}" stroke="#111" stroke-width="2"/>
      <circle cx="41" cy="43" r="2.6" fill="#111"/>
      <circle cx="59" cy="43" r="2.6" fill="#111"/>
      <path d="M43 54 Q50 58 57 54" fill="none" stroke="#111" stroke-width="2.3" stroke-linecap="round"/>
    </svg>`;
}

function buildMiniCard(player) {
    if (!player) return "";
    return `
      <div class="player-trading-card" style="--card-accent: ${player.color || "#e0a82e"};">
        <div class="ptc-top">
          <span class="ptc-seed">${player.isHuman ? "SPIELER" : `SEED #${player.seed}`}</span>
          <span style="font-size: 12px; color: var(--cream-dim);">${player.style || ""}</span>
        </div>
        <div class="ptc-body">
          <div class="ptc-avatar-wrap">${renderAvatarSvg(player)}</div>
          <div style="text-align: left; min-width: 0; flex: 1;">
            <div class="ptc-name">${player.name}</div>
            <div class="ptc-nick">"${player.nick || ""}"</div>
            <span class="ptc-pill">${player.isHuman ? "DEIN BOARD" : `~${player.avg} AVG`}</span>
          </div>
        </div>
      </div>
    `;
}

function computeGroupStandingsLocal(tour, group) {
    const rows = group.memberIds.map(id => ({
        player: tour.participants[id],
        played: 0, won: 0, legsFor: 0, legsAgainst: 0, pts: 0
    }));
    const byId = {};
    rows.forEach(r => { byId[r.player.id] = r; });
    group.matches.forEach(m => {
        if (!m.winnerId) return;
        const r1 = byId[m.p1Id];
        const r2 = byId[m.p2Id];
        r1.played++; r2.played++;
        r1.legsFor += m.p1Score; r1.legsAgainst += m.p2Score;
        r2.legsFor += m.p2Score; r2.legsAgainst += m.p1Score;
        if (m.winnerId === m.p1Id) { r1.won++; r1.pts += 2; }
        else { r2.won++; r2.pts += 2; }
    });
    rows.sort((a, b) => (b.pts - a.pts) || ((b.legsFor - b.legsAgainst) - (a.legsFor - a.legsAgainst)) || (b.legsFor - a.legsFor));
    return rows;
}

function renderBracketHtml(tour) {
    const humanLiveAvg = tour.userStats && tour.userStats.totalDarts > 0
        ? ((tour.userStats.totalPoints / tour.userStats.totalDarts) * 3).toFixed(1)
        : "0.0";

    return tour.koRounds.map((round, rIdx) => {
        const isFinalRound = rIdx === tour.koRounds.length - 1;
        return `
          <div class="bracket-round-col">
            <div class="bracket-round-title">
              <span>${isFinalRound ? "🏆 " : ""}${round.name}</span>
            </div>
            <div class="bracket-round-matches">
              ${round.matches.map(m => {
                  const p1 = m.p1Id ? tour.participants[m.p1Id] : null;
                  const p2 = m.p2Id ? tour.participants[m.p2Id] : null;
                  const isUser = m.p1Id === "human" || m.p2Id === "human";
                  const hasWinner = Boolean(m.winnerId);

                  const rowHtml = (player, score, isWin, isLoss) => {
                      const avgTxt = player ? (player.isHuman ? `(${humanLiveAvg} AVG)` : `(${player.avg} AVG)`) : "";
                      return `
                        <div class="bm-row ${isWin ? "winner-row" : ""} ${isLoss ? "loser-row" : ""}">
                          <div class="bm-player ${isWin ? "winner" : ""}">
                            ${player ? `<div class="bm-mini-ava" style="--p-color: ${player.color};">${renderAvatarSvg(player)}</div>` : ""}
                            ${player ? `<span class="bm-seed-tag">${player.isHuman ? "DU" : `#${player.seed}`}</span>` : ""}
                            <span class="bm-name-text">${player ? `${player.name} ${avgTxt}` : "TBD"}</span>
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
                          <span>${hasWinner ? "BEENDET" : "-"}</span>
                        </div>
                        ${rowHtml(p1, m.p1Score, hasWinner && m.winnerId === m.p1Id, hasWinner && m.winnerId !== m.p1Id)}
                        ${rowHtml(p2, m.p2Score, hasWinner && m.winnerId === m.p2Id, hasWinner && m.winnerId !== m.p2Id)}
                      </div>
                    </div>
                  `;
              }).join("")}
            </div>
          </div>
        `;
    }).join("");
}

function openTourDetailModal(idx) {
    const tour = tournamentArchiveCache[idx];
    if (!tour) return;

    const place = getTourPlacementInfo(tour);
    const dateStr = tour.id ? new Date(Number(tour.id)).toLocaleString("de-DE") : "-";
    document.getElementById("tdSubMeta").textContent = `${dateStr} • ${tour.difficulty.toUpperCase()} • ${place.label}`;
    document.getElementById("tdTitle").textContent = tour.title;

    const finalMatch = tour.koRounds?.[tour.koRounds.length - 1]?.matches?.[0];
    const champion = finalMatch?.winnerId ? tour.participants[finalMatch.winnerId] : null;
    const runnerUp = finalMatch && champion
        ? tour.participants[finalMatch.p1Id === champion.id ? finalMatch.p2Id : finalMatch.p1Id]
        : null;
    const semiRound = tour.koRounds?.[tour.koRounds.length - 2];
    const semis = [];
    if (semiRound) {
        semiRound.matches.forEach(sm => {
            if (sm.winnerId) {
                const loserId = sm.p1Id === sm.winnerId ? sm.p2Id : sm.p1Id;
                if (tour.participants[loserId]) semis.push(tour.participants[loserId]);
            }
        });
    }

    document.getElementById("tdPodiumGrid").innerHTML = `
      <div class="podium-card place-1">
        <span class="podium-rank-badge" style="background:rgba(224,168,46,0.22);color:#e0a82e;">🥇 1. PLATZ • CHAMPION</span>
        ${buildMiniCard(champion)}
      </div>
      <div class="podium-card place-2">
        <span class="podium-rank-badge" style="background:rgba(203,213,225,0.18);color:#e2e8f0;">🥈 2. PLATZ • FINALIST</span>
        ${buildMiniCard(runnerUp)}
      </div>
      <div class="podium-card place-3">
        <span class="podium-rank-badge" style="background:rgba(205,127,50,0.2);color:#f59e0b;">🥉 3. PLATZ • HALBFINALISTEN</span>
        <div style="display:grid;gap:10px;">${semis.map(p => buildMiniCard(p)).join("")}</div>
      </div>
    `;

    const s = tour.userStats || {};
    const avg = s.totalDarts > 0 ? ((s.totalPoints / s.totalDarts) * 3).toFixed(1) : "0.0";
    document.getElementById("tdUserStatsGrid").innerHTML = `
      <div class="kpi-card"><div class="kpi-title">PLATZIERUNG</div><div class="kpi-val" style="font-size:18px;color:${place.color};">${place.label}</div></div>
      <div class="kpi-card"><div class="kpi-title">MATCHES</div><div class="kpi-val" style="color:var(--accent-green-bright);">${s.matchesWon || 0} / ${s.matchesPlayed || 0}</div></div>
      <div class="kpi-card"><div class="kpi-title">TURNIER-AVG</div><div class="kpi-val">${avg}</div></div>
      <div class="kpi-card"><div class="kpi-title">HIGH FINISH / 180ER</div><div class="kpi-val">${s.bestCheckout || "-"} / ${s.count180 || 0}</div></div>
      <div class="kpi-card"><div class="kpi-title">PREISGELD</div><div class="kpi-val" style="color:var(--accent-gold);">+£${(s.earnedPrize || 0).toLocaleString("de-DE")}</div></div>
    `;

    const hist = s.matchHistory || [];
    document.getElementById("tdMatchLog").innerHTML = hist.length
        ? hist.map(h => `
            <div class="uml-row">
              <strong style="color:var(--accent-gold);">${h.phase}</strong>
              <span>vs. <strong>${h.opponentName}</strong> (~${h.opponentAvg} AVG)</span>
              <span>Dein AVG: <strong>${h.avg}</strong></span>
              <strong style="color:${h.won ? "var(--accent-green-bright)" : "#ff8585"};">${h.won ? "SIEG" : "NIEDERLAGE"} (${h.userScore}:${h.oppScore})</strong>
            </div>
          `).join("")
        : "";

    const grpCard = document.getElementById("tdGroupsCard");
    if (tour.format === "grand_slam" && Array.isArray(tour.groups)) {
        grpCard.style.display = "block";
        document.getElementById("tdGroupsGrid").innerHTML = tour.groups.map(g => {
            const st = computeGroupStandingsLocal(tour, g);
            return `<div class="group-box"><div style="font-weight:700;color:var(--accent-gold);">${g.name.toUpperCase()}</div>
              <table class="group-table"><thead><tr><th>Spieler</th><th>Sp.</th><th>S</th><th>Legs</th><th>Pkt</th></tr></thead><tbody>
              ${st.map((r, i) => `<tr class="${i < 2 ? "group-qual" : ""}"><td>${r.player.name}</td><td>${r.played}</td><td>${r.won}</td><td>${r.legsFor}:${r.legsAgainst}</td><td>${r.pts}</td></tr>`).join("")}
              </tbody></table></div>`;
        }).join("");
    } else {
        grpCard.style.display = "none";
    }

    document.getElementById("tdBracketContainer").innerHTML = renderBracketHtml(tour);
    document.getElementById("tourDetailModal").classList.add("open");
}

function closeTourDetailModal() {
    document.getElementById("tourDetailModal").classList.remove("open");
}

function clearTournamentArchive() {
    if (!confirm("Wirklich die gesamte Turnier-Chronik löschen?")) return;
    localStorage.removeItem("x01TournamentHistory");
    localStorage.removeItem("lastCompletedX01Tournament");
    localStorage.removeItem("tourCareerPrize");
    tournamentArchiveCache = [];
    renderCareerOverview([]);
    renderTournamentList();
}

document.addEventListener("DOMContentLoaded", () => {
    tournamentArchiveCache = loadTournamentArchive();
    renderCareerOverview(tournamentArchiveCache);
    renderTournamentList();
});