// Language switch (Vietnamese / English) for the whole dashboard.
//
// How it works
//   The charts write English text into the page (HTML, d3 .text(), tooltips, aria-labels ...).
//   This file translates that text into Vietnamese at the DOM level, so no chart code has to change:
//     - when the language is switched, every text node / label on the page is translated or restored;
//     - a MutationObserver translates everything the charts draw afterwards (tooltips, redraws, drill-downs).
//   The English original of every changed node is kept, so switching back restores it exactly.
//   The dictionary is in js/i18n-vi.js. Choice is remembered in localStorage ("dashLang").
//
// Console helpers: I18n.setLang("vi" | "en"), I18n.lang(), I18n.t("text"), I18n.missing().

(function (root) {
    "use strict";

    const WS = /\s+/g;
    const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    // ---------------------------------------------------------------- translator (pure, no DOM)
    function createTranslator(dict) {
        const exact = new Map(Object.entries(dict.exact));
        const cache = new Map();
        const missing = new Set();

        // {n...} = number-like (no letters, at least one digit); any other {x} = any text.
        // More literal text = more specific: such patterns are tried first.
        const literalLength = en => en instanceof RegExp ? 1e6 : en.replace(/\{\w+\}/g, "").length;
        const ordered = dict.patterns.map((entry, index) => ({ entry, index }))
            .sort((x, y) => literalLength(y.entry[0]) - literalLength(x.entry[0]) || x.index - y.index)
            .map(x => x.entry);

        const patterns = ordered.map(([en, vi]) => {
            if (en instanceof RegExp) return { re: en, fn: vi };
            const names = [];
            const source = escapeRe(en).replace(/\\\{(\w+)\\\}/g, (_, name) => {
                names.push(name);
                return name[0] === "n" || name[0] === "m" ? "([^A-Za-z]*\\d[^A-Za-z]*?)" : "((?:(?!\\.\\s+[A-Z])[\\s\\S])*?)";
            });
            return { re: new RegExp("^" + source + "$"), names, vi };
        });

        const terms = dict.terms.slice().sort((a, b) => b[0].length - a[0].length).map(([en, vi]) => ({
            re: new RegExp(/^\w/.test(en) ? "\\b" + escapeRe(en) + "\\b" : escapeRe(en), "g"), vi
        }));

        const englishLeft = /\b(the|of|and|for|in|to|days?|selected|show(ing)?|click|select|rainfall|temperature|humidity|sunshine|year|month|rain|filter|filters|data|no|all)\b/i;

        // Keep the spaces around a text, translate the middle part.
        function t(raw, depth = 0) {
            if (!raw || depth > 6) return raw;
            const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
            if (!m[2]) return raw;
            return m[1] + core(m[2].replace(WS, " "), depth) + m[3];
        }

        function core(s, depth) {
            const hit = cache.get(s);
            if (hit !== undefined) return hit;
            const out = compute(s, depth);
            if (depth === 0) cache.set(s, out);
            return out;
        }

        // exact -> pattern -> split on " · " / sentences -> loose terms
        function leaf(s, depth) {
            if (exact.has(s)) return { out: exact.get(s), hit: true };
            if (!/[A-Za-z]{3,}/.test(s)) return { out: s, hit: true };          // numbers, symbols, units only
            for (const p of patterns) {
                const m = p.re.exec(s);
                if (!m) continue;
                if (p.fn) return { out: p.fn(m, x => t(x, depth + 1)), hit: true };
                const vals = {};
                p.names.forEach((name, i) => { vals[name] = t(m[i + 1], depth + 1); });
                return {
                    out: p.vi.replace(/\{(\w+)\}/g, (_, k, offset) => {
                        const value = vals[k] ?? "";
                        return offset > 0 && /^Tháng/.test(value) ? "t" + value.slice(1) : value;   // mid-sentence month
                    }),
                    hit: true
                };
            }
            return { out: s, hit: false };
        }

        function loose(s) {
            let out = s;
            for (const term of terms) out = out.replace(term.re, term.vi);
            if (out !== s && /^[A-Z]/.test(s) && /^[a-zà-ỹ]/.test(out)) out = out[0].toUpperCase() + out.slice(1);
            return out;
        }

        function compute(s, depth) {
            const first = leaf(s, depth);
            if (first.hit) return first.out;

            const sentences = s.split(/(?<=[.!?])\s+(?=[A-Z0-9“‘(])/);
            if (sentences.length > 1) return sentences.map(part => t(part, depth + 1)).join(" ");
            for (const sep of [" · ", " — "]) {
                if (s.includes(sep)) return s.split(sep).map(part => t(part, depth + 1)).join(sep);
            }

            const out = loose(s);
            if (out === s || englishLeft.test(out.replace(/[À-ỹ]\S*/g, ""))) missing.add(s);
            return out;
        }

        return { t, missing: () => Array.from(missing).sort(), clearMissing: () => missing.clear() };
    }

    if (typeof module !== "undefined") module.exports = { createTranslator };
    if (typeof document === "undefined") return;

    // ---------------------------------------------------------------- DOM layer
    const STORAGE_KEY = "dashLang";
    const ATTRS = ["aria-label", "title", "placeholder", "alt"];
    const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "CANVAS"]);
    const dictionary = typeof I18N_VI !== "undefined" ? I18N_VI : root.I18N_VI;
    const translator = createTranslator(dictionary);

    const textState = new WeakMap();   // Text node -> { en, vi }
    const attrState = new WeakMap();   // Element   -> { attr: { en, vi } }
    const htmlState = new WeakMap();   // Element   -> original innerHTML
    let lang = "en";
    let observer = null;

    function readStored() {
        try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
    }
    function store(value) {
        try { localStorage.setItem(STORAGE_KEY, value); } catch (e) { /* private mode: ignore */ }
    }

    const skipped = node => {
        const parent = node.nodeType === 1 ? node : node.parentElement;
        return !parent || SKIP_TAGS.has(parent.tagName) || !!parent.closest("[data-i18n-skip], [data-i18n-html]");
    };

    function translateText(node) {
        if (!node || !node.data) return;
        let raw = node.data;
        let trimmed = raw.trim();
        if (!trimmed) return;

        const ofMatch = trimmed.match(/^([\d,.]+)\s+of\s+([\d,.]+)$/);
        if (ofMatch) {
            const viText = `${ofMatch[1]} / ${ofMatch[2]}`;
            node.data = raw.replace(trimmed, viText);
            // Lưu trạng thái để có thể khôi phục khi chuyển lại sang tiếng Anh
            textState.set(node, { en: raw, vi: node.data });
            return;
        }
        if (skipped(node)) return;
        const state = textState.get(node);
        if (state && node.data === state.vi) return;       // already ours
        const en = node.data;
        const vi = translator.t(en);
        if (vi !== en) {
            textState.set(node, { en, vi });
            node.data = vi;
        } else if (state) {
            textState.delete(node);
        }
    }

    function translateAttr(el, attr) {
        const current = el.getAttribute(attr);
        if (!current) return;
        const states = attrState.get(el) || {};
        if (states[attr] && current === states[attr].vi) return;
        const vi = translator.t(current);
        if (vi !== current) {
            states[attr] = { en: current, vi };
            attrState.set(el, states);
            el.setAttribute(attr, vi);
        }
    }

    function translateHtmlElement(el) {
        const key = el.getAttribute("data-i18n-html");
        const vi = dictionary.html && dictionary.html[key];
        if (!vi) return;
        if (!htmlState.has(el)) htmlState.set(el, el.innerHTML);
        el.innerHTML = vi;
    }

    const SVG_SHAPE_TAGS = new Set(["PATH", "RECT", "CIRCLE", "ELLIPSE", "LINE", "POLYLINE", "POLYGON"]);

    function translateTree(node) {
        if (!node) return;
        if (node.nodeType === Node.TEXT_NODE) {
            translateText(node);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName ? node.tagName.toUpperCase() : "";
        if (SKIP_TAGS.has(tag) || SVG_SHAPE_TAGS.has(tag)) return;

        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        texts.forEach(translateText);

        const selector = ATTRS.map(a => `[${a}]`).join(",");
        if (node.matches(selector)) ATTRS.forEach(a => translateAttr(node, a));
        node.querySelectorAll(selector).forEach(el => {
            if (!el.closest("[data-i18n-skip]")) ATTRS.forEach(a => translateAttr(el, a));
        });
        if (node.matches("[data-i18n-html]")) translateHtmlElement(node);
        node.querySelectorAll("[data-i18n-html]").forEach(translateHtmlElement);
    }

    function restoreTree(node) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const n = walker.currentNode;
            const state = textState.get(n);
            if (state && n.data === state.vi) n.data = state.en;
            textState.delete(n);
        }
        const selector = ATTRS.map(a => `[${a}]`).join(",");
        node.querySelectorAll(selector).forEach(el => {
            const states = attrState.get(el);
            if (!states) return;
            Object.keys(states).forEach(attr => {
                if (el.getAttribute(attr) === states[attr].vi) el.setAttribute(attr, states[attr].en);
            });
            attrState.delete(el);
        });
        node.querySelectorAll("[data-i18n-html]").forEach(el => {
            if (htmlState.has(el)) { el.innerHTML = htmlState.get(el); htmlState.delete(el); }
        });
    }

    let pendingNodes = new Set();
    let pendingAttrs = [];
    let flushScheduled = false;

    function flushMutations() {
        flushScheduled = false;
        if (lang !== "vi") {
            pendingNodes.clear();
            pendingAttrs = [];
            return;
        }
        for (let i = 0; i < pendingAttrs.length; i++) {
            const { target, attr } = pendingAttrs[i];
            if (target.isConnected && !target.closest("[data-i18n-skip]")) {
                translateAttr(target, attr);
            }
        }
        pendingNodes.forEach(node => {
            if (node.isConnected) translateTree(node);
        });
        pendingNodes.clear();
        pendingAttrs = [];
        if (observer) observer.takeRecords();
    }

    function onMutations(records) {
        if (lang !== "vi") return;
        for (let i = 0; i < records.length; i++) {
            const record = records[i];
            if (record.type === "characterData") {
                pendingNodes.add(record.target);
            } else if (record.type === "attributes") {
                pendingAttrs.push({ target: record.target, attr: record.attributeName });
            } else {
                for (let j = 0; j < record.addedNodes.length; j++) {
                    pendingNodes.add(record.addedNodes[j]);
                }
            }
        }
        if (!flushScheduled && (pendingNodes.size || pendingAttrs.length)) {
            flushScheduled = true;
            queueMicrotask(flushMutations);
        }
    }

    function updateToggle() {
        const button = document.getElementById("langToggle");
        if (!button) return;
        button.dataset.lang = lang;
        button.setAttribute("aria-checked", String(lang === "en"));   // knob right = EN, knob left = VN
    }

    function setLang(next, persist = true) {
        if (next !== "vi" && next !== "en") return;
        const changed = next !== lang;
        lang = next;
        document.documentElement.lang = lang;
        if (persist) store(lang);
        updateToggle();
        if (changed || lang === "vi") {
            if (lang === "vi") translateTree(document.documentElement);
            else restoreTree(document.documentElement);
            if (observer) observer.takeRecords();
        }
        if (changed) document.dispatchEvent(new CustomEvent("languagechange", { detail: { lang } }));
    }

    function init() {
        observer = new MutationObserver(onMutations);
        observer.observe(document.documentElement, {
            childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ATTRS
        });

        const button = document.getElementById("langToggle");
        if (button) {
            button.addEventListener("click", () => setLang(lang === "en" ? "vi" : "en"));
            // Arrow keys also move the knob: left = VN, right = EN.
            button.addEventListener("keydown", event => {
                if (event.key === "ArrowLeft") { event.preventDefault(); setLang("vi"); }
                if (event.key === "ArrowRight") { event.preventDefault(); setLang("en"); }
            });
        }
        const fromUrl = new URLSearchParams(location.search).get("lang");
        const initial = fromUrl === "vi" || fromUrl === "en" ? fromUrl : readStored();
        setLang(initial === "vi" ? "vi" : "en", false);
    }

    root.I18n = {
        setLang,
        lang: () => lang,
        t: text => (lang === "vi" ? translator.t(text) : text),
        missing: () => translator.missing()
    };

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})(typeof window !== "undefined" ? window : globalThis);
