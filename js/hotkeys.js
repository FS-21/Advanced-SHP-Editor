import { t } from './translations.js';

const _hkStorageKey = 'ase_custom_hotkeys_v1';

export const HK_CATEGORIES = [
    { id: 'file', labelKey: 'hk_cat_file' },
    { id: 'edit', labelKey: 'hk_cat_edit' },
    { id: 'frames', labelKey: 'hk_cat_frames' },
    { id: 'view', labelKey: 'hk_cat_view' },
    { id: 'image', labelKey: 'hk_cat_image' },
    { id: 'tools', labelKey: 'hk_cat_tools' }
];

export const HK_ACTIONS = [
    // File
    { id: 'file_new', cat: 'file', labelKey: 'hk_act_file_new', defaultCombo: 'Ctrl+N', allowInInput: false },
    { id: 'file_open', cat: 'file', labelKey: 'hk_act_file_open', defaultCombo: 'Ctrl+O', allowInInput: false },
    { id: 'file_save', cat: 'file', labelKey: 'hk_act_file_save', defaultCombo: 'Ctrl+S', allowInInput: true },
    { id: 'file_save_as', cat: 'file', labelKey: 'hk_act_file_save_as', defaultCombo: 'Ctrl+Shift+S', allowInInput: true },
    { id: 'file_save_all', cat: 'file', labelKey: 'hk_act_file_save_all', defaultCombo: 'Ctrl+Alt+S', allowInInput: true },
    { id: 'file_close_tab', cat: 'file', labelKey: 'hk_act_file_close_tab', defaultCombo: 'Ctrl+W', allowInInput: true },
    { id: 'tab_next', cat: 'file', labelKey: 'hk_act_tab_next', defaultCombo: 'Ctrl+Tab', allowInInput: true },
    { id: 'tab_prev', cat: 'file', labelKey: 'hk_act_tab_prev', defaultCombo: 'Ctrl+Shift+Tab', allowInInput: true },
    { id: 'edit_preferences', cat: 'file', labelKey: 'hk_act_preferences', defaultCombo: 'Ctrl+,', allowInInput: true },

    // Edit
    { id: 'edit_undo', cat: 'edit', labelKey: 'hk_act_undo', defaultCombo: 'Ctrl+Z', tooltipElIds: ['btnUndo'] },
    { id: 'edit_redo', cat: 'edit', labelKey: 'hk_act_redo', defaultCombo: 'Ctrl+Y', tooltipElIds: ['btnRedo'] },
    { id: 'edit_cut', cat: 'edit', labelKey: 'hk_act_cut', defaultCombo: 'Ctrl+X' },
    { id: 'edit_copy', cat: 'edit', labelKey: 'hk_act_copy', defaultCombo: 'Ctrl+C' },
    { id: 'edit_paste_active', cat: 'edit', labelKey: 'hk_act_paste_active', defaultCombo: 'Ctrl+V' },
    { id: 'edit_paste_top', cat: 'edit', labelKey: 'hk_act_paste_top', defaultCombo: 'Ctrl+Shift+V' },
    { id: 'edit_paste_bottom', cat: 'edit', labelKey: 'hk_act_paste_bottom', defaultCombo: 'Ctrl+Alt+Shift+V' },
    { id: 'edit_paste_frame', cat: 'edit', labelKey: 'hk_act_paste_frame', defaultCombo: 'Ctrl+Alt+V' },
    { id: 'edit_fill', cat: 'edit', labelKey: 'hk_act_fill', defaultCombo: 'Backspace' },
    { id: 'edit_delete', cat: 'edit', labelKey: 'hk_act_delete', defaultCombo: 'Delete' },
    { id: 'edit_select_all', cat: 'edit', labelKey: 'hk_act_select_all', defaultCombo: 'Ctrl+A' },
    { id: 'edit_deselect', cat: 'edit', labelKey: 'hk_act_deselect', defaultCombo: 'Ctrl+D', tooltipElIds: ['btnToolDeselect'] },
    { id: 'edit_invert_sel', cat: 'edit', labelKey: 'hk_act_invert_sel', defaultCombo: 'Ctrl+I' },

    // Frames & Navigation
    { id: 'frame_prev', cat: 'frames', labelKey: 'hk_act_frame_prev', defaultCombo: 'ArrowUp' },
    { id: 'frame_next', cat: 'frames', labelKey: 'hk_act_frame_next', defaultCombo: 'ArrowDown' },
    { id: 'frame_prev_always', cat: 'frames', labelKey: 'hk_act_frame_prev_always', defaultCombo: 'PageUp' },
    { id: 'frame_next_always', cat: 'frames', labelKey: 'hk_act_frame_next_always', defaultCombo: 'PageDown' },
    { id: 'frame_add', cat: 'frames', labelKey: 'hk_act_frame_add', defaultCombo: '' },
    { id: 'frame_delete', cat: 'frames', labelKey: 'hk_act_frame_delete', defaultCombo: '' },

    // View
    { id: 'view_zoom_in', cat: 'view', labelKey: 'hk_act_zoom_in', defaultCombo: 'Ctrl++' },
    { id: 'view_zoom_out', cat: 'view', labelKey: 'hk_act_zoom_out', defaultCombo: 'Ctrl+-' },
    { id: 'view_zoom_100', cat: 'view', labelKey: 'hk_act_zoom_100', defaultCombo: 'Ctrl+1' },
    { id: 'view_zoom_sel', cat: 'view', labelKey: 'hk_act_zoom_sel', defaultCombo: 'Ctrl+B' },
    { id: 'view_show_center', cat: 'view', labelKey: 'hk_act_show_center', defaultCombo: 'Ctrl+0' },
    { id: 'view_toggle_grid', cat: 'view', labelKey: 'hk_act_toggle_grid', defaultCombo: 'G', tooltipElIds: ['btnToggleGrid'] },
    { id: 'view_grid_light', cat: 'view', labelKey: 'hk_act_grid_light', defaultCombo: 'Ctrl+L' },
    { id: 'view_grid_dark', cat: 'view', labelKey: 'hk_act_grid_dark', defaultCombo: 'Ctrl+Alt+L' },
    { id: 'view_preview', cat: 'view', labelKey: 'hk_act_preview', defaultCombo: 'Alt+Q', tooltipElIds: ['btnOpenPreview'] },

    // Image
    { id: 'img_crop', cat: 'image', labelKey: 'hk_act_crop', defaultCombo: 'Ctrl+Shift+X', tooltipElIds: ['btnToolCrop'] },
    { id: 'img_resize', cat: 'image', labelKey: 'hk_act_resize_img', defaultCombo: 'Ctrl+R' },
    { id: 'img_resize_canvas', cat: 'image', labelKey: 'hk_act_resize_canvas', defaultCombo: 'Ctrl+Shift+R' },
    { id: 'img_rot_cw', cat: 'image', labelKey: 'hk_act_rot_cw', defaultCombo: 'Ctrl+H' },
    { id: 'img_rot_ccw', cat: 'image', labelKey: 'hk_act_rot_ccw', defaultCombo: 'Ctrl+G' },
    { id: 'img_flatten', cat: 'image', labelKey: 'hk_act_flatten', defaultCombo: 'Ctrl+Shift+F' },
    { id: 'tool_fix_shadows', cat: 'image', labelKey: 'hk_act_fix_shadows', defaultCombo: 'Alt+I' },

    // Tools
    { id: 'tool_pencil', cat: 'tools', labelKey: 'hk_act_tool_pencil', defaultCombo: 'P', tooltipElIds: ['btnToolPencil'] },
    { id: 'tool_line', cat: 'tools', labelKey: 'hk_act_tool_line', defaultCombo: 'L', tooltipElIds: ['btnToolLine'] },
    { id: 'tool_rect', cat: 'tools', labelKey: 'hk_act_tool_rect', defaultCombo: 'R', tooltipElIds: ['btnToolRect'] },
    { id: 'tool_eraser', cat: 'tools', labelKey: 'hk_act_tool_eraser', defaultCombo: 'E', tooltipElIds: ['btnToolEraser'] },
    { id: 'tool_move', cat: 'tools', labelKey: 'hk_act_tool_move', defaultCombo: 'M', tooltipElIds: ['btnToolMovePixels', 'btnToolMoveSelection'] },
    { id: 'tool_select', cat: 'tools', labelKey: 'hk_act_tool_select', defaultCombo: 'S', tooltipElIds: ['btnToolSelect'] },
    { id: 'tool_lasso', cat: 'tools', labelKey: 'hk_act_tool_lasso', defaultCombo: 'N', tooltipElIds: ['btnToolLasso'] },
    { id: 'tool_wand', cat: 'tools', labelKey: 'hk_act_tool_wand', defaultCombo: 'W', tooltipElIds: ['btnToolWand'] },
    { id: 'tool_spray', cat: 'tools', labelKey: 'hk_act_tool_spray', defaultCombo: 'Y', tooltipElIds: ['btnToolSpray'] },
    { id: 'tool_fill', cat: 'tools', labelKey: 'hk_act_tool_fill', defaultCombo: 'F', tooltipElIds: ['btnToolFill'] },
    { id: 'tool_picker', cat: 'tools', labelKey: 'hk_act_tool_picker', defaultCombo: 'I', tooltipElIds: ['btnToolPicker'] }
];

const _hkActionMap = new Map(HK_ACTIONS.map(a => [a.id, a]));
let _hkBindings = {};
let _hkRecordingActionId = null;
let _hkCaptureHandler = null;
let _hkStatusMsg = '';
let _hkStatusType = 'info';

function _hkLoadBindings() {
    _hkBindings = {};
    HK_ACTIONS.forEach(a => {
        _hkBindings[a.id] = a.defaultCombo;
    });
    try {
        const raw = localStorage.getItem(_hkStorageKey);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                Object.entries(parsed).forEach(([id, combo]) => {
                    if (_hkActionMap.has(id) && typeof combo === 'string') {
                        _hkBindings[id] = combo;
                    }
                });
            }
        }
    } catch (err) {
        console.warn('[Hotkeys] Failed to load custom bindings:', err);
    }
}

function _hkSaveBindings() {
    try {
        const overrides = {};
        HK_ACTIONS.forEach(a => {
            if (_hkBindings[a.id] !== a.defaultCombo) {
                overrides[a.id] = _hkBindings[a.id];
            }
        });
        if (Object.keys(overrides).length === 0) {
            localStorage.removeItem(_hkStorageKey);
        } else {
            localStorage.setItem(_hkStorageKey, JSON.stringify(overrides));
        }
    } catch (err) {
        console.warn('[Hotkeys] Failed to save custom bindings:', err);
    }
}

_hkLoadBindings();

const _hkModifierOnlyKeys = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph']);

export function hkEventToCombo(e) {
    if (!e || !e.key) return '';
    if (_hkModifierOnlyKeys.has(e.key)) return '';

    const ctrl = !!(e.ctrlKey || e.metaKey);
    const alt = !!e.altKey;
    let shift = !!e.shiftKey;

    const code = e.code || '';
    const key = e.key;
    let mainKey = '';

    if (code === 'NumpadAdd' || key === '+' || (code === 'Equal' && (ctrl || alt || !shift))) {
        mainKey = '+';
        if (code === 'Equal' && key === '+') shift = false;
    } else if (code === 'NumpadSubtract' || key === '-' || (code === 'Minus' && !shift)) {
        mainKey = '-';
    } else if (code === 'Comma' || key === ',') {
        mainKey = ',';
    } else if (code === 'Period' || key === '.') {
        mainKey = '.';
    } else if (code === 'BracketLeft' || key === '[') {
        mainKey = '[';
    } else if (code === 'BracketRight' || key === ']') {
        mainKey = ']';
    } else if (code === 'Slash' || key === '/') {
        mainKey = '/';
    } else if (code === 'Backslash' || key === '\\') {
        mainKey = '\\';
    } else if (code === 'Semicolon' || key === ';') {
        mainKey = ';';
    } else if (code === 'Quote' || key === "'") {
        mainKey = "'";
    } else if (code === 'Backquote' || key === '`') {
        mainKey = '`';
    } else if (code === 'Delete' || key === 'Delete' || key === 'Del') {
        mainKey = 'Delete';
    } else if (code === 'Backspace' || key === 'Backspace') {
        mainKey = 'Backspace';
    } else if (code === 'Tab' || key === 'Tab') {
        mainKey = 'Tab';
    } else if (code === 'Space' || key === ' ') {
        mainKey = 'Space';
    } else if (code === 'Enter' || code === 'NumpadEnter' || key === 'Enter') {
        mainKey = 'Enter';
    } else if (code === 'Escape' || key === 'Escape') {
        mainKey = 'Escape';
    } else if (/^Arrow(Up|Down|Left|Right)$/.test(key)) {
        mainKey = key;
    } else if (/^Page(Up|Down)$/.test(key)) {
        mainKey = key;
    } else if (key === 'Home' || key === 'End' || key === 'Insert') {
        mainKey = key;
    } else if (/^F([1-9]|1[0-2])$/.test(key)) {
        mainKey = key;
    } else if (/^Key[A-Z]$/.test(code)) {
        mainKey = code.slice(3);
    } else if (/^Digit[0-9]$/.test(code)) {
        mainKey = code.slice(5);
    } else if (/^Numpad[0-9]$/.test(code)) {
        mainKey = code.slice(6);
    } else if (key.length === 1) {
        mainKey = key.toUpperCase();
    } else {
        mainKey = key;
    }

    if (!mainKey) return '';

    const parts = [];
    if (ctrl) parts.push('Ctrl');
    if (alt) parts.push('Alt');
    if (shift) parts.push('Shift');
    parts.push(mainKey);
    return parts.join('+');
}

export function hkFormatCombo(combo) {
    if (!combo) return '';
    return combo
        .replace(/\bDelete\b/g, 'Del')
        .replace(/\bArrowUp\b/g, '↑')
        .replace(/\bArrowDown\b/g, '↓')
        .replace(/\bArrowLeft\b/g, '←')
        .replace(/\bArrowRight\b/g, '→')
        .replace(/\bPageUp\b/g, 'PgUp')
        .replace(/\bPageDown\b/g, 'PgDn');
}

export function hkGetBinding(actionId) {
    return _hkBindings[actionId] !== undefined ? _hkBindings[actionId] : '';
}

export function hkSetBinding(actionId, combo) {
    if (!_hkActionMap.has(actionId)) return null;
    let displacedAction = null;
    if (combo) {
        for (const action of HK_ACTIONS) {
            if (action.id !== actionId && _hkBindings[action.id] === combo) {
                _hkBindings[action.id] = '';
                displacedAction = action;
            }
        }
    }
    _hkBindings[actionId] = combo || '';
    _hkSaveBindings();
    syncMenuShortcuts();
    return displacedAction;
}

export function hkResetBinding(actionId) {
    const action = _hkActionMap.get(actionId);
    if (!action) return null;
    return hkSetBinding(actionId, action.defaultCombo);
}

export function hkResetAllBindings() {
    HK_ACTIONS.forEach(a => {
        _hkBindings[a.id] = a.defaultCombo;
    });
    _hkSaveBindings();
    syncMenuShortcuts();
}

export function hkFindActionForEvent(e) {
    const combo = hkEventToCombo(e);
    if (!combo) return null;
    for (const action of HK_ACTIONS) {
        if (_hkBindings[action.id] === combo) {
            return action;
        }
    }
    return null;
}

export function hkIsRecording() {
    return _hkRecordingActionId !== null;
}

export function hkCancelRecording() {
    if (_hkCaptureHandler) {
        window.removeEventListener('keydown', _hkCaptureHandler, true);
        _hkCaptureHandler = null;
    }
    _hkRecordingActionId = null;
    window._hkIsRecording = false;
}

function _hkStripTrailingShortcut(text) {
    if (!text) return '';
    return text.replace(/\s*\([^()]+\)\s*$/, '').trim();
}

export function syncMenuShortcuts() {
    if (typeof document === 'undefined') return;

    document.querySelectorAll('.shortcut[data-shortcut-action]').forEach(span => {
        const actionId = span.getAttribute('data-shortcut-action');
        if (!actionId) return;
        const combo = hkGetBinding(actionId);
        const formatted = hkFormatCombo(combo);
        span.textContent = formatted;
        span.style.display = formatted ? '' : 'none';
    });

    HK_ACTIONS.forEach(action => {
        if (!action.tooltipElIds || !action.tooltipElIds.length) return;
        const formatted = hkFormatCombo(hkGetBinding(action.id));
        action.tooltipElIds.forEach(elId => {
            const el = document.getElementById(elId);
            if (!el) return;
            const i18nKey = el.getAttribute('data-i18n-tooltip') || el.getAttribute('data-i18n-title');
            if (!i18nKey) return;
            const rawText = t(i18nKey);
            const baseText = _hkStripTrailingShortcut(rawText);
            const finalText = formatted ? `${baseText} (${formatted})` : baseText;
            if (el.hasAttribute('data-i18n-tooltip')) {
                el.setAttribute('data-tooltip', finalText);
            } else {
                el.setAttribute('data-title', finalText);
            }
        });
    });
}

function _hkUpdateStatusBanner(msg, type = 'info') {
    _hkStatusMsg = msg || '';
    _hkStatusType = type || 'info';
    const banner = document.getElementById('hkStatusBanner');
    if (!banner) return;
    if (!_hkStatusMsg) {
        banner.style.display = 'none';
        banner.textContent = '';
        banner.className = 'hk-status-banner';
        return;
    }
    banner.style.display = 'block';
    banner.textContent = _hkStatusMsg;
    banner.className = `hk-status-banner hk-status-${_hkStatusType}`;
}

export function renderHotkeysPreferencesUI() {
    const container = document.getElementById('hotkeysTableContainer');
    if (!container) return;

    const searchInput = document.getElementById('inpHotkeySearch');
    const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
    container.innerHTML = '';

    let totalShown = 0;

    HK_CATEGORIES.forEach(cat => {
        const catActions = HK_ACTIONS.filter(action => {
            if (action.cat !== cat.id) return false;
            if (!query) return true;
            const label = t(action.labelKey).toLowerCase();
            const combo = hkFormatCombo(hkGetBinding(action.id)).toLowerCase();
            const rawCombo = hkGetBinding(action.id).toLowerCase();
            return label.includes(query) || combo.includes(query) || rawCombo.includes(query);
        });

        if (catActions.length === 0) return;
        totalShown += catActions.length;

        const groupEl = document.createElement('div');
        groupEl.className = 'hk-group';

        const headerEl = document.createElement('div');
        headerEl.className = 'hk-group-header';
        headerEl.textContent = t(cat.labelKey);
        groupEl.appendChild(headerEl);

        catActions.forEach(action => {
            const currentCombo = hkGetBinding(action.id);
            const isModified = currentCombo !== action.defaultCombo;
            const isRecording = _hkRecordingActionId === action.id;

            const rowEl = document.createElement('div');
            rowEl.className = 'hk-row' + (isModified ? ' hk-modified' : '');

            const labelEl = document.createElement('div');
            labelEl.className = 'hk-action-label';
            labelEl.textContent = t(action.labelKey);
            rowEl.appendChild(labelEl);

            const controlsEl = document.createElement('div');
            controlsEl.className = 'hk-row-controls';

            const bindBtn = document.createElement('button');
            bindBtn.type = 'button';
            bindBtn.className = 'hk-bind-btn' + (isRecording ? ' recording' : '') + (!currentCombo ? ' unbound' : '');
            if (isRecording) {
                bindBtn.textContent = t('hk_press_keys');
            } else {
                bindBtn.textContent = currentCombo ? hkFormatCombo(currentCombo) : t('hk_unbound');
            }
            bindBtn.title = t('hk_tt_click_rebind');
            bindBtn.onclick = () => _hkStartRecording(action.id);
            controlsEl.appendChild(bindBtn);

            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'hk-icon-btn';
            clearBtn.textContent = '✕';
            clearBtn.title = t('hk_tt_clear');
            clearBtn.disabled = !currentCombo;
            clearBtn.onclick = () => {
                hkCancelRecording();
                hkSetBinding(action.id, '');
                _hkUpdateStatusBanner('', 'info');
                renderHotkeysPreferencesUI();
            };
            controlsEl.appendChild(clearBtn);

            const resetBtn = document.createElement('button');
            resetBtn.type = 'button';
            resetBtn.className = 'hk-icon-btn';
            resetBtn.textContent = '↺';
            resetBtn.title = t('hk_tt_reset_one');
            resetBtn.disabled = !isModified;
            resetBtn.onclick = () => {
                hkCancelRecording();
                const displaced = hkResetBinding(action.id);
                if (displaced) {
                    _hkUpdateStatusBanner(
                        t('hk_msg_reassigned', {
                            key: hkFormatCombo(action.defaultCombo),
                            action: t(displaced.labelKey)
                        }),
                        'warning'
                    );
                } else {
                    _hkUpdateStatusBanner('', 'info');
                }
                renderHotkeysPreferencesUI();
            };
            controlsEl.appendChild(resetBtn);

            rowEl.appendChild(controlsEl);
            groupEl.appendChild(rowEl);
        });

        container.appendChild(groupEl);
    });

    if (totalShown === 0) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'hk-empty';
        emptyEl.textContent = t('hk_no_matches');
        container.appendChild(emptyEl);
    }
}

function _hkStartRecording(actionId) {
    if (_hkRecordingActionId === actionId) {
        hkCancelRecording();
        _hkUpdateStatusBanner('', 'info');
        renderHotkeysPreferencesUI();
        return;
    }

    hkCancelRecording();
    _hkRecordingActionId = actionId;
    window._hkIsRecording = true;

    const action = _hkActionMap.get(actionId);
    _hkUpdateStatusBanner(
        t('hk_recording_hint', { action: action ? t(action.labelKey) : actionId }),
        'info'
    );
    renderHotkeysPreferencesUI();

    _hkCaptureHandler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
        }

        if (e.key === 'Escape' || e.code === 'Escape') {
            hkCancelRecording();
            _hkUpdateStatusBanner('', 'info');
            renderHotkeysPreferencesUI();
            return;
        }

        const combo = hkEventToCombo(e);
        if (!combo) return;

        const targetId = _hkRecordingActionId;
        hkCancelRecording();
        const displaced = hkSetBinding(targetId, combo);
        if (displaced) {
            _hkUpdateStatusBanner(
                t('hk_msg_reassigned', {
                    key: hkFormatCombo(combo),
                    action: t(displaced.labelKey)
                }),
                'warning'
            );
        } else {
            _hkUpdateStatusBanner('', 'info');
        }
        renderHotkeysPreferencesUI();
    };

    window.addEventListener('keydown', _hkCaptureHandler, true);
}

export function initHotkeysUI() {
    const searchInput = document.getElementById('inpHotkeySearch');
    if (searchInput && !searchInput._hkBound) {
        searchInput._hkBound = true;
        searchInput.addEventListener('input', () => {
            renderHotkeysPreferencesUI();
        });
    }

    const resetAllBtn = document.getElementById('btnHotkeysResetAll');
    if (resetAllBtn && !resetAllBtn._hkBound) {
        resetAllBtn._hkBound = true;
        resetAllBtn.addEventListener('click', () => {
            hkCancelRecording();
            hkResetAllBindings();
            _hkUpdateStatusBanner(t('hk_msg_reset_all_done'), 'success');
            renderHotkeysPreferencesUI();
        });
    }

    window.syncMenuShortcuts = syncMenuShortcuts;
    window.renderHotkeysPreferencesUI = renderHotkeysPreferencesUI;
    window.hkCancelRecording = hkCancelRecording;
    syncMenuShortcuts();
}
