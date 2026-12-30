// ==UserScript==
// @name         Google AI Studio RTL & Persian Font Fix
// @namespace    https://aistudio.google.com/
// @version      1.0.2
// @description  Per-block automatic RTL (dir="auto") with LTR code blocks, Persian Vazirmatn font (including input boxes), and zero full-DOM rescanning
// @match        https://aistudio.google.com/*
// @grant        GM_addStyle
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const FONT_LINK_ID = 'aistudio-vazirmatn-font-link';
    const PERSIAN_FONT_STACK = "'Vazirmatn', 'Noto Naskh Arabic', 'Tahoma', system-ui, -apple-system, sans-serif";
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

        /* Chat prose & all prompt/system textareas (!important overrides Angular Material scoped font rules) */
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

        textarea,
        [contenteditable="true"] {
            unicode-bidi: plaintext !important;
            text-align: start !important;
            line-height: 1.65;
        }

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

        .material-symbols-outlined,
        .material-icons,
        .google-symbols,
        mat-icon {
            font-family: 'Material Symbols Outlined', 'Material Icons', 'Google Symbols' !important;
            direction: ltr !important;
        }
    `);

    const PROSE_SELECTOR = [
        'ms-cmark-node p',
        'ms-cmark-node li',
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
        '[contenteditable="true"]'
    ].join(', ');

    const CODE_SELECTOR = 'ms-cmark-node pre, ms-cmark-node code, ms-code-block';

    function applyDirToSubtree(root) {
        if (!root || root.nodeType !== 1) return;

        if (root.matches && root.matches(CODE_SELECTOR)) {
            if (root.getAttribute('dir') !== 'ltr') root.setAttribute('dir', 'ltr');
        } else if (root.matches && root.matches(PROSE_SELECTOR) && !root.closest('pre, code, ms-code-block')) {
            if (root.getAttribute('dir') !== 'auto') root.setAttribute('dir', 'auto');
        }

        const proseNodes = root.querySelectorAll(PROSE_SELECTOR);
        for (const el of proseNodes) {
            if (!el.closest('pre, code, ms-code-block') && el.getAttribute('dir') !== 'auto') {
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
                    if (node.nodeType === 1) pendingRoots.add(node);
                }
            }
            if (pendingRoots.size > 0 && !rafPending) {
                rafPending = true;
                requestAnimationFrame(() => {
                    rafPending = false;
                    for (const root of pendingRoots) {
                        applyDirToSubtree(root);
                    }
                    pendingRoots.clear();
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        document.addEventListener('input', (e) => {
            if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) && e.target.getAttribute('dir') !== 'auto') {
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
