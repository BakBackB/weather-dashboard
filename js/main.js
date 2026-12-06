document.addEventListener("DOMContentLoaded", async () => {
    await loadWeatherData();
    document.dispatchEvent(new Event("weatherDataLoaded"));
});

document.addEventListener("weatherDataLoaded", drawTemperatureTypicalYear);
document.addEventListener("weatherDataLoaded", drawTemperatureRanking);
document.addEventListener("weatherDataLoaded", drawTemperatureBoxplot);
document.addEventListener("weatherDataLoaded", drawTemperatureElNino);
document.addEventListener("weatherDataLoaded", drawExtremeCharts);
document.addEventListener("weatherDataLoaded", drawExtremeFrequency);
document.addEventListener("weatherDataLoaded", drawExtremeHeatmap);
document.addEventListener("weatherDataLoaded", drawExtremeStormDrivers);
document.addEventListener("weatherDataLoaded", () => drawRainfallChart(false));

const rainfallState = {
    level: "year",
    city: null,
    year: null,
    month: null
};
let selectedRainfallDate = null;

const rainfallCityColors = {
    "Hanoi": "#0284C7",
    "Da Nang": "#D97706",
    "Ho Chi Minh City": "#D93856"
};
const rainfallCities = Object.keys(rainfallCityColors);
const rainfallSelectedCities = new Set(rainfallCities);
let rainfallTooltip = null;
let rainfallCityFiltersInitialized = false;

const rainfallAnimationDuration = duration => typeof Motion !== "undefined" ? Motion.dur(duration) : duration;
const rainfallAnimationDelay = delay => typeof Motion !== "undefined" ? (Motion.isReduced() ? 0 : delay) : delay;

function setupRainfallCityFilters() {
    const filters = document.getElementById("rainfallCityFilters");
    if (!filters || rainfallCityFiltersInitialized) return;

    filters.querySelectorAll("input[type='checkbox']").forEach(checkbox => {
        checkbox.addEventListener("change", () => {
            rainfallSelectedCities.clear();
            filters.querySelectorAll("input[type='checkbox']:checked")
                .forEach(input => rainfallSelectedCities.add(input.value));
            drawRainfallChart(true);
        });
    });

    rainfallCityFiltersInitialized = true;
}

function getRainfallTooltip() {
    if (!rainfallTooltip) {
        rainfallTooltip = d3.select("body").append("div")
            .attr("id", "rainfall-tooltip")
            .attr("class", "tooltip rainfall-tooltip")
            .attr("role", "tooltip")
            .attr("aria-hidden", "true")
            .style("opacity", 0);
    }
    return rainfallTooltip;
}

function positionRainfallTooltip(event) {
    const tooltip = getRainfallTooltip();
    const bounds = event.currentTarget.getBoundingClientRect();
    const pageX = event.type === "focus"
        ? bounds.left + window.scrollX + bounds.width / 2
        : event.pageX;
    const pageY = event.type === "focus"
        ? bounds.top + window.scrollY
        : event.pageY;
    const node = tooltip.node();
    const edge = 8;
    let left = pageX + 14;
    let top = pageY - node.offsetHeight - 12;

    if (left + node.offsetWidth > window.scrollX + window.innerWidth - edge) {
        left = pageX - node.offsetWidth - 14;
    }
    if (top < window.scrollY + edge) {
        top = pageY + 16;
    }

    tooltip.style("left", `${Math.max(window.scrollX + edge, left)}px`)
        .style("top", `${Math.max(window.scrollY + edge, top)}px`);
}

function showRainfallTooltip(event, datum) {
    const period = rainfallState.level === "year"
        ? d3.timeFormat("%Y")(datum.date)
        : rainfallState.level === "month"
            ? d3.timeFormat("%B %Y")(datum.date)
            : d3.timeFormat("%A, %d %B %Y")(datum.date);
    const amount = datum.rainfall === 0 ? "0" : d3.format(",.1f")(datum.rainfall);
    const tooltip = getRainfallTooltip();

    tooltip.interrupt()
        .html(`<strong>${datum.city}</strong><br><span class="tooltip-period">${period}</span><br>Rainfall: <strong>${amount} mm</strong>`)
        .attr("aria-hidden", "false");
    positionRainfallTooltip(event);
    tooltip.transition().duration(rainfallAnimationDuration("micro")).style("opacity", 0.96);
}

function hideRainfallTooltip() {
    if (!rainfallTooltip) return;
    rainfallTooltip.interrupt()
        .attr("aria-hidden", "true")
        .transition().duration(rainfallAnimationDuration("micro"))
        .style("opacity", 0);
}

function bindRainfallBarInteractions(selection, canDrillDown, labelFor) {
    selection
        .attr("tabindex", 0)
        .attr("role", canDrillDown ? "button" : "img")
        .attr("aria-describedby", "rainfall-tooltip")
        .attr("aria-label", labelFor)
        .on("pointerenter", showRainfallTooltip)
        .on("pointermove", event => positionRainfallTooltip(event))
        .on("pointerleave", hideRainfallTooltip)
        .on("focus", showRainfallTooltip)
        .on("blur", hideRainfallTooltip);
}

function rainfallByPeriod(level, filterFn = () => true) {
    const bucket = {
        year: d => d.year,
        month: d => d.yearMonth,
        day: d => d.dayStr
    }[level];

    const parse = {
        year: key => new Date(+key, 0, 1),
        month: key => d3.timeParse("%Y-%m")(key),
        day: key => d3.timeParse("%Y-%m-%d")(key)
    }[level];

    return d3.rollups(
        rawParsedWeather.filter(filterFn),
        rows => d3.sum(rows, d => d.precipitation),
        d => d.city,
        bucket
    ).flatMap(([city, periods]) => periods.map(([key, rainfall]) => ({
        city,
        date: parse(key),
        rainfall: +rainfall.toFixed(1)
    })));
}

let rainfallBaseRange = null;
let skipRainfallSync = false;

function syncRainfallToDashboard() {
    if (typeof DashSync === "undefined" || !DashSync.ready || skipRainfallSync) return;
    if (rainfallState.level === "year") {
        if (rainfallBaseRange) DashSync.setRange(rainfallBaseRange, "rainfall");
        rainfallBaseRange = null;
        return;
    }
    if (!rainfallBaseRange) rainfallBaseRange = DashSync.range();
    const year = rainfallState.year;
    const month = rainfallState.level === "day" ? rainfallState.month : null;
    DashSync.setRange(month
        ? [new Date(year, month - 1, 1), new Date(year, month, 0)]
        : [new Date(year, 0, 1), new Date(year, 11, 31)], "rainfall");
}

const rainfallInWindow = d => {
    const [first, last] = DashSync.years();
    const year = d.date.getFullYear();
    return year >= first && year <= last && DashSync.inSeason(d);
};

if (typeof DashSync !== "undefined") {
    DashSync.on(detail => {
        if (detail.source === "init" || detail.source === "rainfall") return;
        if (detail.keys.includes("range") && rainfallState.level !== "year") {
            const year = DashSync.singleYear();
            if (year !== null) {
                rainfallState.year = year;
                if (rainfallState.level === "day") rainfallState.level = "month";
                rainfallState.month = null;
            } else {
                Object.assign(rainfallState, { level: "year", city: null, year: null, month: null });
                rainfallBaseRange = null;
            }
            selectedRainfallDate = null;
        }
        skipRainfallSync = true;
        drawRainfallChart(true);
        skipRainfallSync = false;
    }, ["range", "quarter", "condition"]);
}

let rainfallScaffold = null;

function ensureRainfallScaffold(container, margin, width, height) {
    if (rainfallScaffold && container.select("svg.rainfall-svg").node()) return rainfallScaffold;
    container.selectAll("*").remove();

    const rootSvg = container.append("svg")
        .attr("class", "rainfall-svg")
        .attr("width", 850)
        .attr("height", 420)
        .attr("viewBox", "0 0 850 420")
        .attr("role", "group")
        .attr("aria-label", "Rainfall by city and period");

    const svg = rootSvg.append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    const gridGroup = svg.append("g").attr("class", "rainfall-grid");
    const yAxisGroup = svg.append("g").attr("class", "axis rainfall-y-axis");
    const xAxisGroup = svg.append("g").attr("class", "axis rainfall-x-axis").attr("transform", `translate(0,${height})`);

    svg.append("text")
        .attr("transform", "rotate(-90)")
        .attr("x", -height / 2)
        .attr("y", -48)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b")
        .text("Rainfall (mm)");
    const clickGuide = svg.append("line").attr("class", "rainfall-click-guide")
        .attr("y1", 0).attr("y2", height).attr("display", "none");
    const barsGroup = svg.append("g").attr("class", "rainfall-bars-group");
    const hitsGroup = svg.append("g").attr("class", "rainfall-hits-group");
    const labelsGroup = svg.append("g").attr("class", "rainfall-labels-group");
    const zeroNote = svg.append("text")
        .attr("class", "zero-bar-note")
        .attr("x", width)
        .attr("y", -12)
        .attr("text-anchor", "end")
        .style("opacity", 0)
        .text("Dashed bars labeled 0 indicate no rainfall");

    rainfallScaffold = { rootSvg, svg, gridGroup, yAxisGroup, xAxisGroup, barsGroup, hitsGroup, labelsGroup, zeroNote, clickGuide };
    return rainfallScaffold;
}

// Draw rainfall chart with persistent axes and smooth bar grow/shrink enter/update/exit transitions.
function drawRainfallChart(animate = true) {
    syncRainfallToDashboard();
    const container = d3.select("#rainfall-chart");
    hideRainfallTooltip();
    setupRainfallCityFilters();
    getRainfallTooltip();

    const cityFilters = document.getElementById("rainfallCityFilters");
    if (cityFilters) {
        cityFilters.style.display = rainfallState.level === "year" ? "flex" : "none";
    }

    let data = [];
    if (rainfallState.level === "year") {
        data = rainfallByPeriod("year", rainfallInWindow);
    } else if (rainfallState.level === "month") {
        data = rainfallByPeriod(
            "month",
            d => d.city === rainfallState.city &&
                 d.date.getFullYear() === rainfallState.year && DashSync.inSeason(d)
        );
    } else {
        data = rainfallByPeriod(
            "day",
            d => d.city === rainfallState.city &&
                 d.date.getFullYear() === rainfallState.year &&
                 d.date.getMonth() + 1 === rainfallState.month
        );
    }

    if (rainfallState.level === "year") {
        data = data.filter(d => rainfallSelectedCities.has(d.city));
    }

    if (data.length === 0) {
        rainfallScaffold = null;
        container.selectAll("*").remove();
        const message = rainfallState.level === "year" && rainfallSelectedCities.size === 0
            ? "Select at least one city to display rainfall."
            : "No rainfall data available.";
        container.append("p").attr("class", "rainfall-empty").text(message);
        drawCalendarHeatmap(animate);
        drawPrecipitationHumidityChart(animate);
        drawRainfallDurationSubgraph(animate);
        return;
    }

    data.sort((a, b) => a.date - b.date);

    const label = document.getElementById("rainfallViewLabel");
    const backButton = document.getElementById("rainfallBackButton");

    if (rainfallState.level === "year") {
        label.textContent = "Annual rainfall by city";
        backButton.style.display = "none";
    } else if (rainfallState.level === "month") {
        label.textContent = `${rainfallState.city}: monthly rainfall in ${rainfallState.year}`;
        backButton.style.display = "inline-block";
    } else {
        const monthName = d3.timeFormat("%B")(data[0].date);
        label.textContent = `${rainfallState.city}: daily rainfall in ${monthName} ${rainfallState.year} (click a bar for duration details)`;
        backButton.style.display = "inline-block";
    }

    backButton.onclick = () => {
        if (rainfallState.level === "day") {
            rainfallState.level = "month";
            rainfallState.month = null;
            selectedRainfallDate = null;
        } else if (rainfallState.level === "month") {
            rainfallState.level = "year";
            rainfallState.city = null;
            rainfallState.year = null;
            selectedRainfallDate = null;
        }
        drawRainfallChart(true);
    };

    const margin = { top: 35, right: 30, bottom: 60, left: 65 };
    const width = 850 - margin.left - margin.right;
    const height = 420 - margin.top - margin.bottom;
    const { gridGroup, yAxisGroup, xAxisGroup, barsGroup, hitsGroup, labelsGroup, zeroNote } =
        ensureRainfallScaffold(container, margin, width, height);

    const dur = animate ? rainfallAnimationDuration("base") : 0;
    const exitDur = animate ? rainfallAnimationDuration("fast") : 0;
    const tr = sel => dur > 0 ? sel.interrupt("rain-axis").transition("rain-axis").duration(dur).ease(Motion.ease("standard")) : sel.interrupt("rain-axis");

    const y = d3.scaleLinear()
        .domain([0, d3.max(data, d => d.rainfall) || 1])
        .nice()
        .range([height, 0]);
    const yTicks = y.ticks(6);

    gridGroup.selectAll("line")
        .data(yTicks, d => d)
        .join(
            enter => enter.append("line")
                .attr("x1", 0).attr("x2", width)
                .attr("y1", d => y(d)).attr("y2", d => y(d))
                .attr("stroke", "#e2e8f0").attr("stroke-dasharray", "4,4")
                .style("opacity", 0)
                .call(e => tr(e).style("opacity", 1)),
            update => update.call(u => tr(u)
                .attr("y1", d => y(d)).attr("y2", d => y(d))
                .style("opacity", 1)),
            exit => exit.call(ex => exitDur > 0
                ? ex.interrupt("rain-axis").transition("rain-axis").duration(exitDur).style("opacity", 0).remove()
                : ex.remove())
        );

    tr(yAxisGroup).call(d3.axisLeft(y));

    const colors = d3.scaleOrdinal()
        .domain(rainfallCities)
        .range(rainfallCities.map(city => rainfallCityColors[city]));

    const ZERO_BAR_HEIGHT = 6;
    const barHeight = d => d.rainfall === 0
        ? ZERO_BAR_HEIGHT
        : Math.max(0.75, height - y(d.rainfall));
    const barY = d => height - barHeight(d);
    const formatAmount = d => d.rainfall === 0 ? "0" : d3.format(",.1f")(d.rainfall);

    const isYear = rainfallState.level === "year";
    const formatDate = rainfallState.level === "month" ? d3.timeFormat("%b") : d3.timeFormat("%d");

    let xYear, xCity, xBand;
    if (isYear) {
        const years = [...new Set(data.map(d => d.date.getFullYear()))];
        const visibleCities = rainfallCities.filter(city => rainfallSelectedCities.has(city));
        xYear = d3.scaleBand().domain(years).range([0, width]).padding(0.2);
        xCity = d3.scaleBand().domain(visibleCities).range([0, xYear.bandwidth()]).padding(0.08);
        tr(xAxisGroup).call(d3.axisBottom(xYear));
    } else {
        xBand = d3.scaleBand().domain(data.map(d => formatDate(d.date))).range([0, width]).padding(0.2);
        tr(xAxisGroup).call(
            d3.axisBottom(xBand).tickValues(
                rainfallState.level === "day"
                    ? xBand.domain().filter((d, i) => i % 4 === 0)
                    : xBand.domain()
            )
        );
    }

    const getX = d => isYear
        ? (xYear(d.date.getFullYear()) + xCity(d.city))
        : xBand(formatDate(d.date));
    const getW = () => isYear ? xCity.bandwidth() : xBand.bandwidth();
    const getFill = d => d.rainfall === 0 ? "#f8fafc" : colors(isYear ? d.city : rainfallState.city);
    const getStroke = d => d.rainfall === 0 ? colors(isYear ? d.city : rainfallState.city) : "none";
    const keyFn = d => `${rainfallState.level}-${d.city}-${d.date.getTime()}`;

    const bars = barsGroup.selectAll(".rainfall-bar")
        .data(data, keyFn)
        .join(
            enter => enter.append("rect")
                .attr("class", d => d.rainfall === 0 ? "rainfall-bar is-zero" : "rainfall-bar")
                .attr("x", getX)
                .attr("y", height)
                .attr("width", getW())
                .attr("height", 0)
                .attr("fill", getFill)
                .attr("stroke", getStroke)
                .attr("stroke-width", d => d.rainfall === 0 ? 1.5 : 0)
                .attr("stroke-dasharray", d => d.rainfall === 0 ? "2,1" : null)
                .attr("opacity", 0)
                .style("cursor", "pointer")
                .call(e => {
                    if (dur > 0) {
                        e.transition("rainfall-bars")
                            .delay((d, i) => rainfallAnimationDelay(Math.min(i * 10, 220)))
                            .duration(dur)
                            .ease(Motion.ease("enter"))
                            .attr("y", barY)
                            .attr("height", barHeight)
                            .attr("opacity", 1);
                    } else {
                        e.attr("y", barY).attr("height", barHeight).attr("opacity", 1);
                    }
                }),
            update => update
                .attr("class", d => [
                    "rainfall-bar",
                    d.rainfall === 0 ? "is-zero" : "",
                    selectedRainfallDate === d.date.getTime() ? "is-selected" : ""
                ].filter(Boolean).join(" "))
                .attr("stroke-dasharray", d => d.rainfall === 0 ? "2,1" : null)
                .call(u => {
                    const sel = dur > 0
                        ? u.interrupt("rainfall-bars").transition("rainfall-bars").duration(dur).ease(Motion.ease("standard"))
                        : u.interrupt("rainfall-bars");
                    sel.attr("x", getX)
                        .attr("width", getW())
                        .attr("y", barY)
                        .attr("height", barHeight)
                        .attr("fill", getFill)
                        .attr("stroke", getStroke)
                        .attr("stroke-width", d => d.rainfall === 0 ? 1.5 : 0)
                        .attr("opacity", 1);
                }),
            exit => exit.call(ex => {
                if (exitDur > 0) {
                    ex.interrupt("rainfall-bars").transition("rainfall-bars").duration(exitDur).ease(Motion.ease("exit"))
                        .attr("y", height)
                        .attr("height", 0)
                        .attr("opacity", 0)
                        .remove();
                } else {
                    ex.remove();
                }
            })
        );

    const handleActivate = (event, d) => {
        if (rainfallState.level === "year") {
            rainfallState.city = d.city;
            rainfallState.year = d.date.getFullYear();
            rainfallState.level = "month";
            selectedRainfallDate = null;
            drawRainfallChart(true);
        } else if (rainfallState.level === "month") {
            rainfallState.month = d.date.getMonth() + 1;
            rainfallState.level = "day";
            selectedRainfallDate = null;
            drawRainfallChart(true);
        } else if (rainfallState.level === "day") {
            selectRainfallDurationDay(d.date);
        }
    };

    bindRainfallBarInteractions(
        bars,
        true,
        d => rainfallState.level === "year"
            ? `${d.city}, ${d.date.getFullYear()}: ${formatAmount(d)} millimeters of rainfall. Activate to view monthly details.`
            : rainfallState.level === "month"
                ? `${d.city}, ${d3.timeFormat("%B %Y")(d.date)}: ${formatAmount(d)} millimeters of rainfall. Activate to view daily details.`
                : `${d.city}, ${d3.timeFormat("%A, %d %B %Y")(d.date)}: ${formatAmount(d)} millimeters of rainfall. Activate to compare rainfall duration.`
    );
    bars.on("click", handleActivate)
        .on("keydown", (event, d) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleActivate(event, d);
            }
        });

    hitsGroup.selectAll(".rainfall-hit-area")
        .data(data, keyFn)
        .join("rect")
        .attr("class", "rainfall-hit-area")
        .attr("x", getX)
        .attr("y", height - 14)
        .attr("width", getW())
        .attr("height", 14)
        .attr("aria-hidden", "true")
        .on("pointerenter", showRainfallTooltip)
        .on("pointermove", event => positionRainfallTooltip(event))
        .on("pointerleave", hideRainfallTooltip)
        .on("click", handleActivate);

    const zeroData = data.filter(d => d.rainfall === 0);
    labelsGroup.selectAll(".rainfall-zero-label")
        .data(zeroData, keyFn)
        .join(
            enter => enter.append("text")
                .attr("class", "rainfall-zero-label")
                .attr("x", d => getX(d) + getW() / 2)
                .attr("y", height - ZERO_BAR_HEIGHT - 3)
                .attr("text-anchor", "middle")
                .attr("fill", d => colors(isYear ? d.city : rainfallState.city))
                .attr("opacity", 0)
                .text("0")
                .call(e => dur > 0
                    ? e.transition("rain-zero").delay(dur * 0.5).duration(dur * 0.5).attr("opacity", 1)
                    : e.attr("opacity", 1)),
            update => update
                .attr("fill", d => colors(isYear ? d.city : rainfallState.city))
                .call(u => (dur > 0 ? u.interrupt("rain-zero").transition("rain-zero").duration(dur) : u.interrupt("rain-zero"))
                    .attr("x", d => getX(d) + getW() / 2)
                    .attr("y", height - ZERO_BAR_HEIGHT - 3)
                    .attr("opacity", 1)),
            exit => exit.remove()
        );

    const hasZero = zeroData.length > 0;
    (dur > 0 ? zeroNote.interrupt("rain-note").transition("rain-note").duration(dur * 0.6) : zeroNote.interrupt("rain-note"))
        .style("opacity", hasZero ? 1 : 0);
    const picked = rainfallState.level === "day" ? data.find(d => d.date.getTime() === selectedRainfallDate) : null;
    rainfallGuideX = picked ? getX(picked) + getW() / 2 : null;
    updateRainfallGuide(animate);
    drawCalendarHeatmap(animate);
    drawPrecipitationHumidityChart(animate);
    drawRainfallDurationSubgraph(animate);
}
let rainfallGuideX = null;   // Bar center position current date selection

function updateRainfallGuide(animate = true) {
    if (!rainfallScaffold) return;
    const guide = rainfallScaffold.clickGuide;
    const show = rainfallState.level === "day" && selectedRainfallDate !== null && rainfallGuideX !== null;
    const wasHidden = guide.attr("display") === "none";
    guide.attr("display", show ? null : "none");
    if (!show) return;
    const dur = animate ? rainfallAnimationDuration("fast") : 0;
    (dur > 0 && !wasHidden
        ? guide.interrupt("rain-guide").transition("rain-guide").duration(dur).ease(Motion.ease("standard"))
        : guide.interrupt("rain-guide"))
        .attr("x1", rainfallGuideX).attr("x2", rainfallGuideX);
}

function selectRainfallDurationDay(date) {
    selectedRainfallDate = date.getTime();
    hideRainfallTooltip();
    d3.select("#rainfall-chart")
        .selectAll(".rainfall-bar")
        .classed("is-selected", d => d.date.getTime() === selectedRainfallDate);
    const node = d3.select("#rainfall-chart").selectAll(".rainfall-bar")
        .filter(d => d.date.getTime() === selectedRainfallDate).node();
    if (node) {
        rainfallGuideX = +node.getAttribute("x") + +node.getAttribute("width") / 2;
        updateRainfallGuide(true);
    }
    drawRainfallDurationSubgraph(true);
}

let durationScaffold = null;

// Show the selected day's rainfall amount against rain duration for the month with scatter enter/update/exit transitions.
function drawRainfallDurationSubgraph(animate = true) {
    const panel = document.getElementById("rainfall-duration-breakdown");
    const summary = d3.select("#rainfall-duration-summary");
    const container = d3.select("#rainfall-duration-chart");

    const isDailyView = rainfallState.level === "day" &&
        rainfallState.city && rainfallState.year && Number.isInteger(rainfallState.month);
    if (!panel || !isDailyView || selectedRainfallDate === null) {
        if (panel) panel.hidden = true;
        summary.text("");
        durationScaffold = null;
        container.selectAll("*").remove();
        return;
    }

    const monthRows = rawParsedWeather
        .filter(d =>
            d.city === rainfallState.city &&
            d.date.getFullYear() === rainfallState.year &&
            d.date.getMonth() + 1 === rainfallState.month
        )
        .sort((a, b) => a.date - b.date);
    const selectedDay = monthRows.find(d => d.date.getTime() === selectedRainfallDate);
    if (!selectedDay) {
        panel.hidden = true;
        summary.text("");
        durationScaffold = null;
        container.selectAll("*").remove();
        return;
    }

    panel.hidden = false;
    const durationText = Number.isFinite(selectedDay.precipitationHours)
        ? `${d3.format(".1f")(selectedDay.precipitationHours)} hours`
        : "not available";
    const rateText = Number.isFinite(selectedDay.precipitationHours) && selectedDay.precipitationHours > 0
        ? `${d3.format(",.1f")(selectedDay.precipitation / selectedDay.precipitationHours)} mm per rain hour`
        : "not available";
    summary.text(`${d3.timeFormat("%A, %d %B %Y")(selectedDay.date)}: ${d3.format(",.1f")(selectedDay.precipitation)} mm over ${durationText}; average rate ${rateText}.`);

    const plotRows = monthRows.filter(d =>
        Number.isFinite(d.precipitation) && Number.isFinite(d.precipitationHours)
    );
    if (plotRows.length === 0) {
        durationScaffold = null;
        container.selectAll("*").remove();
        container.append("p").text("No rainfall duration observations are available for this month.");
        return;
    }

    const orderedRows = [...plotRows].sort((a, b) =>
        Number(a.date.getTime() === selectedRainfallDate) - Number(b.date.getTime() === selectedRainfallDate)
    );
    const margin = { top: 20, right: 30, bottom: 60, left: 70 };
    const outerWidth = 850;
    const outerHeight = 330;
    const width = outerWidth - margin.left - margin.right;
    const height = outerHeight - margin.top - margin.bottom;
    const cityColor = rainfallCityColors[rainfallState.city] || "#0284C7";
    const x = d3.scaleLinear()
        .domain([0, d3.max(plotRows, d => d.precipitation) || 1])
        .nice()
        .range([0, width]);
    const y = d3.scaleLinear()
        .domain([0, 24])
        .range([height, 0]);

    if (!durationScaffold || !container.select("svg").node()) {
        container.selectAll("*").remove();
        const svg = container.append("svg")
            .attr("width", outerWidth)
            .attr("height", outerHeight)
            .attr("viewBox", `0 0 ${outerWidth} ${outerHeight}`)
            .attr("role", "img");
        const chart = svg.append("g")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        chart.append("g")
            .selectAll("line")
            .data(y.ticks(6))
            .join("line")
            .attr("x1", 0).attr("x2", width)
            .attr("y1", d => y(d)).attr("y2", d => y(d))
            .attr("stroke", "#e2e8f0").attr("stroke-dasharray", "4,4");
        const xAxis = chart.append("g").attr("class", "axis").attr("transform", `translate(0,${height})`);
        chart.append("g").attr("class", "axis").call(d3.axisLeft(y).ticks(6).tickFormat(d => `${d}h`));
        chart.append("text").attr("x", width / 2).attr("y", height + 42)
            .attr("text-anchor", "middle").attr("fill", "#64748b").attr("font-size", "12px")
            .text("Daily precipitation (mm)");
        chart.append("text").attr("transform", "rotate(-90)").attr("x", -height / 2).attr("y", -50)
            .attr("text-anchor", "middle").attr("fill", "#64748b").attr("font-size", "12px")
            .text("Rain duration (hours)");
        const pointsGroup = chart.append("g").attr("class", "duration-points-group");
        durationScaffold = { svg, xAxis, pointsGroup };
    }

    const { svg, xAxis, pointsGroup } = durationScaffold;
    svg.attr("aria-label", `Daily rainfall amount and duration for ${rainfallState.city} in ${d3.timeFormat("%B %Y")(selectedDay.date)}`);

    const dur = animate ? rainfallAnimationDuration("fast") : 0;
    const tr = sel => dur > 0 ? sel.interrupt("dur-pt").transition("dur-pt").duration(dur).ease(Motion.ease("standard")) : sel.interrupt("dur-pt");

    tr(xAxis).call(d3.axisBottom(x).ticks(7));

    const points = pointsGroup.selectAll(".rainfall-duration-point")
        .data(orderedRows, d => d.dayStr)
        .join(
            enter => enter.append("circle")
                .attr("class", "rainfall-duration-point")
                .attr("cx", d => x(d.precipitation))
                .attr("cy", d => y(d.precipitationHours))
                .attr("r", 0)
                .attr("fill", cityColor)
                .attr("fill-opacity", 0),
            update => update,
            exit => exit.call(ex => dur > 0
                ? ex.interrupt("dur-pt").transition("dur-pt").duration(dur).attr("r", 0).attr("fill-opacity", 0).remove()
                : ex.remove())
        );

    points.order()
        .attr("class", d => d.date.getTime() === selectedRainfallDate
            ? "rainfall-duration-point is-selected"
            : "rainfall-duration-point")
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("aria-describedby", "rainfall-tooltip")
        .attr("aria-label", d => `${d3.timeFormat("%A, %d %B %Y")(d.date)}: ${d3.format(",.1f")(d.precipitation)} mm over ${d3.format(".1f")(d.precipitationHours)} rain hours. Activate to select this day.`)
        .on("pointerenter", (event, d) => showRainfallDurationTooltip(event, d))
        .on("pointermove", event => positionRainfallTooltip(event))
        .on("pointerleave", hideRainfallTooltip)
        .on("focus", (event, d) => showRainfallDurationTooltip(event, d))
        .on("blur", hideRainfallTooltip)
        .on("click", (event, d) => selectRainfallDurationDay(d.date))
        .on("keydown", (event, d) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectRainfallDurationDay(d.date);
            }
        });

    tr(points)
        .attr("cx", d => x(d.precipitation))
        .attr("cy", d => y(d.precipitationHours))
        .attr("r", d => d.date.getTime() === selectedRainfallDate ? 7 : 4)
        .attr("fill", cityColor)
        .attr("fill-opacity", d => d.date.getTime() === selectedRainfallDate ? 1 : 0.38)
        .attr("stroke", d => d.date.getTime() === selectedRainfallDate ? "#0f172a" : "none")
        .attr("stroke-width", d => d.date.getTime() === selectedRainfallDate ? 2 : 0);
}

function showRainfallDurationTooltip(event, day) {
    const tooltip = getRainfallTooltip();
    const hours = Number.isFinite(day.precipitationHours)
        ? `${d3.format(".1f")(day.precipitationHours)} hours`
        : "not available";
    const rate = Number.isFinite(day.precipitationHours) && day.precipitationHours > 0
        ? `${d3.format(",.1f")(day.precipitation / day.precipitationHours)} mm per rain hour`
        : "not available";

    tooltip.interrupt()
        .html(`<strong>${d3.timeFormat("%A, %d %B %Y")(day.date)}</strong><br>Rainfall: <strong>${d3.format(",.1f")(day.precipitation)} mm</strong><br>Rain duration: ${hours}<br>Average rate: ${rate}`)
        .attr("aria-hidden", "false");
    positionRainfallTooltip(event);
    tooltip.transition().duration(rainfallAnimationDuration("micro")).style("opacity", 0.96);
}

// Draw a calendar heatmap for daily rainfall in a selected city and period.
function drawCalendarHeatmap(animate = true) {
    const container = d3.select("#rainfall-heatmap");
    const calendarLayout = document.querySelector(".rainfall-calendar-layout");
    if (calendarLayout) {
        calendarLayout.classList.toggle("detail-below", rainfallState.level === "month");
    }

    const detail = document.getElementById("rainfall-detail");
    if (detail) detail.hidden = true;
    const isMonthView = rainfallState.level === "day" && Number.isInteger(rainfallState.month);

    if (!rainfallState.city || !rainfallState.year) {
        drawRainfallCalendarCompare(container, animate);
        return;
    }

    container.selectAll("*").remove();

    const rows = rawParsedWeather
        .filter(d =>
            d.city === rainfallState.city &&
            d.date.getFullYear() === rainfallState.year &&
            (!isMonthView || d.date.getMonth() + 1 === rainfallState.month)
        )
        .sort((a, b) => a.date - b.date);

    if (rows.length === 0) {
        const period = isMonthView
            ? `${d3.timeFormat("%B %Y")(new Date(rainfallState.year, rainfallState.month - 1, 1))}`
            : rainfallState.year;
        container.append("p").text(`No daily rainfall data available for ${period}.`);
        return;
    }

    const cellSize = 14;
    const gap = 3;
    const periodStart = isMonthView
        ? new Date(rainfallState.year, rainfallState.month - 1, 1)
        : new Date(rainfallState.year, 0, 1);
    const weekStart = d3.timeWeek.floor(periodStart);
    const weekIndex = date => d3.timeWeek.count(weekStart, date);
    const weekCount = d3.max(rows, d => weekIndex(d.date)) + 1;
    const width = 65 + weekCount * (cellSize + gap);
    const height = 55 + 7 * (cellSize + gap);
    const periodLabel = isMonthView
        ? d3.timeFormat("%B %Y")(periodStart)
        : String(rainfallState.year);

    const svg = container.append("svg")
        .attr("width", width)
        .attr("height", height)
        .attr("viewBox", `0 0 ${width} ${height}`)
        .attr("role", "img")
        .attr("aria-label", `Daily rainfall calendar for ${rainfallState.city} in ${periodLabel}`);

    const chart = svg.append("g")
        .attr("transform", "translate(50,35)");

    const maxRainfall = d3.max(rows, d => d.precipitation) || 1;
    const cityColor = rainfallCityColors[rainfallState.city] || "#0284C7";
    const color = d3.scaleSequential()
        .domain([0, maxRainfall])
        .interpolator(d3.interpolateRgb("#f8fafc", cityColor));

    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    chart.selectAll(".day-name")
        .data(dayNames)
        .join("text")
        .attr("class", "day-name")
        .attr("x", -8)
        .attr("y", (_, index) => index * (cellSize + gap) + cellSize - 2)
        .attr("text-anchor", "end")
        .attr("font-size", "10px")
        .attr("fill", "#64748b")
        .text(d => d);

    const dur = animate ? rainfallAnimationDuration("fast") : 0;

    const calendarCells = chart.selectAll(".rainfall-day")
        .data(rows, d => d.dayStr)
        .join("rect")
        .attr("class", "rainfall-day")
        .attr("x", d => weekIndex(d.date) * (cellSize + gap))
        .attr("y", d => d.date.getDay() * (cellSize + gap))
        .attr("width", cellSize)
        .attr("height", cellSize)
        .attr("rx", 2)
        .attr("fill", dur > 0 ? "#f8fafc" : d => color(d.precipitation))
        .attr("stroke", d => d.precipitation === 0 ? "#cbd5e1" : "none")
        .attr("opacity", dur > 0 ? 0 : 1)
        .style("cursor", "pointer")
        .on("click", (event, d) => showRainfallDetail(d))
        .on("pointerenter", (event, d) => {
            const tooltip = getRainfallTooltip();
            const amount = d.precipitation === 0 ? "0" : d3.format(",.1f")(d.precipitation);
            tooltip.interrupt()
                .html(`<strong>${d.city}</strong><br><span class="tooltip-period">${d3.timeFormat("%A, %d %B %Y")(d.date)}</span><br>Rainfall: <strong>${amount} mm</strong>`)
                .attr("aria-hidden", "false");
            positionRainfallTooltip(event);
            tooltip.transition().duration(rainfallAnimationDuration("micro")).style("opacity", 0.96);
        })
        .on("pointermove", event => positionRainfallTooltip(event))
        .on("pointerleave", hideRainfallTooltip);

    if (dur > 0) {
        calendarCells.transition("rainfall-calendar")
            .delay((d, i) => rainfallAnimationDelay(Math.min(i * 1.2, 220)))
            .duration(dur)
            .ease(Motion.ease("enter"))
            .attr("opacity", 1)
            .attrTween("fill", d => d3.interpolateRgb("#f8fafc", color(d.precipitation)));
    }
}

function showRainfallDetail(day) {
    const panel = document.getElementById("rainfall-detail");
    if (!panel) return;

    const date = d3.timeFormat("%A, %d %B %Y")(day.date);
    const rainHours = Number.isFinite(day.precipitationHours)
        ? `${day.precipitationHours} hours`
        : "Not available";

    panel.hidden = false;
    panel.innerHTML = `
        <h4>${day.city}</h4>
        <p><strong>${date}</strong></p>
        <p>Rainfall: <strong>${day.precipitation.toFixed(1)} mm</strong></p>
        <p>Rain duration: ${rainHours}</p>
        <p>Mean temperature: ${day.tempMean.toFixed(1)} °C</p>
        <p>Maximum temperature: ${day.tempMax.toFixed(1)} °C</p>
    `;
}

let precipHumidityScaffold = null;

// Compare the seasonal cycle of monthly rainfall totals and mean humidity with persistent axes and smooth line morphing.
function drawPrecipitationHumidityChart(animate = true) {
    const container = d3.select("#precipitation-humidity-chart");

    const isDailyMonth = rainfallState.level === "day" && Number.isInteger(rainfallState.month);
    const cities = rainfallState.level === "year"
        ? rainfallCities.filter(city => rainfallSelectedCities.has(city))
        : rainfallState.city ? [rainfallState.city] : [];
    const scopedRows = rawParsedWeather.filter(d =>
        cities.includes(d.city) &&
        (rainfallState.year ? d.date.getFullYear() === rainfallState.year && DashSync.inSeason(d) : rainfallInWindow(d)) &&
        (!isDailyMonth || d.date.getMonth() + 1 === rainfallState.month)
    );

    if (cities.length === 0 || scopedRows.length === 0) {
        precipHumidityScaffold = null;
        container.selectAll("*").remove();
        container.append("p")
            .attr("class", "rainfall-empty")
            .text("Select a city with rainfall and humidity data to display this trend.");
        return;
    }

    let data;
    if (isDailyMonth) {
        data = scopedRows.map(d => ({
            city: d.city,
            month: d.date.getMonth(),
            date: d.date,
            positionDate: new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate(), 12),
            precipitation: d.precipitation,
            humidity: d.relativeHumidityMean
        })).sort((a, b) => a.date - b.date);
    } else {
        const monthlyByYear = d3.rollups(
            scopedRows,
            rows => ({
                precipitation: d3.sum(rows, d => d.precipitation),
                humidity: d3.mean(rows, d => d.relativeHumidityMean)
            }),
            d => d.city,
            d => d.date.getFullYear(),
            d => d.date.getMonth()
        );

        const observations = [];
        for (const [city, years] of monthlyByYear) {
            for (const [year, months] of years) {
                for (const [month, values] of months) {
                    observations.push({ city, year, month, ...values });
                }
            }
        }

        data = d3.rollups(
            observations,
            rows => ({
                precipitation: d3.mean(rows, d => d.precipitation),
                humidity: d3.mean(rows, d => d.humidity)
            }),
            d => d.city,
            d => d.month
        ).flatMap(([city, months]) => months.map(([month, values]) => ({
            city,
            month,
            date: new Date(2000, month, 15),
            positionDate: new Date(2000, month, 15),
            precipitation: values.precipitation,
            humidity: values.humidity
        }))).sort((a, b) => a.month - b.month);
    }

    if (data.length === 0) {
        precipHumidityScaffold = null;
        container.selectAll("*").remove();
        container.append("p")
            .attr("class", "rainfall-empty")
            .text(isDailyMonth
                ? `No daily precipitation and humidity data available for ${d3.timeFormat("%B %Y")(new Date(rainfallState.year, rainfallState.month - 1, 1))}.`
                : "No monthly precipitation and humidity data available.");
        return;
    }

    const margin = { top: 48, right: 72, bottom: 86, left: 76 };
    const outerWidth = 850;
    const outerHeight = 470;
    const width = outerWidth - margin.left - margin.right;
    const height = outerHeight - margin.top - margin.bottom;
    const color = d3.scaleOrdinal()
        .domain(rainfallCities)
        .range(rainfallCities.map(city => rainfallCityColors[city]));
    const maxPrecipitation = d3.max(data, d => d.precipitation) || 1;
    const dailyMonthStart = isDailyMonth ? new Date(rainfallState.year, rainfallState.month - 1, 1) : null;
    const dailyMonthEnd = isDailyMonth ? new Date(rainfallState.year, rainfallState.month, 1) : null;
    const x = d3.scaleTime()
        .domain(isDailyMonth ? [dailyMonthStart, dailyMonthEnd] : [new Date(2000, 0, 1), new Date(2001, 0, 1)])
        .range([0, width]);
    const yPrecipitation = d3.scaleLinear().domain([0, maxPrecipitation]).nice().range([height, 0]);
    const yHumidity = d3.scaleLinear().domain([0, 100]).range([height, 0]);
    const xTicks = isDailyMonth
        ? d3.timeDay.range(dailyMonthStart, dailyMonthEnd, 5).map(day => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12))
        : d3.range(12).map(month => new Date(2000, month, 15));
    const xTickFormat = isDailyMonth ? d3.timeFormat("%d") : d3.timeFormat("%b");

    const modeKey = isDailyMonth ? "daily" : "monthly";
    if (!precipHumidityScaffold || !container.select("svg").node() || precipHumidityScaffold.modeKey !== modeKey) {
        container.selectAll("*").remove();
        const svg = container.append("svg")
            .attr("width", outerWidth)
            .attr("height", outerHeight)
            .attr("viewBox", `0 0 ${outerWidth} ${outerHeight}`)
            .attr("role", "img");
        const chart = svg.append("g")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        const gridGroup = chart.append("g").attr("class", "ph-grid");
        const xAxisGroup = chart.append("g").attr("class", "axis").attr("transform", `translate(0,${height})`);
        const yPrecipAxisGroup = chart.append("g").attr("class", "axis");
        chart.append("g").attr("class", "axis humidity-axis").attr("transform", `translate(${width},0)`)
            .call(d3.axisRight(yHumidity).tickValues([0, 20, 40, 60, 80, 100]).tickFormat(d => `${d}%`));

        const yPrecipLabel = chart.append("text")
            .attr("transform", "rotate(-90)").attr("x", -height / 2).attr("y", -54)
            .attr("text-anchor", "middle").attr("fill", "#64748b").attr("font-size", "12px");
        chart.append("text")
            .attr("transform", "rotate(90)").attr("x", height / 2).attr("y", -width - 48)
            .attr("text-anchor", "middle").attr("fill", "#64748b").attr("font-size", "12px")
            .text("Mean relative humidity (%)");
        const xAxisLabel = chart.append("text")
            .attr("x", width / 2).attr("y", height + 38)
            .attr("text-anchor", "middle").attr("fill", "#64748b").attr("font-size", "12px");

        const linesLayer = chart.append("g").attr("class", "ph-lines-layer");
        const hoverLine = chart.append("line")
            .attr("class", "precipitation-humidity-hover-line")
            .attr("y1", 0).attr("y2", height)
            .attr("stroke", "#64748b").attr("stroke-dasharray", "2,3")
            .attr("opacity", 0).style("pointer-events", "none");
        const hitsLayer = chart.append("g").attr("class", "ph-hits-layer");

        const measureLegend = svg.append("g")
            .attr("class", "precipitation-humidity-legend")
            .attr("transform", `translate(${margin.left + width / 2 - 125},${margin.top + height + 64})`);
        measureLegend.append("line").attr("x1", 0).attr("x2", 26).attr("y1", 0).attr("y2", 0)
            .attr("stroke", "#475569").attr("stroke-width", 2.5);
        measureLegend.append("text").attr("x", 32).attr("y", 4).text("Precipitation");
        measureLegend.append("line").attr("x1", 145).attr("x2", 171).attr("y1", 0).attr("y2", 0)
            .attr("stroke", "#475569").attr("stroke-width", 2).attr("stroke-dasharray", "6,4");
        measureLegend.append("text").attr("x", 177).attr("y", 4).text("Relative humidity");

        precipHumidityScaffold = {
            modeKey, svg, gridGroup, xAxisGroup, yPrecipAxisGroup,
            yPrecipLabel, xAxisLabel, linesLayer, hoverLine, hitsLayer
        };
    }

    const { svg, gridGroup, xAxisGroup, yPrecipAxisGroup, yPrecipLabel, xAxisLabel, linesLayer, hoverLine, hitsLayer } = precipHumidityScaffold;
    svg.attr("aria-label", isDailyMonth
        ? `Daily precipitation and mean relative humidity trend for ${d3.timeFormat("%B %Y")(dailyMonthStart)}`
        : "Monthly precipitation and mean relative humidity trend");

    yPrecipLabel.text(isDailyMonth
        ? "Daily precipitation (mm)"
        : rainfallState.year ? "Monthly precipitation (mm)" : "Mean monthly precipitation (mm)");
    xAxisLabel.text(isDailyMonth ? "Day of month" : "Month of year");

    const dur = animate ? rainfallAnimationDuration("base") : 0;
    const tr = sel => dur > 0 ? sel.interrupt("ph-morph").transition("ph-morph").duration(dur).ease(Motion.ease("standard")) : sel.interrupt("ph-morph");

    const yTicks = yPrecipitation.ticks(6);
    gridGroup.selectAll("line")
        .data(yTicks, d => d)
        .join(
            enter => enter.append("line").attr("x1", 0).attr("x2", width).attr("y1", d => yPrecipitation(d)).attr("y2", d => yPrecipitation(d))
                .attr("stroke", "#e2e8f0").attr("stroke-dasharray", "4,4").style("opacity", 0)
                .call(e => tr(e).style("opacity", 1)),
            update => update.call(u => tr(u).attr("y1", d => yPrecipitation(d)).attr("y2", d => yPrecipitation(d)).style("opacity", 1)),
            exit => exit.remove()
        );

    tr(xAxisGroup).call(d3.axisBottom(x).tickValues(xTicks).tickFormat(xTickFormat));
    tr(yPrecipAxisGroup).call(d3.axisLeft(yPrecipitation).ticks(6));

    const precipitationLine = d3.line()
        .defined(d => Number.isFinite(d.precipitation))
        .x(d => x(d.positionDate))
        .y(d => yPrecipitation(d.precipitation))
        .curve(d3.curveMonotoneX);
    const humidityLine = d3.line()
        .defined(d => Number.isFinite(d.humidity))
        .x(d => x(d.positionDate))
        .y(d => yHumidity(d.humidity))
        .curve(d3.curveMonotoneX);

    const cityGroups = linesLayer.selectAll(".precipitation-humidity-city")
        .data(cities, d => d)
        .join(
            enter => {
                const g = enter.append("g")
                    .attr("class", "precipitation-humidity-city")
                    .attr("data-city", d => d)
                    .style("opacity", 0);
                g.append("path")
                    .attr("class", "precipitation-line")
                    .attr("fill", "none")
                    .attr("stroke", d => color(d))
                    .attr("stroke-width", 2.5);
                g.append("path")
                    .attr("class", "humidity-line")
                    .attr("fill", "none")
                    .attr("stroke", d => color(d))
                    .attr("stroke-width", 2)
                    .attr("stroke-dasharray", "6,4");
                return g;
            },
            update => update,
            exit => exit.call(ex => dur > 0
                ? ex.interrupt("ph-morph").transition("ph-morph").duration(dur * 0.6).style("opacity", 0).remove()
                : ex.remove())
        );

    tr(cityGroups).style("opacity", 1);

    cityGroups.each(function(city) {
        const cityData = data.filter(d => d.city === city);
        const group = d3.select(this);
        tr(group.select(".precipitation-line").datum(cityData)).attr("d", precipitationLine);
        tr(group.select(".humidity-line").datum(cityData)).attr("d", humidityLine);
    });

    const tooltipData = isDailyMonth
        ? d3.groups(data, d => d.date.getTime()).map(([, cityRows]) => ({
            date: cityRows[0].date,
            positionDate: cityRows[0].positionDate,
            cities: cityRows
        }))
        : d3.range(12).map(month => ({
            month,
            date: new Date(2000, month, 15),
            positionDate: new Date(2000, month, 15),
            cities: cities.map(city => data.find(d => d.city === city && d.month === month)).filter(Boolean)
        })).filter(d => d.cities.length > 0);

    hitsLayer.selectAll(".precipitation-humidity-hit")
        .data(tooltipData, d => d.date.getTime())
        .join("rect")
        .attr("class", "precipitation-humidity-hit")
        .attr("x", d => isDailyMonth
            ? x(new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate()))
            : x(new Date(2000, d.month, 1)))
        .attr("y", 0)
        .attr("width", d => isDailyMonth
            ? x(new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate() + 1)) - x(new Date(d.date.getFullYear(), d.date.getMonth(), d.date.getDate()))
            : x(new Date(2000, d.month + 1, 1)) - x(new Date(2000, d.month, 1)))
        .attr("height", height)
        .on("pointerenter", (event, d) => {
            const tooltip = getRainfallTooltip();
            const rows = d.cities.map(cityData =>
                `<span style="color:${color(cityData.city)}">● ${cityData.city}</span>: ${d3.format(",.1f")(cityData.precipitation)} mm, ${Number.isFinite(cityData.humidity) ? `${d3.format(".1f")(cityData.humidity)}% RH` : "humidity unavailable"}`
            );
            const periodLabel = isDailyMonth
                ? d3.timeFormat("%A, %B %d, %Y")(d.date)
                : rainfallState.year
                    ? `${d3.timeFormat("%B")(d.date)}, ${rainfallState.year}`
                    : d3.timeFormat("%B")(d.date);
            tooltip.interrupt()
                .html(`<strong>${periodLabel}</strong><br>${rows.join("<br>")}`)
                .attr("aria-hidden", "false");
            positionRainfallTooltip(event);
            tooltip.transition().duration(rainfallAnimationDuration("micro")).style("opacity", 0.96);
            hoverLine.interrupt("ph-guide").attr("x1", x(d.positionDate)).attr("x2", x(d.positionDate))
                .transition("ph-guide").duration(rainfallAnimationDuration("micro")).attr("opacity", 0.75);
        })
        .on("pointermove", event => positionRainfallTooltip(event))
        .on("pointerleave", () => {
            hideRainfallTooltip();
            hoverLine.interrupt("ph-guide").transition("ph-guide").duration(rainfallAnimationDuration("micro")).attr("opacity", 0);
        });
}

function drawExtremeCharts() {
    drawExtremeTrends();
}
