function drawExtremeTrends() {
    let data = getAnnualExtremeData();
    if (data.length === 0) return;

    const fullYears = d3.extent(data, d => d.year);
    const formatChange = d3.format("+d");

    const margin = { top: 40, right: 40, bottom: 50, left: 60 };
    const width = 850 - margin.left - margin.right;
    const height = 420 - margin.top - margin.bottom;
    const cities = EXTREME_CITIES;
    const color = extremeCityColorScale();

    const tooltip = d3.select("body").append("div")
        .attr("class", "tooltip extreme-tooltip")
        .style("opacity", 0);

    function drawChart(container, field, eventLabel, filters, idBase = field) {
        let selectedYears = fullYears.slice();
        const thresholdInput = document.getElementById(`${idBase}ChangeThreshold`);
        let chartData = getAnnualExtremeChanges(data, field);
        const sourceName = `trend-${idBase}`;
        const visibleCities = new Set(cities);
        const clipId = `extreme-trend-clip-${idBase}`;

        const rootSvg = d3.select(container).append("svg")
            .attr("width", 850)
            .attr("height", 420)
            .attr("viewBox", "0 0 850 420")
            .attr("role", "img")
            .attr("aria-label", eventLabel + " per year across three cities");

        rootSvg.append("defs").append("clipPath").attr("id", clipId)
            .append("rect").attr("x", -8).attr("y", -16).attr("width", width + 16).attr("height", height + 24);

        const svg = rootSvg.append("g")
            .attr("transform", `translate(${margin.left},${margin.top})`);

        const x = d3.scaleLinear()
            .domain(d3.extent(data, d => d.year))
            .range([0, width]);
        const y = d3.scaleLinear()
            .domain([0, d3.max(data, d => d[field]) || 1])
            .nice()
            .range([height, 0]);

        const grid = svg.append("g").attr("class", "extreme-grid");
        const xAxis = svg.append("g").attr("class", "axis")
            .attr("transform", `translate(0,${height})`);
        const yAxis = svg.append("g").attr("class", "axis");

        svg.append("text")
            .attr("transform", "rotate(-90)")
            .attr("x", -height / 2).attr("y", -45)
            .attr("text-anchor", "middle")
            .attr("fill", "#64748b").attr("font-size", "12px")
            .text("Number of Days");
        svg.append("text")
            .attr("x", width / 2).attr("y", height + 40)
            .attr("text-anchor", "middle")
            .attr("fill", "#64748b").attr("font-size", "12px")
            .text("Year");

        const line = d3.line()
            .x(d => x(d.year))
            .y(d => y(d[field]))
            .curve(d3.curveMonotoneX);

        const plotBody = svg.append("g").attr("clip-path", `url(#${clipId})`);

        cities.forEach(city => {
            const cityData = chartData.filter(d => d.city === city).sort((a, b) => a.year - b.year);
            const group = plotBody.append("g")
                .attr("class", "extreme-city")
                .attr("data-city", city)
                .style("opacity", 1);

            group.append("path")
                .datum(cityData)
                .attr("class", "line")
                .attr("stroke", color(city))
                .attr("d", line);

            group.selectAll("circle")
                .data(cityData, d => d.year).join("circle")
                .attr("class", "dot")
                .attr("r", 4)
                .attr("cx", d => x(d.year))
                .attr("cy", d => y(d[field]))
                .attr("fill", color(city))
                .on("pointerenter", (event, d) => {
                    const comparison = d.change === null
                        ? "Previous year unavailable"
                        : `Change vs ${d.year - 1}: ${formatChange(d.change)} days (${d.previousValue} → ${d[field]})`;
                    tooltip.interrupt().transition().duration(Motion.dur("micro")).style("opacity", 0.94);
                    tooltip.html(`<strong>${d.city}</strong><br/>Year: ${d.year}<br/>${eventLabel}: ${d[field]} days<br/>${comparison}`)
                        .style("left", (event.pageX + 10) + "px")
                        .style("top", (event.pageY - 28) + "px");
                })
                .on("pointermove", event => {
                    tooltip.style("left", (event.pageX + 10) + "px").style("top", (event.pageY - 28) + "px");
                })
                .on("pointerleave", () => tooltip.interrupt().transition().duration(Motion.dur("micro")).style("opacity", 0));
        });

        const highlights = plotBody.append("g");

        function updateChart(animate = true) {
            const dur = animate ? Motion.dur("base") : 0;
            const tr = sel => dur > 0 ? sel.interrupt("trend").transition("trend").duration(dur).ease(Motion.ease("standard")) : sel.interrupt("trend");

            x.domain(selectedYears[0] === selectedYears[1] ? [selectedYears[0] - 0.5, selectedYears[1] + 0.5] : selectedYears);
            tr(xAxis).call(d3.axisBottom(x)
                .tickValues(d3.range(selectedYears[0], selectedYears[1] + 1))
                .tickFormat(d3.format("d")));

            const inRange = d => d.year >= selectedYears[0] && d.year <= selectedYears[1];
            const visibleRows = chartData.filter(d => inRange(d) && visibleCities.has(d.city));
            y.domain([0, d3.max(visibleRows, d => d[field]) || 1]).nice();
            const ticks = y.ticks(Math.min(6, y.domain()[1])).filter(Number.isInteger);
            tr(yAxis).call(d3.axisLeft(y).tickValues(ticks).tickFormat(d3.format("d")));

            grid.selectAll("line")
                .data(ticks, d => d)
                .join(
                    enter => enter.append("line")
                        .attr("x1", 0).attr("x2", width)
                        .attr("y1", d => y(d)).attr("y2", d => y(d))
                        .style("opacity", 0)
                        .call(e => tr(e).style("opacity", 1)),
                    update => update.call(u => tr(u)
                        .attr("y1", d => y(d)).attr("y2", d => y(d))
                        .style("opacity", 1)),
                    exit => exit.call(ex => tr(ex).style("opacity", 0).remove())
                );

            // Keep full city series bound so d3 interpolates all points smoothly across domain zoom/season shifts
            cities.forEach(city => {
                const cityData = chartData.filter(d => d.city === city).sort((a, b) => a.year - b.year);
                const isShown = visibleCities.has(city);
                const group = plotBody.select(`.extreme-city[data-city="${city}"]`);

                group.style("pointer-events", isShown ? null : "none");
                tr(group).style("opacity", isShown ? 1 : 0);

                tr(group.select(".line").datum(cityData))
                    .attr("d", line);

                group.selectAll(".dot")
                    .data(cityData, d => d.year)
                    .join("circle")
                    .attr("class", "dot")
                    .attr("fill", color(city))
                    .call(sel => tr(sel)
                        .attr("cx", d => x(d.year))
                        .attr("cy", d => y(d[field]))
                        .attr("r", d => inRange(d) ? 4 : 0)
                        .style("opacity", d => inRange(d) ? 1 : 0));
            });

            const highlightedYears = getExtremeChangesAboveThreshold(
                chartData, selectedYears, visibleCities, thresholdInput.valueAsNumber
            );

            highlights.selectAll("circle")
                .data(highlightedYears, d => `${d.city}-${d.year}`)
                .join(
                    enter => enter.append("circle")
                        .attr("class", "extreme-change-marker")
                        .attr("cx", d => x(d.year))
                        .attr("cy", d => y(d[field]))
                        .attr("r", 0)
                        .attr("stroke", d => color(d.city))
                        .style("opacity", 0)
                        .call(e => tr(e).attr("r", 8).style("opacity", 1)),
                    update => update.call(u => tr(u)
                        .attr("cx", d => x(d.year))
                        .attr("cy", d => y(d[field]))
                        .attr("r", 8)
                        .attr("stroke", d => color(d.city))
                        .style("opacity", 1)),
                    exit => exit.call(ex => tr(ex).attr("r", 0).style("opacity", 0).remove())
                );

            highlights.selectAll("text")
                .data(highlightedYears, d => `${d.city}-${d.year}`)
                .join(
                    enter => enter.append("text")
                        .attr("class", "extreme-change-label")
                        .attr("x", d => x(d.year))
                        .attr("y", d => y(d[field]))
                        .attr("dx", d => x(d.year) > width - 65 ? -12 : 12)
                        .attr("dy", d => y(d[field]) < 20 ? 22 : -14)
                        .attr("text-anchor", d => x(d.year) > width - 65 ? "end" : "start")
                        .attr("fill", d => color(d.city))
                        .style("opacity", 0)
                        .text(d => `${formatChange(d.change)} days`)
                        .call(e => tr(e).style("opacity", 1)),
                    update => update.text(d => `${formatChange(d.change)} days`).call(u => tr(u)
                        .attr("x", d => x(d.year))
                        .attr("y", d => y(d[field]))
                        .attr("dx", d => x(d.year) > width - 65 ? -12 : 12)
                        .attr("dy", d => y(d[field]) < 20 ? 22 : -14)
                        .attr("text-anchor", d => x(d.year) > width - 65 ? "end" : "start")
                        .attr("fill", d => color(d.city))
                        .style("opacity", 1)),
                    exit => exit.call(ex => tr(ex).style("opacity", 0).remove())
                );

            document.getElementById(`${idBase}YearRange`).textContent =
                `Showing ${selectedYears[0]}–${selectedYears[1]}`;
            tooltip.interrupt().style("opacity", 0);
        }

        thresholdInput.addEventListener("input", () => updateChart(true));

        document.querySelectorAll(filters + " input").forEach(checkbox => {
            checkbox.addEventListener("change", () => {
                if (checkbox.checked) visibleCities.add(checkbox.value);
                else visibleCities.delete(checkbox.value);
                updateChart(true);
            });
        });

        const overview = d3.select(`#${idBase}Brush`).append("svg")
            .attr("width", 850).attr("height", 110)
            .attr("viewBox", "0 0 850 110")
            .append("g").attr("transform", `translate(${margin.left},20)`);
        const overviewX = d3.scaleLinear().domain(fullYears).range([0, width]);
        const overviewY = d3.scaleLinear()
            .domain([0, d3.max(data, d => d[field]) || 1]).range([55, 5]);
        overview.append("rect").attr("width", width).attr("height", 60).attr("fill", "#f8fafc");
        overview.append("text").attr("x", 0).attr("y", -8)
            .attr("fill", "#475569").attr("font-size", 11)
            .text("Drag to zoom:");
        cities.forEach(city => {
            overview.append("path").datum(data.filter(d => d.city === city).sort((a, b) => a.year - b.year))
                .attr("class", "extreme-overview-city").attr("data-city", city)
                .attr("fill", "none").attr("stroke", color(city)).attr("stroke-width", 1.5)
                .attr("d", d3.line().x(d => overviewX(d.year)).y(d => overviewY(d[field])));
        });
        overview.append("g").attr("class", "axis").attr("transform", "translate(0,60)")
            .call(d3.axisBottom(overviewX).tickValues(d3.range(fullYears[0], fullYears[1] + 1)).tickFormat(d3.format("d")));

        const brush = d3.brushX().handleSize(8).extent([[0, 0], [width, 60]])
            .on("brush end", event => {
                if (!event.sourceEvent) return;
                selectedYears = getExtremeYearRange(event.selection && event.selection.map(overviewX.invert), fullYears);
                // Live scrubbing updates immediately without lag; release snaps smoothly
                updateChart(event.type === "end");
                if (event.type === "end") {
                    brushGroup.interrupt("brush").call(brush.move, event.selection ? selectedYears.map(overviewX) : null);
                    DashSync.setYears(selectedYears[0], selectedYears[1], sourceName);
                }
            });
        const brushGroup = overview.append("g").attr("class", "extreme-brush").call(brush);

        document.getElementById(`${idBase}ResetZoom`).addEventListener("click", () => {
            selectedYears = fullYears.slice();
            brushGroup.interrupt("brush").call(brush.move, null);
            updateChart(true);
            DashSync.setRange(DashSync.full(), sourceName);
        });

        function applyGlobalRange() {
            const [first, last] = DashSync.years();
            selectedYears = [Math.max(first, fullYears[0]), Math.min(last, fullYears[1])];
            const whole = selectedYears[0] === fullYears[0] && selectedYears[1] === fullYears[1];
            const pad = selectedYears[0] === selectedYears[1] ? (overviewX(fullYears[0] + 1) - overviewX(fullYears[0])) / 2 : 0;
            brushGroup.interrupt("brush").call(brush.move, whole ? null : selectedYears.map(overviewX).map((v, i) => v + (i ? pad : -pad)));
            updateChart(true);
        }

        function applySeason() {
            chartData = getAnnualExtremeChanges(data, field);
            overviewY.domain([0, d3.max(data, d => d[field]) || 1]);
            const trOverview = Motion.transition(overview.selectAll(".extreme-overview-city"), { name: "overview-line", duration: "base" });
            overview.selectAll(".extreme-overview-city").each(function () {
                const cityRows = data.filter(d => d.city === this.dataset.city).sort((a, b) => a.year - b.year);
                d3.select(this).datum(cityRows);
            });
            trOverview.attr("d", d3.line().x(d => overviewX(d.year)).y(d => overviewY(d[field])));
            updateChart(true);
        }

        function setLevel(level) {
            field = level.field;
            eventLabel = level.title;
            d3.select(container).select("svg").attr("aria-label", `${eventLabel} per year across three cities`);
            applySeason();
        }

        updateChart(false);
        return { sourceName, applyGlobalRange, applySeason, setLevel };
    }

    const coldLevel = EXTREME_COLD_LEVELS[0];
    const charts = [
        drawChart("#hot-days-chart", "hotDays", "Hot days", "#extremeCityFilters"),
        drawChart("#heavy-rain-days-chart", "heavyRainDays", "Heavy rainfall days", "#heavyRainCityFilters"),
        drawChart("#cold-days-chart", coldLevel.field, coldLevel.title, "#coldCityFilters", "coldDays")
    ];

    document.addEventListener("extremecoldlevel", event => {
        const step = { anyCold: 20, cold: 15, severeCold: 5, harshCold: 3 }[event.detail.id];
        if (step) document.getElementById("coldDaysChangeThreshold").value = step;
        charts[2].setLevel(event.detail);
        const title = document.getElementById("coldTrendTitle");
        if (title) title.textContent = `Annual ${event.detail.title}`;
    });

    extremeBuildSegmented("extremeColdLevel", EXTREME_COLD_LEVELS, coldLevel.id,
        level => document.dispatchEvent(new CustomEvent("extremecoldlevel", { detail: level })));

    DashSync.on(detail => {
        if (detail.source === "init") return;
        if (detail.keys.includes("quarter") || detail.keys.includes("condition")) {
            data = getAnnualExtremeData(DashSync.rowsInSeason());
            charts.forEach(chart => chart.applySeason());
        }
        if (detail.keys.includes("range")) {
            charts.filter(chart => chart.sourceName !== detail.source).forEach(chart => chart.applyGlobalRange());
        }
    });
}
