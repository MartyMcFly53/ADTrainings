"use strict";

const MODE_NAMES = { all: "Ganze Zahl", double: "Nur Double", triple: "Nur Triple" };

window.onload = () => {
    const container = document.getElementById("history");
    const filterSelect = document.getElementById("filterTarget");
    const filterMode = document.getElementById("filterMode");
    const filterDarts = document.getElementById("filterDarts");
    const sortSelect = document.getElementById("sortBy");
    const chartCanvas = document.getElementById("scoreChart");

    // Ältere Einträge haben noch keinen Modus und zählen als "Ganze Zahl"
    const history = JSON.parse(localStorage.getItem("dartHistory") || "[]").map(h => ({ ...h, mode: h.mode || "all" }));

    if (history.length === 0) {
        container.innerHTML = "<div class='stat-card' style='color: var(--muted); margin-top: 20px;'>Noch keine Segmenttraining-Einträge vorhanden.</div>";
        return;
    }

    const targetName = (t) => Number(t) === 25 ? "Bull" : t;
    [...new Set(history.map(h => h.target))].sort((a, b) => a - b).forEach(t => {
        const opt = document.createElement("option"); opt.value = t; opt.textContent = `Ziel: ${targetName(t)}`; filterSelect.appendChild(opt);
    });
    [...new Set(history.map(h => h.darts))].sort((a, b) => a - b).forEach(d => {
        const opt = document.createElement("option"); opt.value = d; opt.textContent = `${d} Pfeile`; filterDarts.appendChild(opt);
    });

    let chart = null;

    function renderChart(data) {
        // Diagramm immer chronologisch: ältester Eintrag links, neuester rechts
        const chartData = [...data].sort((a, b) => new Date(a.date) - new Date(b.date));
        if (chart) chart.destroy();
        if (typeof Chart === "undefined") return; // Chart.js (CDN) nicht erreichbar

        chart = new Chart(chartCanvas, {
            type: "line",
            data: {
                labels: chartData.map(e => e.date),
                datasets: [{
                    label: "3-Dart-Average",
                    data: chartData.map(e => parseFloat(e.threeAvg) || 0),
                    borderColor: "#ffb531",
                    backgroundColor: "rgba(255, 181, 49, 0.12)",
                    borderWidth: 3, fill: true, tension: 0.35, pointRadius: 4,
                    pointBackgroundColor: "#38d27c", pointBorderColor: "#ffb531"
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { display: false } },
                scales: {
                    x: { ticks: { color: "#8d8f98", maxTicksLimit: 8 }, grid: { color: "rgba(255, 255, 255, 0.05)" } },
                    y: { ticks: { color: "#8d8f98" }, grid: { color: "rgba(255, 255, 255, 0.05)" } }
                }
            }
        });
    }

    function render() {
        container.innerHTML = "";
        let filtered = [...history];

        if (filterSelect.value !== "all") filtered = filtered.filter(h => h.target == filterSelect.value);
        if (filterMode.value !== "all") filtered = filtered.filter(h => h.mode === filterMode.value.split(":")[1]);
        if (filterDarts.value !== "all") filtered = filtered.filter(h => h.darts == filterDarts.value);

        // Kennzahlen zur aktuellen Auswahl
        const n = filtered.length;
        document.getElementById("kGames").textContent = n;
        document.getElementById("kBest").textContent = n ? Math.max(...filtered.map(h => h.score)) : "-";
        document.getElementById("kRate").textContent = n ? (filtered.reduce((s, h) => s + parseFloat(h.hitrate), 0) / n).toFixed(1) + "%" : "-";
        document.getElementById("kAvg").textContent = n ? Math.max(...filtered.map(h => parseFloat(h.threeAvg))).toFixed(1) : "-";

        renderChart(filtered);

        const s = sortSelect.value;
        if (s === "score") filtered.sort((a, b) => b.score - a.score);
        if (s === "hitrate") filtered.sort((a, b) => parseFloat(b.hitrate) - parseFloat(a.hitrate));
        if (s === "threeAvg") filtered.sort((a, b) => parseFloat(b.threeAvg) - parseFloat(a.threeAvg));

        if (!n) { container.innerHTML = "<div class='stat-card' style='color: var(--muted);'>Keine Einträge für diese Auswahl.</div>"; return; }

        filtered.slice(0, 15).forEach((entry, index) => {
            const total = Math.max(1, entry.singles + entry.doubles + entry.triples + entry.misses), pc = (v) => (v / total * 100).toFixed(1) + "%";
            const div = document.createElement("div");
            div.className = "stat-card entry";
            div.style.animationDelay = Math.min(index, 8) * 0.05 + "s";
            if (index === 0) div.style.borderColor = "var(--amber)";

            div.innerHTML = `
                <div>
                    <div class="rk">#${index + 1} — ${entry.date}<span class="mode-tag">Ziel ${targetName(entry.target)} · ${MODE_NAMES[entry.mode]} · ${entry.darts} Pfeile</span></div>
                    <div class="big">${entry.score} <span style="font-size:16px; color:var(--muted)">Punkte</span></div>
                    <div class="mix"><i style="width:${pc(entry.singles)}"></i><i style="width:${pc(entry.doubles)}"></i><i style="width:${pc(entry.triples)}"></i><i style="width:${pc(entry.misses)}"></i></div>
                    <div class="parts-txt">Singles: <b>${entry.singles}</b> • Doubles: <b>${entry.doubles}</b> • Triples: <b>${entry.triples}</b> • Misses: <b style="color:#f0777b;">${entry.misses}</b></div>
                </div>
                <div style="display: flex; gap: 10px;">
                    <div class="metric"><small>TREFFERQUOTE</small><b style="color:var(--green)">${entry.hitrate}%</b></div>
                    <div class="metric"><small>3-DART-AVG</small><b style="color:var(--amber)">${entry.threeAvg}</b></div>
                </div>`;
            container.appendChild(div);
        });
    }

    [filterSelect, filterMode, filterDarts, sortSelect].forEach(el => el.onchange = render);
    render();
};

function resetStats() {
    if (!confirm("Willst du wirklich ALLE Segmenttraining-Statistikdaten löschen?")) return;
    if (!confirm("Bist du dir GANZ sicher? Alles wird dauerhaft gelöscht!")) return;

    localStorage.removeItem("dartHistory");
    location.reload();
}
