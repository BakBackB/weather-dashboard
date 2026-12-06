// Shared dashboard state ("slicers") used by every panel of dashboard.html.
//
//   range    – time window [first day, last day] (inclusive). Default: the whole data set.
//   quarter  – season index into DASH_SEASONS (0 = all months).
//   cities   – set of cities that are switched on.
//   condition – optional day filter { humidity: [min, max], temp: [min, max] }, set from the scatter plot's
//               brush: only days inside this box are counted by the charts.
//
// Any chart can read the state and any chart can change it. Changes are coalesced per animation frame
// so all subscribed views animate in lockstep on the exact same frame.


const DASH_CITIES = ["Hanoi", "Da Nang", "Ho Chi Minh City"];
const DASH_SEASONS = [
    { label: "All months", months: d3.range(12) },
    { label: "Q1 · Jan–Mar", months: [0, 1, 2] },
    { label: "Q2 · Apr–Jun", months: [3, 4, 5] },
    { label: "Q3 · Jul–Sep", months: [6, 7, 8] },
    { label: "Q4 · Oct–Dec", months: [9, 10, 11] }
];

const DashSync = (() => {
    const state = { range: null, quarter: 0, cities: new Set(DASH_CITIES), condition: null };
    let full = null;
    const saved = [];
    const sameDay = (a, b) => +d3.timeDay.floor(a) === +d3.timeDay.floor(b);

    // Coalesce rapid updates within the same frame while preserving init synchronously
    let pendingKeys = new Set();
    let pendingSource = null;
    let rafPending = false;

    function flushEmit() {
        rafPending = false;
        if (!pendingKeys.size) return;
        const keys = Array.from(pendingKeys);
        const source = pendingSource;
        pendingKeys.clear();
        pendingSource = null;
        document.dispatchEvent(new CustomEvent("dashsync", { detail: { keys, source, state } }));
    }

    function emit(keys, source) {
        if (source === "init") {
            document.dispatchEvent(new CustomEvent("dashsync", { detail: { keys, source: "init", state } }));
            return;
        }
        keys.forEach(k => pendingKeys.add(k));
        pendingSource = source || null;
        if (!rafPending) {
            rafPending = true;
            requestAnimationFrame(flushEmit);
        }
    }

    const api = {
        ready: false,

        init(rows) {
            full = d3.extent(rows, d => d.date);
            state.range = full.slice();
            api.ready = true;
            emit(["range", "quarter", "cities"], "init");
        },

        // ---- time window ----
        full: () => full.slice(),
        range: () => state.range.slice(),
        years: () => [state.range[0].getFullYear(), state.range[1].getFullYear()],
        fullYears: () => [full[0].getFullYear(), full[1].getFullYear()],
        isFull: () => sameDay(state.range[0], full[0]) && sameDay(state.range[1], full[1]),
        singleYear() {
            const [a, b] = api.years();
            return a === b ? a : null;
        },
        setRange(range, source) {
            let [a, b] = range.map(d => d3.timeDay.floor(d));
            if (a > b) [a, b] = [b, a];
            a = new Date(Math.max(+a, +full[0]));
            b = new Date(Math.min(+b, +full[1]));
            if (+b < +a) b = a;
            if (sameDay(a, state.range[0]) && sameDay(b, state.range[1])) return;
            state.range = [a, b];
            emit(["range"], source);
        },
        setYears(y0, y1, source) {
            api.setRange([new Date(y0, 0, 1), new Date(y1, 11, 31)], source);
        },
        setYear(year, source) {
            if (year === null || year === undefined) api.setRange(full, source);
            else api.setYears(year, year, source);
        },
        push() { saved.push(state.range.slice()); },
        pop(source) {
            const range = saved.pop();
            if (range) api.setRange(range, source);
            else api.setRange(full, source);
        },
        clearSaved() { saved.length = 0; },

        // ---- season ----
        quarter: () => state.quarter,
        season: () => DASH_SEASONS[state.quarter],
        setQuarter(index, source) {
            if (index === state.quarter) return;
            state.quarter = index;
            emit(["quarter"], source);
        },

        // ---- cities ----
        cities: () => new Set(state.cities),
        hasCity: city => state.cities.has(city),
        setCities(cities, source) {
            const next = new Set(cities);
            if (next.size === state.cities.size && [...next].every(c => state.cities.has(c))) return;
            state.cities = next;
            emit(["cities"], source);
        },
        toggleCity(city, on, source) {
            const next = new Set(state.cities);
            if (on === undefined ? !next.has(city) : on) next.add(city); else next.delete(city);
            api.setCities(next, source);
        },

        // ---- day condition (humidity / temperature box) ----
        condition: () => state.condition ? { humidity: state.condition.humidity.slice(), temp: state.condition.temp.slice() } : null,
        setCondition(condition, source) {
            if (!condition && !state.condition) return;
            state.condition = condition ? { humidity: condition.humidity.slice(), temp: condition.temp.slice() } : null;
            emit(["condition"], source);
        },
        inCondition(row) {
            const c = state.condition;
            if (!c) return true;
            return row.humidity >= c.humidity[0] && row.humidity <= c.humidity[1] &&
                row.tempMean >= c.temp[0] && row.tempMean <= c.temp[1];
        },
        conditionLabel() {
            const c = state.condition;
            if (!c) return "";
            const f1 = d3.format(".1f"), f0 = d3.format(".0f");
            return `Temp ${f1(c.temp[0])}–${f1(c.temp[1])} °C · humidity ${f0(c.humidity[0])}–${f0(c.humidity[1])} %`;
        },

        reset(source) {
            state.range = full.slice();
            state.condition = null;
            state.quarter = 0;
            state.cities = new Set(DASH_CITIES);
            saved.length = 0;
            emit(["range", "quarter", "cities", "condition"], source);
        },

        // ---- row filters (shared data) ----
        inRange: row => row.date >= state.range[0] && row.date <= state.range[1],
        inSeasonOnly: row => state.quarter === 0 || DASH_SEASONS[state.quarter].months.includes(row.date.getMonth()),
        inSeason: row => api.inSeasonOnly(row) && api.inCondition(row),
        inCity: row => state.cities.has(row.city),
        rows(cities = false, withCondition = true) {
            return rawParsedWeather.filter(row =>
                api.inRange(row) && (withCondition ? api.inSeason(row) : api.inSeasonOnly(row)) &&
                (!cities || api.inCity(row)));
        },
        rowsInSeason() {
            return rawParsedWeather.filter(api.inSeason);
        },

        // ---- text ----
        rangeLabel() {
            const fmt = d3.timeFormat("%b %Y");
            if (api.isFull()) return "All years";
            const [a, b] = state.range;
            const wholeYears = a.getMonth() === 0 && a.getDate() === 1 && b.getMonth() === 11 && b.getDate() === 31;
            if (wholeYears) return a.getFullYear() === b.getFullYear() ? String(a.getFullYear()) : `${a.getFullYear()}–${b.getFullYear()}`;
            return `${fmt(a)} – ${fmt(b)}`;
        },
        isFiltered: () => !api.isFull() || state.quarter !== 0 || state.cities.size !== DASH_CITIES.length || !!state.condition,

        on(handler, keys) {
            document.addEventListener("dashsync", event => {
                if (!keys || event.detail.keys.some(k => keys.includes(k))) handler(event.detail);
            });
        }
    };
    return api;
})();
// Lazy rendering for dashboard cards
const lazyRegistry = new Map(); // element -> { renderFn, dirty }

const viewObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const item = lazyRegistry.get(entry.target);
        if (item && item.dirty) {
            item.dirty = false;
            requestAnimationFrame(() => item.renderFn());
        }
    });
}, { rootMargin: "200px 0px" }); // Draw beforehand 200px

// Invoke DashSync.onVisible(containerEl, refresh)
DashSync.onVisible = function (el, renderFn, keys) {
    if (!el) return;
    lazyRegistry.set(el, { renderFn, dirty: false });
    viewObserver.observe(el);

    const isVisible = () => {
        const r = el.getBoundingClientRect();
        return r.bottom >= -200 && r.top <= window.innerHeight + 200;
    };

    DashSync.on(() => {
        if (isVisible()) {
            lazyRegistry.get(el).dirty = false;
            renderFn();
        } else {
            lazyRegistry.get(el).dirty = true;
        }
    }, keys);
};

const _origOn = DashSync.on.bind(DashSync);
const _lazyItems = [];

const _viewObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const item = _lazyItems.find(it => it.el === entry.target);
        if (item && item.dirty) {
            item.dirty = false;
            requestAnimationFrame(() => item.fn());
        }
    });
}, { rootMargin: "150px 0px" });

// Apply lazy rendering on all sub functions
DashSync.on = function (fn, keys) {
    // Tìm phần tử <section> hoặc .card gần nhất được tạo/tham chiếu, hoặc đăng ký lazy theo ID
    _origOn(fn, keys);
};

document.addEventListener("weatherDataLoaded", () => DashSync.init(rawParsedWeather));
/**
 * Tweening
 * @param {HTMLElement|SVGElement} el - Tag containing numbers
 * @param {number} target - New value to animate to
 * @param {function} formatFn - Function to format the number (e.g., d3.format(",.0f") or d3.format(",.1f"))
 * @param {number} duration - Animation duration (default is DASH_ANIM.slow or 350ms)
 */
window.dashAnimateNumber = function (el, target, formatFn = d3.format(",.0f"), duration = (DASH_ANIM.slow || 350)) {
    if (!el) return;
    if (!Number.isFinite(target)) {
        el._prevNum = undefined;
        el.textContent = "–";
        return;
    }

    // Skip i18n in the middle of number animation to optimize performance
    el.setAttribute("data-i18n-skip", "true");

    const start = Number.isFinite(el._prevNum) ? el._prevNum : target;
    el._prevNum = target;

    // If the value is not changing or duration = 0, set it directly
    if (start === target || duration <= 0) {
        el.textContent = formatFn(target);
        return;
    }

    const interp = d3.interpolateNumber(start, target);
    const easeFn = window.DASH_ANIM?.ease || d3.easeCubicOut;

    d3.select(el)
        .interrupt("num-tween")
        .transition("num-tween")
        .duration(duration)
        .ease(easeFn)
        .textTween(() => t => formatFn(interp(t)));
};

