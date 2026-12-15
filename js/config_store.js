/**
 * Unified Configuration Store
 * - Desktop (Tauri/Rust): reads synchronously from window.__ASE_NATIVE_CONFIG__ /
 *   window.__ASE_CAMEO_CONFIG__ and writes atomically to INI files via Tauri IPC.
 *   Never touches localStorage in desktop mode.
 * - Web / Standalone HTML / PWA: persists seamlessly to localStorage.
 */

import {
    nativeSaveAppConfig,
    nativeSaveCameoConfig,
    nativeClearCameoConfig
} from './native_bridge.js';

const _CFG_LS_LANG = 'shp_editor_lang';
const _CFG_LS_DEFAULT_COMP = 'ase_pref_default_comp';
const _CFG_LS_DEFAULT_COMP_TD_RA = 'ase_pref_default_comp_td_ra';
const _CFG_LS_STARTUP_PAL = 'ase_pref_startup_pal';
const _CFG_LS_SHOW_GRID = 'ase_pref_show_grid';
const _CFG_LS_SHOW_RELOADED = 'ase_pref_show_cncreloaded';
const _CFG_LS_SHOW_SPLASH = 'ase_pref_show_splash';
const _CFG_LS_LAST_NATIVE_DIR = 'last_native_directory';
const _CFG_LS_UPDATE_PREFS = 'ase_update_prefs';
const _CFG_LS_HOTKEYS = 'ase_custom_hotkeys_v1';
const _CFG_LS_PAL_LIB = 'shpEditor_paletteLib';
const _CFG_LS_CAMEO_STATE = 'ase_cameo_generator_state_v1';
const _CFG_LS_CAMEO_IMAGE = 'ase_cameo_generator_image_v1';
const _CFG_LS_FORCE_DESKTOP_UI = 'force_desktop_ui';

const _CFG_VALID_LANGS = new Set(['en', 'es', 'de', 'fr', 'ru', 'zh-hans', 'zh-hant']);

let _cfgNativeCache = null;
let _cfgNativeSaveQueue = Promise.resolve();

let _cfgCameoCache = undefined;
let _cfgCameoSaveQueue = Promise.resolve();
let _cfgCameoDebounceTimer = null;
let _cfgCameoPendingSnapshot = null;

export function isDesktopConfigMode() {
    if (typeof window !== 'undefined') {
        if (window.__ASE_NATIVE_CONFIG__ && typeof window.__ASE_NATIVE_CONFIG__ === 'object') {
            return true;
        }
        if (window.__TAURI__ || window.__TAURI_INTERNALS__ || window.__TAURI_IPC__) {
            return true;
        }
    }
    if (typeof location !== 'undefined' && (location.protocol === 'tauri:' || location.hostname.includes('tauri.localhost'))) {
        return true;
    }
    return false;
}

function _cfgDefaultNativeObject() {
    return {
        configPath: '',
        isPortable: true,
        general: {
            language: 'en',
            defaultCompression: 3,
            defaultCompressionTdRa: 80,
            startupPalette: 'remember',
            showGrid: false,
            showCnCReloaded: true,
            showSplash: true,
            lastNativeDirectory: ''
        },
        window: null,
        updates: {
            checkOnStartup: true,
            skippedVersion: '',
            lastCheckTs: 0
        },
        hotkeys: {},
        paletteLibrary: {
            pinned: [],
            lastUsed: [],
            usageCount: {},
            customFolders: [],
            customPalettes: []
        }
    };
}

function _cfgNormalizeNative(raw) {
    const def = _cfgDefaultNativeObject();
    if (!raw || typeof raw !== 'object') return def;

    const g = (raw.general && typeof raw.general === 'object') ? raw.general : {};
    const u = (raw.updates && typeof raw.updates === 'object') ? raw.updates : {};
    const p = (raw.paletteLibrary && typeof raw.paletteLibrary === 'object') ? raw.paletteLibrary : {};
    const h = (raw.hotkeys && typeof raw.hotkeys === 'object') ? raw.hotkeys : {};

    const lang = (typeof g.language === 'string' && _CFG_VALID_LANGS.has(g.language.toLowerCase()))
        ? g.language.toLowerCase()
        : 'en';
    const comp = (Number(g.defaultCompression) === 1) ? 1 : 3;
    const compTdRa = (Number(g.defaultCompressionTdRa) === 0) ? 0 : 80;
    const startupPal = (typeof g.startupPalette === 'string' && g.startupPalette.trim())
        ? g.startupPalette.trim()
        : 'remember';

    return {
        configPath: typeof raw.configPath === 'string' ? raw.configPath : '',
        isPortable: raw.isPortable !== false,
        general: {
            language: lang,
            defaultCompression: comp,
            defaultCompressionTdRa: compTdRa,
            startupPalette: startupPal,
            showGrid: Boolean(g.showGrid),
            showCnCReloaded: g.showCnCReloaded !== false,
            showSplash: g.showSplash !== false,
            lastNativeDirectory: typeof g.lastNativeDirectory === 'string' ? g.lastNativeDirectory : ''
        },
        window: (raw.window && typeof raw.window === 'object') ? { ...raw.window } : null,
        updates: {
            checkOnStartup: u.checkOnStartup !== false,
            skippedVersion: typeof u.skippedVersion === 'string' ? u.skippedVersion : '',
            lastCheckTs: (typeof u.lastCheckTs === 'number' && Number.isFinite(u.lastCheckTs)) ? u.lastCheckTs : 0
        },
        hotkeys: { ...h },
        paletteLibrary: {
            pinned: Array.isArray(p.pinned) ? p.pinned.slice() : [],
            lastUsed: Array.isArray(p.lastUsed) ? p.lastUsed.map(e => ({
                id: String(e.id || ''),
                name: String(e.name || ''),
                path: Array.isArray(e.path) ? e.path.map(String) : []
            })) : [],
            usageCount: (p.usageCount && typeof p.usageCount === 'object') ? { ...p.usageCount } : {},
            customFolders: Array.isArray(p.customFolders) ? p.customFolders.map(String) : [],
            customPalettes: Array.isArray(p.customPalettes) ? p.customPalettes.map(cp => ({
                id: String(cp.id || ''),
                name: String(cp.name || ''),
                path: typeof cp.path === 'string' ? cp.path : '',
                format: cp.format === 'jasc8' ? 'jasc8' : 'westwood6',
                colors: Array.isArray(cp.colors) ? cp.colors.map(c => Array.isArray(c) ? [c[0] | 0, c[1] | 0, c[2] | 0] : [0, 0, 0]) : []
            })) : []
        }
    };
}

function _cfgEnsureNative() {
    if (!_cfgNativeCache) {
        const boot = (typeof window !== 'undefined' && window.__ASE_NATIVE_CONFIG__)
            ? window.__ASE_NATIVE_CONFIG__
            : null;
        _cfgNativeCache = _cfgNormalizeNative(boot);
    }
    return _cfgNativeCache;
}

function _cfgQueueNativeSave() {
    if (!isDesktopConfigMode()) return;
    const state = _cfgEnsureNative();
    const snapshot = JSON.parse(JSON.stringify(state));
    if (typeof window !== 'undefined') {
        window.__ASE_NATIVE_CONFIG__ = snapshot;
    }
    _cfgNativeSaveQueue = _cfgNativeSaveQueue
        .then(() => nativeSaveAppConfig(snapshot))
        .catch(err => {
            console.warn('[ConfigStore] Failed to save INI config:', err);
        });
}

// ---------------------------------------------------------------------------
// General Preferences
// ---------------------------------------------------------------------------

export function cfgGetLanguage() {
    if (isDesktopConfigMode()) {
        return _cfgEnsureNative().general.language || 'en';
    }
    try {
        return localStorage.getItem(_CFG_LS_LANG) || 'en';
    } catch (_) {
        return 'en';
    }
}

export function cfgSetLanguage(lang) {
    const clean = (typeof lang === 'string' && _CFG_VALID_LANGS.has(lang.toLowerCase()))
        ? lang.toLowerCase()
        : 'en';
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        if (cfg.general.language === clean) return;
        cfg.general.language = clean;
        _cfgQueueNativeSave();
        return;
    }
    try {
        localStorage.setItem(_CFG_LS_LANG, clean);
    } catch (_) {}
}

export function cfgGetDefaultCompression() {
    if (isDesktopConfigMode()) {
        const v = _cfgEnsureNative().general.defaultCompression;
        return v === 1 ? 1 : 3;
    }
    try {
        const parsed = parseInt(localStorage.getItem(_CFG_LS_DEFAULT_COMP), 10);
        return (parsed === 1 || parsed === 3) ? parsed : 3;
    } catch (_) {
        return 3;
    }
}

export function cfgGetDefaultCompressionTdRa() {
    if (isDesktopConfigMode()) {
        const v = _cfgEnsureNative().general.defaultCompressionTdRa;
        return v === 0 ? 0 : 80;
    }
    try {
        const raw = localStorage.getItem(_CFG_LS_DEFAULT_COMP_TD_RA);
        if (raw === '0') return 0;
        if (raw === '80') return 80;
        return 80;
    } catch (_) {
        return 80;
    }
}

export function cfgGetStartupPalette() {
    if (isDesktopConfigMode()) {
        return _cfgEnsureNative().general.startupPalette || 'remember';
    }
    try {
        return localStorage.getItem(_CFG_LS_STARTUP_PAL) || 'remember';
    } catch (_) {
        return 'remember';
    }
}

export function cfgGetShowGrid() {
    if (isDesktopConfigMode()) {
        return Boolean(_cfgEnsureNative().general.showGrid);
    }
    try {
        return localStorage.getItem(_CFG_LS_SHOW_GRID) === '1';
    } catch (_) {
        return false;
    }
}

export function cfgGetShowCnCReloaded() {
    if (isDesktopConfigMode()) {
        return _cfgEnsureNative().general.showCnCReloaded !== false;
    }
    try {
        return localStorage.getItem(_CFG_LS_SHOW_RELOADED) !== '0';
    } catch (_) {
        return true;
    }
}

export function cfgSetShowCnCReloaded(enabled) {
    const val = Boolean(enabled);
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        if (cfg.general.showCnCReloaded === val) return;
        cfg.general.showCnCReloaded = val;
        _cfgQueueNativeSave();
        return;
    }
    try {
        localStorage.setItem(_CFG_LS_SHOW_RELOADED, val ? '1' : '0');
    } catch (_) {}
}

export function cfgGetShowSplash() {
    if (isDesktopConfigMode()) {
        return _cfgEnsureNative().general.showSplash !== false;
    }
    try {
        return localStorage.getItem(_CFG_LS_SHOW_SPLASH) !== '0';
    } catch (_) {
        return true;
    }
}

export function cfgGetLastNativeDirectory() {
    if (isDesktopConfigMode()) {
        return _cfgEnsureNative().general.lastNativeDirectory || '';
    }
    try {
        return localStorage.getItem(_CFG_LS_LAST_NATIVE_DIR) || '';
    } catch (_) {
        return '';
    }
}

export function cfgSetLastNativeDirectory(dir) {
    const clean = typeof dir === 'string' ? dir : '';
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        if (cfg.general.lastNativeDirectory === clean) return;
        cfg.general.lastNativeDirectory = clean;
        _cfgQueueNativeSave();
        return;
    }
    try {
        localStorage.setItem(_CFG_LS_LAST_NATIVE_DIR, clean);
    } catch (_) {}
}

export function cfgGetForceDesktopUi() {
    if (isDesktopConfigMode()) return true;
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(_CFG_LS_FORCE_DESKTOP_UI) === '1';
    } catch (_) {
        return false;
    }
}

export function cfgSaveGeneralPrefs(partial) {
    if (!partial || typeof partial !== 'object') return;
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        let changed = false;
        if (partial.defaultCompression !== undefined) {
            const v = Number(partial.defaultCompression) === 1 ? 1 : 3;
            if (cfg.general.defaultCompression !== v) {
                cfg.general.defaultCompression = v;
                changed = true;
            }
        }
        if (partial.defaultCompressionTdRa !== undefined) {
            const v = Number(partial.defaultCompressionTdRa) === 0 ? 0 : 80;
            if (cfg.general.defaultCompressionTdRa !== v) {
                cfg.general.defaultCompressionTdRa = v;
                changed = true;
            }
        }
        if (partial.startupPalette !== undefined) {
            const v = String(partial.startupPalette || 'remember').trim() || 'remember';
            if (cfg.general.startupPalette !== v) {
                cfg.general.startupPalette = v;
                changed = true;
            }
        }
        if (partial.showGrid !== undefined) {
            const v = Boolean(partial.showGrid);
            if (cfg.general.showGrid !== v) {
                cfg.general.showGrid = v;
                changed = true;
            }
        }
        if (partial.showCnCReloaded !== undefined) {
            const v = Boolean(partial.showCnCReloaded);
            if (cfg.general.showCnCReloaded !== v) {
                cfg.general.showCnCReloaded = v;
                changed = true;
            }
        }
        if (partial.showSplash !== undefined) {
            const v = Boolean(partial.showSplash);
            if (cfg.general.showSplash !== v) {
                cfg.general.showSplash = v;
                changed = true;
            }
        }
        if (changed) {
            _cfgQueueNativeSave();
        }
        return;
    }

    try {
        if (partial.defaultCompression !== undefined) {
            localStorage.setItem(_CFG_LS_DEFAULT_COMP, String(partial.defaultCompression));
        }
        if (partial.defaultCompressionTdRa !== undefined) {
            localStorage.setItem(_CFG_LS_DEFAULT_COMP_TD_RA, String(partial.defaultCompressionTdRa));
        }
        if (partial.startupPalette !== undefined) {
            localStorage.setItem(_CFG_LS_STARTUP_PAL, String(partial.startupPalette));
        }
        if (partial.showGrid !== undefined) {
            localStorage.setItem(_CFG_LS_SHOW_GRID, partial.showGrid ? '1' : '0');
        }
        if (partial.showCnCReloaded !== undefined) {
            localStorage.setItem(_CFG_LS_SHOW_RELOADED, partial.showCnCReloaded ? '1' : '0');
        }
        if (partial.showSplash !== undefined) {
            localStorage.setItem(_CFG_LS_SHOW_SPLASH, partial.showSplash ? '1' : '0');
        }
    } catch (_) {}
}

// ---------------------------------------------------------------------------
// Updates Preferences ([Updates])
// ---------------------------------------------------------------------------

export function cfgGetUpdatePrefs() {
    const defaults = {
        checkOnStartup: true,
        skippedVersion: '',
        lastCheckTs: 0
    };
    if (isDesktopConfigMode()) {
        const u = _cfgEnsureNative().updates;
        return {
            checkOnStartup: u.checkOnStartup !== false,
            skippedVersion: typeof u.skippedVersion === 'string' ? u.skippedVersion : '',
            lastCheckTs: (typeof u.lastCheckTs === 'number' && Number.isFinite(u.lastCheckTs)) ? u.lastCheckTs : 0
        };
    }
    try {
        const raw = localStorage.getItem(_CFG_LS_UPDATE_PREFS);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return defaults;
        return {
            checkOnStartup: parsed.checkOnStartup !== false,
            skippedVersion: typeof parsed.skippedVersion === 'string' ? parsed.skippedVersion : '',
            lastCheckTs: (typeof parsed.lastCheckTs === 'number' && Number.isFinite(parsed.lastCheckTs)) ? parsed.lastCheckTs : 0
        };
    } catch (_) {
        return defaults;
    }
}

export function cfgSaveUpdatePrefs(prefs) {
    const clean = {
        checkOnStartup: prefs.checkOnStartup !== false,
        skippedVersion: typeof prefs.skippedVersion === 'string' ? prefs.skippedVersion : '',
        lastCheckTs: (typeof prefs.lastCheckTs === 'number' && Number.isFinite(prefs.lastCheckTs)) ? Math.floor(prefs.lastCheckTs) : 0
    };
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        if (
            cfg.updates.checkOnStartup === clean.checkOnStartup &&
            cfg.updates.skippedVersion === clean.skippedVersion &&
            cfg.updates.lastCheckTs === clean.lastCheckTs
        ) {
            return;
        }
        cfg.updates = clean;
        _cfgQueueNativeSave();
        return;
    }
    try {
        localStorage.setItem(_CFG_LS_UPDATE_PREFS, JSON.stringify(clean));
    } catch (_) {}
}

// ---------------------------------------------------------------------------
// Hotkey Overrides ([Hotkeys])
// ---------------------------------------------------------------------------

export function cfgGetHotkeyOverrides() {
    if (isDesktopConfigMode()) {
        const h = _cfgEnsureNative().hotkeys;
        return (h && typeof h === 'object') ? { ...h } : {};
    }
    try {
        const raw = localStorage.getItem(_CFG_LS_HOTKEYS);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (_) {
        return {};
    }
}

export function cfgSaveHotkeyOverrides(overrides) {
    const clean = (overrides && typeof overrides === 'object') ? { ...overrides } : {};
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        cfg.hotkeys = clean;
        _cfgQueueNativeSave();
        return;
    }
    try {
        if (Object.keys(clean).length === 0) {
            localStorage.removeItem(_CFG_LS_HOTKEYS);
        } else {
            localStorage.setItem(_CFG_LS_HOTKEYS, JSON.stringify(clean));
        }
    } catch (_) {}
}

// ---------------------------------------------------------------------------
// Palette Library ([PaletteLibrary], [PaletteLastUsed.*], [PaletteUsage],
// [CustomPaletteFolders], [CustomPalettes], [CustomPalette.<id>])
// ---------------------------------------------------------------------------

function _cfgBase64ToBytes(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
}

function _cfgBytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
}

function _cfgClampByte(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(255, Math.round(n)));
}

function _cfgDecodePaletteB64ToRgb(b64) {
    const colors = Array.from({ length: 256 }, () => [0, 0, 0]);
    if (typeof b64 !== 'string' || !b64) {
        return { format: 'westwood6', colors };
    }
    try {
        const bytes = _cfgBase64ToBytes(b64);
        const isJasc =
            bytes.length >= 8 &&
            bytes[0] === 0x4A && bytes[1] === 0x41 && bytes[2] === 0x53 && bytes[3] === 0x43 &&
            bytes[4] === 0x2D && bytes[5] === 0x50 && bytes[6] === 0x41 && bytes[7] === 0x4C;

        if (isJasc) {
            const txt = new TextDecoder().decode(bytes);
            const lines = txt.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
            let pIdx = 0;
            for (let i = 3; i < lines.length && pIdx < 256; i++) {
                const parts = lines[i].split(/\s+/);
                if (parts.length >= 3) {
                    const r = parseInt(parts[0], 10);
                    const g = parseInt(parts[1], 10);
                    const b = parseInt(parts[2], 10);
                    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
                        colors[pIdx] = [_cfgClampByte(r), _cfgClampByte(g), _cfgClampByte(b)];
                        pIdx++;
                    }
                }
            }
            return { format: 'jasc8', colors };
        }

        if (bytes.length >= 768) {
            for (let i = 0; i < 256; i++) {
                const r6 = Math.min(63, bytes[i * 3]);
                const g6 = Math.min(63, bytes[i * 3 + 1]);
                const b6 = Math.min(63, bytes[i * 3 + 2]);
                colors[i] = [
                    (r6 << 2) | (r6 >> 4),
                    (g6 << 2) | (g6 >> 4),
                    (b6 << 2) | (b6 >> 4)
                ];
            }
            return { format: 'westwood6', colors };
        }
    } catch (err) {
        console.warn('[ConfigStore] Failed to decode custom palette b64:', err);
    }
    return { format: 'westwood6', colors };
}

function _cfgEncodePaletteRgbToB64(format, colors) {
    const safeColors = Array.from({ length: 256 }, (_, idx) => {
        const c = (Array.isArray(colors) && Array.isArray(colors[idx])) ? colors[idx] : [0, 0, 0];
        return [_cfgClampByte(c[0]), _cfgClampByte(c[1]), _cfgClampByte(c[2])];
    });

    if (format === 'jasc8') {
        const lines = ['JASC-PAL', '0100', '256'];
        for (let i = 0; i < 256; i++) {
            const [r, g, b] = safeColors[i];
            lines.push(`${r} ${g} ${b}`);
        }
        const jascBytes = new TextEncoder().encode(lines.join('\r\n') + '\r\n');
        return _cfgBytesToBase64(jascBytes);
    }

    const palBytes = new Uint8Array(768);
    for (let i = 0; i < 256; i++) {
        const [r, g, b] = safeColors[i];
        palBytes[i * 3] = Math.min(63, Math.max(0, r >> 2));
        palBytes[i * 3 + 1] = Math.min(63, Math.max(0, g >> 2));
        palBytes[i * 3 + 2] = Math.min(63, Math.max(0, b >> 2));
    }
    return _cfgBytesToBase64(palBytes);
}

function _cfgFlattenCustomPaletteTree(nodes, prefix = '', foldersOut = [], palettesOut = []) {
    if (!Array.isArray(nodes)) return { customFolders: foldersOut, customPalettes: palettesOut };
    for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        if (node.type === 'folder') {
            const seg = String(node.name || '').trim().replace(/\//g, '_');
            if (!seg) continue;
            const folderPath = prefix ? `${prefix}/${seg}` : seg;
            foldersOut.push(folderPath);
            if (Array.isArray(node.children)) {
                _cfgFlattenCustomPaletteTree(node.children, folderPath, foldersOut, palettesOut);
            }
        } else if (node.type === 'palette' && node.id) {
            const decoded = _cfgDecodePaletteB64ToRgb(node.b64);
            palettesOut.push({
                id: String(node.id),
                name: String(node.name || node.id),
                path: prefix,
                format: decoded.format,
                colors: decoded.colors
            });
        }
    }
    return { customFolders: foldersOut, customPalettes: palettesOut };
}

function _cfgRebuildCustomPaletteTree(customFolders, customPalettes) {
    const roots = [];
    const folderMap = new Map();

    const ensureFolder = (folderPath) => {
        if (!folderPath) return null;
        const segments = String(folderPath)
            .split('/')
            .map(s => s.trim())
            .filter(Boolean);
        let curPath = '';
        let parentArr = roots;
        let lastNode = null;
        for (const seg of segments) {
            curPath = curPath ? `${curPath}/${seg}` : seg;
            let folderNode = folderMap.get(curPath);
            if (!folderNode) {
                folderNode = {
                    id: `folder_${curPath}`,
                    name: seg,
                    type: 'folder',
                    children: []
                };
                folderMap.set(curPath, folderNode);
                parentArr.push(folderNode);
            }
            parentArr = folderNode.children;
            lastNode = folderNode;
        }
        return lastNode;
    };

    if (Array.isArray(customFolders)) {
        for (const fp of customFolders) {
            ensureFolder(fp);
        }
    }

    if (Array.isArray(customPalettes)) {
        for (const entry of customPalettes) {
            if (!entry || !entry.id) continue;
            const palNode = {
                id: String(entry.id),
                name: String(entry.name || entry.id),
                type: 'palette',
                b64: _cfgEncodePaletteRgbToB64(entry.format === 'jasc8' ? 'jasc8' : 'westwood6', entry.colors)
            };
            const parentFolder = entry.path ? ensureFolder(entry.path) : null;
            if (parentFolder) {
                parentFolder.children.push(palNode);
            } else {
                roots.push(palNode);
            }
        }
    }

    return roots;
}

export function cfgLoadPaletteLibrary() {
    const emptyLib = { custom: [], lastUsed: [], usageCount: {}, pinned: [] };
    if (isDesktopConfigMode()) {
        const pl = _cfgEnsureNative().paletteLibrary;
        return {
            custom: _cfgRebuildCustomPaletteTree(pl.customFolders, pl.customPalettes),
            lastUsed: Array.isArray(pl.lastUsed) ? pl.lastUsed.map(e => ({
                id: String(e.id || ''),
                name: String(e.name || ''),
                path: Array.isArray(e.path) ? e.path.slice() : []
            })) : [],
            usageCount: (pl.usageCount && typeof pl.usageCount === 'object') ? { ...pl.usageCount } : {},
            pinned: Array.isArray(pl.pinned) ? pl.pinned.slice() : []
        };
    }
    try {
        const raw = localStorage.getItem(_CFG_LS_PAL_LIB);
        if (!raw) return emptyLib;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return emptyLib;
        return {
            custom: Array.isArray(parsed.custom) ? parsed.custom : [],
            lastUsed: Array.isArray(parsed.lastUsed) ? parsed.lastUsed : [],
            usageCount: (parsed.usageCount && typeof parsed.usageCount === 'object') ? parsed.usageCount : {},
            pinned: Array.isArray(parsed.pinned) ? parsed.pinned : []
        };
    } catch (e) {
        console.error('PaletteLibrary: failed to load from storage', e);
        return emptyLib;
    }
}

export function cfgSavePaletteLibrary(lib) {
    if (!lib || typeof lib !== 'object') return;
    if (isDesktopConfigMode()) {
        const cfg = _cfgEnsureNative();
        const flattened = _cfgFlattenCustomPaletteTree(lib.custom || []);
        const cleanUsage = {};
        if (lib.usageCount && typeof lib.usageCount === 'object') {
            for (const [k, v] of Object.entries(lib.usageCount)) {
                const n = Number(v);
                if (k && Number.isFinite(n) && n > 0) {
                    cleanUsage[k] = Math.floor(n);
                }
            }
        }
        cfg.paletteLibrary = {
            pinned: Array.isArray(lib.pinned) ? lib.pinned.map(String) : [],
            lastUsed: Array.isArray(lib.lastUsed) ? lib.lastUsed.map(e => ({
                id: String(e.id || ''),
                name: String(e.name || ''),
                path: Array.isArray(e.path) ? e.path.map(String) : []
            })) : [],
            usageCount: cleanUsage,
            customFolders: flattened.customFolders,
            customPalettes: flattened.customPalettes
        };
        _cfgQueueNativeSave();
        return;
    }
    localStorage.setItem(_CFG_LS_PAL_LIB, JSON.stringify(lib));
}

// ---------------------------------------------------------------------------
// Cameo Generator Companion INI (Advanced-SHP-Editor.CameoGeneratorData.ini)
// ---------------------------------------------------------------------------

function _cfgInitCameoCache() {
    if (_cfgCameoCache !== undefined) return _cfgCameoCache;
    if (typeof window !== 'undefined' && window.__ASE_CAMEO_CONFIG__ && typeof window.__ASE_CAMEO_CONFIG__ === 'object') {
        _cfgCameoCache = JSON.parse(JSON.stringify(window.__ASE_CAMEO_CONFIG__));
    } else {
        _cfgCameoCache = null;
    }
    return _cfgCameoCache;
}

export function cfgLoadCameoConfig() {
    if (isDesktopConfigMode()) {
        const cached = _cfgInitCameoCache();
        if (!cached) return null;
        return {
            state: {
                ...cached,
                customPalette: Array.isArray(cached.customPalette) && cached.customPalette.length === 256
                    ? cached.customPalette.map(c => Array.isArray(c)
                        ? { r: _cfgClampByte(c[0]), g: _cfgClampByte(c[1]), b: _cfgClampByte(c[2]) }
                        : { r: _cfgClampByte(c?.r), g: _cfgClampByte(c?.g), b: _cfgClampByte(c?.b) })
                    : null
            },
            sourceImage: (cached.sourceImage && cached.sourceImage.dataUrl)
                ? { label: cached.sourceImage.label || '', dataUrl: cached.sourceImage.dataUrl }
                : null
        };
    }

    let parsedState = null;
    let parsedImg = null;
    try {
        const raw = localStorage.getItem(_CFG_LS_CAMEO_STATE);
        if (raw) {
            const s = JSON.parse(raw);
            if (s && typeof s === 'object') parsedState = s;
        }
    } catch (err) {
        console.warn('[CameoGenerator] Could not load state from storage:', err);
    }
    try {
        const rawImg = localStorage.getItem(_CFG_LS_CAMEO_IMAGE);
        if (rawImg) {
            const img = JSON.parse(rawImg);
            if (img && img.dataUrl) parsedImg = img;
        }
    } catch (err) {
        console.warn('[CameoGenerator] Could not load source image from storage:', err);
    }
    if (!parsedState && !parsedImg) return null;
    return { state: parsedState, sourceImage: parsedImg };
}

function _cfgToNativeCameoPayload(stateObj, sourceImage) {
    const customPal = (Array.isArray(stateObj.customPalette) && stateObj.customPalette.length === 256)
        ? stateObj.customPalette.map(c => [
            _cfgClampByte(c ? c.r : 0),
            _cfgClampByte(c ? c.g : 0),
            _cfgClampByte(c ? c.b : 0)
        ])
        : null;

    const cleanHidden = {};
    if (stateObj.hiddenElements && typeof stateObj.hiddenElements === 'object') {
        for (const [k, v] of Object.entries(stateObj.hiddenElements)) {
            if (v) cleanHidden[k] = true;
        }
    }

    const cleanOffsets = {};
    if (stateObj.elementOffsets && typeof stateObj.elementOffsets === 'object') {
        for (const [k, v] of Object.entries(stateObj.elementOffsets)) {
            if (v && typeof v === 'object') {
                cleanOffsets[k] = {
                    x: Number(v.x) || 0,
                    y: Number(v.y) || 0
                };
            }
        }
    }

    const cleanLines = Array.isArray(stateObj.textLines)
        ? stateObj.textLines.map((l, idx) => ({
            id: typeof l.id === 'number' ? l.id : (idx + 1),
            text: String(l.text || ''),
            style: String(l.style || 'ra2_grad'),
            customColor: String(l.customColor || '#fcfcfc'),
            align: String(l.align || 'center'),
            removable: Boolean(l.removable),
            offsetX: Number(l.offsetX) || 0,
            offsetY: Number(l.offsetY) || 0
        }))
        : [];

    return {
        gameType: stateObj.gameType === 'ts' ? 'ts' : 'ra2',
        previewZoomPct: Number(stateObj.previewZoomPct) || 100,
        showGrid: Boolean(stateObj.showGrid),
        paletteMode: String(stateObj.paletteMode || 'full'),
        customPaletteName: String(stateObj.customPaletteName || ''),
        resample: String(stateObj.resample || 'smart'),
        flip: String(stateObj.flip || 'none'),
        panX: Number(stateObj.panX) || 0,
        panY: Number(stateObj.panY) || 0,
        zoomPct: Number(stateObj.zoomPct) || 100,
        brightness: Number(stateObj.brightness) || 0,
        contrast: Number(stateObj.contrast) || 0,
        textBgDarkness: Number.isFinite(Number(stateObj.textBgDarkness)) ? Number(stateObj.textBgDarkness) : 38,
        textShadow: stateObj.textShadow !== false,
        glass: String(stateObj.glass || 'another_glass'),
        bevel: String(stateObj.bevel || 'ra2_edges'),
        cornerMask: String(stateObj.cornerMask || 'shp_blue'),
        veteran: String(stateObj.veteran || 'none'),
        fakeBanner: String(stateObj.fakeBanner || 'none'),
        darkCorners: stateObj.darkCorners !== false,
        badgeUpgrade: Boolean(stateObj.badgeUpgrade),
        badgeAmphibious: Boolean(stateObj.badgeAmphibious),
        badgeJumpjet: Boolean(stateObj.badgeJumpjet),
        elementOrder: Array.isArray(stateObj.elementOrder) ? stateObj.elementOrder.map(String) : [],
        textLines: cleanLines,
        elementOffsets: cleanOffsets,
        hiddenElements: cleanHidden,
        customPalette: customPal,
        sourceImage: (sourceImage && sourceImage.dataUrl)
            ? { label: String(sourceImage.label || ''), dataUrl: String(sourceImage.dataUrl) }
            : null
    };
}

function _cfgEnqueueCameoSave(snapshot) {
    _cfgCameoSaveQueue = _cfgCameoSaveQueue
        .then(() => nativeSaveCameoConfig(snapshot))
        .catch(err => {
            console.warn('[ConfigStore] Failed to save Cameo INI config:', err);
        });
}

export function cfgSaveCameoState(stateObj, sourceImage, options = {}) {
    if (!stateObj || typeof stateObj !== 'object') return;
    if (isDesktopConfigMode()) {
        const snapshot = _cfgToNativeCameoPayload(stateObj, sourceImage);
        _cfgCameoCache = snapshot;
        if (typeof window !== 'undefined') {
            window.__ASE_CAMEO_CONFIG__ = snapshot;
        }
        if (options.immediate) {
            if (_cfgCameoDebounceTimer) {
                clearTimeout(_cfgCameoDebounceTimer);
                _cfgCameoDebounceTimer = null;
            }
            _cfgCameoPendingSnapshot = null;
            _cfgEnqueueCameoSave(snapshot);
        } else {
            _cfgCameoPendingSnapshot = snapshot;
            if (_cfgCameoDebounceTimer) clearTimeout(_cfgCameoDebounceTimer);
            _cfgCameoDebounceTimer = setTimeout(() => {
                _cfgCameoDebounceTimer = null;
                const pending = _cfgCameoPendingSnapshot;
                _cfgCameoPendingSnapshot = null;
                if (pending) _cfgEnqueueCameoSave(pending);
            }, 120);
        }
        return;
    }

    try {
        localStorage.setItem(_CFG_LS_CAMEO_STATE, JSON.stringify(stateObj));
    } catch (err) {
        console.warn('[CameoGenerator] Could not save state to storage:', err);
    }
}

export function cfgSaveCameoImage(stateObj, sourceImage) {
    if (isDesktopConfigMode()) {
        cfgSaveCameoState(stateObj, sourceImage, { immediate: true });
        return;
    }
    try {
        if (!sourceImage || !sourceImage.dataUrl) {
            localStorage.removeItem(_CFG_LS_CAMEO_IMAGE);
        } else {
            localStorage.setItem(_CFG_LS_CAMEO_IMAGE, JSON.stringify({
                label: sourceImage.label || '',
                dataUrl: sourceImage.dataUrl
            }));
        }
    } catch (err) {
        console.warn('[CameoGenerator] Could not save source image to storage:', err);
    }
}

export function cfgFlushCameoConfig() {
    if (!isDesktopConfigMode()) return;
    if (_cfgCameoDebounceTimer) {
        clearTimeout(_cfgCameoDebounceTimer);
        _cfgCameoDebounceTimer = null;
    }
    const pending = _cfgCameoPendingSnapshot;
    _cfgCameoPendingSnapshot = null;
    if (pending) {
        _cfgEnqueueCameoSave(pending);
    }
}

export function cfgClearCameoConfig() {
    if (isDesktopConfigMode()) {
        if (_cfgCameoDebounceTimer) {
            clearTimeout(_cfgCameoDebounceTimer);
            _cfgCameoDebounceTimer = null;
        }
        _cfgCameoPendingSnapshot = null;
        _cfgCameoCache = null;
        if (typeof window !== 'undefined') {
            window.__ASE_CAMEO_CONFIG__ = null;
        }
        _cfgCameoSaveQueue = _cfgCameoSaveQueue
            .then(() => nativeClearCameoConfig())
            .catch(err => {
                console.warn('[ConfigStore] Failed to clear Cameo INI config:', err);
            });
        return;
    }
    try {
        localStorage.removeItem(_CFG_LS_CAMEO_STATE);
        localStorage.removeItem(_CFG_LS_CAMEO_IMAGE);
    } catch (_) {}
}

export async function cfgFlushAllConfig() {
    if (!isDesktopConfigMode()) return;
    cfgFlushCameoConfig();
    try {
        await Promise.all([_cfgNativeSaveQueue, _cfgCameoSaveQueue]);
    } catch (_) {}
}

if (typeof window !== 'undefined') {
    window.__aseSaveShowCnCReloaded = cfgSetShowCnCReloaded;
    window.__aseFlushConfigSave = cfgFlushAllConfig;
    window.addEventListener('beforeunload', () => {
        cfgFlushCameoConfig();
    });
}
