// ==UserScript==
// @name         Google AI Studio RTL & Persian Font Fix
// @namespace    https://aistudio.google.com/
// @version      1.0.0
// @description  Per-block automatic RTL (dir="auto") with LTR code blocks, Persian Vazirmatn font, and RTL input box support in Google AI Studio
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
        /* Local-first Vazirmatn alias so locally installed copies win when offline/CSP-restricted */
        @font-face {
            font-family: 'Vazirmatn';
            src: local('Vazirmatn'), local('Vazirmatn Regular');
            font-weight: 400;
            font-style: normal;
            font-display: swap;
        }

        /* Chat prose typography (preserves font-size from easy use or AI Studio defaults) */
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
        ms-prompt-input-wrapper textarea,
        textarea[aria-label*="prompt" i],
        .cdk-overlay-container textarea {
            font-family: ${PERSIAN_FONT_STACK};
        }

        /* Per-block automatic direction & comfortable Persian line-height */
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

        /* Input boxes: auto-align as you type Persian or English */
        ms-prompt-input-wrapper textarea,
        textarea[aria-label*="prompt" i],
        .cdk-overlay-container textarea {
            unicode-bidi: plaintext;
            text-align: start;
            line-height: 1.65;
        }

        /* Keep code blocks & inline code strictly LTR and monospace */
        ms-cmark-node pre,
        ms-cmark-node code,
        ms-cmark-node kbd,
        ms-cmark-node samp,
        ms-code-block,
        ms-code-block * {
            direction: ltr !important;
            unicode-bidi: isolate !important;
            text-align: left !important;
            font-family: ${MONO_FONT_STACK} !important;
        }

        /* Keep Material UI icons untouched */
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
        'ms-prompt-input-wrapper textarea',
        'textarea[aria-label*="prompt" i]',
        '.cdk-overlay-container textarea'
    ].join(', ');

    const CODE_SELECTOR = 'ms-cmark-node pre, ms-cmark-node code, ms-code-block';

    function applyDirAttributes() {
        const proseNodes = document.querySelectorAll(PROSE_SELECTOR);
        for (const el of proseNodes) {
            if (el.closest('pre, code, ms-code-block')) continue;
            if (el.getAttribute('dir') !== 'auto') {
                el.setAttribute('dir', 'auto');
            }
        }

        const codeNodes = document.querySelectorAll(CODE_SELECTOR);
        for (const el of codeNodes) {
            if (el.getAttribute('dir') !== 'ltr') {
                el.setAttribute('dir', 'ltr');
            }
        }
    }

    let rafPending = false;
    function scheduleApply() {
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
            rafPending = false;
            applyDirAttributes();
        });
    }

    function init() {
        injectGoogleFont();
        applyDirAttributes();

        const observer = new MutationObserver(scheduleApply);
        observer.observe(document.body, { childList: true, subtree: true });

        document.addEventListener('input', (e) => {
            if (e.target && e.target.tagName === 'TEXTAREA') {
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