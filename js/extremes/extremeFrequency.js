function drawExtremeFrequency() {
    let annualSeason = getAnnualExtremeData();
    const annualInWindow = () => {
        const [first, last] = DashSync.years();
        return annualSeason.filter(d => d.year >= first && d.year <= last);
    };
    const monthly = getMonthlyExtremeData();
    const months = EXTREME_MONTHS;
    const cities = EXTREME_CITIES;
    const color = extremeCityColorScale();
    const tooltip = extremeCreateTooltip();

    const margin = { top: 25, right: 25, bottom: 55, left: 65 };
    const outerWidth = 850;
    const outerHeight = 330;
    const width = outerWidth - margin.left - margin.right;
    const height = outerHeight - margin.top - margin.bottom;

    const panels = [
        { container: "#extreme-frequency-hot", path: "#extreme-frequency-hot-path", field: "hotDays", label: "Hot days (>35°C)", selected: null, restore: null, scaffold: null, origin: null, picked: null },
        { container: "#extreme-frequency-rain", path: "#extreme-frequency-rain-path", field: "heavyRainDays", label: "Heavy rainfall days (>50 mm)", selected: null, restore: null, scaffold: null, origin: null, picked: null },
        {
            container: "#extreme-frequency-cold", path: "#extreme-frequency-cold-path", field: EXTREME_COLD_LEVELS[0].field,
            label: EXTREME_COLD_LEVELS[0].title, source: "cold-frequency", selected: null, restore: null, scaffold: null, origin: null, picked: null
        }
    ];

    ["#extremeFrequencyLegend", "#extremeRainFrequencyLegend", "#extremeColdFrequencyLegend"].forEach(container => {
        extremeDrawLegend(container, cities, color, "extreme-frequency");
    });

    function ensureScaffold(panel) {
        if (panel.scaffold) return panel.scaffold;
        const host = d3.select(panel.container);
        host.selectAll("*").remove();
        const svg = host.append("svg")
            .attr("width", outerWidth).attr("height", outerHeight)
            .attr("viewBox", `0 0 ${outerWidth} ${outerHeight}`)
            .attr("role", "group");
        const plot = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);
        const grid = plot.append("g").attr("class", "extreme-grid");
        const xAxis = plot.append("g").attr("class", "axis").attr("transform", `translate(0,${height})`);
        const yAxis = plot.append("g").attr("class", "axis");
        const xLabel = plot.append("text").attr("class", "extreme-axis-label")
            .attr("x", width / 2).attr("y", height + 43).attr("text-anchor", "middle");
        plot.append("text").attr("class", "extreme-axis-label")
            .attr("transform", "rotate(-90)").attr("x", -height / 2).attr("y", -48)
            .attr("text-anchor", "middle").text("Number of days");
        const clickGuide = plot.append("line").attr("class", "extreme-click-guide")
            .attr("y1", 0).attr("y2", height).attr("display", "none");
        const barsLayer = plot.append("g").attr("class", "extreme-frequency-bars");
        const emptyText = plot.append("text").attr("class", "extreme-axis-label").attr("y", 25).style("display", "none")
            .text("No observations are available.");

        panel.scaffold = { svg, plot, grid, xAxis, yAxis, xLabel, barsLayer, emptyText, clickGuide };
        return panel.scaffold;
    }

    function drawPanel(panel, animate = true) {
        tooltip.hide();
        const { container, path, field, label, selected } = panel;
        const rows = selected
            ? monthly.filter(d => d.city === selected.city && d.year === selected.year)
            : annualInWindow();

        const navigation = d3.select(path);
        navigation.selectAll("*").remove();
        navigation.attr("hidden", selected ? null : true);
        if (selected) {
            navigation.append("button")
                .attr("type", "button").attr("class", "dash-back-btn")
                .attr("aria-controls", container.slice(1))
                .attr("aria-label", "Back to all cities and years").text("← All years")
                .on("click", event => {
                    panel.selected = null;
                    panel.picked = null;
                    if (panel.restore) DashSync.setRange(panel.restore, panel.source || panel.field);
                    panel.restore = null;
                    drawPanel(panel, true);
                    if (event.detail === 0) {
                        d3.select(container).selectAll(".extreme-frequency-item")
                            .filter(d => d.city === selected.city && d.year === selected.year).node()?.focus();
                    }
                });
            navigation.append("span").attr("class", "dash-crumb-sep").attr("aria-hidden", "true").text("›");
            navigation.append("span").attr("class", "dash-crumb-current").attr("aria-current", "location")
                .text(`${selected.city} · ${selected.year} · ${selected[field]} days`);
        }

        const { svg, grid, xAxis, yAxis, xLabel, barsLayer, emptyText, clickGuide } = ensureScaffold(panel);
        svg.attr("aria-label", selected ? `${label}: monthly counts for ${selected.city}, ${selected.year}` : `${label}: annual counts by city`);

        // Fade the whole chart in when the drill level changes
        const levelNow = !!selected;
        if (animate && panel.shownLevel !== undefined && panel.shownLevel !== levelNow) {
            dashEnter(svg.node());
        }
        panel.shownLevel = levelNow;

        const dur = animate ? Motion.dur("base") : 0;
        const tr = sel => dur > 0 ? sel.interrupt("freq").transition("freq").duration(dur).ease(Motion.ease("standard")) : sel.interrupt("freq");

        if (!rows.length) {
            emptyText.style("display", null);
            barsLayer.selectAll("*").remove();
            return;
        }
        emptyText.style("display", "none");

        const keys = selected ? d3.range(12) : Array.from(new Set(rows.map(d => d.year))).sort((a, b) => a - b);
        const x = d3.scaleBand().domain(keys).range([0, width]).padding(0.18);
        const cityX = d3.scaleBand().domain(cities).range([0, x.bandwidth()]).padding(0.12);
        const y = d3.scaleLinear().domain([0, d3.max(selected ? monthly : annualSeason, d => d[field]) || 1])
            .nice().range([height, 0]);
        const yTicks = y.ticks(Math.min(5, y.domain()[1])).filter(Number.isInteger);

        xLabel.text(selected ? "Month" : "Year");
        tr(xAxis).call(d3.axisBottom(x).tickFormat(selected ? month => months[month] : d3.format("d")));
        tr(yAxis).call(d3.axisLeft(y).tickValues(yTicks).tickFormat(d3.format("d")));
        grid.selectAll("line")
            .data(yTicks, d => d)
            .join(
                enter => enter.append("line").attr("x1", 0).attr("x2", width).attr("y1", d => y(d)).attr("y2", d => y(d)).style("opacity", 0)
                    .call(e => tr(e).style("opacity", 1)),
                update => update.call(u => tr(u).attr("y1", d => y(d)).attr("y2", d => y(d)).style("opacity", 1)),
                exit => exit.call(ex => tr(ex).style("opacity", 0).remove())
            );

        const barX = d => selected ? x(d.month) : x(d.year) + cityX(d.city);
        const barWidth = selected ? x.bandwidth() : cityX.bandwidth();
        const barY = d => d[field] === 0 ? height - 2 : y(d[field]);
        const barH = d => d[field] === 0 ? 2 : Math.max(0, height - y(d[field]));
        const describe = d => `${d.city}, ${selected ? `${months[d.month]} ` : ""}${d.year}: ${d[field]} ${label}`;
        const keyFn = d => selected ? `m-${d.city}-${d.year}-${d.month}` : `y-${d.city}-${d.year}`;
        const itemOpacity = d => (selected && DashSync.quarter() && !DashSync.season().months.includes(d.month)) ? 0.25 : 1;

        const show = (event, d) => tooltip.show(event,
            `<strong>${d.city}, ${selected ? `${months[d.month]} ` : ""}${d.year}</strong><br>${label}: ${d[field]} days`);

        const fromOrigin = animate && selected && panel.origin;

        const items = barsLayer.selectAll("g.extreme-frequency-item")
            .data(rows, keyFn)
            .join(
                enter => {
                    const g = enter.append("g")
                        .attr("class", "extreme-frequency-item")
                        .attr("tabindex", 0)
                        .style("opacity", itemOpacity);
                    g.append("rect")
                        .attr("class", "extreme-frequency-bar")
                        .attr("data-new", "1")
                        .attr("x", d => fromOrigin ? panel.origin.cx : barX(d))
                        .attr("y", height)
                        .attr("width", fromOrigin ? 0 : barWidth)
                        .attr("height", 0)
                        .attr("opacity", 0);
                    g.append("rect")
                        .attr("class", "extreme-frequency-hit")
                        .attr("fill", "transparent");
                    g.append("text")
                        .attr("class", "extreme-frequency-value")
                        .attr("text-anchor", "middle")
                        .attr("x", d => barX(d) + barWidth / 2)
                        .attr("y", height - 8)
                        .style("opacity", 0);
                    return g;
                },
                update => update,
                exit => exit.call(ex => {
                    const exitDur = animate ? Motion.dur("fast") : 0;
                    if (exitDur > 0) {
                        ex.interrupt("freq").transition("freq").duration(exitDur).ease(Motion.ease("exit"))
                            .style("opacity", 0).remove();
                        const shrink = ex.select(".extreme-frequency-bar").interrupt("freq")
                            .transition("freq").duration(exitDur).ease(Motion.ease("exit"))
                            .attr("y", height).attr("height", 0).attr("opacity", 0);
                        // Back: month bars collapse towards the year bar that was clicked
                        if (!selected && panel.origin) shrink.attr("x", panel.origin.cx).attr("width", 0);
                    } else {
                        ex.remove();
                    }
                })
            );

        items
            .attr("tabindex", 0)
            .attr("role", "button")
            .attr("aria-label", d => describe(d) + (selected ? "" : ". Show monthly counts"))
            .on("pointerenter", show).on("pointermove", show).on("pointerleave", tooltip.hide)
            .on("focus", show).on("blur", tooltip.hide);

        if (!selected) {
            const openMonths = (event, d) => {
                panel.origin = { cx: barX(d) + barWidth / 2 };
                panel.picked = null;
                panel.restore = DashSync.range();
                panel.selected = d;
                DashSync.setYear(d.year, panel.source || panel.field);
                drawPanel(panel, true);
                if (event.type === "keydown") {
                    d3.select(path).selectAll("button").node()?.focus();
                }
            };
            items.on("click", openMonths).on("keydown", (event, d) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openMonths(event, d);
                }
            });
        } else {
            // Last level: click a month bar to outline it and draw a dashed guide; click again to clear
            const pickMonth = (event, d) => {
                panel.picked = panel.picked === d.month ? null : d.month;
                updatePick();
            };
            items.on("click", pickMonth).on("keydown", (event, d) => {
                if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    pickMonth(event, d);
                }
            });
        }

        tr(items).style("opacity", itemOpacity);

        const bars = items.select(".extreme-frequency-bar")
            .attr("class", d => [
                "extreme-frequency-bar",
                d[field] === 0 ? "extreme-zero-bar" : ""
            ].filter(Boolean).join(" "))
            .attr("fill", d => d[field] === 0 ? "none" : color(d.city))
            .attr("stroke", d => color(d.city));

        // New bars wait briefly for the old ones to shrink, then grow with a stagger (like Rainfall)
        const exitWait = dur > 0 ? Motion.dur("fast") * 0.6 : 0;
        (dur > 0
            ? bars.interrupt("freq").transition("freq")
                .delay(function (d, i) { return this.dataset.new ? exitWait + Math.min(i * 10, 220) : 0; })
                .duration(dur).ease(Motion.ease("enter"))
            : bars.interrupt("freq"))
            .attr("x", barX)
            .attr("y", barY)
            .attr("width", barWidth)
            .attr("height", barH)
            .attr("opacity", 1);
        bars.each(function () { delete this.dataset.new; });

        function updatePick() {
            const picked = selected ? panel.picked : null;
            barsLayer.selectAll(".extreme-frequency-item").select(".extreme-frequency-bar")
                .classed("is-selected", d => picked !== null && d.month === picked);
            const row = picked === null ? null : rows.find(d => d.month === picked);
            const wasHidden = clickGuide.attr("display") === "none";
            clickGuide.attr("display", row ? null : "none");
            if (row) {
                const gx = barX(row) + barWidth / 2;
                (dur > 0 && !wasHidden
                    ? clickGuide.interrupt("freq").transition("freq").duration(Motion.dur("fast"))
                    : clickGuide)
                    .attr("x1", gx).attr("x2", gx);
            }
        }
        updatePick();

        items.select(".extreme-frequency-hit")
            .attr("x", barX)
            .attr("y", d => Math.min(y(d[field]), height - 16))
            .attr("width", barWidth)
            .attr("height", d => Math.max(16, height - y(d[field])));

        const labels = items.select(".extreme-frequency-value")
            .attr("fill", d => color(d.city))
            .attr("data-i18n-skip", "true");

        if (dur > 0) {
            tr(labels)
                .attr("x", d => barX(d) + barWidth / 2)
                .attr("y", d => y(d[field]) - 8)
                .style("opacity", d => (selected || d[field] === 0) ? 1 : 0)
                .textTween(function (d) {
                    const showNum = selected || d[field] === 0;
                    const target = d[field];
                    const start = Number.isFinite(this._prevNum) ? this._prevNum : target;
                    this._prevNum = target;
                    if (!showNum) return () => "";
                    const interp = d3.interpolateNumber(start, target);
                    return t => String(Math.round(interp(t)));
                });
        } else {
            labels
                .attr("x", d => barX(d) + barWidth / 2)
                .attr("y", d => y(d[field]) - 8)
                .style("opacity", d => (selected || d[field] === 0) ? 1 : 0)
                .text(d => {
                    this._prevNum = d[field];
                    return (selected || d[field] === 0) ? d[field] : "";
                });
        }
    }

    panels.forEach(panel => drawPanel(panel, false));

    document.addEventListener("extremecoldlevel", event => {
        const panel = panels[2];
        panel.field = event.detail.field;
        panel.label = event.detail.title;
        const title = document.getElementById("coldFrequencyTitle");
        if (title) title.textContent = `Number of ${event.detail.title}`;
        drawPanel(panel, true);
    });

    DashSync.on(detail => {
        if (detail.source === "init") return;
        if (detail.keys.includes("quarter") || detail.keys.includes("condition")) {
            annualSeason = getAnnualExtremeData(DashSync.rowsInSeason());
        }
        const [first, last] = DashSync.years();
        panels.filter(panel => (panel.source || panel.field) !== detail.source).forEach(panel => {
            if (detail.keys.includes("range")) panel.picked = null;
            if (panel.selected && (panel.selected.year < first || panel.selected.year > last)) {
                panel.selected = null;
                panel.restore = null;
            }
            drawPanel(panel, true);
        });
    });
}