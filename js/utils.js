const parseDateYYYYMMDD = d3.timeParse("%Y-%m-%d")
const DASH_ANIM = (() => {
    const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const scale = ms => (mq && mq.matches ? 0 : ms);
    return {
        get reduced() { return !!(mq && mq.matches); },
        get slow() { return scale(1500); },        // axis, line, bar update
        get duration() { return scale(750); },   // axis, line, bar update
        get fast() { return scale(500); },       // bar enter/exit, panel enter
        get micro() { return scale(120); },      // tooltip, highlight
        ease: d3.easeCubicOut,
        easeInOut: d3.easeCubicInOut,
        stagger: (i, step = 12, cap = 220) => scale(Math.min(i * step, cap))
    };
})();

// Fade-in + Slide drill-down. Call after the new content has been rendered.
function dashEnter(node) {
    if (!node || DASH_ANIM.reduced) return;
    node.classList.remove("dash-panel-enter");
    void node.offsetWidth;                      // restart animation
    node.classList.add("dash-panel-enter");
    node.addEventListener("animationend", () => node.classList.remove("dash-panel-enter"), { once: true });
}