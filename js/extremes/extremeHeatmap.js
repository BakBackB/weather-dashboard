function drawExtremeHeatmap() {
    const fullCells = getExtremeHeatmapCells(rawParsedWeather);
    const tooltip = extremeCreateTooltip();
    const selectedCities = extremeInitCityFilters("extremeHeatmapCities", () => render(true));
    if (!fullCells.length) {
        d3.select("#extreme-heatmap").append("p").attr("class", "extreme-note").text("No apparent temperature observations are available.");
        return;
    }
    const fullYears = d3.extent(rawParsedWeather, d => Number(d.year));
    let selectedYears = fullYears.slice();
    let cellKey = "full|0";
    let lookup = new Map(fullCells.map(d => [`${d.city}-${d.tempBin}-${d.humidityBin}`, d]));
    const temperatureBins = d3.range(d3.min(fullCells, d => d.tempBin), d3.max(fullCells, d => d.tempBin) + 2, 2);
    const humidityBins = d3.range(d3.min(fullCells, d => d.humidityBin), 100, 5);
    const colourStep = 3;

    const apparentRange = d3.extent(rawParsedWeather, d => d.apparentTempMax);
    const colourMin = Math.floor(apparentRange[0] / colourStep) * colourStep;
    const colourMax = Math.max(colourMin + colourStep, Math.ceil(apparentRange[1] / colourStep) * colourStep);
    const colourBoundaries = d3.range(colourMin, colourMax + colourStep / 2, colourStep);
    const palette = d3.piecewise(d3.interpolateRgb, [
        "#3b0764", "#2563eb", "#22d3ee", "#b7e4a8", "#facc15", "#f97316", "#8b0000"
    ]);
    const color = d3.scaleQuantize().domain([colourMin, colourMax])
        .range(d3.quantize(palette, colourBoundaries.length - 1));
    extremeDrawColorLegend("#extreme-heatmap-legend", color,
        "Mean maximum apparent temperature (°C) · 3°C intervals", colourBoundaries);

    const annualMeans = d3.rollups(
        rawParsedWeather.filter(d => Number.isFinite(d.apparentTempMax)),
        rows => d3.mean(rows, d => d.apparentTempMax), d => d.city, d => Number(d.year)
    ).flatMap(([city, years]) => years.map(([year, value]) => ({ city, year, value })));
    const margin = { left: 60, right: 40 };
    const overviewWidth = 850 - margin.left - margin.right;
    const overviewX = d3.scaleLinear().domain([fullYears[0] - 0.5, fullYears[1] + 0.5]).range([0, overviewWidth]);
    const overviewY = d3.scaleLinear().domain(d3.extent(annualMeans, d => d.value)).nice().range([55, 5]);
    const cityColor = extremeCityColorScale();
    const overview = d3.select("#extremeHeatmapBrush").append("svg")
        .attr("width", 850).attr("height", 110).attr("viewBox", "0 0 850 110")
        .attr("role", "img").attr("aria-label", "Annual mean maximum apparent temperature: select a year range for all heatmaps")
        .append("g").attr("transform", `translate(${margin.left},20)`);
    overview.append("rect").attr("width", overviewWidth).attr("height", 60).attr("fill", "#f8fafc");
    overview.append("text").attr("x", 0).attr("y", -8)
        .attr("fill", "#475569").attr("font-size", 11)
        .text("Mean apparent Tmax (°C) · Drag to select years:");
    EXTREME_CITIES.forEach(city => {
        overview.append("path").datum(annualMeans.filter(d => d.city === city).sort((a, b) => a.year - b.year))
            .attr("class", "extreme-overview-city").attr("data-city", city)
            .attr("fill", "none").attr("stroke", cityColor(city)).attr("stroke-width", 1.5)
            .attr("d", d3.line().x(d => overviewX(d.year)).y(d => overviewY(d.value)));
    });
    overview.append("g").attr("class", "axis").attr("transform", "translate(0,60)")
        .call(d3.axisBottom(overviewX).tickValues(d3.range(fullYears[0], fullYears[1] + 1)).tickFormat(d3.format("d")));

    const brush = d3.brushX().handleSize(8).extent([[0, 0], [overviewWidth, 60]])
        .on("brush end", event => {
            if (!event.sourceEvent) return;
            selectedYears = getExtremeInclusiveYearRange(event.selection && event.selection.map(overviewX.invert), fullYears);
            render(event.type === "end");
            if (event.type === "end") {
                brushGroup.interrupt("brush").call(brush.move, event.selection
                    ? [overviewX(selectedYears[0] - 0.5), overviewX(selectedYears[1] + 0.5)] : null);
                DashSync.setYears(selectedYears[0], selectedYears[1], "heatmap");
            }
        });
    const brushGroup = overview.append("g").attr("class", "extreme-brush").call(brush);
    document.getElementById("extremeHeatmapResetRange").addEventListener("click", () => {
        selectedYears = fullYears.slice();
        brushGroup.interrupt("brush").call(brush.move, null);
        render(true);
        DashSync.setRange(DashSync.full(), "heatmap");
    });

    DashSync.on(detail => {
        if (detail.source === "init") return;
        if (detail.keys.includes("range") && detail.source !== "heatmap") {
            const [first, last] = DashSync.years();
            selectedYears = [Math.max(first, fullYears[0]), Math.min(last, fullYears[1])];
            const whole = selectedYears[0] === fullYears[0] && selectedYears[1] === fullYears[1];
            brushGroup.interrupt("brush").call(brush.move, whole ? null
                : [overviewX(selectedYears[0] - 0.5), overviewX(selectedYears[1] + 0.5)]);
        }
        render(true);
    });

    const cityCards = new Map();
    let renderedCityKey = null;

    function buildCityCard(host, city) {
        const card = host.append("div").attr("class", "extreme-heatmap-card").attr("data-city", city);
        card.append("h4").text(city);
        const chart = card.append("div").attr("class", "extreme-chart");
        const { svg, plot, width, height } = extremeCreateSvg(chart.node(), 350,
            `${city}: apparent temperature by maximum air temperature and mean humidity`,
            { top: 15, right: 15, bottom: 60, left: 55 }, 380);
        const x = d3.scaleBand().domain(temperatureBins).range([0, width]);
        const y = d3.scaleBand().domain(humidityBins).range([height, 0]);
        plot.append("g").attr("class", "axis").attr("transform", `translate(0,${height})`)
            .call(d3.axisBottom(x).tickValues(temperatureBins.filter((d, i) => i % 3 === 0)).tickSizeOuter(0));
        plot.append("g").attr("class", "axis")
            .call(d3.axisLeft(y).tickValues(humidityBins.filter((d, i) => i % 2 === 0)).tickSizeOuter(0));
        plot.append("text").attr("class", "extreme-axis-label").attr("x", width / 2)
            .attr("y", height + 43).attr("text-anchor", "middle").text("Daily maximum temperature (°C)");
        plot.append("text").attr("class", "extreme-axis-label").attr("transform", "rotate(-90)")
            .attr("x", -height / 2).attr("y", -40).attr("text-anchor", "middle").text("Daily mean humidity (%)");

        const initialGrid = temperatureBins.flatMap(tempBin => humidityBins.map(humidityBin => ({
            city, tempBin, humidityBin, count: 0
        })));
        const cells = plot.selectAll("rect.extreme-heatmap-cell")
            .data(initialGrid, d => `${d.tempBin}-${d.humidityBin}`)
            .join("rect")
            .attr("class", "extreme-heatmap-cell")
            .attr("x", d => x(d.tempBin))
            .attr("y", d => y(d.humidityBin))
            .attr("width", x.bandwidth())
            .attr("height", y.bandwidth())
            .attr("fill", "#f1f5f9");

        return { svg, cells };
    }

    function render(animate = true) {
        tooltip.hide();
        document.getElementById("extremeHeatmapYearRange").textContent = (selectedYears[0] === selectedYears[1]
            ? `Showing ${selectedYears[0]}` : `Showing ${selectedYears[0]}–${selectedYears[1]}`) +
            (DashSync.quarter() ? ` · ${DashSync.season().label}` : "");
        overview.selectAll(".extreme-overview-city")
            .style("display", function() { return selectedCities.has(this.dataset.city) ? null : "none"; });

        const host = d3.select("#extreme-heatmap");
        const key = `${selectedYears}|${DashSync.quarter()}|${DashSync.conditionLabel()}`;
        if (key !== cellKey) {
            const fullPeriod = selectedYears[0] === fullYears[0] && selectedYears[1] === fullYears[1] && !DashSync.quarter() && !DashSync.condition();
            const cells = fullPeriod ? fullCells : getExtremeHeatmapCells(rawParsedWeather.filter(d =>
                Number(d.year) >= selectedYears[0] && Number(d.year) <= selectedYears[1] && DashSync.inSeason(d)
            ));
            lookup = new Map(cells.map(d => [`${d.city}-${d.tempBin}-${d.humidityBin}`, d]));
            cellKey = key;
        }

        const cities = EXTREME_CITIES.filter(city => selectedCities.has(city));
        const nextCityKey = cities.join("|");
        if (nextCityKey !== renderedCityKey) {
            host.selectAll("*").remove();
            cityCards.clear();
            renderedCityKey = nextCityKey;
            if (!cities.length) {
                host.append("p").attr("class", "extreme-note").text("Select a city to display its heatmap.");
                return;
            }
            cities.forEach(city => cityCards.set(city, buildCityCard(host, city)));
        }
        if (!cities.length) return;

        const dur = animate ? Motion.dur("base") : 0;

        cities.forEach(city => {
            const { svg, cells } = cityCards.get(city);
            svg.attr("aria-label", `${city}: apparent temperature by maximum air temperature and mean humidity, ${selectedYears[0]}–${selectedYears[1]}`);
            const grid = temperatureBins.flatMap(tempBin => humidityBins.map(humidityBin =>
                lookup.get(`${city}-${tempBin}-${humidityBin}`) || { city, tempBin, humidityBin, count: 0 }
            ));
            const description = d => {
                const humidityEnd = d.humidityBin + 5;
                return `<strong>${d.city}</strong><br>Air Tmax: ${d.tempBin}–${d.tempBin + 2}°C<br>` +
                    `Mean humidity: ${d.humidityBin}–${humidityEnd}%<br>` +
                    (d.count ? `Days: ${d.count}<br>Mean apparent Tmax: ${d.apparentMean.toFixed(1)}°C` : "No observations");
            };

            const bound = cells.data(grid, d => `${d.tempBin}-${d.humidityBin}`)
                .on("pointerenter", (event, d) => tooltip.show(event, description(d)))
                .on("pointermove", (event, d) => tooltip.show(event, description(d)))
                .on("pointerleave", tooltip.hide)
                .attr("role", "img")
                .attr("aria-label", d => d.count
                    ? `${city}, ${d.tempBin}–${d.tempBin + 2}°C, ${d.humidityBin}–${d.humidityBin + 5}% RH: ${d.apparentMean.toFixed(1)}°C apparent, ${d.count} days`
                    : "No observations");

            if (dur > 0) {
                bound.interrupt("heat-color")
                    .transition("heat-color")
                    .duration(dur)
                    .ease(Motion.ease("standard"))
                    .attrTween("fill", function(d) {
                        const target = d.count ? color(d.apparentMean) : "#f1f5f9";
                        const current = this.getAttribute("fill") || "#f1f5f9";
                        return d3.interpolateRgb(current, target);
                    });
            } else {
                bound.interrupt("heat-color").attr("fill", d => d.count ? color(d.apparentMean) : "#f1f5f9");
            }
        });
    }

    render(false);
}
