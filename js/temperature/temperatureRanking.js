// Temperature section
// Chart "Highest and Lowest Months"
// Ranks single months of single cities (for example Hanoi in March 2016), highest first, by
//   min     the average daily minimum temperature
//   mean    the mean temperature
//   max     the average daily maximum temperature
//   range   the average daily temperature range (daily maximum minus daily minimum)
// and shows both ends: the 5 highest and the 5 lowest months. Over all years the widest ranges are all
// Ho Chi Minh City (dry season) and the narrowest all Da Nang (rainy season), so both ends are needed to compare the cities.
// The city, year and season filters and the scatter plot filter decide which months are ranked.
// The selected month (temperatureSelection, shared with "Temperature Through the Year") is outlined.
// If it lies in between, it is added as an extra bar between the two groups, with its rank.
// Clicking a bar selects that month, and "Temperature Through the Year" opens it day by day.

function drawTemperatureRanking() {
    const color = cityColorScale();
    const tooltip = createTooltip();
    const formatNumber = value => value.toFixed(1);
    const shortCity = city => city === "Ho Chi Minh City" ? "HCMC" : city;
    const monthYear = (year, month) => `${MONTH_LABELS[month]} ${year}`;

    // Metrics to rank by, in the order of their buttons
    // label: button text, axis: x-axis title, title: chart title, value: the value of a month
    const METRICS = {
        min: {
            label: "Min temperature",
            axis: "Average daily minimum temperature (°C)",
            title: "Months with the warmest and coldest nights (daily minimum)",
            value: entry => entry.min
        },
        mean: {
            label: "Mean temperature",
            axis: "Mean temperature (°C)",
            title: "Warmest and coldest months",
            value: entry => entry.mean
        },
        max: {
            label: "Max temperature",
            axis: "Average daily maximum temperature (°C)",
            title: "Months with the hottest and coolest days (daily maximum)",
            value: entry => entry.max
        },
        range: {
            label: "Daily range (max − min)",
            axis: "Average daily temperature range, max − min (°C)",
            title: "Widest and narrowest daily temperature range",
            value: entry => entry.range
        }
    };

    // State of this chart, the selected month is shared (temperatureSelection)
    const state = { metric: "range" };

    // Rows of the chart, always the same 13 whatever is shown, so the bars do not change size
    //   0–4    the 5 highest months
    //   5      gap, with the rank of the extra bar or a note
    //   6      extra slot for the selected month when it lies in between
    //   7      gap
    //   8–12   the 5 lowest months
    const END_COUNT = 5;
    const UPPER_GAP_SLOT = END_COUNT;
    const EXTRA_SLOT = END_COUNT + 1;
    const LOWER_GAP_SLOT = END_COUNT + 2;
    const BOTTOM_FIRST_SLOT = END_COUNT + 3;
    const ROW_COUNT = 2 * END_COUNT + 3;


    // Data

    // Mean of the valid values only, or null when there is none
    // A missing value is left out and never counted as 0.
    function meanOf(rows, value) {
        const values = rows.map(value).filter(Number.isFinite);
        return values.length ? d3.mean(values) : null;
    }

    // One entry per city and month of a list of days, with the key shared by all temperature charts
    function monthValues(days) {
        return summarizeGroups(days, row => row.city, row => row.yearMonth, (rows, city) => {
            const year = rows[0].date.getFullYear();
            const month = rows[0].date.getMonth();
            return {
                key: temperatureMonthKey(city, year, month),
                city, year, month,
                days: rows.length,
                mean: meanOf(rows, row => row.tempMean),
                min: meanOf(rows, row => row.tempMin),
                max: meanOf(rows, row => row.tempMax),
                range: meanOf(rows, row => row.tempMax - row.tempMin)
            };
        });
    }

    // The x-axis of each metric covers every month of every city, so a bar keeps its length when filtering
    const allMonths = monthValues(rawParsedWeather);
    const xMax = Object.fromEntries(Object.entries(METRICS)
        .map(([name, metric]) => [name, d3.max(allMonths, metric.value)]));

    // Months that pass the city, year and season filters, ranked by the current metric
    // Months without a value are left out. Equal values are ordered by key, so the order never jumps.
    function rankedMonths() {
        const cities = checkedCities();
        const seasonMonths = temperatureFilters.quarter.months;
        const days = temperatureRows()
            .filter(row => cities.includes(row.city) && seasonMonths.includes(row.date.getMonth()));
        const value = METRICS[state.metric].value;
        return monthValues(days)
            .filter(entry => value(entry) !== null)
            .sort((first, second) => d3.descending(value(first), value(second)) || d3.ascending(first.key, second.key))
            .map((entry, index) => ({ ...entry, rank: index + 1 }));
    }


    // Controls

    // Metric buttons
    d3.select("#temperatureRankingMetric").selectAll("button")
        .data(Object.keys(METRICS)).join("button")
        .attr("type", "button")
        .attr("class", "temperature-season")
        .text(name => METRICS[name].label)
        .on("click", (event, name) => {
            state.metric = name;
            render(true);
        });

    // The selected month and its clear button are shown in the "Active" row of the filters (temperatureShared.js)


    // Chart parts that never change

    const rowStep = 26;
    const margin = { top: 34, right: 60, bottom: 46, left: 170 };
    const plotHeight = ROW_COUNT * rowStep;
    const { svg, width, height } = createSvg("#temperature-ranking-chart", plotHeight + margin.top + margin.bottom, margin, TEMP_HALF_CHART_WIDTH);

    // One band per row
    const yScale = d3.scaleBand().domain(d3.range(ROW_COUNT)).range([0, height]).padding(0.22);
    const xScale = d3.scaleLinear().range([0, width]);  // bar length, its domain is set per metric in render()

    const title = svg.append("text")
        .attr("x", -margin.left + 8).attr("y", -14)
        .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569");
    const gridLayer = svg.append("g");
    const xAxis = svg.append("g").attr("class", "axis").attr("transform", `translate(0,${height})`);
    const axisTitle = svg.append("text")
        .attr("x", width / 2).attr("y", height + 38)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b").attr("font-size", "12px");

    // Dashed lines in the two gaps, between the highest months, the middle and the lowest months
    const slotMiddle = slot => yScale(slot) + yScale.bandwidth() / 2;
    const gapLines = svg.append("g").selectAll("line")
        .data([UPPER_GAP_SLOT, LOWER_GAP_SLOT]).join("line")
        .attr("x1", 0).attr("x2", width)
        .attr("y1", slotMiddle).attr("y2", slotMiddle)
        .attr("stroke", "#cbd5e1").attr("stroke-dasharray", "4,4");
    // Caption in the middle: the rank of the extra bar, how many months lie in between, or why the selected month has no bar
    const caption = svg.append("text")
        .attr("x", -margin.left + 8).attr("dy", "0.35em")
        .attr("font-size", "11px").attr("font-style", "italic").attr("fill", "#475569");
    const rowLayer = svg.append("g");
    const emptyText = svg.append("text")
        .attr("x", width / 2).attr("y", height / 2)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b").attr("font-size", "13px")
        .text("No months match the filters. Check at least one city.");


    // Drawing
    // Everything is drawn from state, temperatureSelection and the filters, every time anything changes.

    function render(animate = false) {
        tooltip.hide();
        const metric = METRICS[state.metric];
        const value = metric.value;
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        const ranked = rankedMonths();
        const selectedKey = temperatureSelection.key;
        const selected = selectedKey === null ? null : ranked.find(entry => entry.key === selectedKey) ?? null;

        // The 5 highest and the 5 lowest months, plus the selected month in the extra slot when it lies in between
        // With 10 months or fewer every month is shown one below the other, without gaps, because nothing lies in between.
        const bottomStart = Math.max(END_COUNT, ranked.length - END_COUNT);  // index of the first of the lowest months
        const visible = ranked.length <= 2 * END_COUNT
            ? ranked.map((entry, index) => ({ ...entry, slot: index }))
            : [
                ...ranked.slice(0, END_COUNT).map((entry, index) => ({ ...entry, slot: index })),
                ...ranked.slice(bottomStart).map((entry, index) => ({ ...entry, slot: BOTTOM_FIRST_SLOT + index }))
            ];
        const between = bottomStart - END_COUNT;  // number of months that are not shown
        const extra = selected !== null && selected.rank > END_COUNT && selected.rank <= bottomStart;
        if (extra) visible.push({ ...selected, slot: EXTRA_SLOT });

        // Controls
        d3.selectAll("#temperatureRankingMetric button")
            .classed("active", name => name === state.metric)
            .attr("aria-pressed", name => name === state.metric);

        // Title and x-axis
        title.text(`${metric.title} · ${temperaturePeriodLabel()} · ${ranked.length} months`);
        axisTitle.text(metric.axis);
        xScale.domain([0, xMax[state.metric]]).nice();
        move(xAxis).call(d3.axisBottom(xScale).ticks(8));
        const grid = gridLayer.selectAll("line")
            .data(xScale.ticks(8), tick => tick)
            .join(enter => enter.append("line")
                .attr("y1", 0).attr("y2", height)
                .attr("x1", tick => xScale(tick)).attr("x2", tick => xScale(tick))
                .attr("stroke", "#e2e8f0").attr("stroke-dasharray", "4,4"));
        move(grid).attr("x1", tick => xScale(tick)).attr("x2", tick => xScale(tick));

        // Gaps and caption
        gapLines.attr("display", between > 0 ? null : "none");
        caption.text(captionText(selectedKey, selected, extra, ranked.length, between))
            .attr("y", slotMiddle(extra ? UPPER_GAP_SLOT : EXTRA_SLOT));
        emptyText.attr("display", ranked.length ? "none" : null);

        // Rows, joined by the month key so a row follows its month when the order changes
        const rows = rowLayer.selectAll(".temp-rank-row")
            .data(visible, entry => entry.key)
            .join(
                enter => {
                    const row = enter.append("g")
                        .attr("class", "temp-rank-row")
                        .attr("transform", entry => `translate(0,${yScale(entry.slot)})`)
                        .attr("tabindex", 0)
                        .attr("role", "button")
                        .style("opacity", animate ? 0 : 1);
                    // The whole row reacts to the mouse, so the name and the value can be clicked too
                    row.append("rect").attr("class", "temp-rank-hit")
                        .attr("x", -margin.left).attr("width", margin.left + width + margin.right)
                        .attr("y", -(yScale.step() - yScale.bandwidth()) / 2).attr("height", yScale.step())
                        .attr("fill", "transparent");
                    row.append("text").attr("class", "temp-rank-rank")
                        .attr("x", -margin.left + 8).attr("y", yScale.bandwidth() / 2).attr("dy", "0.35em")
                        .attr("font-size", "11px").attr("fill", "#94a3b8");
                    row.append("text").attr("class", "temp-rank-label")
                        .attr("x", -10).attr("y", yScale.bandwidth() / 2).attr("dy", "0.35em")
                        .attr("text-anchor", "end")
                        .attr("font-size", "12px").attr("fill", "#334155");
                    row.append("rect").attr("class", "temp-rank-bar")
                        .attr("height", yScale.bandwidth()).attr("rx", 2)
                        .attr("width", 0)
                        .attr("fill", entry => color(entry.city));
                    row.append("text").attr("class", "temp-rank-value")
                        .attr("y", yScale.bandwidth() / 2).attr("dy", "0.35em")
                        .attr("x", 6)
                        .attr("font-size", "11px").attr("fill", "#475569");
                    return row;
                },
                update => update,
                exit => exit.transition().duration(animate ? TEMP_DURATION / 2 : 0).style("opacity", 0).remove()
            );

        rows.classed("selected", entry => entry.key === selectedKey)
            .attr("aria-label", entry => `${entry.city}, ${monthYear(entry.year, entry.month)}, ` +
                `${formatNumber(value(entry))}°C, rank ${entry.rank} of ${ranked.length}. Open its days.`)
            .on("mouseover", (event, entry) => tooltip.show(event,
                `<strong>${entry.city}</strong> · ${d3.timeFormat("%B %Y")(new Date(entry.year, entry.month, 1))}<br/>` +
                `Daily range: ${formatNumber(entry.range)}°C (avg. min–max ${formatNumber(entry.min)}–${formatNumber(entry.max)}°C)<br/>` +
                `Mean: ${formatNumber(entry.mean)}°C · ${entry.days} days<br/>` +
                `Rank ${entry.rank} of ${ranked.length}<br/>` +
                `<em>${entry.key === selectedKey ? "Click again to clear the selection"
                    : "Click to select it: its days open in “Temperature Through the Year” and show as dots in the boxplot"}</em>`))
            .on("mouseout", tooltip.hide)
            .on("click", (event, entry) => selectTemperatureMonth(entry.key))
            .on("keydown", (event, entry) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                selectTemperatureMonth(entry.key);
            });

        // Bars and labels take the data of their row (select passes it on to the child)
        rows.select(".temp-rank-rank").text(entry => `#${entry.rank}`);
        rows.select(".temp-rank-label").text(entry => `${shortCity(entry.city)} · ${monthYear(entry.year, entry.month)}`);
        rows.select(".temp-rank-bar").attr("fill", entry => color(entry.city));
        move(rows).attr("transform", entry => `translate(0,${yScale(entry.slot)})`).style("opacity", 1);
        move(rows.select(".temp-rank-bar")).attr("width", entry => xScale(value(entry)));
        rows.select(".temp-rank-value").text(entry => `${formatNumber(value(entry))}°C`);
        move(rows.select(".temp-rank-value")).attr("x", entry => xScale(value(entry)) + 6);

        // The selected row is drawn on top, so its outline is not covered by its neighbours
        rows.filter(".selected").raise();
    }

    // Caption in the middle: the rank of the extra bar, why the selected month has no bar,
    // or how many months lie between the highest and the lowest
    function captionText(selectedKey, selected, extra, rankedCount, between) {
        if (extra) return `Selected, rank ${selected.rank} of ${rankedCount}`;
        if (selectedKey !== null && selected === null) {
            const { city, year, month } = parseTemperatureMonthKey(selectedKey);
            return `${shortCity(city)} · ${monthYear(year, month)} is selected but outside the current filters, so it has no bar`;
        }
        if (between > 0) return `${between} more month${between === 1 ? "" : "s"} in between`;
        return "";
    }


    // Reactions
    document.addEventListener("temperatureFiltersChanged", () => render(true));
    document.addEventListener("temperatureSelectionChanged", () => render(true));
    document.querySelectorAll("#cityFilters input").forEach(checkbox => {
        checkbox.addEventListener("change", () => render(true));
    });

    render();
}
