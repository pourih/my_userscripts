// ==UserScript==
// @name         Google AI Studio RTL & Persian Font Fix
// @namespace    https://aistudio.google.com/
// @version      1.0.7
// @description  Per-block automatic RTL (handling ms-cmark-node wrapped ol/ul list markers) with LTR code blocks, Persian Vazirmatn font (chat, inputs, v3 header titles & sidebar), and incremental DOM updates
// @match        https://aistudio.google.com/*
// @grant        GM_addStyle
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const FONT_LINK_ID = 'aistudio-vazirmatn-font-link';
    const PERSIAN_FONT_STACK = "'Vazirmatn', 'Noto Naskh Arabic', 'Tahoma', system-ui, -apple-system, sans-serif";
    const UI_PERSIAN_FALLBACK_STACK = "'Inter', 'Google Sans', 'Roboto', 'Vazirmatn', 'Noto Naskh Arabic', 'Tahoma', system-ui, sans-serif";
    const MONO_FONT_STACK = "'JetBrains Mono', 'Fira Code', 'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

    function injectGoogleFont() {
        if (document.getElementById(FONT_LINK_ID)) return;
        const link = document.createElement('link');
        link.id = FONT_LINK_ID;
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap';
        (document.head || document.documentElement).appendChild(link);
    }

    GM_addStyle(`
        @font-face {
            font-family: 'Vazirmatn';
            src: local('Vazirmatn'), local('Vazirmatn Regular');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
        }

        /* Global UI fallback: Latin stays Inter/Roboto, Persian text in v3 headers, titles, buttons & sidebar uses Vazirmatn */
        body,
        h1, h2, h3, h4, h5, p, span, a, label, button, input, li, td, th {
            font-family: ${UI_PERSIAN_FALLBACK_STACK} !important;
        }

        /* Chat prose & all textareas use Vazirmatn directly */
        ms-cmark-node,
        ms-cmark-node p,
        ms-cmark-node li,
        ms-cmark-node h1,
        ms-cmark-node h2,
        ms-cmark-node h3,
        ms-cmark-node h4,
        ms-cmark-node h5,
        ms-cmark-node h6,
        ms-cmark-node blockquote,
        ms-cmark-node td,
        ms-cmark-node th,
        textarea,
        [contenteditable="true"] {
            font-family: ${PERSIAN_FONT_STACK} !important;
        }

        ms-cmark-node p,
        ms-cmark-node li,
        ms-cmark-node h1,
        ms-cmark-node h2,
        ms-cmark-node h3,
        ms-cmark-node h4,
        ms-cmark-node h5,
        ms-cmark-node h6,
        ms-cmark-node blockquote,
        ms-cmark-node td,
        ms-cmark-node th {
            unicode-bidi: plaintext;
            text-align: start;
            line-height: 1.75;
        }

        /* Flip list containers, intermediate <ms-cmark-node> wrappers, and <li> items to RTL */
        ms-cmark-node ol[dir="rtl"],
        ms-cmark-node ul[dir="rtl"] {
            direction: rtl !important;
            padding-left: 0 !important;
            padding-right: 2em !important;
            padding-inline-start: 2em !important;
            padding-inline-end: 0 !important;
            text-align: right !important;
        }

        ms-cmark-node ol[dir="rtl"] ms-cmark-node,
        ms-cmark-node ul[dir="rtl"] ms-cmark-node,
        ms-cmark-node ol[dir="rtl"] li,
        ms-cmark-node ul[dir="rtl"] li,
        ms-cmark-node li[dir="rtl"] {
            direction: rtl !important;
            text-align: right !important;
        }

        ms-cmark-node ol[dir="ltr"],
        ms-cmark-node ul[dir="ltr"] {
            direction: ltr !important;
            padding-left: 2em !important;
            padding-right: 0 !important;
            padding-inline-start: 2em !important;
            padding-inline-end: 0 !important;
            text-align: left !important;
        }

        ms-cmark-node ol[dir="ltr"] ms-cmark-node,
        ms-cmark-node ul[dir="ltr"] ms-cmark-node,
        ms-cmark-node ol[dir="ltr"] li,
        ms-cmark-node ul[dir="ltr"] li,
        ms-cmark-node li[dir="ltr"] {
            direction: ltr !important;
            text-align: left !important;
        }

        textarea,
        input[type="text"],
        input:not([type]),
        [contenteditable="true"],
        [class*="title" i]:not(mat-icon):not(.material-symbols-outlined):not(.google-symbols) {
            unicode-bidi: plaintext !important;
            text-align: start !important;
        }

        textarea,
        [contenteditable="true"] {
            line-height: 1.65;
        }

        /* Keep code blocks & inline code strictly LTR and monospace */
        ms-cmark-node pre,
        ms-cmark-node code,
        ms-cmark-node kbd,
        ms-cmark-node samp,
        ms-code-block,
        ms-code-block *,
        ms-code-block textarea {
            direction: ltr !important;
            unicode-bidi: isolate !important;
            text-align: left !important;
            font-family: ${MONO_FONT_STACK} !important;
        }

        /* Restore Material icon fonts */
        .material-symbols-outlined,
        .material-icons,
        .google-symbols,
        mat-icon,
        mat-icon *,
        .mat-icon,
        .mat-icon * {
            font-family: 'Material Symbols Outlined', 'Material Icons', 'Google Symbols' !important;
            direction: ltr !important;
        }
    `);

    const PROSE_SELECTOR = [
        'ms-cmark-node p',
        'ms-cmark-node h1',
        'ms-cmark-node h2',
        'ms-cmark-node h3',
        'ms-cmark-node h4',
        'ms-cmark-node h5',
        'ms-cmark-node h6',
        'ms-cmark-node blockquote',
        'ms-cmark-node td',
        'ms-cmark-node th',
        'textarea',
        'input[type="text"]',
        'input:not([type])',
        '[contenteditable="true"]',
        '[class*="title" i]:not(mat-icon):not(.material-symbols-outlined):not(.google-symbols)'
    ].join(', ');

    const LIST_SELECTOR = 'ms-cmark-node ol, ms-cmark-node ul';
    const CODE_SELECTOR = 'ms-cmark-node pre, ms-cmark-node code, ms-code-block';

    const RTL_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
    const LTR_CHAR_RE = /[A-Za-z]/g;
    const FIRST_STRONG_RE = /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]|[A-Za-z])/;

    function detectListDirection(listEl) {
        let rtl = 0;
        let ltr = 0;
        let firstStrongIsRtl = null;

        const walker = document.createTreeWalker(listEl, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                const p = node.parentElement;
                if (p && p.closest('pre, code, ms-code-block')) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });

        let n;
        while ((n = walker.nextNode())) {
            const s = n.nodeValue;
            if (!s) continue;
            if (firstStrongIsRtl === null) {
                const first = s.match(FIRST_STRONG_RE);
                if (first) firstStrongIsRtl = RTL_CHAR_RE.test(first[1]);
                RTL_CHAR_RE.lastIndex = 0;
            }
            const r = s.match(RTL_CHAR_RE);
            const l = s.match(LTR_CHAR_RE);
            if (r) rtl += r.length;
            if (l) ltr += l.length;
        }

        if (rtl === 0) return 'ltr';
        return (firstStrongIsRtl || rtl * 3 >= ltr) ? 'rtl' : 'ltr';
    }

    function applyListDirection(listEl) {
        const dir = detectListDirection(listEl);
        if (listEl.getAttribute('dir') !== dir) listEl.setAttribute('dir', dir);

        const items = listEl.querySelectorAll(':scope > li, :scope > ms-cmark-node, :scope > ms-cmark-node > li');
        for (const item of items) {
            if (item.getAttribute('dir') !== dir) {
                item.setAttribute('dir', dir);
            }
        }
    }

    function applyDirToSubtree(root) {
        if (!root || root.nodeType !== 1) return;

        if (root.matches && root.matches(CODE_SELECTOR)) {
            if (root.getAttribute('dir') !== 'ltr') root.setAttribute('dir', 'ltr');
        } else if (root.matches && root.matches(LIST_SELECTOR)) {
            applyListDirection(root);
        } else if (root.matches && root.matches(PROSE_SELECTOR) && !root.closest('pre, code, ms-code-block, mat-icon')) {
            if (root.getAttribute('dir') !== 'auto') root.setAttribute('dir', 'auto');
        }

        const listNodes = root.querySelectorAll(LIST_SELECTOR);
        for (const list of listNodes) {
            applyListDirection(list);
        }

        const proseNodes = root.querySelectorAll(PROSE_SELECTOR);
        for (const el of proseNodes) {
            if (!el.closest('pre, code, ms-code-block, mat-icon') && el.getAttribute('dir') !== 'auto') {
                el.setAttribute('dir', 'auto');
            }
        }

        const codeNodes = root.querySelectorAll(CODE_SELECTOR);
        for (const el of codeNodes) {
            if (el.getAttribute('dir') !== 'ltr') {
                el.setAttribute('dir', 'ltr');
            }
        }
    }

    function init() {
        injectGoogleFont();
        applyDirToSubtree(document.body);

        const pendingRoots = new Set();
        let rafPending = false;

        const observer = new MutationObserver((mutations) => {
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node.nodeType === 1) {
                        pendingRoots.add(node);
                        const parentList = node.closest?.('ol, ul');
                        if (parentList) pendingRoots.add(parentList);
                    } else if (node.nodeType === 3) {
                        const parentList = m.target?.closest?.('ol, ul');
                        if (parentList) pendingRoots.add(parentList);
                    }
                }
            }
            if (pendingRoots.size > 0 && !rafPending) {
                rafPending = true;
                requestAnimationFrame(() => {
                    rafPending = false;
                    for (const root of pendingRoots) {
                        if (root.isConnected) applyDirToSubtree(root);
                    }
                    pendingRoots.clear();
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        document.addEventListener('input', (e) => {
            if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.isContentEditable) && e.target.getAttribute('dir') !== 'auto') {
                e.target.setAttribute('dir', 'auto');
            }
        }, true);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
