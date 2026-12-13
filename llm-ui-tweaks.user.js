// ==UserScript==
// @name         Auto RTL/LTR BiDi, Vazirmatn & AI Studio UI Fixes
// @namespace    bidi-auto-direction-fix
// @version      3.3.0
// @description  First-strong-letter BiDi directionality, Vazirmatn font strictly for Persian text, Tencent AI Studio & DeepSeek support, and Google AI Studio background shield, stream recovery, full-height editor, completion ding, Run settings guard, and Perf kill-switch.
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
// @grant        GM.xmlHttpRequest
// @grant        GM_addStyle
// @connect      cdn.jsdelivr.net
// ==/UserScript==

(function () {
  'use strict';

  const IS_AISTUDIO = location.hostname === 'aistudio.google.com';
  const IS_TENCENT_AISTUDIO = location.hostname === 'aistudio.tencent.ai';
  const IS_DEEPSEEK = location.hostname === 'chat.deepseek.com';
  const IS_REACT_CHAT = IS_TENCENT_AISTUDIO || IS_DEEPSEEK;
  const wordSet = (str) => new Set(str.split(' '));

  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const pageDoc = pageWin.document || document;
  const hasExportFn = typeof exportFunction === 'function';
  const hasCloneInto = typeof cloneInto === 'function';
  const exportFn = (fn, target = pageWin, opts) => (hasExportFn ? exportFunction(fn, target, opts) : fn);
  const toPageObj = (obj, target = pageWin, opts) => (hasCloneInto ? cloneInto(obj, target, opts) : obj);

  const FIRST_LETTER_RE = /\p{L}/u;
  const ALL_LETTERS_RE = /\p{L}/gu;
  const RTL_LETTER_RE = /[\u05D0-\u05F2\u0620-\u064A\u066E-\u06D5\u06E5-\u06E6\u06EE-\u06EF\u06FA-\u06FC\u06FF\u0710-\u074F\u0750-\u077F\u0780-\u07B1\u07C0-\u07FA\u0800-\u082D\u0840-\u085B\u0870-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1E94F}\u{1EE00}-\u{1EEFF}]/u;
  const RTL_LETTER_GLOBAL_RE = new RegExp(RTL_LETTER_RE.source, 'gu');
  const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
  const PERSIAN_MARKER_RE = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06C0\u06F0-\u06F9\u200C]/;
  const ARABIC_ONLY_RE = /[\u0629\u0643\u0649\u064A\u0660-\u0669]/;

  const FONT_FAMILY_NAME = 'VazirmatnFA';
  const ARABIC_UNICODE_RANGE = 'U+0600-06FF, U+0750-077F, U+0870-08FF, U+200C-200D, U+25CC, U+FB50-FDFF, U+FE70-FEFF';
  const VAZIR_FONT_URLS = [
    'https://cdn.jsdelivr.net/npm/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2',
    'https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/fonts/variable/Vazirmatn[wght].woff2'
  ];

  const STYLE_ID = 'userscript-bidi-auto-fix-style';
  const FONT_STYLE_ID = 'userscript-vazirmatn-font-face-style';
  const PERF_STYLE_ID = 'userscript-aistudio-perf-style';
  const PERF_PILL_ID = 'aistudio-perf-pill';
  const PERF_STORAGE_KEY = 'aistudio_perf_enabled_v1';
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

  // Keep 0.001ms durations so Angular/Material animationend/transitionend listeners still fire.
  const PERF_CSS_RULES = `
    html[data-aistudio-perf="1"] *,
    html[data-aistudio-perf="1"] *::before,
    html[data-aistudio-perf="1"] *::after {
      animation-duration: 0.001ms !important;
      animation-delay: 0s !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important;
      transition-delay: 0s !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      will-change: auto !important;
      scroll-behavior: auto !important;
    }
    html[data-aistudio-perf="1"] :is(.cdk-overlay-pane > *, [role="menu"], [role="listbox"], [role="dialog"]) {
      outline: 1px solid rgba(128, 128, 128, 0.35) !important;
    }
    html[data-aistudio-perf="1"] :is(.mat-ripple-element, .mdc-button__ripple, .mdc-icon-button__ripple) {
      display: none !important;
    }
    html[data-aistudio-perf="1"] ms-chat-turn {
      content-visibility: auto;
      contain-intrinsic-size: auto 480px;
      overflow-clip-margin: 40px;
      contain: layout style;
    }
    html[data-aistudio-perf="1"] ms-chat-turn[data-aistudio-perf-hidden="1"] {
      content-visibility: hidden !important;
      contain-intrinsic-size: 0 0 !important;
      height: 0 !important;
      min-height: 0 !important;
      margin-block: 0 !important;
      padding-block: 0 !important;
      border-width: 0 !important;
      overflow: hidden !important;
      pointer-events: none !important;
    }
    /* Full-height inline editor for ms-chat-turn only (leaves bottom prompt composer untouched) */
    html[data-aistudio-perf="1"] ms-chat-turn:has(textarea, [contenteditable="true"]) {
      content-visibility: visible !important;
      contain: none !important;
      overflow: visible !important;
      max-height: none !important;
    }
    html[data-aistudio-perf="1"] ms-chat-turn :is(ms-autosize-textarea, ms-chunk-editor, .chunk-editor-main):has(textarea),
    html[data-aistudio-perf="1"] ms-chat-turn div:has(> ms-autosize-textarea),
    html[data-aistudio-perf="1"] ms-chat-turn div:has(> textarea) {
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
    html[data-aistudio-perf="1"] ms-chat-turn ms-autosize-textarea::after {
      max-height: none !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
    }
    html[data-aistudio-perf="1"] ms-chat-turn textarea {
      max-height: none !important;
      overflow-y: hidden !important;
      overflow-x: hidden !important;
      box-sizing: border-box !important;
      padding-top: 6px !important;
      padding-bottom: 18px !important;
      resize: none !important;
    }
    html[data-aistudio-perf="1"] ms-chat-turn [contenteditable="true"] {
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
    /* Inline recovered partial response card */
    .aistudio-recovery-box {
      margin-top: 10px;
      border: 1px solid rgba(255, 193, 7, 0.45);
      border-radius: 10px;
      background: rgba(255, 193, 7, 0.08);
      color: inherit;
      font-size: 13px;
      line-height: 1.5;
      overflow: hidden;
    }
    .aistudio-recovery-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      cursor: pointer;
      user-select: none;
      background: rgba(255, 193, 7, 0.12);
    }
    .aistudio-recovery-title {
      font-weight: 600;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .aistudio-recovery-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    .aistudio-recovery-btn {
      background: #2b2d31;
      color: #e3e3e3;
      border: 1px solid #4d5157;
      border-radius: 5px;
      padding: 3px 8px;
      font-size: 11px;
      line-height: 1.2;
      cursor: pointer;
    }
    .aistudio-recovery-body {
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 55vh;
      overflow-y: auto;
    }
    .aistudio-recovery-box[data-collapsed="1"] .aistudio-recovery-body {
      display: none;
    }
    .aistudio-recovery-section-label {
      font-size: 11px;
      font-weight: 600;
      opacity: 0.75;
      margin-bottom: 4px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }
    .aistudio-recovery-text {
      white-space: pre-wrap;
      word-break: break-word;
      margin: 0;
    }
    #${PERF_PILL_ID} {
      position: fixed;
      bottom: 10px;
      left: 12px;
      z-index: 2147483000;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 6px;
      border-radius: 6px;
      background: #1e1f22;
      color: #e3e3e3;
      border: 1px solid #3c4043;
      font: 11px/1.2 system-ui, -apple-system, sans-serif;
      direction: ltr;
      user-select: none;
    }
    #${PERF_PILL_ID} button {
      background: #2b2d31;
      color: #e3e3e3;
      border: 1px solid #45494e;
      border-radius: 4px;
      padding: 2px 6px;
      font-size: 11px;
      line-height: 1.2;
      cursor: pointer;
    }
    #${PERF_PILL_ID} button:hover {
      background: #383a40;
    }
    #${PERF_PILL_ID} button[data-active="1"] {
      background: #1b4b36;
      border-color: #2f7d5b;
      color: #d7f5e6;
    }
  `;

  const IGNORED_TAGS = wordSet('SCRIPT STYLE NOSCRIPT TEMPLATE SVG CANVAS VIDEO AUDIO IFRAME MAT-ICON MJX-CONTAINER MATH MATH-BLOCK MATH-INLINE');
  const IGNORED_CLASSES = 'material-icons material-symbols-outlined material-symbols-rounded material-symbols-sharp google-symbols google-material-icons mat-icon t-icon ds-icon ds-lottie-toggle-icon ds-markdown-cite ds-focus-ring katex MathJax math-block math-inline cdk-visually-hidden sr-only ql-clipboard aistudio-perf-ignore aistudio-recovery-box hy-cherry-markdown__loading-dot'.split(' ');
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

  let perfEnabled = true;
  if (IS_AISTUDIO) {
    try {
      if (localStorage.getItem(PERF_STORAGE_KEY) === '0') perfEnabled = false;
    } catch {}
  }
  const isFeatureActive = () => !IS_AISTUDIO || perfEnabled;

  const observedRoots = new Set();
  const flipTracker = new WeakMap();
  const origDirMap = new WeakMap();
  const styledByScript = new WeakSet();
  const preservedInsets = new WeakSet();
  const trackedStyledEls = new Set();
  const trackedFontEls = new Set();
  const origEditorStyles = new Map();
  const gmStyleElements = new Map();
  const dirtyElements = new Set();
  const pendingSettleNodes = new Set();
  const gmInjectedStyles = new Set();
  const aiStudioHooks = { onGuard: null, onPerf: null, onKeepalive: null, onEditSync: null };

  let pendingSettleFullScan = false;
  let flushScheduled = false;
  let settleTimer = null;
  let fontFallbackCss = null;
  let fontLoadedFace = null;

  const isPreWhitespace = (el) => el.nodeType === 1 && getComputedStyle(el).whiteSpace.startsWith('pre');
  const isCollapsiblePreDiv = (el) => el.tagName === 'DIV' && el.children.length === 1 && el.firstElementChild.tagName === 'SPAN' && isPreWhitespace(el.firstElementChild);
  const isPreTextHost = (el) => isPreWhitespace(el) || isCollapsiblePreDiv(el);
  const isPerfHiddenSubtree = (el) => IS_AISTUDIO && el?.nodeType === 1 && (el.hasAttribute('data-aistudio-perf-hidden') || el.closest('[data-aistudio-perf-hidden="1"]') !== null);
  const isActiveElement = (el) => el?.nodeType === 1 && !isPerfHiddenSubtree(el) && !el.closest(IGNORED_SELECTOR);
  const getIconText = (btn) => btn.querySelector(ICON_SELECTOR)?.textContent.trim().toLowerCase() || '';

  function setStyles(el, styles) {
    for (const [prop, val] of Object.entries(styles)) {
      if (val === null) el.style.removeProperty(prop);
      else if (el.style.getPropertyValue(prop) !== val) el.style.setProperty(prop, val, 'important');
    }
  }

  function getAccessibleLabel(el, includeText = false) {
    const parts = ['aria-label', 'title', 'mattooltip'].map((attr) => el.getAttribute(attr) || '');
    if (includeText) parts.push(el.textContent || '');
    return parts.join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getVisibleButtonRect(btn) {
    if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return null;
    const rect = btn.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect : null;
  }

  function upsertStyle(root, id, cssText) {
    if (!root || !cssText) return;
    if (IS_AISTUDIO && !perfEnabled && id !== PERF_STYLE_ID) return;
    const isDoc = root instanceof Document;
    const target = isDoc ? (root.head || root.documentElement) : root;
    if (!target) return;
    let style = isDoc ? root.getElementById(id) : root.querySelector(`#${id}`);
    if (!style) {
      style = document.createElement('style');
      style.id = id;
      style.textContent = cssText;
      target.appendChild(style);
    } else if (isDoc && root.head && style.parentElement !== root.head) {
      root.head.appendChild(style);
    }
    if (style.sheet) style.sheet.disabled = false;
    if (isDoc && root.head && style.isConnected && !style.sheet && !gmInjectedStyles.has(id) && typeof GM_addStyle === 'function') {
      const gmEl = GM_addStyle(cssText);
      if (gmEl) gmStyleElements.set(id, gmEl);
      gmInjectedStyles.add(id);
    }
  }

  function removeStyleById(root, id) {
    if (!root) return;
    const isDoc = root instanceof Document;
    const style = isDoc ? root.getElementById(id) : root.querySelector(`#${id}`);
    if (style) {
      if (style.sheet) style.sheet.disabled = true;
      style.remove();
    }
    const gmEl = gmStyleElements.get(id);
    if (gmEl) {
      if (gmEl.sheet) gmEl.sheet.disabled = true;
      gmEl.remove?.();
      gmStyleElements.delete(id);
      gmInjectedStyles.delete(id);
    }
  }

  function injectRootStyles(root) {
    if (!isFeatureActive()) return;
    upsertStyle(root, STYLE_ID, CSS_RULES);
    if (fontFallbackCss) upsertStyle(root, FONT_STYLE_ID, fontFallbackCss);
  }

  function fetchArrayBuffer(url) {
    return new Promise((resolve, reject) => {
      const gmReq = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : (typeof GM !== 'undefined' && GM.xmlHttpRequest);
      if (typeof gmReq !== 'function') return reject(new Error('GM_xmlhttpRequest unavailable'));
      gmReq({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        onload: (res) => (res.status >= 200 && res.status < 300 && res.response ? resolve(res.response) : reject(new Error(`HTTP ${res.status}`))),
        onerror: () => reject(new Error('Network error')),
        ontimeout: () => reject(new Error('Timeout'))
      });
    });
  }

  async function loadVazirmatnFont() {
    if (fontLoadedFace || fontFallbackCss) {
      if (isFeatureActive()) {
        if (fontLoadedFace && document.fonts && !document.fonts.has(fontLoadedFace)) {
          try { document.fonts.add(fontLoadedFace); } catch {}
        }
        if (fontFallbackCss) upsertStyle(document, FONT_STYLE_ID, fontFallbackCss);
      }
      return;
    }
    for (const url of VAZIR_FONT_URLS) {
      try {
        const buffer = await fetchArrayBuffer(url);
        try {
          const face = new FontFace(FONT_FAMILY_NAME, buffer, {
            style: 'normal',
            weight: '100 900',
            display: 'swap',
            unicodeRange: ARABIC_UNICODE_RANGE
          });
          fontLoadedFace = await face.load();
          if (isFeatureActive()) document.fonts.add(fontLoadedFace);
          return;
        } catch {
          // Firefox Xray/sandbox fallback when FontFace cannot cross the userscript boundary.
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.length; i += 0x8000) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          }
          fontFallbackCss = `
            @font-face {
              font-family: '${FONT_FAMILY_NAME}';
              src: url('data:font/woff2;base64,${btoa(binary)}') format('woff2');
              font-weight: 100 900;
              font-style: normal;
              font-display: swap;
              unicode-range: ${ARABIC_UNICODE_RANGE};
            }
          `;
          if (isFeatureActive()) upsertStyle(document, FONT_STYLE_ID, fontFallbackCss);
          return;
        }
      } catch {}
    }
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
      if (hasOverride) el.style.removeProperty('font-family');
      if (el.hasAttribute('data-bidi-fa')) el.removeAttribute('data-bidi-fa');
      trackedFontEls.delete(el);
      return;
    }
    trackedFontEls.add(el);
    if (el.isContentEditable && el.getAttribute('data-bidi-fa') !== '1') el.setAttribute('data-bidi-fa', '1');
    if (hasOverride) return;
    const computed = getComputedStyle(el).fontFamily;
    if (computed?.includes(FONT_FAMILY_NAME)) return;
    el.style.setProperty('font-family', `'${FONT_FAMILY_NAME}', ${computed?.trim() || 'sans-serif'}`, 'important');
  }

  function isIgnoredElement(el) {
    if (el?.nodeType !== 1 || IGNORED_TAGS.has(el.tagName)) return true;
    if (IS_AISTUDIO && el.hasAttribute('data-aistudio-perf-hidden')) return true;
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
    return true;
  }

  function unwrapMixedLines(el) {
    const spans = [...el.querySelectorAll(':scope > span[data-bidi-line="1"]')];
    if (!spans.length) return;
    const preWs = isPreWhitespace(el);
    for (const span of spans) {
      const next = span.nextSibling;
      const frag = document.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      const needBreak = next && !(next.nodeType === 1 && next.tagName === 'BR') && next.nodeType !== 8;
      if (needBreak) frag.appendChild(preWs ? document.createTextNode('\n') : document.createElement('br'));
      span.replaceWith(frag);
    }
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
          trackedStyledEls.add(el);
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
      trackedStyledEls.add(el);
    } else if (styledByScript.has(el)) {
      clearPreservedInsets(el);
      setStyles(el, { direction: null, 'text-align': null, 'unicode-bidi': null });
      styledByScript.delete(el);
      trackedStyledEls.delete(el);
    }
  }

  function safeSetDir(el, targetDir, applyInlineStyles = true, allowSplit = false) {
    if (!origDirMap.has(el)) {
      origDirMap.set(el, el.hasAttribute('dir') ? el.getAttribute('dir') : null);
    }
    const current = el.getAttribute('dir');
    if (targetDir === null) {
      if (current === 'rtl' || current === 'auto') el.removeAttribute('dir');
      if (applyInlineStyles) applyDirectionStyles(el, null, false);
      trackedStyledEls.add(el);
      return;
    }
    if (current !== targetDir) {
      const now = performance.now();
      const record = flipTracker.get(el);
      if (record && now - record.ts < 500) {
        if (record.count >= 12) return;
        record.count += 1;
      } else {
        flipTracker.set(el, { count: 1, ts: now });
      }
      el.setAttribute('dir', targetDir);
    }
    trackedStyledEls.add(el);
    if (applyInlineStyles) applyDirectionStyles(el, targetDir, allowSplit);
  }

  function processElement(el, allowSplit = false) {
    if (!isFeatureActive()) return;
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
      if (!origDirMap.has(el)) origDirMap.set(el, el.hasAttribute('dir') ? el.getAttribute('dir') : null);
      if (el.hasAttribute('dir')) el.removeAttribute('dir');
      trackedStyledEls.add(el);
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
    if (!root || !isFeatureActive()) return;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (node.nodeType === 1) {
        if (isIgnoredElement(node) || node.hasAttribute('data-bidi-line')) continue;
        processElement(node, allowSplit);
        if (node.shadowRoot && !observedRoots.has(node.shadowRoot)) observeRoot(node.shadowRoot);
        if (node.isContentEditable || node.tagName === 'PRE') continue;
      } else if (!(node instanceof ShadowRoot || node instanceof DocumentFragment)) {
        continue;
      }
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
  }

  function revertAllBidiAndFonts() {
    for (const root of observedRoots) {
      removeStyleById(root, STYLE_ID);
      removeStyleById(root, FONT_STYLE_ID);
    }
    if (fontLoadedFace && document.fonts && document.fonts.has(fontLoadedFace)) {
      try { document.fonts.delete(fontLoadedFace); } catch {}
    }

    for (const el of [...trackedStyledEls]) {
      if (!el?.isConnected) {
        trackedStyledEls.delete(el);
        continue;
      }
      unwrapMixedLines(el);
      clearPreservedInsets(el);
      if (styledByScript.has(el)) {
        setStyles(el, { direction: null, 'text-align': null, 'unicode-bidi': null });
        styledByScript.delete(el);
      }
      if (origDirMap.has(el)) {
        const orig = origDirMap.get(el);
        if (orig === null) el.removeAttribute('dir');
        else el.setAttribute('dir', orig);
        origDirMap.delete(el);
      }
      trackedStyledEls.delete(el);
    }

    for (const el of [...trackedFontEls]) {
      if (el?.isConnected) {
        if (el.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME)) {
          el.style.removeProperty('font-family');
        }
        el.removeAttribute('data-bidi-fa');
      }
      trackedFontEls.delete(el);
    }
    for (const el of document.querySelectorAll('[data-bidi-fa]')) el.removeAttribute('data-bidi-fa');
    for (const box of document.querySelectorAll('.aistudio-recovery-box')) box.remove();
    dirtyElements.clear();
    pendingSettleNodes.clear();
    pendingSettleFullScan = false;
    clearTimeout(settleTimer);
    settleTimer = null;
  }

  function queueWithAncestors(el) {
    if (!isFeatureActive()) return;
    for (let curr = el, depth = 0; curr?.nodeType === 1 && depth < 10; curr = curr.parentElement, depth++) {
      if (curr.tagName === 'BODY' || curr.tagName === 'HTML') break;
      if (isPerfHiddenSubtree(curr)) return;
      dirtyElements.add(curr);
    }
  }

  function scheduleSettleScan(full = false, targetNode = null) {
    if (!isFeatureActive()) return;
    if (full) pendingSettleFullScan = true;
    else if (targetNode?.nodeType === 1 && !isPerfHiddenSubtree(targetNode)) pendingSettleNodes.add(targetNode);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (!isFeatureActive()) return;
      injectRootStyles(document);
      const doFull = pendingSettleFullScan || pendingSettleNodes.size > 25;
      const nodes = [...pendingSettleNodes];
      pendingSettleFullScan = false;
      pendingSettleNodes.clear();
      if (doFull) {
        if (document.body) scanSubtree(document.body, true);
        return;
      }
      for (const node of nodes) {
        if (node.isConnected && !isIgnoredElement(node) && isActiveElement(node)) scanSubtree(node, true);
      }
    }, 250);
  }

  function scheduleFlush() {
    if (flushScheduled || !isFeatureActive()) return;
    flushScheduled = true;
    const flush = () => {
      flushScheduled = false;
      if (!isFeatureActive()) {
        dirtyElements.clear();
        return;
      }
      const batch = [...dirtyElements];
      dirtyElements.clear();
      for (const el of batch) processElement(el, false);
    };
    if (document.hidden) setTimeout(flush, 50);
    else requestAnimationFrame(flush);
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    injectRootStyles(root);
    const isAiDoc = IS_AISTUDIO && root === document;
    const queueAndSettle = (el) => {
      if (!isFeatureActive() || !isActiveElement(el)) return;
      queueWithAncestors(el);
      scheduleSettleScan(false, el.closest(CHAT_CONTENT_SELECTOR) || el);
    };

    const observer = new MutationObserver((mutations) => {
      if (IS_AISTUDIO && !perfEnabled) {
        aiStudioHooks.onPerf?.();
        return;
      }
      let guardChanged = false;
      let perfChanged = false;
      let keepaliveChanged = false;
      for (const m of mutations) {
        if (m.type === 'characterData') {
          queueAndSettle(m.target.parentElement);
          if (isAiDoc) keepaliveChanged = true;
        } else if (m.type === 'attributes') {
          if (m.attributeName === 'dir' || m.attributeName === 'contenteditable') {
            if (isActiveElement(m.target)) {
              dirtyElements.add(m.target);
              if (m.attributeName === 'contenteditable') scheduleSettleScan(false, m.target);
            }
          } else if (isAiDoc) {
            guardChanged = true;
            keepaliveChanged = true;
          }
        } else if (m.type === 'childList') {
          if (isAiDoc) {
            guardChanged = true;
            perfChanged = true;
            keepaliveChanged = true;
          }
          queueAndSettle(m.target);
          for (const added of m.addedNodes) {
            if (isActiveElement(added)) {
              scanSubtree(added, false);
              scheduleSettleScan(false, added);
            }
          }
        }
      }
      if (dirtyElements.size) scheduleFlush();
      if (guardChanged) aiStudioHooks.onGuard?.();
      if (perfChanged) aiStudioHooks.onPerf?.();
      if (keepaliveChanged) aiStudioHooks.onKeepalive?.();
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

  function initRunSettingsGuard() {
    const SAVE_SETTLE_MS = 3000;
    const NAV_CLICK_WINDOW_MS = 2000;
    const MANUAL_TOGGLE_WINDOW_MS = 450;
    const CLOSE_RETRY_COOLDOWN_MS = 120;
    const MAX_AUTO_CLOSES_PER_SAVE = 5;

    let armed = false;
    let lastUrl = location.href;
    let saveTransitionAt = 0;
    let lastNavClickAt = 0;
    let lastPossibleToggleAt = 0;
    let lastAutoCloseAt = 0;
    let autoCloseCount = 0;
    let checkScheduled = false;
    let settleDisarmTimer = null;

    const getPath = (urlStr) => {
      try { return new URL(urlStr, location.origin).pathname; } catch { return location.pathname; }
    };
    const isUnsavedUrl = (urlStr) => /^(?:\/|\/(?:app\/)?prompts\/?|.*\/prompts\/new_chat(?:\/.*)?)$/i.test(getPath(urlStr));
    const isSavedUrl = (urlStr) => /\/prompts\/(?!new_chat(?:\/|$))[^/?#]+/i.test(getPath(urlStr));

    function disarm() {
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
        if (armed && saveTransitionAt && !findRunSettingsPanel()) disarm();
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

    function handleUrlChange(source) {
      if (!perfEnabled) {
        lastUrl = location.href;
        disarm();
        return;
      }
      const nextUrl = location.href;
      if (nextUrl === lastUrl) return;
      const prevUrl = lastUrl;
      lastUrl = nextUrl;
      if (!armed) return;
      if (isUnsavedUrl(nextUrl) || source === 'popstate' || performance.now() - lastNavClickAt < NAV_CLICK_WINDOW_MS) {
        disarm();
        return;
      }
      if (isUnsavedUrl(prevUrl) && isSavedUrl(nextUrl)) {
        saveTransitionAt = performance.now();
        schedulePostSaveDisarm();
        scheduleCheck();
      }
    }

    function checkAndEnforce() {
      checkScheduled = false;
      if (!perfEnabled) {
        disarm();
        return;
      }
      handleUrlChange('observer');
      if (!armed) return;
      const info = findRunSettingsPanel();
      if (!info) return;
      const now = performance.now();
      if ((!saveTransitionAt && now - lastPossibleToggleAt < MANUAL_TOGGLE_WINDOW_MS) || autoCloseCount >= MAX_AUTO_CLOSES_PER_SAVE) {
        disarm();
        return;
      }
      if (now - lastAutoCloseAt < CLOSE_RETRY_COOLDOWN_MS) {
        setTimeout(() => { if (armed && perfEnabled) scheduleCheck(); }, CLOSE_RETRY_COOLDOWN_MS);
        return;
      }
      lastAutoCloseAt = now;
      autoCloseCount += 1;
      info.closeBtn.click();
      if (saveTransitionAt) schedulePostSaveDisarm();
    }

    function scheduleCheck() {
      if (checkScheduled || !armed || !perfEnabled) return;
      checkScheduled = true;
      Promise.resolve().then(checkAndEnforce);
    }

    try {
      const pageHist = pageWin.history;
      for (const method of ['pushState', 'replaceState']) {
        const orig = pageHist?.[method];
        if (typeof orig === 'function') {
          pageHist[method] = exportFn(function () {
            const res = orig.apply(pageHist, arguments);
            if (perfEnabled) handleUrlChange(method);
            return res;
          }, pageHist);
        }
      }
    } catch {}

    for (const ev of ['popstate', 'hashchange']) {
      window.addEventListener(ev, () => handleUrlChange(ev), true);
    }

    document.addEventListener('click', (e) => {
      if (!perfEnabled || !e.isTrusted || e.target?.nodeType !== 1) return;
      if (isNavigationClickTarget(e.target)) lastNavClickAt = performance.now();
      const info = findRunSettingsPanel();
      const clickedBtn = e.target.closest('button, [role="button"]');
      if (info) {
        if (clickedBtn && (clickedBtn === info.closeBtn || info.closeBtn.contains(clickedBtn)) && isUnsavedUrl(location.href)) {
          disarm();
          armed = true;
        }
        return;
      }
      if (armed && clickedBtn) {
        const kind = getManualToggleKind(clickedBtn);
        if (kind === 'certain') disarm();
        else if (kind === 'possible') lastPossibleToggleAt = performance.now();
      }
    }, true);

    aiStudioHooks.onGuard = () => {
      if (!perfEnabled) {
        disarm();
        return;
      }
      if (location.href !== lastUrl) handleUrlChange('observer');
      if (armed) scheduleCheck();
    };
  }

  function initAiStudioBackgroundAndRecovery() {
    const GRACE_MS = 10000;
    const SAVE_RETRY_DELAYS = [1500, 3000, 5000];

    let inFlightGenerations = 0;
    let inFlightSaves = 0;
    let domGeneratingActive = false;
    let shieldGraceUntil = 0;
    let webLockRelease = null;
    let webLockActive = false;

    let generationSeq = 0;
    let pendingDingSeq = 0;
    let userStoppedSeq = 0;
    let dingCheckTimer = null;
    let lastHref = location.href;

    let saveRetryCount = 0;
    let saveRetryTimer = null;
    let lastSaveSuccessAt = 0;
    let currentTurnSnapshot = { seq: 0, domThinking: '', domResponse: '', netText: '' };

    // Audio priming & synthesized WAV chime fallback
    let audioCtx = null;
    let wavDataUri = null;
    let dingAudioEl = null;

    function buildChimeWavUri() {
      if (wavDataUri) return wavDataUri;
      const sampleRate = 22050;
      const durationSec = 0.42;
      const numSamples = Math.floor(sampleRate * durationSec);
      const buf = new ArrayBuffer(44 + numSamples * 2);
      const view = new DataView(buf);
      const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + numSamples * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, numSamples * 2, true);

      for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const note1 = Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t * 14);
        const note2 = t >= 0.09 ? Math.sin(2 * Math.PI * 1318.5 * (t - 0.09)) * Math.exp(-(t - 0.09) * 11) : 0;
        const sample = Math.max(-1, Math.min(1, (note1 * 0.45 + note2 * 0.55) * 0.35));
        view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
      }

      const bytes = new Uint8Array(buf);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      wavDataUri = `data:audio/wav;base64,${btoa(bin)}`;
      return wavDataUri;
    }

    function primeDingAudio() {
      if (!perfEnabled) return;
      try {
        const Ctx = pageWin.AudioContext || pageWin.webkitAudioContext || window.AudioContext || window.webkitAudioContext;
        if (Ctx && !audioCtx) audioCtx = new Ctx();
        if (audioCtx && audioCtx.state === 'suspended') {
          audioCtx.resume().catch(() => {});
        }
      } catch {}
      try {
        if (!dingAudioEl) {
          dingAudioEl = document.createElement('audio');
          dingAudioEl.preload = 'auto';
          dingAudioEl.src = buildChimeWavUri();
          dingAudioEl.volume = 0.45;
        }
        if (dingAudioEl.readyState < 2) dingAudioEl.load();
      } catch {}
    }

    function playDingFallbackAudio() {
      try {
        if (!dingAudioEl) primeDingAudio();
        if (!dingAudioEl) return;
        dingAudioEl.currentTime = 0;
        const p = dingAudioEl.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {}
    }

    function playCompletionDing() {
      if (!perfEnabled) return;
      if (!getRealHidden() && getRealHasFocus()) return;

      let playedViaWebAudio = false;
      try {
        if (audioCtx) {
          if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
          if (audioCtx.state === 'running') {
            const now = audioCtx.currentTime;
            const playTone = (freq, startOffset, decay) => {
              const osc = audioCtx.createOscillator();
              const gain = audioCtx.createGain();
              osc.type = 'sine';
              osc.frequency.setValueAtTime(freq, now + startOffset);
              gain.gain.setValueAtTime(0.0001, now + startOffset);
              gain.gain.linearRampToValueAtTime(0.16, now + startOffset + 0.012);
              gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + decay);
              osc.connect(gain);
              gain.connect(audioCtx.destination);
              osc.start(now + startOffset);
              osc.stop(now + startOffset + decay + 0.02);
            };
            playTone(1046.5, 0, 0.22);
            playTone(1318.5, 0.09, 0.30);
            playedViaWebAudio = true;
          }
        }
      } catch {}

      if (!playedViaWebAudio) playDingFallbackAudio();
    }

    // Native visibility / focus descriptors captured before patching
    const DocProto = pageWin.Document?.prototype;
    const hiddenDesc = DocProto ? Object.getOwnPropertyDescriptor(DocProto, 'hidden') : null;
    const visDesc = DocProto ? Object.getOwnPropertyDescriptor(DocProto, 'visibilityState') : null;
    const origHasFocus = DocProto?.hasFocus;

    function getRealHidden() {
      try {
        if (hiddenDesc?.get) return Boolean(hiddenDesc.get.call(pageDoc));
      } catch {}
      return Boolean(pageDoc.hidden);
    }

    function getRealHasFocus() {
      try {
        if (origHasFocus) return Boolean(origHasFocus.call(pageDoc));
      } catch {}
      return true;
    }

    function isShieldActive() {
      if (!perfEnabled) return false;
      return inFlightGenerations > 0 || inFlightSaves > 0 || domGeneratingActive || performance.now() < shieldGraceUntil;
    }

    function syncWebLock() {
      const wantLock = isShieldActive();
      if (wantLock && !webLockActive) {
        try {
          const locks = pageWin.navigator?.locks || navigator.locks;
          if (locks && typeof locks.request === 'function') {
            webLockActive = true;
            locks.request(
              'aistudio-keepalive-lock',
              toPageObj({ ifAvailable: true }),
              exportFn((lock) => {
                if (!lock || !isShieldActive()) {
                  webLockActive = false;
                  return Promise.resolve();
                }
                return new (pageWin.Promise || Promise)(exportFn((resolve) => {
                  webLockRelease = () => {
                    webLockRelease = null;
                    webLockActive = false;
                    resolve();
                  };
                }, pageWin));
              }, pageWin)
            ).catch(() => { webLockActive = false; });
          }
        } catch {
          webLockActive = false;
        }
      } else if (!wantLock && webLockRelease) {
        webLockRelease();
      }
    }

    let graceReleaseTimer = null;
    function bumpShieldGrace(ms = GRACE_MS) {
      if (!perfEnabled) return;
      const until = performance.now() + ms;
      if (until > shieldGraceUntil) shieldGraceUntil = until;
      syncWebLock();
      clearTimeout(graceReleaseTimer);
      graceReleaseTimer = setTimeout(() => {
        graceReleaseTimer = null;
        syncWebLock();
      }, Math.max(50, shieldGraceUntil - performance.now() + 30));
    }

    // Install page-world visibility & focus overrides
    if (DocProto && pageWin.Object?.defineProperty) {
      try {
        if (hiddenDesc?.configurable) {
          const hiddenGetter = exportFn(function () {
            if (isShieldActive()) return false;
            return hiddenDesc.get ? hiddenDesc.get.call(this) : false;
          }, DocProto);
          pageWin.Object.defineProperty(DocProto, 'hidden', toPageObj({ configurable: true, enumerable: true, get: hiddenGetter }, DocProto, { cloneFunctions: true }));
        }
      } catch {}

      try {
        if (visDesc?.configurable) {
          const visGetter = exportFn(function () {
            if (isShieldActive()) return 'visible';
            return visDesc.get ? visDesc.get.call(this) : 'visible';
          }, DocProto);
          pageWin.Object.defineProperty(DocProto, 'visibilityState', toPageObj({ configurable: true, enumerable: true, get: visGetter }, DocProto, { cloneFunctions: true }));
        }
      } catch {}

      try {
        if (typeof origHasFocus === 'function') {
          DocProto.hasFocus = exportFn(function () {
            if (isShieldActive()) return true;
            return origHasFocus.call(this);
          }, DocProto);
        }
      } catch {}
    }

    const shieldEventHandler = exportFn((e) => {
      if (!isShieldActive()) return;
      if (e.type === 'blur' && e.target !== pageWin && e.target !== pageDoc) return;
      e.stopImmediatePropagation();
    }, pageWin);

    for (const ev of ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'blur']) {
      try { pageWin.addEventListener(ev, shieldEventHandler, true); } catch {}
      try { pageDoc.addEventListener(ev, shieldEventHandler, true); } catch {}
    }

    // Stream text extraction for MakerSuiteService/GenerateContent & REST JSON
    function collectMakerSuiteModelText(node, out) {
      if (!node || typeof node !== 'object') return;
      if (!Array.isArray(node)) {
        if (Array.isArray(node.candidates)) {
          for (const c of node.candidates) {
            const parts = c?.content?.parts;
            if (Array.isArray(parts)) {
              for (const p of parts) {
                if (typeof p?.text === 'string' && p.text) out.push(p.text);
              }
            }
          }
        }
        return;
      }
      if (node.length >= 2 && node[1] === 'model' && Array.isArray(node[0])) {
        for (const part of node[0]) {
          if (Array.isArray(part) && part[0] === null && typeof part[1] === 'string' && part[1]) {
            out.push(part[1]);
          }
        }
        return;
      }
      for (const child of node) {
        if (child && typeof child === 'object') collectMakerSuiteModelText(child, out);
      }
    }

    function feedStreamChunk(reqState, textDelta) {
      if (!textDelta) return;
      reqState.buf += textDelta;

      if (!reqState.prefixChecked) {
        const trimmed = reqState.buf.trimStart();
        if (!trimmed) return;
        reqState.prefixChecked = true;
        if (trimmed.startsWith(")]}'")) {
          const nl = trimmed.indexOf('\n');
          reqState.buf = nl !== -1 ? trimmed.slice(nl + 1) : '';
          reqState.scanPos = 0;
        } else {
          reqState.buf = trimmed;
          reqState.scanPos = 0;
        }
        const firstChar = reqState.buf.trimStart()[0];
        reqState.isOuterArray = firstChar === '[';
      }

      const buf = reqState.buf;
      let i = reqState.scanPos;
      for (; i < buf.length; i++) {
        const ch = buf[i];
        if (reqState.inString) {
          if (reqState.escaped) {
            reqState.escaped = false;
          } else if (ch === '\\') {
            reqState.escaped = true;
          } else if (ch === '"') {
            reqState.inString = false;
          }
          continue;
        }
        if (ch === '"') {
          reqState.inString = true;
          continue;
        }
        if (ch === '[' || ch === '{') {
          reqState.depth += 1;
          const targetDepth = reqState.isOuterArray ? 2 : 1;
          if (reqState.depth === targetDepth && reqState.itemStart === -1) {
            reqState.itemStart = i;
          }
        } else if (ch === ']' || ch === '}') {
          const targetDepth = reqState.isOuterArray ? 2 : 1;
          if (reqState.depth === targetDepth && reqState.itemStart !== -1) {
            const rawItem = buf.slice(reqState.itemStart, i + 1);
            reqState.itemStart = -1;
            reqState.lastParsedEnd = i + 1;
            try {
              const parsed = JSON.parse(rawItem);
              const extracted = [];
              collectMakerSuiteModelText(parsed, extracted);
              if (extracted.length) {
                const addition = extracted.join('');
                reqState.netText += addition;
                if (reqState.seq === currentTurnSnapshot.seq) {
                  currentTurnSnapshot.netText = reqState.netText;
                }
              }
            } catch {}
          }
          reqState.depth = Math.max(0, reqState.depth - 1);
        }
      }
      reqState.scanPos = i;

      if (reqState.itemStart === -1 && reqState.lastParsedEnd > 65536) {
        reqState.buf = reqState.buf.slice(reqState.lastParsedEnd);
        reqState.scanPos -= reqState.lastParsedEnd;
        reqState.lastParsedEnd = 0;
      }
    }

    function classifyRequest(urlStr, init) {
      if (!urlStr) return null;
      const method = (init?.method || 'GET').toUpperCase();
      if (/GenerateContent|StreamGenerateContent|RunPrompt/i.test(urlStr)) return 'generate';
      if (method === 'POST' && /(Create|Update|Save)Prompt/i.test(urlStr)) return 'save';
      return null;
    }

    function startNewGenerationTurn() {
      generationSeq += 1;
      pendingDingSeq = generationSeq;
      currentTurnSnapshot = { seq: generationSeq, domThinking: '', domResponse: '', netText: '' };
      clearTimeout(dingCheckTimer);
      dingCheckTimer = null;
      return generationSeq;
    }

    function beginRequest(kind, url) {
      let seq = currentTurnSnapshot.seq;
      if (kind === 'generate') {
        inFlightGenerations += 1;
        if (inFlightGenerations === 1) seq = startNewGenerationTurn();
      } else if (kind === 'save') {
        inFlightSaves += 1;
      }
      bumpShieldGrace(GRACE_MS);
      return {
        kind,
        url,
        seq,
        buf: '',
        scanPos: 0,
        depth: 0,
        inString: false,
        escaped: false,
        isOuterArray: true,
        prefixChecked: false,
        itemStart: -1,
        lastParsedEnd: 0,
        netText: '',
        ended: false
      };
    }

    function schedulePostGenerationCheck(seq, hadNetworkError) {
      clearTimeout(dingCheckTimer);
      dingCheckTimer = setTimeout(() => {
        dingCheckTimer = null;
        if (!perfEnabled) return;
        const turns = document.querySelectorAll('ms-chat-turn');
        const lastTurn = turns[turns.length - 1];
        const hasErrorCard = Boolean(lastTurn && isErrorTurn(lastTurn));
        if (hasErrorCard) {
          attachRecoveryCardIfNeeded(lastTurn);
          pendingDingSeq = 0;
          return;
        }
        if (hadNetworkError || inFlightGenerations > 0 || domGeneratingActive) return;
        if (pendingDingSeq === seq && userStoppedSeq !== seq) {
          pendingDingSeq = 0;
          playCompletionDing();
        }
      }, 380);
    }

    function endRequest(reqState, ok) {
      if (!reqState || reqState.ended) return;
      reqState.ended = true;
      if (reqState.kind === 'generate') {
        inFlightGenerations = Math.max(0, inFlightGenerations - 1);
        bumpShieldGrace(GRACE_MS);
        if (inFlightGenerations === 0) schedulePostGenerationCheck(reqState.seq, !ok);
      } else if (reqState.kind === 'save') {
        inFlightSaves = Math.max(0, inFlightSaves - 1);
        bumpShieldGrace(GRACE_MS);
        if (ok) {
          lastSaveSuccessAt = performance.now();
          saveRetryCount = 0;
          clearTimeout(saveRetryTimer);
          saveRetryTimer = null;
        }
      }
    }

    // Hook page-world fetch and XMLHttpRequest
    const origFetch = pageWin.fetch;
    if (typeof origFetch === 'function') {
      pageWin.fetch = exportFn(function (input, init) {
        if (!perfEnabled) return origFetch.apply(pageWin, arguments);
        const url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
        const kind = classifyRequest(url, init);
        if (!kind) return origFetch.apply(pageWin, arguments);

        const reqState = beginRequest(kind, url);
        let origPromise;
        try {
          origPromise = origFetch.apply(pageWin, arguments);
        } catch (syncErr) {
          endRequest(reqState, false);
          throw syncErr;
        }

        return new pageWin.Promise(exportFn((resolve, reject) => {
          origPromise.then(
            exportFn((resp) => {
              if (kind === 'generate' && resp && typeof resp.clone === 'function') {
                try {
                  const cloned = resp.clone();
                  (async () => {
                    try {
                      if (cloned.body && typeof cloned.body.getReader === 'function') {
                        const reader = cloned.body.getReader();
                        const pageDec = pageWin.TextDecoder ? new pageWin.TextDecoder() : null;
                        const localDec = new TextDecoder();
                        while (true) {
                          const chunk = await reader.read();
                          if (chunk.done) break;
                          if (chunk.value) {
                            let decoded = '';
                            try {
                              decoded = pageDec ? pageDec.decode(chunk.value, toPageObj({ stream: true })) : localDec.decode(new Uint8Array(chunk.value), { stream: true });
                            } catch {
                              decoded = localDec.decode(new Uint8Array(chunk.value), { stream: true });
                            }
                            feedStreamChunk(reqState, decoded);
                          }
                        }
                        try {
                          const tail = pageDec ? pageDec.decode() : localDec.decode();
                          if (tail) feedStreamChunk(reqState, tail);
                        } catch {}
                      } else if (typeof cloned.text === 'function') {
                        feedStreamChunk(reqState, await cloned.text());
                      }
                      endRequest(reqState, Boolean(resp.ok));
                    } catch {
                      endRequest(reqState, false);
                    }
                  })();
                } catch {
                  endRequest(reqState, Boolean(resp?.ok));
                }
              } else {
                endRequest(reqState, Boolean(resp?.ok));
              }
              resolve(resp);
            }, pageWin),
            exportFn((err) => {
              endRequest(reqState, false);
              reject(err);
            }, pageWin)
          );
        }, pageWin));
      }, pageWin);
    }

    const XHRProto = pageWin.XMLHttpRequest?.prototype;
    if (XHRProto) {
      const origOpen = XHRProto.open;
      const origSend = XHRProto.send;
      const xhrMeta = new WeakMap();

      XHRProto.open = exportFn(function (method, url) {
        try {
          if (perfEnabled) {
            const urlStr = typeof url === 'string' ? url : String(url || '');
            const kind = classifyRequest(urlStr, { method });
            if (kind) xhrMeta.set(this, { kind, url: urlStr });
            else xhrMeta.delete(this);
          }
        } catch {}
        return origOpen.apply(this, arguments);
      }, XHRProto);

      XHRProto.send = exportFn(function () {
        let meta = null;
        try { meta = perfEnabled ? xhrMeta.get(this) : null; } catch {}
        if (!meta) return origSend.apply(this, arguments);

        const reqState = beginRequest(meta.kind, meta.url);
        let lastLen = 0;
        const readProgress = exportFn(() => {
          try {
            if (meta.kind !== 'generate') return;
            const rt = this.responseType;
            if (rt && rt !== 'text') return;
            const full = this.responseText || '';
            if (full.length > lastLen) {
              const delta = full.slice(lastLen);
              lastLen = full.length;
              feedStreamChunk(reqState, delta);
            }
          } catch {}
        }, pageWin);

        const finish = exportFn((ev) => {
          readProgress();
          const ok = ev?.type === 'load' && this.status >= 200 && this.status < 300;
          endRequest(reqState, ok);
        }, pageWin);

        this.addEventListener('progress', readProgress);
        this.addEventListener('load', finish);
        this.addEventListener('error', finish);
        this.addEventListener('abort', finish);
        this.addEventListener('timeout', finish);
        return origSend.apply(this, arguments);
      }, XHRProto);
    }

    // Live DOM snapshot, error card detection & inline recovery box
    function isErrorTurn(turn) {
      return /\ban internal error has occurred\b/i.test(turn.textContent || '');
    }

    function extractTurnDomParts(turn) {
      const thinkParts = [];
      const respParts = [];
      const thoughts = turn.querySelectorAll('model-thoughts');
      for (const t of thoughts) {
        const txt = (t.innerText || t.textContent || '').trim();
        if (txt && !/^thinking\.{0,3}$/i.test(txt)) thinkParts.push(txt);
      }
      const chunks = turn.querySelectorAll('ms-text-chunk, model-response ms-cmark-node');
      for (const ch of chunks) {
        if (ch.closest('model-thoughts, .aistudio-recovery-box, button')) continue;
        const txt = (ch.innerText || ch.textContent || '').trim();
        if (txt) respParts.push(txt);
      }
      return {
        thinking: thinkParts.join('\n\n').trim(),
        response: respParts.join('\n\n').trim()
      };
    }

    function buildRecoverySection(labelText, bodyText) {
      const wrap = document.createElement('div');
      const label = document.createElement('div');
      label.className = 'aistudio-recovery-section-label';
      label.textContent = labelText;
      const pre = document.createElement('p');
      pre.className = 'aistudio-recovery-text';
      pre.setAttribute('dir', 'auto');
      pre.textContent = bodyText;
      wrap.append(label, pre);
      return wrap;
    }

    function attachRecoveryCardIfNeeded(turn) {
      if (!perfEnabled || !turn || turn.querySelector('.aistudio-recovery-box')) return;
      const { domThinking, domResponse, netText } = currentTurnSnapshot;
      const combinedDom = `${domThinking}\n${domResponse}`.trim();
      let extraNet = '';
      if (netText.trim()) {
        if (!combinedDom) {
          extraNet = netText.trim();
        } else if (netText.length > domResponse.length + domThinking.length + 24) {
          const tailAnchor = (domResponse || domThinking).slice(-40).trim();
          const idx = tailAnchor ? netText.lastIndexOf(tailAnchor) : -1;
          extraNet = idx !== -1 ? netText.slice(idx + tailAnchor.length).trim() : '';
        }
      }
      if (!domThinking && !domResponse && !extraNet) return;

      const fullCopyText = [
        domThinking ? `[Thinking]\n${domThinking}` : '',
        domResponse ? `[Partial Response]\n${domResponse}` : '',
        extraNet ? `[Recovered Stream Tail]\n${extraNet}` : ''
      ].filter(Boolean).join('\n\n');

      const box = document.createElement('div');
      box.className = 'aistudio-recovery-box aistudio-perf-ignore';
      box.setAttribute('data-aistudio-recovery', '1');
      box.setAttribute('data-collapsed', '0');

      const header = document.createElement('div');
      header.className = 'aistudio-recovery-header';
      const title = document.createElement('span');
      title.className = 'aistudio-recovery-title';
      title.textContent = 'Recovered incomplete output (before disconnect)';

      const actions = document.createElement('span');
      actions.className = 'aistudio-recovery-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'aistudio-recovery-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(fullCopyText).then(() => {
          copyBtn.textContent = 'Copied';
          setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = 'Copy'; }, 1500);
        }).catch(() => {});
      });

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'aistudio-recovery-btn';
      toggleBtn.textContent = 'Collapse';

      const toggleExpand = () => {
        const collapsed = box.getAttribute('data-collapsed') === '1';
        box.setAttribute('data-collapsed', collapsed ? '0' : '1');
        toggleBtn.textContent = collapsed ? 'Collapse' : 'Expand';
      };
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleExpand();
      });
      header.addEventListener('click', toggleExpand);

      actions.append(copyBtn, toggleBtn);
      header.append(title, actions);

      const body = document.createElement('div');
      body.className = 'aistudio-recovery-body';
      if (domThinking) body.append(buildRecoverySection('Thinking (partial)', domThinking));
      if (domResponse) body.append(buildRecoverySection('Response (partial)', domResponse));
      if (extraNet) body.append(buildRecoverySection(domThinking || domResponse ? 'Stream tail' : 'Recovered stream text', extraNet));

      box.append(header, body);
      turn.append(box);
    }

    // "Prompt failed to save." guarded retry (max 3 attempts)
    function findFailedSaveRetryButton() {
      const candidates = document.querySelectorAll('.cdk-overlay-container [role="status"], .cdk-overlay-container [role="alert"], .cdk-overlay-container mat-snack-bar-container, [role="alert"], [role="status"]');
      for (const el of candidates) {
        const text = (el.textContent || '').toLowerCase();
        if (!text.includes('failed to save')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        for (const btn of el.querySelectorAll('button, [role="button"]')) {
          if (/\bretry\b/i.test(getAccessibleLabel(btn, true)) && getVisibleButtonRect(btn)) {
            return btn;
          }
        }
      }
      // Fallback scan for custom banner outside aria roles
      for (const btn of document.querySelectorAll('button, [role="button"]')) {
        if (!/^\s*retry\s*$/i.test(btn.textContent || '')) continue;
        if (!getVisibleButtonRect(btn)) continue;
        const container = btn.parentElement?.parentElement || btn.parentElement;
        if (container && /prompt\s+failed\s+to\s+save/i.test(container.textContent || '')) {
          return btn;
        }
      }
      return null;
    }

    function scheduleSaveRetryCheck() {
      if (!perfEnabled) return;
      if (saveRetryTimer) return;
      const retryBtn = findFailedSaveRetryButton();
      if (!retryBtn) {
        if (saveRetryCount > 0 && performance.now() - lastSaveSuccessAt < 6000) saveRetryCount = 0;
        return;
      }
      if (saveRetryCount >= SAVE_RETRY_DELAYS.length) return;
      if (navigator.onLine === false) return;

      const delay = SAVE_RETRY_DELAYS[saveRetryCount];
      saveRetryTimer = setTimeout(() => {
        saveRetryTimer = null;
        if (!perfEnabled || navigator.onLine === false) return;
        const btn = findFailedSaveRetryButton();
        if (!btn || saveRetryCount >= SAVE_RETRY_DELAYS.length) return;
        saveRetryCount += 1;
        bumpShieldGrace(GRACE_MS);
        btn.click();
      }, delay);
    }

    window.addEventListener('online', () => {
      if (perfEnabled) scheduleSaveRetryCheck();
    }, true);

    function checkDomGenerationAndErrors() {
      if (!perfEnabled) return;
      if (location.href !== lastHref) {
        lastHref = location.href;
        pendingDingSeq = 0;
        userStoppedSeq = 0;
        saveRetryCount = 0;
        clearTimeout(saveRetryTimer);
        saveRetryTimer = null;
        clearTimeout(dingCheckTimer);
        dingCheckTimer = null;
      }

      const stopBtn = document.querySelector('ms-run-button button.stoppable, ms-run-button button[aria-label*="Stop" i]');
      const isDomRunning = Boolean(stopBtn && getVisibleButtonRect(stopBtn));
      if (isDomRunning && !domGeneratingActive) {
        domGeneratingActive = true;
        if (inFlightGenerations === 0) startNewGenerationTurn();
        bumpShieldGrace(GRACE_MS);
      } else if (!isDomRunning && domGeneratingActive) {
        domGeneratingActive = false;
        bumpShieldGrace(GRACE_MS);
        if (inFlightGenerations === 0) schedulePostGenerationCheck(currentTurnSnapshot.seq, false);
      }

      const turns = document.querySelectorAll('ms-chat-turn');
      const lastTurn = turns[turns.length - 1];
      if (lastTurn) {
        if (isErrorTurn(lastTurn)) {
          attachRecoveryCardIfNeeded(lastTurn);
          if (pendingDingSeq === currentTurnSnapshot.seq) pendingDingSeq = 0;
        } else if (inFlightGenerations > 0 || domGeneratingActive) {
          const { thinking, response } = extractTurnDomParts(lastTurn);
          if (thinking.length >= currentTurnSnapshot.domThinking.length) currentTurnSnapshot.domThinking = thinking;
          if (response.length >= currentTurnSnapshot.domResponse.length) currentTurnSnapshot.domResponse = response;
        }
      }

      scheduleSaveRetryCheck();
    }

    // Prime audio & shield on Run/Send user gestures
    document.addEventListener('click', (e) => {
      if (!perfEnabled || !e.isTrusted || e.target?.nodeType !== 1) return;
      const btn = e.target.closest('button, [role="button"]');
      if (!btn) return;
      const inRun = Boolean(btn.closest('ms-run-button, ms-prompt-box, ms-prompt-input-wrapper'));
      const label = getAccessibleLabel(btn, true);
      if (btn.classList.contains('stoppable') || /\bstop\b/.test(label)) {
        userStoppedSeq = currentTurnSnapshot.seq;
        pendingDingSeq = 0;
        return;
      }
      if (inRun || /\b(run|send)\b/.test(label)) {
        primeDingAudio();
        bumpShieldGrace(GRACE_MS);
      }
      if (/\bretry\b/.test(label)) {
        saveRetryCount = 0;
        clearTimeout(saveRetryTimer);
        saveRetryTimer = null;
        bumpShieldGrace(GRACE_MS);
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!perfEnabled || !e.isTrusted) return;
      if (e.key === 'Enter' && !e.shiftKey && e.target?.tagName === 'TEXTAREA' && e.target.closest(PROMPT_COMPOSER_SELECTOR)) {
        primeDingAudio();
        bumpShieldGrace(GRACE_MS);
      }
    }, true);

    aiStudioHooks.onKeepalive = checkDomGenerationAndErrors;

    return {
      onDisable() {
        clearTimeout(saveRetryTimer);
        saveRetryTimer = null;
        clearTimeout(dingCheckTimer);
        dingCheckTimer = null;
        clearTimeout(graceReleaseTimer);
        graceReleaseTimer = null;
        shieldGraceUntil = 0;
        pendingDingSeq = 0;
        saveRetryCount = 0;
        syncWebLock();
      }
    };
  }

  function initAiStudioPerf(keepaliveCtrl) {
    const VISIBLE_TURNS_LIMIT = 6;
    const SIDEBAR_BOOT_WINDOW_MS = 10000;

    let showAllTurns = false;
    let sidebarHandled = false;
    let sidebarAttempts = 0;
    let lastUserScrollAt = 0;
    let lastHref = location.href;
    let lastTurnCount = 0;
    let virtualizeScheduled = false;
    let heightResetTimer = null;
    let pillEl = null;
    let perfBtn = null;
    let turnsBtn = null;

    const isTurnEditorTextarea = (el) => el?.tagName === 'TEXTAREA' && el.closest('ms-chat-turn') && !el.closest(PROMPT_COMPOSER_SELECTOR);

    function syncTurnEditorTextarea(ta) {
      if (!perfEnabled || !isTurnEditorTextarea(ta) || !ta.isConnected) return;
      if (!origEditorStyles.has(ta)) {
        origEditorStyles.set(ta, {
          height: ta.style.getPropertyValue('height'),
          heightPrio: ta.style.getPropertyPriority('height'),
          maxHeight: ta.style.getPropertyValue('max-height'),
          maxHeightPrio: ta.style.getPropertyPriority('max-height'),
          overflowY: ta.style.getPropertyValue('overflow-y'),
          overflowYPrio: ta.style.getPropertyPriority('overflow-y')
        });
      }
      ta.style.setProperty('max-height', 'none', 'important');
      ta.style.setProperty('overflow-y', 'hidden', 'important');
      ta.style.setProperty('height', 'auto', 'important');
      const needed = Math.max(ta.scrollHeight + 8, 48);
      ta.style.setProperty('height', `${needed}px`, 'important');
      if (ta.scrollTop !== 0) ta.scrollTop = 0;
    }

    function syncAllTurnEditors() {
      if (!perfEnabled) return;
      for (const ta of document.querySelectorAll('ms-chat-turn textarea')) {
        syncTurnEditorTextarea(ta);
      }
    }

    function revertAllTurnEditors() {
      for (const [ta, orig] of [...origEditorStyles.entries()]) {
        if (ta?.isConnected) {
          const restore = (prop, val, prio) => {
            if (val) ta.style.setProperty(prop, val, prio || '');
            else ta.style.removeProperty(prop);
          };
          restore('height', orig.height, orig.heightPrio);
          restore('max-height', orig.maxHeight, orig.maxHeightPrio);
          restore('overflow-y', orig.overflowY, orig.overflowYPrio);
        }
        origEditorStyles.delete(ta);
      }
    }

    function resetPromptHeightIfEmpty() {
      if (!perfEnabled) return;
      for (const el of document.querySelectorAll('ms-prompt-box textarea, ms-prompt-input-wrapper textarea, textarea[formcontrolname="promptText"]')) {
        if (el.value !== '') continue;
        const h = parseFloat(el.style.height);
        const minH = parseFloat(el.style.minHeight) || 21;
        if (!Number.isNaN(h) && h > minH + 4) el.style.height = el.style.minHeight || 'auto';
      }
    }

    function schedulePromptHeightReset() {
      if (!perfEnabled) return;
      requestAnimationFrame(resetPromptHeightIfEmpty);
      clearTimeout(heightResetTimer);
      heightResetTimer = setTimeout(() => {
        heightResetTimer = null;
        resetPromptHeightIfEmpty();
      }, 120);
    }

    function applyPerfFlag() {
      if (!document.documentElement) return;
      if (perfEnabled) {
        document.documentElement.setAttribute('data-aistudio-perf', '1');
        upsertStyle(document, PERF_STYLE_ID, PERF_CSS_RULES);
      } else {
        document.documentElement.removeAttribute('data-aistudio-perf');
      }
      if (perfBtn) {
        perfBtn.textContent = perfEnabled ? 'Perf: ON' : 'Perf: OFF';
        perfBtn.setAttribute('data-active', perfEnabled ? '1' : '0');
      }
    }

    function findSidebarCollapseButton(navbar) {
      const candidates = [
        ...navbar.querySelectorAll('button, [role="button"]'),
        ...document.querySelectorAll('header button, mat-toolbar button, [role="banner"] button')
      ];
      for (const btn of candidates) {
        const rect = getVisibleButtonRect(btn);
        if (!rect) continue;
        const iconText = getIconText(btn);
        if (
          /(collapse|close|hide|toggle).*(menu|nav|sidebar)|(navigation menu|main menu)/.test(getAccessibleLabel(btn)) ||
          iconText === 'menu_open' ||
          iconText === 'keyboard_double_arrow_left' ||
          (iconText === 'menu' && (btn.getAttribute('aria-expanded') === 'true' || rect.left < 120))
        ) {
          return btn;
        }
      }
      return null;
    }

    function tryAutoCollapseSidebar() {
      if (!perfEnabled || sidebarHandled) return;
      if (performance.now() > SIDEBAR_BOOT_WINDOW_MS) {
        sidebarHandled = true;
        return;
      }
      const navbar = document.querySelector('ms-navbar, nav[aria-label*="navigation" i], mat-sidenav');
      if (!navbar) return;
      const rect = navbar.getBoundingClientRect();
      if (rect.width <= 120 || rect.height <= 120) {
        if (rect.width > 0 && rect.width <= 120) sidebarHandled = true;
        return;
      }
      const btn = findSidebarCollapseButton(navbar);
      if (!btn) return;
      sidebarAttempts += 1;
      btn.click();
      setTimeout(() => {
        const after = navbar.getBoundingClientRect();
        if (after.width <= 120 || after.right <= 120 || sidebarAttempts >= 3) sidebarHandled = true;
      }, 150);
    }

    function updateTurnVirtualization() {
      virtualizeScheduled = false;
      const turns = document.querySelectorAll('ms-chat-turn');
      const total = turns.length;
      if (perfEnabled && total !== lastTurnCount) {
        lastTurnCount = total;
        schedulePromptHeightReset();
      }
      const cutoff = perfEnabled && !showAllTurns && total > VISIBLE_TURNS_LIMIT ? total - VISIBLE_TURNS_LIMIT : 0;
      let hiddenCount = 0;
      turns.forEach((turn, i) => {
        const isHidden = turn.hasAttribute('data-aistudio-perf-hidden');
        if (i < cutoff) {
          hiddenCount += 1;
          if (!isHidden) turn.setAttribute('data-aistudio-perf-hidden', '1');
        } else if (isHidden) {
          turn.removeAttribute('data-aistudio-perf-hidden');
          if (perfEnabled) scanSubtree(turn, true);
        }
      });
      if (turnsBtn) {
        const [label, disabled, active] = !perfEnabled
          ? ['Turns: All', true, '0']
          : total <= VISIBLE_TURNS_LIMIT
            ? [`Turns: ${total}`, true, '0']
            : showAllTurns
              ? [`Collapse (${total - VISIBLE_TURNS_LIMIT})`, false, '1']
              : [`Show +${hiddenCount} older`, false, '0'];
        turnsBtn.textContent = label;
        turnsBtn.disabled = disabled;
        turnsBtn.setAttribute('data-active', active);
      }
      if (perfEnabled) syncAllTurnEditors();
    }

    function scheduleTurnVirtualization() {
      if (virtualizeScheduled) return;
      virtualizeScheduled = true;
      requestAnimationFrame(updateTurnVirtualization);
    }

    function setPerfEnabled(nextState) {
      perfEnabled = Boolean(nextState);
      try { localStorage.setItem(PERF_STORAGE_KEY, perfEnabled ? '1' : '0'); } catch {}
      applyPerfFlag();
      if (perfEnabled) {
        loadVazirmatnFont();
        for (const root of observedRoots) injectRootStyles(root);
        scanSubtree(document.documentElement, true);
        syncAllTurnEditors();
        aiStudioHooks.onKeepalive?.();
        aiStudioHooks.onGuard?.();
      } else {
        clearTimeout(heightResetTimer);
        heightResetTimer = null;
        keepaliveCtrl?.onDisable();
        revertAllTurnEditors();
        revertAllBidiAndFonts();
      }
      scheduleTurnVirtualization();
    }

    function ensureFloatingPill() {
      if (!document.body || pillEl?.isConnected) return;
      upsertStyle(document, PERF_STYLE_ID, PERF_CSS_RULES);
      const makeBtn = (onClick) => {
        const btn = Object.assign(document.createElement('button'), { type: 'button' });
        btn.addEventListener('click', onClick);
        return btn;
      };
      pillEl = Object.assign(document.createElement('div'), { id: PERF_PILL_ID, className: 'aistudio-perf-ignore' });
      perfBtn = makeBtn(() => setPerfEnabled(!perfEnabled));
      turnsBtn = makeBtn(() => {
        showAllTurns = !showAllTurns;
        scheduleTurnVirtualization();
      });
      pillEl.append(perfBtn, turnsBtn);
      document.body.append(pillEl);
      applyPerfFlag();
      scheduleTurnVirtualization();
    }

    function installScrollAndEditorGuards() {
      const scrollKeys = wordSet('PageUp PageDown Home End ArrowUp ArrowDown');
      const isPromptTextarea = (el) => el?.tagName === 'TEXTAREA' && el.closest(PROMPT_COMPOSER_SELECTOR);
      const markUserScroll = (e) => {
        if (!perfEnabled) return;
        const t = e.target;
        if (e.type === 'keydown' && (!scrollKeys.has(e.key) || t?.tagName === 'TEXTAREA' || t?.tagName === 'INPUT' || t?.isContentEditable)) return;
        lastUserScrollAt = performance.now();
      };
      for (const ev of ['wheel', 'touchmove', 'keydown']) {
        window.addEventListener(ev, markUserScroll, { capture: true, passive: true });
      }
      document.addEventListener('wheel', (e) => {
        const t = e.target;
        if (perfEnabled && t?.nodeType === 1 && t.tagName === 'TEXTAREA' && t.closest('ms-prompt-input-wrapper, ms-autosize-textarea') && !t.closest('ms-chat-turn') && t.scrollHeight > t.clientHeight) {
          e.stopPropagation();
        }
      }, { capture: true, passive: true });
      document.addEventListener('keydown', (e) => {
        if (perfEnabled && e.key === 'Enter' && !e.shiftKey && isPromptTextarea(e.target)) schedulePromptHeightReset();
      }, true);
      document.addEventListener('click', (e) => {
        if (perfEnabled && e.target?.nodeType === 1 && e.target.closest('ms-prompt-box button, ms-prompt-input-wrapper button, ms-run-button button')) {
          schedulePromptHeightReset();
        }
        if (perfEnabled && e.target?.nodeType === 1 && e.target.closest('ms-chat-turn')) {
          requestAnimationFrame(syncAllTurnEditors);
        }
      }, true);
      document.addEventListener('focusin', (e) => {
        if (perfEnabled && isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target);
      }, true);
      document.addEventListener('input', (e) => {
        if (!perfEnabled) return;
        if (e.target?.value === '' && isPromptTextarea(e.target)) schedulePromptHeightReset();
        else if (isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target);
      }, true);
      window.addEventListener('resize', () => {
        if (perfEnabled) requestAnimationFrame(syncAllTurnEditors);
      }, { passive: true });

      const ElProto = pageWin.Element?.prototype;
      const origScrollIntoView = ElProto?.scrollIntoView;
      if (typeof origScrollIntoView === 'function') {
        ElProto.scrollIntoView = exportFn(function () {
          if (
            perfEnabled &&
            performance.now() - lastUserScrollAt < 1200 &&
            this instanceof Element &&
            !this.matches('textarea, [contenteditable]') &&
            !this.closest('ms-chat-turn')?.querySelector('textarea:focus') &&
            this.closest('ms-chat-turn, ms-autoscroll-container, .chat-session-content') &&
            !this.closest('.cdk-overlay-container, ms-navbar')
          ) {
            return;
          }
          return origScrollIntoView.apply(this, arguments);
        }, ElProto);
      }
    }

    function syncPerfUi() {
      upsertStyle(document, PERF_STYLE_ID, PERF_CSS_RULES);
      ensureFloatingPill();
      if (perfEnabled) tryAutoCollapseSidebar();
      scheduleTurnVirtualization();
    }

    function startPerfUi() {
      applyPerfFlag();
      syncPerfUi();
      if (perfEnabled) syncAllTurnEditors();
    }

    aiStudioHooks.onEditSync = (el) => {
      if (perfEnabled && isTurnEditorTextarea(el)) syncTurnEditorTextarea(el);
    };

    upsertStyle(document, PERF_STYLE_ID, PERF_CSS_RULES);
    applyPerfFlag();
    installScrollAndEditorGuards();
    if (document.body) startPerfUi();
    else document.addEventListener('DOMContentLoaded', startPerfUi, { once: true });

    aiStudioHooks.onPerf = () => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        showAllTurns = false;
      }
      syncPerfUi();
    };
  }

  function init() {
    if (!document.documentElement) return;
    if (isFeatureActive()) loadVazirmatnFont();
    let keepaliveCtrl = null;
    if (IS_AISTUDIO) {
      keepaliveCtrl = initAiStudioBackgroundAndRecovery();
      initRunSettingsGuard();
      initAiStudioPerf(keepaliveCtrl);
    }
    observeRoot(document);
    if (isFeatureActive()) scanSubtree(document.documentElement, true);

    document.addEventListener('change', (e) => {
      if (isFeatureActive() && e.target?.tagName === 'SELECT') processElement(e.target, false);
    }, true);
    document.addEventListener('input', (e) => {
      if (!isFeatureActive()) return;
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
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
