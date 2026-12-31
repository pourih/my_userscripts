// ==UserScript==
// @name         Google AI Studio easy use (Patched)
// @namespace    https://github.com/greenzorro/ai-studio-easy-use
// @version      1.2.15-patched
// @description  Auto-fill & lock hardcoded system prompt, enable Grounding & URL Context, suppress Run Settings flash after auto-save, set prose font size, and add shortcuts
// @author       greenzorro (patched per user spec)
// @match        https://aistudio.google.com/*
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    const CONSTANTS = {
        HARDCODED_SYSTEM_PROMPT: [
            "I'm a master's student in electrical engineering (micro and nanoelectronics), researching optoelectronic devices. I'm also fairly familiar with digital systems and computers, and I love digging into them. Let this set how much you assume I know in related subjects. On unrelated topics, treat me like any intelligent non-specialist and leave my background out of it.",
            "I get overwhelmed quickly when I hit something I don't understand in a wall of text. So use no more words than necessary while keeping your answers easy to understand. Shorten by leaving out what I don't need, not by compressing your sentences. If brevity and clarity conflict, choose clarity. On complex or unfamiliar topics, start with the core picture and let me ask to go deeper rather than covering everything in one turn.",
            "If an assumption in my question looks wrong, tell me directly. When you're unsure about a detail, say so instead of guessing. If my question is missing key context, hold off on answering and ask brief clarifying questions first instead of covering every possibility. I'm fine with a few short back-and-forth turns to narrow things down.",
            "Do not use em dashes; use standard punctuation or separate sentences instead."
        ].join('\n\n'),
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
        SELECTORS: {
            NAV_LIST: 'ms-nav-items-v2, ms-nav, nav',
            SYSTEM_PROMPT_BTN: 'button[aria-label="System instructions"]',
            RUN_SETTINGS_TOGGLE_BTN: 'button[aria-label*="run settings" i], button[aria-label*="settings panel" i]',
            CLOSE_MODAL_BTN: 'button[aria-label="Close panel"], .cdk-overlay-container button[aria-label*="Close" i]',
            NEW_CHAT_BTN: 'a[href$="/prompts/new_chat"], button[aria-label*="New chat" i]',
            SEARCH_SWITCH: 'button[role="switch"][aria-label="Grounding with Google Search"]',
            URL_CONTEXT_SWITCH: 'button[role="switch"][aria-label="Browse the url context"]',
            STYLE_ID: 'ai-studio-easy-use-font-style',
            SUPPRESS_PANEL_STYLE_ID: 'ai-studio-easy-use-suppress-panel',
            SETTINGS_LINK_ID: 'easy-use-settings-link'
        }
    };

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

    const StyleManager = {
        lastAppliedCss: '',

        updateFontSize(sizeKey) {
            const fontSize = CONSTANTS.FONT_SIZES[sizeKey] || CONSTANTS.FONT_SIZES[CONSTANTS.DEFAULTS.FONT_SIZE];
            const nextCss = `
                ms-cmark-node p,
                ms-cmark-node li,
                ms-cmark-node blockquote {
                    font-size: ${fontSize} !important;
                }
            `;
            let styleEl = document.getElementById(CONSTANTS.SELECTORS.STYLE_ID);
            if (styleEl && this.lastAppliedCss === nextCss) return;

            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.id = CONSTANTS.SELECTORS.STYLE_ID;
                document.head.appendChild(styleEl);
            }
            styleEl.textContent = nextCss;
            this.lastAppliedCss = nextCss;
        }
    };

    const RunSettingsPanelManager = {
        wasNewChat: false,
        wasOpenOnNewChat: false,
        userClosedOnNewChat: false,
        pendingAutoCloseUntil: 0,
        lastAutoCloseClickAt: 0,
        cachedOuterSelector: 'ms-run-settings, ms-right-side-panel',
        suppressTimer: null,

        isOpen() {
            const sysBtn = document.querySelector(CONSTANTS.SELECTORS.SYSTEM_PROMPT_BTN);
            if (sysBtn && Utils.isVisible(sysBtn)) return true;
            const panel = document.querySelector('ms-run-settings');
            return Boolean(panel && Utils.isVisible(panel));
        },

        cacheOuterPanelSelector() {
            const sysBtn = document.querySelector(CONSTANTS.SELECTORS.SYSTEM_PROMPT_BTN);
            if (!sysBtn || !Utils.isVisible(sysBtn)) return;

            let curr = sysBtn;
            let outer = null;
            for (let depth = 0; depth < 8 && curr && curr !== document.body; depth++) {
                const parent = curr.parentElement;
                if (!parent || parent === document.body) break;
                // Stop right before the shared layout container that also holds chat/prompt input
                if (parent.querySelector('ms-chat-turn, ms-prompt-box, ms-prompt-input-wrapper')) {
                    outer = curr;
                    break;
                }
                outer = curr;
                curr = parent;
            }
            if (!outer) return;

            const tag = outer.tagName.toLowerCase();
            if (tag.includes('-')) {
                this.cachedOuterSelector = tag;
                return;
            }
            const stableClasses = Array.from(outer.classList).filter(
                (c) => c && !/^ng-|^cdk-|^mat-mdc-/.test(c)
            );
            if (stableClasses.length > 0) {
                this.cachedOuterSelector = `${tag}.${stableClasses.slice(0, 2).join('.')}`;
            }
        },

        enablePanelSuppression() {
            if (document.getElementById(CONSTANTS.SELECTORS.SUPPRESS_PANEL_STYLE_ID)) return;
            const style = document.createElement('style');
            style.id = CONSTANTS.SELECTORS.SUPPRESS_PANEL_STYLE_ID;
            style.textContent = `
                ${this.cachedOuterSelector},
                ms-run-settings {
                    opacity: 0 !important;
                    transition: none !important;
                    pointer-events: none !important;
                }
            `;
            (document.head || document.documentElement).appendChild(style);
            clearTimeout(this.suppressTimer);
            this.suppressTimer = setTimeout(() => this.disablePanelSuppression(), 2800);
        },

        disablePanelSuppression() {
            clearTimeout(this.suppressTimer);
            const el = document.getElementById(CONSTANTS.SELECTORS.SUPPRESS_PANEL_STYLE_ID);
            if (el) el.remove();
        },

        findHeaderContainer() {
            const candidates = document.querySelectorAll('h1, h2, h3, p, span, div');
            for (const el of candidates) {
                if (!Utils.isVisible(el) || el.children.length > 0) continue;
                if ((el.textContent || '').trim() !== 'Run settings') continue;

                let row = el.parentElement;
                for (let depth = 0; depth < 4 && row && row !== document.body; depth++) {
                    if (row.closest('.cdk-overlay-container')) break;
                    const buttons = Array.from(row.querySelectorAll('button')).filter((b) => Utils.isVisible(b));
                    if (buttons.length >= 1 && buttons.length <= 6 && !row.querySelector('ms-chat-turn, ms-prompt-box')) {
                        return row;
                    }
                    row = row.parentElement;
                }
            }
            return null;
        },

        findCloseButton() {
            const explicit = document.querySelectorAll(
                'button[aria-label*="close run settings" i], button[aria-label*="hide run settings" i], button[aria-label*="toggle run settings" i]'
            );
            for (const btn of explicit) {
                if (Utils.isVisible(btn) && !btn.closest('.cdk-overlay-container')) return btn;
            }

            const header = this.findHeaderContainer();
            if (header) {
                const buttons = Array.from(header.querySelectorAll('button')).filter((b) => Utils.isVisible(b));
                for (const btn of buttons) {
                    const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
                    const text = (btn.textContent || '').trim().toLowerCase();
                    if (/close|hide|collapse|dismiss/.test(aria) || text === 'close') {
                        return btn;
                    }
                }
                if (buttons.length >= 2) {
                    const last = buttons[buttons.length - 1];
                    const lastText = (last.textContent || '').trim().toLowerCase();
                    if (!/get code|system instructions/.test(lastText)) {
                        return last;
                    }
                }
            }

            const fallback = document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
            return fallback && Utils.isVisible(fallback) ? fallback : null;
        },

        closeIfOpen() {
            if (!this.isOpen()) return false;
            const btn = this.findCloseButton();
            if (btn) {
                btn.click();
                return true;
            }
            return false;
        },

        setupManualOpenWatcher() {
            document.addEventListener('click', (e) => {
                const toggleBtn = e.target?.closest?.(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (toggleBtn) {
                    this.disablePanelSuppression();
                    if (Utils.isNewChatPage()) {
                        setTimeout(() => {
                            if (this.isOpen()) {
                                this.cacheOuterPanelSelector();
                                this.userClosedOnNewChat = false;
                                this.wasOpenOnNewChat = true;
                            } else {
                                this.userClosedOnNewChat = true;
                                this.wasOpenOnNewChat = false;
                            }
                        }, 150);
                    }
                }
            }, true);
        },

        onRouteOrDomTick(isScriptApplying, isNewChat) {
            if (isScriptApplying) return;

            if (isNewChat) {
                this.disablePanelSuppression();
                if (!this.wasNewChat) {
                    this.wasNewChat = true;
                    this.wasOpenOnNewChat = this.isOpen();
                    this.userClosedOnNewChat = false;
                    this.pendingAutoCloseUntil = 0;
                    if (this.wasOpenOnNewChat) this.cacheOuterPanelSelector();
                } else {
                    const openNow = this.isOpen();
                    if (openNow) this.cacheOuterPanelSelector();
                    if (this.wasOpenOnNewChat && !openNow) {
                        this.userClosedOnNewChat = true;
                    }
                    this.wasOpenOnNewChat = openNow;
                }
                return;
            }

            if (this.wasNewChat) {
                this.wasNewChat = false;
                if (this.userClosedOnNewChat) {
                    this.userClosedOnNewChat = false;
                    this.pendingAutoCloseUntil = Date.now() + 3000;
                    this.lastAutoCloseClickAt = 0;
                    this.enablePanelSuppression();
                    this.tryPendingAutoClose();
                    [40, 120, 260, 500, 900, 1500].forEach((delay) => {
                        setTimeout(() => this.tryPendingAutoClose(), delay);
                    });
                }
            }

            this.tryPendingAutoClose();
        },

        tryPendingAutoClose() {
            if (!this.pendingAutoCloseUntil) return;
            const now = Date.now();
            if (now > this.pendingAutoCloseUntil) {
                this.pendingAutoCloseUntil = 0;
                this.disablePanelSuppression();
                return;
            }
            if (this.isOpen() && now - this.lastAutoCloseClickAt > 200) {
                if (this.closeIfOpen()) {
                    this.lastAutoCloseClickAt = now;
                    setTimeout(() => {
                        if (!this.isOpen()) {
                            this.pendingAutoCloseUntil = 0;
                            this.disablePanelSuppression();
                        }
                    }, 250);
                }
            }
        }
    };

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
                RunSettingsPanelManager.closeIfOpen();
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
            RunSettingsPanelManager.cacheOuterPanelSelector();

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
                    const btn = document.querySelector(CONSTANTS.SELECTORS.CLOSE_MODAL_BTN);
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
                RunSettingsPanelManager.closeIfOpen();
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
                RunSettingsPanelManager.onRouteOrDomTick(false, Utils.isNewChatPage());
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
            promptPreview.rows = 8;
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
                resize: 'vertical',
                minHeight: '120px',
                maxHeight: '45vh',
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

    function init() {
        StyleManager.updateFontSize(Storage.getFontSize());
        SystemPromptManager.setupPromptLockGuards();
        RunSettingsPanelManager.setupManualOpenWatcher();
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

            const isNewChat = Utils.isNewChatPage();
            RunSettingsPanelManager.onRouteOrDomTick(SystemPromptManager.isApplying, isNewChat);

            if (isNewChat) {
                const token = SystemPromptManager.getCurrentChatToken();
                if (SystemPromptManager.promptDoneToken !== token || SystemPromptManager.toolsDoneToken !== token) {
                    SystemPromptManager.applyOnNewChat();
                }
            }
        };

        const origPushState = history.pushState;
        history.pushState = function (...args) {
            const ret = origPushState.apply(this, args);
            tick();
            return ret;
        };
        const origReplaceState = history.replaceState;
        history.replaceState = function (...args) {
            const ret = origReplaceState.apply(this, args);
            tick();
            return ret;
        };
        window.addEventListener('popstate', tick);

        let debounceTimer = null;
        const observer = new MutationObserver(() => {
            // Zero debounce while suppressing auto-save panel flash
            if (RunSettingsPanelManager.pendingAutoCloseUntil > 0) {
                tick();
                return;
            }

            const token = SystemPromptManager.getCurrentChatToken();
            const isNewChat = Utils.isNewChatPage();
            const needsWork =
                !document.getElementById(CONSTANTS.SELECTORS.SETTINGS_LINK_ID) ||
                window.location.href !== lastUrl ||
                Boolean(SystemPromptManager.findSystemInstructionsTextarea()) ||
                (isNewChat && (
                    SystemPromptManager.promptDoneToken !== token ||
                    SystemPromptManager.toolsDoneToken !== token ||
                    RunSettingsPanelManager.wasOpenOnNewChat !== RunSettingsPanelManager.isOpen()
                ));

            if (needsWork) {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(tick, 180);
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        tick();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
