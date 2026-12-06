// Shared motion tokens, reduced-motion guard, transition helpers, and cross-chart rAF batching.
// Loaded right after js/dashboardSync.js and before all chart modules.

const Motion = (() => {
    const mediaQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    let reducedMotion = mediaQuery ? mediaQuery.matches : false;
    if (mediaQuery && mediaQuery.addEventListener) {
        mediaQuery.addEventListener("change", event => {
            reducedMotion = event.matches;
        });
    }

    const DURATIONS = Object.freeze({
        micro: 120,   // tooltips, hover guides, active outlines
        fast: 220,    // bar enter/update/exit, linked highlights, detail fades
        base: 350,    // axis rescaling, line/path morphing, heatmap color interpolation, brush glides
        staggerStep: 14,
        staggerCap: 240
    });

    const EASINGS = Object.freeze({
        standard: d3.easeCubicInOut,
        enter: d3.easeCubicOut,
        exit: d3.easeCubicIn
    });

    const dur = (msOrKey = "base") => {
        if (reducedMotion) return 0;
        if (typeof msOrKey === "string") return DURATIONS[msOrKey] ?? DURATIONS.base;
        return Math.max(0, msOrKey);
    };

    const delay = (index, step = DURATIONS.staggerStep, cap = DURATIONS.staggerCap) => {
        if (reducedMotion) return 0;
        return Math.min(Math.max(0, index) * step, cap);
    };

    const ease = (key = "standard") => EASINGS[key] || EASINGS.standard;

    // Safely interrupt any in-flight named transition before starting a new one.
    function transition(selection, { name = "motion", duration = "base", easing = "standard", delayMs = 0 } = {}) {
        const d = dur(duration);
        const sel = selection.interrupt(name);
        if (d === 0) return sel;
        const tr = sel.transition(name).duration(d).ease(ease(easing));
        return delayMs > 0 ? tr.delay(delayMs) : tr;
    }

    // Batch multiple callbacks onto the exact same requestAnimationFrame tick so cross-chart
    // updates start their transitions simultaneously on the same frame.
    const frameQueue = new Set();
    let frameScheduled = false;

    function scheduleFrame(fn) {
        if (typeof fn !== "function") return;
        frameQueue.add(fn);
        if (frameScheduled) return;
        frameScheduled = true;
        requestAnimationFrame(() => {
            frameScheduled = false;
            const tasks = Array.from(frameQueue);
            frameQueue.clear();
            tasks.forEach(task => {
                try {
                    task();
                } catch (err) {
                    console.error("Motion frame task error:", err);
                }
            });
        });
    }

    // Token factory for guarding async / transition.on("end") callbacks against superseding updates.
    function createTokenGuard() {
        let current = 0;
        return {
            next: () => ++current,
            isCurrent: token => token === current
        };
    }

    return {
        DURATIONS,
        EASINGS,
        isReduced: () => reducedMotion,
        dur,
        delay,
        ease,
        transition,
        scheduleFrame,
        createTokenGuard
    };
})();
