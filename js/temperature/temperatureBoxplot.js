// Temperature section
// Chart "Daily Temperature Range by Month" (boxplots)
// For every checked city one row, for every month one box with the distribution of the daily temperature range
// (daily maximum minus daily minimum) of all days of that month in the filtered period.
//   box        middle 50% of the days (25th to 75th percentile), a tall box means the range varies a lot between the days of the month
//   line       median
//   whiskers   5th to 95th percentile (no outlier dots: with about 340 days per box there would be dozens)
//   diamond    the selected month (temperatureSelection.key), its average daily range, to see whether it was typical
//   dots       the single days of the selected month, on top of its box, so you can see whether they lay
//              inside, above or below the usual range (the box). Only these ≤ 31 days: all days of a box would be
//              hundreds of dots and hide the box.
// The focused box (temperatureSelection.focus) is outlined and the other boxes are faded.
// All rows share one y-axis, so the cities can be compared.
// The city, year and season filters and the scatter plot filter decide which days are used.
// Clicking a box focuses it and opens that month in "Temperature Through the Year": day by day when a year is selected
// (the month is then selected), otherwise that month in every year. Clicking it again clears the selection.
// Hovering a dot shows its day in the day view above, clicking a dot pins that day (see temperatureSelection.day).

function drawTemperatureBoxplot() {
    const color = cityColorScale();
    const tooltip = createTooltip();
    const formatNumber = value => value.toFixed(1);
    const monthName = month => d3.timeFormat("%B")(new Date(2000, month, 1));
    const chartId = "#temperature-boxplot-chart";

    // Size of one city row and the distance between two rows (the gap holds the city name)
    // The chart sits in a half-width card next to "Highest and Lowest Months".
    const panelHeight = 95;
    const panelStep = 130;
    const margin = { top: 56, right: 20, bottom: 40, left: 62 };


    // Data

    const dailyRange = row => row.tempMax - row.tempMin;

    // Percentiles of the daily range of a list of days, or null when there is no valid day
    // A missing value is left out and never counted as 0.
    function summarize(rows) {
        const values = rows.map(dailyRange).filter(Number.isFinite).sort(d3.ascending);
        if (!values.length) return null;
        return {
            days: values.length,
            lowest: values[0],
            highest: values[values.length - 1],
            p5: d3.quantileSorted(values, 0.05),
            q1: d3.quantileSorted(values, 0.25),
            median: d3.quantileSorted(values, 0.5),
            q3: d3.quantileSorted(values, 0.75),
            p95: d3.quantileSorted(values, 0.95)
        };
    }

    // The y-axis is fixed, so the boxes can be compared when the filters change
    // Its top is the highest 95th percentile of any single month. A box of several months cannot reach higher,
    // because at most 5% of the days of each month lie above that value.
    const yMax = d3.max(Array.from(d3.group(rawParsedWeather, row => row.city, row => row.yearMonth).values())
        .flatMap(months => Array.from(months.values(), rows => summarize(rows)?.p95 ?? 0)));
    const yScale = d3.scaleLinear().domain([0, yMax]).nice().range([panelHeight, 0]).clamp(true);

    // Months shown: the months of the selected season
    function visibleMonths() {
        return temperatureFilters.quarter.months;
    }

    // Fixed sideways position of a dot between -0.5 and 0.5, worked out from its date
    // It is not random, so a dot stays in place when the chart is redrawn. Multiplying by the golden ratio
    // spreads consecutive days evenly instead of putting them in a diagonal line.
    function jitter(dayStr) {
        let hash = 0;
        for (const character of dayStr) hash = (hash * 31 + character.charCodeAt(0)) % 1000003;
        return (hash * 0.6180339887) % 1 - 0.5;
    }

    // One box per checked city and visible month
    // marker: average daily range of the selected month, when it lies in this box (same city and month, inside the filters)
    // focused: whether this is the focused box, dots: the days of the selected month in this box
    function boxValues(cities, months) {
        const days = temperatureRows().filter(row => cities.includes(row.city));
        const daysByCityAndMonth = d3.group(days, row => row.city, row => row.date.getMonth());
        const selected = temperatureSelection.key === null ? null : parseTemperatureMonthKey(temperatureSelection.key);
        const focus = temperatureSelection.focus;

        return cities.map(city => [city, months.map(month => {
            const boxDays = daysByCityAndMonth.get(city)?.get(month) ?? [];
            const inSelectedMonth = row => selected !== null && selected.city === city && selected.month === month &&
                row.date.getFullYear() === selected.year;
            let marker = null;
            const selectedValues = boxDays.filter(inSelectedMonth).map(dailyRange).filter(Number.isFinite);
            if (selectedValues.length) marker = { year: selected.year, value: d3.mean(selectedValues) };

            const focused = focus === temperatureFocusKey(city, month);
            const dots = boxDays.filter(inSelectedMonth).filter(row => Number.isFinite(dailyRange(row)))
                .map(row => ({ key: row.dayStr, city, month, row, value: dailyRange(row) }));
            return { city, month, stats: summarize(boxDays), marker, focused, dots };
        })]);
    }


    // Clicking a box

    // Key the box would select (a year is selected) or focus (all years), and whether that is already the case
    function boxTarget(box) {
        if (temperatureFilters.year === null) {
            const focus = temperatureFocusKey(box.city, box.month);
            return { focus, active: focus === temperatureSelection.focus };
        }
        const key = temperatureMonthKey(box.city, temperatureFilters.year, box.month);
        return { key, active: key === temperatureSelection.key };
    }

    // With a selected year that month of that year is selected: "Temperature Through the Year" opens its days
    // and the ranking marks it. Without a year the city and month are focused and shown in every year.
    // Clicking the box again clears the selection in every chart.
    function openBox(box) {
        if (!box.stats) return;
        const target = boxTarget(box);
        if (target.active) selectTemperatureMonth(null);
        else if (target.key) selectTemperatureMonth(target.key);
        else focusTemperatureMonth(target.focus);
    }


    // Drawing

    // Position of the months, set when the chart is built
    let xScale = null;

    // Builds the parts that only change with the checked cities and the visible months
    function build(cities, months) {
        const height = Math.max(1, cities.length) * panelStep - (panelStep - panelHeight);
        const { svg, width } = createSvg(chartId, height + margin.top + margin.bottom, margin, TEMP_HALF_CHART_WIDTH);
        xScale = d3.scaleBand().domain(months).range([0, width]).paddingInner(0.3).paddingOuter(0.15);

        svg.append("text").attr("class", "temp-box-title")
            .attr("x", -margin.left + 8).attr("y", -34)
            .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569");
        drawKey(svg.append("g").attr("transform", `translate(${width - 100},-38)`));

        if (!cities.length) {
            svg.append("text")
                .attr("x", width / 2).attr("y", 40)
                .attr("text-anchor", "middle")
                .attr("fill", "#64748b").attr("font-size", "13px")
                .text("No city is checked.");
            return svg;
        }

        addAxisLabel(svg, "Daily range, max − min (°C)", -height / 2, -48, true);

        // One row per city with its name, grid, y-axis and boxes
        const panels = svg.selectAll(".temp-box-panel")
            .data(cities).join("g")
            .attr("class", "temp-box-panel")
            .attr("transform", (city, index) => `translate(0,${index * panelStep})`);
        panels.append("text")
            .attr("y", -10)
            .attr("font-size", "12px").attr("font-weight", 600)
            .attr("fill", city => color(city))
            .text(city => city);
        panels.append("g").selectAll("line")
            .data(yScale.ticks(4)).join("line")
            .attr("x2", width)
            .attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick))
            .attr("stroke", "#e2e8f0").attr("stroke-dasharray", "4,4");
        panels.append("g").attr("class", "axis").call(d3.axisLeft(yScale).ticks(4));
        panels.append("g").attr("class", "temp-box-boxes");
        panels.append("g").attr("class", "temp-box-dots");
        panels.append("g").attr("class", "temp-box-outline").style("pointer-events", "none");
        panels.append("g").attr("class", "temp-box-markers");

        // Month names under the last row
        svg.append("g").attr("class", "axis")
            .attr("transform", `translate(0,${height})`)
            .call(d3.axisBottom(xScale).tickFormat(month => MONTH_LABELS[month]));

        return svg;
    }

    // Explains the diamond of the selected month, right of the chart title
    function drawKey(key) {
        key.append("path")
            .attr("d", d3.symbol(d3.symbolDiamond, 64)())
            .attr("fill", "#0f172a").attr("stroke", "#fff");
        key.append("text")
            .attr("x", 10).attr("dy", "0.35em")
            .attr("font-size", "11px").attr("fill", "#64748b")
            .text("selected month");
    }

    // Draws the boxes from the filters and the selected month
    // animate: move the boxes to their new values instead of drawing them new (only when the rows and months stay)
    function render(animate = false) {
        tooltip.hide();
        const cities = TEMP_CITIES.filter(city => checkedCities().includes(city));
        const months = visibleMonths();

        // Same cities and months: update the boxes, otherwise build the chart new
        const structure = `${cities.join(",")}|${months.join(",")}`;
        let svg = d3.select(chartId).select("svg > g");
        animate = animate && !svg.empty() && svg.attr("data-structure") === structure;
        if (!animate) svg = build(cities, months).attr("data-structure", structure);
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        svg.select(".temp-box-title")
            .text(`Every day · ${temperaturePeriodLabel()}`);
        if (!cities.length) return;

        const boxWidth = Math.min(44, xScale.bandwidth() * 0.7);
        const center = xScale.bandwidth() / 2;
        const left = center - boxWidth / 2;
        const right = center + boxWidth / 2;
        const values = new Map(boxValues(cities, months));
        const periodText = temperaturePeriodLabel();

        // One group per box, joined by its month
        const boxes = svg.selectAll(".temp-box-panel").select(".temp-box-boxes").selectAll(".temp-box")
            .data(city => values.get(city), box => box.month)
            .join(enter => {
                const box = enter.append("g")
                    .attr("class", "temp-box")
                    .attr("transform", box => `translate(${xScale(box.month)},0)`)
                    .attr("tabindex", 0)
                    .attr("role", "button");
                // The whole column reacts to the mouse, so short boxes are easy to hit
                box.append("rect").attr("class", "temp-box-hit")
                    .attr("x", -xScale.step() * xScale.paddingInner() / 2).attr("width", xScale.step())
                    .attr("height", panelHeight)
                    .attr("fill", "transparent");
                box.append("line").attr("class", "temp-box-whisker")
                    .attr("x1", center).attr("x2", center)
                    .attr("stroke", "#64748b");
                box.selectAll(".temp-box-cap")
                    .data(["p5", "p95"]).join("line")
                    .attr("class", "temp-box-cap")
                    .attr("x1", center - boxWidth / 4).attr("x2", center + boxWidth / 4)
                    .attr("stroke", "#64748b");
                box.append("rect").attr("class", "temp-box-rect")
                    .attr("x", left).attr("width", boxWidth)
                    .attr("rx", 2);
                box.append("line").attr("class", "temp-box-median")
                    .attr("x1", left).attr("x2", right)
                    .attr("stroke-width", 2.5);
                box.append("text").attr("class", "temp-box-empty")
                    .attr("x", center).attr("y", panelHeight / 2)
                    .attr("text-anchor", "middle")
                    .attr("font-size", "10px").attr("fill", "#94a3b8")
                    .text("No data");
                return box;
            });

        // Colours, and which parts a box without data hides
        boxes.each(function(box) {
            const group = d3.select(this);
            const hasData = box.stats !== null;
            group.style("cursor", hasData ? "pointer" : "default");
            group.selectAll(".temp-box-whisker, .temp-box-cap, .temp-box-rect, .temp-box-median")
                .attr("display", hasData ? null : "none");
            group.select(".temp-box-empty").attr("display", hasData ? "none" : null);
            group.select(".temp-box-rect")
                .attr("fill", color(box.city)).attr("fill-opacity", 0.25)
                .attr("stroke", color(box.city));
            group.select(".temp-box-median").attr("stroke", color(box.city));
        });

        // Positions, from the percentiles (boxes without data keep their last position, they are hidden)
        const withData = boxes.filter(box => box.stats !== null);
        move(withData.select(".temp-box-whisker"))
            .attr("y1", box => yScale(box.stats.p5)).attr("y2", box => yScale(box.stats.p95));
        move(withData.selectAll(".temp-box-cap").data(box => [box.stats.p5, box.stats.p95]))
            .attr("y1", value => yScale(value)).attr("y2", value => yScale(value));
        move(withData.select(".temp-box-rect"))
            .attr("y", box => yScale(box.stats.q3))
            .attr("height", box => Math.max(1, yScale(box.stats.q1) - yScale(box.stats.q3)));
        move(withData.select(".temp-box-median"))
            .attr("y1", box => yScale(box.stats.median)).attr("y2", box => yScale(box.stats.median));

        // The focused box is drawn lighter so its dots show, the other boxes are faded
        const anyFocused = Array.from(values.values()).some(cityBoxes => cityBoxes.some(box => box.focused && box.stats));
        boxes.classed("temp-box-focused", box => box.focused)
            .classed("temp-box-dimmed", box => anyFocused && !box.focused);

        // Dots of the selected month, one per day, spread over the width of the box column (never past it)
        const spread = xScale.bandwidth() * 0.9;
        const dots = svg.selectAll(".temp-box-panel").select(".temp-box-dots").selectAll("circle")
            .data(city => values.get(city).flatMap(box => box.dots), dot => dot.key)
            .join(enter => enter.append("circle")
                .attr("class", "temp-box-dot")
                .attr("cx", dot => xScale(dot.month) + center + jitter(dot.key) * spread)
                .attr("cy", dot => yScale(dot.value))
                .attr("r", 0));
        dots.attr("fill", dot => color(dot.city))
            .attr("fill-opacity", 0.9)
            .attr("stroke", "#0f172a").attr("stroke-width", 1);
        move(dots)
            .attr("cx", dot => xScale(dot.month) + center + jitter(dot.key) * spread)
            .attr("cy", dot => yScale(dot.value))
            .attr("r", dot => dot.key === temperatureSelection.day ? 6 : 3);
        // Hovering a dot also shows its day in the day view of "Temperature Through the Year", clicking pins it
        dots
            .on("mouseover", (event, dot) => {
                const { row } = dot;
                tooltip.show(event, `<strong>${dot.city}</strong> · ${d3.timeFormat("%A, %d %B %Y")(row.date)}<br/>` +
                    `Daily range: ${formatNumber(dot.value)}°C (min ${formatNumber(row.tempMin)}°C, max ${formatNumber(row.tempMax)}°C)<br/>` +
                    `<em>${dot.key === temperatureSelection.day ? "Click to unpin this day" : "Click to pin this day"}</em>`);
                hoverTemperatureDay(dot.key, "boxplot");
            })
            .on("mouseout", () => {
                tooltip.hide();
                hoverTemperatureDay(null, "boxplot");
            })
            .on("click", (event, dot) => {
                event.stopPropagation();
                togglePinnedTemperatureDay(dot.key, "boxplot");
            });
        showDay(null);

        // Outline of the box with dots on top of them, so box, median and whiskers stay visible
        // It does not catch the mouse, so the dots below can still be hovered.
        const outlines = svg.selectAll(".temp-box-panel").select(".temp-box-outline").selectAll("g")
            .data(city => values.get(city).filter(box => box.dots.length && box.stats), box => box.month)
            .join(enter => {
                const outline = enter.append("g");
                outline.append("line").attr("class", "temp-box-outline-whisker");
                outline.append("rect").attr("class", "temp-box-outline-box").attr("fill", "none").attr("rx", 2);
                outline.append("line").attr("class", "temp-box-outline-median").attr("stroke-width", 3);
                return outline;
            })
            .attr("transform", box => `translate(${xScale(box.month)},0)`);
        outlines.select(".temp-box-outline-whisker")
            .attr("x1", center).attr("x2", center)
            .attr("y1", box => yScale(box.stats.p5)).attr("y2", box => yScale(box.stats.p95))
            .attr("stroke", "#334155").attr("stroke-width", 1.5);
        outlines.select(".temp-box-outline-box")
            .attr("x", left).attr("width", boxWidth)
            .attr("y", box => yScale(box.stats.q3))
            .attr("height", box => Math.max(1, yScale(box.stats.q1) - yScale(box.stats.q3)))
            .attr("stroke", "#334155").attr("stroke-width", 2);
        outlines.select(".temp-box-outline-median")
            .attr("x1", left).attr("x2", right)
            .attr("y1", box => yScale(box.stats.median)).attr("y2", box => yScale(box.stats.median))
            .attr("stroke", "#0f172a");

        // Diamond of the selected month, on top of the dots
        svg.selectAll(".temp-box-panel").select(".temp-box-markers").selectAll("path")
            .data(city => values.get(city).filter(box => box.marker), box => box.month)
            .join(enter => enter.append("path")
                .attr("d", d3.symbol(d3.symbolDiamond, 64)())
                .attr("fill", "#0f172a").attr("stroke", "#fff").attr("stroke-width", 1.5)
                .style("pointer-events", "none"))
            .attr("transform", box => `translate(${xScale(box.month) + center},${yScale(box.marker.value)})`);

        // Title, with the month whose days are shown as dots
        const dotBox = Array.from(values.values()).flat().find(box => box.dots.length);
        const shortCity = city => city === "Ho Chi Minh City" ? "HCMC" : city;
        svg.select(".temp-box-title").text(`Every day · ${periodText}` +
            (dotBox ? ` · dots: ${shortCity(dotBox.city)}, ${MONTH_LABELS[dotBox.month]} ${dotBox.marker.year}` : ""));

        // Tooltip, click and keyboard
        // What a click does, said before the click: with "All years" a box stands for that month in every year,
        // with a selected year for that one month
        const clickHint = box => boxTarget(box).active ? "Click again to clear the selection"
            : temperatureFilters.year === null
                ? `Click to select it: ${monthName(box.month)} in every year opens in “Temperature Through the Year”`
                : `Click to select ${MONTH_LABELS[box.month]} ${temperatureFilters.year}: its days show as dots here ` +
                  "and open day by day in “Temperature Through the Year”";
        boxes
            .attr("aria-label", box => box.stats
                ? `${box.city}, ${monthName(box.month)}: median daily range ${formatNumber(box.stats.median)}°C. ${clickHint(box)}.`
                : `${box.city}, ${monthName(box.month)}: no data`)
            .on("mouseover", (event, box) => {
                if (!box.stats) {
                    tooltip.show(event, `<strong>${box.city}</strong> · ${monthName(box.month)}<br/>No data for the current filters`);
                    return;
                }
                const { stats, marker } = box;
                tooltip.show(event, `<strong>${box.city}</strong> · ${monthName(box.month)} (${periodText}, ${stats.days} days)<br/>` +
                    `Median daily range: ${formatNumber(stats.median)}°C<br/>` +
                    `Middle 50% of days: ${formatNumber(stats.q1)}–${formatNumber(stats.q3)}°C<br/>` +
                    `5th–95th percentile: ${formatNumber(stats.p5)}–${formatNumber(stats.p95)}°C<br/>` +
                    `Lowest–highest: ${formatNumber(stats.lowest)}–${formatNumber(stats.highest)}°C` +
                    (marker ? `<br/>◆ Selected ${MONTH_LABELS[box.month]} ${marker.year}: ${formatNumber(marker.value)}°C on average` : "") +
                    `<br/><em>${clickHint(box)}</em>`);
            })
            .on("mouseout", tooltip.hide)
            .on("click", (event, box) => openBox(box))
            .on("keydown", (event, box) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                openBox(box);
            });
    }


    // Reactions
    document.addEventListener("temperatureFiltersChanged", () => render(true));
    document.addEventListener("temperatureSelectionChanged", () => render(true));
    document.querySelectorAll("#cityFilters input").forEach(checkbox => {
        checkbox.addEventListener("change", () => render(true));
    });

    // The hovered and the pinned day (from the day view or from a dot here): their dots are drawn bigger and on top,
    // the pinned one with a dark ring, the other dots fade. Days without a dot (outside the scatter plot filter)
    // are left out, so the dots never all fade for no reason. After a redraw the pinned day is shown again.
    document.addEventListener("temperatureDayHover", event => showDay(event.detail.hover));
    function showDay(hoveredDay) {
        const dots = d3.select("#temperature-boxplot-chart").selectAll(".temp-box-dot");
        const hasDot = day => day !== null && !dots.filter(dot => dot.key === day).empty();
        const hovered = hasDot(hoveredDay) ? hoveredDay : null;
        const pinned = hasDot(temperatureSelection.day) ? temperatureSelection.day : null;
        const shown = dot => dot.key === hovered || dot.key === pinned;
        dots.classed("temp-box-dot-hovered", dot => dot.key === hovered)
            .classed("temp-box-dot-pinned", dot => dot.key === pinned)
            .classed("temp-box-dot-faded", dot => (hovered !== null || pinned !== null) && !shown(dot))
            .attr("r", dot => shown(dot) ? 6 : 3);
        dots.filter(".temp-box-dot-pinned").raise();
        dots.filter(".temp-box-dot-hovered").raise();
        // The outline and the ◆ lie above the dots, they fade so the shown dots are never covered
        d3.select("#temperature-boxplot-chart").selectAll(".temp-box-outline, .temp-box-markers")
            .style("opacity", hovered === null && pinned === null ? null : 0.2);
    }

    render();
}
