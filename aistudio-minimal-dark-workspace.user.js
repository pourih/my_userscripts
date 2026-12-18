// ==UserScript==
// @name         Google AI Studio Minimal Dark Workspace & Persian BiDi
// @namespace    aistudio-minimal-dark-workspace
// @version      2.0.1
// @description  Minimal dark workspace for Google AI Studio prompts and library with a grouped single-row top bar, dynamic multi-account dropdown, per-model thinking and tool defaults, native Share compatibility, and lazy-loaded Persian RTL/Vazirmatn support.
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
  const STYLE_IDS = { THEME: 'ais-min-theme-style', BIDI: 'ais-min-bidi-style', FONT: 'ais-min-font-style' };
  const UI_IDS = { TOPBAR: 'ais-topbar', SETTINGS_POPOVER: 'ais-settings-popover', ACCOUNT_POPOVER: 'ais-account-popover' };

  const SCOPE_ATTR = 'data-ais-active', BOOT_ATTR = 'data-ais-booting', ROUTE_ATTR = 'data-ais-route';
  const REVEAL_ATTR = 'data-ais-reveal', SYS_SYNC_ATTR = 'data-ais-syncing-sys', MORE_SYNC_ATTR = 'data-ais-probing-more';
  const THINKING_SYNC_ATTR = 'data-ais-probing-thinking', ACCT_SYNC_ATTR = 'data-ais-probing-acct';
  const NATIVE_NAV_ATTR = 'data-ais-native-navbar', NATIVE_TOOLBAR_ATTR = 'data-ais-native-toolbar';
  const ZERO_STATE_ATTR = 'data-ais-zero-state', STRAY_ARROW_ATTR = 'data-ais-stray-arrow';
  const LIBRARY_FLEX_ATTR = 'data-ais-library-flex', RATE_LIMIT_ATTR = 'data-ais-rate-limit';
  const RATE_LIMIT_CTA_ATTR = 'data-ais-rate-limit-cta', UI_IGNORE_CLASS = 'ais-ui-ignore';

  const wordSet = (s) => new Set(s.split(' '));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const stripGmailSuffix = (s) => (typeof s === 'string' ? s.replace(/@gmail\.com$/i, '').trim() : '');

  const SCOPED_ROUTE_RE = /^\/(?:u\/\d+\/)?(?:prompts(?:\/.*)?|library(?:\/.*)?)$/i;
  const NEW_CHAT_ROUTE_RE = /^\/(?:u\/\d+\/)?prompts\/new_chat(?:\/.*)?$/i;
  const LIBRARY_ROUTE_RE = /^\/(?:u\/\d+\/)?library(?:\/.*)?$/i;
  const ACCOUNT_SLOT_RE = /^\/u\/(\d+)(?:\/|$)/;
  const SLOT_KEY_RE = /^\d+$/;
  const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  const isScopedRoute = (p = location.pathname) => SCOPED_ROUTE_RE.test(p);
  const isNewChatRoute = (p = location.pathname) => NEW_CHAT_ROUTE_RE.test(p);
  const isLibraryRoute = (p = location.pathname) => LIBRARY_ROUTE_RE.test(p);
  const getActiveSlot = (p = location.pathname) => {
    const m = ACCOUNT_SLOT_RE.exec(p);
    const n = m ? Number(m[1]) : 0;
    return Number.isInteger(n) && n >= 0 ? n : 0;
  };
  const stripSlotPrefix = (p = location.pathname) => p.replace(/^\/u\/\d+(?=\/|$)/, '') || '/';

  const gmGet = (k, fb) => { try { return typeof GM_getValue === 'function' ? GM_getValue(k, fb) : fb; } catch { return fb; } };
  const gmSet = (k, v) => { try { if (typeof GM_setValue === 'function') GM_setValue(k, v); } catch {} };
  const gmDelete = (k) => { try { if (typeof GM_deleteValue === 'function') GM_deleteValue(k); } catch {} };

  function loadAccountsState() {
    const raw = gmGet(STORAGE_KEYS.ACCOUNTS, null), out = {};
    if (raw && typeof raw === 'object') {
      for (const key of Object.keys(raw)) {
        if (!SLOT_KEY_RE.test(key)) continue;
        const e = raw[key];
        const captured = typeof e?.captured === 'string' ? e.captured.trim() : '';
        const custom = typeof e?.custom === 'string' ? e.custom.trim() : '';
        if (captured || custom) out[key] = { captured, custom };
      }
    }
    return out;
  }

  function loadPrefsState() {
    const raw = gmGet(STORAGE_KEYS.PREFS, null);
    const o = raw && typeof raw === 'object' ? raw : {};
    const thinkingByModel = {};
    if (o.thinkingByModel && typeof o.thinkingByModel === 'object') {
      for (const [k, v] of Object.entries(o.thinkingByModel)) {
        if (typeof k === 'string' && k.trim() && typeof v === 'string' && v.trim()) {
          thinkingByModel[k.trim().toLowerCase()] = v.trim();
        }
      }
    }
    return {
      keepChat: Boolean(o.keepChat),
      groundingDefault: typeof o.groundingDefault === 'boolean' ? o.groundingDefault : null,
      urlContextDefault: typeof o.urlContextDefault === 'boolean' ? o.urlContextDefault : null,
      thinkingByModel
    };
  }

  const saveAccountsState = () => gmSet(STORAGE_KEYS.ACCOUNTS, state.accounts);
  const savePrefsState = () => gmSet(STORAGE_KEYS.PREFS, state.prefs);

  function getSortedAccountSlots() {
    const keys = new Set(Object.keys(state.accounts).filter((k) => SLOT_KEY_RE.test(k)));
    if (!state.signingOut) keys.add(String(getActiveSlot()));
    return [...keys].map(Number).sort((a, b) => a - b);
  }

  function ensureActiveSlotRegistered() {
    if (!state.active || state.signingOut) return;
    const key = String(getActiveSlot());
    if (!state.accounts[key]) state.accounts[key] = { captured: '', custom: '' };
  }

  const state = {
    active: false, bootTimer: null, lastHref: location.href,
    accounts: loadAccountsState(), prefs: loadPrefsState(),
    defaultSystemPrompt: String(gmGet(STORAGE_KEYS.DEFAULT_SYS_PROMPT, '') || ''),
    sessionSystemPrompt: null, sysDraftHref: '', sysSyncRunning: false, sysSyncPending: null,
    sysSyncDebounceTimer: null, sysSyncToken: 0, sysDrawerTa: null,
    settingsOpen: false, accountOpen: false, accountManageMode: false,
    signOutConfirmArmed: false, signingOut: false, signOutTimer: null, resetConfirmArmed: false,
    newChatToken: 0, newChatToolsAppliedKey: '', newChatSysAppliedKey: '',
    newChatAppliedModels: new Set(), newChatTimer: null, lastNewChatModelId: '',
    lastRunSettingsClickTs: 0, runSettingsOpenedByScript: false,
    revealTimer: null, modelRevealOpenedAt: 0, accountRevealOpenedAt: 0,
    nativeNavInertEl: null, nativeNavHadInert: false,
    thinkingSyncRunning: false, thinkingSyncToken: 0, thinkingProbePending: false,
    thinkingProbeFailedFor: '', thinkingProbeRetries: 0, thinkingOptionsModelId: '',
    thinkingOptions: [], thinkingNote: '',
    moreMenuBusy: false, moreProbeRunning: false, moreProbeTimer: null, moreProbeToken: 0,
    moreProbeSavingRetries: 0, lastMoreProbeTs: 0, lastUserInputTs: 0,
    lastTurnCount: 0, lastSavingSawActive: false, probedSaveInfo: null,
    accountCaptureDoneForHref: '', syncScheduled: false, syncRafId: null,
    userExpandedThoughts: new WeakSet(), autoCollapsedThoughts: new Set(),
    modifiedCopyBtns: new Map(), hiddenActionBtns: new Map(), origPromptStyles: new Map(),
    nativeRefs: {
      navbarEl: null, toolbarEl: null, modelBtn: null, saveBtn: null, savingIndicator: null,
      shareBtn: null, moreBtn: null, tokenEl: null, sysPromptTa: null, groundingBtn: null,
      urlContextBtn: null, thinkingSelect: null, thinkingBudgetEl: null
    }
  };

  const THEME_CSS = `
    html[${BOOT_ATTR}="1"] body { opacity: 0 !important; }
    html[${SCOPE_ATTR}="1"] {
      color-scheme: dark !important;
      --ais-bg: #0f1012; --ais-surface: #16181d; --ais-surface-2: #1d2027; --ais-hover: #252932;
      --ais-border: #2a2e38; --ais-border-strong: #393f4d; --ais-text: #e6e8ec; --ais-muted: #969da9;
      --ais-accent: #82aaff; --ais-accent-bg: rgba(130,170,255,0.14);
      --ais-danger: #f7768e; --ais-danger-bg: rgba(247,118,142,0.14);
      background: var(--ais-bg) !important; height: 100dvh !important; overflow: hidden !important;
    }
    html[${SCOPE_ATTR}="1"] body, html[${SCOPE_ATTR}="1"] body *, html[${SCOPE_ATTR}="1"] body *::before, html[${SCOPE_ATTR}="1"] body *::after {
      animation-duration: 0.001ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important; transition-delay: 0s !important;
      backdrop-filter: none !important; -webkit-backdrop-filter: none !important; box-shadow: none !important; scroll-behavior: auto !important;
    }
    html[${SCOPE_ATTR}="1"] body {
      background: var(--ais-bg) !important; color: var(--ais-text) !important;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      height: 100dvh !important; margin: 0 !important; overflow: hidden !important;
      display: flex !important; flex-direction: column !important; padding-top: 44px !important; box-sizing: border-box !important;
    }
    html[${SCOPE_ATTR}="1"] :is(
      ms-navbar, ms-navbar-v2, ms-left-nav, ms-navigation-drawer, [${NATIVE_NAV_ATTR}="1"],
      ms-header-root, ms-header:not(ms-playground-toolbar ms-header, ms-toolbar ms-header),
      ms-global-banner, .offline-banner-wrapper, .sidebar-overlay, button.skip-content,
      mat-sidenav, .mat-drawer, .mat-drawer-backdrop, ms-incognito-mode-indicator, ms-temporary-chat,
      ms-compare-button, button[data-test-compare], ms-hallucinations-disclaimer, ms-drive-permission-nudge,
      ms-prompt-carousel, ms-model-showcase, ms-zero-state-showcase, ms-zero-state, ms-starter-prompts,
      ms-code-assist-suggestion-cards, ms-app-gallery-promo, ms-gallery-showcase-with-promos, ms-landing-page,
      [${ZERO_STATE_ATTR}="1"], ms-promo-banner, ms-api-key-banner, ms-paid-api-key, ms-paid-api-key-callout,
      ms-paid-api-key-button, ms-get-code-button, ms-history-drawer, ms-chat-bottom-overlay, ms-frozen-lake-overlay,
      ms-scroll-to-bottom, button[aria-label*="scroll to bottom" i], button[aria-label*="jump to bottom" i],
      .scroll-to-bottom-button, [data-test-id*="scroll-to-bottom" i], [class*="scroll-to-bottom" i],
      [class*="scroll-bottom" i], [class*="jump-to-bottom" i], [${STRAY_ARROW_ATTR}="1"],
      ms-playground-toolbar button[aria-label="Make this an app"], ms-header button[aria-label="Make this an app"],
      ms-header button[mattooltip="Make this an app"], .upgrade-card-wrapper,
      .mat-ripple-element, .mdc-button__ripple, .mdc-icon-button__ripple, router-outlet
    ) { display: none !important; }
    html[${SCOPE_ATTR}="1"] :is(
      app-root, ms-app, .banner-and-app-container, .makersuite-layout, .layout-wrapper[role="main"], .layout-main,
      .router-outlet-wrapper, .router-outlet-wrapper > :not(router-outlet), ms-prompt-renderer, ms-prompt-switcher,
      ms-chunk-editor, section.chunk-editor-main
    ) {
      display: flex !important; flex-direction: column !important; flex: 1 1 0% !important; height: auto !important;
      min-height: 0 !important; min-width: 0 !important; width: 100% !important; max-width: 100% !important;
      margin: 0 !important; padding-left: 0 !important; margin-inline-start: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] section.chunk-editor-main { justify-content: flex-start !important; overflow: hidden !important; }
    html[${SCOPE_ATTR}="1"] :is(mat-sidenav-content, .mat-drawer-content, .mat-sidenav-content) {
      margin-left: 0 !important; margin-inline-start: 0 !important; padding-left: 0 !important;
      width: 100% !important; max-width: 100% !important; min-height: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] :is(ms-toolbar, ms-playground-toolbar, ms-prompt-toolbar, ms-prompt-header, [${NATIVE_TOOLBAR_ATTR}="1"]) {
      visibility: hidden !important; height: 0 !important; min-height: 0 !important; max-height: 0 !important;
      overflow: hidden !important; pointer-events: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; flex-shrink: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] :is(ms-right-side-panel, ms-run-settings, ms-prompt-run-settings) {
      position: fixed !important; top: 52px !important; right: 12px !important; left: auto !important; width: 340px !important;
      max-height: 78dvh !important; visibility: hidden !important; opacity: 0 !important; pointer-events: none !important;
      z-index: 5 !important; overflow-y: auto !important; transform: none !important;
    }
    html[${SCOPE_ATTR}="1"][${SYS_SYNC_ATTR}="1"] :is(.cdk-overlay-container, ms-right-side-panel, ms-run-settings, ms-prompt-run-settings, ms-system-instructions, ms-system-instructions-panel, ms-sliding-right-panel) {
      visibility: hidden !important; pointer-events: none !important; opacity: 0 !important;
    }
    html[${SCOPE_ATTR}="1"]:is([${MORE_SYNC_ATTR}="1"], [${THINKING_SYNC_ATTR}="1"], [${ACCT_SYNC_ATTR}="1"]) :is(.cdk-overlay-container, .cdk-overlay-backdrop, .cdk-overlay-pane) {
      visibility: hidden !important; pointer-events: none !important; opacity: 0 !important;
    }
    html[${SCOPE_ATTR}="1"][${THINKING_SYNC_ATTR}="1"] ms-right-side-panel :is(ms-thinking-level-setting, ms-thinking-budget-setting) { pointer-events: auto !important; }
    html[${SCOPE_ATTR}="1"]:is([${THINKING_SYNC_ATTR}="1"], [${REVEAL_ATTR}="thinking"]) .cdk-overlay-pane:has(mat-tooltip-component, .mat-mdc-tooltip, .mdc-tooltip) { display: none !important; }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}] :is(ms-right-side-panel, ms-run-settings, ms-prompt-run-settings) {
      opacity: 1 !important; visibility: hidden !important; pointer-events: none !important; z-index: 2147483002 !important; overflow: visible !important;
    }
    html[${SCOPE_ATTR}="1"]:is([${REVEAL_ATTR}="model"], [${REVEAL_ATTR}="thinking"]) :is(
      ms-right-side-panel, ms-right-side-panel > .content-container, ms-run-settings,
      ms-run-settings .settings-items-wrapper, ms-run-settings .scrollable-area, ms-prompt-run-settings-switcher,
      ms-prompt-run-settings, .selector-container, .settings-model-selector, .item-input-form-field, ms-model-selector
    ) { transform: none !important; filter: none !important; contain: none !important; clip-path: none !important; overflow: visible !important; opacity: 1 !important; }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="model"] ms-right-side-panel :is(
      ms-model-selector > ms-sliding-right-panel:has(> *), ms-model-selector-v3 > ms-sliding-right-panel:has(> *),
      ms-model-selector-two-column > ms-sliding-right-panel:has(> *),
      ms-sliding-right-panel:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid),
      ms-model-carousel, ms-model-selector-v3, ms-model-selector-two-column
    ) {
      position: fixed !important; top: 48px !important; left: var(--ais-model-left, 12px) !important; right: auto !important; bottom: auto !important;
      width: 380px !important; max-width: calc(100vw - 24px) !important; height: auto !important; max-height: 75dvh !important;
      overflow-y: auto !important; visibility: visible !important; opacity: 1 !important; pointer-events: auto !important;
      background: var(--ais-surface) !important; border: 1px solid var(--ais-border-strong) !important; border-radius: 10px !important;
      padding: 10px !important; box-sizing: border-box !important; z-index: 2147483002 !important; transform: none !important;
    }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="model"] ms-right-side-panel ms-sliding-right-panel :is(ms-model-carousel, ms-model-selector-v3, ms-model-selector-two-column) {
      position: static !important; width: 100% !important; max-height: none !important; border: 0 !important; padding: 0 !important;
      background: transparent !important; visibility: visible !important; opacity: 1 !important;
    }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="thinking"] ms-right-side-panel :is(ms-thinking-level-setting, ms-thinking-budget-setting) {
      position: fixed !important; top: var(--ais-thinking-top, 180px) !important; left: var(--ais-thinking-left, 360px) !important;
      right: auto !important; bottom: auto !important; width: 280px !important; max-width: calc(100vw - 24px) !important;
      max-height: 70dvh !important; overflow-y: auto !important; visibility: visible !important; opacity: 1 !important;
      pointer-events: auto !important; background: var(--ais-surface) !important; border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important; padding: 12px !important; box-sizing: border-box !important; z-index: 2147483003 !important; transform: none !important;
    }
    html[${SCOPE_ATTR}="1"]:is([${REVEAL_ATTR}="account"], [${ACCT_SYNC_ATTR}="1"]) :is(ms-navbar-v2, ms-navbar, [${NATIVE_NAV_ATTR}="1"]) {
      display: block !important; position: fixed !important; top: 0 !important; right: 0 !important; left: auto !important;
      width: 0 !important; height: 0 !important; overflow: visible !important; visibility: hidden !important; pointer-events: none !important; z-index: 2147483002 !important;
    }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="account"] .cdk-overlay-pane:has(.ms-account-switcher-panel) {
      position: fixed !important; top: 48px !important; right: 12px !important; left: auto !important; bottom: auto !important;
      margin: 0 !important; transform: none !important; z-index: 2147483003 !important;
    }
    html[${SCOPE_ATTR}="1"][${REVEAL_ATTR}="account"] .ms-account-switcher-panel {
      background: var(--ais-surface) !important; color: var(--ais-text) !important; border: 1px solid var(--ais-border-strong) !important;
      border-radius: 12px !important; opacity: 1 !important; visibility: visible !important; pointer-events: auto !important;
    }
    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(.mat-mdc-select-panel, .mat-mdc-menu-panel) { z-index: 2147483004 !important; }
    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid) {
      position: fixed !important; top: 48px !important; left: var(--ais-model-left, 12px) !important; right: auto !important; bottom: auto !important;
      width: 380px !important; max-width: calc(100vw - 24px) !important; max-height: 75dvh !important; margin: 0 !important; transform: none !important; z-index: 2147483002 !important;
    }
    html[${SCOPE_ATTR}="1"] .cdk-overlay-pane:has(ms-model-carousel, ms-model-carousel-row, ms-model-selector-two-column, ms-model-category-grid) > * {
      width: 100% !important; max-width: 100% !important; max-height: 75dvh !important; overflow-y: auto !important;
      background: var(--ais-surface) !important; border: 1px solid var(--ais-border-strong) !important; border-radius: 10px !important; box-sizing: border-box !important;
    }
    html[${SCOPE_ATTR}="1"] :is(
      div[data-test-id="temperatureSliderContainer"], ms-safety-settings, .settings-item.safety-settings,
      ms-function-calling, ms-structured-output, ms-code-execution, [data-test-id="codeExecutionTooltip"],
      ms-google-maps-grounding, [data-test-id="mapsAsAToolTooltip"], .advanced-settings
    ) { display: none !important; }
    html[${SCOPE_ATTR}="1"] :is(
      app-root, ms-app, ms-app > div, .banner-and-app-container, .makersuite-layout, .layout-wrapper[role="main"],
      .layout-main, .router-outlet-wrapper, [${LIBRARY_FLEX_ATTR}="1"], ms-prompt-switcher, ms-prompt-renderer,
      ms-chunk-editor, section.chunk-editor-main, .chat-container, .chat-view-container, ms-chat-session, ms-autoscroll-container
    ) { background: var(--ais-bg) !important; mask-image: none !important; -webkit-mask-image: none !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-chat-session, ms-autoscroll-container, ms-prompt-switcher, ms-chat-session footer, section.chunk-editor-main > footer)::before,
    html[${SCOPE_ATTR}="1"] :is(ms-chat-session, ms-autoscroll-container, ms-prompt-switcher, ms-chat-session footer, section.chunk-editor-main > footer)::after {
      background: transparent !important; mask-image: none !important; -webkit-mask-image: none !important;
    }
    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > .chat-container,
    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > .chat-container > .chat-view-container,
    html[${SCOPE_ATTR}="1"] ms-chat-session {
      display: flex !important; flex-direction: column !important; flex: 1 1 0% !important; height: auto !important;
      min-height: 0 !important; width: 100% !important; max-width: 100% !important; margin: 0 !important; overflow: hidden !important; padding-block: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] ms-autoscroll-container {
      display: block !important; flex: 1 1 0% !important; height: auto !important; min-height: 0 !important;
      overflow-y: auto !important; overflow-x: hidden !important; overscroll-behavior: contain !important; width: 100% !important; max-width: 100% !important; margin: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] ms-autoscroll-container > div { width: 100% !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-session:has(ms-chat-turn) .chat-session-content { padding-bottom: 24px !important; }
    html[${SCOPE_ATTR}="1"] section.chunk-editor-main > footer, html[${SCOPE_ATTR}="1"] ms-chat-session footer {
      position: relative !important; flex: 0 0 auto !important; margin-top: auto !important; padding: 8px 20px 14px !important;
      background: var(--ais-bg) !important; width: 100% !important; box-sizing: border-box !important; overflow: visible !important; z-index: 3 !important;
    }
    html[${SCOPE_ATTR}="1"] :is(.chat-session-content, ms-prompt-box, .prompt-box-container) { max-width: 780px !important; width: 100% !important; margin-inline: auto !important; box-sizing: border-box !important; }
    html[${SCOPE_ATTR}="1"] .chat-session-content { padding: 14px 20px 10px !important; }
    html[${SCOPE_ATTR}="1"] ms-prompt-box { display: block !important; background: transparent !important; margin: 0 auto !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-prompt-input-wrapper, ms-prompt-box > div.prompt-box-container, ms-prompt-box > div:not(.dragging-overlay)) {
      background: var(--ais-surface) !important; border: 1px solid var(--ais-border) !important; border-radius: 12px !important; margin: 0 !important;
    }
    html[${SCOPE_ATTR}="1"] ms-prompt-box > div.prompt-box-container::after { display: none !important; }
    html[${SCOPE_ATTR}="1"] ms-prompt-box textarea { color: var(--ais-text) !important; background: transparent !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-items-scrollbar, ms-prompt-scrollbar) { opacity: 0.45 !important; right: 6px !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-items-scrollbar, ms-prompt-scrollbar):hover { opacity: 0.85 !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn {
      content-visibility: auto; contain-intrinsic-size: auto 420px; overflow-clip-margin: 40px; contain: layout style;
      background: transparent !important; border: 1px solid transparent !important; border-radius: 10px !important;
      margin-bottom: 12px !important; padding: 12px 16px !important; position: relative !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn:is([data-turn-role="User"], :has([data-turn-role="User"])) { background: var(--ais-surface) !important; border-color: var(--ais-border) !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn .turn-footer, html[${SCOPE_ATTR}="1"] ms-chat-turn .turn-footer > * { background: transparent !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn .turn-footer:not(:has(button)) { display: none !important; padding: 0 !important; min-height: 0 !important; height: 0 !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn .chat-turn-container:is(:hover, :focus-within) .turn-footer { display: flex !important; height: auto !important; padding: 4px 0 !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn.thought-activity-host .chat-turn-container { padding-bottom: 4px !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(.actions.hover-or-edit, ms-chat-turn-options) { opacity: 0 !important; pointer-events: none !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn:is(:hover, :focus-within) :is(.actions.hover-or-edit, ms-chat-turn-options),
    html[${SCOPE_ATTR}="1"] ms-chat-turn .chat-turn-container.edit :is(.actions.hover-or-edit, ms-chat-turn-options),
    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(.actions.hover-or-edit, ms-chat-turn-options):has([aria-expanded="true"]) { opacity: 1 !important; pointer-events: auto !important; }
    html[${SCOPE_ATTR}="1"] :is(model-thoughts, ms-thought-chunk, ms-agent-activity-steps .natural-trace, ms-agent-activity-steps:not(:has(.natural-trace))) {
      background: var(--ais-surface) !important; border: 1px solid var(--ais-border) !important; border-radius: 8px !important;
    }
    html[${SCOPE_ATTR}="1"] ms-agent-activity-steps:has(.natural-trace) { background: transparent !important; border: 0 !important; }
    html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_ATTR}="1"] { background: var(--ais-surface) !important; border: 1px solid var(--ais-border) !important; border-radius: 10px !important; color: var(--ais-text) !important; }
    html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_ATTR}="1"]::before, html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_ATTR}="1"]::after { display: none !important; background: none !important; }
    html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_ATTR}="1"] > :is(div, section, article) { background: transparent !important; border-color: transparent !important; }
    html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_CTA_ATTR}="1"] { background: transparent !important; border: 1px solid var(--ais-border) !important; color: var(--ais-muted) !important; font-weight: 500 !important; }
    html[${SCOPE_ATTR}="1"] [${RATE_LIMIT_CTA_ATTR}="1"]:hover { background: var(--ais-hover) !important; border-color: var(--ais-border-strong) !important; color: var(--ais-text) !important; }
    html[${SCOPE_ATTR}="1"] :is(pre, code-block) { background: #12141a !important; border: 1px solid var(--ais-border) !important; border-radius: 8px !important; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn:has(textarea, [contenteditable="true"]) { content-visibility: visible !important; contain: none !important; overflow: visible !important; max-height: none !important; height: auto !important; width: 100% !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn :is(.chat-turn-container, .virtual-scroll-container, .turn-content, ms-prompt-chunk, ms-text-chunk, ms-autosize-textarea, ms-chunk-editor, .chunk-editor-main, div:has(> ms-autosize-textarea), div:has(> textarea)):has(textarea, [contenteditable="true"]) {
      width: 100% !important; max-width: 100% !important; min-width: 0 !important; height: auto !important; max-height: none !important; min-height: 0 !important; overflow: visible !important;
    }
    html[${SCOPE_ATTR}="1"] ms-chat-turn .chat-turn-container:has(textarea, [contenteditable="true"]) { flex: 1 1 0% !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn ms-autosize-textarea::after { max-height: none !important; white-space: pre-wrap !important; word-break: break-word !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn textarea { width: 100% !important; max-width: 100% !important; min-width: 0 !important; max-height: none !important; overflow: hidden !important; box-sizing: border-box !important; padding: 6px 0 18px !important; resize: none !important; color: var(--ais-text) !important; }
    html[${SCOPE_ATTR}="1"] ms-chat-turn [contenteditable="true"] { width: 100% !important; max-width: 100% !important; max-height: none !important; height: auto !important; overflow: visible !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] [${LIBRARY_FLEX_ATTR}="1"] { display: flex !important; flex-direction: column !important; flex: 1 1 0% !important; min-height: 0 !important; height: auto !important; width: 100% !important; max-width: 100% !important; overflow: hidden !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library {
      --color-v3-surface: var(--ais-bg); --color-v3-surface-container: var(--ais-surface); --color-v3-surface-container-high: var(--ais-surface-2);
      --color-v3-surface-container-highest: var(--ais-hover); --color-v3-hover: var(--ais-hover); --color-v3-outline: var(--ais-border-strong);
      --color-v3-outline-var: var(--ais-border); --color-v3-text: var(--ais-text); --color-v3-text-var: var(--ais-muted); --color-v3-text-link: var(--ais-accent);
      display: flex !important; flex-direction: column !important; flex: 1 1 0% !important; height: auto !important; min-height: 0 !important;
      width: 100% !important; max-width: 100% !important; margin: 0 !important; padding: 18px 20px !important; overflow: hidden auto !important;
      background: var(--ais-bg) !important; color: var(--ais-text) !important; box-sizing: border-box !important;
    }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library :is(.page-content-wrapper, .padding-wrapper, .page-content-inner-wrapper, .library-container, ms-library-table, section.lib-view, .lib-table-wrapper) {
      background: transparent !important; color: var(--ais-text) !important; height: auto !important; overflow: visible !important; box-sizing: border-box !important;
    }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library .padding-wrapper { padding-inline: 0 !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] :is(.library-container, ms-library-table) { display: block !important; max-width: 980px !important; width: 100% !important; margin-inline: auto !important; padding: 0 !important; flex: 0 0 auto !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table section.lib-view { padding-top: 6px !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table .header-container { margin-bottom: 18px !important; }
    html[${SCOPE_ATTR}="1"][${ROUTE_ATTR}="library"] ms-library-table .lib-table-wrapper { margin-inline: 0 !important; }
    html[${SCOPE_ATTR}="1"] ms-library ms-button-toggle .toggle-group { background: var(--ais-surface) !important; border-color: var(--ais-border) !important; }
    html[${SCOPE_ATTR}="1"] ms-library ms-button-toggle .slide-indicator { background: var(--ais-hover) !important; }
    html[${SCOPE_ATTR}="1"] ms-library ms-library-search-bar .input-wrapper input[ms-input] { background: var(--ais-surface) !important; border-color: var(--ais-border) !important; color: var(--ais-text) !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-library-table table.mat-mdc-table, ms-library table, ms-library mat-table, ms-library .mat-mdc-table) { background: var(--ais-surface) !important; border: 1px solid var(--ais-border) !important; border-radius: 10px !important; overflow: hidden !important; }
    html[${SCOPE_ATTR}="1"] ms-library thead tr.mat-mdc-header-row { background: var(--ais-surface-2) !important; }
    html[${SCOPE_ATTR}="1"] ms-library th.mat-mdc-header-cell { background: transparent !important; color: var(--ais-muted) !important; border-bottom: 1px solid var(--ais-border) !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-library tbody tr.mat-mdc-row, ms-library tr, ms-library mat-row, ms-library .mat-mdc-row) { background: var(--ais-surface) !important; }
    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row td.mat-mdc-cell { border-bottom: 1px solid var(--ais-border) !important; color: var(--ais-text) !important; }
    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row:last-child td.mat-mdc-cell { border-bottom: 0 !important; }
    html[${SCOPE_ATTR}="1"] :is(ms-library tbody tr.mat-mdc-row, ms-library tr, ms-library mat-row, ms-library .mat-mdc-row):hover { background: var(--ais-hover) !important; }
    html[${SCOPE_ATTR}="1"] ms-library tbody tr.mat-mdc-row:hover td:is(:first-child, :last-child) { border-radius: 0 !important; }
    html[${SCOPE_ATTR}="1"] ms-library :is(td.cdk-column-name a.name-btn, td.name-cell a.name-link) { color: var(--ais-text) !important; text-decoration: none !important; }
    html[${SCOPE_ATTR}="1"] ms-library :is(.sub-text, .prompt-icon) { color: var(--ais-muted) !important; }
    html[${SCOPE_ATTR}="1"] :is(.mat-mdc-menu-panel, .mat-mdc-select-panel, .mat-mdc-dialog-surface, [role="menu"], [role="listbox"], [role="dialog"]:not(.shr-bb-shr-cb):not([guidedhelpid="drive_share_dialog"])) {
      background: var(--ais-surface) !important; color: var(--ais-text) !important; border: 1px solid var(--ais-border-strong) !important; border-radius: 8px !important;
    }
    html[${SCOPE_ATTR}="1"] .shr-bb-shr-cb:not(.shr-ce-shr-de-shr-c-shr-d-shr-cb) { color-scheme: light !important; background: #fff !important; color: #1f1f1f !important; border: 1px solid #dadce0 !important; border-radius: 8px !important; }
    html[${SCOPE_ATTR}="1"] :is([guidedhelpid="drive_share_dialog"], .shr-ce-shr-de-shr-c-shr-d-shr-cb) { color-scheme: light !important; background: transparent !important; border: none !important; }
    html[${SCOPE_ATTR}="1"] :is([guidedhelpid="drive_share_dialog"], .shr-ce-shr-de-shr-c-shr-d-shr-cb) iframe { color-scheme: light !important; background: transparent !important; }

    #ais-topbar {
      position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; height: 44px !important; z-index: 2147483000 !important;
      display: grid !important; grid-template-columns: 1fr auto 1fr !important; align-items: center !important; gap: 12px !important; padding: 0 14px !important;
      background: var(--ais-bg) !important; border-bottom: 1px solid var(--ais-border) !important; color: var(--ais-text) !important;
      font: 12px/1.2 Inter, system-ui, -apple-system, sans-serif !important; direction: ltr !important; box-sizing: border-box !important; user-select: none !important;
    }
    #ais-topbar .ais-zone, #ais-topbar .ais-cluster { display: flex !important; align-items: center !important; gap: 6px !important; min-width: 0 !important; }
    #ais-topbar .ais-cluster { gap: 5px !important; }
    #ais-topbar .ais-zone-left { justify-self: start !important; gap: 4px !important; }
    #ais-topbar .ais-zone-center { justify-self: center !important; overflow-x: auto !important; scrollbar-width: none !important; max-width: 100% !important; gap: 8px !important; }
    #ais-topbar .ais-zone-center::-webkit-scrollbar { display: none !important; }
    #ais-topbar .ais-zone-right { justify-self: end !important; flex-shrink: 0 !important; }
    #ais-topbar .ais-vsep { width: 1px !important; height: 18px !important; background: var(--ais-border) !important; flex-shrink: 0 !important; margin: 0 2px !important; }
    @media screen and (max-width: 960px) {
      #ais-topbar { display: flex !important; justify-content: space-between !important; gap: 8px !important; padding: 0 10px !important; }
      #ais-topbar .ais-zone-center { flex: 1 1 auto !important; }
    }
    .ais-nav-tab {
      appearance: none !important; position: relative !important; display: inline-flex !important; align-items: center !important; justify-content: center !important;
      height: 30px !important; padding: 0 10px !important; border: 0 !important; border-radius: 6px !important; background: transparent !important;
      color: var(--ais-muted) !important; font: 500 12.5px/1 Inter, system-ui, sans-serif !important; white-space: nowrap !important; cursor: pointer !important; flex-shrink: 0 !important;
    }
    .ais-nav-tab:hover, .ais-nav-tab[data-active="1"] { background: var(--ais-surface) !important; color: var(--ais-text) !important; }
    .ais-nav-tab[data-active="1"]::after { content: "" !important; position: absolute !important; left: 8px !important; right: 8px !important; bottom: -7px !important; height: 2px !important; border-radius: 2px !important; background: var(--ais-accent) !important; }
    .ais-btn {
      appearance: none !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important;
      height: 28px !important; padding: 0 10px !important; border-radius: 7px !important; border: 1px solid var(--ais-border) !important;
      background: var(--ais-surface) !important; color: var(--ais-text) !important; font: 500 12px/1 Inter, system-ui, sans-serif !important;
      white-space: nowrap !important; cursor: pointer !important; flex-shrink: 0 !important; box-sizing: border-box !important;
    }
    .ais-btn:hover:not(:disabled) { background: var(--ais-hover) !important; border-color: var(--ais-border-strong) !important; }
    .ais-btn:disabled { opacity: 0.48 !important; cursor: not-allowed !important; }
    .ais-btn[data-active="1"], .ais-btn-ghost[data-active="1"], .ais-btn-save[data-unsaved="1"] { background: var(--ais-accent-bg) !important; border-color: var(--ais-accent) !important; color: #dbe6ff !important; }
    .ais-btn-ghost { border-color: transparent !important; background: transparent !important; color: var(--ais-muted) !important; padding: 0 8px !important; }
    .ais-btn-ghost:hover:not(:disabled) { background: var(--ais-surface) !important; border-color: var(--ais-border) !important; color: var(--ais-text) !important; }
    .ais-btn-save { width: 72px !important; flex: 0 0 72px !important; border-color: transparent !important; background: transparent !important; color: var(--ais-muted) !important; padding: 0 6px !important; text-align: center !important; }
    .ais-btn-save:disabled { opacity: 0.6 !important; }
    .ais-btn-save[data-unsaved="1"] { opacity: 1 !important; }
    .ais-btn-save[data-unsaved="1"]:hover:not(:disabled) { background: rgba(130,170,255,0.22) !important; }
    .ais-btn-model { max-width: 185px !important; padding: 0 9px !important; }
    .ais-model-name, .ais-acct-trigger-name { overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; min-width: 0 !important; }
    .ais-caret { font-size: 10px !important; color: var(--ais-muted) !important; line-height: 1 !important; flex-shrink: 0 !important; }
    .ais-token-readout {
      display: inline-flex !important; align-items: center !important; justify-content: flex-start !important;
      width: 120px !important; min-width: 120px !important; flex: 0 0 120px !important; height: 28px !important; padding: 0 4px !important;
      border: 0 !important; background: transparent !important; color: var(--ais-muted) !important;
      font: 500 11.5px/1 ui-monospace, SFMono-Regular, Menlo, monospace !important; font-variant-numeric: tabular-nums !important;
      text-align: left !important; white-space: nowrap !important; overflow: hidden !important; box-sizing: border-box !important; cursor: default !important;
    }
    .ais-btn-acct { max-width: 170px !important; padding: 0 8px 0 6px !important; gap: 6px !important; }
    .ais-acct-avatar {
      display: inline-flex !important; align-items: center !important; justify-content: center !important; width: 18px !important; height: 18px !important;
      border-radius: 50% !important; background: var(--ais-accent-bg) !important; color: var(--ais-accent) !important;
      font: 600 10px/1 Inter, system-ui, sans-serif !important; text-transform: uppercase !important; flex-shrink: 0 !important;
    }
    .ais-popover {
      position: fixed !important; top: 48px !important; z-index: 2147483001 !important; width: 348px !important; max-width: calc(100vw - 24px) !important;
      max-height: calc(100dvh - 64px) !important; overflow-y: auto !important; background: var(--ais-surface) !important; border: 1px solid var(--ais-border-strong) !important;
      border-radius: 10px !important; padding: 14px !important; color: var(--ais-text) !important; font: 12px/1.4 Inter, system-ui, sans-serif !important;
      direction: ltr !important; display: none !important; flex-direction: column !important; gap: 11px !important; box-sizing: border-box !important;
    }
    .ais-popover[data-open="1"] { display: flex !important; }
    #ais-settings-popover { left: var(--ais-settings-left, 12px) !important; width: 356px !important; }
    #ais-account-popover { right: 12px !important; width: 320px !important; }
    .ais-pop-title { font: 600 13px/1.2 Inter, system-ui, sans-serif !important; display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; }
    .ais-field, .ais-acct-list, .ais-acct-manage-row { display: flex !important; flex-direction: column !important; gap: 6px !important; }
    .ais-field-row, .ais-acct-manage-controls, .ais-confirm-actions { display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 10px !important; }
    .ais-acct-manage-controls { gap: 6px !important; }
    .ais-confirm-actions { justify-content: flex-end !important; gap: 6px !important; }
    .ais-field-stack, .ais-acct-item-meta { display: flex !important; flex-direction: column !important; gap: 2px !important; min-width: 0 !important; }
    .ais-label { font: 600 11px/1.2 Inter, system-ui, sans-serif !important; color: var(--ais-muted) !important; text-transform: uppercase !important; letter-spacing: 0.04em !important; }
    .ais-row-title { font: 500 12.5px/1.3 Inter, system-ui, sans-serif !important; color: var(--ais-text) !important; }
    .ais-muted-note { font: 400 11px/1.35 Inter, system-ui, sans-serif !important; color: var(--ais-muted) !important; }
    .ais-textarea, .ais-input, .ais-select {
      width: 100% !important; background: var(--ais-bg) !important; color: var(--ais-text) !important; border: 1px solid var(--ais-border) !important;
      border-radius: 7px !important; font: 12px/1.4 Inter, system-ui, sans-serif !important; box-sizing: border-box !important;
    }
    .ais-textarea { min-height: 92px !important; max-height: 220px !important; resize: vertical !important; padding: 8px 10px !important; }
    .ais-input, .ais-select { height: 30px !important; padding: 0 8px !important; }
    .ais-select-compact { width: 148px !important; flex-shrink: 0 !important; cursor: pointer !important; }
    .ais-select:disabled { opacity: 0.5 !important; cursor: not-allowed !important; }
    :is(.ais-textarea, .ais-input, .ais-select):focus { outline: none !important; border-color: var(--ais-accent) !important; }
    .ais-divider { height: 1px !important; background: var(--ais-border) !important; margin: 1px 0 !important; flex-shrink: 0 !important; }
    .ais-switch { appearance: none !important; position: relative !important; width: 34px !important; height: 20px !important; border-radius: 999px !important; border: 1px solid var(--ais-border-strong) !important; background: var(--ais-bg) !important; padding: 0 !important; cursor: pointer !important; flex-shrink: 0 !important; }
    .ais-switch .ais-switch-thumb { position: absolute !important; top: 2px !important; left: 2px !important; width: 14px !important; height: 14px !important; border-radius: 50% !important; background: var(--ais-muted) !important; }
    .ais-switch[aria-checked="true"] { background: var(--ais-accent-bg) !important; border-color: var(--ais-accent) !important; }
    .ais-switch[aria-checked="true"] .ais-switch-thumb { left: 16px !important; background: var(--ais-accent) !important; }
    .ais-switch:disabled { opacity: 0.45 !important; cursor: not-allowed !important; }
    .ais-acct-list { gap: 4px !important; max-height: 240px !important; overflow-y: auto !important; }
    .ais-acct-item {
      appearance: none !important; display: flex !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important;
      width: 100% !important; padding: 7px 8px !important; border-radius: 8px !important; border: 1px solid transparent !important;
      background: transparent !important; color: var(--ais-text) !important; text-align: left !important; cursor: pointer !important; box-sizing: border-box !important;
    }
    .ais-acct-item:hover { background: var(--ais-hover) !important; }
    .ais-acct-item[data-active="1"] { background: var(--ais-accent-bg) !important; border-color: rgba(130,170,255,0.35) !important; }
    .ais-acct-item-left { display: flex !important; align-items: center !important; gap: 8px !important; min-width: 0 !important; flex: 1 1 auto !important; }
    .ais-acct-item-name { font: 500 12.5px/1.2 Inter, system-ui, sans-serif !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    .ais-acct-item-sub { font: 400 11px/1.2 Inter, system-ui, sans-serif !important; color: var(--ais-muted) !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
    .ais-acct-slot-badge { font: 500 10.5px/1 ui-monospace, SFMono-Regular, monospace !important; color: var(--ais-muted) !important; flex-shrink: 0 !important; }
    .ais-acct-manage-row { gap: 5px !important; padding: 8px !important; border-radius: 8px !important; border: 1px solid var(--ais-border) !important; background: var(--ais-surface-2) !important; }
    .ais-btn-danger { border-color: rgba(247,118,142,0.45) !important; color: var(--ais-danger) !important; }
    .ais-btn-danger:hover:not(:disabled), .ais-btn-danger[data-armed="1"] { background: var(--ais-danger-bg) !important; border-color: var(--ais-danger) !important; }
    .ais-btn-block { width: 100% !important; justify-content: flex-start !important; height: 30px !important; }
    .ais-btn-compact { height: 24px !important; padding: 0 8px !important; font-size: 11.5px !important; }
    .ais-confirm-box { display: none !important; flex-direction: column !important; gap: 8px !important; padding: 8px 10px !important; border-radius: 7px !important; border: 1px solid rgba(247,118,142,0.35) !important; background: rgba(247,118,142,0.06) !important; }
    .ais-confirm-box[data-open="1"] { display: flex !important; }
    .ais-sys-actions { display: flex !important; align-items: center !important; gap: 6px !important; flex-wrap: wrap !important; }
    .ais-sys-actions .ais-btn-push { margin-left: auto !important; }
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
    html[${SCOPE_ATTR}="1"] :is([dir="auto"]:dir(rtl), [dir="rtl"]):not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) { direction: rtl !important; }
    html[${SCOPE_ATTR}="1"] :is([dir="auto"]:dir(ltr), [dir="ltr"]):not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) { direction: ltr !important; }
    html[${SCOPE_ATTR}="1"] :is(textarea, input, [contenteditable])[dir="auto"]:not(.${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi),
    html[${SCOPE_ATTR}="1"] [contenteditable] :is(p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre):is(*, #__bidi),
    html[${SCOPE_ATTR}="1"] div[dir="auto"]:not([role="button"], .text-center, [align="center"], .${UI_IGNORE_CLASS}, .${UI_IGNORE_CLASS} *):is(*, #__bidi) { unicode-bidi: plaintext !important; text-align: start !important; }
    html[${SCOPE_ATTR}="1"] [contenteditable][data-bidi-fa="1"] :is(p, div, li, span):not(.google-symbols, .mat-icon, .material-icons, .material-symbols-outlined, .material-symbols-rounded):is(*, #__bidi) { font-family: inherit !important; }
    html[${SCOPE_ATTR}="1"] :is(code-block, code-block .code-block-decoration):is(*, #__bidi) { direction: ltr !important; text-align: left !important; }
    html[${SCOPE_ATTR}="1"] :is(pre, pre code, pre code > :is(div, span.line)):is(*, #__bidi) { direction: ltr !important; unicode-bidi: plaintext !important; text-align: start !important; }
    html[${SCOPE_ATTR}="1"] code:is([dir="ltr"], [dir="rtl"]):not(pre code):is(*, #__bidi) { unicode-bidi: isolate !important; }
    html[${SCOPE_ATTR}="1"] :is(ul, ol)[dir="rtl"]:not(:has(> li[dir="ltr"])):is(*, #__bidi) { padding-inline: 1.75em 0 !important; }
    html[${SCOPE_ATTR}="1"] :is(ul, ol):has(> li[dir="rtl"]):has(> li[dir="ltr"]):is(*, #__bidi) { padding-inline: 1.75em !important; }
  `;

  const IGNORED_TAGS = wordSet('SCRIPT STYLE NOSCRIPT TEMPLATE SVG CANVAS VIDEO AUDIO IFRAME MAT-ICON MJX-CONTAINER MATH MATH-BLOCK MATH-INLINE');
  const IGNORED_CLASSES = ['material-icons', 'material-symbols-outlined', 'material-symbols-rounded', 'material-symbols-sharp', 'google-symbols', 'google-material-icons', 'mat-icon', 'katex', 'MathJax', 'math-block', 'math-inline', 'cdk-visually-hidden', 'sr-only', 'ql-clipboard', 'shr-bb-shr-cb', UI_IGNORE_CLASS];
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
  const INSET_PAIRS = [['padding-left', 'padding-right', 'paddingLeft', 'paddingRight'], ['margin-left', 'margin-right', 'marginLeft', 'marginRight'], ['left', 'right', 'left', 'right']];

  const observedRoots = new Set(), flipTracker = new WeakMap(), origDirMap = new WeakMap();
  const styledByScript = new WeakSet(), preservedInsets = new WeakSet();
  const trackedStyledEls = new Set(), trackedFontEls = new Set();
  const origEditorStyles = new Map(), gmStyleElements = new Map(), gmInjectedStyles = new Set();
  const dirtyElements = new Set(), pendingSettleNodes = new Set();
  let pendingSettleFullScan = false, flushScheduled = false, flushRafId = null, flushTimerId = null, settleTimer = null;
  let fontFallbackCss = null, fontLoadedFace = null, fontLoadStarted = false, fontLastFailTs = 0, heightResetTimer = null;

  const setTextIfChanged = (n, t) => { if (n && n.textContent !== t) n.textContent = t; };
  const setAttrIfChanged = (n, k, v) => { if (n && n.getAttribute(k) !== v) n.setAttribute(k, v); };
  function setDisplayIfChanged(n, v) {
    if (!n) return;
    if (v === '') { if (n.style.getPropertyValue('display') !== '') n.style.removeProperty('display'); }
    else if (n.style.getPropertyValue('display') !== v || n.style.getPropertyPriority('display') !== 'important') n.style.setProperty('display', v, 'important');
  }
  const isOurUi = (n) => { const e = n?.nodeType === 1 ? n : n?.parentElement; return Boolean(e && e.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}`)); };
  const isAnyProbeBusy = () => Boolean(state.sysSyncRunning || state.moreProbeRunning || state.moreMenuBusy || state.thinkingSyncRunning);

  function dispatchSyntheticEscape(targetEl) {
    const t = targetEl?.isConnected ? targetEl : (document.activeElement && document.activeElement !== document.documentElement ? document.activeElement : document.body);
    try { t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })); } catch {}
  }

  function upsertStyle(root, id, cssText) {
    if (!root || !cssText || !state.active) return;
    const isDoc = root instanceof Document, target = isDoc ? (root.head || root.documentElement) : root;
    if (!target) return;
    let style = isDoc ? root.getElementById(id) : root.querySelector(`#${id}`);
    if (!style) { style = document.createElement('style'); style.id = id; style.textContent = cssText; target.appendChild(style); }
    else if (isDoc && root.head && style.parentElement !== root.head) root.head.appendChild(style);
    if (style.sheet) style.sheet.disabled = false;
    if (isDoc && root.head && style.isConnected && !style.sheet && !gmInjectedStyles.has(id) && typeof GM_addStyle === 'function') {
      const gmEl = GM_addStyle(cssText);
      if (gmEl) gmStyleElements.set(id, gmEl);
      gmInjectedStyles.add(id);
    }
  }

  function removeStyleById(root, id) {
    if (!root) return;
    const style = root instanceof Document ? root.getElementById(id) : root.querySelector(`#${id}`);
    if (style) { if (style.sheet) style.sheet.disabled = true; style.remove(); }
    const gmEl = gmStyleElements.get(id);
    if (gmEl) { if (gmEl.sheet) gmEl.sheet.disabled = true; gmEl.remove?.(); gmStyleElements.delete(id); gmInjectedStyles.delete(id); }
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
        method: 'GET', url, responseType: 'arraybuffer',
        onload: (res) => (res.status >= 200 && res.status < 300 && res.response ? resolve(res.response) : reject(new Error(`HTTP ${res.status}`))),
        onerror: () => reject(new Error('Network error')), ontimeout: () => reject(new Error('Timeout'))
      });
    });
  }

  async function loadVazirmatnFont() {
    for (const url of VAZIR_FONT_URLS) {
      try {
        const buffer = await fetchArrayBuffer(url);
        try {
          fontLoadedFace = await new FontFace(FONT_FAMILY_NAME, buffer, { style: 'normal', weight: '100 900', display: 'swap', unicodeRange: ARABIC_UNICODE_RANGE }).load();
          if (state.active) document.fonts.add(fontLoadedFace);
          return true;
        } catch {
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
          fontFallbackCss = `@font-face{font-family:'${FONT_FAMILY_NAME}';src:url('data:font/woff2;base64,${btoa(binary)}') format('woff2');font-weight:100 900;font-style:normal;font-display:swap;unicode-range:${ARABIC_UNICODE_RANGE};}`;
          if (state.active) upsertStyle(document, STYLE_IDS.FONT, fontFallbackCss);
          return true;
        }
      } catch {}
    }
    return false;
  }

  function ensureVazirmatnFontLoaded() {
    if (!state.active) return;
    if (fontLoadedFace || fontFallbackCss) {
      if (fontLoadedFace && document.fonts && !document.fonts.has(fontLoadedFace)) try { document.fonts.add(fontLoadedFace); } catch {}
      if (fontFallbackCss) upsertStyle(document, STYLE_IDS.FONT, fontFallbackCss);
      return;
    }
    if (fontLoadStarted || (fontLastFailTs && performance.now() - fontLastFailTs < 60000)) return;
    fontLoadStarted = true;
    loadVazirmatnFont().then((ok) => { if (!ok) fontLastFailTs = performance.now(); }).finally(() => { fontLoadStarted = false; });
  }

  const isPreWhitespace = (e) => e.nodeType === 1 && getComputedStyle(e).whiteSpace.startsWith('pre');
  const isCollapsiblePreDiv = (e) => e.tagName === 'DIV' && e.children.length === 1 && e.firstElementChild.tagName === 'SPAN' && isPreWhitespace(e.firstElementChild);
  const isPreTextHost = (e) => isPreWhitespace(e) || isCollapsiblePreDiv(e);
  const isActiveElement = (e) => e?.nodeType === 1 && !e.closest(IGNORED_SELECTOR);
  const isPersianString = (s) => Boolean(s && ARABIC_SCRIPT_RE.test(s) && (PERSIAN_MARKER_RE.test(s) || !ARABIC_ONLY_RE.test(s)));
  const isIgnoredElement = (e) => e?.nodeType !== 1 || IGNORED_TAGS.has(e.tagName) || (e.classList.length > 0 && IGNORED_CLASSES.some((c) => e.classList.contains(c)));

  function setStyles(elNode, styles) {
    for (const [p, v] of Object.entries(styles)) {
      if (v === null) elNode.style.removeProperty(p);
      else if (elNode.style.getPropertyValue(p) !== v) elNode.style.setProperty(p, v, 'important');
    }
  }

  function hasPersianText(root) {
    let hasArabic = false, hasArabicOnly = false;
    const stack = [...root.childNodes].reverse();
    while (stack.length) {
      const n = stack.pop();
      if (n.nodeType === 3) {
        if (!ARABIC_SCRIPT_RE.test(n.nodeValue)) continue;
        hasArabic = true;
        if (PERSIAN_MARKER_RE.test(n.nodeValue)) return true;
        if (ARABIC_ONLY_RE.test(n.nodeValue)) hasArabicOnly = true;
      } else if (n.nodeType === 1 && !isIgnoredElement(n)) {
        for (let i = n.childNodes.length - 1; i >= 0; i--) stack.push(n.childNodes[i]);
      }
    }
    return hasArabic && !hasArabicOnly;
  }

  function applyPersianFont(elNode, shouldApply) {
    const hasOverride = elNode.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME);
    if (!shouldApply) {
      if (hasOverride) elNode.style.removeProperty('font-family');
      elNode.removeAttribute('data-bidi-fa');
      trackedFontEls.delete(elNode);
      return;
    }
    ensureVazirmatnFontLoaded();
    trackedFontEls.add(elNode);
    if (elNode.isContentEditable) setAttrIfChanged(elNode, 'data-bidi-fa', '1');
    if (hasOverride) return;
    const computed = getComputedStyle(elNode).fontFamily;
    if (computed?.includes(FONT_FAMILY_NAME)) return;
    elNode.style.setProperty('font-family', `'${FONT_FAMILY_NAME}', ${computed?.trim() || 'sans-serif'}`, 'important');
  }

  function getDirectTextInfo(elNode) {
    let hasText = false, hasNewline = false;
    for (let c = elNode.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 3) continue;
      if (/\S/.test(c.nodeValue)) hasText = true;
      if (c.nodeValue.includes('\n')) hasNewline = true;
    }
    return { hasText, hasNewline };
  }

  const createDirState = () => ({ firstDir: null, codeFallback: null, rtl: 0, ltr: 0 });
  function analyzeText(text, inCode, ds) {
    if (!text || (!inCode && ds.firstDir === 'rtl')) return;
    const first = FIRST_LETTER_RE.exec(text);
    if (!first) return;
    if (inCode) { if (!ds.firstDir && !ds.codeFallback) ds.codeFallback = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr'; return; }
    if (!ds.firstDir) { ds.firstDir = RTL_LETTER_RE.test(first[0]) ? 'rtl' : 'ltr'; if (ds.firstDir === 'rtl') return; }
    const total = text.match(ALL_LETTERS_RE)?.length || 0;
    if (!total) return;
    const rtl = RTL_LETTER_RE.test(text) ? (text.match(RTL_LETTER_GLOBAL_RE)?.length || 0) : 0;
    ds.rtl += rtl; ds.ltr += total - rtl;
  }
  const resolveDir = (ds) => (ds.firstDir === 'rtl' ? 'rtl' : ds.firstDir === 'ltr' ? (ds.rtl >= 2 && ds.rtl >= ds.ltr ? 'rtl' : 'ltr') : ds.codeFallback);

  function walkChildren(parent, inCode, fn) {
    for (let c = parent.firstChild; c; c = c.nextSibling) { const r = fn(c, inCode); if (r !== undefined) return r; }
  }

  function walkTextSegments(root, { checkPreWs, descendBlocks, onText, onBreak }) {
    function walk(node, inCode) {
      if (node.nodeType === 3) {
        if (!node.nodeValue.includes('\n') || !checkPreWs()) return onText(node.nodeValue, inCode);
        const parts = node.nodeValue.split('\n');
        for (let i = 0; i < parts.length; i++) {
          const stop = onText(parts[i], inCode);
          if (stop !== undefined) return stop;
          if (i < parts.length - 1) { const br = onBreak(); if (br !== undefined) return br; }
        }
        return;
      }
      if (node.nodeType !== 1 || isIgnoredElement(node)) return;
      if (node.tagName === 'BR') return onBreak();
      if (BLOCK_BOUNDARY_TAGS.has(node.tagName)) return descendBlocks ? (onBreak() ?? walkChildren(node, inCode, walk) ?? onBreak()) : undefined;
      return walkChildren(node, inCode || INLINE_CODE_TAGS.has(node.tagName), walk);
    }
    return walkChildren(root, false, walk);
  }

  function getFirstStrongDirection(root) {
    let preWs = null, ds = createDirState();
    const flush = () => { const d = resolveDir(ds); if (d) return d; ds = createDirState(); };
    return walkTextSegments(root, {
      checkPreWs: () => (preWs ??= isPreTextHost(root)), descendBlocks: true,
      onText: (t, c) => { analyzeText(t, c, ds); if (ds.firstDir === 'rtl') return 'rtl'; }, onBreak: flush
    }) ?? resolveDir(ds);
  }

  function hasMixedLines(elNode) {
    const hasBr = elNode.querySelector('br') !== null, preWs = elNode.textContent.includes('\n') && isPreTextHost(elNode);
    if (!hasBr && !preWs) return false;
    let ds = createDirState(), hasRtl = false, hasLtr = false;
    const finish = () => {
      const d = resolveDir(ds); ds = createDirState();
      if (d === 'rtl') hasRtl = true; else if (d === 'ltr') hasLtr = true;
      if (hasRtl && hasLtr) return true;
    };
    return Boolean(walkTextSegments(elNode, { checkPreWs: () => preWs, descendBlocks: false, onText: (t, c) => { analyzeText(t, c, ds); }, onBreak: finish }) || finish());
  }

  function collectLinesFromNode(node, preWs, lines) {
    if (node.nodeType === 3) {
      if (!preWs || !node.nodeValue.includes('\n')) return lines.at(-1).push(node);
      node.nodeValue.split('\n').forEach((part, idx, arr) => { if (part) lines.at(-1).push(document.createTextNode(part)); if (idx < arr.length - 1) lines.push([]); });
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'BR') return lines.push([]);
    if (isIgnoredElement(node) || (!node.querySelector('br') && !(preWs && node.textContent.includes('\n')))) return lines.at(-1).push(node);
    const subLines = [[]];
    for (const child of [...node.childNodes]) if (child.nodeType !== 8) collectLinesFromNode(child, preWs, subLines);
    subLines.forEach((sub, idx) => {
      if (sub.length) { const clone = node.cloneNode(false); clone.append(...sub); lines.at(-1).push(clone); }
      if (idx < subLines.length - 1) lines.push([]);
    });
  }

  const lineHasVisibleContent = (seg) => seg.some((n) => n.nodeType === 1 || (n.nodeType === 3 && /\S/.test(n.nodeValue)));

  function splitMixedLines(elNode, fallbackDir) {
    if (!elNode.closest(CHAT_CONTENT_SELECTOR)) return false;
    if (elNode.querySelector('[data-bidi-line]')) return true;
    if (!hasMixedLines(elNode)) return false;
    const preWs = isPreWhitespace(elNode), lines = [[]];
    for (const child of [...elNode.childNodes]) if (child.nodeType !== 8) collectLinesFromNode(child, preWs, lines);
    const first = lines.findIndex(lineHasVisibleContent), last = lines.findLastIndex(lineHasVisibleContent);
    if (first === -1 || first === last) return false;
    const frag = document.createDocumentFragment();
    for (let i = first; i <= last; i++) {
      const seg = lines[i];
      if (!lineHasVisibleContent(seg)) { frag.append(document.createElement('br')); continue; }
      const span = document.createElement('span');
      span.setAttribute('data-bidi-line', '1'); span.append(...seg);
      const dir = getFirstStrongDirection(span) || fallbackDir || 'ltr';
      span.setAttribute('dir', dir);
      setStyles(span, elNode.tagName === 'LI' && i === first ? { display: 'inline', 'unicode-bidi': 'normal' } : { display: 'block', direction: dir, 'text-align': dir === 'rtl' ? 'right' : 'left', 'unicode-bidi': 'normal' });
      applyPersianFont(span, hasPersianText(span));
      frag.append(span);
    }
    for (const child of [...elNode.childNodes]) if (child.nodeType !== 8) child.remove();
    elNode.append(frag);
    return true;
  }

  function unwrapMixedLines(elNode) {
    const spans = [...elNode.querySelectorAll(':scope > span[data-bidi-line="1"]')];
    if (!spans.length) return;
    const preWs = isPreWhitespace(elNode);
    for (const span of spans) {
      const next = span.nextSibling, frag = document.createDocumentFragment();
      while (span.firstChild) frag.appendChild(span.firstChild);
      if (next && !(next.nodeType === 1 && next.tagName === 'BR') && next.nodeType !== 8) frag.appendChild(preWs ? document.createTextNode('\n') : document.createElement('br'));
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
    for (const [a, b] of INSET_PAIRS) { elNode.style.removeProperty(a); elNode.style.removeProperty(b); }
    preservedInsets.delete(elNode);
  }

  function applyRtlPreservingLogicalInsets(elNode) {
    const parent = elNode.parentElement;
    if (!parent || getComputedStyle(parent).direction !== 'ltr') { clearPreservedInsets(elNode); setStyles(elNode, { direction: 'rtl' }); return; }
    clearPreservedInsets(elNode);
    elNode.style.setProperty('direction', 'ltr', 'important');
    const before = getComputedStyle(elNode), isPos = before.position === 'absolute' || before.position === 'fixed';
    const measured = INSET_PAIRS.slice(0, isPos ? 3 : 2).map(([pA, pB, cA, cB]) => [pA, pB, cA, cB, before[cA], before[cB]]).filter(([, , , , vA, vB]) => vA !== vB);
    elNode.style.setProperty('direction', 'rtl', 'important');
    if (!measured.length) return;
    const after = getComputedStyle(elNode);
    let locked = false;
    for (const [pA, pB, cA, cB, vA, vB] of measured) {
      if (after[cA] === vB && after[cB] === vA) { elNode.style.setProperty(pA, vA, 'important'); elNode.style.setProperty(pB, vB, 'important'); locked = true; }
    }
    if (locked) preservedInsets.add(elNode);
  }

  function applyDirectionStyles(elNode, targetDir, allowSplit = false) {
    if (targetDir === 'rtl' || targetDir === 'ltr') {
      if (targetDir === 'rtl' && !NO_INSET_PRESERVE_TAGS.has(elNode.tagName) && !elNode.closest(CHAT_CONTENT_SELECTOR)) {
        if (elNode.style.getPropertyValue('direction') !== 'rtl' || (allowSplit && !preservedInsets.has(elNode))) applyRtlPreservingLogicalInsets(elNode);
      } else { clearPreservedInsets(elNode); setStyles(elNode, { direction: targetDir }); }
      const tag = elNode.tagName;
      if (tag === 'CODE') setStyles(elNode, { 'unicode-bidi': 'isolate' });
      else if (!SKIP_INLINE_ALIGN_TAGS.has(tag)) {
        if (allowSplit && EXPLICIT_ALIGN_TAGS.has(tag) && splitMixedLines(elNode, targetDir)) { styledByScript.add(elNode); trackedStyledEls.add(elNode); return; }
        const hasBreaks = elNode.querySelector('br') !== null || (elNode.textContent.includes('\n') && isPreTextHost(elNode));
        setStyles(elNode, { 'unicode-bidi': hasBreaks ? 'plaintext' : 'normal' });
        if (!isIntentionallyCentered(elNode)) {
          setStyles(elNode, { 'text-align': hasBreaks && !elNode.closest(CHAT_CONTENT_SELECTOR) && hasMixedLines(elNode) ? 'start' : (targetDir === 'rtl' ? 'right' : 'left') });
        }
      }
      styledByScript.add(elNode); trackedStyledEls.add(elNode);
    } else if (styledByScript.has(elNode)) {
      clearPreservedInsets(elNode); setStyles(elNode, { direction: null, 'text-align': null, 'unicode-bidi': null });
      styledByScript.delete(elNode); trackedStyledEls.delete(elNode);
    }
  }

  function safeSetDir(elNode, targetDir, applyInline = true, allowSplit = false) {
    if (!origDirMap.has(elNode)) origDirMap.set(elNode, elNode.hasAttribute('dir') ? elNode.getAttribute('dir') : null);
    const cur = elNode.getAttribute('dir');
    if (targetDir === null) {
      if (cur === 'rtl' || cur === 'auto') elNode.removeAttribute('dir');
      if (applyInline) applyDirectionStyles(elNode, null, false);
      trackedStyledEls.add(elNode); return;
    }
    if (cur !== targetDir) {
      const now = performance.now(), rec = flipTracker.get(elNode);
      if (rec && now - rec.ts < 500) { if (rec.count >= 12) return; rec.count += 1; }
      else flipTracker.set(elNode, { count: 1, ts: now });
      elNode.setAttribute('dir', targetDir);
    }
    trackedStyledEls.add(elNode);
    if (applyInline) applyDirectionStyles(elNode, targetDir, allowSplit);
  }

  const isTurnEditorTextarea = (e) => e?.tagName === 'TEXTAREA' && e.closest('ms-chat-turn') && !e.closest(PROMPT_COMPOSER_SELECTOR);

  function syncTurnEditorTextarea(ta) {
    if (!state.active || !isTurnEditorTextarea(ta) || !ta.isConnected) return;
    if (ta.clientWidth === 0) return requestAnimationFrame(() => syncTurnEditorTextarea(ta));
    if (!origEditorStyles.has(ta)) {
      origEditorStyles.set(ta, {
        h: ta.style.getPropertyValue('height'), hp: ta.style.getPropertyPriority('height'),
        mh: ta.style.getPropertyValue('max-height'), mhp: ta.style.getPropertyPriority('max-height'),
        oy: ta.style.getPropertyValue('overflow-y'), oyp: ta.style.getPropertyPriority('overflow-y')
      });
    }
    ta.style.setProperty('max-height', 'none', 'important');
    ta.style.setProperty('overflow-y', 'hidden', 'important');
    ta.style.setProperty('height', 'auto', 'important');
    ta.style.setProperty('height', `${Math.max(ta.scrollHeight + 8, 48)}px`, 'important');
    if (ta.scrollTop !== 0) ta.scrollTop = 0;
  }

  const syncAllTurnEditors = () => { if (state.active) for (const ta of document.querySelectorAll('ms-chat-turn textarea')) syncTurnEditorTextarea(ta); };

  function revertAllTurnEditors() {
    for (const [ta, o] of [...origEditorStyles.entries()]) {
      if (ta?.isConnected) {
        const r = (p, v, pr) => (v ? ta.style.setProperty(p, v, pr || '') : ta.style.removeProperty(p));
        r('height', o.h, o.hp); r('max-height', o.mh, o.mhp); r('overflow-y', o.oy, o.oyp);
      }
      origEditorStyles.delete(ta);
    }
  }

  function processElement(elNode, allowSplit = false) {
    if (!state.active || elNode?.nodeType !== 1 || !elNode.isConnected || elNode.hasAttribute('data-bidi-line') || isIgnoredElement(elNode) || !isActiveElement(elNode)) return;
    const tag = elNode.tagName;
    if (elNode.isContentEditable) {
      if (!elNode.parentElement?.isContentEditable) { safeSetDir(elNode, 'auto', false); applyPersianFont(elNode, hasPersianText(elNode)); }
      return;
    }
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      if (tag === 'TEXTAREA' || !NON_TEXT_INPUT_TYPES.has((elNode.getAttribute('type') || 'text').toLowerCase())) {
        safeSetDir(elNode, 'auto', false); applyPersianFont(elNode, isPersianString(elNode.value));
        if (tag === 'TEXTAREA') syncTurnEditorTextarea(elNode);
      }
      return;
    }
    if (tag === 'PRE') {
      if (!origDirMap.has(elNode)) origDirMap.set(elNode, elNode.hasAttribute('dir') ? elNode.getAttribute('dir') : null);
      elNode.removeAttribute('dir'); trackedStyledEls.add(elNode);
      const fa = hasPersianText(elNode); applyPersianFont(elNode, fa);
      const codeEl = elNode.querySelector('code'); if (codeEl) applyPersianFont(codeEl, fa);
      return;
    }
    if (elNode.closest('pre')) return;
    if (tag === 'CODE' || tag === 'SELECT') {
      const ref = tag === 'SELECT' ? (elNode.selectedOptions?.[0] || elNode) : elNode;
      safeSetDir(elNode, getFirstStrongDirection(ref), true); applyPersianFont(elNode, hasPersianText(ref));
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
      if (tag === 'SPAN') { if ((elNode.parentElement && PROSE_FLOW_TAGS.has(elNode.parentElement.tagName)) || !info.hasText) return; }
      else if (!info.hasText && elNode.querySelector(BLOCK_DESCENDANT_SELECTOR)) return;
      if (tag === 'DIV' && info.hasNewline) safeSetDir(elNode, 'auto', false);
      else safeSetDir(elNode, getFirstStrongDirection(elNode), true, allowSplit);
      applyPersianFont(elNode, hasPersianText(elNode));
    }
  }

  function scanSubtree(root, allowSplit = false) {
    if (!root || !state.active) return;
    const stack = [root];
    while (stack.length) {
      const n = stack.pop();
      if (n.nodeType === 1) {
        if (isIgnoredElement(n) || n.hasAttribute('data-bidi-line')) continue;
        processElement(n, allowSplit);
        if (n.shadowRoot && !observedRoots.has(n.shadowRoot)) observeRoot(n.shadowRoot);
        if (n.isContentEditable || n.tagName === 'PRE') continue;
      } else if (!(n instanceof ShadowRoot || n instanceof DocumentFragment)) continue;
      for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }

  function revertAllBidiAndFonts() {
    for (const root of observedRoots) { removeStyleById(root, STYLE_IDS.THEME); removeStyleById(root, STYLE_IDS.BIDI); removeStyleById(root, STYLE_IDS.FONT); }
    if (fontLoadedFace && document.fonts?.has(fontLoadedFace)) try { document.fonts.delete(fontLoadedFace); } catch {}
    for (const e of [...trackedStyledEls]) {
      if (e?.isConnected) {
        unwrapMixedLines(e); clearPreservedInsets(e);
        if (styledByScript.has(e)) { setStyles(e, { direction: null, 'text-align': null, 'unicode-bidi': null }); styledByScript.delete(e); }
        if (origDirMap.has(e)) { const o = origDirMap.get(e); if (o === null) e.removeAttribute('dir'); else e.setAttribute('dir', o); origDirMap.delete(e); }
      }
      trackedStyledEls.delete(e);
    }
    for (const e of [...trackedFontEls]) {
      if (e?.isConnected) { if (e.style.getPropertyValue('font-family').includes(FONT_FAMILY_NAME)) e.style.removeProperty('font-family'); e.removeAttribute('data-bidi-fa'); }
      trackedFontEls.delete(e);
    }
    for (const e of document.querySelectorAll('[data-bidi-fa]')) e.removeAttribute('data-bidi-fa');
    dirtyElements.clear(); pendingSettleNodes.clear(); pendingSettleFullScan = false; flushScheduled = false;
    if (flushRafId !== null) cancelAnimationFrame(flushRafId); flushRafId = null;
    clearTimeout(flushTimerId); flushTimerId = null; clearTimeout(settleTimer); settleTimer = null;
  }

  function queueWithAncestors(elNode) {
    if (!state.active) return;
    for (let c = elNode, d = 0; c?.nodeType === 1 && d < 10; c = c.parentElement, d++) {
      if (c.tagName === 'BODY' || c.tagName === 'HTML') break;
      dirtyElements.add(c);
    }
  }

  function scheduleSettleScan(full = false, target = null) {
    if (!state.active) return;
    if (full) pendingSettleFullScan = true; else if (target?.nodeType === 1) pendingSettleNodes.add(target);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (!state.active) return;
      injectScopedStyles(document);
      const doFull = pendingSettleFullScan || pendingSettleNodes.size > 25, nodes = [...pendingSettleNodes];
      pendingSettleFullScan = false; pendingSettleNodes.clear();
      if (doFull) { if (document.body) scanSubtree(document.body, true); return; }
      for (const n of nodes) if (n.isConnected && !isIgnoredElement(n) && isActiveElement(n)) scanSubtree(n, true);
    }, 250);
  }

  function scheduleFlush() {
    if (flushScheduled || !state.active) return;
    flushScheduled = true;
    const flush = () => {
      flushScheduled = false; flushRafId = null; flushTimerId = null;
      if (!state.active) return dirtyElements.clear();
      const batch = [...dirtyElements]; dirtyElements.clear();
      for (const e of batch) processElement(e, false);
    };
    if (document.hidden) flushTimerId = setTimeout(flush, 50); else flushRafId = requestAnimationFrame(flush);
  }

  const getLabel = (e) => e ? [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('mattooltip'), e.getAttribute('iconname'), e.getAttribute('data-test-id'), e.textContent].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().toLowerCase() : '';
  const isElementUsable = (e) => Boolean(e && e.isConnected && !e.disabled && e.getAttribute('aria-disabled') !== 'true');
  const isExcludedNativeShellCandidate = (e) => !e || e.nodeType !== 1 || Boolean(e.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper, ms-library, ms-library-table, .cdk-overlay-container, ms-run-settings, ms-prompt-run-settings, ms-right-side-panel`));

  function getNonIconText(elNode) {
    if (!elNode) return '';
    const chunks = [];
    const walker = document.createTreeWalker(elNode, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (!n.nodeValue?.trim() || n.parentElement?.closest(ICON_ONLY_SELECTOR)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    let curr; while ((curr = walker.nextNode())) chunks.push(curr.nodeValue.replace(/\s+/g, ' ').trim());
    return chunks.join(' ').replace(/\s+/g, ' ').trim();
  }

  function extractModelDisplayName(btn) {
    if (!btn) return '';
    const chunks = [];
    const walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        const t = n.nodeValue?.replace(/\s+/g, ' ').trim() || '';
        return (!t || n.parentElement?.closest(ICON_ONLY_SELECTOR) || /^(?:arrow_drop_down|keyboard_arrow_down|expand_more|unfold_more|chevron_right)$/i.test(t)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    let c; while ((c = walker.nextNode())) chunks.push(c.nodeValue.replace(/\s+/g, ' ').trim());
    if (!chunks.length) return '';
    const isSlug = (s) => /^(?:models\/)?(?:gemini|gemma|learnlm|imagen|veo|lyria)-[a-z0-9._-]+$/i.test(s) || /^[a-z0-9]+(?:-[a-z0-9.]+){2,}$/.test(s);
    const filtered = chunks.some((x) => !isSlug(x) && !/^(?:new|preview|experimental|beta)$/i.test(x)) ? chunks.filter((x) => !isSlug(x)) : chunks;
    return (filtered[0] || chunks[0]).replace(/\s+/g, ' ').trim();
  }

  function extractModelId(btn) {
    if (!btn) return '';
    const slug = btn.querySelector('[data-test-id="model-name"]')?.textContent?.trim().toLowerCase();
    if (slug) return slug;
    return extractModelDisplayName(btn).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '');
  }

  function setNativeInputValue(elNode, value) {
    if (!elNode) return false;
    const proto = elNode.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    try { const d = Object.getOwnPropertyDescriptor(proto, 'value'); if (d?.set) d.set.call(elNode, value); else elNode.value = value; } catch { elNode.value = value; }
    try { elNode.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: value })); } catch { elNode.dispatchEvent(new Event('input', { bubbles: true, composed: true })); }
    elNode.dispatchEvent(new Event('change', { bubbles: true })); elNode.dispatchEvent(new Event('blur', { bubbles: true }));
    return true;
  }

  function isSwitchChecked(btn) {
    if (!btn) return null;
    if (btn.tagName === 'INPUT') return Boolean(btn.checked);
    const a = btn.getAttribute('aria-checked');
    if (a === 'true') return true; if (a === 'false') return false;
    const inner = btn.querySelector('input[type="checkbox"], button[role="switch"]');
    if (inner && inner !== btn) return isSwitchChecked(inner);
    return btn.classList.contains('mdc-switch--selected') || btn.classList.contains('mat-mdc-slide-toggle-checked');
  }

  function normalizeSwitchControl(e) {
    if (!e) return null;
    if (e.matches('button[role="switch"], input[type="checkbox"]')) return e;
    const inner = e.querySelector('button[role="switch"], mat-slide-toggle button, input[type="checkbox"]');
    if (inner) return inner;
    return e.closest('.settings-item, mat-list-item, .setting-row, div, section')?.querySelector('button[role="switch"], mat-slide-toggle button, input[type="checkbox"]') || null;
  }

  function findToolSwitch(primarySel, keywords, excludes = []) {
    const scope = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel') || document.body;
    if (!scope) return null;
    if (primarySel) for (const h of scope.querySelectorAll(primarySel)) { const c = normalizeSwitchControl(h); if (c) return c; }
    for (const r of scope.querySelectorAll('button[role="switch"], mat-slide-toggle, [role="switch"]')) {
      if (r.closest('ms-google-maps-grounding, [data-test-id="mapsAsAToolTooltip"]')) continue;
      const t = getLabel(r.closest('.settings-item, mat-list-item, .setting-row, div, section') || r.parentElement || r);
      if (!excludes.some((x) => t.includes(x)) && keywords.some((k) => t.includes(k))) return normalizeSwitchControl(r) || r;
    }
    return null;
  }

  const isRunSettingsMounted = () => { const p = document.querySelector('ms-run-settings, ms-prompt-run-settings'); if (!p?.isConnected) return false; const r = p.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  function ensureRunSettingsMounted() {
    if (isRunSettingsMounted()) return true;
    const now = performance.now();
    if (now - state.lastRunSettingsClickTs < 350) return false;
    const toggle = document.querySelector('button[aria-label="Toggle run settings panel"]') ||
      [...document.querySelectorAll('button[aria-label*="run settings" i]')].find((b) => !/close/i.test(b.getAttribute('aria-label') || '')) ||
      [...document.querySelectorAll('ms-toolbar button, ms-playground-toolbar button, ms-header-root button, button')].find((b) => !b.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-chat-turn, ms-prompt-box`) && (b.getAttribute('iconname') || b.querySelector('mat-icon, .google-symbols, .material-symbols-outlined')?.textContent || '').trim().toLowerCase() === 'tune');
    if (toggle && isElementUsable(toggle)) { state.lastRunSettingsClickTs = now; state.runSettingsOpenedByScript = true; toggle.click(); return isRunSettingsMounted(); }
    return false;
  }

  const getThinkingDisplayText = (ctrl) => { if (!ctrl) return ''; const v = ctrl.querySelector('.mat-mdc-select-value-text, .mat-mdc-select-min-line, [class*="select-value"]'); return (v ? getNonIconText(v) : getNonIconText(ctrl)).replace(/\s+/g, ' ').trim(); };
  const getOptionText = (opt) => { if (!opt) return ''; const p = opt.querySelector('.mdc-list-item__primary-text'); return ((p ? getNonIconText(p) : getNonIconText(opt)) || opt.textContent || '').replace(/\s+/g, ' ').trim(); };

  function detectNativeLeftNavbar() {
    if (state.nativeRefs.navbarEl?.isConnected) return state.nativeRefs.navbarEl;
    const direct = document.querySelector('ms-navbar, ms-navbar-v2, ms-left-nav, ms-navigation-drawer, mat-sidenav, .mat-drawer');
    if (direct && !isExcludedNativeShellCandidate(direct)) { direct.setAttribute(NATIVE_NAV_ATTR, '1'); return (state.nativeRefs.navbarEl = direct); }
    for (const elNode of document.querySelectorAll('nav, aside, [role="navigation"], ms-app [class*="nav" i], ms-app [class*="sidebar" i], ms-app [class*="drawer" i]')) {
      if (isExcludedNativeShellCandidate(elNode) || elNode.querySelector('ms-chat-session, ms-prompt-switcher, ms-chat-turn, ms-prompt-box, ms-library, [role="main"]')) continue;
      const t = (elNode.textContent || '').replace(/\s+/g, ' ');
      if (!(/\bPlayground\b/i.test(t) && /\b(History|Gallery|My apps|Google AI Studio)\b/i.test(t))) continue;
      let target = elNode;
      while (target.parentElement && target.parentElement !== document.body && !target.parentElement.matches('ms-app') && !target.parentElement.querySelector('ms-chat-session, ms-prompt-switcher, ms-chat-turn, ms-prompt-box, ms-library, [role="main"]')) {
        const pr = target.parentElement.getBoundingClientRect();
        if (pr.width > 420 && pr.width > window.innerWidth * 0.45) break;
        target = target.parentElement;
      }
      target.setAttribute(NATIVE_NAV_ATTR, '1'); return (state.nativeRefs.navbarEl = target);
    }
    return null;
  }

  function detectNativePromptToolbar() {
    if (state.nativeRefs.toolbarEl?.isConnected) return state.nativeRefs.toolbarEl;
    const direct = document.querySelector('ms-toolbar, ms-playground-toolbar, ms-prompt-toolbar, ms-prompt-header');
    if (direct && !isExcludedNativeShellCandidate(direct)) { direct.setAttribute(NATIVE_TOOLBAR_ATTR, '1'); return (state.nativeRefs.toolbarEl = direct); }
    for (const cand of document.querySelectorAll('ms-prompt-switcher header, ms-prompt-renderer header, ms-chunk-editor header, ms-chat-session header, ms-prompt-switcher [role="banner"], ms-prompt-switcher [class*="toolbar" i], ms-prompt-switcher [class*="header" i], ms-chunk-editor [class*="toolbar" i], ms-chunk-editor [class*="header" i], ms-chat-session [class*="toolbar" i]')) {
      if (isExcludedNativeShellCandidate(cand) || cand.closest(`[${NATIVE_NAV_ATTR}="1"], ms-navbar, ms-navbar-v2`) || cand.querySelector('ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper, ms-autoscroll-container, ms-library')) continue;
      const r = cand.getBoundingClientRect(); if (r.height > 120 || r.top > 180) continue;
      const hasTok = Boolean(cand.querySelector('ms-token-count, [class*="token-count" i]') || /\b\d[\d,]*\s*tokens?\b/i.test(cand.textContent || ''));
      const sigs = [...cand.querySelectorAll('button, a[role="button"]')].filter((b) => /\b(share|save|more_vert|compare|split|menu|untitled|edit)\b/i.test(getLabel(b))).length;
      if (hasTok || sigs >= 2) { cand.setAttribute(NATIVE_TOOLBAR_ATTR, '1'); return (state.nativeRefs.toolbarEl = cand); }
    }
    return null;
  }

  const ZERO_STATE_STOP = 'app-root,ms-app,.banner-and-app-container,.makersuite-layout,.layout-wrapper,.layout-main,.router-outlet-wrapper,ms-prompt-renderer,ms-prompt-switcher,ms-chunk-editor,section.chunk-editor-main,.chat-container,.chat-view-container,ms-chat-session,ms-autoscroll-container,.chat-session-content,footer,ms-library,ms-library-table';
  function detectAndHideZeroStateShowcase() {
    if (!state.active || !isNewChatRoute() || document.querySelector('ms-chat-turn')) return;
    const scope = document.querySelector('.chat-view-container, ms-chat-session, ms-prompt-switcher'); if (!scope) return;
    const isProt = (e) => !e || e === document.body || e === document.documentElement || e.matches(ZERO_STATE_STOP) || Boolean(e.querySelector('ms-autoscroll-container, ms-chat-session, ms-prompt-box, ms-prompt-input-wrapper, ms-chat-turn, footer, textarea, [contenteditable="true"]'));
    const mark = (n) => { if (isProt(n)) return; let t = n; while (t.parentElement && t.parentElement !== scope && !isProt(t.parentElement)) t = t.parentElement; if (!isProt(t)) t.setAttribute(ZERO_STATE_ATTR, '1'); };
    for (const n of scope.querySelectorAll('[class*="zero-state" i], [class*="showcase" i], [class*="suggestion" i], [class*="hero" i], [class*="starter" i], ms-app-card')) if (!isExcludedNativeShellCandidate(n)) mark(n);
    for (const n of scope.querySelectorAll('h1,h2,h3,p,span,a,div')) {
      if (isExcludedNativeShellCandidate(n) || n.closest(`[${ZERO_STATE_ATTR}="1"], [${NATIVE_TOOLBAR_ATTR}="1"], [${NATIVE_NAV_ATTR}="1"]`) || isProt(n)) continue;
      const t = (n.textContent || '').trim();
      if (t && t.length <= 160 && /^(?:Build with Gemini|Review my code before I ship it|Interactive Data Dashboard|E-commerce Landing Page|Event Landing Page)/i.test(t)) mark(n);
    }
  }

  function detectAndHideStrayRightArrow() {
    if (!state.active || isLibraryRoute()) return;
    const minRight = window.innerWidth - 96, maxBottom = window.innerHeight + 2;
    const ARROW_RE = /^(?:keyboard_arrow_down|keyboard_arrow_up|expand_more|expand_less|arrow_downward|arrow_upward|stat_minus_1|south|north|chevron_right|chevron_left|\u2304|\u25be|\u25bc|\u2228|\u02c5|\u203a|\u2039)$/i;
    for (const node of document.querySelectorAll('button,[role="button"],mat-icon,.google-symbols,.material-symbols-outlined,.material-symbols-rounded,.material-symbols-sharp,.material-icons,svg,span,i')) {
      if (node.hasAttribute(STRAY_ARROW_ATTR) || isExcludedNativeShellCandidate(node) || node.closest(`footer,ms-chat-turn,ms-prompt-box,ms-prompt-box-tools,ms-horizontal-scroll,button[id^="scrollbar-item-"],[${NATIVE_NAV_ATTR}="1"],[${NATIVE_TOOLBAR_ATTR}="1"],[${ZERO_STATE_ATTR}="1"],[${STRAY_ARROW_ATTR}="1"],.shr-bb-shr-cb`)) continue;
      const r = node.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.width > 64 || r.height > 64 || r.right < minRight || r.top <= 48 || r.bottom > maxBottom) continue;
      const parentBtn = node.matches('button,[role="button"]') ? node : node.closest('button,[role="button"]');
      if (parentBtn && parentBtn !== node && (parentBtn.matches('button[id^="scrollbar-item-"]') || parentBtn.closest('footer,ms-chat-turn,ms-prompt-box,ms-prompt-box-tools,ms-horizontal-scroll') || isExcludedNativeShellCandidate(parentBtn))) continue;
      const target = parentBtn || node, tr = target.getBoundingClientRect();
      if (tr.width > 64 || tr.height > 64) continue;
      const raw = (target.textContent || '').replace(/\s+/g, ' ').trim(), nonIcon = getNonIconText(target);
      const isArrow = raw !== '' && ARROW_RE.test(raw);
      if (nonIcon !== '' && !ARROW_RE.test(nonIcon)) continue;
      const hint = /\b(scroll|bottom|jump|arrow|chevron|down|collapse|expand)\b/i.test(`${getLabel(target)} ${target.className || ''}`);
      const inBar = Boolean(target.closest('ms-items-scrollbar, ms-prompt-scrollbar'));
      if (inBar && (target.querySelector('.items-scrollbar-dot,.scrollbar-handle,.scrollbar-line,[class*="dot" i]') || (!isArrow && !hint && raw !== ''))) continue;
      if (isArrow || hint || (/(?:Symbols|Icons)/i.test(getComputedStyle(node).fontFamily || '') && raw !== '') || ((target.matches('svg') || target.querySelector('svg')) && nonIcon === '') || (inBar && raw === '')) {
        target.setAttribute(STRAY_ARROW_ATTR, '1');
      }
    }
  }

  function detectAndStyleRateLimitCards() {
    if (!state.active || isLibraryRoute()) return;
    const scope = document.querySelector('ms-chat-session, .chat-container'); if (!scope) return;
    for (const n of scope.querySelectorAll('h1,h2,h3,h4,p,div,span')) {
      if (n.closest(`ms-chat-turn,ms-prompt-box,#${UI_IDS.TOPBAR},.ais-popover,[${RATE_LIMIT_ATTR}="1"]`) || n.children.length > 3) continue;
      const txt = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 180 || !/(?:Upgrade to go further with Gemini|reached your daily limit for this model)/i.test(txt)) continue;
      let card = n.parentElement;
      while (card && card !== scope && card !== document.body && !card.matches('.chat-session-content,ms-autoscroll-container,ms-chat-session,.chat-view-container')) {
        const hasCta = [...card.querySelectorAll('a,button')].some((b) => /\bcontinue to upgrade\b|\bupgrade\b/i.test(getLabel(b)));
        if (hasCta && (card.textContent || '').length < 480) {
          card.setAttribute(RATE_LIMIT_ATTR, '1');
          for (const cta of card.querySelectorAll('a,button')) if (/\bcontinue to upgrade\b|\bupgrade\b/i.test(getLabel(cta))) cta.setAttribute(RATE_LIMIT_CTA_ATTR, '1');
          break;
        }
        card = card.parentElement;
      }
    }
  }

  function syncLibraryFlexAncestors() {
    if (!isLibraryRoute()) { for (const e of document.querySelectorAll(`[${LIBRARY_FLEX_ATTR}]`)) e.removeAttribute(LIBRARY_FLEX_ATTR); return; }
    const lib = document.querySelector('ms-library'); if (!lib) return;
    for (let c = lib.parentElement; c && c !== document.body && !c.matches('.router-outlet-wrapper'); c = c.parentElement) setAttrIfChanged(c, LIBRARY_FLEX_ATTR, '1');
  }

  function findNativeSystemInstructionsTextarea() {
    for (const ta of document.querySelectorAll('ms-system-instructions textarea, ms-system-instructions-panel textarea, ms-sliding-right-panel textarea, .cdk-overlay-container textarea, [role="dialog"] textarea, mat-dialog-container textarea, ms-right-side-panel textarea, ms-run-settings textarea, ms-prompt-run-settings textarea')) {
      if (ta.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-prompt-box, ms-prompt-input-wrapper, ms-chat-turn`)) continue;
      const a = (ta.getAttribute('aria-label') || '').toLowerCase(), ph = (ta.getAttribute('placeholder') || '').toLowerCase();
      const ct = (ta.closest('.cdk-overlay-pane,[role="dialog"],mat-dialog-container,ms-right-side-panel')?.textContent || '').toLowerCase();
      if (ta.closest('ms-system-instructions,ms-system-instructions-panel') || a.includes('instruction') || ph.includes('style instructions') || ph.includes('instructions for the model') || (ct.includes('system instructions') && !a.includes('title') && !ph.includes('title'))) return ta;
    }
    return null;
  }

  function findNativeSystemInstructionsOpener() {
    const direct = document.querySelector('button[data-test-system-instructions-card], ms-system-instructions-panel button.system-instructions-card, ms-system-instructions-panel button, ms-system-instructions button, ms-system-instructions-panel [role="button"], button[aria-label*="system instructions" i]');
    if (direct && !direct.closest(`#${UI_IDS.TOPBAR}, .ais-popover, .${UI_IGNORE_CLASS}, ms-prompt-box, ms-chat-turn`)) return direct;
    const scope = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel');
    return scope ? [...scope.querySelectorAll('button,[role="button"]')].find((b) => /system instructions/i.test(getLabel(b))) || null : null;
  }

  function closeNativeSystemInstructionsDrawer(ta) {
    const panel = ta?.closest('ms-sliding-right-panel,.cdk-overlay-pane,[role="dialog"],mat-dialog-container,ms-system-instructions,ms-system-instructions-panel') ||
      document.querySelector('ms-system-instructions-panel ms-sliding-right-panel:not(:empty), ms-system-instructions ms-sliding-right-panel:not(:empty)');
    if (panel) {
      const closeBtn = panel.querySelector('button.back-button, button[aria-label*="close" i], button[aria-label*="back" i], button[aria-label*="done" i]') ||
        [...panel.querySelectorAll('button')].find((b) => {
          const ic = (b.getAttribute('iconname') || b.querySelector('mat-icon,.google-symbols,.material-symbols-outlined')?.textContent || '').trim().toLowerCase();
          return ic === 'close' || ic === 'arrow_back' || ic === 'chevron_left' || /\bclose\b|\bback\b/.test(getLabel(b)) || getNonIconText(b).toLowerCase() === 'close';
        });
      if (closeBtn && isElementUsable(closeBtn)) { closeBtn.click(); return; }
    }
    const bd = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop');
    if (bd && ta?.closest('.cdk-overlay-pane')) bd.click(); else dispatchSyntheticEscape();
  }

  function restoreFocusIfLost(prevFocus) {
    const a = document.activeElement;
    if (a && a !== document.body && a.closest?.(`ms-system-instructions-panel,ms-system-instructions,ms-sliding-right-panel,ms-right-side-panel,ms-playground-toolbar,[${NATIVE_TOOLBAR_ATTR}="1"],.cdk-overlay-container`)) try { a.blur(); } catch {}
    if (prevFocus?.isConnected && prevFocus !== document.body && document.activeElement !== prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch {}
  }

  async function syncSystemPromptToNative(text, { onlyIfEmpty = false } = {}) {
    if (!state.active || isLibraryRoute()) return;
    if (state.sysSyncRunning) { state.sysSyncPending = { text, onlyIfEmpty }; return; }
    state.sysSyncRunning = true;
    const token = ++state.sysSyncToken, prevFocus = document.activeElement;
    let didOpen = false, didClose = false, ta = findNativeSystemInstructionsTextarea();
    try {
      document.documentElement?.setAttribute(SYS_SYNC_ATTR, '1');
      if (!ta) {
        ensureRunSettingsMounted();
        let opener = findNativeSystemInstructionsOpener();
        for (let i = 0; !opener && i < 8; i++) { await sleep(35); if (!state.active || token !== state.sysSyncToken) return; opener = findNativeSystemInstructionsOpener(); }
        if (opener && isElementUsable(opener)) {
          opener.click(); didOpen = true; restoreFocusIfLost(prevFocus);
          for (let i = 0; !ta && i < 14; i++) { await sleep(40); if (!state.active || token !== state.sysSyncToken) return; restoreFocusIfLost(prevFocus); ta = findNativeSystemInstructionsTextarea(); }
        }
      }
      if (!state.active || token !== state.sysSyncToken) return;
      if (ta && (!onlyIfEmpty || ta.value.trim() === '')) { state.sysDrawerTa = ta; setNativeInputValue(ta, text); restoreFocusIfLost(prevFocus); }
      if (didOpen) { await sleep(50); if (!state.active || token !== state.sysSyncToken) return; didClose = true; closeNativeSystemInstructionsDrawer(ta); await sleep(60); }
      restoreFocusIfLost(prevFocus);
    } finally {
      if (didOpen && !didClose && state.active) closeNativeSystemInstructionsDrawer(ta);
      document.documentElement?.removeAttribute(SYS_SYNC_ATTR);
      restoreFocusIfLost(prevFocus); requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.sysDrawerTa = null; state.sysSyncRunning = false;
      if (state.sysSyncPending !== null && state.active && token === state.sysSyncToken) {
        const next = state.sysSyncPending; state.sysSyncPending = null; syncSystemPromptToNative(next.text, { onlyIfEmpty: next.onlyIfEmpty });
      }
      flushPendingThinkingProbe();
    }
  }

  async function readSystemPromptFromNativeSilently() {
    if (!state.active || isLibraryRoute() || isAnyProbeBusy() || isNewChatRoute()) return;
    if (state.sysDraftHref === location.href && state.sessionSystemPrompt !== null) return;
    const existing = findNativeSystemInstructionsTextarea();
    if (existing) { state.sessionSystemPrompt = existing.value; state.sysDraftHref = location.href; syncTopbarAndPopover(); return; }
    state.sysSyncRunning = true;
    const token = ++state.sysSyncToken, prevFocus = document.activeElement, targetHref = location.href;
    let didOpen = false, didClose = false, ta = null;
    try {
      document.documentElement?.setAttribute(SYS_SYNC_ATTR, '1');
      ensureRunSettingsMounted();
      let opener = findNativeSystemInstructionsOpener();
      for (let i = 0; !opener && i < 8; i++) { await sleep(35); if (!state.active || location.href !== targetHref || token !== state.sysSyncToken) return; opener = findNativeSystemInstructionsOpener(); }
      if (opener && isElementUsable(opener)) {
        opener.click(); didOpen = true; restoreFocusIfLost(prevFocus);
        for (let i = 0; !ta && i < 14; i++) { await sleep(40); if (!state.active || location.href !== targetHref || token !== state.sysSyncToken) return; restoreFocusIfLost(prevFocus); ta = findNativeSystemInstructionsTextarea(); }
      }
      if (ta && state.sysDraftHref !== targetHref) { state.sysDrawerTa = ta; state.sessionSystemPrompt = ta.value; state.sysDraftHref = targetHref; }
      if (didOpen) { await sleep(40); if (!state.active || token !== state.sysSyncToken) return; didClose = true; closeNativeSystemInstructionsDrawer(ta); await sleep(55); }
    } finally {
      if (didOpen && !didClose && state.active) closeNativeSystemInstructionsDrawer(ta);
      document.documentElement?.removeAttribute(SYS_SYNC_ATTR);
      restoreFocusIfLost(prevFocus); requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.sysDrawerTa = null; state.sysSyncRunning = false;
      if (state.sysSyncPending !== null && state.active && token === state.sysSyncToken) {
        const next = state.sysSyncPending; state.sysSyncPending = null; syncSystemPromptToNative(next.text, { onlyIfEmpty: next.onlyIfEmpty });
      }
      syncTopbarAndPopover();
      flushPendingThinkingProbe();
    }
  }

  function scheduleDebouncedSystemPromptSync(text) {
    clearTimeout(state.sysSyncDebounceTimer);
    state.sysSyncDebounceTimer = setTimeout(() => { state.sysSyncDebounceTimer = null; if (state.active) syncSystemPromptToNative(text).then(() => scheduleMoreSaveProbe(600)); }, 450);
  }

  function findToolbarOrMenuControls() {
    const refs = state.nativeRefs, navbar = detectNativeLeftNavbar(), toolbar = detectNativePromptToolbar();
    const header = document.querySelector('ms-header-root, ms-header'), runSettings = document.querySelector('ms-run-settings, ms-prompt-run-settings, ms-right-side-panel');
    refs.modelBtn = document.querySelector('ms-model-selector button.model-selector-card, ms-model-selector button, ms-model-selector-v3 button, ms-model-selector-two-column button') ||
      (runSettings ? [...runSettings.querySelectorAll('button')].find((b) => /\bgemini\b|\bmodel\b/i.test(getLabel(b)) && !b.closest(`#${UI_IDS.TOPBAR}`)) : null) || null;
    const btns = [], seen = new Set();
    const add = (r) => { if (!r) return; for (const b of r.querySelectorAll('button,a[role="button"]')) { if (!seen.has(b) && !b.closest(`#${UI_IDS.TOPBAR},.ais-popover,.${UI_IGNORE_CLASS},ms-chat-turn,ms-prompt-box,ms-prompt-input-wrapper`) && !(navbar?.contains(b))) { seen.add(b); btns.push(b); } } };
    add(toolbar); add(header); for (const eb of document.querySelectorAll('ms-prompt-switcher header, ms-chunk-editor header, ms-chat-session header')) add(eb);
    refs.saveBtn = btns.find((b) => b.matches('button[data-test-manual-save], button.save-button, button[aria-label="Save prompt"]')) || btns.find((b) => b.closest('.save-button')) ||
      btns.find((b) => { const l = getLabel(b); return !/\b(?:make\s+a\s+copy|copy|save\s+as\s+default|saved\s+in)\b/i.test(l) && /\b(?:save(?:\s+prompt|\s+changes|\s+to\s+drive)?|saving(?:\s+to\s+drive)?|saved(?:\s+to\s+drive)?)\b/i.test(l); }) || null;
    refs.savingIndicator = [...document.querySelectorAll('ms-playground-toolbar .toolbar-saving-indicator, ms-toolbar .toolbar-saving-indicator, ms-playground-toolbar ms-drive-save-indicator, ms-toolbar ms-drive-save-indicator, ms-header ms-drive-save-indicator')].find((e) => !navbar?.contains(e) && !e.closest('.save-button')) || null;
    refs.shareBtn = btns.find((b) => /\b(share|ios_share)\b/.test(getLabel(b))) || null;
    refs.moreBtn = btns.find((b) => (b.getAttribute('iconname') || b.querySelector('mat-icon,.google-symbols,.material-symbols-outlined')?.textContent || '').trim().toLowerCase() === 'more_vert' || /more (actions|options)/i.test(b.getAttribute('aria-label') || '')) || null;
    refs.tokenEl = [...document.querySelectorAll('ms-token-count span, ms-token-count h3, ms-token-count, [class*="token-count" i]')].find((e) => !e.closest(`ms-chat-bottom-overlay,#${UI_IDS.TOPBAR},.ais-popover,.${UI_IGNORE_CLASS},[${NATIVE_NAV_ATTR}="1"]`) && e.textContent.trim()) ||
      (toolbar ? [...toolbar.querySelectorAll('span,div,h3')].find((e) => e.children.length <= 1 && /\b\d[\d,]*(?:\s*\/\s*[\d,]+)?\s*tokens?\b/i.test(e.textContent || '')) : null) || null;
    refs.sysPromptTa = findNativeSystemInstructionsTextarea();
    refs.groundingBtn = findToolSwitch('[data-test-id="searchAsAToolTooltip"]', ['grounding with google', 'google search', 'search as a tool'], ['google maps', 'maps']);
    refs.urlContextBtn = findToolSwitch('ms-browse-as-a-tool, [data-test-id="browseAsAToolTooltip"], [data-test-id*="urlContext" i]', ['url context', 'browse the url', 'browse as a tool'], ['google maps']);
    refs.thinkingSelect = document.querySelector('ms-thinking-level-setting mat-select, ms-thinking-level-setting [role="combobox"], ms-thinking-budget-setting mat-select, ms-thinking-budget-setting [role="combobox"]') || null;
    refs.thinkingBudgetEl = document.querySelector('ms-thinking-budget-setting') || null;
  }

  function getSelectOptionsFromDom(sel) {
    const panelId = sel?.getAttribute('aria-controls') || sel?.getAttribute('aria-owns') || '';
    if (panelId) {
      const panel = document.getElementById(panelId.split(/\s+/)[0]);
      if (panel) { const o = [...panel.querySelectorAll('mat-option,[role="option"]')]; if (o.length) return o; }
    }
    return [...document.querySelectorAll('.cdk-overlay-container .mat-mdc-select-panel mat-option, .cdk-overlay-container [role="listbox"] [role="option"]')];
  }

  function closeMatSelectOverlay(sel) {
    const c = document.querySelector('.cdk-overlay-container'), bds = c ? [...c.querySelectorAll('.cdk-overlay-backdrop')] : [];
    if (bds.length && c.querySelector('.mat-mdc-select-panel,[role="listbox"]')) bds.at(-1).click();
    if (sel?.getAttribute('aria-expanded') === 'true') (sel.querySelector('.mat-mdc-select-trigger') || sel).click();
    if (c?.querySelector('.mat-mdc-select-panel,[role="listbox"]')) dispatchSyntheticEscape(sel);
  }

  async function openNativeMatSelect(sel, isStillValid) {
    const trigger = sel.querySelector('.mat-mdc-select-trigger') || sel;
    const poll = async (tries, ms) => { for (let i = 0; i < tries; i++) { await sleep(ms); if (!isStillValid()) return []; const o = getSelectOptionsFromDom(sel); if (o.length) return o; } return []; };
    if (sel.getAttribute('aria-expanded') === 'true') { const ex = getSelectOptionsFromDom(sel); if (ex.length) return ex; }
    trigger.click(); let opts = await poll(6, 30); if (opts.length || !isStillValid()) return opts;
    if (trigger !== sel) { sel.click(); opts = await poll(6, 30); if (opts.length || !isStillValid()) return opts; }
    try { sel.focus({ preventScroll: true }); } catch {}
    sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, which: 40, bubbles: true, cancelable: true }));
    return poll(8, 35);
  }

  function flushPendingThinkingProbe() {
    if (!state.active || !state.settingsOpen || !state.thinkingProbePending || isLibraryRoute() || isAnyProbeBusy()) return;
    state.thinkingProbePending = false;
    probeThinkingOptionsSilently();
  }

  function extractEnabledOptionLabels(optionNodes) {
    const labels = [];
    for (const opt of optionNodes) {
      if (opt.classList.contains('mdc-list-item--disabled') || opt.getAttribute('aria-disabled') === 'true') continue;
      const t = getOptionText(opt);
      if (t && !labels.includes(t)) labels.push(t);
    }
    return labels;
  }

  async function probeThinkingOptionsSilently() {
    if (!state.active || isLibraryRoute()) return false;
    if (isAnyProbeBusy()) { state.thinkingProbePending = true; return false; }
    findToolbarOrMenuControls();
    const sel = state.nativeRefs.thinkingSelect, modelId = extractModelId(state.nativeRefs.modelBtn) || '__default__';
    if (!sel || !isElementUsable(sel)) {
      state.thinkingOptions = []; state.thinkingOptionsModelId = modelId;
      state.thinkingProbePending = !state.nativeRefs.thinkingBudgetEl && !isRunSettingsMounted();
      syncThinkingUi(); return false;
    }
    state.thinkingSyncRunning = true;
    const token = ++state.thinkingSyncToken, prevFocus = document.activeElement, valid = () => state.active && token === state.thinkingSyncToken;
    let labels = [];
    try {
      document.documentElement?.setAttribute(THINKING_SYNC_ATTR, '1');
      const optionNodes = await openNativeMatSelect(sel, valid);
      if (!valid()) return false;
      labels = extractEnabledOptionLabels(optionNodes);
      if (labels.length) {
        state.thinkingOptions = labels; state.thinkingOptionsModelId = modelId;
        state.thinkingProbeFailedFor = ''; state.thinkingProbeRetries = 0; state.thinkingProbePending = false;
      } else if (state.thinkingProbeRetries < 2) {
        state.thinkingProbeRetries += 1;
        setTimeout(() => { if (state.active && state.settingsOpen) { state.thinkingProbePending = true; flushPendingThinkingProbe(); } }, 250);
      } else { state.thinkingProbeFailedFor = modelId; state.thinkingProbePending = false; }
      return labels.length > 0;
    } finally {
      closeMatSelectOverlay(sel); await sleep(35);
      document.documentElement?.removeAttribute(THINKING_SYNC_ATTR);
      restoreFocusIfLost(prevFocus); state.thinkingSyncRunning = false; syncThinkingUi();
      if (state.thinkingProbePending && state.settingsOpen && !isAnyProbeBusy()) setTimeout(flushPendingThinkingProbe, 60);
    }
  }

  async function applyThinkingLevelToNative(targetLabel, { savePref = true, modelIdOverride = '' } = {}) {
    if (!state.active || isLibraryRoute() || !targetLabel) return { applied: false, probed: false };
    findToolbarOrMenuControls();
    const sel = state.nativeRefs.thinkingSelect, modelId = modelIdOverride || extractModelId(state.nativeRefs.modelBtn) || '__default__';
    if (savePref && modelId && modelId !== '__default__') { state.prefs.thinkingByModel[modelId] = targetLabel; state.thinkingNote = ''; savePrefsState(); }
    if (!sel || !isElementUsable(sel)) return { applied: false, probed: false };
    if (getThinkingDisplayText(sel).toLowerCase() === targetLabel.toLowerCase()) { syncThinkingUi(); return { applied: true, probed: true }; }
    if (isAnyProbeBusy()) return { applied: false, probed: false };
    state.thinkingSyncRunning = true;
    const token = ++state.thinkingSyncToken, prevFocus = document.activeElement, valid = () => state.active && token === state.thinkingSyncToken;
    let clicked = false, probed = false;
    try {
      document.documentElement?.setAttribute(THINKING_SYNC_ATTR, '1');
      const optionNodes = await openNativeMatSelect(sel, valid);
      if (!valid()) return { applied: false, probed: false };
      if (optionNodes.length) {
        probed = true;
        const labels = extractEnabledOptionLabels(optionNodes);
        if (labels.length) { state.thinkingOptions = labels; state.thinkingOptionsModelId = modelId; state.thinkingProbeFailedFor = ''; state.thinkingProbeRetries = 0; }
      }
      const wanted = targetLabel.trim().toLowerCase();
      const match = optionNodes.find((opt) => !opt.classList.contains('mdc-list-item--disabled') && opt.getAttribute('aria-disabled') !== 'true' && getOptionText(opt).toLowerCase() === wanted);
      if (match) { match.click(); clicked = true; await sleep(50); if (state.active) state.thinkingNote = ''; }
      else if (probed && !savePref) state.thinkingNote = `Saved "${targetLabel}" unavailable; using default.`;
      return { applied: clicked, probed };
    } finally {
      if (!clicked) closeMatSelectOverlay(sel); await sleep(35);
      document.documentElement?.removeAttribute(THINKING_SYNC_ATTR);
      restoreFocusIfLost(prevFocus); state.thinkingSyncRunning = false; syncThinkingUi(); syncTopbarAndPopover();
      if (state.thinkingProbePending && state.settingsOpen && !isAnyProbeBusy()) setTimeout(flushPendingThinkingProbe, 60);
    }
  }

  const hasOpenCdkOverlay = () => { const c = document.querySelector('.cdk-overlay-container'); if (!c) return false; return [...c.querySelectorAll('.cdk-overlay-pane')].some((p) => p.childElementCount > 0 && !p.querySelector('mat-tooltip-component') && p.getBoundingClientRect().width > 60 && p.getBoundingClientRect().height > 60); };
  const hasOpenModelOverlay = () => { const c = document.querySelector('.cdk-overlay-container'); if (!c) return false; return [...c.querySelectorAll('.cdk-overlay-pane')].some((p) => p.querySelector('ms-model-carousel,ms-model-carousel-row,ms-model-selector-two-column,ms-model-category-grid') && p.getBoundingClientRect().width > 0); };
  const hasOpenNativeAccountOverlay = () => { const p = document.querySelector('.cdk-overlay-container .ms-account-switcher-panel'); return Boolean(p && p.getBoundingClientRect().width > 0); };
  const getOpenInlineModelPanels = () => [...document.querySelectorAll('ms-right-side-panel ms-model-selector ms-sliding-right-panel, ms-right-side-panel ms-model-selector-v3 ms-sliding-right-panel, ms-right-side-panel ms-model-selector-two-column ms-sliding-right-panel, ms-right-side-panel ms-sliding-right-panel')].filter((p) => p.childElementCount > 0 && !p.closest('ms-system-instructions-panel,ms-system-instructions'));
  const hasOpenInlineModelPanel = () => getOpenInlineModelPanels().length > 0;

  function updateAnchorVars() {
    const html = document.documentElement; if (!html) return;
    if (ui.modelBtn) { const r = ui.modelBtn.getBoundingClientRect(); if (r.width > 0) html.style.setProperty('--ais-model-left', `${Math.min(Math.max(12, Math.round(r.left)), Math.max(12, window.innerWidth - 392))}px`); }
    if (ui.settingsBtn) { const r = ui.settingsBtn.getBoundingClientRect(); if (r.width > 0) html.style.setProperty('--ais-settings-left', `${Math.min(Math.max(12, Math.round(r.left - 80)), Math.max(12, window.innerWidth - 368))}px`); }
    if (ui.thinkingRow) {
      const r = ui.thinkingRow.getBoundingClientRect();
      if (r.width > 0) {
        const right = Math.round(r.right + 16), fits = right + 280 <= window.innerWidth - 12;
        html.style.setProperty('--ais-thinking-left', `${fits ? right : Math.min(Math.max(12, Math.round(r.left)), Math.max(12, window.innerWidth - 292))}px`);
        html.style.setProperty('--ais-thinking-top', `${fits ? Math.min(Math.max(48, Math.round(r.top - 10)), Math.max(48, window.innerHeight - 240)) : Math.min(Math.max(48, Math.round(r.bottom + 8)), Math.max(48, window.innerHeight - 220))}px`);
      }
    }
  }

  function restoreNativeNavInert() {
    if (state.nativeNavInertEl?.isConnected && state.nativeNavHadInert) state.nativeNavInertEl.setAttribute('inert', '');
    state.nativeNavInertEl = null; state.nativeNavHadInert = false;
  }

  function clearRevealMode() {
    clearTimeout(state.revealTimer); state.revealTimer = null;
    const prev = document.documentElement?.getAttribute(REVEAL_ATTR);
    state.modelRevealOpenedAt = 0; state.accountRevealOpenedAt = 0;
    document.documentElement?.removeAttribute(REVEAL_ATTR);
    if (prev === 'account') restoreNativeNavInert();
  }

  function closeOpenModelPicker() {
    if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model') clearRevealMode();
    for (const p of getOpenInlineModelPanels()) {
      const back = p.querySelector('button.back-button, button[aria-label*="back" i], button[aria-label*="close" i]') ||
        [...p.querySelectorAll('button')].find((b) => /^(arrow_back|close|chevron_left)$/.test((b.getAttribute('iconname') || b.querySelector('mat-icon,.google-symbols,.material-symbols-outlined')?.textContent || '').trim().toLowerCase()));
      if (back && isElementUsable(back)) back.click();
    }
    if (hasOpenModelOverlay()) { const bd = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop'); if (bd) bd.click(); else dispatchSyntheticEscape(); }
  }

  function closeOpenNativeAccountMenu() {
    if (hasOpenNativeAccountOverlay()) { const bd = document.querySelector('.cdk-overlay-container .cdk-overlay-backdrop'); if (bd) bd.click(); else dispatchSyntheticEscape(); }
    if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'account') clearRevealMode(); else restoreNativeNavInert();
  }

  function closeOpenCdkOverlay() {
    const c = document.querySelector('.cdk-overlay-container'); if (!c) return;
    if (![...c.querySelectorAll('.cdk-overlay-pane')].some((p) => p.childElementCount > 0 && !p.querySelector('mat-tooltip-component'))) return;
    const bd = c.querySelector('.cdk-overlay-backdrop'); if (bd) bd.click(); else dispatchSyntheticEscape();
  }

  function openModelPicker() {
    ensureRunSettingsMounted(); findToolbarOrMenuControls();
    const ctrl = state.nativeRefs.modelBtn; if (!ctrl || !isElementUsable(ctrl)) return;
    if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' || hasOpenModelOverlay() || hasOpenInlineModelPanel()) { closeOpenModelPicker(); syncTopbarAndPopover(); return; }
    closeOpenNativeAccountMenu(); updateAnchorVars(); clearRevealMode(); ctrl.click();
    state.revealTimer = setTimeout(() => { state.revealTimer = null; if (!state.active) return; if (!hasOpenModelOverlay()) { state.modelRevealOpenedAt = performance.now(); document.documentElement?.setAttribute(REVEAL_ATTR, 'model'); } syncTopbarAndPopover(); }, 120);
  }

  function openAnchoredThinkingFallback() {
    ensureRunSettingsMounted(); findToolbarOrMenuControls();
    if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'thinking') { clearRevealMode(); syncThinkingUi(); return; }
    updateAnchorVars(); document.documentElement?.setAttribute(REVEAL_ATTR, 'thinking'); syncThinkingUi();
  }

  const findNativeAccountSwitcherButton = () => (detectNativeLeftNavbar() || document).querySelector('ms-account-switcher button.account-switcher-button, #account-switcher-button button, ms-account-switcher button');

  function openNativeAccountMenu() {
    toggleAccountPopover(false); toggleSettingsPopover(false); closeOpenModelPicker();
    const btn = findNativeAccountSwitcherButton(); if (!btn) return;
    const inertEl = btn.closest('[inert]');
    if (inertEl) { state.nativeNavInertEl = inertEl; state.nativeNavHadInert = true; inertEl.removeAttribute('inert'); }
    state.accountRevealOpenedAt = performance.now(); document.documentElement?.setAttribute(REVEAL_ATTR, 'account');
    requestAnimationFrame(() => { if (!state.active) return; btn.click(); setTimeout(() => { if (state.active && !hasOpenNativeAccountOverlay()) clearRevealMode(); }, 450); });
  }

  async function triggerSignOutAll() {
    if (state.signingOut) return;
    state.signingOut = true; clearTimeout(state.signOutTimer);
    state.signOutTimer = setTimeout(() => { state.signingOut = false; }, 4500);
    state.accounts = {}; saveAccountsState(); state.accountManageMode = false; state.signOutConfirmArmed = false; toggleAccountPopover(false);
    const fallbackUrl = `https://accounts.google.com/Logout?continue=${encodeURIComponent('https://aistudio.google.com/')}`;
    const btn = findNativeAccountSwitcherButton(); if (!btn) { location.assign(fallbackUrl); return; }
    const inertEl = btn.closest('[inert]');
    if (inertEl) { state.nativeNavInertEl = inertEl; state.nativeNavHadInert = true; inertEl.removeAttribute('inert'); }
    document.documentElement?.setAttribute(ACCT_SYNC_ATTR, '1');
    try {
      btn.click();
      for (let i = 0; i < 16; i++) {
        await sleep(35);
        const panel = document.querySelector('.cdk-overlay-container .ms-account-switcher-panel, .cdk-overlay-container');
        const hit = panel && [...panel.querySelectorAll('a,button')].find((n) => /\bsign\s*out\b|\blog\s*out\b/i.test(getLabel(n)));
        if (hit) { hit.click(); return; }
      }
    } catch {} finally { document.documentElement?.removeAttribute(ACCT_SYNC_ATTR); restoreNativeNavInert(); }
    location.assign(fallbackUrl);
  }

  function processThinkingBlocks() {
    for (const b of state.autoCollapsedThoughts) if (!b?.isConnected) state.autoCollapsedThoughts.delete(b);
    for (const b of document.querySelectorAll('model-thoughts, ms-thought-chunk, ms-agent-activity-steps')) {
      if (state.autoCollapsedThoughts.has(b) || state.userExpandedThoughts.has(b)) continue;
      const open = b.querySelector('mat-expansion-panel-header[aria-expanded="true"], button[aria-expanded="true"], .natural-trace [aria-expanded="true"]');
      if (open) { state.autoCollapsedThoughts.add(b); open.click(); }
      else if (b.querySelector('mat-expansion-panel-header[aria-expanded="false"], button[aria-expanded="false"], .natural-trace [aria-expanded="false"]')) state.autoCollapsedThoughts.add(b);
    }
  }

  function restoreThinkingBlocks() {
    for (const b of state.autoCollapsedThoughts) {
      if (!b?.isConnected || state.userExpandedThoughts.has(b)) continue;
      b.querySelector('mat-expansion-panel-header[aria-expanded="false"], button[aria-expanded="false"], .natural-trace [aria-expanded="false"]')?.click();
    }
    state.autoCollapsedThoughts.clear();
  }

  function processTurnActionLabels() {
    for (const item of document.querySelectorAll('.actions.hover-or-edit button, .actions-container button, ms-chat-turn-options button, .cdk-overlay-container button.mat-mdc-menu-item, .cdk-overlay-container [role="menuitem"]')) {
      const clean = getNonIconText(item).toLowerCase(), full = (item.textContent || '').trim().toLowerCase();
      if (clean.includes('copy as text') || full.includes('copy as text') || clean.includes('make this an app') || full.includes('make this an app')) {
        if (!state.hiddenActionBtns.has(item)) state.hiddenActionBtns.set(item, { d: item.style.getPropertyValue('display'), p: item.style.getPropertyPriority('display') });
        item.style.setProperty('display', 'none', 'important'); continue;
      }
      const aria = (item.getAttribute('aria-label') || '').toLowerCase();
      if (!state.modifiedCopyBtns.has(item) && (clean.includes('copy as markdown') || full.includes('copy as markdown') || aria.includes('copy as markdown'))) {
        const tns = [], w = document.createTreeWalker(item, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue && /copy\s+as\s+markdown/i.test(n.nodeValue) && !n.parentElement?.closest(ICON_ONLY_SELECTOR)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
        let tn; while ((tn = w.nextNode())) { tns.push({ node: tn, orig: tn.nodeValue }); tn.nodeValue = tn.nodeValue.replace(/copy\s+as\s+markdown/gi, 'Copy'); }
        state.modifiedCopyBtns.set(item, { ha: item.hasAttribute('aria-label'), a: item.getAttribute('aria-label'), ht: item.hasAttribute('title'), t: item.getAttribute('title'), tns });
        if (aria.includes('copy as markdown')) item.setAttribute('aria-label', 'Copy');
        if ((item.getAttribute('title') || '').toLowerCase().includes('copy as markdown')) item.setAttribute('title', 'Copy');
      }
    }
  }

  function restoreTurnActionLabels() {
    for (const [i, o] of state.hiddenActionBtns) if (i?.isConnected) { if (o.d) i.style.setProperty('display', o.d, o.p || ''); else i.style.removeProperty('display'); }
    state.hiddenActionBtns.clear();
    for (const [i, o] of state.modifiedCopyBtns) if (i?.isConnected) {
      if (o.ha) i.setAttribute('aria-label', o.a); else i.removeAttribute('aria-label');
      if (o.ht) i.setAttribute('title', o.t); else i.removeAttribute('title');
      for (const e of o.tns || []) if (e.node?.isConnected) e.node.nodeValue = e.orig;
    }
    state.modifiedCopyBtns.clear();
  }

  function resetPromptHeightIfEmpty() {
    if (!state.active) return;
    for (const elNode of document.querySelectorAll('ms-prompt-box textarea, ms-prompt-input-wrapper textarea, textarea[formcontrolname="promptText"]')) {
      if (elNode.value !== '') continue;
      if (!state.origPromptStyles.has(elNode)) state.origPromptStyles.set(elNode, { h: elNode.style.getPropertyValue('height'), p: elNode.style.getPropertyPriority('height') });
      const h = parseFloat(elNode.style.height), minH = parseFloat(elNode.style.minHeight) || 21;
      if (!Number.isNaN(h) && h > minH + 4) elNode.style.height = elNode.style.minHeight || 'auto';
    }
  }
  function restorePromptHeights() { for (const [e, o] of state.origPromptStyles) if (e?.isConnected) { if (o.h) e.style.setProperty('height', o.h, o.p || ''); else e.style.removeProperty('height'); } state.origPromptStyles.clear(); }
  function schedulePromptHeightReset() { if (!state.active) return; requestAnimationFrame(resetPromptHeightIfEmpty); clearTimeout(heightResetTimer); heightResetTimer = setTimeout(() => { heightResetTimer = null; resetPromptHeightIfEmpty(); }, 120); }

  function getSlotDisplayLabel(slot) {
    const e = state.accounts[String(slot)];
    return e?.custom?.trim() || (e?.captured?.trim() ? stripGmailSuffix(e.captured) || e.captured.trim() : `Account ${slot + 1}`);
  }
  function getSlotInitial(slot) { const ch = [...getSlotDisplayLabel(slot).trim()].find((c) => /[\p{L}\p{N}]/u.test(c)); return ch ? ch.toUpperCase() : String(slot + 1); }

  function tryCaptureActiveAccountLabel() {
    if (!state.active || state.signingOut || state.accountCaptureDoneForHref === location.href) return;
    ensureActiveSlotRegistered();
    const slot = getActiveSlot(), navbar = detectNativeLeftNavbar(), cands = [], seen = new Set();
    const add = (nl) => { for (const e of nl) if (!seen.has(e)) { seen.add(e); cands.push(e); } };
    if (navbar) add(navbar.querySelectorAll('button,a,span,div,img,[aria-label*="@"],[title*="@"]'));
    add(document.querySelectorAll('ms-header-root button[aria-label*="@"], ms-header-root img[alt*="@"], ms-header-root [data-test-id*="account" i], ms-navbar button[aria-label*="@"], ms-navbar [class*="email"], ms-navbar [class*="account"], ms-navbar button[aria-label*="Google Account" i], ms-navbar-v2 button, ms-navbar-v2 [class*="email" i], ms-navbar-v2 [class*="account" i], ms-navbar-v2 [class*="user" i]'));
    let captured = '';
    for (const e of cands) {
      if (e.closest(`#${UI_IDS.TOPBAR},.ais-popover,.${UI_IGNORE_CLASS},ms-chat-turn,ms-prompt-box,ms-library,.cdk-overlay-container`)) continue;
      const attr = [e.getAttribute('aria-label'), e.getAttribute('alt'), e.getAttribute('title')].filter(Boolean).join(' ');
      let m = EMAIL_RE.exec(attr); if (!m && e.children.length <= 3) m = EMAIL_RE.exec(e.textContent || '');
      if (m) { captured = m[0]; break; }
      const ga = /google account:\s*([^(\n]+)/i.exec(attr); if (ga?.[1].trim()) { captured = ga[1].trim(); break; }
    }
    if (captured) {
      state.accountCaptureDoneForHref = location.href;
      const k = String(slot); if (!state.accounts[k]) state.accounts[k] = { captured: '', custom: '' };
      if (state.accounts[k].captured !== captured) { state.accounts[k].captured = captured; saveAccountsState(); renderAccountUi(); }
    }
  }

  function switchToAccountSlot(slot) {
    const keep = state.prefs.keepChat, stripped = stripSlotPrefix(location.pathname);
    location.assign(`${keep && stripped !== '/' ? `/u/${slot}${stripped}` : `/u/${slot}/prompts/new_chat`}${keep ? location.search : ''}`);
  }

  function scheduleNewChatDefaults(delay = 220) {
    if (!state.active || !isNewChatRoute() || document.querySelector('ms-chat-turn')) return;
    const sessionKey = `${location.pathname}${location.search}`, token = state.newChatToken;
    clearTimeout(state.newChatTimer);
    let retries = 0;
    const run = async () => {
      state.newChatTimer = null;
      if (!state.active || !isNewChatRoute() || token !== state.newChatToken || document.querySelector('ms-chat-turn')) return;
      ensureRunSettingsMounted(); findToolbarOrMenuControls();
      const hasSettings = isRunSettingsMounted(), refs = state.nativeRefs, modelId = extractModelId(refs.modelBtn);
      let wait = !hasSettings;
      if (hasSettings && state.newChatToolsAppliedKey !== sessionKey) {
        let ok = true;
        if (state.prefs.groundingDefault !== null) { if (!refs.groundingBtn) ok = false; else if (isSwitchChecked(refs.groundingBtn) !== state.prefs.groundingDefault && isElementUsable(refs.groundingBtn)) refs.groundingBtn.click(); }
        if (state.prefs.urlContextDefault !== null) { if (!refs.urlContextBtn) ok = false; else if (isSwitchChecked(refs.urlContextBtn) !== state.prefs.urlContextDefault && isElementUsable(refs.urlContextBtn)) refs.urlContextBtn.click(); }
        if (ok) state.newChatToolsAppliedKey = sessionKey; else wait = true;
      }
      if (hasSettings && state.newChatSysAppliedKey !== sessionKey) {
        if (state.defaultSystemPrompt !== '') {
          if (isAnyProbeBusy()) wait = true;
          else {
            state.newChatSysAppliedKey = sessionKey; state.sessionSystemPrompt = state.defaultSystemPrompt; state.sysDraftHref = location.href;
            await syncSystemPromptToNative(state.defaultSystemPrompt, { onlyIfEmpty: true });
            if (!state.active || token !== state.newChatToken) return;
          }
        } else state.newChatSysAppliedKey = sessionKey;
      }
      if (hasSettings && modelId) {
        const modelKey = `${sessionKey}|${modelId}`, savedLevel = state.prefs.thinkingByModel[modelId];
        if (!state.newChatAppliedModels.has(modelKey)) {
          if (!savedLevel) state.newChatAppliedModels.add(modelKey);
          else if (!refs.thinkingSelect || isAnyProbeBusy()) wait = true;
          else {
            const res = await applyThinkingLevelToNative(savedLevel, { savePref: false, modelIdOverride: modelId });
            if (!state.active || token !== state.newChatToken) return;
            if (res.probed) state.newChatAppliedModels.add(modelKey); else wait = true;
          }
        }
      } else if (hasSettings) wait = true;
      syncTopbarAndPopover();
      if (wait && retries < 24) { retries += 1; state.newChatTimer = setTimeout(run, 260); }
    };
    state.newChatTimer = setTimeout(run, delay);
  }

  function inspectSaveElement(e) {
    if (!e?.isConnected) return null;
    const aria = (e.getAttribute('aria-label') || '').trim(), tip = (e.getAttribute('mattooltip') || e.getAttribute('title') || '').trim();
    const nonIcon = getNonIconText(e), raw = (e.textContent || '').replace(/\s+/g, ' ').trim();
    const lower = `${aria} ${tip} ${nonIcon} ${raw}`.toLowerCase();
    const ind = e.matches('ms-drive-save-indicator') ? e : e.querySelector('ms-drive-save-indicator,.drive-save-indicator');
    const rot = Boolean(e.querySelector('.indicator.rotate,.rotate,mat-spinner,mat-progress-spinner,[role="progressbar"]') || ind?.querySelector('.indicator.rotate,.rotate'));
    const chk = Boolean(e.querySelector('.check,.indicator.check') || ind?.querySelector('.check') || /\b(?:check|check_circle|cloud_done|task_alt)\b/i.test(raw));
    const usable = isElementUsable(e);
    return { status: (rot || /\bsaving\b/.test(lower)) ? 'saving' : (chk || /\bsaved\b/.test(lower) || !usable) ? 'saved' : 'unsaved', usable, titleText: aria || tip || nonIcon || '' };
  }

  function findMenuSaveItem() {
    const c = document.querySelector('.cdk-overlay-container'); if (!c) return null;
    return c.querySelector('button[data-test-manual-save], button.save-button, .save-button button, button[aria-label="Save prompt"]') ||
      [...c.querySelectorAll('button.mat-mdc-menu-item,[role="menuitem"]')].find((b) => {
        const ni = getNonIconText(b).trim(), l = getLabel(b);
        return !/\b(?:make\s+a\s+copy|copy|save\s+as\s+default|saved\s+in)\b/i.test(`${ni} ${l}`) &&
          (/^(?:save(?:\s+prompt|\s+changes|\s+to\s+drive)?|saving(?:\s+to\s+drive)?|saved(?:\s+to\s+drive)?)$/i.test(ni) || /\b(?:save\s+prompt|saving\s+to\s+drive|saved\s+to\s+drive)\b/i.test(l));
      }) || null;
  }

  const mkSave = (status, text, disabled, unsaved, title) => ({ status, text, disabled, unsaved, title });
  function resolveSaveUiState() {
    const refs = state.nativeRefs, hasTurns = Boolean(document.querySelector('ms-chat-turn')), isEmptyNew = isNewChatRoute() && !hasTurns && !isElementUsable(refs.shareBtn);
    const mapInfo = (info) => {
      if (info.status === 'saving') return mkSave('saving', 'Saving...', true, false, info.titleText || 'Saving to Google Drive...');
      if (info.status === 'unsaved' && info.usable) return mkSave('unsaved', 'Save', false, true, info.titleText || 'Save prompt (unsaved changes)');
      return isEmptyNew ? mkSave('empty', 'Save', true, false, info.titleText || 'Nothing to save yet') : mkSave('saved', 'Saved', true, false, info.titleText || 'Saved to Google Drive');
    };
    if (refs.savingIndicator?.isConnected) {
      const ind = inspectSaveElement(refs.savingIndicator);
      if (ind?.status === 'saving') { state.lastSavingSawActive = true; return mapInfo(ind); }
      if (ind?.status === 'saved' && !refs.saveBtn?.isConnected) return mapInfo(ind);
    } else if (state.lastSavingSawActive) { state.lastSavingSawActive = false; scheduleMoreSaveProbe(300, true); }
    if (refs.saveBtn?.isConnected) { const bi = inspectSaveElement(refs.saveBtn); if (bi) return mapInfo(bi); }
    if (state.probedSaveInfo?.href === location.href && state.probedSaveInfo.status !== 'none') return mapInfo(state.probedSaveInfo);
    return isEmptyNew ? mkSave('empty', 'Save', true, false, 'Nothing to save yet') : (hasTurns || isElementUsable(refs.shareBtn)) ? mkSave('saved', 'Saved', true, false, 'Saved') : mkSave('empty', 'Save', true, false, 'Save prompt');
  }

  function scheduleMoreSaveProbe(delay = 700, force = false) {
    if (!state.active || isLibraryRoute()) return;
    clearTimeout(state.moreProbeTimer);
    state.moreProbeTimer = setTimeout(() => { state.moreProbeTimer = null; probeSaveStateFromMoreMenuSilently(force); }, delay);
  }

  async function probeSaveStateFromMoreMenuSilently(force = false) {
    if (!state.active || isLibraryRoute() || isAnyProbeBusy() || document.documentElement?.hasAttribute(REVEAL_ATTR) || state.settingsOpen || state.accountOpen || hasOpenCdkOverlay()) return;
    findToolbarOrMenuControls();
    const refs = state.nativeRefs; if (refs.saveBtn?.isConnected || refs.savingIndicator?.isConnected || !refs.moreBtn || !isElementUsable(refs.moreBtn)) return;
    const now = performance.now();
    if (!force && now - state.lastMoreProbeTs < 1800) return;
    if (!force && now - state.lastUserInputTs < 650) return scheduleMoreSaveProbe(700, false);
    state.moreProbeRunning = true; state.lastMoreProbeTs = now;
    const token = ++state.moreProbeToken, targetHref = location.href, prevFocus = document.activeElement;
    try {
      document.documentElement?.setAttribute(MORE_SYNC_ATTR, '1'); refs.moreBtn.click(); restoreFocusIfLost(prevFocus);
      let item = null, seen = false;
      for (let i = 0; i < 10; i++) {
        await sleep(35); if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;
        restoreFocusIfLost(prevFocus); item = findMenuSaveItem(); if (item) break;
        if (document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel,.cdk-overlay-container [role="menu"]')) { seen = true; if (i >= 3) break; }
      }
      if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;
      if (item) { const info = inspectSaveElement(item); state.probedSaveInfo = info ? { ...info, href: targetHref, ts: performance.now() } : null; }
      else if (seen) state.probedSaveInfo = { status: 'none', usable: false, titleText: '', href: targetHref, ts: performance.now() };
    } finally {
      if (!document.querySelector('.cdk-overlay-container mat-dialog-container,.cdk-overlay-container [role="dialog"]')) closeOpenCdkOverlay();
      await sleep(45); document.documentElement?.removeAttribute(MORE_SYNC_ATTR);
      restoreFocusIfLost(prevFocus); requestAnimationFrame(() => restoreFocusIfLost(prevFocus));
      state.moreProbeRunning = false; syncTopbarAndPopover();
      if (state.active && location.href === targetHref && state.probedSaveInfo?.status === 'saving' && state.moreProbeSavingRetries < 8) { state.moreProbeSavingRetries += 1; scheduleMoreSaveProbe(650, true); }
      else state.moreProbeSavingRetries = 0;
      flushPendingThinkingProbe();
    }
  }

  async function triggerSaveAction() {
    if (!state.active || isLibraryRoute() || state.moreMenuBusy || state.moreProbeRunning) return;
    findToolbarOrMenuControls();
    const refs = state.nativeRefs;
    if (refs.saveBtn && isElementUsable(refs.saveBtn)) {
      if (inspectSaveElement(refs.saveBtn)?.status === 'unsaved') {
        refs.saveBtn.click(); state.probedSaveInfo = { status: 'saving', usable: false, titleText: 'Saving to Google Drive...', href: location.href, ts: performance.now() };
        syncTopbarAndPopover(); setTimeout(syncTopbarAndPopover, 150); setTimeout(() => scheduleMoreSaveProbe(250, true), 450);
      }
      return;
    }
    if (!refs.moreBtn || !isElementUsable(refs.moreBtn)) return;
    state.moreMenuBusy = true;
    const token = ++state.moreProbeToken, targetHref = location.href, prevFocus = document.activeElement;
    let clicked = false;
    try {
      document.documentElement?.setAttribute(MORE_SYNC_ATTR, '1'); refs.moreBtn.click(); restoreFocusIfLost(prevFocus);
      let item = null;
      for (let i = 0; i < 12; i++) {
        await sleep(35); if (!state.active || location.href !== targetHref || token !== state.moreProbeToken) return;
        restoreFocusIfLost(prevFocus); item = findMenuSaveItem(); if (item) break;
        if (document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel,.cdk-overlay-container [role="menu"]') && i >= 3) break;
      }
      if (!state.active || location.href !== targetHref || token !== state.moreProbeToken || !item) return;
      const info = inspectSaveElement(item);
      if (info?.status === 'unsaved' && info.usable) {
        item.click(); clicked = true; state.moreProbeSavingRetries = 0;
        state.probedSaveInfo = { status: 'saving', usable: false, titleText: 'Saving to Google Drive...', href: targetHref, ts: performance.now() };
        await sleep(70);
      } else if (info) state.probedSaveInfo = { ...info, href: targetHref, ts: performance.now() };
    } finally {
      const hasDialog = Boolean(document.querySelector('.cdk-overlay-container mat-dialog-container,.cdk-overlay-container [role="dialog"]'));
      if (!hasDialog && document.querySelector('.cdk-overlay-container .mat-mdc-menu-panel,.cdk-overlay-container [role="menu"]')) closeOpenCdkOverlay();
      await sleep(45); document.documentElement?.removeAttribute(MORE_SYNC_ATTR);
      if (!hasDialog) { restoreFocusIfLost(prevFocus); requestAnimationFrame(() => restoreFocusIfLost(prevFocus)); }
      state.moreMenuBusy = false; syncTopbarAndPopover();
      if (clicked && !hasDialog) scheduleMoreSaveProbe(500, true);
      flushPendingThinkingProbe();
    }
  }

  const ui = {};
  const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls ? `${UI_IGNORE_CLASS} ${cls}` : UI_IGNORE_CLASS; if (text !== undefined) n.textContent = text; return n; };
  const makeButton = (text, onClick, cls = '') => { const b = el('button', `ais-btn ${cls}`.trim(), text); b.type = 'button'; b.addEventListener('click', onClick); return b; };
  const makeToggleSwitch = (on, aria, onClick) => { const b = el('button', 'ais-switch'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-label', aria); b.setAttribute('aria-checked', on ? 'true' : 'false'); b.append(el('span', 'ais-switch-thumb')); b.addEventListener('click', onClick); return b; };

  function triggerSpaNav(subPath) {
    const slot = getActiveSlot(), full = `${slot === 0 && !ACCOUNT_SLOT_RE.test(location.pathname) ? '' : `/u/${slot}`}${subPath}`;
    const link = [...document.querySelectorAll('ms-navbar a[href], ms-navbar-v2 a[href], mat-sidenav a[href]')].find((a) => { const h = a.getAttribute('href') || ''; return h === full || h.endsWith(subPath); });
    if (link) link.click(); else location.assign(full);
  }

  function toggleSettingsPopover(force) {
    state.settingsOpen = typeof force === 'boolean' ? force : !state.settingsOpen;
    if (state.settingsOpen) {
      state.accountOpen = false; state.signOutConfirmArmed = false; state.thinkingProbeRetries = 0; state.thinkingProbeFailedFor = '';
      closeOpenModelPicker(); closeOpenNativeAccountMenu(); ensureRunSettingsMounted(); updateAnchorVars(); syncTopbarAndPopover();
      state.thinkingProbePending = true;
      if (!isNewChatRoute() && state.sysDraftHref !== location.href) readSystemPromptFromNativeSilently().then(() => flushPendingThinkingProbe());
      else flushPendingThinkingProbe();
    } else if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'thinking') clearRevealMode();
    setAttrIfChanged(ui.settingsPopover, 'data-open', state.settingsOpen ? '1' : '0');
    setAttrIfChanged(ui.settingsBtn, 'data-active', state.settingsOpen ? '1' : '0');
    setAttrIfChanged(ui.accountPopover, 'data-open', '0'); setAttrIfChanged(ui.acctTrigger, 'data-active', '0');
  }

  function toggleAccountPopover(force) {
    state.accountOpen = typeof force === 'boolean' ? force : !state.accountOpen;
    if (state.accountOpen) {
      state.settingsOpen = false; state.resetConfirmArmed = false; state.signOutConfirmArmed = false;
      closeOpenModelPicker(); closeOpenNativeAccountMenu();
      if (document.documentElement?.getAttribute(REVEAL_ATTR) === 'thinking') clearRevealMode();
      ensureActiveSlotRegistered(); renderAccountUi();
    } else { state.signOutConfirmArmed = false; setAttrIfChanged(ui.signOutConfirmBox, 'data-open', '0'); setAttrIfChanged(ui.signOutBtn, 'data-armed', '0'); }
    setAttrIfChanged(ui.accountPopover, 'data-open', state.accountOpen ? '1' : '0');
    setAttrIfChanged(ui.acctTrigger, 'data-active', state.accountOpen ? '1' : '0');
    setAttrIfChanged(ui.settingsPopover, 'data-open', '0'); setAttrIfChanged(ui.settingsBtn, 'data-active', '0');
  }

  function resetAllScriptData(skipConfirm = false) {
    if (!skipConfirm && !window.confirm('Reset all AI Studio userscript data (saved default System Prompt, thinking/tool defaults, and account labels)?')) return;
    try { if (typeof GM_listValues === 'function') for (const k of GM_listValues()) gmDelete(k); else for (const k of Object.values(STORAGE_KEYS)) gmDelete(k); } catch {}
    state.accounts = {}; state.prefs = loadPrefsState(); state.defaultSystemPrompt = ''; state.sessionSystemPrompt = ''; state.sysDraftHref = '';
    state.accountCaptureDoneForHref = ''; state.newChatToolsAppliedKey = ''; state.newChatSysAppliedKey = ''; state.newChatAppliedModels.clear();
    state.thinkingNote = ''; state.thinkingOptions = []; state.thinkingOptionsModelId = ''; state.thinkingProbeFailedFor = '';
    state.resetConfirmArmed = false; state.signOutConfirmArmed = false; state.accountManageMode = false;
    setAttrIfChanged(ui.resetConfirmBox, 'data-open', '0'); setAttrIfChanged(ui.resetDataBtn, 'data-armed', '0');
    setAttrIfChanged(ui.signOutConfirmBox, 'data-open', '0'); setAttrIfChanged(ui.signOutBtn, 'data-armed', '0');
    ensureActiveSlotRegistered(); renderAccountUi(); syncThinkingUi(); syncTopbarAndPopover();
  }

  function updateAccountTriggerOnly() {
    if (!ui.acctTrigger) return;
    const slot = getActiveSlot(), lbl = getSlotDisplayLabel(slot);
    setTextIfChanged(ui.acctAvatarEl, getSlotInitial(slot)); setTextIfChanged(ui.acctTriggerNameEl, lbl);
    const title = `${lbl} (u/${slot})`; if (ui.acctTrigger.title !== title) ui.acctTrigger.title = title;
  }

  function renderAccountUi() {
    updateAccountTriggerOnly(); if (!ui.acctListWrap) return;
    const active = getActiveSlot();
    setTextIfChanged(ui.acctManageBtn, state.accountManageMode ? 'Done' : 'Manage');
    setAttrIfChanged(ui.acctManageBtn, 'data-active', state.accountManageMode ? '1' : '0');
    setAttrIfChanged(ui.keepChatSwitch, 'aria-checked', state.prefs.keepChat ? 'true' : 'false');
    while (ui.acctListWrap.firstChild) ui.acctListWrap.firstChild.remove();
    for (const slot of getSortedAccountSlots()) {
      const k = String(slot), e = state.accounts[k] || { captured: '', custom: '' }, isCur = slot === active, name = getSlotDisplayLabel(slot);
      if (state.accountManageMode) {
        const row = el('div', 'ais-acct-manage-row');
        row.append(el('span', 'ais-muted-note', e.captured ? `u/${slot} (${e.captured})` : `u/${slot} (not captured yet)`));
        const ctrls = el('div', 'ais-acct-manage-controls'), inp = el('input', 'ais-input');
        inp.type = 'text'; inp.placeholder = stripGmailSuffix(e.captured) || `Account ${slot + 1}`; inp.value = e.custom || '';
        inp.addEventListener('input', () => { if (!state.accounts[k]) state.accounts[k] = { captured: '', custom: '' }; state.accounts[k].custom = inp.value; saveAccountsState(); updateAccountTriggerOnly(); });
        const rm = makeButton('Remove', () => { if (isCur) return; delete state.accounts[k]; saveAccountsState(); renderAccountUi(); }, 'ais-btn-danger ais-btn-compact');
        rm.disabled = isCur; if (isCur) rm.title = 'Switch accounts to remove the active slot';
        ctrls.append(inp, rm); row.append(ctrls); ui.acctListWrap.append(row);
      } else {
        const item = el('button', 'ais-acct-item'); item.type = 'button'; item.setAttribute('data-active', isCur ? '1' : '0');
        item.addEventListener('click', () => (isCur ? toggleAccountPopover(false) : switchToAccountSlot(slot)));
        const left = el('div', 'ais-acct-item-left'), meta = el('div', 'ais-acct-item-meta');
        meta.append(el('span', 'ais-acct-item-name', name));
        if (e.captured && e.captured.toLowerCase() !== name.toLowerCase()) meta.append(el('span', 'ais-acct-item-sub', e.captured));
        left.append(el('span', 'ais-acct-avatar', getSlotInitial(slot)), meta);
        item.append(left, el('span', 'ais-acct-slot-badge', isCur ? `u/${slot} (active)` : `u/${slot}`));
        ui.acctListWrap.append(item);
      }
    }
  }

  function syncThinkingUi() {
    if (!ui.thinkingSelect || !ui.thinkingFallbackBtn) return;
    const refs = state.nativeRefs, modelId = extractModelId(refs.modelBtn) || '__default__';
    const hasSel = Boolean(refs.thinkingSelect && isElementUsable(refs.thinkingSelect));
    const cur = hasSel ? getThinkingDisplayText(refs.thinkingSelect) : '';
    const fillSelect = (opts, sig, disabled, selectedVal) => {
      setDisplayIfChanged(ui.thinkingSelect, ''); setDisplayIfChanged(ui.thinkingFallbackBtn, 'none'); ui.thinkingSelect.disabled = disabled;
      if (document.activeElement !== ui.thinkingSelect && ui.thinkingSelect.dataset.aisSig !== sig) {
        while (ui.thinkingSelect.firstChild) ui.thinkingSelect.firstChild.remove();
        for (const [val, txt] of opts) { const o = document.createElement('option'); o.value = val; o.textContent = txt; ui.thinkingSelect.append(o); }
        ui.thinkingSelect.dataset.aisSig = sig;
      }
      if (selectedVal && document.activeElement !== ui.thinkingSelect && ui.thinkingSelect.value !== selectedVal) ui.thinkingSelect.value = selectedVal;
    };
    const showFallback = () => {
      setDisplayIfChanged(ui.thinkingSelect, 'none'); setDisplayIfChanged(ui.thinkingFallbackBtn, '');
      const open = document.documentElement?.getAttribute(REVEAL_ATTR) === 'thinking';
      setTextIfChanged(ui.thinkingFallbackBtn, open ? 'Hide' : 'Configure...');
      setAttrIfChanged(ui.thinkingFallbackBtn, 'data-active', open ? '1' : '0'); ui.thinkingFallbackBtn.disabled = false;
    };
    if (hasSel) {
      if (state.thinkingOptionsModelId === modelId && state.thinkingOptions.length > 0) {
        const opts = [...state.thinkingOptions];
        if (cur && !opts.some((o) => o.toLowerCase() === cur.toLowerCase())) opts.unshift(cur);
        fillSelect(opts.map((l) => [l, l]), opts.join('\0'), false, opts.find((o) => o.toLowerCase() === cur.toLowerCase()) || '');
      } else if (state.thinkingProbeFailedFor === modelId) showFallback();
      else {
        const ph = cur || 'Loading...';
        fillSelect([['', ph]], `__pending__${ph}`, true, '');
        if (state.settingsOpen && !state.thinkingSyncRunning) state.thinkingProbePending = true;
      }
    } else if (refs.thinkingBudgetEl) showFallback();
    else fillSelect([['', 'Not available']], '__none__', true, '');
    if (ui.thinkingNoteEl) { setTextIfChanged(ui.thinkingNoteEl, state.thinkingNote); setDisplayIfChanged(ui.thinkingNoteEl, state.thinkingNote ? '' : 'none'); }
  }

  function syncTopbarAndPopover() {
    if (!state.active || !ui.topbar) return;
    findToolbarOrMenuControls();
    const reveal = document.documentElement?.getAttribute(REVEAL_ATTR);
    if (reveal === 'model' && state.modelRevealOpenedAt > 0 && performance.now() - state.modelRevealOpenedAt > 350 && !hasOpenInlineModelPanel() && !hasOpenModelOverlay()) clearRevealMode();
    else if (reveal === 'account' && state.accountRevealOpenedAt > 0 && performance.now() - state.accountRevealOpenedAt > 350 && !hasOpenNativeAccountOverlay()) clearRevealMode();
    const inLib = isLibraryRoute(), refs = state.nativeRefs;
    setAttrIfChanged(ui.newChatBtn, 'data-active', isNewChatRoute() ? '1' : '0');
    setAttrIfChanged(ui.libraryBtn, 'data-active', inLib ? '1' : '0');
    setDisplayIfChanged(ui.centerZone, inLib ? 'none' : '');
    if (!inLib) {
      const m = extractModelDisplayName(refs.modelBtn);
      setTextIfChanged(ui.modelNameEl, m ? `${m.slice(0, 26)}${m.length > 26 ? '...' : ''}` : 'Model');
      ui.modelBtn.disabled = !refs.modelBtn;
      setAttrIfChanged(ui.modelBtn, 'data-active', (document.documentElement?.getAttribute(REVEAL_ATTR) === 'model' && hasOpenInlineModelPanel()) || hasOpenModelOverlay() ? '1' : '0');
      const su = resolveSaveUiState();
      setTextIfChanged(ui.saveBtn, su.text); ui.saveBtn.disabled = su.disabled;
      setAttrIfChanged(ui.saveBtn, 'data-unsaved', su.unsaved ? '1' : '0');
      if (ui.saveBtn.title !== su.title) ui.saveBtn.title = su.title;
      ui.shareBtn.disabled = !isElementUsable(refs.shareBtn);
      setTextIfChanged(ui.tokenReadout, refs.tokenEl?.textContent.replace(/\s+/g, ' ').trim() || '0 tokens');
    }
    if (state.settingsOpen && !inLib) {
      if (ui.sysPromptTa && document.activeElement !== ui.sysPromptTa && !state.sysSyncRunning && !state.sysSyncDebounceTimer) {
        const val = state.sysDraftHref === location.href && state.sessionSystemPrompt !== null ? state.sessionSystemPrompt : refs.sysPromptTa ? refs.sysPromptTa.value : (isNewChatRoute() ? state.defaultSystemPrompt : '');
        if (ui.sysPromptTa.value !== val) ui.sysPromptTa.value = val;
      }
      setTextIfChanged(ui.sysStatusEl, state.defaultSystemPrompt ? `Default saved (${state.defaultSystemPrompt.length} chars)` : 'No saved default');
      syncThinkingUi();
      setAttrIfChanged(ui.groundingSwitch, 'aria-checked', isSwitchChecked(refs.groundingBtn) ? 'true' : 'false'); ui.groundingSwitch.disabled = !refs.groundingBtn;
      setAttrIfChanged(ui.urlContextSwitch, 'aria-checked', isSwitchChecked(refs.urlContextBtn) ? 'true' : 'false'); ui.urlContextSwitch.disabled = !refs.urlContextBtn;
    }
    updateAccountTriggerOnly();
  }

  function makeToolToggleRow(title, aria, refKey, prefKey) {
    const row = el('div', 'ais-field-row');
    row.append(el('span', 'ais-row-title', title));
    const sw = makeToggleSwitch(false, aria, () => {
      ensureRunSettingsMounted(); findToolbarOrMenuControls();
      const ctrl = state.nativeRefs[refKey]; if (!ctrl || !isElementUsable(ctrl)) return;
      const before = isSwitchChecked(ctrl); ctrl.click();
      setTimeout(() => { const after = isSwitchChecked(state.nativeRefs[refKey]); state.prefs[prefKey] = after !== null ? after : !before; savePrefsState(); syncTopbarAndPopover(); scheduleMoreSaveProbe(600); }, 90);
    });
    row.append(sw);
    return [row, sw];
  }

  function buildTopbarAndPopovers() {
    if (!document.body || document.getElementById(UI_IDS.TOPBAR)) return;
    const topbar = el('div'); topbar.id = UI_IDS.TOPBAR; ui.topbar = topbar;

    const leftZone = el('div', 'ais-zone ais-zone-left');
    ui.newChatBtn = el('button', 'ais-nav-tab', 'New Chat'); ui.newChatBtn.type = 'button'; ui.newChatBtn.addEventListener('click', () => triggerSpaNav('/prompts/new_chat'));
    ui.libraryBtn = el('button', 'ais-nav-tab', 'Library'); ui.libraryBtn.type = 'button'; ui.libraryBtn.addEventListener('click', () => triggerSpaNav('/library'));
    leftZone.append(ui.newChatBtn, ui.libraryBtn);

    const centerZone = el('div', 'ais-zone ais-zone-center'); ui.centerZone = centerZone;
    const cfgCluster = el('div', 'ais-cluster');
    ui.modelBtn = makeButton('', openModelPicker, 'ais-btn-model'); ui.modelBtn.title = 'Switch model';
    ui.modelNameEl = el('span', 'ais-model-name', 'Model'); ui.modelBtn.append(ui.modelNameEl, el('span', 'ais-caret', '\u25be'));
    ui.settingsBtn = makeButton('Settings', () => toggleSettingsPopover(), 'ais-btn-ghost');
    cfgCluster.append(ui.modelBtn, ui.settingsBtn);

    const actCluster = el('div', 'ais-cluster');
    ui.saveBtn = makeButton('Save', () => { triggerSaveAction(); }, 'ais-btn-save');
    ui.shareBtn = makeButton('Share', () => { findToolbarOrMenuControls(); state.nativeRefs.shareBtn?.click(); }, 'ais-btn-ghost');
    actCluster.append(ui.saveBtn, ui.shareBtn);
    ui.tokenReadout = el('span', 'ais-token-readout', '0 tokens');
    centerZone.append(cfgCluster, el('span', 'ais-vsep'), actCluster, el('span', 'ais-vsep'), ui.tokenReadout);

    const rightZone = el('div', 'ais-zone ais-zone-right');
    ui.acctTrigger = makeButton('', () => toggleAccountPopover(), 'ais-btn-acct');
    ui.acctAvatarEl = el('span', 'ais-acct-avatar', '1'); ui.acctTriggerNameEl = el('span', 'ais-acct-trigger-name', 'Account 1');
    ui.acctTrigger.append(ui.acctAvatarEl, ui.acctTriggerNameEl, el('span', 'ais-caret', '\u25be'));
    rightZone.append(ui.acctTrigger);
    topbar.append(leftZone, centerZone, rightZone);

    // Chat Settings popover
    const pop = el('div', 'ais-popover'); pop.id = UI_IDS.SETTINGS_POPOVER; pop.setAttribute('data-open', '0'); ui.settingsPopover = pop;
    const popTitle = el('div', 'ais-pop-title'); popTitle.append(el('span', '', 'Chat Settings'), makeButton('Close', () => toggleSettingsPopover(false), 'ais-btn-ghost ais-btn-compact'));

    const sysField = el('div', 'ais-field'), sysHdr = el('div', 'ais-field-row');
    ui.sysStatusEl = el('span', 'ais-muted-note', ''); sysHdr.append(el('span', 'ais-label', 'System Prompt'), ui.sysStatusEl);
    ui.sysPromptTa = el('textarea', 'ais-textarea'); ui.sysPromptTa.placeholder = 'Enter system prompt...'; ui.sysPromptTa.setAttribute('dir', 'auto');
    ui.sysPromptTa.addEventListener('input', () => { state.sessionSystemPrompt = ui.sysPromptTa.value; state.sysDraftHref = location.href; state.lastUserInputTs = performance.now(); scheduleDebouncedSystemPromptSync(ui.sysPromptTa.value); });
    const applySysText = (t) => { clearTimeout(state.sysSyncDebounceTimer); state.sysSyncDebounceTimer = null; ui.sysPromptTa.value = t; state.sessionSystemPrompt = t; state.sysDraftHref = location.href; syncSystemPromptToNative(t).then(() => scheduleMoreSaveProbe(500)); };
    const sysActs = el('div', 'ais-sys-actions');
    sysActs.append(
      makeButton('Clear', () => applySysText(''), 'ais-btn-compact'),
      makeButton('Use Default', () => applySysText(state.defaultSystemPrompt), 'ais-btn-compact'),
      makeButton('Save as Default', () => { state.defaultSystemPrompt = ui.sysPromptTa.value; gmSet(STORAGE_KEYS.DEFAULT_SYS_PROMPT, state.defaultSystemPrompt); applySysText(state.defaultSystemPrompt); syncTopbarAndPopover(); }, 'ais-btn-compact ais-btn-push')
    );
    sysField.append(sysHdr, ui.sysPromptTa, sysActs);

    const thinkSec = el('div', 'ais-field'), thinkRow = el('div', 'ais-field-row'); ui.thinkingRow = thinkRow;
    ui.thinkingSelect = el('select', 'ais-select ais-select-compact'); ui.thinkingSelect.setAttribute('aria-label', 'Thinking Level');
    ui.thinkingSelect.addEventListener('change', () => {
      const val = ui.thinkingSelect.value; if (!val) return;
      const mid = extractModelId(state.nativeRefs.modelBtn);
      if (isNewChatRoute() && mid) state.newChatAppliedModels.add(`${location.pathname}${location.search}|${mid}`);
      applyThinkingLevelToNative(val, { savePref: true, modelIdOverride: mid });
    });
    ui.thinkingFallbackBtn = makeButton('Configure...', openAnchoredThinkingFallback, 'ais-btn-compact'); setDisplayIfChanged(ui.thinkingFallbackBtn, 'none');
    thinkRow.append(el('span', 'ais-row-title', 'Thinking Level'), ui.thinkingSelect, ui.thinkingFallbackBtn);
    ui.thinkingNoteEl = el('div', 'ais-muted-note', ''); setDisplayIfChanged(ui.thinkingNoteEl, 'none');
    thinkSec.append(thinkRow, ui.thinkingNoteEl);

    const [groundRow, gSw] = makeToolToggleRow('Grounding with Google', 'Grounding with Google Search', 'groundingBtn', 'groundingDefault'); ui.groundingSwitch = gSw;
    const [urlRow, uSw] = makeToolToggleRow('URL Context', 'URL Context', 'urlContextBtn', 'urlContextDefault'); ui.urlContextSwitch = uSw;

    const resetSec = el('div', 'ais-field');
    ui.resetDataBtn = makeButton('Reset Script Data', () => { state.resetConfirmArmed = !state.resetConfirmArmed; setAttrIfChanged(ui.resetDataBtn, 'data-armed', state.resetConfirmArmed ? '1' : '0'); setAttrIfChanged(ui.resetConfirmBox, 'data-open', state.resetConfirmArmed ? '1' : '0'); }, 'ais-btn-danger ais-btn-block');
    ui.resetConfirmBox = el('div', 'ais-confirm-box'); ui.resetConfirmBox.setAttribute('data-open', '0');
    const rActs = el('div', 'ais-confirm-actions');
    rActs.append(makeButton('Cancel', () => { state.resetConfirmArmed = false; setAttrIfChanged(ui.resetDataBtn, 'data-armed', '0'); setAttrIfChanged(ui.resetConfirmBox, 'data-open', '0'); }, 'ais-btn-compact'), makeButton('Confirm Reset', () => resetAllScriptData(true), 'ais-btn-danger ais-btn-compact'));
    ui.resetConfirmBox.append(el('span', 'ais-muted-note', 'Clear all saved script data?'), rActs);
    resetSec.append(ui.resetDataBtn, el('div', 'ais-muted-note', 'Clears saved system prompt, thinking and tool defaults, and account labels.'), ui.resetConfirmBox);

    pop.append(popTitle, el('div', 'ais-divider'), sysField, el('div', 'ais-divider'), thinkSec, groundRow, urlRow, el('div', 'ais-muted-note', 'Thinking level (per model) and tool toggles are remembered for new chats.'), el('div', 'ais-divider'), resetSec);

    // Unified Account dropdown
    const acctPop = el('div', 'ais-popover'); acctPop.id = UI_IDS.ACCOUNT_POPOVER; acctPop.setAttribute('data-open', '0'); ui.accountPopover = acctPop;
    const acctTitle = el('div', 'ais-pop-title');
    ui.acctManageBtn = makeButton('Manage', () => { state.accountManageMode = !state.accountManageMode; renderAccountUi(); }, 'ais-btn-ghost ais-btn-compact');
    acctTitle.append(el('span', '', 'Accounts'), ui.acctManageBtn);
    ui.acctListWrap = el('div', 'ais-acct-list');
    const keepRow = el('div', 'ais-field-row'), keepTxt = el('div', 'ais-field-stack');
    keepTxt.append(el('span', 'ais-row-title', 'Keep current page when switching'), el('span', 'ais-muted-note', 'When off, switching opens a new chat'));
    ui.keepChatSwitch = makeToggleSwitch(state.prefs.keepChat, 'Keep current page when switching', () => { state.prefs.keepChat = !state.prefs.keepChat; savePrefsState(); renderAccountUi(); });
    keepRow.append(keepTxt, ui.keepChatSwitch);

    const acctActs = el('div', 'ais-field');
    ui.addAcctBtn = makeButton('Add / Sign in account', () => location.assign(`https://accounts.google.com/AddSession?continue=${encodeURIComponent(`${location.origin}/prompts/new_chat`)}`), 'ais-btn-ghost ais-btn-block');
    ui.nativeAcctMenuBtn = makeButton('Google account menu', openNativeAccountMenu, 'ais-btn-ghost ais-btn-block');
    ui.nativeAcctMenuBtn.title = 'Open AI Studio native account switcher to discover other signed-in sessions';
    ui.signOutBtn = makeButton('Sign out of all accounts', () => { state.signOutConfirmArmed = !state.signOutConfirmArmed; setAttrIfChanged(ui.signOutBtn, 'data-armed', state.signOutConfirmArmed ? '1' : '0'); setAttrIfChanged(ui.signOutConfirmBox, 'data-open', state.signOutConfirmArmed ? '1' : '0'); }, 'ais-btn-danger ais-btn-block');
    ui.signOutConfirmBox = el('div', 'ais-confirm-box'); ui.signOutConfirmBox.setAttribute('data-open', '0');
    const soActs = el('div', 'ais-confirm-actions');
    soActs.append(makeButton('Cancel', () => { state.signOutConfirmArmed = false; setAttrIfChanged(ui.signOutBtn, 'data-armed', '0'); setAttrIfChanged(ui.signOutConfirmBox, 'data-open', '0'); }, 'ais-btn-compact'), makeButton('Sign out all', () => { triggerSignOutAll(); }, 'ais-btn-danger ais-btn-compact'));
    ui.signOutConfirmBox.append(el('span', 'ais-muted-note', 'Google signs out all accounts in this browser and resets slot order. Saved account labels will be cleared; preferences stay.'), soActs);
    acctActs.append(ui.addAcctBtn, ui.nativeAcctMenuBtn, ui.signOutBtn, ui.signOutConfirmBox);

    acctPop.append(acctTitle, ui.acctListWrap, el('div', 'ais-divider'), keepRow, el('div', 'ais-divider'), acctActs);
    document.body.append(topbar, pop, acctPop);
    ensureActiveSlotRegistered(); renderAccountUi(); syncTopbarAndPopover(); updateAnchorVars();
  }

  function destroyCustomUi() {
    for (const id of Object.values(UI_IDS)) document.getElementById(id)?.remove();
    for (const k of Object.keys(ui)) delete ui[k];
    state.settingsOpen = state.accountOpen = state.accountManageMode = state.signOutConfirmArmed = state.resetConfirmArmed = false;
  }

  function syncRouteAttribute() { if (document.documentElement) { setAttrIfChanged(document.documentElement, ROUTE_ATTR, isLibraryRoute() ? 'library' : 'prompts'); syncLibraryFlexAncestors(); } }

  function scheduleUiSync() {
    if (!state.active || state.syncScheduled) return;
    state.syncScheduled = true;
    state.syncRafId = requestAnimationFrame(() => {
      state.syncScheduled = false; state.syncRafId = null; if (!state.active) return;
      syncRouteAttribute(); buildTopbarAndPopovers(); detectNativeLeftNavbar(); detectNativePromptToolbar();
      detectAndHideZeroStateShowcase(); detectAndHideStrayRightArrow(); detectAndStyleRateLimitCards();
      processThinkingBlocks(); processTurnActionLabels(); tryCaptureActiveAccountLabel();
      updateAnchorVars(); syncTopbarAndPopover(); syncAllTurnEditors();
      if (state.settingsOpen && state.thinkingProbePending && !isAnyProbeBusy()) flushPendingThinkingProbe();
      const tc = document.querySelectorAll('ms-chat-turn').length;
      if (tc !== state.lastTurnCount) { state.lastTurnCount = tc; if (!isLibraryRoute()) scheduleMoreSaveProbe(750); }
      if (isNewChatRoute() && tc === 0) {
        const mid = extractModelId(state.nativeRefs.modelBtn);
        if (mid && mid !== state.lastNewChatModelId) {
          state.lastNewChatModelId = mid; state.thinkingOptionsModelId = ''; state.thinkingProbeFailedFor = ''; state.thinkingProbeRetries = 0; state.thinkingNote = '';
          scheduleNewChatDefaults(280);
          if (state.settingsOpen) { state.thinkingProbePending = true; setTimeout(() => { if (state.active && state.settingsOpen) flushPendingThinkingProbe(); }, 340); }
        } else if (!state.newChatTimer) {
          const sk = `${location.pathname}${location.search}`;
          if (state.newChatToolsAppliedKey !== sk || state.newChatSysAppliedKey !== sk) scheduleNewChatDefaults(240);
        }
      }
    });
  }

  function clearBootMask() { clearTimeout(state.bootTimer); state.bootTimer = null; document.documentElement?.removeAttribute(BOOT_ATTR); }

  function clearAllAisAttributes() {
    const html = document.documentElement;
    if (html) {
      for (const v of ['--ais-model-left', '--ais-settings-left', '--ais-thinking-left', '--ais-thinking-top']) html.style.removeProperty(v);
      for (const a of [...html.attributes]) if (a.name.startsWith('data-ais-')) html.removeAttribute(a.name);
    }
    const sel = [SCOPE_ATTR, BOOT_ATTR, ROUTE_ATTR, REVEAL_ATTR, SYS_SYNC_ATTR, MORE_SYNC_ATTR, THINKING_SYNC_ATTR, ACCT_SYNC_ATTR, NATIVE_NAV_ATTR, NATIVE_TOOLBAR_ATTR, ZERO_STATE_ATTR, STRAY_ARROW_ATTR, LIBRARY_FLEX_ATTR, RATE_LIMIT_ATTR, RATE_LIMIT_CTA_ATTR].map((a) => `[${a}]`).join(',');
    for (const e of document.querySelectorAll(sel)) for (const a of [...e.attributes]) if (a.name.startsWith('data-ais-')) e.removeAttribute(a.name);
  }

  function clearTransientState() {
    clearTimeout(state.sysSyncDebounceTimer); state.sysSyncDebounceTimer = null;
    clearTimeout(state.moreProbeTimer); state.moreProbeTimer = null;
    clearTimeout(state.newChatTimer); state.newChatTimer = null;
    state.sysSyncToken += 1; state.moreProbeToken += 1; state.thinkingSyncToken += 1; state.newChatToken += 1;
    state.moreProbeSavingRetries = 0; state.probedSaveInfo = null; state.lastSavingSawActive = false; state.lastTurnCount = 0;
    state.sysSyncPending = null; state.sysDrawerTa = null; state.sessionSystemPrompt = null; state.sysDraftHref = '';
    state.newChatToolsAppliedKey = ''; state.newChatSysAppliedKey = ''; state.newChatAppliedModels.clear(); state.lastNewChatModelId = '';
    state.thinkingProbePending = false; state.thinkingProbeFailedFor = ''; state.thinkingProbeRetries = 0;
    state.thinkingOptionsModelId = ''; state.thinkingOptions = []; state.thinkingNote = '';
  }

  function activateScope() {
    if (state.active) return;
    state.active = true; syncRouteAttribute();
    document.documentElement?.setAttribute(SCOPE_ATTR, '1'); document.documentElement?.setAttribute(BOOT_ATTR, '1');
    clearTimeout(state.bootTimer); state.bootTimer = setTimeout(clearBootMask, 1200);
    ensureActiveSlotRegistered(); injectScopedStyles(document);
    if (document.body) { buildTopbarAndPopovers(); scanSubtree(document.body, true); scheduleUiSync(); scheduleNewChatDefaults(220); if (!isLibraryRoute()) scheduleMoreSaveProbe(800); clearBootMask(); }
  }

  function deactivateScope() {
    if (!state.active) return;
    closeOpenModelPicker(); closeOpenNativeAccountMenu();
    if (state.sysDrawerTa) closeNativeSystemInstructionsDrawer(state.sysDrawerTa);
    closeOpenCdkOverlay();
    if (state.runSettingsOpenedByScript) { const cb = document.querySelector('ms-run-settings button[aria-label="Close run settings panel"], ms-run-settings button[aria-label*="close run settings" i]'); if (cb && isElementUsable(cb)) cb.click(); }
    state.active = false; clearBootMask(); clearRevealMode(); restoreNativeNavInert(); clearTransientState();
    clearTimeout(state.signOutTimer); state.signOutTimer = null; state.signingOut = false;
    state.moreMenuBusy = false; state.moreProbeRunning = false; state.sysSyncRunning = false; state.thinkingSyncRunning = false;
    state.runSettingsOpenedByScript = false; clearTimeout(heightResetTimer); heightResetTimer = null;
    if (state.syncRafId !== null) cancelAnimationFrame(state.syncRafId); state.syncRafId = null; state.syncScheduled = false;
    state.accountCaptureDoneForHref = '';
    clearAllAisAttributes(); destroyCustomUi(); restoreTurnActionLabels(); restoreThinkingBlocks(); revertAllTurnEditors(); restorePromptHeights(); revertAllBidiAndFonts();
    for (const k of Object.keys(state.nativeRefs)) state.nativeRefs[k] = null;
  }

  function handleRouteChange() {
    state.lastHref = location.href;
    closeOpenModelPicker(); closeOpenNativeAccountMenu();
    if (state.sysDrawerTa) closeNativeSystemInstructionsDrawer(state.sysDrawerTa);
    closeOpenCdkOverlay(); clearTransientState();
    if (state.settingsOpen) toggleSettingsPopover(false);
    if (state.accountOpen) toggleAccountPopover(false);
    if (isScopedRoute(location.pathname)) {
      if (!state.active) activateScope();
      syncRouteAttribute(); ensureActiveSlotRegistered(); state.accountCaptureDoneForHref = '';
      if (isNewChatRoute(location.pathname)) scheduleNewChatDefaults(220);
      scheduleUiSync(); if (!isLibraryRoute()) scheduleMoreSaveProbe(800);
    } else deactivateScope();
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root); if (state.active) injectScopedStyles(root);
    const queueAndSettle = (e) => { if (state.active && isActiveElement(e)) { queueWithAncestors(e); scheduleSettleScan(false, e.closest(CHAT_CONTENT_SELECTOR) || e); } };
    new MutationObserver((muts) => {
      if (location.href !== state.lastHref) handleRouteChange();
      if (!state.active) return;
      let needUi = false, ov = false;
      for (const m of muts) {
        if (isOurUi(m.target)) continue;
        if (m.target?.nodeType === 1 && m.target.closest('.cdk-overlay-container')) ov = true;
        if (m.type === 'characterData') queueAndSettle(m.target.parentElement);
        else if (m.type === 'attributes') { if (isActiveElement(m.target)) { dirtyElements.add(m.target); if (m.attributeName === 'contenteditable') scheduleSettleScan(false, m.target); } needUi = true; }
        else if (m.type === 'childList') {
          needUi = true; queueAndSettle(m.target);
          for (const a of m.addedNodes) {
            if (a.nodeType === 1 && (a.matches('.cdk-overlay-container,.cdk-overlay-pane,[role="menu"]') || a.querySelector?.('[role="menuitem"],.mat-mdc-menu-item'))) ov = true;
            if (isActiveElement(a)) { scanSubtree(a, false); scheduleSettleScan(false, a); }
          }
        }
      }
      if (ov) processTurnActionLabels(); if (dirtyElements.size) scheduleFlush(); if (needUi) scheduleUiSync();
    }).observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['dir', 'contenteditable', 'aria-expanded', 'aria-checked', 'aria-disabled', 'disabled', 'class'] });
    if (root instanceof ShadowRoot && state.active) scanSubtree(root, true);
  }

  function installEventListeners() {
    const isPromptTa = (e) => e?.tagName === 'TEXTAREA' && e.closest(PROMPT_COMPOSER_SELECTOR);
    window.addEventListener('popstate', handleRouteChange, true);
    window.addEventListener('hashchange', handleRouteChange, true);
    if (window.navigation?.addEventListener) window.navigation.addEventListener('navigatesuccess', handleRouteChange);
    setInterval(() => { if (location.href !== state.lastHref) handleRouteChange(); }, 450);

    document.addEventListener('click', (e) => {
      if (!state.active || e.target?.nodeType !== 1 || isAnyProbeBusy()) return;
      const tb = e.target.closest('model-thoughts,ms-thought-chunk,ms-agent-activity-steps');
      if (tb && e.isTrusted) state.userExpandedThoughts.add(tb);
      const rev = document.documentElement?.getAttribute(REVEAL_ATTR);
      if (rev && !e.target.closest('ms-sliding-right-panel,ms-model-carousel,ms-model-selector,ms-model-selector-v3,ms-model-selector-two-column,ms-thinking-level-setting,ms-thinking-budget-setting,.cdk-overlay-container') && !ui.modelBtn?.contains(e.target) && !ui.thinkingFallbackBtn?.contains(e.target) && !ui.nativeAcctMenuBtn?.contains(e.target)) {
        if (rev === 'model') closeOpenModelPicker(); else if (rev === 'account') closeOpenNativeAccountMenu(); else clearRevealMode();
      }
      if (rev === 'model' && e.target.closest('ms-model-carousel-row button.content-button,[data-test-model-alias-line-item-detail],ms-sliding-right-panel button.back-button,ms-sliding-right-panel button[aria-label*="back" i]')) {
        setTimeout(() => { clearRevealMode(); syncTopbarAndPopover(); scheduleMoreSaveProbe(500); }, 140);
      }
      if (state.settingsOpen && !e.target.closest(`#${UI_IDS.SETTINGS_POPOVER},ms-thinking-level-setting,ms-thinking-budget-setting,.cdk-overlay-container`) && !ui.settingsBtn?.contains(e.target)) toggleSettingsPopover(false);
      if (state.accountOpen && !e.target.closest(`#${UI_IDS.ACCOUNT_POPOVER}`) && !ui.acctTrigger?.contains(e.target)) toggleAccountPopover(false);
      if (e.target.closest('ms-prompt-box button,ms-prompt-input-wrapper button,ms-run-button button')) { schedulePromptHeightReset(); scheduleMoreSaveProbe(900); }
      if (e.target.closest('ms-chat-turn')) { requestAnimationFrame(syncAllTurnEditors); if (e.target.closest('.actions.hover-or-edit button,ms-chat-turn-options button')) scheduleMoreSaveProbe(700); }
      setTimeout(scheduleUiSync, 80);
    }, true);

    document.addEventListener('focusin', (e) => { if (state.active && isTurnEditorTextarea(e.target)) syncTurnEditorTextarea(e.target); }, true);
    document.addEventListener('change', (e) => { if (state.active && e.target?.tagName === 'SELECT' && !e.target.closest(`.${UI_IGNORE_CLASS}`)) processElement(e.target, false); }, true);
    document.addEventListener('input', (e) => {
      if (!state.active) return;
      state.lastUserInputTs = performance.now();
      let t = e.target; if (t?.nodeType !== 1) return;
      if (t.isContentEditable) { while (t.parentElement?.isContentEditable) t = t.parentElement; processElement(t, false); scheduleMoreSaveProbe(950); }
      else if (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT') {
        if (!t.closest(`.${UI_IGNORE_CLASS}`)) processElement(t, false);
        if (t.value === '' && isPromptTa(t)) schedulePromptHeightReset();
        else if (isTurnEditorTextarea(t)) { syncTurnEditorTextarea(t); scheduleMoreSaveProbe(950); }
        else if (isPromptTa(t)) scheduleMoreSaveProbe(950);
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (!state.active) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey) state.lastUserInputTs = performance.now();
      if (e.key === 'Escape' && e.isTrusted) {
        const rev = document.documentElement?.getAttribute(REVEAL_ATTR);
        if (rev === 'model' || hasOpenModelOverlay() || hasOpenInlineModelPanel()) closeOpenModelPicker();
        else if (rev === 'account' || hasOpenNativeAccountOverlay()) closeOpenNativeAccountMenu();
        else if (rev === 'thinking') clearRevealMode();
        if (state.settingsOpen) toggleSettingsPopover(false);
        if (state.accountOpen) toggleAccountPopover(false);
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && isPromptTa(e.target)) { schedulePromptHeightReset(); scheduleMoreSaveProbe(1000); }
    }, true);

    window.addEventListener('resize', () => { if (state.active) { updateAnchorVars(); requestAnimationFrame(syncAllTurnEditors); } }, { passive: true });
  }

  function init() {
    if (!document.documentElement) return;
    if (typeof GM_registerMenuCommand === 'function') GM_registerMenuCommand('Reset AI Studio UI Data', () => resetAllScriptData(false));
    observeRoot(document); installEventListeners();
    if (isScopedRoute(location.pathname)) activateScope();
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', () => {
        if (state.active) { buildTopbarAndPopovers(); scanSubtree(document.body, true); scheduleUiSync(); scheduleNewChatDefaults(220); if (!isLibraryRoute()) scheduleMoreSaveProbe(800); clearBootMask(); }
      }, { once: true });
    }
  }

  if (document.documentElement) init(); else document.addEventListener('DOMContentLoaded', init, { once: true });
})();
