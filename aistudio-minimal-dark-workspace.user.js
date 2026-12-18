// ==UserScript==
// @name         Google AI Studio Minimal Dark Workspace & Persian BiDi
// @namespace    aistudio-minimal-dark-workspace
// @version      1.4.3
// @description  Strips Google AI Studio prompts and library into a minimal dark workspace with a slim single-row top bar, 0-5 account switcher, new-chat defaults, and Persian RTL/Vazirmatn support.
// @match        https://aistudio.google.com/*
// @run-at       document-start
// @noframes
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      cdn.jsdelivr.net
// ==/UserScript==

(function () {
  'use strict';

  const STORAGE_KEYS = {
    DEFAULT_SYS_PROMPT: 'ais_default_system_prompt_v1',
    ACCOUNTS: 'ais_accounts_v1',
    PREFS: 'ais_prefs_v1'
  };

  const STYLE_IDS = {
    THEME: 'ais-min-theme-style',
    BIDI: 'ais-min-bidi-style',
    FONT: 'ais-min-font-style'
  };

  const UI_IDS = {
    TOPBAR: 'ais-topbar',
    SETTINGS_POPOVER: 'ais-settings-popover',
    LABEL_EDITOR: 'ais-label-editor'
  };

  const SCOPE_ATTR = 'data-ais-active';
  const BOOT_ATTR = 'data-ais-booting';
  const ROUTE_ATTR = 'data-ais-route';
  const REVEAL_ATTR = 'data-ais-reveal';
  const SYS_SYNC_ATTR = 'data-ais-syncing-sys';
  const MORE_SYNC_ATTR = 'data-ais-probing-more';
  const NATIVE_NAV_ATTR = 'data-ais-native-navbar';
  const NATIVE_TOOLBAR_ATTR = 'data-ais-native-toolbar';
  const ZERO_STATE_ATTR = 'data-ais-zero-state';
  const STRAY_ARROW_ATTR = 'data-ais-stray-arrow';
  const LIBRARY_FLEX_ATTR = 'data-ais-library-flex';
  const UI_IGNORE_CLASS = 'ais-ui-ignore';
  const ACCOUNT_SLOTS = [0, 1, 2, 3, 4, 5];

  const wordSet = (str) => new Set(str.split(' '));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const stripGmailSuffix = (str) => (typeof str === 'string' ? str.replace(/@gmail\.com$/i, '').trim() : '');

  const SCOPED_ROUTE_RE = /^\/(?:u\/[0-5]\/)?(?:prompts(?:\/.*)?|library(?:\/.*)?)$/i;
  const NEW_CHAT_ROUTE_RE = /^\/(?:u\/[0-5]\/)?prompts\/new_chat(?:\/.*)?$/i;
  const LIBRARY_ROUTE_RE = /^\/(?:u\/[0-5]\/)?library(?:\/.*)?$/i;
  const ACCOUNT_SLOT_RE = /^\/u\/([0-5])(?:\/|$)/;

  const isScopedRoute = (path = location.pathname) => SCOPED_ROUTE_RE.test(path);
  const isNewChatRoute = (path = location.pathname) => NEW_CHAT_ROUTE_RE.test(path);
  const isLibraryRoute = (path = location.pathname) => LIBRARY_ROUTE_RE.test(path);
  const getActiveSlot = (path = location.pathname) => {
    const m = ACCOUNT_SLOT_RE.exec(path);
    const n = m ? Number(m[1]) : 0;
    return Number.isInteger(n) && n >= 0 && n <= 5 ? n : 0;
  };
  const stripSlotPrefix = (path = location.pathname) => {
    const stripped = path.replace(/^\/u\/\d+(?=\/|$)/, '');
    return stripped || '/';
  };

  function gmGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
    } catch {}
    return fallback;
  }

  function gmSet(key, val) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, val);
    } catch {}
  }

  function gmDelete(key) {
    try {
      if (typeof GM_deleteValue === 'function') GM_deleteValue(key);
    } catch {}
  }

  function loadAccountsState() {
    const raw = gmGet(STORAGE_KEYS.ACCOUNTS, null);
    const base = {};
    for (const s of ACCOUNT_SLOTS) {
      const entry = raw && typeof raw === 'object' ? raw[String(s)] : null;
      base[String(s)] = {
        captured: typeof entry?.captured === 'string' ? entry.captured : '',
        custom: typeof entry?.custom === 'string' ? entry.custom : ''
      };
    }
    return base;
  }

  function loadPrefsState() {
    const raw = gmGet(STORAGE_KEYS.PREFS, null);
    return {
      keepChat: Boolean(raw && typeof raw === 'object' && raw.keepChat)
    };
  }

  const state = {
    active: false,
    bootTimer: null,
    lastHref: location.href,
    accounts: loadAccountsState(),
    prefs: loadPrefsState(),
    defaultSystemPrompt: String(gmGet(STORAGE_KEYS.DEFAULT_SYS_PROMPT, '') || ''),
    sessionSystemPrompt: null,
    sysDraftHref: '',
    sysSyncRunning: false,
    sysSyncPending: null,
    sysSyncDebounceTimer: null,
    sysSyncToken: 0,
    sysDrawerTa: null,
    settingsOpen: false,
    labelEditorOpen: false,
    resetConfirmArmed: false,
    newChatAppliedKey: '',
    newChatRetries: 0,
    newChatTimer: null,
    lastRunSettingsClickTs: 0,
    runSettingsOpenedByScript: false,
    revealTimer: null,
    modelRevealOpenedAt: 0,
    moreMenuBusy: false,
    moreProbeRunning: false,
    moreProbeTimer: null,
    moreProbeToken: 0,
    moreProbeSavingRetries: 0,
    lastMoreProbeTs: 0,
    lastUserInputTs: 0,
    lastTurnCount: 0,
    lastSavingSawActive: false,
    probedSaveInfo: null,
    accountCaptureDoneForHref: '',
    syncScheduled: false,
    syncRafId: null,
    userExpandedThoughts: new WeakSet(),
    autoCollapsedThoughts: new Set(),
    modifiedCopyBtns: new Map(),
    hiddenActionBtns: new Map(),
    origPromptStyles: new Map(),
    nativeRefs: {
      navbarEl: null,
      toolbarEl: null,
      modelBtn: null,
      saveBtn: null,
      savingIndicator: null,
      shareBtn: null,
      moreBtn: null,
      tokenEl: null,
      sysPromptTa: null,
      groundingBtn: null,
      urlContextBtn: null,
      thinkingSelect: null
    }
  };

  const THEME_CSS = `
    html[${BOOT_ATTR}="1"] body {
      opacity: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] {
      color-scheme: dark !important;
      --ais-bg: #0f1012;
      --ais-surface: #16181d;
      --ais-surface-2: #1d2027;
      --ais-hover: #252932;
      --ais-border: #2a2e38;
      --ais-border-strong: #393f4d;
      --ais-text: #e6e8ec;
      --ais-muted: #969da9;
      --ais-accent: #82aaff;
      --ais-accent-bg: rgba(130, 170, 255, 0.14);
      --ais-danger: #f7768e;
      --ais-ok: #73daca;
      background: var(--ais-bg) !important;
      height: 100dvh !important;
      overflow: hidden !important;
    }

    html[${SCOPE_ATTR}="1"] body,
    html[${SCOPE_ATTR}="1"] body *,
    html[${SCOPE_ATTR}="1"] body *::before,
    html[${SCOPE_ATTR}="1"] body *::after {
      animation-duration: 0.001ms !important;
      animation-delay: 0s !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important;
      transition-delay: 0s !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
      box-shadow: none !important;
      scroll-behavior: auto !important;
    }

    html[${SCOPE_ATTR}="1"] body {
      background: var(--ais-bg) !important;
      color: var(--ais-text) !important;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      height: 100dvh !important;
      margin: 0 !important;
      overflow: hidden !important;
      display: flex !important;
      flex-direction: column !important;
      padding-top: 44px !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      ms-navbar,
      ms-navbar-v2,
      ms-left-nav,
      ms-navigation-drawer,
      [${NATIVE_NAV_ATTR}="1"],
      ms-header-root,
      ms-header:not(ms-playground-toolbar ms-header, ms-toolbar ms-header),
      ms-global-banner,
      .offline-banner-wrapper,
      .sidebar-overlay,
      button.skip-content,
      mat-sidenav,
      .mat-drawer,
      .mat-drawer-backdrop,
      ms-incognito-mode-indicator,
      ms-temporary-chat,
      ms-compare-button,
      button[data-test-compare],
      ms-hallucinations-disclaimer,
      ms-drive-permission-nudge,
      ms-prompt-carousel,
      ms-model-showcase,
      ms-zero-state-showcase,
      ms-zero-state,
      ms-starter-prompts,
      ms-code-assist-suggestion-cards,
      ms-app-gallery-promo,
      ms-gallery-showcase-with-promos,
      ms-landing-page,
      [${ZERO_STATE_ATTR}="1"],
      ms-promo-banner,
      ms-api-key-banner,
      ms-paid-api-key,
      ms-paid-api-key-callout,
      ms-paid-api-key-button,
      ms-get-code-button,
      ms-history-drawer,
      ms-chat-bottom-overlay,
      ms-frozen-lake-overlay,
      ms-scroll-to-bottom,
      [data-test-id*="scroll-to-bottom" i],
      [class*="scroll-to-bottom" i],
      [class*="scroll-bottom" i],
      [class*="jump-to-bottom" i],
      [${STRAY_ARROW_ATTR}="1"],
      ms-playground-toolbar button[aria-label="Make this an app"],
      ms-header button[aria-label="Make this an app"],
      ms-header button[mattooltip="Make this an app"],
      .upgrade-card-wrapper,
      .mat-ripple-element,
      .mdc-button__ripple,
      .mdc-icon-button__ripple
    ) {
      display: none !important;
    }

    html[${SCOPE_ATTR}="1"] router-outlet {
      display: none !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      app-root,
      ms-app,
      .banner-and-app-container,
      .makersuite-layout,
      .layout-wrapper[role="main"],
      .layout-main,
      .router-outlet-wrapper,
      .router-outlet-wrapper > :not(router-outlet),
      ms-prompt-renderer,
      ms-prompt-switcher,
      ms-chunk-editor,
      section.chunk-editor-main
    ) {
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 0% !important;
      height: auto !important;
      min-height: 0 !important;
      min-width: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding-left: 0 !important;
      margin-left: 0 !important;
      margin-inline-start: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] section.chunk-editor-main {
      justify-content: flex-start !important;
      overflow: hidden !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      mat-sidenav-content,
      .mat-drawer-content,
      .mat-sidenav-content
    ) {
      margin-left: 0 !important;
      margin-inline-start: 0 !important;
      padding-left: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      min-height: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      ms-toolbar,
      ms-playground-toolbar,
      ms-prompt-toolbar,
      ms-prompt-header,
      [${NATIVE_TOOLBAR_ATTR}="1"]
    ) {
      visibility: hidden !important;
      height: 0 !important;
      min-height: 0 !important;
      max-height: 0 !important;
      overflow: hidden !important;
      pointer-events: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      flex-shrink: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-right-side-panel, ms-run-settings, ms-prompt-run-settings) {
      position: fixed !important;
      top: 52px !important;
      right: 12px !important;
      left: auto !important;
      width: 340px !important;
      max-height: 78dvh !important;
      visibility: hidden !important;
      opacity: 0 !important;
      pointer-events: none !important;
      z-index: 5 !important;
      overflow-y: auto !important;
      transform: none !important;
    }

    html[${SCOPE_ATTR}="1"][${SYS_SYNC_ATTR}="1"] :is(
      .cdk-overlay-container,
      ms-right-side-panel,
      ms-run-settings,
      ms-prompt-run-settings,
      ms-system-instructions,
      ms-system-instructions-panel,
      ms-sliding-right-panel
    ) {
      visibility: hidden !important;
      pointer-events: none !important;
      opacity: 0 !important;
    }

    html[${SCOPE_ATTR}="1"][${MORE_SYNC_ATTR}="1"] :is(
      .cdk-overlay-container,
      .cdk-overlay-backdrop,
      .cdk-overlay-pane
    ) {
      visibility: hidden !important;
      pointer-events: none !important;
      opacity: 0 !important;
    }

    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}] :is(ms-right-side-panel, ms-run-settings, ms-prompt-run-settings) {
      opacity: 1 !important;
      visibility: hidden !important;
      pointer-events: none !important;
      z-index: 2147483002 !important;
      overflow: visible !important;
    }

    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="model"] :is(
      ms-right-side-panel,
      ms-right-side-panel > .content-container,
      ms-run-settings,
      ms-run-settings .settings-items-wrapper,
      ms-run-settings .scrollable-area,
      ms-prompt-run-settings-switcher,
      ms-prompt-run-settings,
      .selector-container,
      .settings-model-selector,
      .item-input-form-field,
      ms-model-selector
    ) {
      transform: none !important;
      filter: none !important;
      contain: none !important;
      clip-path: none !important;
      overflow: visible !important;
      opacity: 1 !important;
    }

    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="model"] ms-right-side-panel :is(
      ms-model-selector > ms-sliding-right-panel:has(> *),
      ms-model-selector-v3 > ms-sliding-right-panel:has(> *),
      ms-model-selector-two-column > ms-sliding-right-panel:has(> *),
      ms-sliding-right-panel:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid),
      ms-model-carousel,
      ms-model-selector-v3,
      ms-model-selector-two-column
    ) {
      position: fixed !important;
      top: 48px !important;
      left: var(--ais-model-left, 12px) !important;
      right: auto !important;
      bottom: auto !important;
      width: 380px !important;
      max-width: calc(100vw - 24px) !important;
      height: auto !important;
      max-height: 75dvh !important;
      overflow-y: auto !important;
      visibility: visible !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important;
      padding: 10px !important;
      box-sizing: border-box !important;
      z-index: 2147483002 !important;
      transform: none !important;
    }

    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="model"] ms-right-side-panel ms-sliding-right-panel :is(
      ms-model-carousel,
      ms-model-selector-v3,
      ms-model-selector-two-column
    ) {
      position: static !important;
      width: 100% !important;
      max-height: none !important;
      border: 0 !important;
      padding: 0 !important;
      background: transparent !important;
      visibility: visible !important;
      opacity: 1 !important;
    }

    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="thinking"] :is(ms-right-side-panel, ms-run-settings, ms-prompt-run-settings) :is(ms-thinking-level-setting, ms-thinking-budget-setting) {
      visibility: visible !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important;
      padding: 10px !important;
      max-height: 75dvh !important;
      overflow-y: auto !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(.mat-mdc-select-panel, .mat-mdc-menu-panel) {
      z-index: 2147483002 !important;
    }

    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid) {
      position: fixed !important;
      top: 48px !important;
      left: var(--ais-model-left, 12px) !important;
      right: auto !important;
      bottom: auto !important;
      width: 380px !important;
      max-width: calc(100vw - 24px) !important;
      max-height: 75dvh !important;
      margin: 0 !important;
      transform: none !important;
      z-index: 2147483002 !important;
    }

    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid) > * {
      width: 100% !important;
      max-width: 100% !important;
      max-height: 75dvh !important;
      overflow-y: auto !important;
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      div[data-test-id="temperatureSliderContainer"],
      ms-safety-settings,
      .settings-item.safety-settings,
      ms-function-calling,
      ms-structured-output,
      ms-code-execution,
      [data-test-id="codeExecutionTooltip"],
      ms-google-maps-grounding,
      [data-test-id="mapsAsAToolTooltip"],
      .advanced-settings
    ) {
      display: none !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      app-root,
      ms-app,
      ms-app > div,
      .banner-and-app-container,
      .makersuite-layout,
      .layout-wrapper[role="main"],
      .layout-main,
      .router-outlet-wrapper,
      [${LIBRARY_FLEX_ATTR}="1"],
      ms-prompt-switcher,
      ms-prompt-renderer,
      ms-chunk-editor,
      section.chunk-editor-main,
      .chat-container,
      .chat-view-container,
      ms-chat-session,
      ms-autoscroll-container
    ) {
      background: var(--ais-bg) !important;
      background-color: var(--ais-bg) !important;
      background-image: none !important;
      mask-image: none !important;
      -webkit-mask-image: none !important;
    }

    html[${SCOPE_ATTR}="1"] :is(
      ms-chat-session,
      ms-autoscroll-container,
      ms-prompt-switcher,
      ms-chat-session footer,
      section.chunk-editor-main > footer
    )::before,
    html[${SCOPE_ATTR}="1"] :is(
      ms-chat-session,
      ms-autoscroll-container,
      ms-prompt-switcher,
      ms-chat-session footer,
      section.chunk-editor-main > footer
    )::after {
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      mask-image: none !important;
      -webkit-mask-image: none !important;
    }

    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > .chat-container,
    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > .chat-container > .chat-view-container,
    html[${SCOPE_ATTR}="1"] ms-chat-session {
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 0% !important;
      height: auto !important;
      min-height: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      overflow: hidden !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-autoscroll-container {
      display: block !important;
      flex: 1 1 0% !important;
      height: auto !important;
      min-height: 0 !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      overscroll-behavior: contain !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-autoscroll-container > div {
      width: 100% !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-session:has(ms-chat-turn) .chat-session-content {
      padding-bottom: 24px !important;
    }

    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > footer,
    html[${SCOPE_ATTR}="1"] ms-chat-session footer {
      position: relative !important;
      flex: 0 0 auto !important;
      flex-shrink: 0 !important;
      margin-top: auto !important;
      padding: 8px 20px 14px 20px !important;
      background: var(--ais-bg) !important;
      background-color: var(--ais-bg) !important;
      background-image: none !important;
      width: 100% !important;
      box-sizing: border-box !important;
      overflow: visible !important;
      z-index: 3 !important;
    }

    html[${SCOPE_ATTR}="1"] :is(.chat-session-content, ms-prompt-box, .prompt-box-container) {
      max-width: 780px !important;
      width: 100% !important;
      margin-inline: auto !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"] .chat-session-content {
      padding: 12px 20px 8px !important;
    }

    html[${SCOPE_ATTR}="1"] ms-prompt-box {
      display: block !important;
      background: transparent !important;
      background-color: transparent !important;
      background-image: none !important;
      margin: 0 auto !important;
    }

    html[${SCOPE_ATTR}="1"] ms-prompt-input-wrapper,
    html[${SCOPE_ATTR}="1"] ms-prompt-box > div.prompt-box-container,
    html[${SCOPE_ATTR}="1"] ms-prompt-box > div:not(.dragging-overlay) {
      background: var(--ais-surface) !important;
      background-color: var(--ais-surface) !important;
      background-image: none !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 12px !important;
      margin: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-prompt-box > div.prompt-box-container::after {
      display: none !important;
    }

    html[${SCOPE_ATTR}="1"] ms-prompt-box textarea {
      color: var(--ais-text) !important;
      background: transparent !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-items-scrollbar, ms-prompt-scrollbar) {
      opacity: 0.45 !important;
      right: 6px !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-items-scrollbar, ms-prompt-scrollbar):hover {
      opacity: 0.85 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-turn {
      content-visibility: auto;
      contain-intrinsic-size: auto 420px;
      overflow-clip-margin: 40px;
      contain: layout style;
      background: transparent !important;
      border: 1px solid transparent !important;
      border-radius: 10px !important;
      margin-bottom: 10px !important;
      padding: 10px 14px !important;
      position: relative !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-turn[data-turn-role="User"],
    html[${SCOPE_ATTR}="1"] ms-chat-turn:has([data-turn-role="User"]) {
      background: var(--ais-surface) !important;
      border-color: var(--ais-border) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(.actions.hover-or-edit, ms-chat-turn-options) {
      opacity: 0 !important;
      pointer-events: none !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-turn:is(:hover, :focus-within) :is(.actions.hover-or-edit, ms-chat-turn-options),
    html[${SCOPE_ATTR}="1"] ms-chat-turn .chat-turn-container.edit :is(.actions.hover-or-edit, ms-chat-turn-options),
    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(.actions.hover-or-edit, ms-chat-turn-options):has([aria-expanded="true"]) {
      opacity: 1 !important;
      pointer-events: auto !important;
    }

    html[${SCOPE_ATTR}="1"] :is(model-thoughts, ms-thought-chunk, ms-agent-activity-steps, ms-agent-activity-steps .natural-trace) {
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 8px !important;
    }

    html[${SCOPE_ATTR}="1"] pre,
    html[${SCOPE_ATTR}="1"] code-block {
      background: #12141a !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 8px !important;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
    }

    html[${SCOPE_ATTR}="1"] ms-chat-turn:has(textarea, [contenteditable="true"]) {
      content-visibility: visible !important;
      contain: none !important;
      overflow: visible !important;
      max-height: none !important;
      height: auto !important;
      width: 100% !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn .chat-turn-container:has(textarea, [contenteditable="true"]) {
      flex: 1 1 0% !important;
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      height: auto !important;
      max-height: none !important;
      min-height: 0 !important;
      overflow: visible !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(
      .virtual-scroll-container,
      .turn-content,
      ms-prompt-chunk,
      ms-text-chunk,
      ms-autosize-textarea,
      ms-chunk-editor,
      .chunk-editor-main
    ):has(textarea, [contenteditable="true"]) {
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      height: auto !important;
      max-height: none !important;
      min-height: 0 !important;
      overflow: visible !important;
      flex: 0 0 auto !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn div:has(> ms-autosize-textarea),
    html[${SCOPE_ATTR}="1"] ms-chat-turn div:has(> textarea) {
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn ms-autosize-textarea::after {
      max-height: none !important;
      white-space: pre-wrap !important;
      word-break: break-word !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn textarea {
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      max-height: none !important;
      overflow-y: hidden !important;
      overflow-x: hidden !important;
      box-sizing: border-box !important;
      padding-top: 6px !important;
      padding-bottom: 18px !important;
      resize: none !important;
      color: var(--ais-text) !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn [contenteditable="true"] {
      width: 100% !important;
      max-width: 100% !important;
      max-height: none !important;
      height: auto !important;
      overflow: visible !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] [${LIBRARY_FLEX_ATTR}="1"] {
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 0% !important;
      min-height: 0 !important;
      height: auto !important;
      width: 100% !important;
      max-width: 100% !important;
      overflow: hidden !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library {
      --color-v3-surface: var(--ais-bg);
      --color-v3-surface-container: var(--ais-surface);
      --color-v3-surface-container-high: var(--ais-surface-2);
      --color-v3-surface-container-highest: var(--ais-hover);
      --color-v3-hover: var(--ais-hover);
      --color-v3-outline: var(--ais-border-strong);
      --color-v3-outline-var: var(--ais-border);
      --color-v3-text: var(--ais-text);
      --color-v3-text-var: var(--ais-muted);
      --color-v3-text-link: var(--ais-accent);
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 0% !important;
      height: auto !important;
      min-height: 0 !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 18px 20px !important;
      overflow-y: auto !important;
      overflow-x: hidden !important;
      background: var(--ais-bg) !important;
      background-color: var(--ais-bg) !important;
      color: var(--ais-text) !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library :is(
      .page-content-wrapper,
      .padding-wrapper,
      .page-content-inner-wrapper,
      .library-container,
      ms-library-table,
      section.lib-view,
      .lib-table-wrapper
    ) {
      background: transparent !important;
      background-color: transparent !important;
      color: var(--ais-text) !important;
      height: auto !important;
      overflow: visible !important;
      box-sizing: border-box !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library .padding-wrapper {
      padding-left: 0 !important;
      padding-right: 0 !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] :is(.library-container, ms-library-table) {
      display: block !important;
      max-width: 980px !important;
      width: 100% !important;
      margin-inline: auto !important;
      padding: 0 !important;
      flex: 0 0 auto !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table section.lib-view {
      padding-top: 6px !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table .header-container {
      margin-bottom: 18px !important;
    }

    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table .lib-table-wrapper {
      margin-left: 0 !important;
      margin-right: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library ms-button-toggle .toggle-group {
      background: var(--ais-surface) !important;
      border-color: var(--ais-border) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library ms-button-toggle .slide-indicator {
      background: var(--ais-hover) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library ms-library-search-bar .input-wrapper input[ms-input] {
      background: var(--ais-surface) !important;
      border-color: var(--ais-border) !important;
      color: var(--ais-text) !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-library-table table.mat-mdc-table, ms-library table, ms-library mat-table, ms-library .mat-mdc-table) {
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 10px !important;
      overflow: hidden !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library thead tr.mat-mdc-header-row {
      background: var(--ais-surface-2) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library th.mat-mdc-header-cell {
      background: transparent !important;
      color: var(--ais-muted) !important;
      border-bottom: 1px solid var(--ais-border) !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-library tbody tr.mat-mdc-row, ms-library tr, ms-library mat-row, ms-library .mat-mdc-row) {
      background: var(--ais-surface) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row td.mat-mdc-cell {
      border-bottom: 1px solid var(--ais-border) !important;
      color: var(--ais-text) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row:last-child td.mat-mdc-cell {
      border-bottom: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] :is(ms-library tbody tr.mat-mdc-row, ms-library tr, ms-library mat-row, ms-library .mat-mdc-row):hover {
      background: var(--ais-hover) !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row:hover td:first-child,
    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row:hover td:last-child {
      border-radius: 0 !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library :is(td.cdk-column-name a.name-btn, td.name-cell a.name-link) {
      color: var(--ais-text) !important;
      text-decoration: none !important;
    }

    html[${SCOPE_ATTR}="1"] ms-library :is(.sub-text, .prompt-icon) {
      color: var(--ais-muted) !important;
    }

    html[${SCOPE_ATTR}="1"] :is(.mat-mdc-menu-panel, .mat-mdc-select-panel, .mat-mdc-dialog-surface, [role="menu"], [role="listbox"], [role="dialog"]) {
      background: var(--ais-surface) !important;
      color: var(--ais-text) !important;
      border: 1px solid var(--ais-border-strong) !important;
      border-radius: 8px !important;
    }

    #ais-topbar {
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      right: 0 !important;
      height: 44px !important;
      z-index: 2147483000 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 8px !important;
      padding: 0 12px !important;
      background: var(--ais-bg) !important;
      border-bottom: 1px solid var(--ais-border) !important;
      color: var(--ais-text) !important;
      font: 12px/1.2 Inter, system-ui, -apple-system, sans-serif !important;
      direction: ltr !important;
      box-sizing: border-box !important;
      user-select: none !important;
    }

    #ais-topbar .ais-group {
      display: flex !important;
      align-items: center !important;
      gap: 5px !important;
      min-width: 0 !important;
    }

    #ais-topbar .ais-group-left {
      overflow-x: auto !important;
      scrollbar-width: none !important;
    }

    #ais-topbar .ais-group-left::-webkit-scrollbar {
      display: none !important;
    }

    #ais-topbar .ais-group-right {
      flex-shrink: 0 !important;
    }

    #ais-topbar .ais-acct-strip {
      display: flex !important;
      align-items: center !important;
      gap: 4px !important;
      overflow-x: auto !important;
      scrollbar-width: none !important;
      max-width: 46vw !important;
    }

    #ais-topbar .ais-acct-strip::-webkit-scrollbar {
      display: none !important;
    }

    .ais-btn {
      appearance: none !important;
      display: inline-flex !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 4px !important;
      height: 28px !important;
      padding: 0 9px !important;
      border-radius: 6px !important;
      border: 1px solid var(--ais-border) !important;
      background: var(--ais-surface) !important;
      color: var(--ais-text) !important;
      font: 500 12px/1 Inter, system-ui, sans-serif !important;
      white-space: nowrap !important;
      cursor: pointer !important;
      flex-shrink: 0 !important;
    }

    .ais-btn:hover:not(:disabled) {
      background: var(--ais-hover) !important;
      border-color: var(--ais-border-strong) !important;
    }

    .ais-btn:disabled {
      opacity: 0.45 !important;
      cursor: not-allowed !important;
    }

    .ais-btn[data-active="1"] {
      background: var(--ais-accent-bg) !important;
      border-color: var(--ais-accent) !important;
      color: #dbe6ff !important;
    }

    .ais-btn.ais-acct-btn {
      max-width: 112px !important;
      overflow: hidden !important;
      text-overflow: ellipsis !important;
      display: inline-block !important;
      line-height: 26px !important;
      padding: 0 8px !important;
    }

    .ais-token-pill {
      display: inline-flex !important;
      align-items: center !important;
      height: 28px !important;
      padding: 0 8px !important;
      border-radius: 6px !important;
      border: 1px solid var(--ais-border) !important;
      background: var(--ais-surface) !important;
      color: var(--ais-muted) !important;
      font: 500 11px/1 ui-monospace, SFMono-Regular, monospace !important;
      white-space: nowrap !important;
      flex-shrink: 0 !important;
    }

    .ais-popover {
      position: fixed !important;
      top: 48px !important;
      z-index: 2147483001 !important;
      width: 340px !important;
      max-width: calc(100vw - 24px) !important;
      max-height: calc(100dvh - 64px) !important;
      overflow-y: auto !important;
      background: var(--ais-surface) !important;
      border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important;
      padding: 12px !important;
      color: var(--ais-text) !important;
      font: 12px/1.4 Inter, system-ui, sans-serif !important;
      direction: ltr !important;
      display: none !important;
      flex-direction: column !important;
      gap: 10px !important;
      box-sizing: border-box !important;
    }

    .ais-popover[data-open="1"] {
      display: flex !important;
    }

    #ais-settings-popover {
      left: 12px !important;
    }

    #ais-label-editor {
      right: 12px !important;
    }

    .ais-pop-title {
      font-weight: 600 !important;
      font-size: 13px !important;
      color: var(--ais-text) !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
    }

    .ais-field {
      display: flex !important;
      flex-direction: column !important;
      gap: 5px !important;
    }

    .ais-field-row {
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 8px !important;
    }

    .ais-label {
      font-size: 11px !important;
      font-weight: 600 !important;
      color: var(--ais-muted) !important;
      text-transform: uppercase !important;
      letter-spacing: 0.04em !important;
    }

    .ais-textarea {
      width: 100% !important;
      min-height: 92px !important;
      max-height: 220px !important;
      resize: vertical !important;
      background: var(--ais-bg) !important;
      color: var(--ais-text) !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 6px !important;
      padding: 8px !important;
      font: 12px/1.45 Inter, system-ui, sans-serif !important;
      box-sizing: border-box !important;
    }

    .ais-input, .ais-select {
      width: 100% !important;
      height: 30px !important;
      background: var(--ais-bg) !important;
      color: var(--ais-text) !important;
      border: 1px solid var(--ais-border) !important;
      border-radius: 6px !important;
      padding: 0 8px !important;
      font: 12px/1.2 Inter, system-ui, sans-serif !important;
      box-sizing: border-box !important;
    }

    .ais-divider {
      height: 1px !important;
      background: var(--ais-border) !important;
      margin: 2px 0 !important;
    }

    .ais-btn-danger {
      border-color: rgba(247, 118, 142, 0.45) !important;
      color: var(--ais-danger) !important;
    }

    .ais-btn-danger[data-armed="1"] {
      background: rgba(247, 118, 142, 0.16) !important;
      border-color: var(--ais-danger) !important;
    }

    .ais-muted-note {
      font-size: 11px !important;
      color: var(--ais-muted) !important;
    }
  `;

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

  const CHAT_CONTENT_SELECTOR = 'ms-cmark-node, ms-text-chunk, ms-chat-turn, model-response, model-thoughts, ms-thought-chunk, ms-agent-activity-steps, ms-library, ms-library-table, mat-table, mat-row, td.cdk-column-name, a.name-btn, a.name-link';
  const PROMPT_COMPOSER_SELECTOR = 'ms-prompt-box, ms-prompt-input-wrapper';

  const BIDI_CSS = `
    html[${SCOPE_ATTR}="1"] :is([dir="auto"]:dir(rtl), [dir="rtl"]):not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) {
      direction: rtl !important;
    }
    html[${SCOPE_ATTR}="1"] :is([dir="auto"]:dir(ltr), [dir="ltr"]):not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) {
      direction: ltr !important;
    }
    html[${SCOPE_ATTR}="1"] :is(textarea, input, [contenteditable])[dir="auto"]:not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi),
    html[${SCOPE_ATTR}="1"] [contenteditable] :is(p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre):is(*, #__bidi),
    html[${SCOPE_ATTR}="1"] div[dir="auto"]:not([role="button"], .text-center, [align="center"], .${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) {
      unicode-bidi: plaintext !important;
      text-align: start !important;
    }
    html[${SCOPE_ATTR}="1"] [contenteditable][data-bidi-fa="1"] :is(p, div, li, span):not(.google-symbols, .mat-icon, .material-icons, .material-symbols-outlined, .material-symbols-rounded):is(*, #__bidi) {
      font-family: inherit !important;
    }
    html[${SCOPE_ATTR}="1"] :is(code-block, code-block .code-block-decoration):is(*, #__bidi) {
      direction: ltr !important;
      text-align: left !important;
    }
    html[${SCOPE_ATTR}="1"] :is(pre, pre code, pre code > :is(div, span.line)):is(*, #__bidi) {
      direction: ltr !important;
      unicode-bidi: plaintext !important;
      text-align: start !important;
    }
    html[${SCOPE_ATTR}="1"] code:is([dir="ltr"], [dir="rtl"]):not(pre code):is(*, #__bidi) {
      unicode-bidi: isolate !important;
    }
    html[${SCOPE_ATTR}="1"] :is(ul, ol)[dir="rtl"]:not(:has(> li[dir="ltr"])):is(*, #__bidi) {
      padding-inline: 1.75em 0 !important;
    }
    html[${SCOPE_ATTR}="1"] :is(ul, ol):has(> li[dir="rtl"]):has(> li[dir="ltr"]):is(*, #__bidi) {
      padding-inline: 1.75em !important;
    }
  `;

  const IGNORED_TAGS = wordSet('SCRIPT STYLE NOSCRIPT TEMPLATE SVG CANVAS VIDEO AUDIO IFRAME MAT-ICON MJX-CONTAINER MATH MATH-BLOCK MATH-INLINE');
  const IGNORED_CLASSES = [
    'material-icons', 'material-symbols-outlined', 'material-symbols-rounded', 'material-symbols-sharp',
    'google-symbols', 'google-material-icons', 'mat-icon', 'katex', 'MathJax', 'math-block', 'math-inline',
    'cdk-visually-hidden', 'sr-only', 'ql-clipboard', UI_IGNORE_CLASS
  ];
  const IGNORED_SELECTOR = [...[...IGNORED_TAGS].map((t) => t.toLowerCase()), ...IGNORED_CLASSES.map((c) => `.${c}`)].join(', ');
  const ICON_ONLY_SELECTOR = 'mat-icon, svg, .mat-icon, .google-symbols, .material-icons, .material-symbols-outlined, .material-symbols-rounded, .material-symbols-sharp';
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
  const origDirMap = new WeakMap();
  const styledByScript = new WeakSet();
  const preservedInsets = new WeakSet();
  const trackedStyledEls = new Set();
  const trackedFontEls = new Set();
  const origEditorStyles = new Map();
  const gmStyleElements = new Map();
  const gmInjectedStyles = new Set();
  const dirtyElements = new Set();
  const pendingSettleNodes = new Set();

  let pendingSettleFullScan = false;
  let flushScheduled = false;
  let flushRafId = null;
  let flushTimerId = null;
  let settleTimer = null;
  let fontFallbackCss = null;
  let fontLoadedFace = null;

  function setTextIfChanged(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function setAttrIfChanged(node, name, val) {
    if (node && node.getAttribute(name) !== val) node.setAttribute(name, val);
  }

  function setDisplayIfChanged(node, val) {
    if (!node) return;
    if (val === '') {
      if (node.style.getPropertyValue('display') !== '') node.style.removeProperty('display');
    } else if (node.style.getPropertyValue('display') !== val || node.style.getPropertyPriority('display') !== 'important') {
      node.style.setProperty('display', val, 'important');
    }
  }

  function isOurUi(node) {
    const elNode = node?.nodeType === 1 ? node : node?.parentElement;
    return Boolean(elNode && elNode.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}`));
  }

  function dispatchEscape() {
    const target = document.activeElement && document.activeElement !== document.documentElement
      ? document.activeElement
      : document.body;
    try {
      target.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true
      }));
    } catch {}
  }

  function upsertStyle(root, id, cssText) {
    if (!root || !cssText || !state.active) return;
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

  function injectScopedStyles(root) {
    if (!state.active) return;
    upsertStyle(root, STYLE_IDS.THEME, THEME_CSS);
    upsertStyle(root, STYLE_IDS.BIDI, BIDI_CSS);
    if (fontFallbackCss) upsertStyle(root, STYLE_IDS.FONT, fontFallbackCss);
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
      if (state.active) {
        if (fontLoadedFace && document.fonts && !document.fonts.has(fontLoadedFace)) {
          try { document.fonts.add(fontLoadedFace); } catch {}
        }
        if (fontFallbackCss) upsertStyle(document, STYLE_IDS.FONT, fontFallbackCss);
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
          if (state.active) document.fonts.add(fontLoadedFace);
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
          if (state.active) upsertStyle(document, STYLE_IDS.FONT, fontFallbackCss);
          return;
        }
      } catch {}
    }
  }

  const isPreWhitespace = (elNode) => elNode.nodeType === 1 && getComputedStyle(elNode).whiteSpace.startsWith('pre');
  const isCollapsiblePreDiv = (elNode) => elNode.tagName === 'DIV' && elNode.children.length === 1 && elNode.firstElementChild.tagName === 'SPAN' && isPreWhitespace(elNode.firstElementChild);
  const isPreTextHost = (elNode) => isPreWhitespace(elNode) || isCollapsiblePreDiv(elNode);
  const isActiveElement = (elNode) => elNode?.nodeType === 1 && !elNode.closest(IGNORED_SELECTOR);
  const isPersianString = (str) => Boolean(str && ARABIC_SCRIPT_RE.test(str) && (PERSIAN_MARKER_RE.test(str) || !ARABIC_ONLY_RE.test(str)));

  function setStyles(elNode, styles) {
    for (const [prop, val] of Object.entries(styles)) {
      if (val === null) elNode.style.removeProperty(prop);
      else if (elNode.style.getPropertyValue(prop) !== val) elNode.style.setProperty(prop, val, 'important');
    }
  }

  function isIgnoredElement(elNode) {
    if (elNode?.nodeType !== 1 || IGNORED_TAGS.has(elNode.tagName)) return true;
    return elNode.classList.length > 0 && IGNORED_CLASSES.some((c) => elNode.classList.contains(c));
  }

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

  function applyPersianFont(elNode, shouldApply) {
    const hasOverride = elNode.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME);
    if (!shouldApply) {
      if (hasOverride) elNode.style.removeProperty('font-family');
      if (elNode.hasAttribute('data-bidi-fa')) elNode.removeAttribute('data-bidi-fa');
      trackedFontEls.delete(elNode);
      return;
    }
    trackedFontEls.add(elNode);
    if (elNode.isContentEditable && elNode.getAttribute('data-bidi-fa') !== '1') elNode.setAttribute('data-bidi-fa', '1');
    if (hasOverride) return;
    const computed = getComputedStyle(elNode).fontFamily;
    if (computed?.includes(FONT_FAMILY_NAME)) return;
    elNode.style.setProperty('font-family', `'${FONT_FAMILY_NAME}', ${computed?.trim() || 'sans-serif'}`, 'important');
  }

  function getDirectTextInfo(elNode) {
    let hasText = false;
    let hasNewline = false;
    for (let c = elNode.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 3) continue;
      if (/\S/.test(c.nodeValue)) hasText = true;
      if (c.nodeValue.includes('\n')) hasNewline = true;
    }
    return { hasText, hasNewline };
  }

  const createDirState = () => ({ firstDir: null, codeFallback: null, rtl: 0, ltr: 0 });

  function analyzeText(text, inCode, dirState) {
    if (!text || (!inCode && dirState.firstDir === 'rtl')) return;
    const first = FIRST_LETTER_RE.exec(text);
    if (!first) return;
    if (inCode) {
      if (!dirState.firstDir && !dirState.codeFallback) dirState.codeFallback = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr';
      return;
    }
    if (!dirState.firstDir) {
      dirState.firstDir = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr';
      if (dirState.firstDir === 'rtl') return;
    }
    const total = text.match(ALL_LETTERS_RE)?.length || 0;
    if (!total) return;
    const rtl = RTL_LETTER_RE.test(text) ? (text.match(RTL_LETTER_GLOBAL_RE)?.length || 0) : 0;
    dirState.rtl += rtl;
    dirState.ltr += total - rtl;
  }

  function resolveDir(dirState) {
    if (dirState.firstDir === 'rtl') return 'rtl';
    if (dirState.firstDir === 'ltr') return dirState.rtl >= 2 && dirState.rtl >= dirState.ltr ? 'rtl' : 'ltr';
    return dirState.codeFallback;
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
    let dirState = createDirState();
    const flush = () => {
      const dir = resolveDir(dirState);
      if (dir) return dir;
      dirState = createDirState();
    };
    return walkTextSegments(root, {
      checkPreWs: () => (preWs ??= isPreTextHost(root)),
      descendBlocks: true,
      onText: (text, inCode) => {
        analyzeText(text, inCode, dirState);
        if (dirState.firstDir === 'rtl') return 'rtl';
      },
      onBreak: flush
    }) ?? resolveDir(dirState);
  }

  function hasMixedLines(elNode) {
    const hasBr = elNode.querySelector('br') !== null;
    const preWs = elNode.textContent.includes('\n') && isPreTextHost(elNode);
    if (!hasBr && !preWs) return false;
    let dirState = createDirState();
    let hasRtl = false;
    let hasLtr = false;
    const finishLine = () => {
      const dir = resolveDir(dirState);
      dirState = createDirState();
      if (dir === 'rtl') hasRtl = true;
      else if (dir === 'ltr') hasLtr = true;
      if (hasRtl && hasLtr) return true;
    };
    return Boolean(walkTextSegments(elNode, {
      checkPreWs: () => preWs,
      descendBlocks: false,
      onText: (text, inCode) => { analyzeText(text, inCode, dirState); },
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
    for (const child of [...node.childNodes]) {
      if (child.nodeType !== 8) collectLinesFromNode(child, preWs, subLines);
    }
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

  function splitMixedLines(elNode, fallbackDir) {
    if (!elNode.closest(CHAT_CONTENT_SELECTOR)) return false;
    if (elNode.querySelector('[data-bidi-line]')) return true;
    if (!hasMixedLines(elNode)) return false;
    const preWs = isPreWhitespace(elNode);
    const lines = [[]];
    for (const child of [...elNode.childNodes]) {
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
        elNode.tagName === 'LI' && i === firstNonEmpty
          ? { display: 'inline', 'unicode-bidi': 'normal' }
          : { display: 'block', direction: lineDir, 'text-align': lineDir === 'rtl' ? 'right' : 'left', 'unicode-bidi': 'normal' }
      );
      applyPersianFont(lineSpan, hasPersianText(lineSpan));
      fragment.append(lineSpan);
    }
    for (const child of [...elNode.childNodes]) {
      if (child.nodeType !== 8) child.remove();
    }
    elNode.append(fragment);
    return true;
  }

  function unwrapMixedLines(elNode) {
    const spans = [...elNode.querySelectorAll(':scope > span[data-bidi-line="1"]')];
    if (!spans.length) return;
    const preWs = isPreWhitespace(elNode);
    for (const span of spans) {
      const next = span.nextSibling;
      const frag = document.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      const needBreak = next && !(next.nodeType === 1 && next.tagName === 'BR') && next.nodeType !== 8;
      if (needBreak) frag.appendChild(preWs ? document.createTextNode('\n') : document.createElement('br'));
      span.replaceWith(frag);
    }
  }

  function isIntentionallyCentered(elNode) {
    if (elNode.getAttribute('align') === 'center' || elNode.classList?.contains('text-center')) return true;
    if (elNode.tagName === 'BUTTON' || elNode.getAttribute('role') === 'button') return !elNode.classList?.contains('text-left');
    return !EXPLICIT_ALIGN_TAGS.has(elNode.tagName) && getComputedStyle(elNode).textAlign === 'center';
  }

  function clearPreservedInsets(elNode) {
    if (!preservedInsets.has(elNode)) return;
    for (const [propA, propB] of INSET_PAIRS) {
      elNode.style.removeProperty(propA);
      elNode.style.removeProperty(propB);
    }
    preservedInsets.delete(elNode);
  }

  function applyRtlPreservingLogicalInsets(elNode) {
    const parent = elNode.parentElement;
    if (!parent || getComputedStyle(parent).direction !== 'ltr') {
      clearPreservedInsets(elNode);
      setStyles(elNode, { direction: 'rtl' });
      return;
    }
    clearPreservedInsets(elNode);
    elNode.style.setProperty('direction', 'ltr', 'important');
    const before = getComputedStyle(elNode);
    const isPos = before.position === 'absolute' || before.position === 'fixed';
    const measured = INSET_PAIRS.slice(0, isPos ? 3 : 2)
      .map(([pA, pB, cA, cB]) => [pA, pB, cA, cB, before[cA], before[cB]])
      .filter(([, , , , vA, vB]) => vA !== vB);

    elNode.style.setProperty('direction', 'rtl', 'important');
    if (!measured.length) return;
    const after = getComputedStyle(elNode);
    let locked = false;
    for (const [pA, pB, cA, cB, vA, vB] of measured) {
      if (after[cA] === vB && after[cB] === vA) {
        elNode.style.setProperty(pA, vA, 'important');
        elNode.style.setProperty(pB, vB, 'important');
        locked = true;
      }
    }
    if (locked) preservedInsets.add(elNode);
  }

  function applyDirectionStyles(elNode, targetDir, allowSplit = false) {
    if (targetDir === 'rtl' || targetDir === 'ltr') {
      if (targetDir === 'rtl' && !NO_INSET_PRESERVE_TAGS.has(elNode.tagName) && !elNode.closest(CHAT_CONTENT_SELECTOR)) {
        if (elNode.style.getPropertyValue('direction') !== 'rtl' || (allowSplit && !preservedInsets.has(elNode))) {
          applyRtlPreservingLogicalInsets(elNode);
        }
      } else {
        clearPreservedInsets(elNode);
        setStyles(elNode, { direction: targetDir });
      }
      const tag = elNode.tagName;
      if (tag === 'CODE') {
        setStyles(elNode, { 'unicode-bidi': 'isolate' });
      } else if (!SKIP_INLINE_ALIGN_TAGS.has(tag)) {
        if (allowSplit && EXPLICIT_ALIGN_TAGS.has(tag) && splitMixedLines(elNode, targetDir)) {
          styledByScript.add(elNode);
          trackedStyledEls.add(elNode);
          return;
        }
        const hasBreaks = elNode.querySelector('br') !== null || (elNode.textContent.includes('\n') && isPreTextHost(elNode));
        setStyles(elNode, { 'unicode-bidi': hasBreaks ? 'plaintext' : 'normal' });
        if (!isIntentionallyCentered(elNode)) {
          const align = hasBreaks && !elNode.closest(CHAT_CONTENT_SELECTOR) && hasMixedLines(elNode)
            ? 'start'
            : (targetDir === 'rtl' ? 'right' : 'left');
          setStyles(elNode, { 'text-align': align });
        }
      }
      styledByScript.add(elNode);
      trackedStyledEls.add(elNode);
    } else if (styledByScript.has(elNode)) {
      clearPreservedInsets(elNode);
      setStyles(elNode, { direction: null, 'text-align': null, 'unicode-bidi': null });
      styledByScript.delete(elNode);
      trackedStyledEls.delete(elNode);
    }
  }

  function safeSetDir(elNode, targetDir, applyInlineStyles = true, allowSplit = false) {
    if (!origDirMap.has(elNode)) {
      origDirMap.set(elNode, elNode.hasAttribute('dir') ? elNode.getAttribute('dir') : null);
    }
    const current = elNode.getAttribute('dir');
    if (targetDir === null) {
      if (current === 'rtl' || current === 'auto') elNode.removeAttribute('dir');
      if (applyInlineStyles) applyDirectionStyles(elNode, null, false);
      trackedStyledEls.add(elNode);
      return;
    }
    if (current !== targetDir) {
      const now = performance.now();
      const record = flipTracker.get(elNode);
      if (record && now - record.ts < 500) {
        if (record.count >= 12) return;
        record.count += 1;
      } else {
        flipTracker.set(elNode, { count: 1, ts: now });
      }
      elNode.setAttribute('dir', targetDir);
    }
    trackedStyledEls.add(elNode);
    if (applyInlineStyles) applyDirectionStyles(elNode, targetDir, allowSplit);
  }

  const isTurnEditorTextarea = (elNode) => elNode?.tagName === 'TEXTAREA' && elNode.closest('ms-chat-turn') && !elNode.closest(PROMPT_COMPOSER_SELECTOR);

  function syncTurnEditorTextarea(ta) {
    if (!state.active || !isTurnEditorTextarea(ta) || !ta.isConnected) return;
    if (ta.clientWidth === 0) {
      requestAnimationFrame(() => syncTurnEditorTextarea(ta));
      return;
    }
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
    if (!state.active) return;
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

  function processElement(elNode, allowSplit = false) {
    if (!state.active) return;
    if (elNode?.nodeType !== 1 || !elNode.isConnected || elNode.hasAttribute('data-bidi-line')) return;
    if (isIgnoredElement(elNode) || !isActiveElement(elNode)) return;

    const tag = elNode.tagName;
    if (elNode.isContentEditable) {
      if (!elNode.parentElement?.isContentEditable) {
        safeSetDir(elNode, 'auto', false);
        applyPersianFont(elNode, hasPersianText(elNode));
      }
      return;
    }
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      if (tag === 'TEXTAREA' || !NON_TEXT_INPUT_TYPES.has((elNode.getAttribute('type') || 'text').toLowerCase())) {
        safeSetDir(elNode, 'auto', false);
        applyPersianFont(elNode, isPersianString(elNode.value));
        if (tag === 'TEXTAREA') syncTurnEditorTextarea(elNode);
      }
      return;
    }
    if (tag === 'PRE') {
      if (!origDirMap.has(elNode)) origDirMap.set(elNode, elNode.hasAttribute('dir') ? elNode.getAttribute('dir') : null);
      if (elNode.hasAttribute('dir')) elNode.removeAttribute('dir');
      trackedStyledEls.add(elNode);
      const persian = hasPersianText(elNode);
      applyPersianFont(elNode, persian);
      const codeEl = elNode.querySelector('code');
      if (codeEl) applyPersianFont(codeEl, persian);
      return;
    }
    if (elNode.closest('pre')) return;
    if (tag === 'CODE' || tag === 'SELECT') {
      const ref = tag === 'SELECT' ? (elNode.selectedOptions?.[0] || elNode) : elNode;
      safeSetDir(elNode, getFirstStrongDirection(ref), true);
      applyPersianFont(elNode, hasPersianText(ref));
      return;
    }

    const role = elNode.getAttribute('role');
    if (STRUCTURAL_TEXT_TAGS.has(tag) || (role && TARGET_ROLES.has(role))) {
      const isWrapper = WRAPPER_SKIP_TAGS.has(tag) || (!STRUCTURAL_TEXT_TAGS.has(tag) && !elNode.closest(CHAT_CONTENT_SELECTOR));
      if (isWrapper && !getDirectTextInfo(elNode).hasText && elNode.querySelector(BLOCK_DESCENDANT_SELECTOR)) {
        if (styledByScript.has(elNode)) safeSetDir(elNode, null, true);
        return;
      }
      safeSetDir(elNode, getFirstStrongDirection(elNode), true, allowSplit);
      if (!SKIP_INLINE_ALIGN_TAGS.has(tag)) applyPersianFont(elNode, hasPersianText(elNode));
      return;
    }
    if (CONTAINER_TAGS.has(tag)) {
      const info = getDirectTextInfo(elNode);
      if (tag === 'SPAN') {
        if (elNode.parentElement && PROSE_FLOW_TAGS.has(elNode.parentElement.tagName)) return;
        if (!info.hasText) return;
      } else if (!info.hasText && elNode.querySelector(BLOCK_DESCENDANT_SELECTOR)) {
        return;
      }
      if (tag === 'DIV' && info.hasNewline) safeSetDir(elNode, 'auto', false);
      else safeSetDir(elNode, getFirstStrongDirection(elNode), true, allowSplit);
      applyPersianFont(elNode, hasPersianText(elNode));
    }
  }

  function scanSubtree(root, allowSplit = false) {
    if (!root || !state.active) return;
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
      removeStyleById(root, STYLE_IDS.THEME);
      removeStyleById(root, STYLE_IDS.BIDI);
      removeStyleById(root, STYLE_IDS.FONT);
    }
    if (fontLoadedFace && document.fonts && document.fonts.has(fontLoadedFace)) {
      try { document.fonts.delete(fontLoadedFace); } catch {}
    }

    for (const elNode of [...trackedStyledEls]) {
      if (!elNode?.isConnected) {
        trackedStyledEls.delete(elNode);
        continue;
      }
      unwrapMixedLines(elNode);
      clearPreservedInsets(elNode);
      if (styledByScript.has(elNode)) {
        setStyles(elNode, { direction: null, 'text-align': null, 'unicode-bidi': null });
        styledByScript.delete(elNode);
      }
      if (origDirMap.has(elNode)) {
        const orig = origDirMap.get(elNode);
        if (orig === null) elNode.removeAttribute('dir');
        else elNode.setAttribute('dir', orig);
        origDirMap.delete(elNode);
      }
      trackedStyledEls.delete(elNode);
    }

    for (const elNode of [...trackedFontEls]) {
      if (elNode?.isConnected) {
        if (elNode.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME)) {
          elNode.style.removeProperty('font-family');
        }
        elNode.removeAttribute('data-bidi-fa');
      }
      trackedFontEls.delete(elNode);
    }
    for (const elNode of document.querySelectorAll('[data-bidi-fa]')) elNode.removeAttribute('data-bidi-fa');
    dirtyElements.clear();
    pendingSettleNodes.clear();
    pendingSettleFullScan = false;
    flushScheduled = false;
    if (flushRafId !== null) cancelAnimationFrame(flushRafId);
    flushRafId = null;
    clearTimeout(flushTimerId);
    flushTimerId = null;
    clearTimeout(settleTimer);
    settleTimer = null;
  }

  function queueWithAncestors(elNode) {
    if (!state.active) return;
    for (let curr = elNode, depth = 0; curr?.nodeType === 1 && depth < 10; curr = curr.parentElement, depth++) {
      if (curr.tagName === 'BODY' || curr.tagName === 'HTML') break;
      dirtyElements.add(curr);
    }
  }

  function scheduleSettleScan(full = false, targetNode = null) {
    if (!state.active) return;
    if (full) pendingSettleFullScan = true;
    else if (targetNode?.nodeType === 1) pendingSettleNodes.add(targetNode);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (!state.active) return;
      injectScopedStyles(document);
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
    if (flushScheduled || !state.active) return;
    flushScheduled = true;
    const flush = () => {
      flushScheduled = false;
      flushRafId = null;
      flushTimerId = null;
      if (!state.active) {
        dirtyElements.clear();
        return;
      }
      const batch = [...dirtyElements];
      dirtyElements.clear();
      for (const elNode of batch) processElement(elNode, false);
    };
    if (document.hidden) flushTimerId = setTimeout(flush, 50);
    else flushRafId = requestAnimationFrame(flush);
  }

  function getLabel(elNode) {
    if (!elNode) return '';
    return [
      elNode.getAttribute('aria-label') || '',
      elNode.getAttribute('title') || '',
      elNode.getAttribute('mattooltip') || '',
      elNode.getAttribute('iconname') || '',
      elNode.getAttribute('data-test-id') || '',
      elNode.textContent || ''
    ].join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getNonIconText(elNode) {
    if (!elNode) return '';
    const chunks = [];
    const walker = document.createTreeWalker(elNode, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (p && p.closest(ICON_ONLY_SELECTOR)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let curr;
    while ((curr = walker.nextNode())) {
      chunks.push(curr.nodeValue.replace(/\s+/g, ' ').trim());
    }
    return chunks.join(' ').replace(/\s+/g, ' ').trim();
  }

  function extractModelDisplayName(btn) {
    if (!btn) return '';
    const chunks = [];
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const txt = node.nodeValue ? node.nodeValue.replace(/\s+/g, ' ').trim() : '';
        if (!txt) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (p && p.closest(ICON_ONLY_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (/^(?:arrow_drop_down|keyboard_arrow_down|expand_more|unfold_more|chevron_right|▾|▼)$/i.test(txt)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let curr;
    while ((curr = walker.nextNode())) {
      chunks.push(curr.nodeValue.replace(/\s+/g, ' ').trim());
    }
    if (!chunks.length) return '';

    const isSlug = (s) => /^(?:models\/)?(?:gemini|gemma|learnlm|imagen|veo|lyria)-[a-z0-9._-]+$/i.test(s) || /^[a-z0-9]+(?:-[a-z0-9.]+){2,}$/.test(s);
    const hasHumanTitle = chunks.some((c) => !isSlug(c) && !/^(?:new|preview|experimental|beta)$/i.test(c));
    const filtered = hasHumanTitle ? chunks.filter((c) => !isSlug(c)) : chunks;
    return (filtered.length ? filtered[0] : chunks[0]).replace(/\s+/g, ' ').trim();
  }

  function isElementUsable(elNode) {
    if (!elNode || !elNode.isConnected) return false;
    return !elNode.disabled && elNode.getAttribute('aria-disabled') !== 'true';
  }

  function isExcludedNativeShellCandidate(elNode) {
    if (!elNode || elNode.nodeType !== 1) return true;
    return Boolean(elNode.closest(
      `#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper, ms-library, ms-library-table, .cdk-overlay-container, ms-run-settings, ms-prompt-run-settings, ms-right-side-panel`
    ));
  }

  function setNativeInputValue(elNode, value) {
    if (!elNode) return false;
    const proto = elNode.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    try {
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      if (desc && typeof desc.set === 'function') desc.set.call(elNode, value);
      else elNode.value = value;
    } catch {
      elNode.value = value;
    }
    try {
      elNode.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value }));
    } catch {
      elNode.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    }
    elNode.dispatchEvent(new Event('change', { bubbles: true }));
    elNode.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function isSwitchChecked(btn) {
    if (!btn) return null;
    if (btn.tagName === 'INPUT') return Boolean(btn.checked);
    const aria = btn.getAttribute('aria-checked');
    if (aria === 'true') return true;
    if (aria === 'false') return false;
    const innerInput = btn.querySelector('input[type="checkbox"], button[role="switch"]');
    if (innerInput && innerInput !== btn) return isSwitchChecked(innerInput);
    if (btn.classList.contains('mdc-switch--selected') || btn.classList.contains('mat-mdc-slide-toggle-checked')) return true;
    return false;
  }

  function normalizeSwitchControl(elNode) {
    if (!elNode) return null;
    if (elNode.matches('button[role="switch"], input[type="checkbox"]')) return elNode;
    const inner = elNode.querySelector('button[role="switch"], mat-slide-toggle button, input[type="checkbox"]');
    if (inner) return inner;
    const item = elNode.closest('.settings-item, mat-list-item, .setting-row, div, section');
    return item ? item.querySelector('button[role="switch"], mat-slide-toggle button, input[type="checkbox"]') : null;
  }

  function findToolSwitch(primarySelector, keywords, excludeKeywords = []) {
    const scope = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel') || document.body;
    if (!scope) return null;

    if (primarySelector) {
      for (const hit of scope.querySelectorAll(primarySelector)) {
        const ctrl = normalizeSwitchControl(hit);
        if (ctrl) return ctrl;
      }
    }

    for (const row of scope.querySelectorAll('button[role="switch"], mat-slide-toggle, [role="switch"]')) {
      if (row.closest('ms-google-maps-grounding, [data-test-id="mapsAsAToolTooltip"]')) continue;
      const container = row.closest('.settings-item, mat-list-item, .setting-row, div, section') || row.parentElement;
      const text = getLabel(container || row);
      if (excludeKeywords.some((ex) => text.includes(ex))) continue;
      if (keywords.some((kw) => text.includes(kw))) {
        return normalizeSwitchControl(row) || row;
      }
    }
    return null;
  }

  function isRunSettingsMounted() {
    const panel = document.querySelector('ms-run-settings, ms-prompt-run-settings');
    if (!panel || !panel.isConnected) return false;
    const rect = panel.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function ensureRunSettingsMounted() {
    if (isRunSettingsMounted()) return true;
    const now = performance.now();
    if (now - state.lastRunSettingsClickTs < 350) return false;

    const toggleBtn =
      document.querySelector('button[aria-label="Toggle run settings panel"]') ||
      [...document.querySelectorAll('button[aria-label*="run settings" i]')].find((b) => !/close/i.test(b.getAttribute('aria-label') || '')) ||
      [...document.querySelectorAll('ms-toolbar button, ms-playground-toolbar button, ms-header-root button, button')].find((b) => {
        if (b.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box`)) return false;
        const icon = (b.getAttribute('iconname') || b.querySelector('mat-icon, .google-symbols, .material-symbols-outlined')?.textContent || '').trim().toLowerCase();
        return icon === 'tune';
      });
    if (toggleBtn && isElementUsable(toggleBtn)) {
      state.lastRunSettingsClickTs = now;
      state.runSettingsOpenedByScript = true;
      toggleBtn.click();
      return isRunSettingsMounted();
    }
    return false;
  }

  function getThinkingDisplayText(ctrl) {
    if (!ctrl) return '';
    const valueNode = ctrl.querySelector('.mat-mdc-select-value-text, .mat-mdc-select-min-line, [class*="select-value"]');
    const raw = valueNode ? getNonIconText(valueNode) : getNonIconText(ctrl);
    return (raw || '').replace(/\s+/g, ' ').trim();
  }

  function detectNativeLeftNavbar() {
    if (state.nativeRefs.navbarEl?.isConnected) return state.nativeRefs.navbarEl;
    const direct = document.querySelector('ms-navbar, ms-navbar-v2, ms-left-nav, ms-navigation-drawer, mat-sidenav, .mat-drawer');
    if (direct && !isExcludedNativeShellCandidate(direct)) {
      direct.setAttribute(NATIVE_NAV_ATTR, '1');
      state.nativeRefs.navbarEl = direct;
      return direct;
    }

    const candidates = document.querySelectorAll('nav, aside, [role="navigation"], ms-app [class*="nav" i], ms-app [class*="sidebar" i], ms-app [class*="drawer" i]');
    for (const elNode of candidates) {
      if (isExcludedNativeShellCandidate(elNode)) continue;
      if (elNode.querySelector('ms-chat-session, ms-prompt-switcher, ms-chat-turn, ms-prompt-box, ms-library, [role="main"]')) continue;
      const text = (elNode.textContent || '').replace(/\s+/g, ' ');
      const hasHallmarks =
        /\bPlayground\b/i.test(text) &&
        (/\bHistory\b/i.test(text) || /\bGallery\b/i.test(text) || /\bMy apps\b/i.test(text) || /\bGoogle AI Studio\b/i.test(text));
      if (!hasHallmarks) continue;

      let target = elNode;
      while (
        target.parentElement &&
        target.parentElement !== document.body &&
        !target.parentElement.matches('ms-app') &&
        !target.parentElement.querySelector('ms-chat-session, ms-prompt-switcher, ms-chat-turn, ms-prompt-box, ms-library, [role="main"]')
      ) {
        const pRect = target.parentElement.getBoundingClientRect();
        if (pRect.width > 420 && pRect.width > window.innerWidth * 0.45) break;
        target = target.parentElement;
      }
      target.setAttribute(NATIVE_NAV_ATTR, '1');
      state.nativeRefs.navbarEl = target;
      return target;
    }
    return null;
  }

  function detectNativePromptToolbar() {
    if (state.nativeRefs.toolbarEl?.isConnected) return state.nativeRefs.toolbarEl;
    const direct = document.querySelector('ms-toolbar, ms-playground-toolbar, ms-prompt-toolbar, ms-prompt-header');
    if (direct && !isExcludedNativeShellCandidate(direct)) {
      direct.setAttribute(NATIVE_TOOLBAR_ATTR, '1');
      state.nativeRefs.toolbarEl = direct;
      return direct;
    }

    const roots = document.querySelectorAll(
      'ms-prompt-switcher header, ms-prompt-renderer header, ms-chunk-editor header, ms-chat-session header, ' +
      'ms-prompt-switcher [role="banner"], ms-prompt-switcher [class*="toolbar" i], ms-prompt-switcher [class*="header" i], ' +
      'ms-chunk-editor [class*="toolbar" i], ms-chunk-editor [class*="header" i], ms-chat-session [class*="toolbar" i]'
    );
    let best = null;
    for (const cand of roots) {
      if (isExcludedNativeShellCandidate(cand)) continue;
      if (cand.closest(`[${NATIVE_NAV_ATTR}="1"], ms-navbar, ms-navbar-v2`)) continue;
      if (cand.querySelector('ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper, ms-autoscroll-container, ms-library')) continue;
      const rect = cand.getBoundingClientRect();
      if (rect.height > 120 || rect.top > 180) continue;

      const text = (cand.textContent || '').replace(/\s+/g, ' ');
      const hasToken = Boolean(cand.querySelector('ms-token-count, [class*="token-count" i]') || /\b\d[\d,]*\s*tokens?\b/i.test(text));
      const btns = [...cand.querySelectorAll('button, a[role="button"]')];
      let signals = 0;
      for (const b of btns) {
        const lbl = getLabel(b);
        if (/\b(share|save|more_vert|compare|split|menu|untitled|edit)\b/i.test(lbl)) signals += 1;
      }
      if (hasToken || signals >= 2) {
        best = cand;
        break;
      }
    }

    if (!best) {
      const tokenEl = [...document.querySelectorAll('ms-token-count, [class*="token-count" i], span, div')].find((node) => {
        if (isExcludedNativeShellCandidate(node) || node.closest(`[${NATIVE_NAV_ATTR}="1"], ms-navbar, ms-navbar-v2`)) return false;
        if (node.children.length > 2) return false;
        return /^\s*\d[\d,]*(?:\s*\/\s*[\d,]+)?\s*tokens?\s*$/i.test(node.textContent || '');
      });
      if (tokenEl) {
        let curr = tokenEl.parentElement;
        while (curr && curr !== document.body) {
          if (curr.querySelector('ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper, ms-autoscroll-container, ms-library')) break;
          const rect = curr.getBoundingClientRect();
          if (rect.height > 120) break;
          const btns = curr.querySelectorAll('button');
          if (btns.length >= 2) {
            best = curr;
            break;
          }
          curr = curr.parentElement;
        }
      }
    }

    if (best) {
      best.setAttribute(NATIVE_TOOLBAR_ATTR, '1');
      state.nativeRefs.toolbarEl = best;
      return best;
    }
    return null;
  }

  const ZERO_STATE_STOP_SELECTOR = [
    'app-root', 'ms-app', '.banner-and-app-container', '.makersuite-layout',
    '.layout-wrapper', '.layout-main', '.router-outlet-wrapper',
    'ms-prompt-renderer', 'ms-prompt-switcher', 'ms-chunk-editor', 'section.chunk-editor-main',
    '.chat-container', '.chat-view-container', 'ms-chat-session', 'ms-autoscroll-container',
    '.chat-session-content', 'footer', 'ms-library', 'ms-library-table'
  ].join(', ');

  function detectAndHideZeroStateShowcase() {
    if (!state.active || !isNewChatRoute() || document.querySelector('ms-chat-turn')) return;
    const scope = document.querySelector('.chat-view-container, ms-chat-session, ms-prompt-switcher');
    if (!scope) return;

    const isProtectedNode = (elNode) => {
      if (!elNode || elNode === document.body || elNode === document.documentElement) return true;
      if (elNode.matches(ZERO_STATE_STOP_SELECTOR)) return true;
      return Boolean(elNode.querySelector('ms-autoscroll-container, ms-chat-session, ms-prompt-box, ms-prompt-input-wrapper, ms-chat-turn, footer, textarea, [contenteditable="true"]'));
    };

    const markSafeContainer = (node) => {
      if (isProtectedNode(node)) return;
      let target = node;
      while (target.parentElement && target.parentElement !== scope && !isProtectedNode(target.parentElement)) {
        target = target.parentElement;
      }
      if (!isProtectedNode(target)) {
        target.setAttribute(ZERO_STATE_ATTR, '1');
      }
    };

    const tagCandidates = scope.querySelectorAll(
      '[class*="zero-state" i], [class*="showcase" i], [class*="suggestion" i], [class*="hero" i], [class*="starter" i], ms-app-card'
    );
    for (const node of tagCandidates) {
      if (isExcludedNativeShellCandidate(node)) continue;
      markSafeContainer(node);
    }

    for (const node of scope.querySelectorAll('h1, h2, h3, p, span, a, div')) {
      if (isExcludedNativeShellCandidate(node) || node.closest(`[${ZERO_STATE_ATTR}="1"], [${NATIVE_TOOLBAR_ATTR}="1"], [${NATIVE_NAV_ATTR}="1"]`)) continue;
      if (isProtectedNode(node)) continue;
      const txt = (node.textContent || '').trim();
      if (!txt || txt.length > 160) continue;
      if (
        /^(?:Build with Gemini|Review my code before I ship it|Interactive Data Dashboard|E-commerce Landing Page|Event Landing Page)/i.test(txt)
      ) {
        markSafeContainer(node);
      }
    }
  }

  function detectAndHideStrayRightArrow() {
    if (!state.active || isLibraryRoute()) return;
    const minRight = window.innerWidth - 96;
    const maxBottom = window.innerHeight - 16;
    const ARROW_TEXT_RE = /^(?:keyboard_arrow_down|keyboard_arrow_up|expand_more|expand_less|arrow_downward|arrow_upward|stat_minus_1|south|north|chevron_right|chevron_left|⌄|▾|▼|∨|˅|›|‹)$/i;
    const SCROLL_HINT_RE = /\b(scroll|bottom|jump|arrow|chevron|down|collapse|expand)\b/i;

    const candidates = document.querySelectorAll(
      'button, [role="button"], mat-icon, .google-symbols, .material-symbols-outlined, .material-symbols-rounded, .material-symbols-sharp, .material-icons, svg, span, i'
    );
    for (const node of candidates) {
      if (node.hasAttribute(STRAY_ARROW_ATTR) || isExcludedNativeShellCandidate(node)) continue;
      if (node.closest(`footer, ms-chat-turn, ms-prompt-box, ms-prompt-box-tools, ms-horizontal-scroll, button[id^="scrollbar-item-"], [${NATIVE_NAV_ATTR}="1"], [${NATIVE_TOOLBAR_ATTR}="1"], [${ZERO_STATE_ATTR}="1"], [${STRAY_ARROW_ATTR}="1"]`)) {
        continue;
      }

      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.width > 60 || rect.height > 60) continue;
      if (rect.right < minRight || rect.top <= 48 || rect.bottom >= maxBottom) continue;

      const isActionableTag = node.matches('button, [role="button"]');
      const parentBtn = isActionableTag ? node : node.closest('button, [role="button"]');
      if (!isActionableTag && parentBtn) {
        if (parentBtn.matches('button[id^="scrollbar-item-"]') || parentBtn.closest('footer, ms-chat-turn, ms-prompt-box, ms-prompt-box-tools, ms-horizontal-scroll') || isExcludedNativeShellCandidate(parentBtn)) {
          continue;
        }
      }

      const target = parentBtn || node;
      const targetRect = target.getBoundingClientRect();
      if (targetRect.width > 64 || targetRect.height > 64) continue;

      const rawTxt = (target.textContent || '').replace(/\s+/g, ' ').trim();
      const nonIconTxt = getNonIconText(target);
      const isArrowText = rawTxt !== '' && ARROW_TEXT_RE.test(rawTxt);
      if (nonIconTxt !== '' && !ARROW_TEXT_RE.test(nonIconTxt)) continue;

      const lbl = getLabel(target);
      const hasScrollHint = SCROLL_HINT_RE.test(`${lbl} ${target.className || ''}`);
      const inScrollbar = Boolean(target.closest('ms-items-scrollbar, ms-prompt-scrollbar'));
      if (inScrollbar) {
        if (target.querySelector('.items-scrollbar-dot, .scrollbar-handle, .scrollbar-line, [class*="dot" i]')) continue;
        if (!isArrowText && !hasScrollHint && rawTxt !== '') continue;
      }

      const fontFam = getComputedStyle(node).fontFamily || '';
      const isSymbolFont = /(?:Symbols|Icons)/i.test(fontFam);
      const hasSvg = Boolean(target.matches('svg') || target.querySelector('svg'));

      if (isArrowText || hasScrollHint || (isSymbolFont && rawTxt !== '') || (hasSvg && nonIconTxt === '') || (inScrollbar && rawTxt === '')) {
        target.setAttribute(STRAY_ARROW_ATTR, '1');
      }
    }
  }

  function syncLibraryFlexAncestors() {
    if (!isLibraryRoute()) {
      for (const elNode of document.querySelectorAll(`[${LIBRARY_FLEX_ATTR}]`)) {
        elNode.removeAttribute(LIBRARY_FLEX_ATTR);
      }
      return;
    }
    const lib = document.querySelector('ms-library');
    if (!lib) return;
    let curr = lib.parentElement;
    while (curr && curr !== document.body && !curr.matches('.router-outlet-wrapper')) {
      setAttrIfChanged(curr, LIBRARY_FLEX_ATTR, '1');
      curr = curr.parentElement;
    }
  }

  function findNativeSystemInstructionsTextarea() {
    const candidates = document.querySelectorAll(
      'ms-system-instructions textarea, ms-system-instructions-panel textarea, ms-sliding-right-panel textarea, ' +
      '.cdk-overlay-container textarea, [role="dialog"] textarea, mat-dialog-container textarea, ' +
      'ms-right-side-panel textarea, ms-run-settings textarea, ms-prompt-run-settings textarea'
    );
    for (const ta of candidates) {
      if (ta.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-prompt-box, ms-prompt-input-wrapper, ms-chat-turn`)) continue;
      const aria = (ta.getAttribute('aria-label') || '').toLowerCase();
      const ph = (ta.getAttribute('placeholder') || '').toLowerCase();
      const inSysComp = Boolean(ta.closest('ms-system-instructions, ms-system-instructions-panel'));
      const containerText = (ta.closest('.cdk-overlay-pane, [role="dialog"], mat-dialog-container, ms-right-side-panel')?.textContent || '').toLowerCase();
      if (
        inSysComp ||
        aria.includes('system instruction') ||
        aria.includes('instructions') ||
        ph.includes('style instructions') ||
        ph.includes('instructions for the model') ||
        (containerText.includes('system instructions') && !aria.includes('title') && !ph.includes('title'))
      ) {
        return ta;
      }
    }
    return null;
  }

  function findNativeSystemInstructionsOpener() {
    const direct = document.querySelector(
      'button[data-test-system-instructions-card], ms-system-instructions-panel button.system-instructions-card, ms-system-instructions-panel button, ms-system-instructions button, ms-system-instructions-panel [role="button"], button[aria-label*="system instructions" i]'
    );
    if (direct && !direct.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-prompt-box, ms-chat-turn`)) {
      return direct;
    }
    const scope = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel');
    if (!scope) return null;
    return [...scope.querySelectorAll('button, [role="button"]')].find((b) => /system instructions/i.test(getLabel(b))) || null;
  }

  function closeNativeSystemInstructionsDrawer(ta) {
    const panel = (ta && ta.closest('ms-sliding-right-panel, .cdk-overlay-pane, [role="dialog"], mat-dialog-container, ms-system-instructions, ms-system-instructions-panel')) ||
      document.querySelector('ms-system-instructions-panel ms-sliding-right-panel:not(:empty), ms-system-instructions ms-sliding-right-panel:not(:empty)');
    if (panel) {
      const closeBtn =
        panel.querySelector('button.back-button, button[aria-label*="close" i], button[aria-label*="back" i], button[aria-label*="done" i]') ||
        [...panel.querySelectorAll('button')].find((b) => {
          const icon = (b.getAttribute('iconname') || b.querySelector('mat-icon, .google-symbols, .material-symbols-outlined')?.textContent || '').trim().toLowerCase();
          const lbl = getLabel(b);
          return icon === 'close' || icon === 'arrow_back' || icon === 'chevron_left' || /\bclose\b|\bback\b/.test(lbl) || getNonIconText(b).toLowerCase() === 'close';
        });
      if (closeBtn && isElementUsable(closeBtn)) {
        closeBtn.click();
        return;
      }
    }
    const backdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop');
    if (backdrop && ta?.closest('.cdk-overlay-pane')) backdrop.click();
    else dispatchEscape();
  }

  function restoreFocusIfLost(prevFocus) {
    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      typeof active.closest === 'function' &&
      active.closest(`ms-system-instructions-panel, ms-system-instructions, ms-sliding-right-panel, ms-right-side-panel, ms-playground-toolbar, [${NATIVE_TOOLBAR_ATTR}="1"], .cdk-overlay-container`)
    ) {
      try { active.blur(); } catch {}
    }
    if (
      prevFocus &&
      prevFocus.isConnected &&
      prevFocus !== document.body &&
      document.activeElement !== prevFocus &&
      typeof prevFocus.focus === 'function'
    ) {
      try { prevFocus.focus({ preventScroll: true }); } catch {}
    }
  }

  async function syncSystemPromptToNative(text, { onlyIfEmpty = false } = {}) {
    if (!state.active || isLibraryRoute()) return;
    if (state.sysSyncRunning) {
      state.sysSyncPending = { text, onlyIfEmpty };
      return;
    }

    state.sysSyncRunning = true;
    const token = ++state.sysSyncToken;
    const prevFocus = document.activeElement;
    let didOpenDrawer = false;
    let didCloseDrawer = false;
    let ta = findNativeSystemInstructionsTextarea();

    try {
      document.documentElement?.setAttribute(SYS_SYNC_ATTR, '1');

      if (!ta) {
        ensureRunSettingsMounted();
        let opener = findNativeSystemInstructionsOpener();
        if (!opener) {
          for (let i = 0; i < 8; i++) {
            await sleep(35);
            if (!state.active || token !== state.sysSyncToken) return;
            opener = findNativeSystemInstructionsOpener();
            if (opener) break;
          }
        }
        if (opener && isElementUsable(opener)) {
          opener.click();
          didOpenDrawer = true;
          restoreFocusIfLost(prevFocus);
          for (let i = 0; i < 14; i++) {
            await sleep(40);
            if (!state.active || token !== state.sysSyncToken) return;
            restoreFocusIfLost(prevFocus);
            ta = findNativeSystemInstructionsTextarea();
            if (ta) break;
          }
        }
      }

      if (!state.active || token !== state.sysSyncToken) return;

      if (ta && (!onlyIfEmpty || ta.value.trim() === '')) {
        state.sysDrawerTa = ta;
        setNativeInputValue(ta, text);
        restoreFocusIfLost(prevFocus);
      }

      if (didOpenDrawer) {
        await sleep(50);
        if (!state.active || token !== state.sysSyncToken) return;
        didCloseDrawer = true;
        closeNativeSystemInstructionsDrawer(ta);
        await sleep(60);
      }
      restoreFocusIfLost(prevFocus);
    } finally {
      if (didOpenDrawer && !didCloseDrawer && state.active) {
        closeNativeSystemInstructionsDrawer(ta);
      }
      document.documentElement?.removeAttribute(SYS_SYNC_ATTR);
      restoreFocusIfLost(prevFocus);
      requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.sysDrawerTa = null;
      state.sysSyncRunning = false;

      if (state.sysSyncPending !== null && state.active && token === state.sysSyncToken) {
        const next = state.sysSyncPending;
        state.sysSyncPending = null;
        syncSystemPromptToNative(next.text, { onlyIfEmpty: next.onlyIfEmpty });
      }
    }
  }

  async function readSystemPromptFromNativeSilently() {
    if (!state.active || isLibraryRoute() || state.sysSyncRunning || isNewChatRoute()) return;
    if (state.sysDraftHref === location.href && state.sessionSystemPrompt !== null) return;

    const existingTa = findNativeSystemInstructionsTextarea();
    if (existingTa) {
      state.sessionSystemPrompt = existingTa.value;
      state.sysDraftHref = location.href;
      syncTopbarAndPopover();
      return;
    }

    state.sysSyncRunning = true;
    const token = ++state.sysSyncToken;
    const prevFocus = document.activeElement;
    const targetHref = location.href;
    let didOpenDrawer = false;
    let didCloseDrawer = false;
    let ta = null;

    try {
      document.documentElement?.setAttribute(SYS_SYNC_ATTR, '1');
      ensureRunSettingsMounted();
      let opener = findNativeSystemInstructionsOpener();
      if (!opener) {
        for (let i = 0; i < 8; i++) {
          await sleep(35);
          if (!state.active || location.href !== targetHref || token !== state.sysSyncToken) return;
          opener = findNativeSystemInstructionsOpener();
          if (opener) break;
        }
      }
      if (opener && isElementUsable(opener)) {
        opener.click();
        didOpenDrawer = true;
        restoreFocusIfLost(prevFocus);
        for (let i = 0; i < 14; i++) {
          await sleep(40);
          if (!state.active || location.href !== targetHref || token !== state.sysSyncToken) return;
          restoreFocusIfLost(prevFocus);
          ta = findNativeSystemInstructionsTextarea();
          if (ta) break;
        }
      }
      if (ta && state.sysDraftHref !== targetHref) {
        state.sysDrawerTa = ta;
        state.sessionSystemPrompt = ta.value;
        state.sysDraftHref = targetHref;
      }
      if (didOpenDrawer) {
        await sleep(40);
        if (!state.active || token !== state.sysSyncToken) return;
        didCloseDrawer = true;
        closeNativeSystemInstructionsDrawer(ta);
        await sleep(55);
      }
    } finally {
      if (didOpenDrawer && !didCloseDrawer && state.active) {
        closeNativeSystemInstructionsDrawer(ta);
      }
      document.documentElement?.removeAttribute(SYS_SYNC_ATTR);
      restoreFocusIfLost(prevFocus);
      requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.sysDrawerTa = null;
      state.sysSyncRunning = false;
      if (state.sysSyncPending !== null && state.active && token === state.sysSyncToken) {
        const next = state.sysSyncPending;
        state.sysSyncPending = null;
        syncSystemPromptToNative(next.text, { onlyIfEmpty: next.onlyIfEmpty });
      }
      syncTopbarAndPopover();
    }
  }

  function scheduleDebouncedSystemPromptSync(text) {
    clearTimeout(state.sysSyncDebounceTimer);
    state.sysSyncDebounceTimer = setTimeout(() => {
      state.sysSyncDebounceTimer = null;
      if (state.active) {
        syncSystemPromptToNative(text).then(() => scheduleMoreSaveProbe(600));
      }
    }, 450);
  }

  function findToolbarOrMenuControls() {
    const refs = state.nativeRefs;
    const navbar = detectNativeLeftNavbar();
    const toolbar = detectNativePromptToolbar();
    const header = document.querySelector('ms-header-root, ms-header');
    const runSettings = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel');

    refs.modelBtn =
      document.querySelector('ms-model-selector button.model-selector-card, ms-model-selector button, ms-model-selector-v3 button, ms-model-selector-two-column button') ||
      (runSettings ? [...runSettings.querySelectorAll('button')].find((b) => /\bgemini\b|\bmodel\b/i.test(getLabel(b)) && !b.closest(`#${UI_IDS.TOPBAR}`)) : null) ||
      null;

    const candidateBtns = [];
    const seen = new Set();
    const addBtns = (root) => {
      if (!root) return;
      for (const b of root.querySelectorAll('button, a[role="button"]')) {
        if (seen.has(b) || b.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper`)) continue;
        if (navbar && navbar.contains(b)) continue;
        seen.add(b);
        candidateBtns.push(b);
      }
    };
    addBtns(toolbar);
    addBtns(header);
    for (const extraBar of document.querySelectorAll('ms-prompt-switcher header, ms-chunk-editor header, ms-chat-session header')) {
      addBtns(extraBar);
    }

    refs.saveBtn =
      candidateBtns.find((b) => b.matches('button[data-test-manual-save], button.save-button, button[aria-label="Save prompt"]')) ||
      candidateBtns.find((b) => Boolean(b.closest('.save-button'))) ||
      candidateBtns.find((b) => {
        const lbl = getLabel(b);
        if (/\b(?:make\s+a\s+copy|copy|save\s+as\s+default|saved\s+in)\b/i.test(lbl)) return false;
        return /\b(?:save(?:\s+prompt|\s+changes|\s+to\s+drive)?|saving(?:\s+to\s+drive)?|saved(?:\s+to\s+drive)?)\b/i.test(lbl);
      }) ||
      null;

    refs.savingIndicator =
      [...document.querySelectorAll(
        'ms-playground-toolbar .toolbar-saving-indicator, ms-toolbar .toolbar-saving-indicator, ' +
        'ms-playground-toolbar ms-drive-save-indicator, ms-toolbar ms-drive-save-indicator, ' +
        'ms-header ms-drive-save-indicator'
      )].find((elNode) => (!navbar || !navbar.contains(elNode)) && !elNode.closest('.save-button')) ||
      null;

    refs.shareBtn = candidateBtns.find((b) => /\b(share|ios_share)\b/.test(getLabel(b))) || null;

    refs.moreBtn =
      candidateBtns.find((b) => {
        const icon = (b.getAttribute('iconname') || b.querySelector('mat-icon, .google-symbols, .material-symbols-outlined')?.textContent || '').trim().toLowerCase();
        const aria = (b.getAttribute('aria-label') || '').toLowerCase();
        return icon === 'more_vert' || aria.includes('more actions') || aria.includes('more options');
      }) ||
      null;

    const tokenCandidates = document.querySelectorAll('ms-token-count span, ms-token-count h3, ms-token-count, [class*="token-count" i]');
    refs.tokenEl = [...tokenCandidates].find((elNode) => (
      !elNode.closest(`ms-chat-bottom-overlay, #${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, [${NATIVE_NAV_ATTR}="1"]`) &&
      elNode.textContent.trim().length > 0
    )) || null;

    if (!refs.tokenEl && toolbar) {
      refs.tokenEl = [...toolbar.querySelectorAll('span, div, h3')].find((elNode) => (
        elNode.children.length <= 1 && /\b\d[\d,]*(?:\s*\/\s*[\d,]+)?\s*tokens?\b/i.test(elNode.textContent || '')
      )) || null;
    }

    refs.sysPromptTa = findNativeSystemInstructionsTextarea();

    refs.groundingBtn = findToolSwitch(
      '[data-test-id="searchAsAToolTooltip"]',
      ['grounding with google', 'google search', 'search as a tool'],
      ['google maps', 'maps']
    );

    refs.urlContextBtn = findToolSwitch(
      'ms-browse-as-a-tool, [data-test-id="browseAsAToolTooltip"], [data-test-id*="urlContext" i]',
      ['url context', 'browse the url', 'browse as a tool'],
      ['google maps']
    );

    refs.thinkingSelect =
      document.querySelector(
        'ms-thinking-level-setting mat-select, ms-thinking-level-setting [role="combobox"], ms-thinking-level-setting button, ' +
        'ms-thinking-budget-setting mat-select, ms-thinking-budget-setting [role="combobox"], ms-thinking-budget-setting button'
      ) || null;
  }

  function hasOpenCdkOverlay() {
    const container = document.querySelector('.cdk-overlay-container');
    if (!container) return false;
    for (const pane of container.querySelectorAll('.cdk-overlay-pane')) {
      if (pane.childElementCount === 0) continue;
      if (pane.querySelector('mat-tooltip-component')) continue;
      const rect = pane.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 60) return true;
    }
    return false;
  }

  function hasOpenModelOverlay() {
    const container = document.querySelector('.cdk-overlay-container');
    if (!container) return false;
    for (const pane of container.querySelectorAll('.cdk-overlay-pane')) {
      if (!pane.querySelector('ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid')) continue;
      const rect = pane.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return true;
    }
    return false;
  }

  function getOpenInlineModelPanels() {
    return [...document.querySelectorAll(
      'ms-right-side-panel ms-model-selector ms-sliding-right-panel, ' +
      'ms-right-side-panel ms-model-selector-v3 ms-sliding-right-panel, ' +
      'ms-right-side-panel ms-model-selector-two-column ms-sliding-right-panel, ' +
      'ms-right-side-panel ms-sliding-right-panel'
    )].filter((p) => {
      if (p.childElementCount === 0) return false;
      if (p.closest('ms-system-instructions-panel, ms-system-instructions')) return false;
      return true;
    });
  }

  function hasOpenInlineModelPanel() {
    return getOpenInlineModelPanels().length > 0;
  }

  function updateModelAnchorVar() {
    if (!ui.modelBtn || !document.documentElement) return;
    const rect = ui.modelBtn.getBoundingClientRect();
    const leftPx = rect.width > 0
      ? Math.min(Math.max(12, Math.round(rect.left)), Math.max(12, window.innerWidth - 392))
      : 12;
    document.documentElement.style.setProperty('--ais-model-left', `${leftPx}px`);
  }

  function clearRevealMode() {
    clearTimeout(state.revealTimer);
    state.revealTimer = null;
    state.modelRevealOpenedAt = 0;
    document.documentElement?.removeAttribute(REVEAL_ATTR);
  }

  function closeOpenModelPicker() {
    clearRevealMode();
    for (const slidingPanel of getOpenInlineModelPanels()) {
      const backBtn =
        slidingPanel.querySelector('button.back-button, button[aria-label*="back" i], button[aria-label*="close" i]') ||
        [...slidingPanel.querySelectorAll('button')].find((b) => {
          const icon = (b.getAttribute('iconname') || b.querySelector('mat-icon, .google-symbols, .material-symbols-outlined')?.textContent || '').trim().toLowerCase();
          return icon === 'arrow_back' || icon === 'close' || icon === 'chevron_left';
        });
      if (backBtn && isElementUsable(backBtn)) backBtn.click();
    }
    if (hasOpenModelOverlay()) {
      const backdrop = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop');
      if (backdrop) backdrop.click();
      else dispatchEscape();
    }
  }

  function closeOpenCdkOverlay() {
    const container = document.querySelector('.cdk-overlay-container');
    if (!container) return;
    const hasMenuOrDialog = [...container.querySelectorAll('.cdk-overlay-pane')].some(
      (p) => p.childElementCount > 0 && !p.querySelector('mat-tooltip-component')
    );
    if (!hasMenuOrDialog) return;
    const backdrop = container.querySelector('.cdk-overlay-backdrop');
    if (backdrop) backdrop.click();
    else dispatchEscape();
  }

  function openNativeControlWithRevealFallback(ctrl, revealType) {
    if (!ctrl || !isElementUsable(ctrl)) return;
    if (revealType === 'model') {
      if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' || hasOpenModelOverlay() || hasOpenInlineModelPanel()) {
        closeOpenModelPicker();
        syncTopbarAndPopover();
        return;
      }
      updateModelAnchorVar();
    }
    clearRevealMode();
    ctrl.click();
    state.revealTimer = setTimeout(() => {
      state.revealTimer = null;
      if (!state.active) return;
      const shouldReveal = revealType === 'model' ? !hasOpenModelOverlay() : !hasOpenCdkOverlay();
      if (shouldReveal) {
        if (revealType === 'model') state.modelRevealOpenedAt = performance.now();
        document.documentElement?.setAttribute(REVEAL_ATTR, revealType);
      }
      syncTopbarAndPopover();
    }, 120);
  }

  function processThinkingBlocks() {
    for (const block of state.autoCollapsedThoughts) {
      if (!block?.isConnected) state.autoCollapsedThoughts.delete(block);
    }
    for (const block of document.querySelectorAll('model-thoughts, ms-thought-chunk, ms-agent-activity-steps')) {
      if (state.autoCollapsedThoughts.has(block) || state.userExpandedThoughts.has(block)) continue;
      const expandHeader = block.querySelector('mat-expansion-panel-header[aria-expanded="true"], button[aria-expanded="true"], .natural-trace [aria-expanded="true"]');
      if (expandHeader) {
        state.autoCollapsedThoughts.add(block);
        expandHeader.click();
      } else if (block.querySelector('mat-expansion-panel-header[aria-expanded="false"], button[aria-expanded="false"], .natural-trace [aria-expanded="false"]')) {
        state.autoCollapsedThoughts.add(block);
      }
    }
  }

  function restoreThinkingBlocks() {
    for (const block of state.autoCollapsedThoughts) {
      if (!block?.isConnected || state.userExpandedThoughts.has(block)) continue;
      const collapsedHeader = block.querySelector('mat-expansion-panel-header[aria-expanded="false"], button[aria-expanded="false"], .natural-trace [aria-expanded="false"]');
      if (collapsedHeader) collapsedHeader.click();
    }
    state.autoCollapsedThoughts.clear();
  }

  function processTurnActionLabels() {
    const items = document.querySelectorAll(
      '.actions.hover-or-edit button, .actions-container button, ms-chat-turn-options button, .cdk-overlay-container button.mat-mdc-menu-item, .cdk-overlay-container [role="menuitem"]'
    );
    for (const item of items) {
      const cleanTxt = getNonIconText(item).toLowerCase();
      const fullTxt = (item.textContent || '').trim().toLowerCase();
      if (
        cleanTxt.includes('copy as text') ||
        fullTxt.includes('copy as text') ||
        cleanTxt.includes('make this an app') ||
        fullTxt.includes('make this an app')
      ) {
        if (!state.hiddenActionBtns.has(item)) {
          state.hiddenActionBtns.set(item, {
            display: item.style.getPropertyValue('display'),
            prio: item.style.getPropertyPriority('display')
          });
        }
        item.style.setProperty('display', 'none', 'important');
        continue;
      }

      const ariaLower = (item.getAttribute('aria-label') || '').toLowerCase();
      if (!state.modifiedCopyBtns.has(item) && (cleanTxt.includes('copy as markdown') || fullTxt.includes('copy as markdown') || ariaLower.includes('copy as markdown'))) {
        const modifiedTextNodes = [];
        const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            if (!node.nodeValue || !/copy\s+as\s+markdown/i.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
            const p = node.parentElement;
            if (p && p.closest(ICON_ONLY_SELECTOR)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
        });
        let textNode;
        while ((textNode = walker.nextNode())) {
          modifiedTextNodes.push({ node: textNode, origValue: textNode.nodeValue });
          textNode.nodeValue = textNode.nodeValue.replace(/copy\s+as\s+markdown/gi, 'Copy');
        }

        state.modifiedCopyBtns.set(item, {
          hadAriaLabel: item.hasAttribute('aria-label'),
          ariaLabel: item.getAttribute('aria-label'),
          hadTitle: item.hasAttribute('title'),
          title: item.getAttribute('title'),
          textNodes: modifiedTextNodes
        });

        if (ariaLower.includes('copy as markdown')) item.setAttribute('aria-label', 'Copy');
        if ((item.getAttribute('title') || '').toLowerCase().includes('copy as markdown')) item.setAttribute('title', 'Copy');
      }
    }
  }

  function restoreTurnActionLabels() {
    for (const [item, orig] of state.hiddenActionBtns.entries()) {
      if (item?.isConnected) {
        if (orig.display) item.style.setProperty('display', orig.display, orig.prio || '');
        else item.style.removeProperty('display');
      }
    }
    state.hiddenActionBtns.clear();

    for (const [item, orig] of state.modifiedCopyBtns.entries()) {
      if (item?.isConnected) {
        if (orig.hadAriaLabel) item.setAttribute('aria-label', orig.ariaLabel);
        else item.removeAttribute('aria-label');
        if (orig.hadTitle) item.setAttribute('title', orig.title);
        else item.removeAttribute('title');
        for (const entry of orig.textNodes || []) {
          if (entry.node?.isConnected) entry.node.nodeValue = entry.origValue;
        }
      }
    }
    state.modifiedCopyBtns.clear();
  }

  let heightResetTimer = null;
  function resetPromptHeightIfEmpty() {
    if (!state.active) return;
    for (const elNode of document.querySelectorAll('ms-prompt-box textarea, ms-prompt-input-wrapper textarea, textarea[formcontrolname="promptText"]')) {
      if (elNode.value !== '') continue;
      if (!state.origPromptStyles.has(elNode)) {
        state.origPromptStyles.set(elNode, {
          height: elNode.style.getPropertyValue('height'),
          prio: elNode.style.getPropertyPriority('height')
        });
      }
      const h = parseFloat(elNode.style.height);
      const minH = parseFloat(elNode.style.minHeight) || 21;
      if (!Number.isNaN(h) && h > minH + 4) {
        elNode.style.height = elNode.style.minHeight || 'auto';
      }
    }
  }

  function restorePromptHeights() {
    for (const [elNode, orig] of state.origPromptStyles.entries()) {
      if (elNode?.isConnected) {
        if (orig.height) elNode.style.setProperty('height', orig.height, orig.prio || '');
        else elNode.style.removeProperty('height');
      }
    }
    state.origPromptStyles.clear();
  }

  function schedulePromptHeightReset() {
    if (!state.active) return;
    requestAnimationFrame(resetPromptHeightIfEmpty);
    clearTimeout(heightResetTimer);
    heightResetTimer = setTimeout(() => {
      heightResetTimer = null;
      resetPromptHeightIfEmpty();
    }, 120);
  }

  const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  function getSlotDisplayLabel(slot) {
    const entry = state.accounts[String(slot)];
    if (entry?.custom?.trim()) return entry.custom.trim();
    if (entry?.captured?.trim()) return stripGmailSuffix(entry.captured) || entry.captured.trim();
    return `Account ${slot + 1}`;
  }

  function tryCaptureActiveAccountLabel() {
    if (!state.active || state.accountCaptureDoneForHref === location.href) return;
    const slot = getActiveSlot();
    const navbar = detectNativeLeftNavbar();

    const candidates = [];
    const seen = new Set();
    const pushCandidates = (nodeList) => {
      for (const elNode of nodeList) {
        if (!seen.has(elNode)) {
          seen.add(elNode);
          candidates.push(elNode);
        }
      }
    };

    if (navbar) {
      pushCandidates(navbar.querySelectorAll('button, a, span, div, img, [aria-label*="@"], [title*="@"]'));
    }
    pushCandidates(document.querySelectorAll(
      'ms-header-root button[aria-label*="@"], ms-header-root img[alt*="@"], ms-header-root [data-test-id*="account" i], ' +
      'ms-navbar button[aria-label*="@"], ms-navbar [class*="email"], ms-navbar [class*="account"], ms-navbar button[aria-label*="Google Account" i], ' +
      'ms-navbar-v2 button, ms-navbar-v2 [class*="email" i], ms-navbar-v2 [class*="account" i], ms-navbar-v2 [class*="user" i]'
    ));

    let captured = '';
    for (const elNode of candidates) {
      if (elNode.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box, ms-library, .cdk-overlay-container`)) {
        continue;
      }
      const attrText = [elNode.getAttribute('aria-label'), elNode.getAttribute('alt'), elNode.getAttribute('title')]
        .filter(Boolean)
        .join(' ');
      let emailMatch = EMAIL_RE.exec(attrText);
      if (!emailMatch && elNode.children.length <= 3) {
        emailMatch = EMAIL_RE.exec(elNode.textContent || '');
      }
      if (emailMatch) {
        captured = emailMatch[0];
        break;
      }
      const gaMatch = /google account:\s*([^(\n]+)/i.exec(attrText);
      if (gaMatch && gaMatch[1].trim()) {
        captured = gaMatch[1].trim();
        break;
      }
    }

    if (captured) {
      state.accountCaptureDoneForHref = location.href;
      if (state.accounts[String(slot)].captured !== captured) {
        state.accounts[String(slot)].captured = captured;
        gmSet(STORAGE_KEYS.ACCOUNTS, state.accounts);
        renderAccountStrip();
        renderLabelEditorRows();
      }
    }
  }

  function switchToAccountSlot(slot) {
    const keepChat = state.prefs.keepChat;
    const stripped = stripSlotPrefix(location.pathname);
    const targetPath = keepChat && stripped !== '/'
      ? `/u/${slot}${stripped}`
      : `/u/${slot}/prompts/new_chat`;
    const targetUrl = `${targetPath}${keepChat ? location.search : ''}`;
    location.assign(targetUrl);
  }

  function scheduleNewChatDefaults() {
    if (!state.active || !isNewChatRoute()) return;
    const sessionKey = `${location.pathname}${location.search}`;
    if (state.newChatAppliedKey === sessionKey) return;

    clearTimeout(state.newChatTimer);
    state.newChatRetries = 0;

    const attemptApply = () => {
      state.newChatTimer = null;
      if (!state.active || !isNewChatRoute()) return;
      if (document.querySelector('ms-chat-turn')) {
        state.newChatAppliedKey = sessionKey;
        return;
      }

      ensureRunSettingsMounted();
      findToolbarOrMenuControls();

      const hasSettingsInDom = isRunSettingsMounted();
      let allDone = true;

      if (state.nativeRefs.groundingBtn) {
        if (isSwitchChecked(state.nativeRefs.groundingBtn) === false && isElementUsable(state.nativeRefs.groundingBtn)) {
          state.nativeRefs.groundingBtn.click();
        }
      } else {
        allDone = false;
      }

      if (state.nativeRefs.urlContextBtn) {
        if (isSwitchChecked(state.nativeRefs.urlContextBtn) === false && isElementUsable(state.nativeRefs.urlContextBtn)) {
          state.nativeRefs.urlContextBtn.click();
        }
      } else {
        allDone = false;
      }

      if ((hasSettingsInDom && allDone) || state.newChatRetries >= 26) {
        state.newChatAppliedKey = sessionKey;
        if (state.defaultSystemPrompt !== '' && !document.querySelector('ms-chat-turn')) {
          state.sessionSystemPrompt = state.defaultSystemPrompt;
          state.sysDraftHref = location.href;
          syncSystemPromptToNative(state.defaultSystemPrompt, { onlyIfEmpty: true });
        }
        syncTopbarAndPopover();
        return;
      }
      state.newChatRetries += 1;
      state.newChatTimer = setTimeout(attemptApply, 250);
    };

    state.newChatTimer = setTimeout(attemptApply, 200);
  }

  function inspectSaveElement(elNode) {
    if (!elNode || !elNode.isConnected) return null;
    const aria = (elNode.getAttribute('aria-label') || '').trim();
    const tooltip = (elNode.getAttribute('mattooltip') || elNode.getAttribute('title') || '').trim();
    const nonIcon = getNonIconText(elNode);
    const rawText = (elNode.textContent || '').replace(/\s+/g, ' ').trim();
    const combined = `${aria} ${tooltip} ${nonIcon} ${rawText}`.replace(/\s+/g, ' ').trim();
    const lower = combined.toLowerCase();
    const indicator = elNode.matches('ms-drive-save-indicator')
      ? elNode
      : elNode.querySelector('ms-drive-save-indicator, .drive-save-indicator');
    const isRotating = Boolean(
      elNode.querySelector('.indicator.rotate, .rotate, mat-spinner, mat-progress-spinner, [role="progressbar"]') ||
      indicator?.querySelector('.indicator.rotate, .rotate')
    );
    const hasCheck = Boolean(
      elNode.querySelector('.check, .indicator.check') ||
      indicator?.querySelector('.check') ||
      /\b(?:check|check_circle|cloud_done|task_alt)\b/i.test(rawText)
    );
    const usable = isElementUsable(elNode);

    let status = 'unsaved';
    if (isRotating || /\bsaving\b/.test(lower)) {
      status = 'saving';
    } else if (hasCheck || /\bsaved\b/.test(lower) || !usable) {
      status = 'saved';
    }

    const titleText = aria || tooltip || nonIcon || '';
    return { status, usable, titleText, el: elNode };
  }

  function findMenuSaveItem() {
    const container = document.querySelector('.cdk-overlay-container');
    if (!container) return null;
    const direct = container.querySelector('button[data-test-manual-save], button.save-button, .save-button button, button[aria-label="Save prompt"]');
    if (direct) return direct;
    const items = [...container.querySelectorAll('button.mat-mdc-menu-item, [role="menuitem"]')];
    return items.find((b) => {
      const nonIcon = getNonIconText(b).trim();
      const lbl = getLabel(b);
      if (/\b(?:make\s+a\s+copy|copy|save\s+as\s+default|saved\s+in)\b/i.test(`${nonIcon} ${lbl}`)) return false;
      return /^(?:save(?:\s+prompt|\s+changes|\s+to\s+drive)?|saving(?:\s+to\s+drive)?|saved(?:\s+to\s+drive)?)$/i.test(nonIcon) ||
        /\b(?:save\s+prompt|saving\s+to\s+drive|saved\s+to\s+drive)\b/i.test(lbl);
    }) || null;
  }

  function resolveSaveUiState() {
    const refs = state.nativeRefs;
    const hasTurns = Boolean(document.querySelector('ms-chat-turn'));
    const shareEnabled = isElementUsable(refs.shareBtn);
    const isEmptyNewChat = isNewChatRoute() && !hasTurns && !shareEnabled;

    if (refs.savingIndicator?.isConnected) {
      const indInfo = inspectSaveElement(refs.savingIndicator);
      if (indInfo?.status === 'saving') {
        state.lastSavingSawActive = true;
        return {
          status: 'saving',
          text: 'Saving...',
          disabled: true,
          active: false,
          title: indInfo.titleText || 'Saving to Google Drive...'
        };
      }
      if (indInfo?.status === 'saved' && !refs.saveBtn?.isConnected) {
        if (isEmptyNewChat) {
          return { status: 'empty', text: 'Save', disabled: true, active: false, title: 'Nothing to save yet' };
        }
        return {
          status: 'saved',
          text: 'Saved',
          disabled: true,
          active: false,
          title: indInfo.titleText || 'Saved to Google Drive'
        };
      }
    } else if (state.lastSavingSawActive) {
      state.lastSavingSawActive = false;
      scheduleMoreSaveProbe(300, true);
    }

    if (refs.saveBtn?.isConnected) {
      const btnInfo = inspectSaveElement(refs.saveBtn);
      if (btnInfo) {
        if (btnInfo.status === 'saving') {
          return {
            status: 'saving',
            text: 'Saving...',
            disabled: true,
            active: false,
            title: btnInfo.titleText || 'Saving to Google Drive...'
          };
        }
        if (btnInfo.status === 'unsaved' && btnInfo.usable) {
          return {
            status: 'unsaved',
            text: 'Save',
            disabled: false,
            active: true,
            title: btnInfo.titleText || 'Save prompt (unsaved changes)'
          };
        }
        if (isEmptyNewChat) {
          return {
            status: 'empty',
            text: 'Save',
            disabled: true,
            active: false,
            title: btnInfo.titleText || 'Nothing to save yet'
          };
        }
        return {
          status: 'saved',
          text: 'Saved',
          disabled: true,
          active: false,
          title: btnInfo.titleText || 'Saved to Google Drive'
        };
      }
    }

    const probed = state.probedSaveInfo;
    if (probed && probed.href === location.href) {
      if (probed.status === 'saving') {
        return {
          status: 'saving',
          text: 'Saving...',
          disabled: true,
          active: false,
          title: probed.titleText || 'Saving to Google Drive...'
        };
      }
      if (probed.status === 'unsaved' && probed.usable) {
        return {
          status: 'unsaved',
          text: 'Save',
          disabled: false,
          active: true,
          title: probed.titleText || 'Save prompt (unsaved changes)'
        };
      }
      if (probed.status === 'saved') {
        if (isEmptyNewChat) {
          return {
            status: 'empty',
            text: 'Save',
            disabled: true,
            active: false,
            title: probed.titleText || 'Nothing to save yet'
          };
        }
        return {
          status: 'saved',
          text: 'Saved',
          disabled: true,
          active: false,
          title: probed.titleText || 'Saved to Google Drive'
        };
      }
    }

    if (isEmptyNewChat) {
      return { status: 'empty', text: 'Save', disabled: true, active: false, title: 'Nothing to save yet' };
    }
    if (hasTurns || shareEnabled) {
      return { status: 'saved', text: 'Saved', disabled: true, active: false, title: 'Saved' };
    }
    return { status: 'empty', text: 'Save', disabled: true, active: false, title: 'Save prompt' };
  }

  function scheduleMoreSaveProbe(delay = 700, force = false) {
    if (!state.active || isLibraryRoute()) return;
    clearTimeout(state.moreProbeTimer);
    state.moreProbeTimer = setTimeout(() => {
      state.moreProbeTimer = null;
      probeSaveStateFromMoreMenuSilently(force);
    }, delay);
  }

  async function probeSaveStateFromMoreMenuSilently(force = false) {
    if (!state.active || isLibraryRoute() || state.moreProbeRunning || state.moreMenuBusy || state.sysSyncRunning) return;
    if (document.documentElement?.hasAttribute(REVEAL_ATTR) || state.settingsOpen || state.labelEditorOpen || hasOpenCdkOverlay()) return;

    findToolbarOrMenuControls();
    const refs = state.nativeRefs;
    if (refs.saveBtn?.isConnected || refs.savingIndicator?.isConnected) return;
    if (!refs.moreBtn || !isElementUsable(refs.moreBtn)) return;

    const now = performance.now();
    if (!force && now - state.lastMoreProbeTs < 1800) return;
    if (!force && now - state.lastUserInputTs < 650) {
      scheduleMoreSaveProbe(700, false);
      return;
    }

    state.moreProbeRunning = true;
    state.lastMoreProbeTs = now;
    const token = ++state.moreProbeToken;
    const targetHref = location.href;
    const prevFocus = document.activeElement;

    try {
      document.documentElement?.setAttribute(MORE_SYNC_ATTR, '1');
      refs.moreBtn.click();
      restoreFocusIfLost(prevFocus);

      let saveItem = null;
      let menuSeen = false;
      for (let i = 0; i < 10; i++) {
        await sleep(35);
        if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;
        restoreFocusIfLost(prevFocus);
        saveItem = findMenuSaveItem();
        if (saveItem) break;
        if (document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container [role="menu"]')) {
          menuSeen = true;
          if (i >= 3) break;
        }
      }

      if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;

      if (saveItem) {
        const info = inspectSaveElement(saveItem);
        state.probedSaveInfo = info
          ? {
              status: info.status,
              usable: info.usable,
              titleText: info.titleText,
              href: targetHref,
              ts: performance.now()
            }
          : null;
      } else if (menuSeen) {
        state.probedSaveInfo = {
          status: 'none',
          usable: false,
          titleText: '',
          href: targetHref,
          ts: performance.now()
        };
      }
    } finally {
      const hasDialog = Boolean(document.querySelector('.cdk-overlay-container mat-dialog-container, .cdk-overlay-container [role="dialog"]'));
      if (!hasDialog) closeOpenCdkOverlay();
      await sleep(45);
      document.documentElement?.removeAttribute(MORE_SYNC_ATTR);
      restoreFocusIfLost(prevFocus);
      requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.moreProbeRunning = false;
      syncTopbarAndPopover();

      if (state.active && location.href === targetHref && state.probedSaveInfo?.status === 'saving') {
        if (state.moreProbeSavingRetries < 8) {
          state.moreProbeSavingRetries += 1;
          scheduleMoreSaveProbe(650, true);
        }
      } else {
        state.moreProbeSavingRetries = 0;
      }
    }
  }

  async function triggerSaveAction() {
    if (!state.active || isLibraryRoute() || state.moreMenuBusy || state.moreProbeRunning) return;
    findToolbarOrMenuControls();
    const refs = state.nativeRefs;

    if (refs.saveBtn && isElementUsable(refs.saveBtn)) {
      const info = inspectSaveElement(refs.saveBtn);
      if (info && info.status === 'unsaved') {
        refs.saveBtn.click();
        state.probedSaveInfo = {
          status: 'saving',
          usable: false,
          titleText: 'Saving to Google Drive...',
          href: location.href,
          ts: performance.now()
        };
        syncTopbarAndPopover();
        setTimeout(syncTopbarAndPopover, 150);
        setTimeout(() => scheduleMoreSaveProbe(250, true), 450);
      }
      return;
    }

    if (!refs.moreBtn || !isElementUsable(refs.moreBtn)) return;
    state.moreMenuBusy = true;
    const token = ++state.moreProbeToken;
    const targetHref = location.href;
    const prevFocus = document.activeElement;
    let clickedSave = false;

    try {
      document.documentElement?.setAttribute(MORE_SYNC_ATTR, '1');
      refs.moreBtn.click();
      restoreFocusIfLost(prevFocus);

      let saveItem = null;
      for (let i = 0; i < 12; i++) {
        await sleep(35);
        if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;
        restoreFocusIfLost(prevFocus);
        saveItem = findMenuSaveItem();
        if (saveItem) break;
        if (document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container [role="menu"]') && i >= 3) {
          saveItem = findMenuSaveItem();
          if (saveItem) break;
        }
      }

      if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;

      if (saveItem) {
        const info = inspectSaveElement(saveItem);
        if (info && info.status === 'unsaved' && info.usable) {
          saveItem.click();
          clickedSave = true;
          state.moreProbeSavingRetries = 0;
          state.probedSaveInfo = {
            status: 'saving',
            usable: false,
            titleText: 'Saving to Google Drive...',
            href: targetHref,
            ts: performance.now()
          };
          await sleep(70);
        } else if (info) {
          state.probedSaveInfo = {
            status: info.status,
            usable: info.usable,
            titleText: info.titleText,
            href: targetHref,
            ts: performance.now()
          };
        }
      }
    } finally {
      const hasDialog = Boolean(document.querySelector('.cdk-overlay-container mat-dialog-container, .cdk-overlay-container [role="dialog"]'));
      if (!hasDialog) {
        const hasMenu = Boolean(document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel, .cdk-overlay-container [role="menu"]'));
        if (hasMenu) closeOpenCdkOverlay();
      }
      await sleep(45);
      document.documentElement?.removeAttribute(MORE_SYNC_ATTR);
      if (!hasDialog) {
        restoreFocusIfLost(prevFocus);
        requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      }
      state.moreMenuBusy = false;
      syncTopbarAndPopover();
      if (clickedSave && !hasDialog) {
        scheduleMoreSaveProbe(500, true);
      }
    }
  }

  const ui = {
    topbar: null,
    newChatBtn: null,
    libraryBtn: null,
    modelBtn: null,
    settingsBtn: null,
    saveBtn: null,
    shareBtn: null,
    tokenPill: null,
    keepChatBtn: null,
    editLabelsBtn: null,
    acctStrip: null,
    acctButtons: [],
    settingsPopover: null,
    sysPromptTa: null,
    sysClearBtn: null,
    sysSaveDefaultBtn: null,
    sysStatusEl: null,
    thinkingBtn: null,
    groundingToggleBtn: null,
    urlContextToggleBtn: null,
    resetDataBtn: null,
    resetConfirmRow: null,
    resetConfirmYesBtn: null,
    labelEditor: null,
    labelRowsWrap: null
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className ? `${UI_IGNORE_CLASS} ${className}` : UI_IGNORE_CLASS;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeButton(text, onClick, extraClass = '') {
    const btn = el('button', `ais-btn ${extraClass}`.trim(), text);
    btn.type = 'button';
    btn.addEventListener('click', onClick);
    return btn;
  }

  function triggerSpaNav(subPath) {
    const slot = getActiveSlot();
    const prefix = slot === 0 && !ACCOUNT_SLOT_RE.test(location.pathname) ? '' : `/u/${slot}`;
    const fullPath = `${prefix}${subPath}`;
    const nativeLink = [...document.querySelectorAll('ms-navbar a[href], ms-navbar-v2 a[href], mat-sidenav a[href]')].find((a) => {
      const href = a.getAttribute('href') || '';
      return href === fullPath || href.endsWith(subPath);
    });
    if (nativeLink) nativeLink.click();
    else location.assign(fullPath);
  }

  function toggleSettingsPopover(force) {
    state.settingsOpen = typeof force === 'boolean' ? force : !state.settingsOpen;
    if (state.settingsOpen) {
      state.labelEditorOpen = false;
      closeOpenModelPicker();
      ensureRunSettingsMounted();
      syncTopbarAndPopover();
      if (!isNewChatRoute() && state.sysDraftHref !== location.href) {
        readSystemPromptFromNativeSilently();
      }
    }
    setAttrIfChanged(ui.settingsPopover, 'data-open', state.settingsOpen ? '1' : '0');
    setAttrIfChanged(ui.settingsBtn, 'data-active', state.settingsOpen ? '1' : '0');
    setAttrIfChanged(ui.labelEditor, 'data-open', '0');
    setAttrIfChanged(ui.editLabelsBtn, 'data-active', '0');
  }

  function toggleLabelEditor(force) {
    state.labelEditorOpen = typeof force === 'boolean' ? force : !state.labelEditorOpen;
    if (state.labelEditorOpen) {
      state.settingsOpen = false;
      closeOpenModelPicker();
      renderLabelEditorRows();
    }
    setAttrIfChanged(ui.labelEditor, 'data-open', state.labelEditorOpen ? '1' : '0');
    setAttrIfChanged(ui.editLabelsBtn, 'data-active', state.labelEditorOpen ? '1' : '0');
    setAttrIfChanged(ui.settingsPopover, 'data-open', '0');
    setAttrIfChanged(ui.settingsBtn, 'data-active', '0');
  }

  function resetAllScriptData(skipConfirm = false) {
    if (!skipConfirm && !window.confirm('Reset all AI Studio userscript data (saved default System Prompt, cached/custom account names, and preferences)?')) {
      return;
    }
    try {
      if (typeof GM_listValues === 'function') {
        for (const k of GM_listValues()) gmDelete(k);
      } else {
        for (const k of Object.values(STORAGE_KEYS)) gmDelete(k);
      }
    } catch {}
    state.accounts = loadAccountsState();
    state.prefs = loadPrefsState();
    state.defaultSystemPrompt = '';
    state.sessionSystemPrompt = '';
    state.sysDraftHref = '';
    state.accountCaptureDoneForHref = '';
    state.resetConfirmArmed = false;
    if (ui.resetConfirmRow) ui.resetConfirmRow.style.display = 'none';
    if (ui.resetDataBtn) {
      ui.resetDataBtn.setAttribute('data-armed', '0');
      ui.resetDataBtn.textContent = 'Reset Script Data';
    }
    renderAccountStrip();
    renderLabelEditorRows();
    syncTopbarAndPopover();
  }

  function renderAccountStrip() {
    if (!ui.acctStrip) return;
    const activeSlot = getActiveSlot();
    ACCOUNT_SLOTS.forEach((slot, idx) => {
      const btn = ui.acctButtons[idx];
      if (!btn) return;
      const label = getSlotDisplayLabel(slot);
      setTextIfChanged(btn, label);
      const title = `${label} (Slot ${slot}) - click to switch`;
      if (btn.title !== title) btn.title = title;
      setAttrIfChanged(btn, 'data-active', slot === activeSlot ? '1' : '0');
    });
  }

  function renderLabelEditorRows() {
    if (!ui.labelRowsWrap) return;
    while (ui.labelRowsWrap.firstChild) ui.labelRowsWrap.firstChild.remove();
    for (const slot of ACCOUNT_SLOTS) {
      const entry = state.accounts[String(slot)];
      const row = el('div', 'ais-field');
      const lbl = el('div', 'ais-label', `Slot ${slot} ${entry.captured ? `(${entry.captured})` : ''}`);
      const inp = el('input', 'ais-input');
      inp.type = 'text';
      inp.placeholder = stripGmailSuffix(entry.captured) || `Account ${slot + 1}`;
      inp.value = entry.custom || '';
      inp.addEventListener('input', () => {
        state.accounts[String(slot)].custom = inp.value;
        gmSet(STORAGE_KEYS.ACCOUNTS, state.accounts);
        renderAccountStrip();
      });
      row.append(lbl, inp);
      ui.labelRowsWrap.append(row);
    }
  }

  function syncTopbarAndPopover() {
    if (!state.active || !ui.topbar) return;
    findToolbarOrMenuControls();

    if (
      document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' &&
      state.modelRevealOpenedAt > 0 &&
      performance.now() - state.modelRevealOpenedAt > 350 &&
      !hasOpenInlineModelPanel() &&
      !hasOpenModelOverlay()
    ) {
      clearRevealMode();
    }

    const inLibrary = isLibraryRoute();
    const refs = state.nativeRefs;

    setAttrIfChanged(ui.newChatBtn, 'data-active', isNewChatRoute() ? '1' : '0');
    setAttrIfChanged(ui.libraryBtn, 'data-active', inLibrary ? '1' : '0');

    if (ui.modelBtn) {
      if (inLibrary) {
        setDisplayIfChanged(ui.modelBtn, 'none');
      } else {
        setDisplayIfChanged(ui.modelBtn, '');
        const rawModel = extractModelDisplayName(refs.modelBtn);
        const label = rawModel ? `${rawModel.slice(0, 28)}${rawModel.length > 28 ? '...' : ''}` : 'Model';
        setTextIfChanged(ui.modelBtn, label);
        ui.modelBtn.disabled = !refs.modelBtn;
        const modelOpen = (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' && hasOpenInlineModelPanel()) || hasOpenModelOverlay();
        setAttrIfChanged(ui.modelBtn, 'data-active', modelOpen ? '1' : '0');
      }
    }

    if (ui.saveBtn) {
      if (inLibrary) {
        setDisplayIfChanged(ui.saveBtn, 'none');
      } else {
        setDisplayIfChanged(ui.saveBtn, '');
        const saveUi = resolveSaveUiState();
        setTextIfChanged(ui.saveBtn, saveUi.text);
        ui.saveBtn.disabled = saveUi.disabled;
        setAttrIfChanged(ui.saveBtn, 'data-active', saveUi.active ? '1' : '0');
        if (ui.saveBtn.title !== saveUi.title) ui.saveBtn.title = saveUi.title;
      }
    }

    if (ui.shareBtn) {
      if (inLibrary) {
        setDisplayIfChanged(ui.shareBtn, 'none');
      } else {
        setDisplayIfChanged(ui.shareBtn, '');
        ui.shareBtn.disabled = !isElementUsable(refs.shareBtn);
      }
    }

    if (ui.tokenPill) {
      if (inLibrary) {
        setDisplayIfChanged(ui.tokenPill, 'none');
      } else {
        const tokText = refs.tokenEl ? refs.tokenEl.textContent.replace(/\s+/g, ' ').trim() : '';
        setDisplayIfChanged(ui.tokenPill, '');
        setTextIfChanged(ui.tokenPill, tokText || '—');
      }
    }

    if (ui.settingsBtn) {
      setDisplayIfChanged(ui.settingsBtn, inLibrary ? 'none' : '');
    }

    setAttrIfChanged(ui.keepChatBtn, 'data-active', state.prefs.keepChat ? '1' : '0');

    if (state.settingsOpen && !inLibrary) {
      if (ui.sysPromptTa && document.activeElement !== ui.sysPromptTa && !state.sysSyncRunning && !state.sysSyncDebounceTimer) {
        if (state.sysDraftHref === location.href && state.sessionSystemPrompt !== null) {
          if (ui.sysPromptTa.value !== state.sessionSystemPrompt) ui.sysPromptTa.value = state.sessionSystemPrompt;
        } else if (refs.sysPromptTa) {
          if (ui.sysPromptTa.value !== refs.sysPromptTa.value) ui.sysPromptTa.value = refs.sysPromptTa.value;
        } else {
          const fallback = isNewChatRoute() ? state.defaultSystemPrompt : '';
          if (ui.sysPromptTa.value !== fallback) ui.sysPromptTa.value = fallback;
        }
      }
      if (ui.sysStatusEl) {
        setTextIfChanged(
          ui.sysStatusEl,
          state.defaultSystemPrompt
            ? `Default saved (${state.defaultSystemPrompt.length} chars)`
            : 'No saved default'
        );
      }
      if (ui.thinkingBtn) {
        const thinkText = getThinkingDisplayText(refs.thinkingSelect);
        setTextIfChanged(ui.thinkingBtn, thinkText || 'Native Default');
        ui.thinkingBtn.disabled = !refs.thinkingSelect;
      }
      if (ui.groundingToggleBtn) {
        const on = isSwitchChecked(refs.groundingBtn);
        setTextIfChanged(ui.groundingToggleBtn, on === null ? '—' : (on ? 'ON' : 'OFF'));
        setAttrIfChanged(ui.groundingToggleBtn, 'data-active', on ? '1' : '0');
        ui.groundingToggleBtn.disabled = !refs.groundingBtn;
      }
      if (ui.urlContextToggleBtn) {
        const on = isSwitchChecked(refs.urlContextBtn);
        setTextIfChanged(ui.urlContextToggleBtn, on === null ? '—' : (on ? 'ON' : 'OFF'));
        setAttrIfChanged(ui.urlContextToggleBtn, 'data-active', on ? '1' : '0');
        ui.urlContextToggleBtn.disabled = !refs.urlContextBtn;
      }
    }

    renderAccountStrip();
  }

  function buildTopbarAndPopovers() {
    if (!document.body || document.getElementById(UI_IDS.TOPBAR)) return;

    const topbar = el('div');
    topbar.id = UI_IDS.TOPBAR;
    ui.topbar = topbar;

    const leftGroup = el('div', 'ais-group ais-group-left');
    ui.newChatBtn = makeButton('New Chat', () => triggerSpaNav('/prompts/new_chat'));
    ui.libraryBtn = makeButton('Library', () => triggerSpaNav('/library'));
    ui.modelBtn = makeButton('Model', () => {
      if (state.settingsOpen) toggleSettingsPopover(false);
      if (state.labelEditorOpen) toggleLabelEditor(false);
      ensureRunSettingsMounted();
      findToolbarOrMenuControls();
      openNativeControlWithRevealFallback(state.nativeRefs.modelBtn, 'model');
    });
    ui.modelBtn.title = 'Switch model';
    ui.settingsBtn = makeButton('Settings', () => toggleSettingsPopover());
    ui.saveBtn = makeButton('Save', () => { triggerSaveAction(); });
    ui.shareBtn = makeButton('Share', () => {
      findToolbarOrMenuControls();
      state.nativeRefs.shareBtn?.click();
    });
    ui.tokenPill = el('span', 'ais-token-pill', '—');

    leftGroup.append(
      ui.newChatBtn,
      ui.libraryBtn,
      ui.modelBtn,
      ui.settingsBtn,
      ui.saveBtn,
      ui.shareBtn,
      ui.tokenPill
    );

    const rightGroup = el('div', 'ais-group ais-group-right');
    ui.keepChatBtn = makeButton('Keep chat', () => {
      state.prefs.keepChat = !state.prefs.keepChat;
      gmSet(STORAGE_KEYS.PREFS, state.prefs);
      syncTopbarAndPopover();
    });
    ui.keepChatBtn.title = 'When ON, switching accounts keeps the current chat/library path';

    ui.acctStrip = el('div', 'ais-acct-strip');
    ui.acctButtons = ACCOUNT_SLOTS.map((slot) => {
      const btn = makeButton(getSlotDisplayLabel(slot), () => switchToAccountSlot(slot), 'ais-acct-btn');
      ui.acctStrip.append(btn);
      return btn;
    });

    ui.editLabelsBtn = makeButton('Edit', () => toggleLabelEditor());
    ui.editLabelsBtn.title = 'Edit account display labels';

    rightGroup.append(ui.keepChatBtn, ui.acctStrip, ui.editLabelsBtn);
    topbar.append(leftGroup, rightGroup);

    const pop = el('div', 'ais-popover');
    pop.id = UI_IDS.SETTINGS_POPOVER;
    pop.setAttribute('data-open', '0');
    ui.settingsPopover = pop;

    const popTitle = el('div', 'ais-pop-title');
    popTitle.append(el('span', '', 'Chat Settings'), makeButton('Close', () => toggleSettingsPopover(false)));

    const sysField = el('div', 'ais-field');
    const sysHeader = el('div', 'ais-field-row');
    sysHeader.append(el('span', 'ais-label', 'System Prompt'));
    ui.sysStatusEl = el('span', 'ais-muted-note', '');
    sysHeader.append(ui.sysStatusEl);

    ui.sysPromptTa = el('textarea', 'ais-textarea');
    ui.sysPromptTa.placeholder = 'Enter system prompt...';
    ui.sysPromptTa.setAttribute('dir', 'auto');
    ui.sysPromptTa.addEventListener('input', () => {
      state.sessionSystemPrompt = ui.sysPromptTa.value;
      state.sysDraftHref = location.href;
      state.lastUserInputTs = performance.now();
      scheduleDebouncedSystemPromptSync(ui.sysPromptTa.value);
    });

    const sysActions = el('div', 'ais-field-row');
    ui.sysClearBtn = makeButton('Clear', () => {
      clearTimeout(state.sysSyncDebounceTimer);
      state.sysSyncDebounceTimer = null;
      ui.sysPromptTa.value = '';
      state.sessionSystemPrompt = '';
      state.sysDraftHref = location.href;
      syncSystemPromptToNative('').then(() => scheduleMoreSaveProbe(500));
    });
    ui.sysSaveDefaultBtn = makeButton('Save as Default', () => {
      clearTimeout(state.sysSyncDebounceTimer);
      state.sysSyncDebounceTimer = null;
      state.defaultSystemPrompt = ui.sysPromptTa.value;
      state.sessionSystemPrompt = ui.sysPromptTa.value;
      state.sysDraftHref = location.href;
      gmSet(STORAGE_KEYS.DEFAULT_SYS_PROMPT, state.defaultSystemPrompt);
      syncSystemPromptToNative(state.defaultSystemPrompt).then(() => scheduleMoreSaveProbe(500));
      syncTopbarAndPopover();
    });
    const sysLoadDefaultBtn = makeButton('Use Default', () => {
      clearTimeout(state.sysSyncDebounceTimer);
      state.sysSyncDebounceTimer = null;
      ui.sysPromptTa.value = state.defaultSystemPrompt;
      state.sessionSystemPrompt = state.defaultSystemPrompt;
      state.sysDraftHref = location.href;
      syncSystemPromptToNative(state.defaultSystemPrompt).then(() => scheduleMoreSaveProbe(500));
    });
    sysActions.append(ui.sysClearBtn, sysLoadDefaultBtn, ui.sysSaveDefaultBtn);
    sysField.append(sysHeader, ui.sysPromptTa, sysActions);

    const thinkRow = el('div', 'ais-field-row');
    thinkRow.append(el('span', 'ais-label', 'Thinking Level'));
    ui.thinkingBtn = makeButton('Native Default', () => {
      ensureRunSettingsMounted();
      findToolbarOrMenuControls();
      openNativeControlWithRevealFallback(state.nativeRefs.thinkingSelect, 'thinking');
    });
    thinkRow.append(ui.thinkingBtn);

    const groundRow = el('div', 'ais-field-row');
    groundRow.append(el('span', 'ais-label', 'Grounding with Google'));
    ui.groundingToggleBtn = makeButton('OFF', () => {
      ensureRunSettingsMounted();
      findToolbarOrMenuControls();
      state.nativeRefs.groundingBtn?.click();
      setTimeout(syncTopbarAndPopover, 120);
      scheduleMoreSaveProbe(600);
    });
    groundRow.append(ui.groundingToggleBtn);

    const urlRow = el('div', 'ais-field-row');
    urlRow.append(el('span', 'ais-label', 'URL Context'));
    ui.urlContextToggleBtn = makeButton('OFF', () => {
      ensureRunSettingsMounted();
      findToolbarOrMenuControls();
      state.nativeRefs.urlContextBtn?.click();
      setTimeout(syncTopbarAndPopover, 120);
      scheduleMoreSaveProbe(600);
    });
    urlRow.append(ui.urlContextToggleBtn);

    const resetSection = el('div', 'ais-field');
    ui.resetDataBtn = makeButton('Reset Script Data', () => {
      state.resetConfirmArmed = !state.resetConfirmArmed;
      ui.resetDataBtn.setAttribute('data-armed', state.resetConfirmArmed ? '1' : '0');
      ui.resetConfirmRow.style.display = state.resetConfirmArmed ? 'flex' : 'none';
    }, 'ais-btn-danger');

    ui.resetConfirmRow = el('div', 'ais-field-row');
    ui.resetConfirmRow.style.display = 'none';
    ui.resetConfirmYesBtn = makeButton('Confirm Reset', () => resetAllScriptData(true), 'ais-btn-danger');
    const resetCancelBtn = makeButton('Cancel', () => {
      state.resetConfirmArmed = false;
      ui.resetDataBtn.setAttribute('data-armed', '0');
      ui.resetConfirmRow.style.display = 'none';
    });
    ui.resetConfirmRow.append(el('span', 'ais-muted-note', 'Clear all saved data?'), resetCancelBtn, ui.resetConfirmYesBtn);
    resetSection.append(ui.resetDataBtn, ui.resetConfirmRow);

    pop.append(
      popTitle,
      el('div', 'ais-divider'),
      sysField,
      el('div', 'ais-divider'),
      thinkRow,
      groundRow,
      urlRow,
      el('div', 'ais-divider'),
      resetSection
    );

    const labelPop = el('div', 'ais-popover');
    labelPop.id = UI_IDS.LABEL_EDITOR;
    labelPop.setAttribute('data-open', '0');
    ui.labelEditor = labelPop;

    const labelTitle = el('div', 'ais-pop-title');
    labelTitle.append(el('span', '', 'Account Slot Labels (0 - 5)'), makeButton('Done', () => toggleLabelEditor(false)));
    ui.labelRowsWrap = el('div', 'ais-field');
    labelPop.append(labelTitle, el('div', 'ais-divider'), ui.labelRowsWrap);

    document.body.append(topbar, pop, labelPop);
    renderLabelEditorRows();
    syncTopbarAndPopover();
  }

  function destroyCustomUi() {
    for (const id of Object.values(UI_IDS)) {
      document.getElementById(id)?.remove();
    }
    for (const k of Object.keys(ui)) ui[k] = null;
    ui.acctButtons = [];
    state.settingsOpen = false;
    state.labelEditorOpen = false;
  }

  function syncRouteAttribute() {
    const html = document.documentElement;
    if (!html) return;
    setAttrIfChanged(html, ROUTE_ATTR, isLibraryRoute() ? 'library' : 'prompts');
    syncLibraryFlexAncestors();
  }

  function scheduleUiSync() {
    if (!state.active || state.syncScheduled) return;
    state.syncScheduled = true;
    state.syncRafId = requestAnimationFrame(() => {
      state.syncScheduled = false;
      state.syncRafId = null;
      if (!state.active) return;
      syncRouteAttribute();
      buildTopbarAndPopovers();
      detectNativeLeftNavbar();
      detectNativePromptToolbar();
      detectAndHideZeroStateShowcase();
      detectAndHideStrayRightArrow();
      processThinkingBlocks();
      processTurnActionLabels();
      tryCaptureActiveAccountLabel();
      if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model') updateModelAnchorVar();
      syncTopbarAndPopover();
      syncAllTurnEditors();

      const turnCount = document.querySelectorAll('ms-chat-turn').length;
      if (turnCount !== state.lastTurnCount) {
        state.lastTurnCount = turnCount;
        if (!isLibraryRoute()) scheduleMoreSaveProbe(750);
      }

      if (isNewChatRoute() && state.newChatAppliedKey !== `${location.pathname}${location.search}` && !state.newChatTimer) {
        scheduleNewChatDefaults();
      }
    });
  }

  function clearBootMask() {
    clearTimeout(state.bootTimer);
    state.bootTimer = null;
    document.documentElement?.removeAttribute(BOOT_ATTR);
  }

  function clearAllAisAttributes() {
    const html = document.documentElement;
    if (html) {
      html.style.removeProperty('--ais-model-left');
      for (const attr of [...html.attributes]) {
        if (attr.name.startsWith('data-ais-')) html.removeAttribute(attr.name);
      }
    }
    for (const elNode of document.querySelectorAll(
      `[${SCOPE_ATTR}], [${BOOT_ATTR}], [${ROUTE_ATTR}], [${REVEAL_ATTR}], [${SYS_SYNC_ATTR}], [${MORE_SYNC_ATTR}], [${NATIVE_NAV_ATTR}], [${NATIVE_TOOLBAR_ATTR}], [${ZERO_STATE_ATTR}], [${STRAY_ARROW_ATTR}], [${LIBRARY_FLEX_ATTR}]`
    )) {
      elNode.removeAttribute(SCOPE_ATTR);
      elNode.removeAttribute(BOOT_ATTR);
      elNode.removeAttribute(ROUTE_ATTR);
      elNode.removeAttribute(REVEAL_ATTR);
      elNode.removeAttribute(SYS_SYNC_ATTR);
      elNode.removeAttribute(MORE_SYNC_ATTR);
      elNode.removeAttribute(NATIVE_NAV_ATTR);
      elNode.removeAttribute(NATIVE_TOOLBAR_ATTR);
      elNode.removeAttribute(ZERO_STATE_ATTR);
      elNode.removeAttribute(STRAY_ARROW_ATTR);
      elNode.removeAttribute(LIBRARY_FLEX_ATTR);
    }
  }

  function activateScope() {
    if (state.active) return;
    state.active = true;
    syncRouteAttribute();
    document.documentElement?.setAttribute(SCOPE_ATTR, '1');
    document.documentElement?.setAttribute(BOOT_ATTR, '1');
    clearTimeout(state.bootTimer);
    state.bootTimer = setTimeout(clearBootMask, 1200);

    loadVazirmatnFont();
    injectScopedStyles(document);
    if (document.body) {
      buildTopbarAndPopovers();
      scanSubtree(document.body, true);
      scheduleUiSync();
      scheduleNewChatDefaults();
      if (!isLibraryRoute()) scheduleMoreSaveProbe(800);
      clearBootMask();
    }
  }

  function deactivateScope() {
    if (!state.active) return;
    closeOpenModelPicker();
    if (state.sysDrawerTa) closeNativeSystemInstructionsDrawer(state.sysDrawerTa);
    closeOpenCdkOverlay();
    if (state.runSettingsOpenedByScript) {
      const closeRunBtn = document.querySelector('ms-run-settings button[aria-label="Close run settings panel"], ms-run-settings button[aria-label*="close run settings" i]');
      if (closeRunBtn && isElementUsable(closeRunBtn)) closeRunBtn.click();
    }

    state.active = false;
    state.sysSyncToken += 1;
    state.moreProbeToken += 1;
    clearBootMask();
    clearRevealMode();
    clearTimeout(state.newChatTimer);
    state.newChatTimer = null;
    clearTimeout(state.moreProbeTimer);
    state.moreProbeTimer = null;
    state.moreMenuBusy = false;
    state.moreProbeRunning = false;
    state.moreProbeSavingRetries = 0;
    state.probedSaveInfo = null;
    state.lastSavingSawActive = false;
    state.lastTurnCount = 0;
    clearTimeout(state.sysSyncDebounceTimer);
    state.sysSyncDebounceTimer = null;
    state.sysSyncPending = null;
    state.sysSyncRunning = false;
    state.sysDrawerTa = null;
    state.sessionSystemPrompt = null;
    state.sysDraftHref = '';
    state.runSettingsOpenedByScript = false;
    clearTimeout(heightResetTimer);
    heightResetTimer = null;
    if (state.syncRafId !== null) cancelAnimationFrame(state.syncRafId);
    state.syncRafId = null;
    state.syncScheduled = false;
    state.newChatAppliedKey = '';
    state.accountCaptureDoneForHref = '';

    clearAllAisAttributes();
    destroyCustomUi();
    restoreTurnActionLabels();
    restoreThinkingBlocks();
    revertAllTurnEditors();
    restorePromptHeights();
    revertAllBidiAndFonts();

    for (const k of Object.keys(state.nativeRefs)) {
      state.nativeRefs[k] = null;
    }
  }

  function handleRouteChange() {
    state.lastHref = location.href;
    closeOpenModelPicker();
    if (state.sysDrawerTa) closeNativeSystemInstructionsDrawer(state.sysDrawerTa);
    closeOpenCdkOverlay();
    clearTimeout(state.sysSyncDebounceTimer);
    state.sysSyncDebounceTimer = null;
    clearTimeout(state.moreProbeTimer);
    state.moreProbeTimer = null;
    state.sysSyncToken += 1;
    state.moreProbeToken += 1;
    state.moreProbeSavingRetries = 0;
    state.probedSaveInfo = null;
    state.lastSavingSawActive = false;
    state.lastTurnCount = 0;
    state.sysSyncPending = null;
    state.sysDrawerTa = null;
    state.sessionSystemPrompt = null;
    state.sysDraftHref = '';
    state.newChatAppliedKey = '';
    if (state.settingsOpen) toggleSettingsPopover(false);
    if (state.labelEditorOpen) toggleLabelEditor(false);

    const shouldBeActive = isScopedRoute(location.pathname);
    if (shouldBeActive) {
      if (!state.active) activateScope();
      syncRouteAttribute();
      state.accountCaptureDoneForHref = '';
      if (isNewChatRoute(location.pathname)) scheduleNewChatDefaults();
      scheduleUiSync();
      if (!isLibraryRoute()) scheduleMoreSaveProbe(800);
    } else {
      deactivateScope();
    }
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    if (state.active) injectScopedStyles(root);

    const queueAndSettle = (elNode) => {
      if (!state.active || !isActiveElement(elNode)) return;
      queueWithAncestors(elNode);
      scheduleSettleScan(false, elNode.closest(CHAT_CONTENT_SELECTOR) || elNode);
    };

    const observer = new MutationObserver((mutations) => {
      if (location.href !== state.lastHref) handleRouteChange();
      if (!state.active) return;

      let needUiSync = false;
      let overlayMutated = false;
      for (const m of mutations) {
        if (isOurUi(m.target)) continue;
        if (m.target?.nodeType === 1 && m.target.closest('.cdk-overlay-container')) {
          overlayMutated = true;
        }
        if (m.type === 'characterData') {
          queueAndSettle(m.target.parentElement);
        } else if (m.type === 'attributes') {
          if (isActiveElement(m.target)) {
            dirtyElements.add(m.target);
            if (m.attributeName === 'contenteditable') scheduleSettleScan(false, m.target);
          }
          needUiSync = true;
        } else if (m.type === 'childList') {
          needUiSync = true;
          queueAndSettle(m.target);
          for (const added of m.addedNodes) {
            if (added.nodeType === 1 && (added.matches('.cdk-overlay-container, .cdk-overlay-pane, [role="menu"]') || added.querySelector?.('[role="menuitem"], .mat-mdc-menu-item'))) {
              overlayMutated = true;
            }
            if (isActiveElement(added)) {
              scanSubtree(added, false);
              scheduleSettleScan(false, added);
            }
          }
        }
      }
      if (overlayMutated) processTurnActionLabels();
      if (dirtyElements.size) scheduleFlush();
      if (needUiSync) scheduleUiSync();
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['dir', 'contenteditable', 'aria-expanded', 'aria-checked', 'aria-disabled', 'disabled', 'class']
    });
    if (root instanceof ShadowRoot && state.active) scanSubtree(root, true);
  }

  function installEventListeners() {
    const isPromptTextarea = (elNode) => elNode?.tagName === 'TEXTAREA' && elNode.closest(PROMPT_COMPOSER_SELECTOR);

    window.addEventListener('popstate', handleRouteChange, true);
    window.addEventListener('hashchange', handleRouteChange, true);
    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
      window.navigation.addEventListener('navigatesuccess', handleRouteChange);
    }
    setInterval(() => {
      if (location.href !== state.lastHref) handleRouteChange();
    }, 450);

    document.addEventListener('click', (e) => {
      if (!state.active || e.target?.nodeType !== 1) return;
      if (state.moreProbeRunning || state.moreMenuBusy || state.sysSyncRunning) return;

      const thoughtBlock = e.target.closest('model-thoughts, ms-thought-chunk, ms-agent-activity-steps');
      if (thoughtBlock && e.isTrusted) state.userExpandedThoughts.add(thoughtBlock);

      if (
        document.documentElement?.hasAttribute(REVEAL_ATTR) &&
        !e.target.closest('ms-sliding-right-panel, ms-model-carousel, ms-model-selector, ms-model-selector-v3, ms-model-selector-two-column, ms-thinking-level-setting, ms-thinking-budget-setting, .cdk-overlay-container') &&
        !ui.modelBtn?.contains(e.target) &&
        !ui.thinkingBtn?.contains(e.target)
      ) {
        if (document.documentElement.getAttribute(REVEAL_ATTR) === 'model') closeOpenModelPicker();
        else clearRevealMode();
      }

      if (
        document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' &&
        e.target.closest('ms-model-carousel-row button.content-button, [data-test-model-alias-line-item-detail], ms-sliding-right-panel button.back-button, ms-sliding-right-panel button[aria-label*="back" i]')
      ) {
        setTimeout(() => {
          clearRevealMode();
          syncTopbarAndPopover();
          scheduleMoreSaveProbe(500);
        }, 140);
      }

      if (state.settingsOpen && !e.target.closest(`#${UI_IDS.SETTINGS_POPOVER}`) && !ui.settingsBtn?.contains(e.target)) {
        toggleSettingsPopover(false);
      }
      if (state.labelEditorOpen && !e.target.closest(`#${UI_IDS.LABEL_EDITOR}`) && !ui.editLabelsBtn?.contains(e.target)) {
        toggleLabelEditor(false);
      }

      if (e.target.closest('ms-prompt-box button, ms-prompt-input-wrapper button, ms-run-button button')) {
        schedulePromptHeightReset();
        scheduleMoreSaveProbe(900);
      }
      if (e.target.closest('ms-chat-turn')) {
        requestAnimationFrame(syncAllTurnEditors);
        if (e.target.closest('.actions.hover-or-edit button, ms-chat-turn-options button')) {
          scheduleMoreSaveProbe(700);
        }
      }
      setTimeout(scheduleUiSync, 80);
    }, true);

    document.addEventListener('focusin', (e) => {
      if (state.active && isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target);
    }, true);

    document.addEventListener('change', (e) => {
      if (state.active && e.target?.tagName === 'SELECT') processElement(e.target, false);
    }, true);

    document.addEventListener('input', (e) => {
      if (!state.active) return;
      state.lastUserInputTs = performance.now();
      let target = e.target;
      if (target?.nodeType !== 1) return;
      if (target.isContentEditable) {
        while (target.parentElement?.isContentEditable) target = target.parentElement;
        processElement(target, false);
        scheduleMoreSaveProbe(950);
      } else if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
        if (!target.closest(`.${UI_IGNORE_CLASS}`)) processElement(target, false);
        if (target.value === '' && isPromptTextarea(target)) schedulePromptHeightReset();
        else if (isTurnEditorTextarea(target)) {
          syncTurnEditorTextarea(target);
          scheduleMoreSaveProbe(950);
        } else if (isPromptTextarea(target)) {
          scheduleMoreSaveProbe(950);
        }
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!state.active) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        state.lastUserInputTs = performance.now();
      }
      if (e.key === 'Escape') {
        if (document.documentElement?.hasAttribute(REVEAL_ATTR) || hasOpenModelOverlay() || hasOpenInlineModelPanel()) {
          closeOpenModelPicker();
        }
        if (state.settingsOpen) toggleSettingsPopover(false);
        if (state.labelEditorOpen) toggleLabelEditor(false);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && isPromptTextarea(e.target)) {
        schedulePromptHeightReset();
        scheduleMoreSaveProbe(1000);
      }
    }, true);

    window.addEventListener('resize', () => {
      if (state.active) {
        updateModelAnchorVar();
        requestAnimationFrame(syncAllTurnEditors);
      }
    }, { passive: true });
  }

  function init() {
    if (!document.documentElement) return;
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('Reset AI Studio UI Data', () => resetAllScriptData(false));
    }

    observeRoot(document);
    installEventListeners();

    if (isScopedRoute(location.pathname)) {
      activateScope();
    }

    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => {
        if (state.active) {
          buildTopbarAndPopovers();
          scanSubtree(document.body, true);
          scheduleUiSync();
          scheduleNewChatDefaults();
          if (!isLibraryRoute()) scheduleMoreSaveProbe(800);
          clearBootMask();
        }
      }, { once: true });
    }
  }

  if (document.documentElement) init();
  else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
