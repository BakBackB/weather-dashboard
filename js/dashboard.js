// Dashboard-only helpers for dashboard.html:
//  1. KPI row, computed from the data already loaded by dataLoader.js
//  2. highlight the nav link of the section currently in view
// Chart code of the three panels is untouched.

const KPI_CITIES = [
    { name: "Hanoi", color: "#0284C7", coords: "21.03°N, 105.85°E" },
    { name: "Da Nang", color: "#D97706", coords: "16.05°N, 108.20°E" },
    { name: "Ho Chi Minh City", color: "#D93856", coords: "10.82°N, 106.63°E" }
];

// Least-squares slope of y on x (change per year).
function kpiSlope(points) {
    if (points.length < 2) return 0;
    const mx = d3.mean(points, p => p[0]);
    const my = d3.mean(points, p => p[1]);
    const num = d3.sum(points, p => (p[0] - mx) * (p[1] - my));
    const den = d3.sum(points, p => (p[0] - mx) ** 2);
    return den === 0 ? 0 : num / den;
}

function kpiTrendHtml(slope, unit) {
    const rounded = Math.round(slope * 10) / 10;
    const cls = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";
    const arrow = rounded > 0 ? "▲" : rounded < 0 ? "▼" : "■";
    const sign = rounded > 0 ? "+" : "";
    return `<span class="kpi-trend ${cls}">${arrow} ${sign}${rounded.toFixed(1)} ${unit}</span>`;
}

function kpiStat(label, value, unit, extra = "") {
    return `<div class="kpi-stat"><dt>${label}</dt><dd>${value}<small>${unit}</small>${extra}</dd></div>`;
}

function buildKpis() {
    const host = document.getElementById("kpiRow");
    if (!host) return;
    if (!rawParsedWeather.length) {
        host.innerHTML = '<p class="kpi-loading">No data loaded.</p>';
        return;
    }

    const fmt1 = d3.format(".1f");
    const fmt0 = d3.format(",.0f");

    const scoped = DashSync.rows();
    const scope = document.getElementById("kpiScope");
    if (scope) {
        scope.textContent = `Figures for ${DashSync.rangeLabel()}${DashSync.quarter() ? " · " + DashSync.season().label : ""}${DashSync.condition() ? " · " + DashSync.conditionLabel() : ""}` +
            ` · ${d3.format(",")(scoped.length)} daily records`;
    }

    const [firstDay, lastDay] = d3.extent(rawParsedWeather, d => d.date);
    const meta = document.getElementById("dashMeta");
    if (meta) {
        meta.textContent = `Hanoi · Da Nang · Ho Chi Minh City · ${d3.timeFormat("%b %Y")(firstDay)} – ` +
            `${d3.timeFormat("%b %Y")(lastDay)} · ${d3.format(",")(rawParsedWeather.length)} daily records · Open-Meteo`;
    }

    // Build the KPI cards for each city initially
    if (!host.querySelector(".kpi-city")) {
        const STAT_DEFS = [
            { key: "temp", label: "Mean temperature", unit: "°C" },
            { key: "rain", label: "Rainfall per year", unit: "mm" },
            { key: "hum", label: "Mean humidity", unit: "%" },
            { key: "hot", label: "Hot days &gt;35°C / yr", unit: "days" },
            { key: "heavy", label: "Heavy rain &gt;50 mm / yr", unit: "days" },
            { key: "sun", label: "Sunshine per day", unit: "h" }
        ];
        host.innerHTML = KPI_CITIES.map(city => `
            <article class="kpi-city" data-city="${city.name}" style="--kpi-color:${city.color}">
                <header><h2>${city.name}</h2><span>${city.coords}</span></header>
                <p class="kpi-loading" hidden>No data in this selection.</p>
                <dl class="kpi-stats">
                    ${STAT_DEFS.map(s => `
                        <div class="kpi-stat" data-stat="${s.key}">
                            <dt>${s.label}</dt>
                            <dd><span class="kpi-num" data-i18n-skip="true">–</span><small>${s.unit}</small><span class="kpi-extra"></span></dd>
                        </div>`).join("")}
                </dl>
            </article>`).join("");
    }

    KPI_CITIES.forEach(city => {
        const card = host.querySelector(`.kpi-city[data-city="${city.name}"]`);
        if (!card) return;
        card.classList.toggle("is-off", !DashSync.hasCity(city.name));

        const rows = scoped.filter(d => d.city === city.name);
        const emptyEl = card.querySelector(".kpi-loading");
        const dlEl = card.querySelector(".kpi-stats");

        if (!rows.length) {
            emptyEl.hidden = false;
            dlEl.hidden = true;
            return;
        }
        emptyEl.hidden = true;
        dlEl.hidden = false;

        const annual = d3.rollups(rows, v => ({
            rain: d3.sum(v, d => d.precipitation),
            hot: v.filter(d => d.tempMax > 35).length,
            heavy: v.filter(d => d.precipitation > 50).length
        }), d => +d.year).sort((a, b) => a[0] - b[0]);

        const trend = (field, unit) => annual.length >= 3 ? kpiTrendHtml(kpiSlope(annual.map(([y, c]) => [y, c[field]])), unit) : "";

        const values = [
            { key: "temp", val: d3.mean(rows, d => d.tempMean), fmt: fmt1, extra: "" },
            { key: "rain", val: d3.mean(annual, ([, c]) => c.rain), fmt: fmt0, extra: "" },
            { key: "hum", val: d3.mean(rows, d => d.humidity), fmt: fmt0, extra: "" },
            { key: "hot", val: d3.mean(annual, ([, c]) => c.hot), fmt: fmt1, extra: trend("hot", "days/yr") },
            { key: "heavy", val: d3.mean(annual, ([, c]) => c.heavy), fmt: fmt1, extra: trend("heavy", "days/yr") },
            { key: "sun", val: d3.mean(rows, d => d.sunshineHours), fmt: fmt1, extra: "" }
        ];

        values.forEach(item => {
            const statEl = dlEl.querySelector(`.kpi-stat[data-stat="${item.key}"]`);
            const numEl = statEl.querySelector(".kpi-num");
            const extraEl = statEl.querySelector(".kpi-extra");
            if (window.dashAnimateNumber) {
                window.dashAnimateNumber(numEl, item.val, item.fmt);
            } else {
                numEl.textContent = Number.isFinite(item.val) ? item.fmt(item.val) : "–";
            }
            if (extraEl.innerHTML !== item.extra) extraEl.innerHTML = item.extra;
        });
    });
}


// Nav highlight: mark the section whose top has passed under the sticky header.
function setupNavSpy() {
    const links = Array.from(document.querySelectorAll(".dash-nav a[data-spy]"));
    const sections = links.map(a => document.getElementById(a.dataset.spy)).filter(Boolean);
    if (!sections.length) return;

    function update() {
        const line = 250;
        let current = sections[0].id;
        sections.forEach(section => {
            if (section.getBoundingClientRect().top <= line) current = section.id;
        });
        links.forEach(a => a.classList.toggle("active", a.dataset.spy === current));
    }

    window.addEventListener("scroll", update, { passive: true });
    update();
}

document.addEventListener("weatherDataLoaded", buildKpis);
DashSync.on(detail => { if (detail.source !== "init") buildKpis(); });
document.addEventListener("DOMContentLoaded", setupNavSpy);
