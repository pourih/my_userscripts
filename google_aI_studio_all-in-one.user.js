// ==UserScript==
// @name         Google AI Studio All-in-One (Lag Fix + Easy Use + RTL/Persian Font)
// @namespace    https://aistudio.google.com/
// @version      1.0.0
// @description  Removes GPU lag, auto-fills/locks system prompt, auto-enables Grounding & URL Context, adds font-size settings & shortcuts, and applies automatic RTL + Vazirmatn Persian font
// @author       xgloom, greenzorro (patched), combined
// @match        https://aistudio.google.com/*
// @run-at       document-start
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // =========================================================================
    // 1. SHARED CONSTANTS & HELPERS
    // =========================================================================

    const CONSTANTS = {
        HARDCODED_SYSTEM_PROMPT: 'Optimize your responses to hit the sweet spot between being concise and being easy to understand.',
        STORAGE_KEYS: {
            FONT_SIZE: 'aiStudioFontSize'
        },
        DEFAULTS: {
            FONT_SIZE: 'medium'
        },
        FONT_SIZES: {
            'small': '12px',
            'medium': '14px',
            'large': '16px',
            'x-large': '18px',
            'xx-large': '20px'
        },
        PERSIAN_FONT_STACK: "'Vazirmatn', 'Noto Naskh Arabic', 'Tahoma', system-ui, -apple-system, sans-serif",
        MONO_FONT_STACK: "'JetBrains Mono', 'Fira Code', 'Roboto Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        SELECTORS: {
            NAV_LIST: 'ms-nav-items-v2, ms-nav, nav',
            SYSTEM_PROMPT_BTN: 'button[aria-label="System instructions"]',
            RUN_SETTINGS_TOGGLE_BTN: 'button[aria-label*="run settings" i], button[aria-label*="settings panel" i]',
            CLOSE_PANEL_BTN: 'button[aria-label="Close panel"], .cdk-overlay-container button[aria-label*="Close" i]',
            NEW_CHAT_BTN: 'a[href$="/prompts/new_chat"], button[aria-label*="New chat" i]',
            SEARCH_SWITCH: 'button[role="switch"][aria-label="Grounding with Google Search"]',
            URL_CONTEXT_SWITCH: 'button[role="switch"][aria-label="Browse the url context"]',
            STYLE_LAG_ID: 'aistudio-fix-lag-style',
            STYLE_RTL_ID: 'aistudio-rtl-persian-style',
            STYLE_FONT_SIZE_ID: 'ai-studio-easy-use-font-style',
            FONT_LINK_ID: 'aistudio-vazirmatn-font-link',
            SETTINGS_LINK_ID: 'easy-use-settings-link'
        }
    };

    function injectStyle(id, css) {
        const apply = () => {
            const parent = document.head || document.documentElement;
            if (!parent) return false;
            let styleEl = document.getElementById(id);
            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.id = id;
                parent.appendChild(styleEl);
            }
            if (styleEl.textContent !== css) {
                styleEl.textContent = css;
            }
            return true;
        };

        if (!apply()) {
            const obs = new MutationObserver(() => {
                if (apply()) obs.disconnect();
            });
            obs.observe(document, { childList: true, subtree: true });
        }
    }

    const Utils = {
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

        isVisible: (el) => {
            if (!el) return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        },

        async waitForCondition(fn, timeoutMs = 2500) {
            const start = Date.now();
            while (Date.now() - start < timeoutMs) {
                const result = fn();
                if (result) return result;
                await this.sleep(80);
            }
            return null;
        },

        setNativeTextareaValue(textarea, value) {
            const wasReadOnly = textarea.readOnly;
            if (wasReadOnly) textarea.readOnly = false;

            const proto = window.HTMLTextAreaElement.prototype;
            const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
            if (descriptor && descriptor.set) {
                descriptor.set.call(textarea, value);
            } else {
                textarea.value = value;
            }
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.dispatchEvent(new Event('change', { bubbles: true }));

            if (wasReadOnly) textarea.readOnly = true;
        },

        isNewChatPage() {
            const path = window.location.pathname;
            if (window.location.href.includes('new_chat')) return true;
            if (/^\/(u\/\d+\/)?(prompts\/?|playground\/?)?$/.test(path)) return true;
            return !/\/prompts\/[a-zA-Z0-9_-]{8,}/.test(path) && document.querySelectorAll('ms-chat-turn').length === 0;
        }
    };

    const Storage = {
        getFontSize() {
            const saved = localStorage.getItem(CONSTANTS.STORAGE_KEYS.FONT_SIZE);
            return CONSTANTS.FONT_SIZES[saved] ? saved : CONSTANTS.DEFAULTS.FONT_SIZE;
        },
        setFontSize(sizeKey) {
            if (CONSTANTS.FONT_SIZES[sizeKey]) {
                localStorage.setItem(CONSTANTS.STORAGE_KEYS.FONT_SIZE, sizeKey);
            }
        }
    };

    // =========================================================================
    // 2. EARLY CSS INJECTION (LAG FIX + RTL/PERSIAN FONT + PROSE FONT SIZE)
    // =========================================================================

    const StyleManager = {
        lastAppliedCss: '',

        applyLagFix() {
            injectStyle(CONSTANTS.SELECTORS.STYLE_LAG_ID, `
                * {
                    backdrop-filter: none !important;
                    -webkit-backdrop-filter: none !important;
                    scroll-behavior: auto !important;
                }
            `);
        },

        applyRtlAndFontCss() {
            injectStyle(CONSTANTS.SELECTORS.STYLE_RTL_ID, `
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
                    font-family: ${CONSTANTS.PERSIAN_FONT_STACK} !important;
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
                    font-family: ${CONSTANTS.MONO_FONT_STACK} !important;
                }

                .material-symbols-outlined,
                .material-icons,
                .google-symbols,
                mat-icon {
                    font-family: 'Material Symbols Outlined', 'Material Icons', 'Google Symbols' !important;
                    direction: ltr !important;
                }
            `);
        },

        updateFontSize(sizeKey) {
            const fontSize = CONSTANTS.FONT_SIZES[sizeKey] || CONSTANTS.FONT_SIZES[CONSTANTS.DEFAULTS.FONT_SIZE];
            const nextCss = `
                ms-cmark-node p,
                ms-cmark-node li,
                ms-cmark-node blockquote {
                    font-size: ${fontSize} !important;
                }
            `;
            if (document.getElementById(CONSTANTS.SELECTORS.STYLE_FONT_SIZE_ID) && this.lastAppliedCss === nextCss) {
                return;
            }
            injectStyle(CONSTANTS.SELECTORS.STYLE_FONT_SIZE_ID, nextCss);
            this.lastAppliedCss = nextCss;
        }
    };

    // Apply styles immediately at document-start
    StyleManager.applyLagFix();
    StyleManager.applyRtlAndFontCss();
    StyleManager.updateFontSize(Storage.getFontSize());

    // =========================================================================
    // 3. EASY USE MANAGERS (TOGGLES, SYSTEM PROMPT LOCK, SETTINGS MODAL)
    // =========================================================================

    const FeatureToggleManager = {
        findSearchToggle() {
            return document.querySelector(CONSTANTS.SELECTORS.SEARCH_SWITCH) ||
                document.querySelector('button[role="switch"][aria-label*="Grounding with Google Search" i]');
        },

        findUrlContextToggle() {
            return document.querySelector(CONSTANTS.SELECTORS.URL_CONTEXT_SWITCH) ||
                document.querySelector('button[role="switch"][aria-label*="url context" i]');
        },

        expandToolsAccordionIfCollapsed() {
            const headers = document.querySelectorAll('button.settings-group-header, button[class*="settings-group-header"]');
            for (const btn of headers) {
                const text = (btn.textContent || '').trim();
                if (/^Tools\b/i.test(text) && /expand_more/i.test(text) && Utils.isVisible(btn)) {
                    btn.click();
                    return true;
                }
            }
            return false;
        },

        getToggleState(button) {
            if (!button) return null;
            const ariaChecked = button.getAttribute('aria-checked');
            if (ariaChecked === 'true') return true;
            if (ariaChecked === 'false') return false;
            return null;
        },

        ensureToggleState(button, targetEnabled) {
            if (!button) return false;
            const current = this.getToggleState(button);
            if (current === null) return false;
            if (current !== targetEnabled) {
                button.click();
            }
            return true;
        },

        async applyDefaultToggles(enableAll = true) {
            let openedRunSettings = false;
            let searchBtn = this.findSearchToggle();
            let urlBtn = this.findUrlContextToggle();

            if (!searchBtn || !urlBtn) {
                const drawerToggle = document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (drawerToggle && Utils.isVisible(drawerToggle)) {
                    drawerToggle.click();
                    openedRunSettings = true;
                    await Utils.waitForCondition(() => this.findSearchToggle() && this.findUrlContextToggle(), 2000);
                    searchBtn = this.findSearchToggle();
                    urlBtn = this.findUrlContextToggle();
                }
            }

            if (!searchBtn || !urlBtn) return false;

            if (!Utils.isVisible(searchBtn) || !Utils.isVisible(urlBtn)) {
                if (this.expandToolsAccordionIfCollapsed()) {
                    await Utils.sleep(120);
                }
            }

            const sOk = this.ensureToggleState(searchBtn, enableAll);
            await Utils.sleep(100);
            const uOk = this.ensureToggleState(urlBtn, enableAll);

            if (openedRunSettings) {
                await Utils.sleep(120);
                const closeOrToggle =
                    document.querySelector(CONSTANTS.SELECTORS.CLOSE_PANEL_BTN) ||
                    document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (closeOrToggle && Utils.isVisible(closeOrToggle)) {
                    closeOrToggle.click();
                }
            }

            return sOk && uOk;
        },

        async toggleBothInteractive() {
            const searchBtn = this.findSearchToggle();
            const urlBtn = this.findUrlContextToggle();
            if (searchBtn || urlBtn) {
                const target = !(this.getToggleState(searchBtn) === true || this.getToggleState(urlBtn) === true);
                if (searchBtn) this.ensureToggleState(searchBtn, target);
                if (urlBtn) this.ensureToggleState(urlBtn, target);
                return;
            }
            await this.applyDefaultToggles(true);
        }
    };

    const SystemPromptManager = {
        isApplying: false,
        promptDoneToken: null,
        toolsDoneToken: null,
        lastAttemptAt: 0,
        attemptCounts: new Map(),

        getCurrentChatToken() {
            return window.location.pathname + window.location.search;
        },

        resetForNewRoute() {
            this.promptDoneToken = null;
            this.toolsDoneToken = null;
        },

        findSystemInstructionsTrigger() {
            const btn = document.querySelector(CONSTANTS.SELECTORS.SYSTEM_PROMPT_BTN);
            if (btn && Utils.isVisible(btn)) return btn;
            return null;
        },

        isSystemInstructionsTextarea(el) {
            if (!el || el.tagName !== 'TEXTAREA') return false;
            if (el.closest('#easy-use-modal-backdrop')) return false;
            if (el.matches('ms-system-instructions textarea, textarea[aria-label*="System instructions" i]')) return true;

            const panel = el.closest('.cdk-overlay-container, mat-drawer, aside');
            if (!panel) return false;
            return /System instructions/i.test(panel.textContent || '');
        },

        findSystemInstructionsTextarea() {
            const candidates = document.querySelectorAll(
                'ms-system-instructions textarea, textarea[aria-label*="System instructions" i], .cdk-overlay-container textarea, textarea[placeholder*="instructions" i]'
            );
            for (const el of candidates) {
                if (Utils.isVisible(el) && this.isSystemInstructionsTextarea(el)) return el;
            }
            return null;
        },

        lockSystemInstructionsPanel() {
            const textarea = this.findSystemInstructionsTextarea();
            if (!textarea) return;

            if (textarea.value !== CONSTANTS.HARDCODED_SYSTEM_PROMPT) {
                Utils.setNativeTextareaValue(textarea, CONSTANTS.HARDCODED_SYSTEM_PROMPT);
            }
            if (!textarea.readOnly) {
                textarea.readOnly = true;
                textarea.setAttribute('aria-readonly', 'true');
                textarea.title = 'Locked by Easy Use';
                textarea.style.cursor = 'not-allowed';
                textarea.style.opacity = '0.88';
            }

            const panel = textarea.closest('ms-system-instructions, .cdk-overlay-pane, mat-drawer, aside') || textarea.parentElement?.parentElement;
            if (panel) {
                const buttons = panel.querySelectorAll('button');
                for (const btn of buttons) {
                    const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
                    const iconText = (btn.textContent || '').trim().toLowerCase();
                    if (/delete|clear|remove/.test(aria) || /^delete(_outline)?$/.test(iconText)) {
                        btn.disabled = true;
                        btn.title = 'Locked by Easy Use';
                        btn.style.pointerEvents = 'none';
                        btn.style.opacity = '0.35';
                    }
                }
            }
        },

        setupPromptLockGuards() {
            const blockEdit = (e) => {
                if (this.isSystemInstructionsTextarea(e.target)) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.lockSystemInstructionsPanel();
                }
            };

            document.addEventListener('beforeinput', blockEdit, true);
            document.addEventListener('paste', blockEdit, true);
            document.addEventListener('drop', blockEdit, true);

            document.addEventListener('focusin', (e) => {
                if (this.isSystemInstructionsTextarea(e.target)) {
                    this.lockSystemInstructionsPanel();
                }
            }, true);

            document.addEventListener('click', (e) => {
                const trigger = e.target?.closest?.(CONSTANTS.SELECTORS.SYSTEM_PROMPT_BTN);
                if (trigger) {
                    setTimeout(() => this.lockSystemInstructionsPanel(), 120);
                    setTimeout(() => this.lockSystemInstructionsPanel(), 350);
                }
            }, true);
        },

        async applySystemPromptOnly() {
            let openedRunSettings = false;
            let trigger = this.findSystemInstructionsTrigger();

            if (!trigger) {
                const drawerToggle = document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (drawerToggle && Utils.isVisible(drawerToggle)) {
                    drawerToggle.click();
                    openedRunSettings = true;
                    trigger = await Utils.waitForCondition(() => this.findSystemInstructionsTrigger(), 2000);
                }
            }

            if (!trigger) return false;

            let updated = false;
            trigger.click();
            const textarea = await Utils.waitForCondition(() => this.findSystemInstructionsTextarea(), 2500);
            if (textarea) {
                if (textarea.value !== CONSTANTS.HARDCODED_SYSTEM_PROMPT) {
                    Utils.setNativeTextareaValue(textarea, CONSTANTS.HARDCODED_SYSTEM_PROMPT);
                    await Utils.sleep(180);
                }
                this.lockSystemInstructionsPanel();
                updated = true;

                const closeBtn = await Utils.waitForCondition(() => {
                    const btn = document.querySelector(CONSTANTS.SELECTORS.CLOSE_PANEL_BTN);
                    return btn && Utils.isVisible(btn) ? btn : null;
                }, 1200);
                if (closeBtn) {
                    closeBtn.click();
                    await Utils.sleep(120);
                } else {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                }
            }

            if (openedRunSettings) {
                await Utils.sleep(100);
                const closeOrToggle =
                    document.querySelector(CONSTANTS.SELECTORS.CLOSE_PANEL_BTN) ||
                    document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (closeOrToggle && Utils.isVisible(closeOrToggle)) {
                    closeOrToggle.click();
                }
            }

            return updated;
        },

        async applyOnNewChat() {
            if (!Utils.isNewChatPage()) {
                this.resetForNewRoute();
                return;
            }

            const token = this.getCurrentChatToken();
            if (this.promptDoneToken === token && this.toolsDoneToken === token) return;
            if (this.isApplying) return;

            const attempts = this.attemptCounts.get(token) || 0;
            if (attempts >= 12) return;
            const now = Date.now();
            if (now - this.lastAttemptAt < 700) return;

            this.isApplying = true;
            this.lastAttemptAt = now;
            this.attemptCounts.set(token, attempts + 1);

            try {
                if (this.promptDoneToken !== token) {
                    const ok = await this.applySystemPromptOnly();
                    if (ok) this.promptDoneToken = token;
                }
                if (this.toolsDoneToken !== token) {
                    const ok = await FeatureToggleManager.applyDefaultToggles(true);
                    if (ok) this.toolsDoneToken = token;
                }
            } finally {
                this.isApplying = false;
            }
        }
    };

    const DialogManager = {
        openSettingsModal() {
            if (document.getElementById('easy-use-modal-backdrop')) return;

            const backdrop = document.createElement('div');
            backdrop.id = 'easy-use-modal-backdrop';
            Object.assign(backdrop.style, {
                position: 'fixed',
                inset: '0',
                backgroundColor: 'rgba(0, 0, 0, 0.55)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '12px',
                boxSizing: 'border-box',
                zIndex: '10000'
            });

            const modal = document.createElement('div');
            Object.assign(modal.style, {
                width: 'min(450px, 92vw)',
                maxWidth: '92vw',
                maxHeight: '88vh',
                overflowY: 'auto',
                boxSizing: 'border-box',
                backgroundColor: '#1e1f20',
                color: '#e3e3e3',
                border: '1px solid #444746',
                borderRadius: '12px',
                padding: '18px',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                boxShadow: '0 8px 28px rgba(0, 0, 0, 0.45)'
            });

            const title = document.createElement('h3');
            title.textContent = 'Easy Use Settings';
            Object.assign(title.style, { margin: '0 0 14px 0', fontSize: '17px', fontWeight: '600' });

            const promptLabel = document.createElement('label');
            promptLabel.textContent = 'Hardcoded System Prompt (read-only)';
            Object.assign(promptLabel.style, { display: 'block', fontSize: '13px', marginBottom: '6px', color: '#c4c7c5' });

            const promptPreview = document.createElement('textarea');
            promptPreview.value = CONSTANTS.HARDCODED_SYSTEM_PROMPT;
            promptPreview.readOnly = true;
            promptPreview.rows = 3;
            Object.assign(promptPreview.style, {
                width: '100%',
                boxSizing: 'border-box',
                padding: '10px',
                borderRadius: '8px',
                border: '1px solid #444746',
                backgroundColor: '#131314',
                color: '#a8c7fa',
                fontSize: '13px',
                lineHeight: '1.45',
                resize: 'none',
                marginBottom: '14px'
            });

            const fontLabel = document.createElement('label');
            fontLabel.textContent = 'Chat Prose Font Size';
            Object.assign(fontLabel.style, { display: 'block', fontSize: '13px', marginBottom: '6px', color: '#c4c7c5' });

            const fontSelect = document.createElement('select');
            Object.assign(fontSelect.style, {
                width: '100%',
                boxSizing: 'border-box',
                padding: '9px 10px',
                borderRadius: '8px',
                border: '1px solid #444746',
                backgroundColor: '#131314',
                color: '#e3e3e3',
                fontSize: '14px',
                marginBottom: '18px'
            });

            const currentSize = Storage.getFontSize();
            Object.entries(CONSTANTS.FONT_SIZES).forEach(([key, px]) => {
                const opt = document.createElement('option');
                opt.value = key;
                opt.textContent = `${key.charAt(0).toUpperCase() + key.slice(1)} (${px})`;
                if (key === currentSize) opt.selected = true;
                fontSelect.appendChild(opt);
            });

            const btnRow = document.createElement('div');
            Object.assign(btnRow.style, { display: 'flex', justifyContent: 'flex-end', gap: '10px' });

            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.textContent = 'Cancel';
            Object.assign(cancelBtn.style, {
                padding: '8px 14px',
                borderRadius: '8px',
                border: '1px solid #444746',
                backgroundColor: 'transparent',
                color: '#e3e3e3',
                cursor: 'pointer'
            });

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.textContent = 'Save';
            Object.assign(saveBtn.style, {
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: '#a8c7fa',
                color: '#062e6f',
                fontWeight: '600',
                cursor: 'pointer'
            });

            const close = () => backdrop.remove();
            cancelBtn.addEventListener('click', close);
            backdrop.addEventListener('click', (e) => {
                if (e.target === backdrop) close();
            });
            saveBtn.addEventListener('click', () => {
                Storage.setFontSize(fontSelect.value);
                StyleManager.updateFontSize(fontSelect.value);
                close();
            });

            btnRow.append(cancelBtn, saveBtn);
            modal.append(title, promptLabel, promptPreview, fontLabel, fontSelect, btnRow);
            backdrop.appendChild(modal);
            document.body.appendChild(backdrop);
        }
    };

    function ensureSettingsMenuLink() {
        if (document.getElementById(CONSTANTS.SELECTORS.SETTINGS_LINK_ID)) return;
        const nav = document.querySelector(CONSTANTS.SELECTORS.NAV_LIST);
        if (!nav) return;

        const btn = document.createElement('button');
        btn.id = CONSTANTS.SELECTORS.SETTINGS_LINK_ID;
        btn.type = 'button';
        btn.textContent = '⚙️ Easy use settings';
        Object.assign(btn.style, {
            width: '100%',
            textAlign: 'left',
            padding: '10px 14px',
            background: 'transparent',
            border: 'none',
            color: 'inherit',
            font: 'inherit',
            fontSize: '13px',
            cursor: 'pointer',
            borderRadius: '8px'
        });
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            DialogManager.openSettingsModal();
        });
        nav.appendChild(btn);
    }

    function setupShortcuts() {
        window.addEventListener('keydown', (e) => {
            const isMod = e.ctrlKey || e.metaKey;
            if (!isMod || e.altKey || e.shiftKey) return;

            const key = e.key.toLowerCase();
            if (key === 'i') {
                e.preventDefault();
                e.stopPropagation();
                FeatureToggleManager.toggleBothInteractive();
            } else if (key === 'j') {
                e.preventDefault();
                e.stopPropagation();
                SystemPromptManager.resetForNewRoute();
                const newChat = document.querySelector(CONSTANTS.SELECTORS.NEW_CHAT_BTN);
                if (newChat) {
                    newChat.click();
                } else {
                    const m = window.location.pathname.match(/^\/u\/\d+/);
                    const prefix = m ? m[0] : '';
                    window.location.href = `https://aistudio.google.com${prefix}/prompts/new_chat`;
                }
            }
        }, { capture: true });
    }

    // =========================================================================
    // 4. RTL & PERSIAN FONT DOM MANAGER
    // =========================================================================

    const RtlManager = {
        PROSE_SELECTOR: [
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
        ].join(', '),

        CODE_SELECTOR: 'ms-cmark-node pre, ms-cmark-node code, ms-code-block',

        injectGoogleFont() {
            if (document.getElementById(CONSTANTS.SELECTORS.FONT_LINK_ID)) return;
            const link = document.createElement('link');
            link.id = CONSTANTS.SELECTORS.FONT_LINK_ID;
            link.rel = 'stylesheet';
            link.href = 'https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap';
            (document.head || document.documentElement).appendChild(link);
        },

        applyDirToSubtree(root) {
            if (!root || root.nodeType !== 1) return;

            if (root.matches && root.matches(this.CODE_SELECTOR)) {
                if (root.getAttribute('dir') !== 'ltr') root.setAttribute('dir', 'ltr');
            } else if (root.matches && root.matches(this.PROSE_SELECTOR) && !root.closest('pre, code, ms-code-block')) {
                if (root.getAttribute('dir') !== 'auto') root.setAttribute('dir', 'auto');
            }

            const proseNodes = root.querySelectorAll(this.PROSE_SELECTOR);
            for (const el of proseNodes) {
                if (!el.closest('pre, code, ms-code-block') && el.getAttribute('dir') !== 'auto') {
                    el.setAttribute('dir', 'auto');
                }
            }

            const codeNodes = root.querySelectorAll(this.CODE_SELECTOR);
            for (const el of codeNodes) {
                if (el.getAttribute('dir') !== 'ltr') {
                    el.setAttribute('dir', 'ltr');
                }
            }
        },

        init() {
            this.injectGoogleFont();
            this.applyDirToSubtree(document.body);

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
                            this.applyDirToSubtree(root);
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
    };

    // =========================================================================
    // 5. BOOTSTRAP ON DOM READY
    // =========================================================================

    function initDom() {
        // Re-ensure styles in case head/DOM changed during early load
        StyleManager.applyLagFix();
        StyleManager.applyRtlAndFontCss();
        StyleManager.updateFontSize(Storage.getFontSize());

        // Initialize RTL & Persian font observer
        RtlManager.init();

        // Initialize Easy Use guards, shortcuts, and observer
        SystemPromptManager.setupPromptLockGuards();
        setupShortcuts();

        let lastUrl = '';
        const tick = () => {
            ensureSettingsMenuLink();
            SystemPromptManager.lockSystemInstructionsPanel();

            if (window.location.href !== lastUrl) {
                lastUrl = window.location.href;
                SystemPromptManager.resetForNewRoute();
                SystemPromptManager.attemptCounts.delete(SystemPromptManager.getCurrentChatToken());
            }
            if (Utils.isNewChatPage()) {
                const token = SystemPromptManager.getCurrentChatToken();
                if (SystemPromptManager.promptDoneToken !== token || SystemPromptManager.toolsDoneToken !== token) {
                    SystemPromptManager.applyOnNewChat();
                }
            }
        };

        const origPushState = history.pushState;
        history.pushState = function (...args) {
            const ret = origPushState.apply(this, args);
            setTimeout(tick, 150);
            return ret;
        };
        window.addEventListener('popstate', () => setTimeout(tick, 150));

        let debounceTimer = null;
        const easyUseObserver = new MutationObserver(() => {
            const token = SystemPromptManager.getCurrentChatToken();
            const needsWork =
                !document.getElementById(CONSTANTS.SELECTORS.SETTINGS_LINK_ID) ||
                window.location.href !== lastUrl ||
                Boolean(SystemPromptManager.findSystemInstructionsTextarea()) ||
                (Utils.isNewChatPage() && (SystemPromptManager.promptDoneToken !== token || SystemPromptManager.toolsDoneToken !== token));

            if (needsWork) {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(tick, 200);
            }
        });
        easyUseObserver.observe(document.body, { childList: true, subtree: true });

        tick();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDom);
    } else {
        initDom();
    }
})();
