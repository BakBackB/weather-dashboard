// Constants, helper functions and the shared state used by all temperature charts.
//
// How the temperature files work together
//   temperatureShared.js        constants, helpers, filters, selection and the "Active" row (this file)
//   temperatureTypicalYear.js   "Temperature Through the Year": overview, month in every year, day by day
//   temperatureBoxplot.js       "Daily Temperature Range by Month"
//   temperatureRanking.js       "Highest and Lowest Months"
//   temperatureElNino.js        "2015–2025: El Niño and La Niña"
// The charts never talk to each other directly. They share two states and redraw when an event says one changed:
//   temperatureFilters     year, season and year span        -> event "temperatureFiltersChanged"
//   temperatureSelection   selected month and focus          -> event "temperatureSelectionChanged"
//                          and the pinned day                -> event "temperatureDayHover"
// A hovered day is only an event ("temperatureDayHover"), because it lasts only as long as the mouse stays.
// Each state is changed only with its functions (setTemperatureFilters, selectTemperatureMonth, ...),
// so every chart always shows the same filters and the same selection.

// The three cities, in the order north to south
const TEMP_CITIES = ["Hanoi", "Da Nang", "Ho Chi Minh City"];

// Short month names, index 0 is January
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Season filter options
// Calendar quarters are used, so no season crosses the end of a year.
const TEMP_QUARTERS = [
    { label: "All months", months: d3.range(12) },
    { label: "Q1 · Jan–Mar", months: [0, 1, 2] },
    { label: "Q2 · Apr–Jun", months: [3, 4, 5] },
    { label: "Q3 · Jul–Sep", months: [6, 7, 8] },
    { label: "Q4 · Oct–Dec", months: [9, 10, 11] }
];

// Length of the animations when a filter changes, in milliseconds
const TEMP_DURATION = typeof Motion !== "undefined" ? Motion.DURATIONS.base : 420;

// Width of the temperature charts in pixels (the height is set per chart)
// Full-width cards use TEMP_CHART_WIDTH. "Highest and Lowest Months" and "Daily Temperature Range by Month" sit
// side by side in half-width cards, so they are drawn narrower instead of being shrunk (which would shrink the text).
const TEMP_CHART_WIDTH = 1080;
const TEMP_HALF_CHART_WIDTH = 720;


// Helper functions

// Colour scale for the cities
// The colours come from the CSS variables in dashboard.css, so all sections use the same colours.
function cityColorScale() {
    const rootStyles = getComputedStyle(document.documentElement);
    return d3.scaleOrdinal()
        .domain(TEMP_CITIES)
        .range([
            rootStyles.getPropertyValue("--color-hanoi").trim(),
            rootStyles.getPropertyValue("--color-danang").trim(),
            rootStyles.getPropertyValue("--color-hcm").trim()
        ]);
}

// Tooltip that follows the mouse
// Returns an object with show(event, html) and hide().
function createTooltip() {
    const tooltipBox = d3.select("body").append("div")
        .attr("class", "tooltip")
        .style("opacity", 0);

    return {
        show(event, html) {
            tooltipBox.style("opacity", 0.9)
                .html(html)
                .style("left", (event.pageX + 10) + "px")
                .style("top", (event.pageY - 28) + "px");
        },
        hide() {
            tooltipBox.style("opacity", 0);
        }
    };
}

// Creates a new SVG in the container (an old one is removed first)
// Returns the inner group, moved by the margins, and the size of the plot area.
function createSvg(container, height, margin, chartWidth = TEMP_CHART_WIDTH) {
    d3.select(container).selectAll("*").remove();
    const svg = d3.select(container).append("svg")
        .attr("width", chartWidth)
        .attr("height", height)
        .attr("viewBox", `0 0 ${chartWidth} ${height}`)
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);

    return { svg, width: chartWidth - margin.left - margin.right, height: height - margin.top - margin.bottom };
}

// Dashed horizontal grid lines at the ticks of a y scale
function addGrid(svg, yScale, width) {
    svg.append("g").selectAll("line")
        .data(yScale.ticks(6)).join("line")
        .attr("x1", 0).attr("x2", width)
        .attr("y1", tick => yScale(tick)).attr("y2", tick => yScale(tick))
        .attr("stroke", "#e2e8f0")
        .attr("stroke-dasharray", "4,4");
}

// Axis title, rotated for a vertical axis
function addAxisLabel(svg, text, xPosition, yPosition, rotate = false) {
    svg.append("text")
        .attr("transform", rotate ? "rotate(-90)" : null)
        .attr("x", xPosition).attr("y", yPosition)
        .attr("text-anchor", "middle")
        .attr("fill", "#64748b").attr("font-size", "12px")
        .text(text);
}

// The cities that are checked in the city filter
function checkedCities() {
    return Array.from(document.querySelectorAll("#cityFilters input:checked")).map(checkbox => checkbox.value);
}

// Hides the marks of unchecked cities in every temperature chart
// Every mark that belongs to a city has the class temp-city and a data-city attribute.
function applyTemperatureCityFilter() {
    const checked = checkedCities();
    d3.selectAll("#temperature .temp-city")
        .style("display", function() { return checked.includes(this.dataset.city) ? null : "none"; });
}

// Mean of a value over a list of rows (sum divided by count)
function average(rows, value) {
    return d3.sum(rows, value) / rows.length;
}

// Groups rows by two keys with d3.group and turns every group into one object
// summary(groupRows, firstKey, secondKey) builds the object for one group.
function summarizeGroups(rows, firstKey, secondKey, summary) {
    const result = [];
    d3.group(rows, firstKey, secondKey).forEach((innerGroups, firstValue) => {
        innerGroups.forEach((groupRows, secondValue) => result.push(summary(groupRows, firstValue, secondValue)));
    });
    return result;
}

// Mean temperature of every city and month, and how far it lies above or below the 2015–2025 average of that month
function monthlyAnomalies() {
    const monthValues = summarizeGroups(rawParsedWeather, row => row.city, row => row.yearMonth, (rows, city) => ({
        city,
        month: rows[0].date.getMonth(),
        mean: average(rows, row => row.tempMean),
        date: d3.timeMonth(rows[0].date)  // first day of the month
    }));

    // 2015–2025 average of every city and calendar month
    const normalByCityAndMonth = d3.group(monthValues, entry => entry.city, entry => entry.month);
    monthValues.forEach(entry => {
        const sameMonths = normalByCityAndMonth.get(entry.city).get(entry.month);
        entry.anomaly = entry.mean - average(sameMonths, other => other.mean);
    });

    return monthValues.sort((first, second) => first.date - second.date);
}


// Year and season filter
// Shared by all temperature charts. The city checkboxes are handled separately.

// Current filter values
// year is a calendar year, or null for "All years". quarter is one entry of TEMP_QUARTERS.
// span is [first year, last year] when the dashboard's time window covers several but not all years (year is then null).
// Only the filter controls (and the dashboard's global filters) change these values. Clicking in a chart normally
// does not, so a click does not change what the other charts on the page show. Two exceptions:
//   - a year in "Year by year" opens the 12 months of that year, like the year labels under the slider (its tooltip says so)
//   - dragging in the El Niño zoom strip sets the dashboard's time window (DashSync.setRange), and with it the span here
const temperatureFilters = { year: null, quarter: TEMP_QUARTERS[0], span: null };

// True once the filter controls are built
let temperatureFiltersReady = false;

// First and last year of the data, set when the filter controls are built
let temperatureFirstYear = null;
let temperatureLastYear = null;

// True once the shared dashboard state (js/dashboardSync.js) is loaded and ready
function dashboardSyncActive() {
    return typeof DashSync !== "undefined" && DashSync.ready;
}

// Whether a day passes the day condition of the dashboard (humidity and temperature box of the scatter plot)
// Without the shared dashboard state every day passes.
function temperatureInCondition(row) {
    return dashboardSyncActive() ? DashSync.inCondition(row) : true;
}

// Whether the dashboard has a day condition set
function temperatureHasCondition() {
    return dashboardSyncActive() && DashSync.condition() !== null;
}

// Days of the year span, or of every year when there is no span (the single selected year is ignored here)
function temperatureSpanRows() {
    const span = temperatureFilters.span;
    if (!span) return rawParsedWeather;
    return rawParsedWeather.filter(row => row.date.getFullYear() >= span[0] && row.date.getFullYear() <= span[1]);
}

// Days of the selected year, or of the year span, or of every year, that pass the day condition
function temperatureRows() {
    if (temperatureFilters.year !== null) {
        return rawParsedWeather.filter(row => row.date.getFullYear() === temperatureFilters.year && temperatureInCondition(row));
    }
    return temperatureSpanRows().filter(temperatureInCondition);
}

// Text for the current year selection, for example "2019", "2016–2019 average" or "2015–2025 average"
function temperatureYearLabel() {
    const { year, span } = temperatureFilters;
    if (year !== null) return String(year);
    return span ? `${span[0]}–${span[1]} average` : `${temperatureFirstYear}–${temperatureLastYear} average`;
}

// Text for the filtered period including the season, for example "2016 · Q1 · Jan–Mar" or "2015–2025"
// Used by the charts that show single days or months of the period (not averages).
function temperaturePeriodLabel() {
    const { year, span, quarter } = temperatureFilters;
    const years = year !== null ? String(year)
        : span ? `${span[0]}–${span[1]}`
        : d3.extent(rawParsedWeather, row => row.date.getFullYear()).join("–");
    return quarter.months.length < 12 ? `${years} · ${quarter.label}` : years;
}

// Builds the "All years" button, the year slider with its labels and the season buttons
function initTemperatureFilters() {
    temperatureFiltersReady = true;
    const years = Array.from(new Set(rawParsedWeather.map(row => row.date.getFullYear()))).sort(d3.ascending);
    temperatureFirstYear = years[0];
    temperatureLastYear = years[years.length - 1];

    // "All years" shows the 2015–2025 average, it is a button because it is not a point on the time scale
    document.getElementById("temperatureAllYears")
        .addEventListener("click", () => setTemperatureFilters({ year: null }));

    // Year slider
    // Every position is one calendar year, and it always means the same, whatever a chart shows.
    // The charts update while dragging. While "All years" is active the slider is grey, and its handle shows the year
    // of the selected month or the start of a year span (see syncTemperatureFilters).
    const slider = document.getElementById("temperatureYear");
    slider.min = temperatureFirstYear;
    slider.max = temperatureLastYear;
    slider.value = temperatureFirstYear;
    slider.addEventListener("input", selectSliderYear);
    slider.addEventListener("pointerdown", selectSliderYear);  // clicking the grey handle also selects its year

    // Buttons left and right of the slider, one year back or forward
    const sliderBox = document.getElementById("temperatureYearSlider");
    [-1, 1].forEach(direction => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "temperature-step-button";
        button.dataset.direction = direction;
        button.textContent = direction < 0 ? "‹" : "›";
        button.setAttribute("aria-label", direction < 0 ? "Previous year" : "Next year");
        button.addEventListener("click", () => stepTemperatureYear(direction));
        if (direction < 0) sliderBox.before(button);
        else sliderBox.after(button);
    });

    // Year labels under the slider, each at the position of its year, clicking one selects it
    d3.select("#temperatureYearTicks").selectAll("button")
        .data(years).join("button")
        .attr("type", "button")
        .style("left", year => `calc(9px + (100% - 18px) * ${(year - temperatureFirstYear) / (temperatureLastYear - temperatureFirstYear)})`)
        .text(year => `'${String(year).slice(2)}`)
        .attr("aria-label", year => `Show ${year}`)
        .on("click", (event, year) => setTemperatureFilters({ year }));

    // Season buttons
    d3.select("#temperatureSeasonFilter")
        .selectAll("button")
        .data(TEMP_QUARTERS).join("button")
        .attr("class", "temperature-season")
        .text(quarter => quarter.label)
        .on("click", (event, quarter) => setTemperatureFilters({ quarter }));

    syncTemperatureFilters();
}

// Selects the year the slider was moved to
function selectSliderYear() {
    const year = +document.getElementById("temperatureYear").value;
    if (year !== temperatureFilters.year) setTemperatureFilters({ year });
}

// The year one step back (direction -1) or forward (direction +1) from the slider, or null at the edge
function sliderStepTarget(direction) {
    const target = +document.getElementById("temperatureYear").value + direction;
    return target < temperatureFirstYear || target > temperatureLastYear ? null : target;
}

// Moves the year slider one year back (direction -1) or forward (direction +1)
function stepTemperatureYear(direction) {
    const target = sliderStepTarget(direction);
    if (target === null) return;
    document.getElementById("temperatureYear").value = target;
    selectSliderYear();
}

// Makes the filter controls show the current filter values
// With "All years" the grey handle stands at the year of the selected month (for example 2019 for May 2019),
// so the slider always matches what the charts show. Clicking the grey handle then shows only that year.
function syncTemperatureFilters() {
    const allYears = temperatureFilters.year === null;
    const slider = document.getElementById("temperatureYear");
    const selectedYear = temperatureSelection.key === null ? null : parseTemperatureMonthKey(temperatureSelection.key).year;
    const { span } = temperatureFilters;
    if (!allYears) slider.value = temperatureFilters.year;
    else if (selectedYear !== null) slider.value = selectedYear;
    else if (span) slider.value = span[0];

    // The part of the slider left of the handle is coloured (see .temperature-year-slider in dashboard.css)
    slider.style.setProperty("--fill", `${(slider.value - slider.min) / (slider.max - slider.min) * 100}%`);
    // Screen readers announce this text instead of the bare number
    slider.setAttribute("aria-valuetext", !allYears ? String(temperatureFilters.year)
        : selectedYear !== null ? `All years, selected month in ${selectedYear}` : "All years");

    // With a year span from the global filters "All years" is not active: the span is shown in the "Active" row
    const everyYear = allYears && temperatureFilters.span === null;
    d3.select("#temperatureYearSlider").classed("inactive", allYears);
    d3.select("#temperatureAllYears").classed("active", everyYear).attr("aria-pressed", everyYear);
    d3.select("#temperatureYearValue")
        .text(allYears ? "" : temperatureFilters.year)
        .style("display", allYears ? "none" : null);
    // The years of a span from the global filters are marked under the slider
    d3.selectAll("#temperatureYearTicks button")
        .classed("active", year => year === temperatureFilters.year)
        .classed("in-span", year => span !== null && year >= span[0] && year <= span[1])
        .attr("aria-pressed", year => year === temperatureFilters.year);
    d3.selectAll("#temperatureSeasonFilter button")
        .classed("active", quarter => quarter === temperatureFilters.quarter)
        .attr("aria-pressed", quarter => quarter === temperatureFilters.quarter);

    // Step buttons are disabled at the edge
    d3.selectAll(".temperature-step-button").property("disabled", function() {
        return sliderStepTarget(+this.dataset.direction) === null;
    });

    syncTemperatureActive();
}

// "Active" row of the filters: everything that limits or links the temperature charts but has no control here
//   - a year span or a time window that is not whole years, set in the global filters
//   - the day condition, set with the brush of the scatter plot
//   - the selected month (or the focused month), set by clicking in any temperature chart, and its pinned day
// Each item has a ✕ that clears it. Without a selected month a short hint explains how to select one.
function syncTemperatureActive() {
    const items = [];
    const dateText = d3.timeFormat("%-d %b %Y");

    if (dashboardSyncActive() && !DashSync.isFull()) {
        // The temperature charts always use whole calendar years, so a window like Mar–Aug 2019 shows all of 2019
        const [start, end] = DashSync.range();
        const [fullStart, fullEnd] = DashSync.full();
        const wholeYears = (start.getMonth() === 0 && start.getDate() === 1 || +start === +fullStart)
            && (end.getMonth() === 11 && end.getDate() === 31 || +end === +fullEnd);
        const { year, span } = temperatureFilters;
        if (span || !wholeYears) {
            const years = year !== null ? `the whole year ${year}`
                : span ? `whole years ${span[0]}–${span[1]}` : `whole years ${temperatureFirstYear}–${temperatureLastYear}`;
            items.push({
                kind: "filter",
                text: wholeYears ? `Years ${span[0]}–${span[1]}` : `${dateText(start)} – ${dateText(end)}, shown as ${years}`,
                note: "from the global filters",
                clearLabel: "Show all years (also resets the global time window)",
                clear: () => setTemperatureFilters({ year: null })
            });
        }
    }
    if (temperatureHasCondition()) {
        items.push({
            kind: "filter",
            text: `Only days with ${DashSync.conditionLabel()}`,
            note: "from the scatter plot",
            clearLabel: "Count every day again",
            clear: () => DashSync.setCondition(null, "temperature-active")
        });
    }

    const { key, focus } = temperatureSelection;
    if (key !== null) {
        const { city, year, month } = parseTemperatureMonthKey(key);
        const { year: filterYear, span, quarter } = temperatureFilters;
        const outside = (filterYear !== null && year !== filterYear)
            || (span !== null && (year < span[0] || year > span[1]))
            || !quarter.months.includes(month);
        items.push({
            kind: "selection",
            text: `Selected month: ${city} · ${d3.timeFormat("%B %Y")(new Date(year, month, 1))}`,
            note: outside ? "outside the current filters" : "",
            clearLabel: "Clear the selected month",
            clear: () => selectTemperatureMonth(null)
        });
        // The pinned day of the selected month has its own ✕, which only unpins the day
        if (temperatureSelection.day !== null) {
            items.push({
                kind: "pin",
                text: `Pinned day: ${d3.timeFormat("%-d %b %Y")(d3.timeParse("%Y-%m-%d")(temperatureSelection.day))}`,
                note: "",
                clearLabel: "Unpin the day",
                clear: () => pinTemperatureDay(null)
            });
        }
    } else if (focus !== null) {
        const { city, month } = parseTemperatureFocusKey(focus);
        items.push({
            kind: "selection",
            text: `Selected: ${city} · ${d3.timeFormat("%B")(new Date(2000, month, 1))} in every year`,
            note: "",
            clearLabel: "Clear the selection",
            clear: () => selectTemperatureMonth(null)
        });
    }

    const container = d3.select("#temperatureActive");
    container.selectAll("*").remove();
    items.forEach(item => {
        const chip = container.append("span").attr("class", `temperature-active-chip temperature-active-${item.kind}`);
        chip.append("span").text(item.text);
        if (item.note) chip.append("span").attr("class", "temperature-active-note").text(`(${item.note})`);
        chip.append("button")
            .attr("type", "button")
            .attr("class", "temperature-active-clear")
            .attr("aria-label", item.clearLabel)
            .attr("title", item.clearLabel)
            .text("✕")
            .on("click", item.clear);
    });
    if (!items.some(item => item.kind === "selection")) {
        container.append("span").attr("class", "temperature-active-hint")
            .text("No month selected · click a point, box or bar in a chart below to select one.");
    }
}

// Changes the filter values and tells every chart to redraw
// changes holds the values to change, for example { year: 2019 }.
// fromSync is true when the change comes from the shared dashboard state, so it is not sent back to it.
function setTemperatureFilters(changes, fromSync = false) {
    if (!fromSync && "year" in changes) changes = { ...changes, span: null };
    Object.assign(temperatureFilters, changes);
    syncTemperatureFilters();

    // On the dashboard the year and season are also shared with the other panels
    if (!fromSync && dashboardSyncActive()) {
        if ("year" in changes) DashSync.setYear(changes.year, "temperature");
        if ("quarter" in changes) DashSync.setQuarter(TEMP_QUARTERS.indexOf(changes.quarter), "temperature");
    }
    document.dispatchEvent(new Event("temperatureFiltersChanged"));
}


// Selected month, focused month and pinned day
// Shared by all temperature charts: they read it every time they draw and never keep a selection of their own.
//   key     the selected month, one month of one city, for example "Hanoi|2016-03" (see temperatureMonthKey),
//           or null. The month open day by day in "Temperature Through the Year" is the selected month.
//   focus   the focused city and calendar month, for example "Hanoi|0" for Hanoi in January (see temperatureFocusKey),
//           or null. It is the month of the selected month, or the month "Temperature Through the Year" shows
//           in every year. "Daily Temperature Range by Month" outlines its box (dots only for a selected month).
//   day     a pinned day of the selected month as dayStr ("2018-03-13"), or null. Clicking a day in the day view
//           or a dot of the boxplot pins it: both charts keep showing it after the mouse leaves.
//           It belongs to the selected month, so a new selected month unpins it.
// key and focus are only changed with selectTemperatureMonth and focusTemperatureMonth, which tell every chart to redraw
// (a new selected month also unpins the day). day is only changed with pinTemperatureDay and togglePinnedTemperatureDay.
const temperatureSelection = { key: null, focus: null, day: null };

// Key of one month of one city, month 0 is January
// Every chart builds its keys with this function, so the same month always has the same key.
function temperatureMonthKey(city, year, month) {
    return `${city}|${year}-${String(month + 1).padStart(2, "0")}`;
}

// City, year and month of a key, the opposite of temperatureMonthKey
function parseTemperatureMonthKey(key) {
    const [city, yearMonth] = key.split("|");
    const [year, month] = yearMonth.split("-").map(Number);
    return { city, year, month: month - 1 };
}

// Key of a city and a calendar month (0 is January), for example "Hanoi|0"
function temperatureFocusKey(city, month) {
    return `${city}|${month}`;
}

// City and month of a focus key, the opposite of temperatureFocusKey
function parseTemperatureFocusKey(focus) {
    const [city, month] = focus.split("|");
    return { city, month: Number(month) };
}

// The grey handle of the year slider follows the selected month (see syncTemperatureFilters)
document.addEventListener("temperatureSelectionChanged", () => {
    if (temperatureFiltersReady) syncTemperatureFilters();
});

// Selects a month (or nothing with null) and tells every chart to redraw
// The focus becomes the city and calendar month of that month, so null clears both.
// Selecting what is already selected does nothing, so two charts can call it without a loop.
function selectTemperatureMonth(key) {
    let focus = null;
    if (key !== null) {
        const { city, month } = parseTemperatureMonthKey(key);
        focus = temperatureFocusKey(city, month);
    }
    if (key === temperatureSelection.key && focus === temperatureSelection.focus) return;
    if (key !== temperatureSelection.key) temperatureSelection.day = null;
    Object.assign(temperatureSelection, { key, focus });
    document.dispatchEvent(new Event("temperatureSelectionChanged"));
}

// Focuses a city and calendar month without selecting a single month
// A selected month of another city or month is cleared, so the charts never show two different selections.
// A selected month inside the new focus stays (for example going from "May 2019" up to "May in every year").
function focusTemperatureMonth(focus) {
    if (focus === temperatureSelection.focus) return;
    const { key } = temperatureSelection;
    if (key !== null) {
        const { city, month } = parseTemperatureMonthKey(key);
        if (temperatureFocusKey(city, month) !== focus) Object.assign(temperatureSelection, { key: null, day: null });
    }
    temperatureSelection.focus = focus;
    document.dispatchEvent(new Event("temperatureSelectionChanged"));
}

// Hovered and pinned day
// While the mouse is on a day of the selected month, in the day view of "Temperature Through the Year" or on a dot of
// "Daily Temperature Range by Month", both charts show that day. A hover lasts only as long as the mouse stays,
// so it is an event and not part of temperatureSelection. A pinned day (temperatureSelection.day) stays shown as well,
// as the reference the hovered day is compared with.
//   day     the hovered day as dayStr ("2023-05-14"), or null when the mouse leaves
//   source  the chart that sends it
// The event carries both: { hover, pinned, source }.
function hoverTemperatureDay(day, source) {
    document.dispatchEvent(new CustomEvent("temperatureDayHover",
        { detail: { hover: day, pinned: temperatureSelection.day, source } }));
}

// Pins a day (or unpins with null), updates the "Active" row and tells both charts to show it
function pinTemperatureDay(day) {
    temperatureSelection.day = day;
    if (temperatureFiltersReady) syncTemperatureActive();
    hoverTemperatureDay(null, "pin");
}

// A click on a day: clicking the pinned day again unpins it, clicking another day pins that one.
// The mouse is still on that day, so it stays the hovered day too.
function togglePinnedTemperatureDay(day, source) {
    temperatureSelection.day = temperatureSelection.day === day ? null : day;
    if (temperatureFiltersReady) syncTemperatureActive();
    hoverTemperatureDay(day, source);
}

// On the dashboard the shared time window, season and day condition drive the temperature filters
// A window inside one year selects that year, a window over several years becomes a year span,
// and the whole period means "All years".
if (typeof DashSync !== "undefined") {
    DashSync.on(detail => {
        if (detail.source === "init" || detail.source === "temperature" || !temperatureFiltersReady) return;
        const changes = {};
        if (detail.keys.includes("range")) {
            const [firstYear, lastYear] = DashSync.years();
            const [fullFirstYear, fullLastYear] = DashSync.fullYears();
            if (firstYear === lastYear) Object.assign(changes, { year: firstYear, span: null });
            else if (firstYear === fullFirstYear && lastYear === fullLastYear) Object.assign(changes, { year: null, span: null });
            else Object.assign(changes, { year: null, span: [firstYear, lastYear] });
        }
        if (detail.keys.includes("quarter")) changes.quarter = TEMP_QUARTERS[DashSync.quarter()];
        // A new day condition changes which days are averaged, so the charts are redrawn as well
        setTemperatureFilters(changes, true);
    });
}
