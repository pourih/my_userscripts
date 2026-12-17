// ==UserScript==
// @name         Auto RTL/LTR BiDi & Vazirmatn (Multi-Site)
// @namespace    bidi-auto-direction-fix
// @version      3.4.0
// @description  First-strong-letter BiDi directionality and Vazirmatn font strictly for Persian text on Gemini, Tencent AI Studio, DeepSeek, and Together AI.
// @match        https://gemini.google.com/*
// @match        https://aistudio.tencent.ai/*
// @match        https://chat.deepseek.com/*
// @match        https://together.ai/*
// @match        https://*.together.ai/*
// @match        https://*.together.xyz/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_addStyle
// @connect      cdn.jsdelivr.net
// ==/UserScript==

(function () {
  'use strict';

  const IS_TENCENT_AISTUDIO = location.hostname === 'aistudio.tencent.ai';
  const IS_DEEPSEEK = location.hostname === 'chat.deepseek.com';
  const IS_REACT_CHAT = IS_TENCENT_AISTUDIO || IS_DEEPSEEK;
  const wordSet = (str) => new Set(str.split(' '));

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
  const CHAT_CONTENT_SELECTOR = 'message-content, model-response, model-thoughts, user-query, user-query-content, .hyc-content-text, .hyc-content-md, .hyc-common-markdown, .cherry-previewer, .ds-markdown, .ds-collapsible-text';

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
  const styledByScript = new WeakSet();
  const preservedInsets = new WeakSet();
  const dirtyElements = new Set();
  const pendingSettleNodes = new Set();
  const gmInjectedStyles = new Set();

  let pendingSettleFullScan = false;
  let flushScheduled = false;
  let settleTimer = null;
  let fontFallbackCss = null;
  let fontLoadedFace = null;

  const isPreWhitespace = (el) => el.nodeType === 1 && getComputedStyle(el).whiteSpace.startsWith('pre');
  const isCollapsiblePreDiv = (el) => el.tagName === 'DIV' && el.children.length === 1 && el.firstElementChild.tagName === 'SPAN' && isPreWhitespace(el.firstElementChild);
  const isPreTextHost = (el) => isPreWhitespace(el) || isCollapsiblePreDiv(el);
  const isActiveElement = (el) => el?.nodeType === 1 && !el.closest(IGNORED_SELECTOR);

  function setStyles(el, styles) {
    for (const [prop, val] of Object.entries(styles)) {
      if (val === null) el.style.removeProperty(prop);
      else if (el.style.getPropertyValue(prop) !== val) el.style.setProperty(prop, val, 'important');
    }
  }

  function upsertStyle(root, id, cssText) {
    if (!root || !cssText) return;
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
      GM_addStyle(cssText);
      gmInjectedStyles.add(id);
    }
  }

  function injectRootStyles(root) {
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
      if (fontLoadedFace && document.fonts && !document.fonts.has(fontLoadedFace)) {
        try { document.fonts.add(fontLoadedFace); } catch {}
      }
      if (fontFallbackCss) upsertStyle(document, FONT_STYLE_ID, fontFallbackCss);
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
          document.fonts.add(fontLoadedFace);
          return;
        } catch {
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
          upsertStyle(document, FONT_STYLE_ID, fontFallbackCss);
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
      return;
    }
    if (el.isContentEditable && el.getAttribute('data-bidi-fa') !== '1') el.setAttribute('data-bidi-fa', '1');
    if (hasOverride) return;
    const computed = getComputedStyle(el).fontFamily;
    if (computed?.includes(FONT_FAMILY_NAME)) return;
    el.style.setProperty('font-family', `'${FONT_FAMILY_NAME}', ${computed?.trim() || 'sans-serif'}`, 'important');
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
    for (const child of [...el.childNodes]) {
      if (child.nodeType !== 8) child.remove();
    }
    el.append(fragment);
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
      if (current === 'rtl' || current === 'auto') el.removeAttribute('dir');
      if (applyInlineStyles) applyDirectionStyles(el, null, false);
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
        if (document.body) scanSubtree(document.body, true);
        return;
      }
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
      for (const el of batch) processElement(el, false);
    };
    if (document.hidden) setTimeout(flush, 50);
    else requestAnimationFrame(flush);
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    injectRootStyles(root);
    const queueAndSettle = (el) => {
      if (!isActiveElement(el)) return;
      queueWithAncestors(el);
      scheduleSettleScan(false, el.closest(CHAT_CONTENT_SELECTOR) || el);
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') {
          queueAndSettle(m.target.parentElement);
        } else if (m.type === 'attributes') {
          if (isActiveElement(m.target)) {
            dirtyElements.add(m.target);
            if (m.attributeName === 'contenteditable') scheduleSettleScan(false, m.target);
          }
        } else if (m.type === 'childList') {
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
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['dir', 'contenteditable']
    });
    if (root instanceof ShadowRoot) scanSubtree(root, true);
  }

  function init() {
    if (!document.documentElement) return;
    loadVazirmatnFont();
    observeRoot(document);
    scanSubtree(document.documentElement, true);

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
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
