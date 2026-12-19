// ==UserScript==
// @name         Auto RTL/LTR BiDi, Vazirmatn & AI Studio UI Fixes
// @namespace    bidi-auto-direction-fix
// @version      4.1.2
// @description  First-strong-letter BiDi directionality, lazy Vazirmatn font strictly for Persian text, Tencent AI Studio & DeepSeek support, and Google AI Studio lag-fix CSS, full-height inline turn editor, Run settings guard, and new-chat defaults persistence.
// @match        https://aistudio.google.com/*
// @match        https://gemini.google.com/*
// @match        https://aistudio.tencent.ai/*
// @match        https://chat.deepseek.com/*
// @match        https://together.ai/*
// @match        https://*.together.ai/*
// @match        https://*.together.xyz/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      cdn.jsdelivr.net
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_VERSION = '4.1.2';
  const LOG_PREFIX = '[BiDi/AIStudio]';
  // Set true to trace high-frequency DOM/BiDi/editor operations, or set:
  // localStorage.setItem('bidi_aistudio_debug_verbose', '1')
  const DEBUG_VERBOSE = false;
  const DEBUG_VERBOSE_STORAGE_KEY = 'bidi_aistudio_debug_verbose';

  const IS_AISTUDIO = location.hostname === 'aistudio.google.com';
  const IS_TENCENT_AISTUDIO = location.hostname === 'aistudio.tencent.ai';
  const IS_DEEPSEEK = location.hostname === 'chat.deepseek.com';
  const IS_REACT_CHAT = IS_TENCENT_AISTUDIO || IS_DEEPSEEK;
  const wordSet = (str) => new Set(str.split(' '));

  // Editable AI Studio selector/label block for new-chat defaults persistence.
  // Update these if Google changes AI Studio's markup or labels.
  const AISTUDIO_DEFAULTS_CONFIG = {
    storeKey: 'aistudio_new_chat_defaults_v1',
    applyDelayMs: 650,
    readyTimeoutMs: 25000,
    existingPanelWaitMs: 2500,
    toggleBtnWaitMs: 8000,
    panelOpenWaitMs: 8000,
    emptyDefaultsMaxRetries: 3,
    emptyDefaultsRetryDelayMs: 500,
    maxApplyRetries: 2,
    applyRetryDelayMs: 1000,
    rescheduleDelayMs: 150,
    captureCooldownMs: 450,
    sysInstrDebounceMs: 350,
    selectors: {
      runSettingsPanel: 'ms-run-settings',
      rightSidePanel: 'ms-right-side-panel',
      toggleRunSettingsBtn: 'button[aria-label="Toggle run settings panel"], button.runsettings-toggle-button, button[aria-label*="run settings" i]:not([aria-label*="close" i])',
      modelSelector: 'ms-model-selector',
      modelRowPrefix: 'model-carousel-row-',
      modelSearchInput: 'input[aria-label="Search"], input[placeholder*="search for a model" i]',
      modelClosePanelBtn: 'button[aria-label="Close panel"]',
      thinkingSelect: 'ms-thinking-level-setting mat-select, ms-thinking-budget-setting mat-select, mat-select[aria-label*="thinking" i]',
      selectPanel: '.mat-mdc-select-panel',
      selectOption: 'mat-option',
      systemInstructionsPanel: 'ms-system-instructions-panel, ms-system-instructions',
      systemInstructionsCardBtn: 'button[data-test-system-instructions-card], button.system-instructions-card',
      systemInstructionsPreview: '.subtitle',
      systemInstructionsTextarea: 'textarea[aria-label*="system instruction" i], textarea[placeholder*="system instruction" i], textarea[placeholder*="tone and style" i]',
      switchBtn: 'button[role="switch"]'
    },
    skipToolRe: /\b(structured\s*outputs?|function\s*calling)\b/i
  };

  let verboseFromStorage = false;
  const logThrottleTimestamps = new Map();

  function refreshVerboseFlag() {
    try {
      const val = window.localStorage?.getItem(DEBUG_VERBOSE_STORAGE_KEY);
      verboseFromStorage = val === '1' || val === 'true';
    } catch {
      verboseFromStorage = false;
    }
  }

  function isVerboseEnabled() {
    return DEBUG_VERBOSE || verboseFromStorage;
  }

  function formatError(err) {
    if (!err) return String(err);
    if (err instanceof Error) return err.message || err.name;
    return String(err);
  }

  function shouldLogThrottled(key, cooldownMs = 5000) {
    const now = performance.now();
    const prev = logThrottleTimestamps.get(key) || 0;
    if (now - prev < cooldownMs) return false;
    logThrottleTimestamps.set(key, now);
    return true;
  }

  function logInfo(scope, message, data) {
    if (data !== undefined) console.info(`${LOG_PREFIX} [${scope}] ${message}`, data);
    else console.info(`${LOG_PREFIX} [${scope}] ${message}`);
  }

  function logWarn(scope, message, data) {
    if (data !== undefined) console.warn(`${LOG_PREFIX} [${scope}] ${message}`, data);
    else console.warn(`${LOG_PREFIX} [${scope}] ${message}`);
  }

  function logVerbose(scope, message, data) {
    if (!isVerboseEnabled()) return;
    if (data !== undefined) console.info(`${LOG_PREFIX} [verbose:${scope}] ${message}`, data);
    else console.info(`${LOG_PREFIX} [verbose:${scope}] ${message}`);
  }

  refreshVerboseFlag();

  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const hasExportFn = typeof exportFunction === 'function';
  const exportFn = (fn, target = pageWin, opts) => (hasExportFn ? exportFunction(fn, target, opts) : fn);

  const FIRST_LETTER_RE = /\p{L}/u;
  const ALL_LETTERS_RE = /\p{L}/gu;
  const RTL_LETTER_RE = /[\u05D0-\u05F2\u0620-\u064A\u066E-\u06D5\u06E5-\u06E6\u06EE-\u06EF\u06FA-\u06FC\u06FF\u0710-\u074F\u0750-\u077F\u0780-\u07B1\u07C0-\u07FA\u0800-\u082D\u0840-\u085B\u0870-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1E94F}\u{1EE00}-\u{1EEFF}]/u;
  const RTL_LETTER_GLOBAL_RE = new RegExp(RTL_LETTER_RE.source, 'gu');
  const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const PERSIAN_MARKER_RE = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06C0\u06F0-\u06F9\u200C]/;
  const ARABIC_ONLY_RE = /[\u0629\u0643\u0649\u064A\u0660-\u0669]/;

  const FONT_FAMILY_NAME = 'VazirmatnFA';
  const ARABIC_UNICODE_RANGE = 'U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200D, U+25CC, U+FB50-FDFF, U+FE70-FEFF';
  const FONT_RETRY_COOLDOWN_MS = 30000;
  const VAZIR_FONT_URLS = [
    'https://cdn.jsdelivr.net/npm/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2',
    'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/variable/Vazirmatn[wght].woff2'
  ];

  const STYLE_ID = 'userscript-bidi-auto-fix-style';
  const FONT_STYLE_ID = 'userscript-vazirmatn-font-face-style';
  const AISTUDIO_STYLE_ID = 'userscript-aistudio-ui-style';
  const CHAT_CONTENT_SELECTOR = 'ms-cmark-node, ms-text-chunk, ms-chat-turn, message-content, model-response, model-thoughts, user-query, user-query-content, .hyc-content-text, .hyc-content-md, .hyc-common-markdown, .cherry-previewer, .ds-markdown, .ds-collapsible-text';
  const ICON_SELECTOR = 'mat-icon, .material-icons, .material-symbols-outlined, .material-symbols-rounded, .google-symbols, .t-icon, .ds-icon';
  const PROMPT_COMPOSER_SELECTOR = 'ms-prompt-box, ms-prompt-input-wrapper';

  // :is(*, #__bidi) boosts specificity to ID level without requiring #__bidi to match.
  const CSS_RULES = `
    :is([dir="auto"]:dir(rtl), [dir="rtl"]):is(*, #__bidi) {
      direction: rtl !important;
    }
    :is([dir="auto"]:dir(ltr), [dir="ltr"]):is(*, #__bidi) {
      direction: ltr !important;
    }
    :is(textarea, input, [contenteditable])[dir="auto"]:is(*, #__bidi),
    [contenteditable] :is(p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre):is(*, #__bidi),
    div[dir="auto"]:not([role="button"], .text-center, [align="center"]):is(*, #__bidi) {
      unicode-bidi: plaintext !important;
      text-align: start !important;
    }
    [contenteditable][data-bidi-fa="1"] :is(p, div, li, span):not(.google-symbols, .mat-icon, .t-icon, .ds-icon):is(*, #__bidi) {
      font-family: inherit !important;
    }
    :is(code-block, code-block .code-block-decoration):is(*, #__bidi) {
      direction: ltr !important;
      text-align: left !important;
    }
    :is(pre, pre code, pre code > :is(div, span.line)):is(*, #__bidi) {
      direction: ltr !important;
      unicode-bidi: plaintext !important;
      text-align: start !important;
    }
    code:is([dir="ltr"], [dir="rtl"]):not(pre code):is(*, #__bidi) {
      unicode-bidi: isolate !important;
    }
    :is(ul, ol)[dir="rtl"]:not(:has(> li[dir="ltr"])):is(*, #__bidi) {
      padding-inline: 1.75em 0 !important;
    }
    :is(ul, ol):has(> li[dir="rtl"]):has(> li[dir="ltr"]):is(*, #__bidi) {
      padding-inline: 1.75em !important;
    }
  `;

  const AISTUDIO_CSS_RULES = `
    /* Lag-fix rules adapted from fix-aistudio-lag (by xgloom) */
    *, *::before, *::after {
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      scroll-behavior: auto !important;
    }
    /* Full-height inline editor for ms-chat-turn only (leaves bottom prompt composer untouched) */
    ms-chat-turn:has(textarea, [contenteditable="true"]) {
      overflow: visible !important;
      max-height: none !important;
    }
    ms-chat-turn :is(ms-autosize-textarea, ms-chunk-editor, .chunk-editor-main):has(textarea),
    ms-chat-turn div:has(> ms-autosize-textarea),
    ms-chat-turn div:has(> textarea) {
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
    ms-chat-turn ms-autosize-textarea::after {
      max-height: none !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
    }
    ms-chat-turn textarea {
      max-height: none !important;
      overflow-y: hidden !important;
      overflow-x: hidden !important;
      box-sizing: border-box !important;
      padding-top: 6px !important;
      padding-bottom: 18px !important;
      resize: none !important;
    }
    ms-chat-turn [contenteditable="true"] {
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
  `;

  const IGNORED_TAGS = wordSet('SCRIPT STYLE NOSCRIPT TEMPLATE SVG CANVAS VIDEO AUDIO IFRAME MAT-ICON MJX-CONTAINER MATH MATH-BLOCK MATH-INLINE');
  const IGNORED_CLASSES = 'material-icons material-symbols-outlined material-symbols-rounded material-symbols-sharp google-symbols google-material-icons mat-icon t-icon ds-icon ds-lottie-toggle-icon ds-markdown-cite ds-focus-ring katex MathJax math-block math-inline cdk-visually-hidden sr-only ql-clipboard hy-cherry-markdown__loading-dot'.split(' ');
  const IGNORED_SELECTOR = [...[...IGNORED_TAGS].map((t) => t.toLowerCase()), ...IGNORED_CLASSES.map((c) => `.${c}`)].join(', ');
  const INLINE_CODE_TAGS = wordSet('CODE KBD SAMP VAR');
  const BLOCK_BOUNDARY_TAGS = wordSet('P H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE TABLE THEAD TBODY TFOOT TR TD TH CAPTION DIV SECTION ARTICLE ASIDE HEADER FOOTER NAV MAIN DL DT DD FIGURE FIGCAPTION DETAILS SUMMARY HR FORM FIELDSET');
  const BLOCK_DESCENDANT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, table, div, section, article, aside, header, footer, nav, main, form, fieldset';
  const STRUCTURAL_TEXT_TAGS = wordSet('P H1 H2 H3 H4 H5 H6 LI UL OL BLOCKQUOTE TABLE TR TD TH CAPTION DT DD FIGCAPTION SUMMARY DETAILS LEGEND LABEL BUTTON A OPTION OPTGROUP');
  const WRAPPER_SKIP_TAGS = wordSet('A BUTTON');
  const NO_INSET_PRESERVE_TAGS = wordSet('UL OL LI BLOCKQUOTE TABLE TR TD TH CODE PRE');
  const EXPLICIT_ALIGN_TAGS = wordSet('P H1 H2 H3 H4 H5 H6 LI BLOCKQUOTE TD TH DT DD FIGCAPTION SUMMARY LABEL OPTION');
  const CONTAINER_TAGS = wordSet('DIV SPAN SECTION ARTICLE ASIDE HEADER FOOTER NAV MAIN');
  const PROSE_FLOW_TAGS = wordSet('P H1 H2 H3 H4 H5 H6 LI BLOCKQUOTE TD TH DT DD FIGCAPTION SUMMARY LABEL A BUTTON OPTION PRE CODE SPAN STRONG EM B I U S MARK SMALL SUB SUP');
  const TARGET_ROLES = wordSet('heading listitem option menuitem tab tooltip status alert cell gridcell columnheader rowheader');
  const NON_TEXT_INPUT_TYPES = wordSet('hidden checkbox radio range color file button submit reset image');
  const SKIP_INLINE_ALIGN_TAGS = wordSet('UL OL TABLE TR OPTGROUP');
  const INSET_PAIRS = [
    ['padding-left', 'padding-right', 'paddingLeft', 'paddingRight'],
    ['margin-left', 'margin-right', 'marginLeft', 'marginRight'],
    ['left', 'right', 'left', 'right']
  ];

  const observedRoots = new Set();
  const flipTracker = new WeakMap();
  const loggedFlipGuards = new WeakSet();
  const styledByScript = new WeakSet();
  const preservedInsets = new WeakSet();
  const dirtyElements = new Set();
  const pendingSettleNodes = new Set();
  const gmInjectedStyles = new Set();
  const urlChangeListeners = new Set();
  const aiStudioHooks = {
    onGuard: null,
    onEditSync: null,
    checkUrlChange: null,
    isApplyingDefaults: () => false
  };

  let pendingSettleFullScan = false;
  let flushScheduled = false;
  let settleTimer = null;
  let editSyncRafId = 0;
  let fontFallbackCss = null;
  let fontLoadedFace = null;
  let fontLoadPromise = null;
  let fontNextRetryAt = 0;

  const normText = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const isPreWhitespace = (el) => el.nodeType === 1 && getComputedStyle(el).whiteSpace.startsWith('pre');
  const isCollapsiblePreDiv = (el) => el.tagName === 'DIV' && el.children.length === 1 && el.firstElementChild.tagName === 'SPAN' && isPreWhitespace(el.firstElementChild);
  const isPreTextHost = (el) => isPreWhitespace(el) || isCollapsiblePreDiv(el);
  const isActiveElement = (el) => el?.nodeType === 1 && !el.closest(IGNORED_SELECTOR);
  const getIconText = (btn) => btn.querySelector(ICON_SELECTOR)?.textContent.trim().toLowerCase() || '';

  const describeEl = (el) => {
    if (!el || el.nodeType !== 1) return String(el);
    const role = el.getAttribute('role');
    return role ? `${el.tagName.toLowerCase()}[role=${role}]` : el.tagName.toLowerCase();
  };

  const getUrlPath = (urlStr) => {
    try {
      return new URL(urlStr, location.origin).pathname;
    } catch (err) {
      if (shouldLogThrottled('url-parse-err', 10000)) {
        logWarn('url', 'Failed to parse URL; falling back to location.pathname', { urlStr, error: formatError(err) });
      }
      return location.pathname;
    }
  };

  const isUnsavedAiStudioUrl = (urlStr) => /^(?:\/(?:u\/\d+\/)?|\/(?:u\/\d+\/)?(?:app\/)?prompts\/?|.*\/prompts\/new_chat(?:\/.*)?)$/i.test(getUrlPath(urlStr));
  const isSavedAiStudioUrl = (urlStr) => /\/prompts\/(?!new_chat(?:\/|$))[^/?#]+/i.test(getUrlPath(urlStr));

  function setStyles(el, styles) {
    for (const [prop, val] of Object.entries(styles)) {
      if (val === null) el.style.removeProperty(prop);
      else if (el.style.getPropertyValue(prop) !== val) el.style.setProperty(prop, val, 'important');
    }
  }

  function getAccessibleLabel(el, includeText = false) {
    const parts = ['aria-label', 'title', 'mattooltip'].map((attr) => el.getAttribute(attr) || '');
    if (includeText) parts.push(el.textContent || '');
    return normText(parts.join(' ')).toLowerCase();
  }

  function isElementVisible(el) {
    if (!el?.isConnected || el.nodeType !== 1) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getAttribute('aria-hidden') !== 'true' && !el.hasAttribute('inert');
  }

  function getVisibleButtonRect(btn) {
    if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return null;
    const rect = btn.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  }

  function stripIconsText(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll(ICON_SELECTOR).forEach((n) => n.remove());
    return normText(clone.textContent);
  }

  function upsertStyle(root, id, cssText) {
    if (!root || !cssText) return;
    const isDoc = root instanceof Document;
    const target = isDoc ? (root.head || root.documentElement) : root;
    if (!target) {
      if (shouldLogThrottled(`style-no-target:${id}`, 10000)) {
        logWarn('styles', `No mount target available for style #${id}`);
      }
      return;
    }
    let style = isDoc ? root.getElementById(id) : root.querySelector(`#${id}`);
    if (!style) {
      style = document.createElement('style');
      style.id = id;
      style.textContent = cssText;
      target.appendChild(style);
      logVerbose('styles', `Inserted style #${id}`, { isDoc });
    } else if (isDoc && root.head && style.parentElement !== root.head) {
      root.head.appendChild(style);
      logVerbose('styles', `Moved style #${id} into <head>`);
    }
    if (style.sheet) style.sheet.disabled = false;
    if (isDoc && root.head && style.isConnected && !style.sheet && !gmInjectedStyles.has(id)) {
      if (typeof GM_addStyle === 'function') {
        GM_addStyle(cssText);
        gmInjectedStyles.add(id);
        logInfo('styles', `Style #${id} lacked a CSSStyleSheet (likely CSP); applied GM_addStyle fallback`);
      } else {
        logWarn('styles', `Style #${id} lacked a CSSStyleSheet and GM_addStyle is unavailable`);
      }
    }
  }

  function injectRootStyles(root) {
    const scopeLabel = root === document ? 'document' : 'shadowRoot';
    try {
      upsertStyle(root, STYLE_ID, CSS_RULES);
    } catch (err) {
      if (shouldLogThrottled(`inject-style:${STYLE_ID}:${scopeLabel}`, 10000)) {
        logWarn('styles', `Failed to inject ${STYLE_ID} into ${scopeLabel}`, formatError(err));
      }
    }
    if (IS_AISTUDIO && root === document) {
      try {
        upsertStyle(root, AISTUDIO_STYLE_ID, AISTUDIO_CSS_RULES);
      } catch (err) {
        if (shouldLogThrottled(`inject-style:${AISTUDIO_STYLE_ID}`, 10000)) {
          logWarn('styles', `Failed to inject ${AISTUDIO_STYLE_ID}`, formatError(err));
        }
      }
    }
    if (fontFallbackCss) {
      try {
        upsertStyle(root, FONT_STYLE_ID, fontFallbackCss);
      } catch (err) {
        if (shouldLogThrottled(`inject-style:${FONT_STYLE_ID}:${scopeLabel}`, 10000)) {
          logWarn('styles', `Failed to inject ${FONT_STYLE_ID} into ${scopeLabel}`, formatError(err));
        }
      }
    }
  }

  function applyFontFallbackCss(css) {
    const requiresDoc = observedRoots.has(document);
    let docSucceeded = false;
    let anySucceeded = false;
    for (const root of observedRoots) {
      try {
        const target = root instanceof Document ? (root.head || root.documentElement) : root;
        if (!target) continue;
        upsertStyle(root, FONT_STYLE_ID, css);
        anySucceeded = true;
        if (root === document) docSucceeded = true;
      } catch (err) {
        logWarn('font', 'Failed injecting base64 @font-face into observed root', formatError(err));
      }
    }
    if (!requiresDoc) {
      try {
        if (document.head || document.documentElement) {
          upsertStyle(document, FONT_STYLE_ID, css);
          docSucceeded = true;
          anySucceeded = true;
        }
      } catch (err) {
        logWarn('font', 'Failed injecting base64 @font-face into document', formatError(err));
      }
    }
    return requiresDoc ? docSucceeded : (docSucceeded || anySucceeded);
  }

  function fetchArrayBuffer(url) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== 'function') return reject(new Error('GM_xmlhttpRequest unavailable'));
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        timeout: 15000,
        onload: (res) => (res.status >= 200 && res.status < 300 && res.response ? resolve(res.response) : reject(new Error(`HTTP ${res.status}`))),
        onerror: () => reject(new Error('Network error')),
        ontimeout: () => reject(new Error('Timeout'))
      });
    });
  }

  function loadVazirmatnFont() {
    if (fontLoadedFace || fontFallbackCss) return Promise.resolve();
    if (fontLoadPromise) return fontLoadPromise;
    if (performance.now() < fontNextRetryAt) return Promise.resolve();

    logInfo('font', 'Starting lazy Vazirmatn load');
    fontLoadPromise = (async () => {
      for (const url of VAZIR_FONT_URLS) {
        try {
          const buffer = await fetchArrayBuffer(url);
          const bytes = new Uint8Array(buffer);
          if (bytes.length < 4 || bytes[0] !== 0x77 || bytes[1] !== 0x4F || bytes[2] !== 0x46 || bytes[3] !== 0x32) {
            logWarn('font', 'Fetched font did not have valid WOFF2 header; trying next URL', { url, byteLength: bytes.length });
            continue;
          }
          try {
            if (!document.fonts) throw new Error('document.fonts unavailable');
            const face = new FontFace(FONT_FAMILY_NAME, buffer, {
              style: 'normal',
              weight: '100 900',
              display: 'swap',
              unicodeRange: ARABIC_UNICODE_RANGE
            });
            const loaded = await face.load();
            document.fonts.add(loaded);
            fontLoadedFace = loaded;
            logInfo('font', 'Loaded Vazirmatn via FontFace API', { url, bytes: bytes.length });
            return;
          } catch (fontFaceErr) {
            logInfo('font', 'FontFace API failed; attempting base64 @font-face fallback', { url, error: formatError(fontFaceErr) });
            // Firefox Xray/sandbox fallback when FontFace cannot cross the userscript boundary.
            let binary = '';
            for (let i = 0; i < bytes.length; i += 0x8000) {
              binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            const css = `
              @font-face {
                font-family: '${FONT_FAMILY_NAME}';
                src: url('data:font/woff2;base64,${btoa(binary)}') format('woff2');
                font-weight: 100 900;
                font-style: normal;
                font-display: swap;
                unicode-range: ${ARABIC_UNICODE_RANGE};
              }
            `;
            if (applyFontFallbackCss(css)) {
              fontFallbackCss = css;
              logInfo('font', 'Loaded Vazirmatn via base64 @font-face fallback', { url, bytes: bytes.length });
              return;
            }
            logWarn('font', 'Base64 @font-face fallback could not attach to any root', { url });
          }
        } catch (err) {
          logWarn('font', 'Font fetch attempt failed', { url, error: formatError(err) });
        }
      }
    })().finally(() => {
      fontLoadPromise = null;
      if (!fontLoadedFace && !fontFallbackCss) {
        fontNextRetryAt = performance.now() + FONT_RETRY_COOLDOWN_MS;
        logWarn('font', `All Vazirmatn font URLs failed; cooling down for ${FONT_RETRY_COOLDOWN_MS}ms`);
      }
    });

    return fontLoadPromise;
  }

  const isPersianString = (str) => Boolean(str && ARABIC_SCRIPT_RE.test(str) && (PERSIAN_MARKER_RE.test(str) || !ARABIC_ONLY_RE.test(str)));

  function hasPersianText(root) {
    let hasArabic = false;
    let hasArabicOnly = false;
    const stack = [...root.childNodes].reverse();
    while (stack.length) {
      const node = stack.pop();
      if (node.nodeType === 3) {
        if (!ARABIC_SCRIPT_RE.test(node.nodeValue)) continue;
        hasArabic = true;
        if (PERSIAN_MARKER_RE.test(node.nodeValue)) return true;
        if (ARABIC_ONLY_RE.test(node.nodeValue)) hasArabicOnly = true;
      } else if (node.nodeType === 1 && !isIgnoredElement(node)) {
        for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
      }
    }
    return hasArabic && !hasArabicOnly;
  }

  function applyPersianFont(el, shouldApply) {
    const hasOverride = el.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME);
    if (!shouldApply) {
      if (hasOverride) {
        el.style.removeProperty('font-family');
        logVerbose('font', 'Removed Persian font override', { el: describeEl(el) });
      }
      if (el.hasAttribute('data-bidi-fa')) el.removeAttribute('data-bidi-fa');
      return;
    }
    loadVazirmatnFont();
    if (el.isContentEditable && el.getAttribute('data-bidi-fa') !== '1') el.setAttribute('data-bidi-fa', '1');
    if (hasOverride) return;
    const computed = getComputedStyle(el).fontFamily;
    if (computed?.includes(FONT_FAMILY_NAME)) return;
    el.style.setProperty('font-family', `'${FONT_FAMILY_NAME}', ${computed?.trim() || 'sans-serif'}`, 'important');
    logVerbose('font', 'Applied Persian font override', { el: describeEl(el) });
  }

  function isIgnoredElement(el) {
    if (el?.nodeType !== 1 || IGNORED_TAGS.has(el.tagName)) return true;
    return el.classList.length > 0 && IGNORED_CLASSES.some((c) => el.classList.contains(c));
  }

  function getDirectTextInfo(el) {
    let hasText = false;
    let hasNewline = false;
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 3) continue;
      if (/\S/.test(c.nodeValue)) hasText = true;
      if (c.nodeValue.includes('\n')) hasNewline = true;
    }
    return { hasText, hasNewline };
  }

  const createDirState = () => ({ firstDir: null, codeFallback: null, rtl: 0, ltr: 0 });

  function analyzeText(text, inCode, state) {
    if (!text || (!inCode && state.firstDir === 'rtl')) return;
    const first = FIRST_LETTER_RE.exec(text);
    if (!first) return;
    if (inCode) {
      if (!state.firstDir && !state.codeFallback) state.codeFallback = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr';
      return;
    }
    if (!state.firstDir) {
      state.firstDir = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr';
      if (state.firstDir === 'rtl') return;
    }
    const total = text.match(ALL_LETTERS_RE)?.length || 0;
    if (!total) return;
    const rtl = RTL_LETTER_RE.test(text) ? (text.match(RTL_LETTER_GLOBAL_RE)?.length || 0) : 0;
    state.rtl += rtl;
    state.ltr += total - rtl;
  }

  function resolveDir(state) {
    if (state.firstDir === 'rtl') return 'rtl';
    if (state.firstDir === 'ltr') return state.rtl >= 2 && state.rtl >= state.ltr ? 'rtl' : 'ltr';
    return state.codeFallback;
  }

  function walkChildren(parent, inCode, fn) {
    for (let c = parent.firstChild; c; c = c.nextSibling) {
      const res = fn(c, inCode);
      if (res !== undefined) return res;
    }
  }

  function walkTextSegments(root, { checkPreWs, descendBlocks, onText, onBreak }) {
    function walk(node, inCode) {
      if (node.nodeType === 3) {
        if (!node.nodeValue.includes('\n') || !checkPreWs()) return onText(node.nodeValue, inCode);
        const parts = node.nodeValue.split('\n');
        for (let i = 0; i < parts.length; i++) {
          const stop = onText(parts[i], inCode);
          if (stop !== undefined) return stop;
          if (i < parts.length - 1) {
            const br = onBreak();
            if (br !== undefined) return br;
          }
        }
        return;
      }
      if (node.nodeType !== 1 || isIgnoredElement(node)) return;
      if (node.tagName === 'BR') return onBreak();
      if (BLOCK_BOUNDARY_TAGS.has(node.tagName)) {
        return descendBlocks ? (onBreak() ?? walkChildren(node, inCode, walk) ?? onBreak()) : undefined;
      }
      return walkChildren(node, inCode || INLINE_CODE_TAGS.has(node.tagName), walk);
    }
    return walkChildren(root, false, walk);
  }

  function getFirstStrongDirection(root) {
    let preWs = null;
    let state = createDirState();
    const flush = () => {
      const dir = resolveDir(state);
      if (dir) return dir;
      state = createDirState();
    };
    return walkTextSegments(root, {
      checkPreWs: () => (preWs ??= isPreTextHost(root)),
      descendBlocks: true,
      onText: (text, inCode) => {
        analyzeText(text, inCode, state);
        if (state.firstDir === 'rtl') return 'rtl';
      },
      onBreak: flush
    }) ?? resolveDir(state);
  }

  function hasMixedLines(el) {
    const hasBr = el.querySelector('br') !== null;
    const preWs = el.textContent.includes('\n') && isPreTextHost(el);
    if (!hasBr && !preWs) return false;
    let state = createDirState();
    let hasRtl = false;
    let hasLtr = false;
    const finishLine = () => {
      const dir = resolveDir(state);
      state = createDirState();
      if (dir === 'rtl') hasRtl = true;
      else if (dir === 'ltr') hasLtr = true;
      if (hasRtl && hasLtr) return true;
    };
    return Boolean(walkTextSegments(el, {
      checkPreWs: () => preWs,
      descendBlocks: false,
      onText: (text, inCode) => { analyzeText(text, inCode, state); },
      onBreak: finishLine
    }) || finishLine());
  }

  function collectLinesFromNode(node, preWs, lines) {
    if (node.nodeType === 3) {
      if (!preWs || !node.nodeValue.includes('\n')) return lines.at(-1).push(node);
      node.nodeValue.split('\n').forEach((part, idx, arr) => {
        if (part) lines.at(-1).push(document.createTextNode(part));
        if (idx < arr.length - 1) lines.push([]);
      });
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'BR') return lines.push([]);
    if (isIgnoredElement(node) || (!node.querySelector('br') && !(preWs && node.textContent.includes('\n')))) {
      return lines.at(-1).push(node);
    }
    const subLines = [[]];
    for (const child of [...node.childNodes]) collectLinesFromNode(child, preWs, subLines);
    subLines.forEach((sub, idx) => {
      if (sub.length) {
        const clone = node.cloneNode(false);
        clone.append(...sub);
        lines.at(-1).push(clone);
      }
      if (idx < subLines.length - 1) lines.push([]);
    });
  }

  const lineHasVisibleContent = (seg) => seg.some((n) => n.nodeType === 1 || (n.nodeType === 3 && /\S/.test(n.nodeValue)));

  function splitMixedLines(el, fallbackDir) {
    if (IS_REACT_CHAT || !el.closest(CHAT_CONTENT_SELECTOR)) return false;
    if (el.querySelector('[data-bidi-line]')) return true;
    if (!hasMixedLines(el)) return false;
    const preWs = isPreWhitespace(el);
    const lines = [[]];
    for (const child of [...el.childNodes]) {
      if (child.nodeType !== 8) collectLinesFromNode(child, preWs, lines);
    }
    const firstNonEmpty = lines.findIndex(lineHasVisibleContent);
    const lastNonEmpty = lines.findLastIndex(lineHasVisibleContent);
    if (firstNonEmpty === -1 || firstNonEmpty === lastNonEmpty) return false;

    const fragment = document.createDocumentFragment();
    for (let i = firstNonEmpty; i <= lastNonEmpty; i++) {
      const seg = lines[i];
      if (!lineHasVisibleContent(seg)) {
        fragment.append(document.createElement('br'));
        continue;
      }
      const lineSpan = document.createElement('span');
      lineSpan.setAttribute('data-bidi-line', '1');
      lineSpan.append(...seg);
      const lineDir = getFirstStrongDirection(lineSpan) || fallbackDir || 'ltr';
      lineSpan.setAttribute('dir', lineDir);
      setStyles(
        lineSpan,
        el.tagName === 'LI' && i === firstNonEmpty
          ? { display: 'inline', 'unicode-bidi': 'normal' }
          : { display: 'block', direction: lineDir, 'text-align': lineDir === 'rtl' ? 'right' : 'left', 'unicode-bidi': 'normal' }
      );
      applyPersianFont(lineSpan, hasPersianText(lineSpan));
      fragment.append(lineSpan);
    }
    // Preserve Angular comment anchors while replacing visible child nodes.
    for (const child of [...el.childNodes]) {
      if (child.nodeType !== 8) child.remove();
    }
    el.append(fragment);
    logVerbose('bidi', 'Split mixed-direction lines', {
      el: describeEl(el),
      lineCount: lastNonEmpty - firstNonEmpty + 1,
      fallbackDir
    });
    return true;
  }

  function isIntentionallyCentered(el) {
    if (el.getAttribute('align') === 'center' || el.classList?.contains('text-center')) return true;
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') return !el.classList?.contains('text-left');
    return !EXPLICIT_ALIGN_TAGS.has(el.tagName) && getComputedStyle(el).textAlign === 'center';
  }

  function clearPreservedInsets(el) {
    if (!preservedInsets.has(el)) return;
    for (const [propA, propB] of INSET_PAIRS) {
      el.style.removeProperty(propA);
      el.style.removeProperty(propB);
    }
    preservedInsets.delete(el);
  }

  function applyRtlPreservingLogicalInsets(el) {
    const parent = el.parentElement;
    if (!parent || getComputedStyle(parent).direction !== 'ltr') {
      clearPreservedInsets(el);
      setStyles(el, { direction: 'rtl' });
      return;
    }
    clearPreservedInsets(el);
    el.style.setProperty('direction', 'ltr', 'important');
    const before = getComputedStyle(el);
    const isPos = before.position === 'absolute' || before.position === 'fixed';
    const measured = INSET_PAIRS.slice(0, isPos ? 3 : 2)
      .map(([pA, pB, cA, cB]) => [pA, pB, cA, cB, before[cA], before[cB]])
      .filter(([, , , , vA, vB]) => vA !== vB);

    el.style.setProperty('direction', 'rtl', 'important');
    if (!measured.length) return;
    const after = getComputedStyle(el);
    let locked = false;
    for (const [pA, pB, cA, cB, vA, vB] of measured) {
      if (after[cA] === vB && after[cB] === vA) {
        el.style.setProperty(pA, vA, 'important');
        el.style.setProperty(pB, vB, 'important');
        locked = true;
      }
    }
    if (locked) preservedInsets.add(el);
  }

  function applyDirectionStyles(el, targetDir, allowSplit = false) {
    if (targetDir === 'rtl' || targetDir === 'ltr') {
      if (targetDir === 'rtl' && !NO_INSET_PRESERVE_TAGS.has(el.tagName) && !el.closest(CHAT_CONTENT_SELECTOR)) {
        if (el.style.getPropertyValue('direction') !== 'rtl' || (allowSplit && !preservedInsets.has(el))) {
          applyRtlPreservingLogicalInsets(el);
        }
      } else {
        clearPreservedInsets(el);
        setStyles(el, { direction: targetDir });
      }
      const tag = el.tagName;
      if (tag === 'CODE') {
        setStyles(el, { 'unicode-bidi': 'isolate' });
      } else if (!SKIP_INLINE_ALIGN_TAGS.has(tag)) {
        if (allowSplit && EXPLICIT_ALIGN_TAGS.has(tag) && splitMixedLines(el, targetDir)) {
          styledByScript.add(el);
          return;
        }
        const hasBreaks = el.querySelector('br') !== null || (el.textContent.includes('\n') && isPreTextHost(el));
        setStyles(el, { 'unicode-bidi': hasBreaks ? 'plaintext' : 'normal' });
        if (!isIntentionallyCentered(el)) {
          const align = hasBreaks && (IS_REACT_CHAT || !el.closest(CHAT_CONTENT_SELECTOR)) && hasMixedLines(el)
            ? 'start'
            : (targetDir === 'rtl' ? 'right' : 'left');
          setStyles(el, { 'text-align': align });
        }
      }
      styledByScript.add(el);
    } else if (styledByScript.has(el)) {
      clearPreservedInsets(el);
      setStyles(el, { direction: null, 'text-align': null, 'unicode-bidi': null });
      styledByScript.delete(el);
    }
  }

  function safeSetDir(el, targetDir, applyInlineStyles = true, allowSplit = false) {
    const current = el.getAttribute('dir');
    if (targetDir === null) {
      if (current === 'rtl' || current === 'auto') {
        el.removeAttribute('dir');
        logVerbose('bidi', 'Removed dir attribute', { el: describeEl(el), from: current });
      }
      if (applyInlineStyles) applyDirectionStyles(el, null, false);
      return;
    }
    if (current !== targetDir) {
      const now = performance.now();
      const record = flipTracker.get(el);
      if (record && now - record.ts < 500) {
        if (record.count >= 12) {
          if (!loggedFlipGuards.has(el)) {
            loggedFlipGuards.add(el);
            logWarn('bidi', 'Dir flip-guard tripped; pausing updates on element', { el: describeEl(el), current, targetDir });
          }
          return;
        }
        record.count += 1;
      } else {
        flipTracker.set(el, { count: 1, ts: now });
      }
      el.setAttribute('dir', targetDir);
      logVerbose('bidi', 'Updated dir attribute', { el: describeEl(el), from: current, to: targetDir, allowSplit });
    }
    if (applyInlineStyles) applyDirectionStyles(el, targetDir, allowSplit);
  }

  function processElement(el, allowSplit = false) {
    if (el?.nodeType !== 1 || !el.isConnected || el.hasAttribute('data-bidi-line')) return;
    if (isIgnoredElement(el) || !isActiveElement(el)) return;

    const tag = el.tagName;
    if (el.isContentEditable) {
      if (!el.parentElement?.isContentEditable) {
        safeSetDir(el, 'auto', false);
        applyPersianFont(el, hasPersianText(el));
      }
      return;
    }
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      if (tag === 'TEXTAREA' || !NON_TEXT_INPUT_TYPES.has((el.getAttribute('type') || 'text').toLowerCase())) {
        safeSetDir(el, 'auto', false);
        applyPersianFont(el, isPersianString(el.value));
        if (IS_AISTUDIO && tag === 'TEXTAREA') aiStudioHooks.onEditSync?.(el);
      }
      return;
    }
    if (tag === 'PRE') {
      if (el.hasAttribute('dir')) el.removeAttribute('dir');
      const persian = hasPersianText(el);
      applyPersianFont(el, persian);
      const codeEl = el.querySelector('code');
      if (codeEl) applyPersianFont(codeEl, persian);
      return;
    }
    if (el.closest('pre')) return;
    if (tag === 'CODE' || tag === 'SELECT') {
      const ref = tag === 'SELECT' ? (el.selectedOptions?.[0] || el) : el;
      safeSetDir(el, getFirstStrongDirection(ref), true);
      applyPersianFont(el, hasPersianText(ref));
      return;
    }

    const role = el.getAttribute('role');
    if (STRUCTURAL_TEXT_TAGS.has(tag) || (role && TARGET_ROLES.has(role))) {
      const isWrapper = WRAPPER_SKIP_TAGS.has(tag) || (!STRUCTURAL_TEXT_TAGS.has(tag) && !el.closest(CHAT_CONTENT_SELECTOR));
      if (isWrapper && !getDirectTextInfo(el).hasText && el.querySelector(BLOCK_DESCENDANT_SELECTOR)) {
        if (styledByScript.has(el)) safeSetDir(el, null, true);
        return;
      }
      safeSetDir(el, getFirstStrongDirection(el), true, allowSplit);
      if (!SKIP_INLINE_ALIGN_TAGS.has(tag)) applyPersianFont(el, hasPersianText(el));
      return;
    }
    if (CONTAINER_TAGS.has(tag)) {
      const info = getDirectTextInfo(el);
      if (tag === 'SPAN') {
        if (el.parentElement && PROSE_FLOW_TAGS.has(el.parentElement.tagName)) return;
        if (!info.hasText) return;
      } else if (!info.hasText && el.querySelector(BLOCK_DESCENDANT_SELECTOR)) {
        return;
      }
      if (tag === 'DIV' && info.hasNewline) safeSetDir(el, 'auto', false);
      else safeSetDir(el, getFirstStrongDirection(el), true, allowSplit);
      applyPersianFont(el, hasPersianText(el));
    }
  }

  function scanSubtree(root, allowSplit = false) {
    if (!root) return;
    let visited = 0;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (node.nodeType === 1) {
        if (isIgnoredElement(node) || node.hasAttribute('data-bidi-line')) continue;
        processElement(node, allowSplit);
        visited += 1;
        if (node.shadowRoot && !observedRoots.has(node.shadowRoot)) {
          logInfo('observer', 'Discovered new shadowRoot; attaching observer', { host: describeEl(node) });
          observeRoot(node.shadowRoot);
        }
        if (node.isContentEditable || node.tagName === 'PRE') continue;
      } else if (!(node instanceof ShadowRoot || node instanceof DocumentFragment)) {
        continue;
      }
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
    if (visited > 0) {
      logVerbose('scan', 'Scanned subtree', { allowSplit, visited, root: root === document.body ? 'body' : describeEl(root) });
    }
  }

  function queueWithAncestors(el) {
    for (let curr = el, depth = 0; curr?.nodeType === 1 && depth < 10; curr = curr.parentElement, depth++) {
      if (curr.tagName === 'BODY' || curr.tagName === 'HTML') break;
      dirtyElements.add(curr);
    }
  }

  function scheduleSettleScan(full = false, targetNode = null) {
    if (full) pendingSettleFullScan = true;
    else if (targetNode?.nodeType === 1) pendingSettleNodes.add(targetNode);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      injectRootStyles(document);
      const doFull = pendingSettleFullScan || pendingSettleNodes.size > 25;
      const nodes = [...pendingSettleNodes];
      pendingSettleFullScan = false;
      pendingSettleNodes.clear();
      if (doFull) {
        logVerbose('scan', 'Running full settle scan', { queuedCount: nodes.length });
        if (document.body) scanSubtree(document.body, true);
        return;
      }
      logVerbose('scan', 'Running targeted settle scan', { count: nodes.length });
      for (const node of nodes) {
        if (node.isConnected && !isIgnoredElement(node) && isActiveElement(node)) scanSubtree(node, true);
      }
    }, 250);
  }

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    const flush = () => {
      flushScheduled = false;
      const batch = [...dirtyElements];
      dirtyElements.clear();
      logVerbose('bidi', 'Flushing dirty element batch', { count: batch.length });
      for (const el of batch) processElement(el, false);
    };
    if (document.hidden) setTimeout(flush, 50);
    else requestAnimationFrame(flush);
  }

  function containsTrackedStyle(node, isAiDoc) {
    if (node?.nodeType !== 1) return false;
    if (node.tagName === 'STYLE') {
      return node.id === STYLE_ID
        || (isAiDoc && node.id === AISTUDIO_STYLE_ID)
        || Boolean(fontFallbackCss && node.id === FONT_STYLE_ID);
    }
    if (!node.firstElementChild) return false;
    const selector = fontFallbackCss
      ? (isAiDoc ? `style#${STYLE_ID}, style#${AISTUDIO_STYLE_ID}, style#${FONT_STYLE_ID}` : `style#${STYLE_ID}, style#${FONT_STYLE_ID}`)
      : (isAiDoc ? `style#${STYLE_ID}, style#${AISTUDIO_STYLE_ID}` : `style#${STYLE_ID}`);
    return Boolean(node.querySelector(selector));
  }

  function isTurnEditorMutationNode(node) {
    if (node?.nodeType !== 1) return false;
    if (node.tagName === 'MS-CHAT-TURN' || node.tagName === 'TEXTAREA') return true;
    return Boolean(node.firstElementChild && node.querySelector('ms-chat-turn, textarea'));
  }

  function scheduleEditorSync() {
    if (editSyncRafId) return;
    editSyncRafId = requestAnimationFrame(() => {
      editSyncRafId = 0;
      aiStudioHooks.onEditSync?.();
    });
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    const isDoc = root === document;
    const isAiDoc = IS_AISTUDIO && isDoc;
    logInfo('observer', `Observing root (${isDoc ? 'document' : 'shadowRoot'})`, { totalRoots: observedRoots.size });
    injectRootStyles(root);
    const queueAndSettle = (el) => {
      if (!isActiveElement(el)) return;
      queueWithAncestors(el);
      scheduleSettleScan(false, el.closest(CHAT_CONTENT_SELECTOR) || el);
    };

    const observer = new MutationObserver((mutations) => {
      let guardChanged = false;
      let styleRemoved = false;
      let needEditorSync = false;
      for (const m of mutations) {
        if (m.type === 'characterData') {
          queueAndSettle(m.target.parentElement);
        } else if (m.type === 'attributes') {
          if (m.attributeName === 'dir' || m.attributeName === 'contenteditable') {
            if (isActiveElement(m.target)) {
              dirtyElements.add(m.target);
              if (m.attributeName === 'contenteditable') scheduleSettleScan(false, m.target);
            }
          } else if (isAiDoc) {
            guardChanged = true;
          }
        } else if (m.type === 'childList') {
          if (isAiDoc) {
            guardChanged = true;
            if (!needEditorSync && m.target.closest?.('ms-chat-turn')) needEditorSync = true;
          }
          queueAndSettle(m.target);
          for (const added of m.addedNodes) {
            if (isAiDoc && !needEditorSync && isTurnEditorMutationNode(added)) needEditorSync = true;
            if (isActiveElement(added)) {
              scanSubtree(added, false);
              scheduleSettleScan(false, added);
            }
          }
          for (const removed of m.removedNodes) {
            if (!styleRemoved && containsTrackedStyle(removed, isAiDoc)) styleRemoved = true;
            if (isAiDoc && !needEditorSync && isTurnEditorMutationNode(removed)) needEditorSync = true;
          }
        }
      }
      if (styleRemoved) {
        if (shouldLogThrottled(`style-removed:${isDoc ? 'doc' : 'shadow'}`, 2000)) {
          logInfo('styles', `Tracked style node removed from ${isDoc ? 'document' : 'shadowRoot'}; reinjecting`);
        }
        injectRootStyles(root);
      }
      if (dirtyElements.size) scheduleFlush();
      if (guardChanged) {
        aiStudioHooks.checkUrlChange?.('observer');
        aiStudioHooks.onGuard?.();
      }
      if (needEditorSync) scheduleEditorSync();
      if (isVerboseEnabled()) {
        logVerbose('observer', 'Processed mutation batch', { count: mutations.length, styleRemoved, guardChanged, needEditorSync });
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: isAiDoc
        ? ['dir', 'contenteditable', 'class', 'style', 'hidden', 'aria-hidden', 'inert']
        : ['dir', 'contenteditable']
    });
    if (root instanceof ShadowRoot) scanSubtree(root, true);
  }

  function initAiStudioUrlNotifier() {
    let lastUrl = location.href;
    const notify = (source) => {
      const nextUrl = location.href;
      if (nextUrl === lastUrl) return;
      const prevUrl = lastUrl;
      lastUrl = nextUrl;
      const prevPath = getUrlPath(prevUrl);
      const nextPath = getUrlPath(nextUrl);
      const pathChanged = prevPath !== nextPath;
      const sameUnsavedPath = !pathChanged && isUnsavedAiStudioUrl(prevUrl) && isUnsavedAiStudioUrl(nextUrl);
      logInfo('url', 'URL changed', { source, prevUrl, nextUrl, pathChanged, sameUnsavedPath });
      for (const fn of urlChangeListeners) {
        try {
          fn(prevUrl, nextUrl, source, { pathChanged, sameUnsavedPath });
        } catch (err) {
          logWarn('url', 'URL change listener threw', formatError(err));
        }
      }
    };

    try {
      const pageHist = pageWin.history;
      for (const method of ['pushState', 'replaceState']) {
        const orig = pageHist?.[method];
        if (typeof orig === 'function') {
          pageHist[method] = exportFn(function () {
            const res = orig.apply(pageHist, arguments);
            notify(method);
            return res;
          }, pageHist);
        } else {
          logWarn('url', `history.${method} unavailable to wrap`);
        }
      }
      logInfo('url', 'Wrapped history.pushState/replaceState');
    } catch (err) {
      logWarn('url', 'Failed wrapping history API; relying on observer/popstate/hashchange', formatError(err));
    }

    for (const ev of ['popstate', 'hashchange']) {
      window.addEventListener(ev, () => notify(ev), true);
    }

    aiStudioHooks.checkUrlChange = notify;
  }

  function initRunSettingsGuard() {
    const SAVE_SETTLE_MS = 3000;
    const NAV_CLICK_WINDOW_MS = 2000;
    const MANUAL_TOGGLE_WINDOW_MS = 450;
    const CLOSE_RETRY_COOLDOWN_MS = 120;
    const MAX_AUTO_CLOSES_PER_SAVE = 5;

    let armed = false;
    let saveTransitionAt = 0;
    let lastNavClickAt = 0;
    let lastPossibleToggleAt = 0;
    let lastAutoCloseAt = 0;
    let autoCloseCount = 0;
    let checkScheduled = false;
    let settleDisarmTimer = null;

    function disarm(reason = 'unspecified') {
      if (armed) logInfo('guard', 'Disarmed Run settings guard', { reason, autoCloseCount });
      armed = false;
      saveTransitionAt = 0;
      autoCloseCount = 0;
      clearTimeout(settleDisarmTimer);
      settleDisarmTimer = null;
    }

    function schedulePostSaveDisarm() {
      clearTimeout(settleDisarmTimer);
      settleDisarmTimer = setTimeout(() => {
        settleDisarmTimer = null;
        if (armed && saveTransitionAt && !findRunSettingsPanel()) disarm('post-save-settled');
      }, SAVE_SETTLE_MS);
    }

    function findCloseButtonInHeader(headerEl) {
      let iconMatch = null;
      let rightmostMatch = null;
      let maxRight = -Infinity;
      for (const btn of headerEl.querySelectorAll('button, [role="button"]')) {
        const rect = getVisibleButtonRect(btn);
        if (!rect) continue;
        const label = getAccessibleLabel(btn);
        if (/\b(close|dismiss|hide)\b/.test(label) && !/\bcode\b/.test(label)) return btn;
        const iconText = getIconText(btn);
        const btnText = btn.textContent.trim().toLowerCase();
        if (!iconMatch && (/^(close|clear)$/.test(iconText) || /^(close|×|✕)$/.test(btnText))) {
          iconMatch = btn;
        }
        if (rect.width <= 64 && !/\bget\s*code\b/.test(btnText) && rect.right > maxRight) {
          maxRight = rect.right;
          rightmostMatch = btn;
        }
      }
      return iconMatch || rightmostMatch;
    }

    function findRunSettingsPanel() {
      if (!document.body) return null;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let textNode; (textNode = walker.nextNode());) {
        if (textNode.nodeValue.trim().toLowerCase() !== 'run settings') continue;
        const heading = textNode.parentElement;
        if (!heading || heading.closest('button, [role="button"], a, nav, [role="tooltip"], .cdk-overlay-container, textarea, [contenteditable]') || heading.closest(CHAT_CONTENT_SELECTOR)) {
          continue;
        }
        let headerRow = null;
        let closeBtn = null;
        for (let curr = heading.parentElement; curr && curr !== document.body && curr !== document.documentElement; curr = curr.parentElement) {
          if (curr.getBoundingClientRect().height > 140) break;
          const btn = findCloseButtonInHeader(curr);
          if (btn) {
            headerRow = curr;
            closeBtn = btn;
            break;
          }
        }
        if (!headerRow || !closeBtn) continue;
        for (let panel = headerRow; panel && panel !== document.body && panel !== document.documentElement; panel = panel.parentElement) {
          const rect = panel.getBoundingClientRect();
          if (rect.width >= 180 && rect.height >= 200 && rect.right > 0 && rect.left < window.innerWidth - 10) {
            const style = getComputedStyle(panel);
            if (style.display !== 'none' && style.visibility !== 'hidden' && panel.getAttribute('aria-hidden') !== 'true' && !panel.hasAttribute('inert')) {
              return { panel, heading, closeBtn };
            }
            return null;
          }
        }
      }
      return null;
    }

    function isNavigationClickTarget(target) {
      const anchor = target.closest('a[href]');
      if (anchor && anchor.getAttribute('href') && anchor.getAttribute('href') !== '#') return true;
      if (target.closest('nav, [role="navigation"]')) return true;
      const btn = target.closest('button, [role="button"], [role="listitem"], [role="menuitem"]');
      if (!btn) return false;
      if (/\b(new chat|new prompt|create prompt|my library|history)\b/.test(getAccessibleLabel(btn, true))) return true;
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.left < 320 && rect.top > 56 && !btn.closest('textarea, [contenteditable]');
    }

    function getManualToggleKind(btn) {
      if (!btn || btn.closest('textarea, [contenteditable], form, ms-prompt-input-wrapper')) return 'none';
      const label = getAccessibleLabel(btn, true);
      if (/\b(run|send|submit|save|stop|cancel|copy|share|more)\b/.test(label) && !/run settings/.test(label)) return 'none';
      if (/(run settings|open settings|toggle.*settings|settings panel|tune|sliders|system instructions)/.test(label)) return 'certain';
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.top < 160 && rect.left > window.innerWidth * 0.5 ? 'possible' : 'none';
    }

    function handleUrlChange(prevUrl, nextUrl, source) {
      if (!armed) return;
      if (isUnsavedAiStudioUrl(nextUrl) || source === 'popstate' || performance.now() - lastNavClickAt < NAV_CLICK_WINDOW_MS) {
        disarm(`url-change:${source}`);
        return;
      }
      if (isUnsavedAiStudioUrl(prevUrl) && isSavedAiStudioUrl(nextUrl)) {
        saveTransitionAt = performance.now();
        logInfo('guard', 'Detected unsaved-to-saved URL transition; watching Run settings panel', { source, nextUrl });
        schedulePostSaveDisarm();
        scheduleCheck();
      }
    }

    function checkAndEnforce() {
      checkScheduled = false;
      if (!armed || aiStudioHooks.isApplyingDefaults?.()) return;
      const info = findRunSettingsPanel();
      if (!info) return;
      const now = performance.now();
      if (!saveTransitionAt && now - lastPossibleToggleAt < MANUAL_TOGGLE_WINDOW_MS) {
        disarm('possible-manual-toggle');
        return;
      }
      if (autoCloseCount >= MAX_AUTO_CLOSES_PER_SAVE) {
        disarm('max-auto-closes-reached');
        return;
      }
      if (now - lastAutoCloseAt < CLOSE_RETRY_COOLDOWN_MS) {
        setTimeout(() => { if (armed) scheduleCheck(); }, CLOSE_RETRY_COOLDOWN_MS);
        return;
      }
      lastAutoCloseAt = now;
      autoCloseCount += 1;
      logInfo('guard', 'Auto-closing Run settings panel', { autoCloseCount, afterSave: Boolean(saveTransitionAt) });
      info.closeBtn.click();
      if (saveTransitionAt) schedulePostSaveDisarm();
    }

    function scheduleCheck() {
      if (checkScheduled || !armed) return;
      checkScheduled = true;
      Promise.resolve().then(checkAndEnforce);
    }

    urlChangeListeners.add(handleUrlChange);

    document.addEventListener('click', (e) => {
      if (!e.isTrusted || e.target?.nodeType !== 1) return;
      if (isNavigationClickTarget(e.target)) lastNavClickAt = performance.now();
      const info = findRunSettingsPanel();
      const clickedBtn = e.target.closest('button, [role="button"]');
      if (info) {
        if (clickedBtn && (clickedBtn === info.closeBtn || info.closeBtn.contains(clickedBtn)) && isUnsavedAiStudioUrl(location.href)) {
          disarm('re-arming');
          armed = true;
          logInfo('guard', 'Armed Run settings guard after manual close on unsaved chat');
        }
        return;
      }
      if (armed && clickedBtn) {
        const kind = getManualToggleKind(clickedBtn);
        if (kind === 'certain') disarm('manual-toggle-click');
        else if (kind === 'possible') {
          lastPossibleToggleAt = performance.now();
          logVerbose('guard', 'Recorded possible manual toggle click');
        }
      }
    }, true);

    aiStudioHooks.onGuard = () => {
      if (armed) scheduleCheck();
    };
  }

  function initAiStudioNewChatDefaults() {
    const CFG = AISTUDIO_DEFAULTS_CONFIG;
    const SEL = CFG.selectors;
    const EMPTY_DEFAULTS = () => ({ model: null, thinkingLevel: null, systemInstructions: null, tools: {} });

    let visitSeq = 0;
    let appliedVisitSeq = 0;
    let userAbortedVisitSeq = 0;
    let isApplying = false;
    let userTouchedPanel = false;
    let carryOverOpenedPanel = false;
    let captureCooldownUntil = 0;
    let applyTimer = null;
    let waitingForDomReady = false;
    let waitingForVisibility = false;
    let activeRunToken = 0;
    let emptyDefaultsRetries = 0;
    let applyRetryCount = 0;
    let lastLoggedDefaultsSig = null;
    const activeCancelFns = new Set();

    let sysInstrSaveTimer = null;
    let pendingSysInstrValue = null;
    let userOpenedSysInstr = false;
    let sysInstrBaselineText = null;
    let sysInstrWatchToken = 0;
    let thinkingWatchToken = 0;

    aiStudioHooks.isApplyingDefaults = () => isApplying;

    const isRunCanceled = (runToken) => runToken !== activeRunToken;
    const isPendingOrActiveForVisit = () => isApplying || applyTimer !== null || waitingForDomReady || waitingForVisibility;

    function summarizeDefaults(d) {
      return {
        model: d.model ? (d.model.id || d.model.label || '(unnamed)') : null,
        thinkingLevel: d.thinkingLevel || null,
        sysInstrPresent: d.systemInstructions !== null,
        sysInstrLength: typeof d.systemInstructions === 'string' ? d.systemInstructions.length : 0,
        tools: d.tools || {}
      };
    }

    function cancelActiveRun(reason) {
      activeRunToken += 1;
      if (activeCancelFns.size) {
        logInfo('defaults', `Canceling ${activeCancelFns.size} active wait(s)`, { reason, activeRunToken });
        const fns = [...activeCancelFns];
        activeCancelFns.clear();
        for (const fn of fns) {
          try {
            fn(reason);
          } catch (err) {
            logWarn('defaults', 'Cancel callback threw', formatError(err));
          }
        }
      }
    }

    function clearPendingTimers() {
      if (applyTimer !== null) {
        clearTimeout(applyTimer);
        applyTimer = null;
      }
    }

    function abortForUserInteraction(reason) {
      if (!isPendingOrActiveForVisit()) return;
      logInfo('defaults', 'User interaction detected; aborting pending/active defaults apply', {
        reason,
        visitSeq,
        isApplying,
        hadTimer: applyTimer !== null,
        waitingForDomReady,
        waitingForVisibility
      });
      userTouchedPanel = true;
      userAbortedVisitSeq = visitSeq;
      carryOverOpenedPanel = false;
      waitingForVisibility = false;
      clearPendingTimers();
      cancelActiveRun(`user:${reason}`);
    }

    function loadDefaults() {
      try {
        if (typeof GM_getValue !== 'function') {
          if (shouldLogThrottled('gm-getvalue-missing', 15000)) {
            logWarn('defaults', 'GM_getValue unavailable; cannot load saved defaults');
          }
          return EMPTY_DEFAULTS();
        }
        const raw = GM_getValue(CFG.storeKey, null);
        if (raw === null || raw === undefined) {
          if (lastLoggedDefaultsSig !== 'EMPTY') {
            lastLoggedDefaultsSig = 'EMPTY';
            logInfo('defaults', 'Loaded defaults: none stored yet');
          }
          return EMPTY_DEFAULTS();
        }
        if (typeof raw !== 'object') {
          logWarn('defaults', 'Stored defaults had unexpected type; ignoring', { type: typeof raw });
          return EMPTY_DEFAULTS();
        }
        const model = raw.model && typeof raw.model === 'object' && (raw.model.id || raw.model.label)
          ? { id: typeof raw.model.id === 'string' ? raw.model.id : '', label: typeof raw.model.label === 'string' ? raw.model.label : '' }
          : null;
        const thinkingLevel = typeof raw.thinkingLevel === 'string' && raw.thinkingLevel.trim() ? raw.thinkingLevel.trim() : null;
        const systemInstructions = typeof raw.systemInstructions === 'string' ? raw.systemInstructions : null;
        const tools = {};
        if (raw.tools && typeof raw.tools === 'object') {
          for (const [k, v] of Object.entries(raw.tools)) {
            if (typeof v === 'boolean' && k && !CFG.skipToolRe.test(k)) tools[k] = v;
          }
        }
        const parsed = { model, thinkingLevel, systemInstructions, tools };
        const summary = summarizeDefaults(parsed);
        const sig = JSON.stringify(summary);
        if (sig !== lastLoggedDefaultsSig) {
          lastLoggedDefaultsSig = sig;
          logInfo('defaults', 'Loaded defaults summary', summary);
        }
        return parsed;
      } catch (err) {
        logWarn('defaults', 'GM_getValue threw while loading defaults', formatError(err));
        return EMPTY_DEFAULTS();
      }
    }

    function saveDefaults(next) {
      try {
        if (typeof GM_setValue !== 'function') {
          logWarn('defaults', 'GM_setValue unavailable; cannot save defaults');
          return;
        }
        const payload = {
          model: next.model ? { id: next.model.id || '', label: next.model.label || '' } : null,
          thinkingLevel: typeof next.thinkingLevel === 'string' ? next.thinkingLevel : null,
          systemInstructions: typeof next.systemInstructions === 'string' ? next.systemInstructions : null,
          tools: { ...(next.tools || {}) }
        };
        GM_setValue(CFG.storeKey, payload);
        const summary = summarizeDefaults(payload);
        lastLoggedDefaultsSig = JSON.stringify(summary);
        logInfo('defaults', 'Saved defaults summary', summary);
      } catch (err) {
        logWarn('defaults', 'GM_setValue threw while saving defaults', formatError(err));
      }
    }

    function updateDefaults(mutator) {
      const current = loadDefaults();
      if (mutator(current) !== false) saveDefaults(current);
    }

    function hasAnySavedDefault(d) {
      return Boolean(d.model || d.thinkingLevel || d.systemInstructions !== null || Object.keys(d.tools).length > 0);
    }

    function canCapture() {
      return !isApplying && performance.now() >= captureCooldownUntil && isUnsavedAiStudioUrl(location.href);
    }

    function sleepForRun(ms, runToken, label = 'delay') {
      if (isRunCanceled(runToken)) return Promise.resolve(false);
      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          activeCancelFns.delete(onCancel);
          resolve(ok);
        };
        const onCancel = (reason) => {
          logVerbose('defaults', `Delay canceled: ${label}`, { reason, ms });
          finish(false);
        };
        const timer = setTimeout(() => finish(true), ms);
        activeCancelFns.add(onCancel);
        if (isRunCanceled(runToken)) finish(false);
      });
    }

    function waitFor(fn, timeoutMs = 6000, opts = {}) {
      const { isAborted = null, label = 'condition', registerCancel = false } = opts;
      if (isAborted?.()) {
        logInfo('waitFor', `Skipped already-aborted wait: ${label}`);
        return Promise.resolve(null);
      }
      const startedAt = performance.now();
      try {
        const nowVal = fn();
        if (nowVal) return Promise.resolve(nowVal);
      } catch (err) {
        logWarn('waitFor', `Initial predicate threw for "${label}"`, formatError(err));
      }
      return new Promise((resolve) => {
        let done = false;
        let timer = null;
        let obs = null;
        let loggedErr = false;
        const finish = (val, reason = 'resolved') => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          obs?.disconnect();
          if (registerCancel) activeCancelFns.delete(onCancel);
          const elapsedMs = Math.round(performance.now() - startedAt);
          if (reason === 'timeout') {
            logWarn('waitFor', `Timed out after ${elapsedMs}ms: ${label}`);
          } else if (reason === 'aborted') {
            logInfo('waitFor', `Aborted after ${elapsedMs}ms: ${label}`);
          } else {
            logVerbose('waitFor', `Resolved in ${elapsedMs}ms: ${label}`);
          }
          resolve(val || null);
        };
        const onCancel = () => finish(null, 'aborted');
        const check = () => {
          if (isAborted?.()) return finish(null, 'aborted');
          try {
            const val = fn();
            if (val) finish(val, 'resolved');
          } catch (err) {
            if (!loggedErr) {
              loggedErr = true;
              logWarn('waitFor', `Predicate threw during wait for "${label}"`, formatError(err));
            }
          }
        };
        obs = new MutationObserver(check);
        obs.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ['aria-checked', 'aria-expanded', 'aria-hidden', 'disabled', 'class', 'style', 'inert']
        });
        if (registerCancel) activeCancelFns.add(onCancel);
        timer = setTimeout(() => finish(null, 'timeout'), timeoutMs);
        if (isAborted?.()) finish(null, 'aborted');
      });
    }

    function dispatchEscape() {
      for (const target of [document, document.body]) {
        target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
        target?.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
      }
    }

    function setNativeValue(el, value, proto) {
      const str = String(value);
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      try {
        if (setter) setter.call(el, str);
        else el.value = str;
      } catch (err) {
        logWarn('defaults', 'Native value setter threw; falling back to direct assignment', formatError(err));
        el.value = str;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function readEditorValue(el) {
      if (el.tagName === 'TEXTAREA') return el.value;
      if (el.isContentEditable) return el.textContent === '' ? '' : el.innerText;
      return '';
    }

    function writeEditorValue(el, value) {
      const str = String(value);
      try {
        el.focus();
      } catch (err) {
        logWarn('defaults', 'editor.focus() threw', formatError(err));
      }
      if (el.tagName === 'TEXTAREA') {
        setNativeValue(el, str, HTMLTextAreaElement.prototype);
      } else if (el.isContentEditable) {
        el.textContent = str;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    }

    function getRunSettingsPanel() {
      const panel = document.querySelector(SEL.runSettingsPanel);
      return panel && isElementVisible(panel) ? panel : null;
    }

    function getVisibleSelectPanels() {
      return [...document.querySelectorAll(SEL.selectPanel)].filter(isElementVisible);
    }

    function readSelectValue(sel) {
      const holder = sel.querySelector('.mat-mdc-select-value-text')
        || sel.querySelector('.mat-mdc-select-value')
        || sel.querySelector('mat-select-trigger')
        || sel;
      const clone = holder.cloneNode(true);
      clone.querySelectorAll('mat-option, .mat-mdc-select-min-line ~ *').forEach((n) => n.remove());
      return normText(clone.textContent);
    }

    function findThinkingSelect(panel) {
      const scope = panel || document;
      const direct = scope.querySelector(SEL.thinkingSelect);
      if (direct) return direct;
      for (const sel of scope.querySelectorAll('mat-select')) {
        if (/thinking/i.test(sel.getAttribute('aria-label') || '')) return sel;
      }
      return null;
    }

    function getModelTitleText(box) {
      return normText(box?.querySelector('.title')?.textContent);
    }

    function getModelSlugText(box) {
      return normText(box?.querySelector('[data-test-id="model-name"]')?.textContent);
    }

    function getModelDisplayText(box) {
      if (!box) return '';
      return getModelTitleText(box) || getModelSlugText(box) || stripIconsText(box.querySelector('button') || box);
    }

    function normalizeToolKey(label) {
      const key = normText(label).toLowerCase();
      if (key === 'browse the url context') return 'url context';
      return key;
    }

    function getSwitchLabel(btn) {
      const aria = normText(btn.getAttribute('aria-label'));
      if (aria) return aria;
      const row = btn.closest('div, li, label');
      if (!row) return '';
      const clone = row.cloneNode(true);
      clone.querySelectorAll(`${ICON_SELECTOR}, button, [role="switch"]`).forEach((n) => n.remove());
      return normText(clone.textContent);
    }

    function isSwitchDisabled(btn) {
      return Boolean(btn.disabled || btn.getAttribute('aria-disabled') === 'true' || /--disabled/.test(btn.className || ''));
    }

    function findToolsSectionContainer(panel) {
      if (!panel) return null;
      const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        if (!/^tools$/i.test(normText(node.nodeValue))) continue;
        const heading = node.parentElement;
        if (!heading || heading.closest('button, [role="button"], [role="switch"], a, input, textarea, mat-select')) continue;
        for (let curr = heading.parentElement; curr && curr !== panel; curr = curr.parentElement) {
          const switches = curr.querySelectorAll(SEL.switchBtn);
          if (switches.length > 0) return curr;
        }
      }
      return null;
    }

    function getToolSwitches(panel) {
      if (!panel) return [];
      const container = findToolsSectionContainer(panel) || panel;
      const found = new Set();
      const result = [];
      for (const btn of container.querySelectorAll(SEL.switchBtn)) {
        if (found.has(btn)) continue;
        const label = getSwitchLabel(btn);
        if (!label || CFG.skipToolRe.test(label)) continue;
        if (!findToolsSectionContainer(panel)) {
          if (!/(grounding|google search|code execution|url context|maps|browse)/i.test(label)) continue;
        }
        found.add(btn);
        result.push({ btn, label, key: normalizeToolKey(label) });
      }
      return result;
    }

    function readSystemInstructionsPreview(panel) {
      const scope = panel || document;
      const host = scope.querySelector('ms-system-instructions-panel');
      if (!host) return null;
      const sub = host.querySelector(SEL.systemInstructionsPreview);
      if (!sub) return null;
      return sub.classList.contains('has-value') ? sub.textContent : '';
    }

    function findVisibleSystemInstructionsEditor() {
      const selectors = [
        'ms-system-instructions textarea',
        'ms-system-instructions-panel textarea',
        'ms-sliding-right-panel textarea',
        'mat-dialog-container textarea',
        '[role="dialog"] textarea',
        SEL.systemInstructionsTextarea,
        'ms-run-settings textarea',
        'ms-system-instructions [contenteditable="true"]',
        'ms-system-instructions-panel [contenteditable="true"]'
      ].join(', ');
      for (const el of document.querySelectorAll(selectors)) {
        if (!isElementVisible(el)) continue;
        if (el.closest('ms-chat-turn') || el.closest(PROMPT_COMPOSER_SELECTOR) || el.closest(SEL.modelSelector)) continue;
        return el;
      }
      return null;
    }

    function getSystemInstructionsEditor(rawTarget) {
      if (!rawTarget || rawTarget.nodeType !== 1) return null;
      let el = rawTarget;
      if (el.isContentEditable) {
        while (el.parentElement?.isContentEditable) el = el.parentElement;
      } else if (el.tagName !== 'TEXTAREA') {
        return null;
      }
      if (el.closest('ms-chat-turn') || el.closest(PROMPT_COMPOSER_SELECTOR) || el.closest(SEL.modelSelector)) return null;

      if (/system\s*instruction/i.test(el.getAttribute('aria-label') || '')) return el;
      if (/system\s*instruction|tone and style/i.test(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '')) return el;
      if (el.closest(SEL.systemInstructionsPanel)) return el;

      const panelOrDialog = el.closest('ms-sliding-right-panel, mat-dialog-container, [role="dialog"]');
      if (panelOrDialog) {
        if (userOpenedSysInstr || /system\s*instruction/i.test(panelOrDialog.textContent || '')) return el;
      }
      if (el.tagName === 'TEXTAREA' && el.closest(SEL.runSettingsPanel)) return el;
      return null;
    }

    function flushSystemInstructionsSave() {
      if (sysInstrSaveTimer) {
        clearTimeout(sysInstrSaveTimer);
        sysInstrSaveTimer = null;
      }
      if (pendingSysInstrValue === null) return;
      const val = pendingSysInstrValue;
      pendingSysInstrValue = null;
      logInfo('capture', 'Flushing system instructions save', { length: val.length, isEmpty: val.length === 0 });
      updateDefaults((d) => { d.systemInstructions = val; });
    }

    function scheduleSystemInstructionsSave(val) {
      pendingSysInstrValue = val;
      clearTimeout(sysInstrSaveTimer);
      sysInstrSaveTimer = setTimeout(flushSystemInstructionsSave, CFG.sysInstrDebounceMs);
    }

    function watchSystemInstructionsPreviewClose() {
      const token = ++sysInstrWatchToken;
      let sawEditor = Boolean(findVisibleSystemInstructionsEditor());
      const startedAt = performance.now();

      const poll = () => {
        if (token !== sysInstrWatchToken || !userOpenedSysInstr || isApplying || !isUnsavedAiStudioUrl(location.href)) return;
        const editorOpen = Boolean(findVisibleSystemInstructionsEditor());
        if (editorOpen) {
          sawEditor = true;
          if (performance.now() - startedAt < 120000) setTimeout(poll, 220);
          return;
        }
        if (sawEditor) {
          userOpenedSysInstr = false;
          setTimeout(() => {
            if (token !== sysInstrWatchToken || !canCapture()) return;
            const afterText = readSystemInstructionsPreview(getRunSettingsPanel());
            if (afterText !== null && afterText !== sysInstrBaselineText) {
              logInfo('capture', 'Detected system instructions change from preview on close', {
                prevLength: typeof sysInstrBaselineText === 'string' ? sysInstrBaselineText.length : null,
                nextLength: afterText.length,
                isEmpty: afterText.length === 0
              });
              updateDefaults((d) => { d.systemInstructions = afterText; });
            }
          }, 120);
          return;
        }
        if (performance.now() - startedAt < 5000) setTimeout(poll, 160);
        else userOpenedSysInstr = false;
      };
      setTimeout(poll, 160);
    }

    async function closeSelectOverlays(runToken = null) {
      const backdrop = document.querySelector('.cdk-overlay-backdrop');
      if (backdrop) backdrop.click();
      dispatchEscape();
      const closed = await waitFor(() => !getVisibleSelectPanels().length, 1200, {
        isAborted: runToken !== null ? () => isRunCanceled(runToken) : null,
        registerCancel: runToken !== null,
        label: 'close-select-overlays'
      });
      if (!closed && (runToken === null || !isRunCanceled(runToken))) {
        logWarn('defaults', 'Select overlay did not close within timeout');
      }
    }

    async function closeModelPickerIfOpen(runToken = null) {
      const closeBtn = document.querySelector(SEL.modelClosePanelBtn);
      if (closeBtn && isElementVisible(closeBtn)) {
        closeBtn.click();
        if (runToken !== null) await sleepForRun(250, runToken, 'close-model-picker');
        else await sleep(250);
        return;
      }
      const search = document.querySelector(SEL.modelSearchInput);
      if (search && isElementVisible(search)) {
        await closeSelectOverlays(runToken);
      }
    }

    async function closeSystemInstructionsEditor(editor, panel, runToken = null) {
      const isClosed = () => !findVisibleSystemInstructionsEditor();
      const isNotClosePanelBtn = (btn) => !/\bclose run settings\b/i.test(getAccessibleLabel(btn));
      const waitOpts = (label) => ({
        isAborted: runToken !== null ? () => isRunCanceled(runToken) : null,
        registerCancel: runToken !== null,
        label
      });

      const slidingPanel = editor?.closest('ms-sliding-right-panel') || panel?.querySelector('ms-sliding-right-panel');
      if (slidingPanel) {
        const backBtn = [...slidingPanel.querySelectorAll('button, [role="button"]')].find((btn) => {
          if (!isElementVisible(btn) || !isNotClosePanelBtn(btn)) return false;
          if (btn.classList.contains('back-button')) return true;
          const label = getAccessibleLabel(btn);
          const icon = getIconText(btn);
          return /\b(back|close|dismiss|done|save)\b/.test(label) || /^(arrow_back|arrow_back_ios|chevron_left|close)$/.test(icon);
        });
        if (backBtn) {
          backBtn.click();
          if (await waitFor(isClosed, 1800, waitOpts('sysinstr-close-sliding-back'))) return;
        }
      }

      const subviewBack = panel?.querySelector('.overlay-header.is-subview button.back-button, .overlay-header.is-subview button');
      if (subviewBack && isElementVisible(subviewBack) && isNotClosePanelBtn(subviewBack)) {
        subviewBack.click();
        if (await waitFor(isClosed, 1800, waitOpts('sysinstr-close-subview-back'))) return;
      }

      const dialog = editor?.closest('mat-dialog-container, [role="dialog"]');
      if (dialog) {
        for (const btn of dialog.querySelectorAll('button, [role="button"]')) {
          if (!isElementVisible(btn)) continue;
          if (/^(save|done|apply|ok)$/.test(getAccessibleLabel(btn, true))) {
            btn.click();
            if (await waitFor(() => !dialog.isConnected || !isElementVisible(dialog), 1500, waitOpts('sysinstr-close-dialog-save'))) return;
            break;
          }
        }
        for (const btn of dialog.querySelectorAll('button, [role="button"]')) {
          if (!isElementVisible(btn)) continue;
          if (/\b(close|dismiss)\b/.test(getAccessibleLabel(btn)) || getIconText(btn) === 'close') {
            btn.click();
            if (await waitFor(() => !dialog.isConnected || !isElementVisible(dialog), 1500, waitOpts('sysinstr-close-dialog-close'))) return;
            break;
          }
        }
      }

      dispatchEscape();
      const closed = await waitFor(isClosed, 1200, waitOpts('sysinstr-close-escape'));
      if (!closed && (runToken === null || !isRunCanceled(runToken))) {
        logWarn('defaults', 'System instructions editor did not confirm closed');
      }
    }

    async function openRunSettingsIfNeeded(runToken) {
      const waitOpts = (label) => ({ isAborted: () => isRunCanceled(runToken), registerCancel: true, label });
      const existing = getRunSettingsPanel();
      if (existing) {
        logInfo('defaults', 'Run settings panel already open');
        return { panel: existing, openedByScript: false };
      }
      const appeared = await waitFor(() => getRunSettingsPanel(), CFG.existingPanelWaitMs, waitOpts('existing-run-settings-panel'));
      if (appeared) {
        logInfo('defaults', 'Run settings panel appeared during wait');
        return { panel: appeared, openedByScript: false };
      }
      if (isRunCanceled(runToken)) return { panel: null, openedByScript: false };
      const toggle = await waitFor(() => {
        const b = document.querySelector(SEL.toggleRunSettingsBtn);
        return b && isElementVisible(b) ? b : null;
      }, CFG.toggleBtnWaitMs, waitOpts('toggle-run-settings-btn'));
      if (!toggle) {
        if (!isRunCanceled(runToken)) logWarn('defaults', 'Toggle Run settings button not found or not visible');
        return { panel: null, openedByScript: false };
      }
      if (isRunCanceled(runToken)) return { panel: null, openedByScript: false };
      logInfo('defaults', 'Clicking Run settings toggle button');
      toggle.click();
      const opened = await waitFor(() => getRunSettingsPanel(), CFG.panelOpenWaitMs, waitOpts('run-settings-panel-after-click'));
      if (!opened && !isRunCanceled(runToken)) {
        logWarn('defaults', 'Run settings panel did not open after clicking toggle');
      }
      return { panel: opened, openedByScript: true };
    }

    async function closeRunSettingsPanel(panel) {
      if (!panel) return;
      for (const btn of panel.querySelectorAll('button, [role="button"]')) {
        if (!isElementVisible(btn)) continue;
        const label = getAccessibleLabel(btn);
        const icon = getIconText(btn);
        if ((/\b(close|dismiss|hide)\b/.test(label) && !/\bcode\b/.test(label)) || icon === 'close') {
          logInfo('defaults', 'Closing Run settings panel via close button');
          btn.click();
          const gone = await waitFor(() => !getRunSettingsPanel(), 2000, { label: 'close-run-settings-btn' });
          if (gone) return;
          break;
        }
      }
      const toggle = document.querySelector(SEL.toggleRunSettingsBtn);
      if (toggle && isElementVisible(toggle) && getRunSettingsPanel()) {
        logInfo('defaults', 'Closing Run settings panel via toggle button fallback');
        toggle.click();
        await waitFor(() => !getRunSettingsPanel(), 2000, { label: 'close-run-settings-toggle' });
      }
    }

    function matchesModelDisplay(box, modelDef) {
      if (!box) return false;
      const slug = getModelSlugText(box).toLowerCase();
      const title = getModelTitleText(box).toLowerCase();
      const fallback = stripIconsText(box.querySelector('button') || box).toLowerCase();
      const shortId = modelDef.id ? modelDef.id.replace(/^models\//, '').toLowerCase() : '';
      const targetLabel = modelDef.label ? modelDef.label.toLowerCase() : '';
      if (shortId && (slug === shortId || title.includes(shortId) || (!slug && fallback.includes(shortId)))) return true;
      if (targetLabel && (title === targetLabel || slug === targetLabel)) return true;
      if (targetLabel && !slug && !title && fallback.includes(targetLabel)) return true;
      return false;
    }

    function findModelRow(modelDef) {
      if (modelDef.id) {
        const shortId = modelDef.id.replace(/^models\//, '');
        const byFull = document.getElementById(`${SEL.modelRowPrefix}${modelDef.id}`);
        if (byFull) return byFull;
        const byShort = document.getElementById(`${SEL.modelRowPrefix}${shortId}`);
        if (byShort) return byShort;
      }
      const targetLabel = (modelDef.label || modelDef.id.replace(/^models\//, '')).toLowerCase();
      if (!targetLabel) return null;
      const candidates = document.querySelectorAll(`[id^="${SEL.modelRowPrefix}"]`);
      for (const row of candidates) {
        const text = stripIconsText(row).toLowerCase();
        if (text === targetLabel || text.startsWith(`${targetLabel} `) || text.includes(targetLabel)) return row;
      }
      return null;
    }

    async function applyModel(modelDef, runToken) {
      if (!modelDef) return false;
      const waitOpts = (label) => ({ isAborted: () => isRunCanceled(runToken), registerCancel: true, label });
      const box = await waitFor(() => document.querySelector(SEL.modelSelector), 4000, waitOpts('model-selector'));
      if (!box || isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return false;
      if (matchesModelDisplay(box, modelDef)) {
        logInfo('defaults', 'Saved model already active', { model: modelDef.id || modelDef.label });
        return false;
      }

      const trigger = box.querySelector('button') || box;
      logInfo('defaults', 'Opening model picker to apply saved model', { model: modelDef.id || modelDef.label });
      trigger.click();
      const search = await waitFor(() => {
        const s = document.querySelector(SEL.modelSearchInput);
        return s && isElementVisible(s) ? s : null;
      }, 5000, waitOpts('model-search-input'));
      if (!search) {
        if (!isRunCanceled(runToken)) {
          await closeModelPickerIfOpen(runToken);
          logInfo('defaults', 'Model search input not found; skipping saved model');
        }
        return false;
      }

      const query = modelDef.id || modelDef.label;
      setNativeValue(search, query, HTMLInputElement.prototype);
      let row = await waitFor(() => findModelRow(modelDef), 3500, waitOpts('model-row-by-id'));
      if (!row && !isRunCanceled(runToken) && modelDef.id && modelDef.label && modelDef.label !== query) {
        setNativeValue(search, modelDef.label, HTMLInputElement.prototype);
        row = await waitFor(() => findModelRow(modelDef), 2500, waitOpts('model-row-by-label'));
      }
      if (!row) {
        if (!isRunCanceled(runToken)) {
          await closeModelPickerIfOpen(runToken);
          logInfo('defaults', 'Saved model unavailable; skipping', { query });
        }
        return false;
      }

      row.click();
      await waitFor(() => matchesModelDisplay(document.querySelector(SEL.modelSelector), modelDef), 4000, waitOpts('model-selection-confirmed'));
      if (isRunCanceled(runToken)) return true;
      await closeModelPickerIfOpen(runToken);
      await sleepForRun(650, runToken, 'post-model-settle');
      logInfo('defaults', 'Applied saved model', { model: modelDef.id || modelDef.label });
      return true;
    }

    async function applyThinkingLevel(targetLevel, panel, runToken) {
      if (!targetLevel) return false;
      const waitOpts = (label) => ({ isAborted: () => isRunCanceled(runToken), registerCancel: true, label });
      const sel = await waitFor(() => findThinkingSelect(panel || getRunSettingsPanel()), 3000, waitOpts('thinking-select'));
      if (!sel || isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return false;
      if (sel.getAttribute('aria-disabled') === 'true' || sel.hasAttribute('disabled')) {
        logInfo('defaults', 'Thinking level selector is disabled; skipping', { targetLevel });
        return false;
      }
      const current = readSelectValue(sel);
      if (current.toLowerCase() === targetLevel.toLowerCase()) {
        logInfo('defaults', 'Saved thinking level already active', { targetLevel });
        return false;
      }

      if (getVisibleSelectPanels().length) await closeSelectOverlays(runToken);
      if (isRunCanceled(runToken)) return false;
      sel.click();
      const options = await waitFor(() => {
        const panels = getVisibleSelectPanels();
        if (!panels.length) return null;
        const opts = [...panels[panels.length - 1].querySelectorAll(SEL.selectOption)];
        return opts.length ? opts : null;
      }, 3500, waitOpts('thinking-select-options'));
      if (!options) {
        if (!isRunCanceled(runToken)) await closeSelectOverlays(runToken);
        return false;
      }
      const match = options.find((o) => normText(o.textContent).toLowerCase() === targetLevel.toLowerCase());
      if (!match) {
        if (!isRunCanceled(runToken)) {
          await closeSelectOverlays(runToken);
          logInfo('defaults', 'Saved thinking level unavailable; skipping', { targetLevel });
        }
        return false;
      }
      match.click();
      await waitFor(() => !getVisibleSelectPanels().length, 2500, waitOpts('thinking-select-closed'));
      await sleepForRun(150, runToken, 'post-thinking-settle');
      logInfo('defaults', 'Applied saved thinking level', { from: current, to: targetLevel });
      return true;
    }

    async function applySystemInstructions(targetText, panel, runToken) {
      if (targetText === null || isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return false;
      const scope = panel || getRunSettingsPanel() || document;

      // Skip opening the sliding panel if the card preview already matches exactly.
      const preview = readSystemInstructionsPreview(scope);
      if (preview !== null && preview === targetText) {
        logInfo('defaults', 'System instructions already match preview', { length: targetText.length });
        return false;
      }

      // If an inline editor is already open, update it directly.
      const alreadyOpen = findVisibleSystemInstructionsEditor();
      if (alreadyOpen) {
        if (readEditorValue(alreadyOpen) !== targetText) {
          writeEditorValue(alreadyOpen, targetText);
          logInfo('defaults', 'Updated already-open system instructions editor', { length: targetText.length });
          await sleepForRun(180, runToken, 'post-sysinstr-inline-write');
          return true;
        }
        return false;
      }

      // Avoid flashing the System instructions panel on fresh chats when saved value is empty.
      if (targetText === '' && (preview === null || preview === '')) {
        logInfo('defaults', 'Skipping empty system instructions on fresh chat');
        return false;
      }

      const host = scope.querySelector('ms-system-instructions-panel') || scope.querySelector(SEL.systemInstructionsPanel);
      const triggerBtn = host?.querySelector(SEL.systemInstructionsCardBtn) || host?.querySelector('button, [role="button"]');
      if (!triggerBtn || !isElementVisible(triggerBtn)) {
        logWarn('defaults', 'System instructions card button not found/visible; skipping');
        return false;
      }

      triggerBtn.click();
      const editor = await waitFor(() => findVisibleSystemInstructionsEditor(), 3500, {
        isAborted: () => isRunCanceled(runToken),
        registerCancel: true,
        label: 'system-instructions-editor'
      });
      if (!editor) {
        if (!isRunCanceled(runToken)) logInfo('defaults', 'System instructions editor not found; skipping');
        return false;
      }

      let wrote = false;
      if (readEditorValue(editor) !== targetText) {
        writeEditorValue(editor, targetText);
        wrote = true;
        logInfo('defaults', 'Applied saved system instructions', { length: targetText.length, isEmpty: targetText.length === 0 });
        await sleepForRun(220, runToken, 'post-sysinstr-write');
      }

      if (!isRunCanceled(runToken)) {
        await closeSystemInstructionsEditor(editor, panel || getRunSettingsPanel(), runToken);
        await sleepForRun(120, runToken, 'post-sysinstr-close');
      }
      return wrote;
    }

    async function applyTools(savedTools, panel, runToken) {
      const entries = Object.entries(savedTools || {});
      if (!entries.length || isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return false;
      const switches = getToolSwitches(panel || getRunSettingsPanel());
      if (!switches.length) {
        logInfo('defaults', 'No tool switches found in Run settings panel', { expectedKeys: entries.map(([k]) => k) });
        return false;
      }
      let mutated = false;
      for (const { btn, key } of switches) {
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return mutated;
        if (!Object.prototype.hasOwnProperty.call(savedTools, key)) continue;
        if (isSwitchDisabled(btn)) {
          logInfo('defaults', 'Tool switch disabled; skipping', { tool: key });
          continue;
        }
        const want = Boolean(savedTools[key]);
        const isOn = () => btn.getAttribute('aria-checked') === 'true';
        if (isOn() === want) continue;
        btn.click();
        mutated = true;
        await waitFor(() => (isOn() === want ? true : null), 1500, {
          isAborted: () => isRunCanceled(runToken),
          registerCancel: true,
          label: `tool-toggle:${key}`
        });
        logInfo('defaults', 'Applied saved tool toggle', { tool: key, enabled: want });
        await sleepForRun(80, runToken, `post-tool-toggle:${key}`);
      }
      return mutated;
    }

    async function applyDefaultsForCurrentVisit(expectedVisit) {
      if (isApplying) {
        logInfo('defaults', 'Run skipped because another apply is active; will reschedule when it clears', { expectedVisit, visitSeq, appliedVisitSeq });
        return;
      }
      if (expectedVisit !== visitSeq) {
        logInfo('defaults', 'Skipping stale visit', { expectedVisit, visitSeq });
        return;
      }
      if (appliedVisitSeq === expectedVisit) {
        logVerbose('defaults', 'Visit already applied', { expectedVisit });
        return;
      }
      if (userAbortedVisitSeq === expectedVisit) {
        logInfo('defaults', 'Skipping visit because user interacted first', { expectedVisit });
        return;
      }
      if (!isUnsavedAiStudioUrl(location.href)) {
        logInfo('defaults', 'Skipping apply; URL is not an unsaved AI Studio chat', { url: location.href });
        return;
      }
      if (document.readyState === 'loading') {
        scheduleVisitApply(CFG.applyDelayMs, 'await-dom-ready');
        return;
      }
      if (document.visibilityState !== 'visible') {
        if (!waitingForVisibility) {
          waitingForVisibility = true;
          logInfo('defaults', 'Tab is hidden; deferring defaults apply and timeout clock until visible', { expectedVisit });
        }
        return;
      }

      const defaults = loadDefaults();
      if (!hasAnySavedDefault(defaults)) {
        if (emptyDefaultsRetries < CFG.emptyDefaultsMaxRetries) {
          emptyDefaultsRetries += 1;
          logInfo('defaults', `No saved defaults found yet; retrying read (${emptyDefaultsRetries}/${CFG.emptyDefaultsMaxRetries}) in ${CFG.emptyDefaultsRetryDelayMs}ms`, { expectedVisit });
          clearPendingTimers();
          applyTimer = setTimeout(() => {
            applyTimer = null;
            applyDefaultsForCurrentVisit(expectedVisit);
          }, CFG.emptyDefaultsRetryDelayMs);
          return;
        }
        logInfo('defaults', 'No saved defaults found after retries; marking visit complete', { expectedVisit, retries: emptyDefaultsRetries });
        appliedVisitSeq = expectedVisit;
        emptyDefaultsRetries = 0;
        return;
      }
      emptyDefaultsRetries = 0;

      const startedAt = performance.now();
      const runToken = ++activeRunToken;
      isApplying = true;
      userTouchedPanel = false;
      userOpenedSysInstr = false;
      sysInstrWatchToken += 1;
      let openedByScript = carryOverOpenedPanel;
      carryOverOpenedPanel = false;
      let panel = null;
      let completedCleanly = false;
      let retryableFailure = false;
      let failureReason = null;
      let didMutateSettings = false;

      logInfo('defaults', 'Starting defaults apply', {
        visit: expectedVisit,
        runToken,
        retry: applyRetryCount,
        carriedPanelOpen: openedByScript,
        url: location.href
      });

      try {
        const ready = await waitFor(
          () => document.querySelector(`${SEL.runSettingsPanel}, ${SEL.toggleRunSettingsBtn}, ${SEL.rightSidePanel}`),
          CFG.readyTimeoutMs,
          { isAborted: () => isRunCanceled(runToken), registerCancel: true, label: 'aistudio-ui-ready' }
        );
        if (!ready) {
          if (isRunCanceled(runToken)) return;
          retryableFailure = true;
          failureReason = 'ready-timeout';
          return;
        }
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;

        const opened = await openRunSettingsIfNeeded(runToken);
        openedByScript = openedByScript || opened.openedByScript;
        panel = opened.panel;
        if (!panel) {
          if (isRunCanceled(runToken)) return;
          retryableFailure = true;
          failureReason = 'panel-open-timeout';
          return;
        }
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;

        if (!(await sleepForRun(250, runToken, 'post-panel-settle'))) return;

        if (defaults.model) {
          const changedModel = await applyModel(defaults.model, runToken);
          if (changedModel) didMutateSettings = true;
          if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;
          if (changedModel || !getRunSettingsPanel()) {
            const reopened = await openRunSettingsIfNeeded(runToken);
            panel = reopened.panel || panel;
            openedByScript = openedByScript || reopened.openedByScript;
            if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;
          }
        }

        if (await applyThinkingLevel(defaults.thinkingLevel, panel, runToken)) didMutateSettings = true;
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;

        if (await applySystemInstructions(defaults.systemInstructions, panel, runToken)) didMutateSettings = true;
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;

        if (await applyTools(defaults.tools, panel, runToken)) didMutateSettings = true;
        if (isRunCanceled(runToken) || !isUnsavedAiStudioUrl(location.href)) return;

        completedCleanly = true;
        appliedVisitSeq = expectedVisit;
        applyRetryCount = 0;
      } catch (err) {
        logWarn('defaults', 'Unexpected error during defaults apply', formatError(err));
        retryableFailure = true;
        failureReason = 'exception';
      } finally {
        let hasQueuedNewerVisit = visitSeq !== expectedVisit && isUnsavedAiStudioUrl(location.href) && userAbortedVisitSeq !== visitSeq;
        const willRetry = retryableFailure
          && !completedCleanly
          && !isRunCanceled(runToken)
          && !userTouchedPanel
          && userAbortedVisitSeq !== expectedVisit
          && expectedVisit === visitSeq
          && isUnsavedAiStudioUrl(location.href)
          && applyRetryCount < CFG.maxApplyRetries;

        if ((hasQueuedNewerVisit || willRetry) && openedByScript && !userTouchedPanel && isUnsavedAiStudioUrl(location.href)) {
          carryOverOpenedPanel = true;
          logInfo('defaults', 'Keeping Run settings panel open for queued visit or retry', { hasQueuedNewerVisit, willRetry });
        } else if (openedByScript && !userTouchedPanel && isUnsavedAiStudioUrl(location.href)) {
          await sleep(180);
          hasQueuedNewerVisit = visitSeq !== expectedVisit && isUnsavedAiStudioUrl(location.href) && userAbortedVisitSeq !== visitSeq;
          if (hasQueuedNewerVisit && !userTouchedPanel) {
            carryOverOpenedPanel = true;
            logInfo('defaults', 'Newer visit arrived during close delay; keeping Run settings panel open');
          } else {
            const livePanel = getRunSettingsPanel();
            if (livePanel && !userTouchedPanel) await closeRunSettingsPanel(livePanel);
          }
        }

        isApplying = false;
        if (!userTouchedPanel && (completedCleanly || didMutateSettings)) {
          captureCooldownUntil = performance.now() + CFG.captureCooldownMs;
        }

        const elapsedMs = Math.round(performance.now() - startedAt);
        logInfo('defaults', 'Finished defaults apply attempt', {
          visit: expectedVisit,
          runToken,
          completedCleanly,
          didMutateSettings,
          canceled: isRunCanceled(runToken),
          userTouchedPanel,
          failureReason,
          elapsedMs
        });

        if (visitSeq !== appliedVisitSeq && userAbortedVisitSeq !== visitSeq && isUnsavedAiStudioUrl(location.href)) {
          if (visitSeq !== expectedVisit) {
            if (!applyTimer && !waitingForDomReady && !waitingForVisibility) {
              logInfo('defaults', 'Rescheduling queued newer visit now that isApplying cleared', { visitSeq, appliedVisitSeq });
              scheduleVisitApply(CFG.rescheduleDelayMs, 'reschedule-after-release');
            }
          } else if (willRetry) {
            applyRetryCount += 1;
            logWarn('defaults', `Scheduling retry (${applyRetryCount}/${CFG.maxApplyRetries}) in ${CFG.applyRetryDelayMs}ms`, { failureReason, visit: expectedVisit });
            scheduleVisitApply(CFG.applyRetryDelayMs, `retry:${failureReason}`);
          } else if (retryableFailure && !completedCleanly) {
            logWarn('defaults', 'Exhausted automatic retries; locking visit as complete', { visit: expectedVisit, failureReason, retries: applyRetryCount });
            appliedVisitSeq = expectedVisit;
          }
        }
      }
    }

    function scheduleVisitApply(delayMs = CFG.applyDelayMs, reason = 'scheduled') {
      if (!isUnsavedAiStudioUrl(location.href)) return;
      if (document.readyState === 'loading') {
        if (!waitingForDomReady) {
          waitingForDomReady = true;
          logInfo('defaults', 'Deferring defaults apply timer until DOMContentLoaded', { visitSeq, delayMs, reason });
          document.addEventListener('DOMContentLoaded', () => {
            waitingForDomReady = false;
            if (isUnsavedAiStudioUrl(location.href) && visitSeq !== appliedVisitSeq && userAbortedVisitSeq !== visitSeq) {
              logInfo('defaults', 'DOMContentLoaded fired; arming apply timer', { visitSeq, delayMs });
              scheduleVisitApply(delayMs, 'dom-content-loaded');
            }
          }, { once: true });
        }
        return;
      }
      const expectedVisit = visitSeq;
      clearPendingTimers();
      logVerbose('defaults', 'Scheduled apply timer', { expectedVisit, delayMs, reason });
      applyTimer = setTimeout(() => {
        applyTimer = null;
        applyDefaultsForCurrentVisit(expectedVisit);
      }, delayMs);
    }

    function startNewChatVisit(delayMs = CFG.applyDelayMs, reason = 'unspecified') {
      visitSeq += 1;
      emptyDefaultsRetries = 0;
      applyRetryCount = 0;
      waitingForVisibility = false;
      userOpenedSysInstr = false;
      sysInstrWatchToken += 1;
      clearPendingTimers();
      cancelActiveRun(`new-visit:${reason}`);
      logInfo('defaults', 'Started new-chat visit', { visitSeq, delayMs, reason, readyState: document.readyState, visibilityState: document.visibilityState });
      scheduleVisitApply(delayMs, reason);
    }

    function watchThinkingSelectChange(sel) {
      if (!sel || !canCapture()) return;
      const before = readSelectValue(sel);
      const token = ++thinkingWatchToken;
      const startedAt = performance.now();
      const poll = () => {
        if (token !== thinkingWatchToken || !isUnsavedAiStudioUrl(location.href) || isApplying) return;
        const after = sel.isConnected ? readSelectValue(sel) : '';
        if (!getVisibleSelectPanels().length) {
          if (after && after !== before && canCapture()) {
            logInfo('capture', 'Captured thinking level change', { from: before, to: after });
            updateDefaults((d) => { d.thinkingLevel = after; });
          }
          return;
        }
        if (performance.now() - startedAt < 15000) setTimeout(poll, 160);
      };
      setTimeout(poll, 220);
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !waitingForVisibility) return;
      waitingForVisibility = false;
      if (isUnsavedAiStudioUrl(location.href) && visitSeq !== appliedVisitSeq && userAbortedVisitSeq !== visitSeq) {
        logInfo('defaults', 'Tab became visible; scheduling deferred defaults apply', { visitSeq });
        scheduleVisitApply(CFG.applyDelayMs, 'tab-visible');
      }
    }, true);

    urlChangeListeners.add((prevUrl, nextUrl, source, meta) => {
      if (isUnsavedAiStudioUrl(prevUrl) && !isUnsavedAiStudioUrl(nextUrl)) {
        flushSystemInstructionsSave();
      }
      if (isUnsavedAiStudioUrl(nextUrl)) {
        if (meta?.sameUnsavedPath) {
          logInfo('defaults', 'Ignoring query/hash-only URL change on same unsaved pathname', { source, nextUrl });
          return;
        }
        startNewChatVisit(CFG.applyDelayMs, `url:${source}`);
      } else {
        clearPendingTimers();
        waitingForVisibility = false;
        carryOverOpenedPanel = false;
        userOpenedSysInstr = false;
        sysInstrWatchToken += 1;
        cancelActiveRun(`left-unsaved-url:${source}`);
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.isTrusted || e.target?.nodeType !== 1) return;
      const target = e.target;

      // Detect New chat clicks even when URL stays /prompts/new_chat.
      const newChatBtn = target.closest('button, a, [role="button"]');
      if (newChatBtn && /\b(new chat|new prompt|create prompt)\b/i.test(getAccessibleLabel(newChatBtn, true)) && !newChatBtn.closest(CHAT_CONTENT_SELECTOR)) {
        flushSystemInstructionsSave();
        startNewChatVisit(550, 'new-chat-click');
        return;
      }

      if (target.closest(SEL.toggleRunSettingsBtn) || target.closest(SEL.runSettingsPanel)) {
        if (isPendingOrActiveForVisit()) {
          abortForUserInteraction('run-settings-click');
          return;
        }
      }

      if (!canCapture()) return;

      // Track user opening the System instructions card (and watch card preview on close).
      if (target.closest(SEL.systemInstructionsCardBtn) || target.closest('ms-system-instructions-panel')) {
        if (!findVisibleSystemInstructionsEditor()) {
          userOpenedSysInstr = true;
          sysInstrBaselineText = readSystemInstructionsPreview(getRunSettingsPanel());
          logVerbose('capture', 'User opened system instructions panel', {
            baselineLength: typeof sysInstrBaselineText === 'string' ? sysInstrBaselineText.length : null
          });
          watchSystemInstructionsPreviewClose();
        }
      }

      // Model picker row selection.
      const modelRow = target.closest(`[id^="${SEL.modelRowPrefix}"]`);
      if (modelRow) {
        const modelId = modelRow.id.slice(SEL.modelRowPrefix.length).trim();
        const rowLabel = stripIconsText(modelRow);
        setTimeout(() => {
          if (!canCapture()) return;
          const displayLabel = getModelDisplayText(document.querySelector(SEL.modelSelector)) || rowLabel;
          if (modelId || displayLabel) {
            logInfo('capture', 'Captured model selection', { id: modelId, label: displayLabel });
            updateDefaults((d) => { d.model = { id: modelId, label: displayLabel }; });
          }
        }, 420);
        return;
      }

      // Thinking level mat-select opened by user.
      const clickedSelect = target.closest('mat-select');
      if (clickedSelect && clickedSelect === findThinkingSelect(getRunSettingsPanel())) {
        watchThinkingSelectChange(clickedSelect);
        return;
      }

      // Tools toggle switch clicked by user.
      const sw = target.closest(SEL.switchBtn);
      if (sw && !isSwitchDisabled(sw)) {
        const panel = getRunSettingsPanel();
        if (panel && panel.contains(sw)) {
          const toolEntry = getToolSwitches(panel).find((t) => t.btn === sw);
          if (toolEntry) {
            setTimeout(() => {
              if (!canCapture() || !sw.isConnected || isSwitchDisabled(sw)) return;
              const isOn = sw.getAttribute('aria-checked') === 'true';
              logInfo('capture', 'Captured tool toggle', { tool: toolEntry.key, enabled: isOn });
              updateDefaults((d) => { d.tools[toolEntry.key] = isOn; });
            }, 90);
          }
        }
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!e.isTrusted || !canCapture()) return;
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const sel = e.target?.closest?.('mat-select');
        if (sel && sel === findThinkingSelect(getRunSettingsPanel())) {
          watchThinkingSelectChange(sel);
        }
      }
    }, true);

    const onSysInstrEdit = (e) => {
      if (!e.isTrusted) return;
      if (e.target?.nodeType === 1 && e.target.closest(PROMPT_COMPOSER_SELECTOR) && isPendingOrActiveForVisit()) {
        abortForUserInteraction('prompt-composer-input');
        return;
      }
      if (!canCapture()) return;
      const editor = getSystemInstructionsEditor(e.target);
      if (!editor) return;
      scheduleSystemInstructionsSave(readEditorValue(editor));
    };
    document.addEventListener('input', onSysInstrEdit, true);
    document.addEventListener('change', onSysInstrEdit, true);
    document.addEventListener('paste', (e) => {
      if (!e.isTrusted) return;
      const target = e.target;
      if (target?.nodeType === 1 && target.closest(PROMPT_COMPOSER_SELECTOR) && isPendingOrActiveForVisit()) {
        abortForUserInteraction('prompt-composer-paste');
        return;
      }
      setTimeout(() => {
        if (!canCapture()) return;
        const editor = getSystemInstructionsEditor(target);
        if (editor) scheduleSystemInstructionsSave(readEditorValue(editor));
      }, 0);
    }, true);
    document.addEventListener('focusout', (e) => {
      if (getSystemInstructionsEditor(e.target)) flushSystemInstructionsSave();
    }, true);

    window.addEventListener('pagehide', flushSystemInstructionsSave, true);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) flushSystemInstructionsSave();
    }, true);

    if (isUnsavedAiStudioUrl(location.href)) {
      startNewChatVisit(CFG.applyDelayMs, 'initial-load');
    } else {
      logInfo('defaults', 'Initial URL is not an unsaved AI Studio chat; skipping initial defaults apply', { url: location.href });
    }
  }

  function initAiStudioTurnEditor() {
    const isTurnEditorTextarea = (el) => el?.tagName === 'TEXTAREA' && el.closest('ms-chat-turn') && !el.closest(PROMPT_COMPOSER_SELECTOR);

    function syncTurnEditorTextarea(ta) {
      if (!isTurnEditorTextarea(ta) || !ta.isConnected) return;
      const prevHeight = ta.style.getPropertyValue('height');
      ta.style.setProperty('max-height', 'none', 'important');
      ta.style.setProperty('overflow-y', 'hidden', 'important');
      ta.style.setProperty('height', 'auto', 'important');
      const needed = Math.max(ta.scrollHeight + 8, 48);
      const nextHeight = `${needed}px`;
      ta.style.setProperty('height', nextHeight, 'important');
      if (ta.scrollTop !== 0) ta.scrollTop = 0;
      if (prevHeight !== nextHeight) {
        logVerbose('editor', 'Resized inline turn textarea', { prevHeight, nextHeight, scrollHeight: ta.scrollHeight });
      }
    }

    function syncAllTurnEditors() {
      for (const ta of document.querySelectorAll('ms-chat-turn textarea')) {
        syncTurnEditorTextarea(ta);
      }
    }

    aiStudioHooks.onEditSync = (el) => {
      if (!el) syncAllTurnEditors();
      else if (isTurnEditorTextarea(el)) syncTurnEditorTextarea(el);
    };

    document.addEventListener('click', (e) => {
      if (e.target?.nodeType === 1 && e.target.closest('ms-chat-turn')) {
        requestAnimationFrame(syncAllTurnEditors);
      }
    }, true);
    document.addEventListener('focusin', (e) => {
      if (isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target);
    }, true);
    document.addEventListener('input', (e) => {
      if (isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target);
    }, true);
    window.addEventListener('resize', () => {
      requestAnimationFrame(syncAllTurnEditors);
    }, { passive: true });

    if (document.body) syncAllTurnEditors();
    else document.addEventListener('DOMContentLoaded', syncAllTurnEditors, { once: true });
    logInfo('editor', 'Initialized AI Studio inline turn editor sync');
  }

  function init() {
    if (!document.documentElement) {
      logWarn('init', 'document.documentElement missing; aborting init');
      return;
    }
    refreshVerboseFlag();
    logInfo('init', `Starting v${SCRIPT_VERSION}`, {
      host: location.hostname,
      url: location.href,
      readyState: document.readyState,
      visibilityState: document.visibilityState,
      isAiStudio: IS_AISTUDIO,
      isReactChat: IS_REACT_CHAT,
      verbose: isVerboseEnabled(),
      grants: {
        GM_getValue: typeof GM_getValue === 'function',
        GM_setValue: typeof GM_setValue === 'function',
        GM_xmlhttpRequest: typeof GM_xmlhttpRequest === 'function',
        GM_addStyle: typeof GM_addStyle === 'function'
      }
    });
    window.addEventListener('storage', (e) => {
      if (e.key === DEBUG_VERBOSE_STORAGE_KEY || e.key === null) {
        refreshVerboseFlag();
        logInfo('init', 'Updated verbose debug flag from storage event', { verbose: isVerboseEnabled() });
      }
    }, true);

    injectRootStyles(document);
    if (IS_AISTUDIO) {
      initAiStudioUrlNotifier();
      initRunSettingsGuard();
      initAiStudioNewChatDefaults();
      initAiStudioTurnEditor();
    }
    observeRoot(document);
    scanSubtree(document.documentElement, true);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        logInfo('init', 'DOMContentLoaded fired; ensuring root styles');
        injectRootStyles(document);
      }, { once: true });
    }

    document.addEventListener('change', (e) => {
      if (e.target?.tagName === 'SELECT') processElement(e.target, false);
    }, true);
    document.addEventListener('input', (e) => {
      let target = e.target;
      if (target?.nodeType !== 1) return;
      if (target.isContentEditable) {
        while (target.parentElement?.isContentEditable) target = target.parentElement;
        processElement(target, false);
      } else if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
        processElement(target, false);
      }
    }, true);
  }

  if (document.documentElement) init();
  else {
    logInfo('init', 'documentElement not ready at script start; waiting for DOMContentLoaded');
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();
