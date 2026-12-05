// Extra linked views for dashboard.html (juxtaposed / side-by-side views that share one data set).
//
// drawRainfallCalendarCompare: the daily rainfall calendar of every switched-on city, stacked and drawn
// with ONE colour scale, so the three cities can be compared directly. Hovering a day in one calendar
// marks the same date in the others (linked highlighting).

function drawRainfallCalendarCompare(container, animate = true) {
    const years = DashSync.years();
    const year = DashSync.singleYear() ?? years[1];
    const cities = rainfallCities.filter(city => rainfallSelectedCities.has(city));
    const season = DashSync.season();

    if (cities.length === 0) {
        container.selectAll("*").remove();
        container.append("p").text("Select at least one city to compare the rainfall calendars.");
        return;
    }

    const rows = rawParsedWeather.filter(d => d.date.getFullYear() === year && cities.includes(d.city));
    const byCity = d3.group(rows, d => d.city);
    const maxRainfall = d3.max(rows, d => d.precipitation) || 1;
    const byDay = d3.group(rows, d => d.dayStr);

    const cellSize = 14;
    const gap = 3;
    const step = cellSize + gap;
    const margin = { top: 34, right: 20, bottom: 6, left: 46 };
    const rowHeight = 7 * step;
    const cityBlock = rowHeight + margin.top + margin.bottom;
    const legendHeight = 46;
    const width = margin.left + 54 * step + margin.right;
    const height = cities.length * cityBlock + legendHeight;
    const weekIndex = date => d3.timeWeek.count(d3.timeYear(date), date);

    const note = DashSync.singleYear() === null
        ? `Showing ${year}, the last year of the selected time window (${DashSync.rangeLabel()}). `
        : "";
    const noteText = `${note}All cities share one colour scale (0–${d3.format(",.0f")(maxRainfall)} mm per day), so the same colour always means the same rainfall. ` +
        "Hover a day to see that date in every city; click a day for details." +
        (DashSync.quarter() ? ` Months outside ${season.label} are faded.` : "") +
        (DashSync.condition() ? ` Days outside the scatter-plot filter (${DashSync.conditionLabel()}) are faded.` : "");

    const layoutKey = `${year}|${cities.join(",")}`;
    const existingSvg = container.select("svg.calendar-compare");
    const reuse = !existingSvg.empty() && existingSvg.attr("data-layout") === layoutKey;
    const dur = animate ? Motion.dur("base") : 0;

    if (!reuse) {
        container.selectAll("*").remove();
        container.append("p").attr("class", "calendar-compare-note").text(noteText);
        const svg = container.append("svg")
            .attr("class", "calendar-compare")
            .attr("data-layout", layoutKey)
            .attr("width", width).attr("height", height)
            .attr("viewBox", `0 0 ${width} ${height}`)
            .attr("role", "img")
            .attr("aria-label", `Daily rainfall calendars of ${cities.join(", ")} in ${year}`);

        cities.forEach((city, index) => {
            const cityColor = rainfallCityColors[city];
            const group = svg.append("g")
                .attr("class", "calendar-compare-city")
                .attr("data-city", city)
                .attr("transform", `translate(${margin.left},${index * cityBlock + margin.top})`);

            group.append("text")
                .attr("x", -margin.left + 4).attr("y", -16)
                .attr("font-size", "13px").attr("font-weight", 700).attr("fill", cityColor)
                .text(`${city} · ${year}`);

            group.selectAll(".month-name").data(d3.range(12)).join("text")
                .attr("x", month => weekIndex(new Date(year, month, 1)) * step)
                .attr("y", -4)
                .attr("font-size", "10px").attr("fill", "#64748b")
                .text(month => d3.timeFormat("%b")(new Date(year, month, 1)));

            group.selectAll(".day-name").data(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).join("text")
                .attr("x", -8).attr("y", (_, i) => i * step + cellSize - 2)
                .attr("text-anchor", "end").attr("font-size", "10px").attr("fill", "#64748b")
                .text(name => name);

            group.append("g").attr("class", "calendar-compare-cells");

            group.selectAll(".month-tick").data(d3.range(1, 12)).join("line")
                .attr("x1", month => weekIndex(new Date(year, month, 1)) * step - gap / 2)
                .attr("x2", month => weekIndex(new Date(year, month, 1)) * step - gap / 2)
                .attr("y1", -14).attr("y2", rowHeight)
                .attr("stroke", "#e2e8f0");
        });

        const legend = svg.append("g").attr("transform", `translate(${margin.left},${cities.length * cityBlock + 12})`);
        const gradientId = "calendar-compare-gradient";
        const gradient = svg.append("defs").append("linearGradient").attr("id", gradientId);
        gradient.append("stop").attr("offset", "0%").attr("stop-color", "#f8fafc");
        gradient.append("stop").attr("offset", "100%").attr("stop-color", "#334155");
        legend.append("rect").attr("width", 260).attr("height", 10).attr("rx", 2).attr("fill", `url(#${gradientId})`);
        legend.append("text").attr("y", 26).attr("font-size", "10px").attr("fill", "#64748b").text("0 mm");
        legend.append("text").attr("class", "calendar-compare-scale-max")
            .attr("x", 260).attr("y", 26).attr("text-anchor", "end")
            .attr("font-size", "10px").attr("fill", "#64748b");
    } else {
        container.select(".calendar-compare-note").text(noteText);
    }

    const svg = container.select("svg.calendar-compare");
    svg.select(".calendar-compare-scale-max")
        .text(`${d3.format(",.0f")(maxRainfall)} mm (darker = wetter; hue = city)`);

    const hoverMarks = [];

    cities.forEach(city => {
        const cityRows = (byCity.get(city) || []).slice().sort((a, b) => a.date - b.date);
        const cityColor = rainfallCityColors[city];
        const color = d3.scaleSequential()
            .domain([0, maxRainfall])
            .interpolator(d3.interpolateRgb("#f8fafc", cityColor));

        const cellGroup = svg.select(`.calendar-compare-city[data-city="${city}"] .calendar-compare-cells`);
        const cells = cellGroup.selectAll(".rainfall-day")
            .data(cityRows, d => d.dayStr)
            .join(
                enter => enter.append("rect")
                    .attr("class", "rainfall-day")
                    .attr("x", d => weekIndex(d.date) * step)
                    .attr("y", d => d.date.getDay() * step)
                    .attr("width", cellSize).attr("height", cellSize).attr("rx", 2)
                    .attr("fill", "#f8fafc")
                    .attr("opacity", 0)
                    .style("cursor", "pointer"),
                update => update,
                exit => exit.remove()
            )
            .attr("stroke", d => d.precipitation === 0 ? "#cbd5e1" : "none")
            .on("click", (event, d) => showRainfallDetail(d))
            .on("pointerenter", (event, d) => {
                hoverMarks.forEach(mark => mark
                    .classed("compare-hover", other => other.dayStr === d.dayStr)
                    .classed("compare-dim", other => other.dayStr !== d.dayStr));
                const list = (byDay.get(d.dayStr) || []).map(day =>
                    `<span style="color:${rainfallCityColors[day.city]}">● ${day.city}</span>: ` +
                    `<strong>${day.precipitation === 0 ? "0" : d3.format(",.1f")(day.precipitation)} mm</strong>`);
                const tooltip = getRainfallTooltip();
                tooltip.interrupt()
                    .html(`<strong>${d3.timeFormat("%A, %d %B %Y")(d.date)}</strong><br>${list.join("<br>")}`)
                    .attr("aria-hidden", "false");
                positionRainfallTooltip(event);
                tooltip.transition().duration(Motion.dur("micro")).style("opacity", 0.96);
            })
            .on("pointermove", event => positionRainfallTooltip(event))
            .on("pointerleave", () => {
                hoverMarks.forEach(mark => mark.classed("compare-hover", false).classed("compare-dim", false));
                hideRainfallTooltip();
            });

        const targetOpacity = d => season.months.includes(d.date.getMonth()) && DashSync.inCondition(d) ? 1 : 0.2;

        if (dur > 0) {
            cells.interrupt("cal-cmp")
                .transition("cal-cmp")
                .duration(dur)
                .ease(Motion.ease("standard"))
                .attr("opacity", targetOpacity)
                .attrTween("fill", function(d) {
                    const target = color(d.precipitation);
                    const current = this.getAttribute("fill") || "#f8fafc";
                    return d3.interpolateRgb(current, target);
                });
        } else {
            cells.interrupt("cal-cmp")
                .attr("opacity", targetOpacity)
                .attr("fill", d => color(d.precipitation));
        }

        hoverMarks.push(cells);
    });
}
