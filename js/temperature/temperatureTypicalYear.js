// Temperature section
// Chart "Temperature Through the Year" with three levels
//   1. Overview, with two x-axes chosen with the buttons above the chart:
//        months of the year   the monthly mean temperature of every city
//        year by year         the mean temperature or daily range of every city in every year
//   2. One month in every year
//   3. One month of one year, day by day
// Optional sunshine strips below the chart, one per city.
// Interaction
//   - clicking a point goes one level down, the path above the chart goes back up
//   - the day view is the selected month of all temperature charts; its arrows switch month,
//     and ▲/▼ next to the average compares it with the month shown before
//   - hovering a day also shows it in the boxplot, clicking a day pins it as a reference for the other days

function drawTemperatureTypicalYear() {
    const color = cityColorScale();
    const tooltip = createTooltip();
    const formatNumber = value => value.toFixed(1);

    // Averages of every city and calendar month for a list of days
    const monthlyValues = days => summarizeGroups(days, row => row.city, row => row.date.getMonth(), (rows, city, month) => {
        const max = average(rows, row => row.tempMax);
        const min = average(rows, row => row.tempMin);
        return {
            city, month, max, min,
            mean: average(rows, row => row.tempMean),
            humidity: average(rows, row => row.humidity),
            sunshine: average(rows, row => row.sunshineHours),
            range: max - min
        };
    });

    // 2015–2025 averages of every city and month (all days of every year), used as reference in the drill-down
    const allYearAverages = monthlyValues(rawParsedWeather);
    const allYearMean = (city, month) => allYearAverages.find(entry => entry.city === city && entry.month === month).mean;

    // Monthly values of every single year, used to fix the axes so they do not move when filtering
    const monthsOfEveryYear = Array.from(d3.group(rawParsedWeather, row => row.date.getFullYear()).values())
        .flatMap(monthlyValues);

    // Averages of every city and single month (for example March 2016) for a list of days
    // key counts months (year * 12 + month), so the months of all years lie on one time axis.
    const valuesOfEveryMonth = days => summarizeGroups(days, row => row.city, row => row.yearMonth, (rows, city) => {
        const year = rows[0].date.getFullYear();
        const month = rows[0].date.getMonth();
        const max = average(rows, row => row.tempMax);
        const min = average(rows, row => row.tempMin);
        return {
            city, year, month, max, min,
            key: year * 12 + month,
            mean: average(rows, row => row.tempMean),
            humidity: average(rows, row => row.humidity),
            sunshine: average(rows, row => row.sunshineHours),
            range: max - min
        };
    });
    const everyMonthValues = valuesOfEveryMonth(rawParsedWeather);

    // Shared year and season filter
    const filters = temperatureFilters;
    initTemperatureFilters();

    // Chart container, its size and the navigation path above it
    const chartId = "#temperature-fingerprint-chart";
    const chartWidth = TEMP_CHART_WIDTH;
    const chartHeight = 410;
    const pathNav = d3.select("#temperatureFingerprintPath");

    // What the chart shows
    //   { level: "months" }                     the overview
    //   { level: "month", city, month }         that month in every year
    //   { level: "days", city, month, year }    that month in that year, day by day
    // city is the highlighted city. The day view has its own year: opening or browsing it never changes the
    // year filter, so it does not change what the other charts show.
    let view = { level: "months" };

    // Month shown in the day view and the month shown before it, for the ▲/▼ next to the average
    // Both are { month, year }, and both are forgotten when the day view is left.
    let daysShown = null;
    let shownLevelKey = null;
    let daysReference = null;

    // X-axis of the overview: "months" (months of the year) or "years" (year by year),
    // and the value shown year by year: "mean" (mean temperature) or "range" (average daily max − min)
    let overviewMode = "months";
    let yearMetric = "mean";
    const YEAR_METRICS = {
        mean: { title: "Mean temperature", axis: "Mean temperature (°C)", tooltip: "Mean" },
        range: { title: "Average daily range (max − min)", axis: "Daily range (°C)", tooltip: "Daily range" }
    };

    // The buttons switch the overview, also from a drill-down level
    const modeButtons = d3.selectAll("#temperatureOverviewMode button")
        .on("click", function() {
            overviewMode = this.dataset.mode;
            view = { level: "months" };
            renderFingerprint();
        });
    const metricGroup = d3.select("#temperatureYearMetric");
    const metricButtons = metricGroup.selectAll("button")
        .on("click", function() {
            yearMetric = this.dataset.metric;
            renderFingerprint(true);
        });
    const hint = d3.select("#temperatureFingerprintHint");

    // Active buttons, the metric buttons only on the year by year overview, and the hint for the shown chart
    function updateControls() {
        modeButtons.classed("active", function() { return this.dataset.mode === overviewMode; })
            .attr("aria-pressed", function() { return this.dataset.mode === overviewMode; });
        metricGroup.style("display", overviewMode === "years" && view.level === "months" ? null : "none");
        metricButtons.classed("active", function() { return this.dataset.metric === yearMetric; })
            .attr("aria-pressed", function() { return this.dataset.metric === yearMetric; });
        const hints = {
            years: "Hover a year to compare the cities; click a point to see the 12 months of that year (sets the year filter). The grey column is the selected year.",
            months: "Click a point to drill down.",
            month: "Click a point of the highlighted city to see its days, or another city to highlight it.",
            days: "Click a day to pin it (also in the boxplot); use the arrows to switch month."
        };
        hint.text(hints[view.level === "months" && overviewMode === "years" ? "years" : view.level]);
    }


    // Hover guide
    // A dashed vertical line at the position closest to the mouse, with the temperature of every checked city
    // written above the chart, on its own line below the chart title. The sunshine strips below show the same position.
    // In the day view a pinned day also has a solid line, and the hovered day is compared with it.
    // xScale.invert turns the mouse position into a data value and the bisector finds the closest position.
    // addHoverGuide is called when a chart is built and returns setGuide(xScale, positions),
    // which the chart calls every time it is drawn.
    // positions: list of { key, label, values, day } sorted by key, values: list of { city, temp, sunshine },
    // day: the dayStr of the position (day view only)
    let setGuide;
    // Shows a hovered day of the day view (dayStr, or null for none) together with the pinned day,
    // used when a dot of the boxplot is hovered. Set by addHoverGuide, so it always belongs to the chart that is shown.
    let showGuideDay = () => {};
    function addHoverGuide(svg, width, height) {
        let xScale = null;
        let positions = [];
        const bisectKey = d3.bisector(position => position.key).center;
        const shortName = { "Hanoi": "Hanoi", "Da Nang": "Da Nang", "Ho Chi Minh City": "HCMC" };

        svg.insert("rect", ":first-child")  // catches the mouse in the gaps between the marks
            .attr("width", width).attr("height", height)
            .attr("fill", "transparent");
        // Pinned day (day view only): a solid dark line with its date on top, it stays while other days are hovered
        const pinLine = svg.append("line")
            .attr("y1", 0).attr("y2", height)
            .attr("stroke", "#334155")
            .attr("stroke-width", 1.5)
            .attr("display", "none")
            .style("pointer-events", "none");
        const pinLabel = svg.append("text")
            .attr("y", -2)
            .attr("text-anchor", "middle")
            .attr("font-size", "10px").attr("font-weight", 600).attr("fill", "#334155")
            .style("pointer-events", "none");
        // Hovered position: a dashed line that follows the mouse
        const guideLine = svg.append("line")
            .attr("y1", 0).attr("y2", height)
            .attr("stroke", "#64748b")
            .attr("stroke-dasharray", "4,4")
            .attr("display", "none")
            .style("pointer-events", "none");
        const readout = svg.append("text")
            .attr("x", width).attr("y", -12)
            .attr("text-anchor", "end")
            .attr("font-size", "11px").attr("fill", "#475569");

        // Position of the pinned day, or undefined (other levels have no days)
        const pinnedPosition = () => temperatureSelection.day === null ? undefined
            : positions.find(entry => entry.day === temperatureSelection.day);
        let hovered = null;

        // Draws the pinned and the hovered position
        // The readout shows the hovered position, compared with the pinned day ("20 Mar vs pinned 13 Mar — Hanoi: 21.3°C (+1.1°C)"),
        // or the pinned day alone when nothing else is hovered. The dots of both days are drawn bigger.
        function update() {
            const checked = checkedCities();
            const pinned = pinnedPosition();
            const valueText = (position, reference) => position.values
                .filter(value => checked.includes(value.city))
                .map(value => {
                    const other = reference?.values.find(entry => entry.city === value.city);
                    const difference = other ? value.temp - other.temp : null;
                    return `${shortName[value.city]}: ${formatNumber(value.temp)}°C` + (difference === null ? ""
                        : ` (${difference >= 0 ? "+" : "−"}${formatNumber(Math.abs(difference))}°C)`);
                }).join(" · ");

            pinLine.attr("display", pinned ? null : "none");
            pinLabel.text(pinned ? `pinned ${pinned.label}` : "");
            if (pinned) {
                pinLine.attr("x1", xScale(pinned.key)).attr("x2", xScale(pinned.key));
                pinLabel.attr("x", xScale(pinned.key));
            }

            const comparing = hovered && pinned && hovered !== pinned;
            guideLine.attr("display", hovered && hovered !== pinned ? null : "none");
            if (hovered) guideLine.attr("x1", xScale(hovered.key)).attr("x2", xScale(hovered.key));
            const shown = hovered ?? pinned ?? null;
            sunshineGuide(shown ? xScale(shown.key) : null, shown ? shown.values : null);
            readout.text(!shown ? ""
                : comparing ? `${hovered.label} vs pinned ${pinned.label} — ${valueText(hovered, pinned)}`
                : `${shown === pinned ? "Pinned " : ""}${shown.label} — ${valueText(shown, null)}`);
            svg.selectAll(".temp-fp-day-line circle")
                .attr("r", row => row.dayStr === hovered?.day || row.dayStr === pinned?.day ? 5 : 3)
                .classed("temp-fp-day-pinned", row => row.dayStr === pinned?.day);
        }
        // The mouse is on a position / has left the chart
        function show(position) {
            hovered = position;
            update();
        }
        function hide() {
            hovered = null;
            update();
        }

        // The position closest to the mouse
        const positionAt = event => {
            const [mouseX] = d3.pointer(event, svg.node());
            return positions[bisectKey(positions, xScale.invert(Math.max(0, Math.min(width, mouseX))))];
        };

        // In the day view the hovered day is also shown in the boxplot (positions there have a day).
        // Clicking pins or unpins a day.
        svg.on("mousemove", event => {
            if (!positions.length) return;
            const position = positionAt(event);
            show(position);
            if (position.day) hoverTemperatureDay(position.day, "fingerprint");
        }).on("mouseleave", () => {
            hide();
            if (positions[0]?.day) hoverTemperatureDay(null, "fingerprint");
        }).on("click", event => {
            if (!positions[0]?.day) return;
            togglePinnedTemperatureDay(positionAt(event).day, "fingerprint");
        });

        // Shows a hovered day (dayStr or null) and the pinned day, used when the boxplot sends a day
        showGuideDay = day => {
            hovered = day === null ? null : positions.find(entry => entry.day === day) ?? null;
            update();
        };

        return (newXScale, newPositions) => {
            xScale = newXScale;
            positions = newPositions;
        };
    }


    // Sunshine strips below the chart
    // Opened with the "☀ Sunshine" button (closed by default).
    // One strip per checked city with its sunshine hours, on the same x-axis as the chart above.
    // Each strip has its own y-axis starting at 0.
    const sunshineId = "#temperature-fingerprint-sunshine";
    const sunshineButton = d3.select("#temperatureSunshineToggle");
    const stripHeight = 80;
    const stripStep = 100;  // one strip plus the gap with the city name
    // Top of the sunshine axis, for monthly averages and for single days
    const sunshineMax = {
        monthly: d3.max(monthsOfEveryYear, entry => entry.sunshine),
        daily: d3.max(rawParsedWeather, row => row.sunshineHours)
    };

    // The button opens and closes the strips (the animation is done in dashboard.css)
    sunshineButton.on("click", () => {
        const open = !d3.select(sunshineId).classed("open");
        d3.select(sunshineId).classed("open", open);
        sunshineButton.classed("active", open).attr("aria-pressed", open);
    });

    // Draws the sunshine bars of the current level
    // level: name of the level, margin and xScale: those of the chart above,
    // items: list of { city, key, label, sunshine }, maxSunshine: top of the axis,
    // unit: text after the value in the tooltip, animate: move the bars instead of drawing them new
    function drawSunshine(level, margin, xScale, items, maxSunshine, unit, animate) {
        const cities = checkedCities();
        const width = chartWidth - margin.left - margin.right;

        // Same level and same cities: update the strips, otherwise build them new
        const structure = `${level}|${cities.join(",")}`;
        let svg = d3.select(sunshineId).select("svg > g");
        animate = animate && !svg.empty() && svg.attr("data-structure") === structure;
        if (!animate) svg = buildSunshine(cities, margin, width).attr("data-structure", structure);
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        // Bar width from the distance between two positions
        const keys = Array.from(new Set(items.map(item => item.key))).sort(d3.ascending);
        const barWidth = Math.max(1, (keys.length > 1 ? xScale(keys[1]) - xScale(keys[0]) : width) * 0.6);
        const yScale = d3.scaleLinear().domain([0, maxSunshine]).nice().range([stripHeight, 0]);

        const strips = svg.selectAll(".temp-sun-strip");
        move(strips.select(".temp-sun-axis")).call(d3.axisLeft(yScale).ticks(3));
        const bars = strips.select(".temp-sun-bars").selectAll("rect")
            .data(city => items.filter(item => item.city === city), item => item.key)
            .join(enter => enter.append("rect")
                .attr("x", item => xScale(item.key) - barWidth / 2).attr("width", barWidth)
                .attr("y", stripHeight).attr("height", 0)
                .attr("fill", item => color(item.city))
                .attr("fill-opacity", 0.6))
            .on("mouseover", (event, item) => tooltip.show(event,
                `<strong>${item.city}</strong> · ${item.label}<br/>Sunshine: ${formatNumber(item.sunshine)} ${unit}`))
            .on("mouseout", tooltip.hide);
        move(bars)
            .attr("x", item => xScale(item.key) - barWidth / 2).attr("width", barWidth)
            .attr("y", item => yScale(item.sunshine)).attr("height", item => stripHeight - yScale(item.sunshine));
    }

    // Builds the parts of the strips that only change with the level or the checked cities
    function buildSunshine(cities, margin, width) {
        const height = cities.length * stripStep;
        const { svg } = createSvg(sunshineId, height + 10, { top: 20, right: margin.right, bottom: 0, left: margin.left }, chartWidth);
        addAxisLabel(svg, "Sunshine (h)", -(height - 20) / 2, -45, true);
        svg.append("clipPath").attr("id", "temperature-sun-clip")
            .append("rect").attr("x", -8).attr("width", width + 16).attr("height", stripHeight);  // room for the edge bars

        const strips = svg.selectAll(".temp-sun-strip")
            .data(cities).join("g")
            .attr("class", "temp-sun-strip")
            .attr("transform", (city, index) => `translate(0,${index * stripStep})`);
        // City name above the strip
        strips.append("text")
            .attr("y", -6)
            .attr("font-size", "11px").attr("font-weight", 600)
            .attr("fill", city => color(city))
            .text(city => city);
        // Base line, axis and bars
        strips.append("line")
            .attr("x2", width).attr("y1", stripHeight).attr("y2", stripHeight)
            .attr("stroke", "#cbd5e1");
        strips.append("g").attr("class", "axis temp-sun-axis");
        strips.append("g").attr("class", "temp-sun-bars").attr("clip-path", "url(#temperature-sun-clip)");
        // Value at the hover guide, right of the strip
        strips.append("text").attr("class", "temp-sun-value")
            .attr("x", width + 6).attr("y", stripHeight / 2).attr("dy", "0.35em")
            .attr("font-size", "11px").attr("fill", city => color(city));
        // Continuation of the hover guide through all strips
        svg.append("line").attr("class", "temp-sun-guide")
            .attr("y1", -20).attr("y2", height - stripStep + stripHeight)
            .attr("stroke", "#64748b")
            .attr("stroke-dasharray", "4,4")
            .attr("display", "none")
            .style("pointer-events", "none");
        return svg;
    }

    // Shows the hover guide in the strips
    // guideX: position of the line, values: list of { city, sunshine }, null hides the guide
    function sunshineGuide(guideX, values) {
        const svg = d3.select(sunshineId).select("svg > g");
        if (svg.empty()) return;
        svg.select(".temp-sun-guide").attr("x1", guideX).attr("x2", guideX).attr("display", values ? null : "none");
        svg.selectAll(".temp-sun-strip").select(".temp-sun-value").text(city => {
            const value = values?.find(entry => entry.city === city);
            return value ? `${formatNumber(value.sunshine)} h` : "";
        });
    }


    // Drawing and navigation

    // Draws the current level, the navigation path and hides unchecked cities
    // animate: move the day view to the new year or month instead of drawing it new
    function renderFingerprint(animate = false) {
        tooltip.hide();
        if (view.level !== "days") daysShown = daysReference = null;
        if (view.level === "months") {
            if (overviewMode === "years") drawYears(animate);
            else drawOverview();
        }
        else if (view.level === "month") drawMonth(view.city, view.month);
        else drawDays(view.city, view.month, animate);

        drawPath();
        updateControls();
        applyTemperatureCityFilter();
        
        const levelKey = `${view.level}|${overviewMode}|${filters.year === null}|` +
            (view.level === "months" ? "" : view.city);
        if (view.level === "month" || levelKey !== shownLevelKey) {
            dashEnter(document.querySelector(`${chartId} svg`));
            dashEnter(document.querySelector(`${sunshineId} svg`));
        }
        shownLevelKey = levelKey;

        // The month open day by day is the selected month of every temperature chart,
        // the month shown in every year is the focused month
        if (view.level === "days") selectTemperatureMonth(temperatureMonthKey(view.city, view.year, view.month));
        else if (view.level === "month") focusTemperatureMonth(temperatureFocusKey(view.city, view.month));
        // The pinned day of this month stays shown, another month has none (selectTemperatureMonth unpins it)
        if (view.level === "days") showGuideDay(null);
    }

    // Whether a month of a city is the selected month (see temperatureSelection in temperatureShared.js)
    const isSelectedMonth = (city, year, month) => temperatureMonthKey(city, year, month) === temperatureSelection.key;

    // Navigation path above the chart, for example "All years › February (every year) › February 2022"
    // (its first step is "Year by year" when the overview shows the years)
    // Every step except the current one can be clicked to go back to it.
    // In the day view it also has buttons for the previous and next month.
    function drawPath() {
        const yearStep = filters.year !== null ? String(filters.year)
            : filters.span ? `${filters.span[0]}–${filters.span[1]}` : "All years";
        const steps = [{ label: overviewMode === "years" ? "Year by year" : yearStep, target: { level: "months" } }];
        if (view.level !== "months") {
            const monthName = d3.timeFormat("%B")(new Date(2000, view.month, 1));
            steps.push({ label: `${monthName} (every year)`, target: { level: "month", city: view.city, month: view.month } });
            if (view.level === "days") steps.push({ label: `${monthName} ${view.year}` });
        }

        // On the overview the path would only repeat the chart title, so it is hidden but keeps its space
        pathNav.style("visibility", view.level === "months" ? "hidden" : null);
        pathNav.selectAll("*").remove();
        steps.forEach((step, index) => {
            if (index > 0) pathNav.append("span").attr("class", "dash-crumb-sep").text("›");
            const isCurrent = index === steps.length - 1;
            pathNav.append(isCurrent ? "span" : "button")
                .attr("class", isCurrent ? "dash-crumb-current" : "dash-back-btn")
                .text(step.label)
                .on("click", isCurrent ? null : () => {
                    view = step.target;
                    renderFingerprint();
                });
        });

        // Previous and next month buttons (disabled at the edge)
        if (view.level === "days") {
            [-1, 1].forEach(direction => {
                const target = neighbourMonth(direction);
                const monthName = target && d3.timeFormat("%B")(new Date(2000, target.month, 1));
                pathNav.append("button")
                    .attr("class", direction < 0 ? "dash-back-btn dash-back-btn--sm dash-crumb-arrow-first" : "dash-back-btn dash-back-btn--sm")
                    .attr("type", "button")
                    .property("disabled", target === null)
                    .text(direction < 0 ? `‹ ${monthName ?? "Previous"}` : `${monthName ?? "Next"} ›`)
                    .on("click", () => showMonthDays(target));
            });

            // Small badge when an arrow is disabled because the season or year filter ends there
            const limit = [-1, 1].map(stepLimit).find(reason => reason !== null);
            if (limit) pathNav.append("span").attr("class", "dash-crumb-badge").text(`Limited by ${limit} filter`);
        }
    }

    // First and last year of the data
    const dataYears = d3.extent(rawParsedWeather, row => row.date.getFullYear());

    // Why the day view cannot step past the end of its year in a direction: "season", "year" or null
    // With a season only its months are used, with a selected year the arrows stay inside it.
    function stepLimit(direction) {
        const months = filters.quarter.months;
        const monthIndex = months.indexOf(view.month) + direction;
        if (monthIndex >= 0 && monthIndex < months.length) return null;
        if (months.length < 12) return "season";
        if (filters.year !== null) return "year";
        return null;
    }

    // The month before (direction -1) or after (direction +1) the open day view, or null at the edge
    // With "All months" and "All years" December continues with January of the next year.
    function neighbourMonth(direction) {
        const months = filters.quarter.months;
        const monthIndex = months.indexOf(view.month) + direction;
        if (monthIndex >= 0 && monthIndex < months.length) return { month: months[monthIndex], year: view.year };
        if (stepLimit(direction)) return null;
        const year = view.year + direction;
        if (year < dataYears[0] || year > dataYears[1]) return null;
        return { month: direction > 0 ? 0 : 11, year };
    }

    // Opens the day view of another month for the same city (the year filter stays as it is)
    function showMonthDays({ month, year }) {
        view = { ...view, month, year };
        renderFingerprint(true);
    }


    // Level 1: overview
    // One line per city with the monthly mean temperature.
    // Two modes:
    //   average    no year selected, the 12 calendar months of the 2015–2025 average (or of a year span)
    //   timeline   a year is selected, every month of every year on one time axis, of which a 12-month window is visible
    // In the timeline the year slider only moves the visible window, so new months slide in and old ones slide out.
    // A new year, window or season updates the chart with a transition, so the lines can be followed.
    function drawOverview() {
        const margin = { top: 46, right: 70, bottom: 40, left: 60 };
        const width = chartWidth - margin.left - margin.right;
        const height = chartHeight - margin.top - margin.bottom;
        const mode = filters.year === null ? "average" : "timeline";

        // Update the existing overview in the same mode, otherwise build it new
        let svg = d3.select(chartId).select(".temp-fp-overview");
        const animate = !svg.empty() && svg.attr("data-mode") === mode;
        if (!animate) svg = buildOverview(margin, width, height).attr("data-mode", mode);
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        // Values with a key for the x-axis
        // In the average mode the key is the calendar month, in the timeline it counts months (year * 12 + month).
        let values;
        let visibleKeys;
        if (mode === "average") {
            const useAllYearAverages = !filters.span && !temperatureHasCondition();
            values = (useAllYearAverages ? allYearAverages : monthlyValues(temperatureRows()))
                .map(entry => ({ ...entry, key: entry.month }));
            visibleKeys = filters.quarter.months;
        } else {
            values = temperatureHasCondition()
                ? valuesOfEveryMonth(rawParsedWeather.filter(temperatureInCondition))
                : everyMonthValues;
            visibleKeys = filters.quarter.months.map(month => filters.year * 12 + month);
        }
        const firstVisible = visibleKeys[0];
        const lastVisible = visibleKeys[visibleKeys.length - 1];

        // All months are drawn and the visible keys set the domain, so a new window or season slides instead of jumping
        const xScale = d3.scaleLinear().domain([firstVisible - 0.5, lastVisible + 0.5]).range([0, width]);
        // The y-axis covers the months of every single year, so it stays still when filtering
        const yScale = d3.scaleLinear()
            .domain([Math.floor(d3.min(monthsOfEveryYear, entry => entry.mean)) - 1,
                     Math.ceil(d3.max(monthsOfEveryYear, entry => entry.mean)) + 1])
            .range([height, 0]);

        // Text for a key, with the year in the timeline (for example "Mar 2016")
        const keyLabel = key => mode === "average" ? MONTH_LABELS[key] : `${MONTH_LABELS[key % 12]} ${Math.floor(key / 12)}`;
        // Axis label for a key, the year is added to January and to the first visible month
        const tickLabel = key => mode === "average" || (key % 12 !== 0 && key !== firstVisible)
            ? MONTH_LABELS[key % 12]
            : `${MONTH_LABELS[key % 12]} '${String(Math.floor(key / 12)).slice(2)}`;

        // Grid and axes
        const gridLines = svg.select(".temp-fp-grid").selectAll("line")
            .data(yScale.ticks(6), tick => tick)
            .join(enter => enter.append("line")
                .attr("x1", 0).attr("x2", width)
                .attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick))
                .attr("stroke", "#e2e8f0")
                .attr("stroke-dasharray", "4,4"));
        move(gridLines).attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick));
        move(svg.select(".temp-fp-y-axis")).call(d3.axisLeft(yScale).ticks(6));  // same ticks as the grid
        svg.select(".temp-fp-title")
            .text(mode === "average" ? temperatureYearLabel() : `Year ${filters.year}`);
        move(svg.select(".temp-fp-x-axis"))
            .call(d3.axisBottom(xScale).tickValues(visibleKeys).tickFormat(tickLabel));

        // One group per city with its line and dots
        const cityGroups = svg.select(".temp-fp-lines").selectAll(".temp-city")
            .data(Array.from(d3.group(values, entry => entry.city)), ([city]) => city)
            .join(enter => {
                const group = enter.append("g")
                    .attr("class", "temp-city")
                    .attr("data-city", ([city]) => city);
                group.append("path")
                    .attr("class", "temp-fp-mean-line")
                    .attr("fill", "none")
                    .attr("stroke", ([city]) => color(city))
                    .attr("stroke-width", 2)
                    .style("pointer-events", "none");
                return group;
            });
        const lineGenerator = d3.line().x(entry => xScale(entry.key)).y(entry => yScale(entry.mean));
        move(cityGroups.select(".temp-fp-mean-line").datum(([, entries]) => entries.slice().sort((first, second) => first.key - second.key)))
            .attr("d", lineGenerator);

        // The dots show details on hover and open the drill-down on click
        const dots = cityGroups.selectAll("circle")
            .data(([, entries]) => entries, entry => entry.key)
            .join(enter => enter.append("circle")
                .attr("r", 4)
                .attr("fill", entry => color(entry.city))
                .attr("cx", entry => xScale(entry.key))
                .attr("cy", entry => yScale(entry.mean))
                .style("cursor", "pointer"))
            .on("mouseover", function(event, entry) {
                d3.select(this).attr("r", 6);
                tooltip.show(event, `<strong>${entry.city}</strong> · ${keyLabel(entry.key)}<br/>` +
                    `Mean: ${formatNumber(entry.mean)}°C<br/>Avg. min–max: ${formatNumber(entry.min)}–${formatNumber(entry.max)}°C<br/>` +
                    `Daily range: ${formatNumber(entry.range)}°C<br/>` +
                    `Humidity: ${Math.round(entry.humidity)}% · Sunshine: ${formatNumber(entry.sunshine)} h/day<br/>` +
                    `<em>${mode === "average" ? "Click to see this month in every year" : "Click to see its days"}</em>`);
            })
            .on("mouseout", function() {
                d3.select(this).attr("r", 4);
                tooltip.hide();
            })
            .on("click", (event, entry) => {
                // In the average mode a month opens that month in every year
                if (mode === "average") {
                    view = { level: "month", city: entry.city, month: entry.month };
                renderFingerprint();
                    return;
                }
                // In the timeline a month opens its days
                view = { level: "days", city: entry.city, month: entry.month, year: entry.year };
                renderFingerprint();
            });
        move(dots).attr("cx", entry => xScale(entry.key)).attr("cy", entry => yScale(entry.mean));
        // The selected month has an outline (only the timeline has single months)
        dots.classed("temp-selected", entry => mode === "timeline" && isSelectedMonth(entry.city, entry.year, entry.month));

        // City names right of the chart, at the height where each line leaves the chart
        // Names that would overlap are pushed apart.
        const meanOf = (city, key) => values.find(entry => entry.city === city && entry.key === key)?.mean;
        const labelPositions = TEMP_CITIES
            .map(city => {
                const nextMean = meanOf(city, lastVisible + 1);  // the line continues half a month towards the next month
                const edgeMean = nextMean === undefined ? meanOf(city, lastVisible) : (meanOf(city, lastVisible) + nextMean) / 2;
                return { city, y: yScale(edgeMean) };
            })
            .sort((first, second) => first.y - second.y);
        labelPositions.forEach((label, index) => {
            if (index > 0) label.y = Math.max(label.y, labelPositions[index - 1].y + 13);
        });
        const cityLabels = svg.select(".temp-fp-labels").selectAll("text")
            .data(labelPositions, label => label.city)
            .join(enter => enter.append("text")
                .attr("class", "temp-city")
                .attr("data-city", label => label.city)
                .attr("x", width + 8)
                .attr("y", label => label.y)
                .attr("dy", "0.35em")
                .attr("font-size", "11px").attr("font-weight", 600)
                .attr("fill", label => color(label.city))
                .text(label => label.city === "Ho Chi Minh City" ? "HCMC" : label.city));
        move(cityLabels).attr("y", label => label.y);

        // Hover guide positions, one per visible month
        setGuide(xScale, visibleKeys.map(key => ({
            key,
            label: keyLabel(key),
            values: values.filter(entry => entry.key === key)
                .map(entry => ({ city: entry.city, temp: entry.mean, sunshine: entry.sunshine }))
        })));

        // Sunshine strips with the monthly sunshine
        const averagePeriod = mode === "average" ? ` (${temperatureYearLabel()})` : "";
        drawSunshine(`months-${mode}`, margin, xScale, values.map(entry => ({
            city: entry.city, key: entry.key, label: keyLabel(entry.key) + averagePeriod, sunshine: entry.sunshine
        })), sunshineMax.monthly, "h/day", animate);
    }

    // Builds the parts of the overview that do not change with the filters
    function buildOverview(margin, width, height) {
        const { svg } = createSvg(chartId, chartHeight, margin, chartWidth);
        svg.classed("temp-fp-overview", true);

        svg.append("text")
            .attr("class", "temp-fp-title")
            .attr("x", 0).attr("y", -28)
            .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569");
        svg.append("g").attr("class", "temp-fp-grid");
        svg.append("g").attr("class", "axis temp-fp-x-axis")
            .attr("transform", `translate(0,${height})`);
        svg.append("g").attr("class", "axis temp-fp-y-axis");
        addAxisLabel(svg, "Temperature (°C)", -height / 2, -45, true);

        // Months outside the selected season lie outside the chart and are cut off
        svg.append("clipPath").attr("id", "temperature-fp-clip")
            .append("rect").attr("y", -6).attr("width", width).attr("height", height + 12);
        svg.append("g").attr("class", "temp-fp-lines").attr("clip-path", "url(#temperature-fp-clip)");
        svg.append("g").attr("class", "temp-fp-labels");

        setGuide = addHoverGuide(svg, width, height);
        return svg;
    }


    // Level 1, year by year
    // One line per city with one value per year: the mean temperature or the average daily range
    // of the days in the selected season. With a year span from the global filters only its years are shown.
    // The grey column marks the year of the slider: the selected year, or with "All years" the year of
    // the selected month, so it always matches the slider handle.
    // A new metric, season or span updates the chart with a transition.
    function drawYears(animate = false) {
        const margin = { top: 46, right: 70, bottom: 40, left: 60 };
        const width = chartWidth - margin.left - margin.right;
        const height = chartHeight - margin.top - margin.bottom;
        const metric = YEAR_METRICS[yearMetric];
        const seasonMonths = filters.quarter.months;

        let svg = d3.select(chartId).select(".temp-fp-years");
        animate = animate && !svg.empty();
        if (svg.empty()) svg = buildYears(margin, width, height);
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        // Values of every city and year
        const sourceDays = (filters.year === null ? temperatureSpanRows() : rawParsedWeather)
            .filter(row => seasonMonths.includes(row.date.getMonth()) && temperatureInCondition(row));
        const values = summarizeGroups(sourceDays, row => row.city, row => row.date.getFullYear(), (rows, city, year) => {
            const max = average(rows, row => row.tempMax);
            const min = average(rows, row => row.tempMin);
            return {
                city, year, max, min,
                key: year,
                mean: average(rows, row => row.tempMean),
                sunshine: average(rows, row => row.sunshineHours),
                range: max - min
            };
        });
        values.forEach(entry => { entry.value = entry[yearMetric]; });
        const years = Array.from(new Set(values.map(entry => entry.year))).sort(d3.ascending);
        // Average of the shown years per city, the reference in the tooltip
        const cityAverage = d3.rollup(values, entries => d3.mean(entries, entry => entry.value), entry => entry.city);

        const xScale = d3.scaleLinear().domain([years[0] - 0.5, years[years.length - 1] + 0.5]).range([0, width]);
        // The y-axis fits the shown values, so differences of a few tenths of a degree are visible
        const yScale = d3.scaleLinear()
            .domain([Math.floor(d3.min(values, entry => entry.value) - 0.5), Math.ceil(d3.max(values, entry => entry.value) + 0.5)])
            .range([height, 0]);

        // Title, grid and axes
        const season = seasonMonths.length < 12 ? ` · ${filters.quarter.label}` : "";
        svg.select(".temp-fp-years-title").text(`Year by year · ${metric.title}${season}`);
        svg.select(".temp-fp-years-axis-label").text(metric.axis);
        const gridLines = svg.select(".temp-fp-years-grid").selectAll("line")
            .data(yScale.ticks(6), tick => tick)
            .join(enter => enter.append("line")
                .attr("x1", 0).attr("x2", width)
                .attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick))
                .attr("stroke", "#e2e8f0")
                .attr("stroke-dasharray", "4,4"));
        move(gridLines).attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick));
        move(svg.select(".temp-fp-years-x-axis")).call(d3.axisBottom(xScale).tickValues(years).tickFormat(d3.format("d")));
        move(svg.select(".temp-fp-years-y-axis")).call(d3.axisLeft(yScale).ticks(6));

        // Grey column at the year of the slider
        const selectedKey = temperatureSelection.key;
        const markedYear = filters.year ?? (selectedKey === null ? null : parseTemperatureMonthKey(selectedKey).year);
        const yearWidth = xScale(1) - xScale(0);
        svg.select(".temp-fp-years-marker")
            .attr("display", years.includes(markedYear) ? null : "none")
            .attr("x", xScale(markedYear ?? years[0]) - yearWidth / 2).attr("width", yearWidth);

        // One group per city with its line and dots
        const cityGroups = svg.select(".temp-fp-years-lines").selectAll(".temp-city")
            .data(Array.from(d3.group(values, entry => entry.city)), ([city]) => city)
            .join(enter => {
                const group = enter.append("g")
                    .attr("class", "temp-city")
                    .attr("data-city", ([city]) => city);
                group.append("path")
                    .attr("fill", "none")
                    .attr("stroke", ([city]) => color(city))
                    .attr("stroke-width", 2)
                    .style("pointer-events", "none");
                return group;
            });
        move(cityGroups.select("path").datum(([, entries]) => entries.slice().sort((first, second) => first.year - second.year)))
            .attr("d", d3.line().x(entry => xScale(entry.year)).y(entry => yScale(entry.value)));
        const dots = cityGroups.selectAll("circle")
            .data(([, entries]) => entries, entry => entry.year)
            .join(enter => enter.append("circle")
                .attr("r", 4)
                .attr("fill", entry => color(entry.city))
                .attr("cx", entry => xScale(entry.year))
                .attr("cy", entry => yScale(entry.value)))
            .on("mouseover", function(event, entry) {
                d3.select(this).attr("r", 6);
                const difference = entry.value - cityAverage.get(entry.city);
                tooltip.show(event, `<strong>${entry.city}</strong> · ${entry.year}${season}<br/>` +
                    `${metric.tooltip}: ${formatNumber(entry.value)}°C ` +
                    `(${difference >= 0 ? "+" : "−"}${formatNumber(Math.abs(difference))}°C vs. ${years[0]}–${years[years.length - 1]} average)<br/>` +
                    `Avg. min–max: ${formatNumber(entry.min)}–${formatNumber(entry.max)}°C<br/>` +
                    (yearMetric === "mean" ? `Daily range: ${formatNumber(entry.range)}°C<br/>` : `Mean: ${formatNumber(entry.mean)}°C<br/>`) +
                    `Sunshine: ${formatNumber(entry.sunshine)} h/day<br/>` +
                    `<em>Click to see the 12 months of ${entry.year} (sets the year filter)</em>`);
            })
            .on("mouseout", function() {
                d3.select(this).attr("r", 4);
                tooltip.hide();
            })
            // A year opens its 12 months. This is a filter action and the tooltip says so, like the year labels
            // under the slider: the other charts then show that year as well.
            .on("click", (event, entry) => {
                overviewMode = "months";
                if (filters.year === entry.year) {
                    view = { level: "months" };
                    renderFingerprint();
                } else setTemperatureFilters({ year: entry.year });
            });
        dots.style("cursor", "pointer");
        move(dots).attr("cx", entry => xScale(entry.year)).attr("cy", entry => yScale(entry.value));

        // City names right of the last year, pushed apart where they would overlap
        const lastYear = years[years.length - 1];
        const labelPositions = TEMP_CITIES
            .map(city => ({ city, y: yScale(values.find(entry => entry.city === city && entry.year === lastYear)?.value ?? 0) }))
            .sort((first, second) => first.y - second.y);
        labelPositions.forEach((label, index) => {
            if (index > 0) label.y = Math.max(label.y, labelPositions[index - 1].y + 13);
        });
        const cityLabels = svg.select(".temp-fp-years-labels").selectAll("text")
            .data(labelPositions, label => label.city)
            .join(enter => enter.append("text")
                .attr("class", "temp-city")
                .attr("data-city", label => label.city)
                .attr("x", width + 8)
                .attr("y", label => label.y)
                .attr("dy", "0.35em")
                .attr("font-size", "11px").attr("font-weight", 600)
                .attr("fill", label => color(label.city))
                .text(label => label.city === "Ho Chi Minh City" ? "HCMC" : label.city));
        move(cityLabels).attr("y", label => label.y);

        // Hover guide positions, one per year
        setGuide(xScale, years.map(year => ({
            key: year,
            label: String(year),
            values: values.filter(entry => entry.year === year)
                .map(entry => ({ city: entry.city, temp: entry.value, sunshine: entry.sunshine }))
        })));

        // Sunshine strips with the sunshine of every year
        drawSunshine("years", margin, xScale, values.map(entry => ({
            city: entry.city, key: entry.year, label: `${entry.year}${season}`, sunshine: entry.sunshine
        })), sunshineMax.monthly, "h/day", animate);
    }

    // Builds the parts of the year by year chart that do not change with the filters
    function buildYears(margin, width, height) {
        const { svg } = createSvg(chartId, chartHeight, margin, chartWidth);
        svg.classed("temp-fp-years", true);
        svg.append("text")
            .attr("class", "temp-fp-years-title")
            .attr("x", 0).attr("y", -28)
            .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569");
        svg.append("rect").attr("class", "temp-fp-years-marker")
            .attr("height", height)
            .attr("fill", "#e2e8f0")
            .style("pointer-events", "none");
        svg.append("g").attr("class", "temp-fp-years-grid");
        svg.append("g").attr("class", "axis temp-fp-years-x-axis")
            .attr("transform", `translate(0,${height})`);
        svg.append("g").attr("class", "axis temp-fp-years-y-axis");
        addAxisLabel(svg, "", -height / 2, -45, true);
        d3.select(svg.node().lastChild).classed("temp-fp-years-axis-label", true);  // its text follows the metric
        svg.append("g").attr("class", "temp-fp-years-lines");
        svg.append("g").attr("class", "temp-fp-years-labels");
        setGuide = addHoverGuide(svg, width, height);
        return svg;
    }


    // Level 2: one month in every year
    // One line per city with the mean of that month in every year.
    // The highlighted city has a band from its average daily minimum to maximum
    // and a dashed line for its 2015–2025 average (always every day of every year), so warm and cold years stand out.
    function drawMonth(focusCity, month) {
        const monthName = d3.timeFormat("%B")(new Date(2000, month, 1));

        // Values of this month for every city and year
        const sourceDays = filters.year === null ? temperatureSpanRows() : rawParsedWeather;
        const yearValues = summarizeGroups(sourceDays.filter(row => row.date.getMonth() === month && temperatureInCondition(row)),
            row => row.city, row => row.date.getFullYear(), (rows, city, year) => ({
                city, year,
                mean: average(rows, row => row.tempMean),
                min: average(rows, row => row.tempMin),
                max: average(rows, row => row.tempMax),
                humidity: average(rows, row => row.humidity),
                sunshine: average(rows, row => row.sunshineHours)
            }));
        const valuesByCity = Array.from(d3.group(yearValues, entry => entry.city),
            ([city, entries]) => [city, entries.sort((first, second) => first.year - second.year)]);
        const focusValues = valuesByCity.find(([city]) => city === focusCity)[1];

        const margin = { top: 46, right: 90, bottom: 40, left: 60 };
        const { svg, width, height } = createSvg(chartId, chartHeight, margin, chartWidth);

        const years = Array.from(new Set(yearValues.map(entry => entry.year))).sort(d3.ascending);
        const xScale = d3.scaleLinear().domain([years[0] - 0.5, years[years.length - 1] + 0.5]).range([0, width]);
        // The y-axis fits every city of this month, so it stays the same when another city is highlighted
        const yScale = d3.scaleLinear()
            .domain([d3.min(yearValues, entry => entry.min) - 1, d3.max(yearValues, entry => entry.max) + 1]).nice()
            .range([height, 0]);

        // Title, grid and axes
        svg.append("text")
            .attr("x", 0).attr("y", -28)
            .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569")
            .text(`${monthName} in each year · ${focusCity} (band: average daily min–max)`);
        addGrid(svg, yScale, width);
        svg.append("g").attr("class", "axis")
            .attr("transform", `translate(0,${height})`)
            .call(d3.axisBottom(xScale).tickValues(years).tickFormat(d3.format("d")));
        svg.append("g").attr("class", "axis").call(d3.axisLeft(yScale).ticks(6));  // same ticks as addGrid
        addAxisLabel(svg, "Temperature (°C)", -height / 2, -45, true);

        // Grey column at the year selected with the year slider
        if (years.includes(filters.year)) {
            const yearWidth = xScale(1) - xScale(0);
            svg.append("rect")
                .attr("x", xScale(filters.year) - yearWidth / 2).attr("width", yearWidth)
                .attr("height", height)
                .attr("fill", "#e2e8f0")
                .style("pointer-events", "none");
        }

        // Band of the highlighted city
        svg.append("path")
            .datum(focusValues)
            .attr("d", d3.area().x(entry => xScale(entry.year)).y0(entry => yScale(entry.min)).y1(entry => yScale(entry.max)))
            .attr("fill", color(focusCity))
            .attr("fill-opacity", 0.15)
            .style("pointer-events", "none");

        // 2015–2025 average of the highlighted city for this month
        const cityAverage = allYearMean(focusCity, month);
        svg.append("line")
            .attr("x1", 0).attr("x2", width)
            .attr("y1", yScale(cityAverage)).attr("y2", yScale(cityAverage))
            .attr("stroke", color(focusCity))
            .attr("stroke-dasharray", "5,4")
            .style("pointer-events", "none");
        // Two lines, "2015–25 avg." and the value, so it is not mistaken for the average of one month in the day view
        const averageLabel = svg.append("text")
            .attr("y", yScale(cityAverage))
            .attr("font-size", "11px").attr("fill", color(focusCity));
        averageLabel.append("tspan")
            .attr("x", width + 6).attr("dy", "-0.25em")
            .text(`${temperatureFirstYear}–${String(temperatureLastYear).slice(2)} avg.`);
        averageLabel.append("tspan")
            .attr("x", width + 6).attr("dy", "1.2em")
            .text(`${formatNumber(cityAverage)}°C`);

        // One line per city, the other cities are faded
        const cityLines = svg.selectAll(".temp-fp-year-line")
            .data(valuesByCity).join("g")
            .attr("class", "temp-fp-year-line temp-city")
            .attr("data-city", ([city]) => city)
            .attr("opacity", ([city]) => city === focusCity ? 1 : 0.3)
            .style("cursor", "pointer")
            // Hovering another city brings its line forward
            .on("mouseenter", (event, [hoveredCity]) => {
                cityLines.attr("opacity", ([city]) => city === focusCity ? 1 : city === hoveredCity ? 0.7 : 0.3);
            })
            .on("mouseleave", () => {
                cityLines.attr("opacity", ([city]) => city === focusCity ? 1 : 0.3);
            });
        cityLines.append("path")
            .attr("class", "line")
            .attr("d", ([, entries]) => d3.line().x(entry => xScale(entry.year)).y(entry => yScale(entry.mean))(entries))
            .attr("stroke", ([city]) => color(city))
            .style("pointer-events", "stroke")
            .on("click", (event, [city]) => {
                if (city !== focusCity) highlightCity(city);
            });
        cityLines.selectAll("circle")
            .data(([, entries]) => entries).join("circle")
            .attr("cx", entry => xScale(entry.year))
            .attr("cy", entry => yScale(entry.mean))
            .attr("r", 4)
            .attr("fill", entry => color(entry.city))
            .classed("temp-selected", entry => isSelectedMonth(entry.city, entry.year, month))
            .on("mouseover", (event, entry) => {
                const difference = entry.mean - allYearMean(entry.city, month);
                tooltip.show(event, `<strong>${entry.city}</strong> · ${monthName} ${entry.year}<br/>` +
                    `Mean: ${formatNumber(entry.mean)}°C (${difference > 0 ? "+" : ""}${formatNumber(difference)}°C vs. ${temperatureFirstYear}–${temperatureLastYear} average)<br/>` +
                    `Avg. min–max: ${formatNumber(entry.min)}–${formatNumber(entry.max)}°C<br/>` +
                    `Humidity: ${Math.round(entry.humidity)}% · Sunshine: ${formatNumber(entry.sunshine)} h/day<br/>` +
                    `<em>${entry.city === focusCity ? "Click to see its days" : `Click to highlight ${entry.city}`}</em>`);
            })
            .on("mouseout", tooltip.hide)
            .on("click", (event, entry) => {
                // A point of another city highlights that city, a point of the highlighted city opens its days
                if (entry.city !== focusCity) highlightCity(entry.city);
                else {
                    view = { level: "days", city: focusCity, month, year: entry.year };
                    renderFingerprint();
                }
            });

        // Makes another city the highlighted one
        function highlightCity(city) {
            view = { ...view, city };
            renderFingerprint();
        }

        // Hover guide positions, one per year
        setGuide = addHoverGuide(svg, width, height);
        setGuide(xScale, years.map(year => ({
            key: year,
            label: `${MONTH_LABELS[month]} ${year}`,
            values: yearValues.filter(entry => entry.year === year)
                .map(entry => ({ city: entry.city, temp: entry.mean, sunshine: entry.sunshine }))
        })));

        // Sunshine strips with the sunshine of this month in every year
        drawSunshine("month", margin, xScale, yearValues.map(entry => ({
            city: entry.city, key: entry.year, label: `${monthName} ${entry.year}`, sunshine: entry.sunshine
        })), sunshineMax.monthly, "h/day", false);
    }


    // Level 3: one month of one year, day by day
    // One line per city with the daily mean. The highlighted city has a band from its daily minimum to maximum
    // and a dashed line for its average of the month.
    // A new year or month updates the chart with a transition, so the days can be compared.
    function drawDays(focusCity, month, animate = false) {
        const year = view.year;
        const checked = checkedCities();
        const monthDays = rawParsedWeather.filter(row => row.date.getFullYear() === year && row.date.getMonth() === month);
        const focusDays = monthDays.filter(row => row.city === focusCity);
        // With the scatter plot filter only its days are counted, like in every other temperature chart:
        // the other days stay in the lines (so the month can still be read) but are drawn as faded open dots,
        // and the average and its ▲/▼ use the counted days only (null when no day of the month is counted).
        const hasCondition = temperatureHasCondition();
        const countedFocusDays = focusDays.filter(temperatureInCondition);
        const focusMean = countedFocusDays.length ? average(countedFocusDays, row => row.tempMean) : null;
        const margin = { top: 46, right: 110, bottom: 40, left: 60 };  // room for the average and its ▲/▼ with a year
        const width = chartWidth - margin.left - margin.right;
        const height = chartHeight - margin.top - margin.bottom;

        // Same highlighted city: update the existing chart, otherwise build it new
        let svg = d3.select(chartId).select(".temp-fp-days");
        animate = animate && !svg.empty() && svg.attr("data-structure") === focusCity;
        if (!animate) svg = buildDays(margin, width, height).attr("data-structure", focusCity);
        const move = selection => animate ? selection.transition().duration(TEMP_DURATION) : selection;  // animated only when animate is set

        // The x-axis is the day of the month, so the days of different years line up
        const dayCount = d3.max(monthDays, row => row.date.getDate());
        const dayOfMonth = row => row.date.getDate();
        const xScale = d3.scaleLinear().domain([1, dayCount]).range([0, width]);
        // The y-axis covers the daily minimum to maximum of every month the arrows can reach (the months of the season)
        // in every year for all checked cities. It stays still when the month or year changes or another city is
        // highlighted, so only the data moves and a colder or warmer month is seen at once.
        const seasonMonths = filters.quarter.months;
        const reachableDays = rawParsedWeather.filter(row => seasonMonths.includes(row.date.getMonth()));
        const checkedDays = reachableDays.filter(row => checked.includes(row.city));
        const axisDays = checkedDays.length ? checkedDays : reachableDays.filter(row => row.city === focusCity);
        // About 8 ticks, so the wide fixed axis still has a line every 5°C; nice() ends the axis on a tick
        const DAY_TICKS = 8;
        const yScale = d3.scaleLinear()
            .domain([d3.min(axisDays, row => row.tempMin) - 1, d3.max(axisDays, row => row.tempMax) + 1])
            .nice(DAY_TICKS)
            .range([height, 0]);

        // Lines and the band can only change shape smoothly when the month has the same number of days
        const sameLength = animate && +svg.attr("data-days") === dayCount;
        svg.attr("data-days", dayCount);
        const morph = selection => sameLength ? move(selection) : selection;

        // Title, grid and axes
        const monthYear = d3.timeFormat("%B %Y")(new Date(year, month, 1));
        svg.select(".temp-fp-days-title").text(`${monthYear}, day by day · ${focusCity} (band: daily min–max)`);
        const gridLines = svg.select(".temp-fp-days-grid").selectAll("line")
            .data(yScale.ticks(DAY_TICKS), tick => tick)
            .join(enter => enter.append("line")
                .attr("x1", 0).attr("x2", width)
                .attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick))
                .attr("stroke", "#e2e8f0")
                .attr("stroke-dasharray", "4,4"));
        move(gridLines).attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick));
        move(svg.select(".temp-fp-days-x-axis")).call(d3.axisBottom(xScale)
            .tickValues(d3.range(1, dayCount + 1, 5))
            .tickFormat(dayNumber => `${String(dayNumber).padStart(2, "0")} ${MONTH_LABELS[month]}`));
        move(svg.select(".temp-fp-days-y-axis")).call(d3.axisLeft(yScale).ticks(DAY_TICKS));  // same ticks as the grid

        // Band of the highlighted city
        morph(svg.select(".temp-fp-days-band").datum(focusDays))
            .attr("d", d3.area().x(row => xScale(dayOfMonth(row))).y0(row => yScale(row.tempMin)).y1(row => yScale(row.tempMax)));

        // One line per city, the other cities are faded
        const cityLines = svg.select(".temp-fp-days-lines").selectAll(".temp-fp-day-line")
            .data(Array.from(d3.group(monthDays, row => row.city)), ([city]) => city)
            .join(enter => {
                const group = enter.append("g")
                    .attr("class", "temp-fp-day-line temp-city")
                    .attr("data-city", ([city]) => city)
                    .attr("opacity", ([city]) => city === focusCity ? 1 : 0.3)
                    .style("cursor", ([city]) => city === focusCity ? null : "pointer");
                group.append("path")
                    .attr("class", "line")
                    .attr("stroke", ([city]) => color(city))
                    .style("pointer-events", "stroke");
                return group;
            })
            // Hovering another city brings its line forward, clicking it highlights that city
            .on("mouseenter", (event, [hoveredCity]) => {
                cityLines.attr("opacity", ([city]) => city === focusCity ? 1 : city === hoveredCity ? 0.7 : 0.3);
            })
            .on("mouseleave", () => {
                cityLines.attr("opacity", ([city]) => city === focusCity ? 1 : 0.3);
            })
            .on("click", (event, [city]) => {
                if (city === focusCity) return;  // the click goes on to the chart and pins the day
                event.stopPropagation();
                view = { ...view, city };
                renderFingerprint();
            });
        morph(cityLines.select("path").datum(([, rows]) => rows))
            .attr("d", d3.line().x(row => xScale(dayOfMonth(row))).y(row => yScale(row.tempMean)));
        const dots = cityLines.selectAll("circle")
            .data(([, rows]) => rows, dayOfMonth)
            .join(enter => enter.append("circle")
                .attr("r", 3)
                .attr("fill", row => color(row.city))
                .attr("cx", row => xScale(dayOfMonth(row)))
                .attr("cy", row => yScale(row.tempMean)))
            .on("mouseover", (event, row) => {
                tooltip.show(event, `<strong>${row.city}</strong> · ${d3.timeFormat("%A, %d %B %Y")(row.date)}<br/>` +
                    `Mean: ${formatNumber(row.tempMean)}°C · Min–max: ${formatNumber(row.tempMin)}–${formatNumber(row.tempMax)}°C<br/>` +
                    `Humidity: ${Math.round(row.humidity)}% · Sunshine: ${formatNumber(row.sunshineHours)} h` +
                    (temperatureInCondition(row) ? "" : "<br/>Outside the scatter plot filter, not counted") +
                    (row.city !== focusCity ? `<br/><em>Click to highlight ${row.city}</em>`
                        : row.dayStr === temperatureSelection.day ? "<br/><em>Click to unpin this day</em>"
                        : "<br/><em>Click to pin this day</em>"));
            })
            .on("mouseout", tooltip.hide);
        // Days outside the scatter plot filter: open and faded
        dots.attr("fill", row => temperatureInCondition(row) ? color(row.city) : "#fff")
            .attr("stroke", row => temperatureInCondition(row) ? null : color(row.city))
            .attr("stroke-width", row => temperatureInCondition(row) ? null : 1.5)
            .attr("opacity", row => temperatureInCondition(row) ? null : 0.5);
        move(dots).attr("cx", row => xScale(dayOfMonth(row))).attr("cy", row => yScale(row.tempMean));

        // Average of the month for the highlighted city, in grey so it is not mistaken for data
        // Without a counted day there is no average: the line and the ▲/▼ are hidden and the label says so.
        const hasMean = focusMean !== null;
        const meanY = hasMean ? yScale(focusMean) : 0;
        svg.select(".temp-fp-days-avg").attr("display", hasMean ? null : "none");
        move(svg.select(".temp-fp-days-avg")).attr("y1", meanY).attr("y2", meanY);
        svg.select(".temp-fp-days-avg-label").text(hasMean ? `avg. ${formatNumber(focusMean)}°C` : "no day counted");
        move(svg.select(".temp-fp-days-avg-label")).attr("y", hasMean ? meanY : height / 2);
        // With the scatter plot filter: how many days the average counts, below the ▲/▼
        svg.select(".temp-fp-days-count")
            .text(hasCondition ? `${countedFocusDays.length} of ${focusDays.length} days` : "");
        move(svg.select(".temp-fp-days-count")).attr("y", (hasMean ? meanY : height / 2) + 28);

        // Change of the average against the month shown before (the month the user came from), below the average:
        // ▲ warmer, ▼ colder, in dark grey so it is not read as a city colour. Going from September to October
        // compares with September, going back from November to October compares with November, a new year on the
        // slider compares with the same month of the old year. Both averages count the same days (scatter plot filter).
        // A month opened from another chart while the day view is open compares with the month that was open.
        // A day view opened from the overview or "month in every year" has no month before it, so there is no arrow.
        if (daysShown && (daysShown.month !== month || daysShown.year !== year)) daysReference = daysShown;
        daysShown = { month, year };
        const previous = daysReference && new Date(daysReference.year, daysReference.month, 1);
        const previousDays = previous === null ? [] : rawParsedWeather.filter(row => row.city === focusCity
            && row.date.getFullYear() === previous.getFullYear() && row.date.getMonth() === previous.getMonth()
            && temperatureInCondition(row));
        const previousMean = previousDays.length ? average(previousDays, row => row.tempMean) : null;
        const change = previousMean === null || focusMean === null ? null : focusMean - previousMean;
        const direction = change === null ? null : Math.abs(change) < 0.05 ? "same" : change > 0 ? "up" : "down";
        const previousName = previous && d3.timeFormat("%B %Y")(previous);
        // Short name of the month before, with the year when it is another year (for example "Oct" or "Dec '15")
        const previousShort = previous && (previous.getFullYear() === year ? MONTH_LABELS[previous.getMonth()]
            : `${MONTH_LABELS[previous.getMonth()]} '${String(previous.getFullYear()).slice(2)}`);
        const changeLabel = svg.select(".temp-fp-days-change")
            .attr("fill", direction === "same" ? "#64748b" : "#334155")  // not red or blue: those are the colours of HCMC and Hanoi
            .text(direction === null ? ""
                : direction === "same" ? `= vs ${previousShort}`
                : `${direction === "up" ? "▲" : "▼"} ${formatNumber(Math.abs(change))}°C vs ${previousShort}`);
        changeLabel.select("title").remove();
        if (direction !== null) {
            changeLabel.append("title").text(`Average ${formatNumber(focusMean)}°C, ` + (direction === "same"
                ? `the same as ${previousName}`
                : `${formatNumber(Math.abs(change))}°C ${direction === "up" ? "warmer" : "colder"} than ${previousName} (${formatNumber(previousMean)}°C)`)
                + ", the month shown before");
        }
        move(changeLabel).attr("y", meanY + 14);

        // Hover guide positions, one per day
        setGuide(xScale, Array.from(d3.group(monthDays, dayOfMonth), ([dayNumber, rows]) => ({
            key: dayNumber,
            day: rows[0].dayStr,
            label: d3.timeFormat("%d %b")(rows[0].date),
            values: rows.map(row => ({ city: row.city, temp: row.tempMean, sunshine: row.sunshineHours }))
        })).sort((first, second) => first.key - second.key));

        // Sunshine strips with the sunshine of every day
        drawSunshine("days", margin, xScale, monthDays.map(row => ({
            city: row.city, key: dayOfMonth(row), label: d3.timeFormat("%d %B %Y")(row.date), sunshine: row.sunshineHours
        })), sunshineMax.daily, "h", animate);
    }

    // Builds the parts of the day view that do not change with the year or month
    function buildDays(margin, width, height) {
        const { svg } = createSvg(chartId, chartHeight, margin, chartWidth);
        svg.classed("temp-fp-days", true);
        svg.append("text")
            .attr("class", "temp-fp-days-title")
            .attr("x", 0).attr("y", -28)
            .attr("font-size", "12px").attr("font-weight", 600).attr("fill", "#475569");
        svg.append("g").attr("class", "temp-fp-days-grid");
        svg.append("g").attr("class", "axis temp-fp-days-x-axis")
            .attr("transform", `translate(0,${height})`);
        svg.append("g").attr("class", "axis temp-fp-days-y-axis");
        addAxisLabel(svg, "Temperature (°C)", -height / 2, -45, true);
        svg.append("path").attr("class", "temp-fp-days-band")
            .attr("fill", color(view.city))
            .attr("fill-opacity", 0.15);
        svg.append("g").attr("class", "temp-fp-days-lines");
        svg.append("line").attr("class", "temp-fp-days-avg")
            .attr("x1", 0).attr("x2", width)
            .attr("stroke", "#64748b")
            .attr("stroke-dasharray", "5,4")
            .style("pointer-events", "none");
        svg.append("text").attr("class", "temp-fp-days-avg-label")
            .attr("x", width + 6)
            .attr("dy", "0.35em")
            .attr("font-size", "11px").attr("fill", "#64748b");
        svg.append("text").attr("class", "temp-fp-days-change")
            .attr("x", width + 6)
            .attr("dy", "0.35em")
            .attr("font-size", "11px").attr("font-weight", 600);
        svg.append("text").attr("class", "temp-fp-days-count")
            .attr("x", width + 6)
            .attr("dy", "0.35em")
            .attr("font-size", "11px").attr("fill", "#64748b");
        setGuide = addHoverGuide(svg, width, height);
        return svg;
    }


    // Reactions to the filters, the selection and the hovered day

    // City checkboxes
    // The chart is redrawn, because the day view fits its y-axis and the sunshine strips follow the checked cities.
    // If the highlighted city is unchecked, the first checked city becomes the highlighted one.
    document.querySelectorAll("#cityFilters input").forEach(checkbox => {
        checkbox.addEventListener("change", () => {
            const checked = checkedCities();
            if (view.level !== "months" && checked.length && !checked.includes(view.city)) view = { ...view, city: checked[0] };
            renderFingerprint(true);
        });
    });

    // Year and season filter
    // The year never changes the level. In "month in every year" it marks the year, an open day view shows
    // the same month in the newly selected year, and "All years" leaves the day view as it is.
    // A new season always goes back to the overview, because a single month cannot be filtered by season.
    let shownQuarter = filters.quarter;
    document.addEventListener("temperatureFiltersChanged", () => {
        const seasonChanged = filters.quarter !== shownQuarter;
        shownQuarter = filters.quarter;
        if (view.level === "months" || seasonChanged) view = { level: "months" };
        else if (view.level === "days" && filters.year !== null && view.year !== filters.year) view = { ...view, year: filters.year };
        renderFingerprint(true);
    });

    // The hovered or pinned day, from the boxplot or from this chart, shows here (only the day view has single days)
    document.addEventListener("temperatureDayHover", event => {
        if (view.level !== "days") return;
        showGuideDay(event.detail.hover);
    });

    // Opens a month asked for by another chart
    // With a year the month opens day by day (the year filter stays as it is),
    // with year null it opens as that month in every year.
    function openMonth({ city, month, year }) {
        if (year === null) {
            if (view.level === "month" && view.city === city && view.month === month) return;
            view = { level: "month", city, month };
            renderFingerprint();
            return;
        }
        if (view.level === "days" && view.city === city && view.month === month && view.year === year) return;
        view = { level: "days", city, month, year };
        renderFingerprint(true);
    }

    // Selected and focused month (see temperatureSelection in temperatureShared.js)
    // A month selected in another chart (a bar of the ranking, a box of the boxplot) opens day by day here.
    // A month only focused there (a box while all years are shown) opens in every year.
    // Clearing goes back to the overview.
    document.addEventListener("temperatureSelectionChanged", () => {
        const { key, focus } = temperatureSelection;
        if (focus === null) {
            view = { level: "months" };
            renderFingerprint(true);
            return;
        }
        const selected = key === null ? null : parseTemperatureMonthKey(key);
        if (selected && temperatureFocusKey(selected.city, selected.month) === focus) openMonth(selected);
        else openMonth({ ...parseTemperatureFocusKey(focus), year: null });
    });

    renderFingerprint();
}
