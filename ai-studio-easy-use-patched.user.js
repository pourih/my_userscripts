// ==UserScript==
// @name         Google AI Studio easy use (Patched)
// @namespace    https://github.com/greenzorro/ai-studio-easy-use
// @version      1.2.4-patched
// @description  Auto-fill hardcoded system prompt, auto-enable Grounding/URL Context (including mobile drawer fallback), set prose font size, and add shortcuts
// @author       greenzorro (patched per user spec)
// @match        https://aistudio.google.com/*
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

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
        SELECTORS: {
            NAV_LIST: 'ms-nav-items-v2, ms-nav, nav',
            SYSTEM_PROMPT_BTN: 'button[aria-label="System instructions"]',
            SYSTEM_PROMPT_TEXTAREA: '.cdk-overlay-container textarea',
            CLOSE_PANEL_BTN: 'button[aria-label="Close panel"], .cdk-overlay-container button[aria-label*="Close" i]',
            RUN_SETTINGS_TOGGLE_BTN: 'button[aria-label*="run settings" i], button[aria-label*="settings panel" i]',
            NEW_CHAT_BTN: 'a[href="/prompts/new_chat"], button[aria-label*="New chat" i]',
            TOGGLE_DESCRIPTION: '.item-description',
            STYLE_ID: 'ai-studio-easy-use-font-style',
            SETTINGS_LINK_ID: 'easy-use-settings-link'
        },
        TOGGLE_LABELS: {
            GROUNDING: 'Grounding with Google Search',
            URL_CONTEXT: 'Browse the url context'
        }
    };

    const Utils = {
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

        isVisible: (el) => {
            if (!el) return false;
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        },

        async waitForElement(selector, timeoutMs = 2500, root = document) {
            const start = Date.now();
            while (Date.now() - start < timeoutMs) {
                const el = root.querySelector(selector);
                if (el && this.isVisible(el)) return el;
                await this.sleep(75);
            }
            return null;
        },

        async waitForCondition(fn, timeoutMs = 2500) {
            const start = Date.now();
            while (Date.now() - start < timeoutMs) {
                const result = fn();
                if (result) return result;
                await this.sleep(75);
            }
            return null;
        },

        setNativeTextareaValue(textarea, value) {
            const proto = window.HTMLTextAreaElement.prototype;
            const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
            if (descriptor && descriptor.set) {
                descriptor.set.call(textarea, value);
            } else {
                textarea.value = value;
            }
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.dispatchEvent(new Event('change', { bubbles: true }));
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
        updateFontSize(sizeKey) {
            const fontSize = CONSTANTS.FONT_SIZES[sizeKey] || CONSTANTS.FONT_SIZES[CONSTANTS.DEFAULTS.FONT_SIZE];
            let styleEl = document.getElementById(CONSTANTS.SELECTORS.STYLE_ID);
            if (!styleEl) {
                styleEl = document.createElement('style');
                styleEl.id = CONSTANTS.SELECTORS.STYLE_ID;
                document.head.appendChild(styleEl);
            }
            // Apply to prose blocks only; exclude code/pre so monospace sizing stays intact
            styleEl.textContent = `
                ms-cmark-node p,
                ms-cmark-node li,
                ms-cmark-node blockquote {
                    font-size: ${fontSize} !important;
                }
            `;
        }
    };

    const FeatureToggleManager = {
        findToggleButton(labelText) {
            const descriptions = Array.from(document.querySelectorAll(CONSTANTS.SELECTORS.TOGGLE_DESCRIPTION));
            const match = descriptions.find((el) => el.textContent && el.textContent.includes(labelText));
            if (!match) return null;

            const container = match.closest('.settings-item, ms-browse-as-a-tool-toggle, ms-grounding-with-google-search-toggle, .item-wrapper, div');
            if (!container) return null;

            return container.querySelector('button[role="switch"], mat-slide-toggle button, input[type="checkbox"]');
        },

        ensureToggleState(labelText, targetEnabled) {
            const toggle = this.findToggleButton(labelText);
            if (!toggle) return false;

            const isChecked =
                toggle.getAttribute('aria-checked') === 'true' ||
                toggle.classList.contains('mat-mdc-slide-toggle-checked') ||
                toggle.checked === true;

            if ((targetEnabled && !isChecked) || (!targetEnabled && isChecked)) {
                toggle.click();
            }
            return true;
        },

        async applyDefaultToggles(enableAll = true) {
            let openedDrawerByScript = false;

            // If toggles aren't currently in DOM (typical on narrow/mobile screens), open Run Settings briefly
            let hasGrounding = this.findToggleButton(CONSTANTS.TOGGLE_LABELS.GROUNDING);
            if (!hasGrounding) {
                const drawerToggle = document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (drawerToggle && Utils.isVisible(drawerToggle)) {
                    drawerToggle.click();
                    openedDrawerByScript = true;
                    hasGrounding = await Utils.waitForCondition(
                        () => this.findToggleButton(CONSTANTS.TOGGLE_LABELS.GROUNDING),
                        2500
                    );
                }
            }

            if (hasGrounding) {
                this.ensureToggleState(CONSTANTS.TOGGLE_LABELS.GROUNDING, enableAll);
                await Utils.sleep(100);
                this.ensureToggleState(CONSTANTS.TOGGLE_LABELS.URL_CONTEXT, enableAll);
            }

            if (openedDrawerByScript) {
                await Utils.sleep(120);
                const closeOrToggle =
                    document.querySelector(CONSTANTS.SELECTORS.CLOSE_PANEL_BTN) ||
                    document.querySelector(CONSTANTS.SELECTORS.RUN_SETTINGS_TOGGLE_BTN);
                if (closeOrToggle && Utils.isVisible(closeOrToggle)) {
                    closeOrToggle.click();
                }
            }
        },

        async toggleBothInteractive() {
            const groundingBtn = this.findToggleButton(CONSTANTS.TOGGLE_LABELS.GROUNDING);
            const currentlyOn = groundingBtn && groundingBtn.getAttribute('aria-checked') === 'true';
            await this.applyDefaultToggles(!currentlyOn);
        }
    };

    const SystemPromptManager = {
        isApplying: false,
        lastAppliedChatToken: null,

        getCurrentChatToken() {
            return window.location.pathname + window.location.search;
        },

        async applyOnNewChat(force = false) {
            const url = window.location.href;
            if (!url.includes('new_chat')) {
                this.lastAppliedChatToken = null;
                return;
            }

            const token = this.getCurrentChatToken();
            if (!force && (this.isApplying || this.lastAppliedChatToken === token)) {
                return;
            }

            this.isApplying = true;
            try {
                const sysBtn = await Utils.waitForElement(CONSTANTS.SELECTORS.SYSTEM_PROMPT_BTN, 3000);
                if (!sysBtn) return;

                sysBtn.click();
                const textarea = await Utils.waitForElement(CONSTANTS.SELECTORS.SYSTEM_PROMPT_TEXTAREA, 2500);
                if (textarea) {
                    if (textarea.value !== CONSTANTS.HARDCODED_SYSTEM_PROMPT) {
                        Utils.setNativeTextareaValue(textarea, CONSTANTS.HARDCODED_SYSTEM_PROMPT);
                        await Utils.sleep(180);
                    }
                    this.lastAppliedChatToken = token;
                }

                const closeBtn = await Utils.waitForElement(CONSTANTS.SELECTORS.CLOSE_PANEL_BTN, 1500);
                if (closeBtn) {
                    closeBtn.click();
                    await Utils.sleep(150);
                } else {
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                }

                await FeatureToggleManager.applyDefaultToggles(true);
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
            Object.assign(title.style, {
                margin: '0 0 14px 0',
                fontSize: '17px',
                fontWeight: '600'
            });

            const promptLabel = document.createElement('label');
            promptLabel.textContent = 'Hardcoded System Prompt (read-only)';
            Object.assign(promptLabel.style, {
                display: 'block',
                fontSize: '13px',
                marginBottom: '6px',
                color: '#c4c7c5'
            });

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
            Object.assign(fontLabel.style, {
                display: 'block',
                fontSize: '13px',
                marginBottom: '6px',
                color: '#c4c7c5'
            });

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
            Object.assign(btnRow.style, {
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '10px'
            });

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
        document.addEventListener('keydown', (e) => {
            const isMod = e.ctrlKey || e.metaKey;
            if (!isMod || e.altKey || e.shiftKey) return;

            const key = e.key.toLowerCase();
            if (key === 'i') {
                e.preventDefault();
                FeatureToggleManager.toggleBothInteractive();
            } else if (key === 'j') {
                e.preventDefault();
                const newChat = document.querySelector(CONSTANTS.SELECTORS.NEW_CHAT_BTN);
                if (newChat) {
                    SystemPromptManager.lastAppliedChatToken = null;
                    newChat.click();
                } else {
                    window.location.href = 'https://aistudio.google.com/prompts/new_chat';
                }
            }
        });
    }

    function init() {
        StyleManager.updateFontSize(Storage.getFontSize());
        setupShortcuts();

        let lastUrl = window.location.href;
        const onDomOrRouteUpdate = () => {
            ensureSettingsMenuLink();
            StyleManager.updateFontSize(Storage.getFontSize());

            if (window.location.href !== lastUrl) {
                lastUrl = window.location.href;
                SystemPromptManager.lastAppliedChatToken = null;
            }
            if (window.location.href.includes('new_chat')) {
                SystemPromptManager.applyOnNewChat();
            }
        };

        // Hook SPA history changes
        const origPushState = history.pushState;
        history.pushState = function (...args) {
            const ret = origPushState.apply(this, args);
            setTimeout(onDomOrRouteUpdate, 100);
            return ret;
        };
        window.addEventListener('popstate', () => setTimeout(onDomOrRouteUpdate, 100));

        // Watch Angular hydration & navigation updates
        let debounceTimer = null;
        const observer = new MutationObserver(() => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(onDomOrRouteUpdate, 200);
        });
        observer.observe(document.body, { childList: true, subtree: true });

        onDomOrRouteUpdate();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();