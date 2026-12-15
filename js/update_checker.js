/**
 * Automatic GitHub Releases Update Checker (Desktop / Tauri only)
 * Checks FS-21/Advanced-SHP-Editor releases via the GitHub Releases API.
 */

import { isNativeApp, nativeOpenUrl } from './native_bridge.js';
import { t } from './translations.js';

const _UC_REPO = 'FS-21/Advanced-SHP-Editor';
const _UC_API_URL = `https://api.github.com/repos/${_UC_REPO}/releases/latest`;
const _UC_RELEASES_URL = `https://github.com/${_UC_REPO}/releases`;
const _UC_STORAGE_KEY = 'ase_update_prefs';
const _UC_THROTTLE_MS = 4 * 60 * 60 * 1000;
const _UC_STARTUP_DELAY_MS = 1800;
const _UC_FETCH_TIMEOUT_MS = 6000;
const _UC_MAX_NOTES_LEN = 3000;

let _ucIsChecking = false;
let _ucStartupScheduled = false;
let _ucDialogBound = false;
let _ucActiveRelease = null;
let _ucActiveDownloadUrl = '';

function _ucGetCurrentVersion() {
    if (typeof APP_VERSION === 'string' && APP_VERSION.trim()) {
        return APP_VERSION.trim();
    }
    return 'v0.0.0';
}

function _ucParseVersion(raw) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim();
    if (!s) return null;

    // Strip optional build suffix appended by build tooling (e.g. " - Build 20261215_141950")
    s = s.replace(/\s+-\s+Build\b.*$/i, '').trim();

    // Strip leading v/V prefix
    s = s.replace(/^[vV]+/, '');

    // Strip SemVer build metadata (+...)
    const plusIdx = s.indexOf('+');
    if (plusIdx !== -1) {
        s = s.slice(0, plusIdx);
    }

    const dashIdx = s.indexOf('-');
    const coreStr = dashIdx === -1 ? s : s.slice(0, dashIdx);
    const preStr = dashIdx === -1 ? '' : s.slice(dashIdx + 1);

    if (!/^\d+(?:\.\d+)*$/.test(coreStr)) {
        return null;
    }

    const core = coreStr.split('.').map(part => parseInt(part, 10));
    while (core.length < 3) core.push(0);

    const prerelease = preStr ? preStr.split('.').filter(p => p.length > 0) : [];
    return { core, prerelease };
}

/**
 * Compare two SemVer version strings (remoteTag vs localVersion).
 * Returns 1 if remoteTag > localVersion, -1 if remoteTag < localVersion, 0 if equal or unparseable.
 */
export function compareVersions(remoteTag, localVersion) {
    const a = _ucParseVersion(remoteTag);
    const b = _ucParseVersion(localVersion);
    if (!a || !b) return 0;

    const maxLen = Math.max(a.core.length, b.core.length);
    for (let i = 0; i < maxLen; i++) {
        const na = i < a.core.length ? a.core[i] : 0;
        const nb = i < b.core.length ? b.core[i] : 0;
        if (na > nb) return 1;
        if (na < nb) return -1;
    }

    const aHasPre = a.prerelease.length > 0;
    const bHasPre = b.prerelease.length > 0;
    if (!aHasPre && !bHasPre) return 0;
    if (aHasPre && !bHasPre) return -1;
    if (!aHasPre && bHasPre) return 1;

    const preLen = Math.max(a.prerelease.length, b.prerelease.length);
    for (let i = 0; i < preLen; i++) {
        if (i >= a.prerelease.length) return -1;
        if (i >= b.prerelease.length) return 1;
        const pa = a.prerelease[i];
        const pb = b.prerelease[i];
        if (pa === pb) continue;

        const aIsNum = /^\d+$/.test(pa);
        const bIsNum = /^\d+$/.test(pb);
        if (aIsNum && bIsNum) {
            const diff = parseInt(pa, 10) - parseInt(pb, 10);
            if (diff !== 0) return diff > 0 ? 1 : -1;
        } else if (aIsNum && !bIsNum) {
            return -1;
        } else if (!aIsNum && bIsNum) {
            return 1;
        } else {
            return pa > pb ? 1 : -1;
        }
    }

    return 0;
}

export function uc_compareVersions(remoteTag, localVersion) {
    return compareVersions(remoteTag, localVersion);
}

export function uc_getUpdatePrefs() {
    const defaults = {
        checkOnStartup: true,
        skippedVersion: '',
        lastCheckTs: 0
    };
    try {
        const raw = localStorage.getItem(_UC_STORAGE_KEY);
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

function _ucSavePrefs(prefs) {
    try {
        localStorage.setItem(_UC_STORAGE_KEY, JSON.stringify({
            checkOnStartup: prefs.checkOnStartup !== false,
            skippedVersion: typeof prefs.skippedVersion === 'string' ? prefs.skippedVersion : '',
            lastCheckTs: (typeof prefs.lastCheckTs === 'number' && Number.isFinite(prefs.lastCheckTs)) ? prefs.lastCheckTs : 0
        }));
    } catch (_) {
        // Storage unavailable
    }
}

export function uc_setCheckOnStartup(enabled) {
    const prefs = uc_getUpdatePrefs();
    prefs.checkOnStartup = Boolean(enabled);
    _ucSavePrefs(prefs);

    const cb = document.getElementById('cbPrefCheckUpdatesStartup');
    if (cb) cb.checked = prefs.checkOnStartup;
}

export function uc_clearSkippedVersion() {
    const prefs = uc_getUpdatePrefs();
    prefs.skippedVersion = '';
    _ucSavePrefs(prefs);
}

function _ucSkipVersion(tagName) {
    const prefs = uc_getUpdatePrefs();
    prefs.skippedVersion = String(tagName || '').trim();
    _ucSavePrefs(prefs);
}

function _ucIsSafeExternalUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
    const trimmed = rawUrl.trim();
    if (/[\s&|<>^"`'\r\n;]/.test(trimmed)) return false;
    if (/%[^0-9A-Fa-f]|%$/.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return false;
        const host = parsed.hostname.toLowerCase();
        return host === 'github.com' || host.endsWith('.githubusercontent.com');
    } catch (_) {
        return false;
    }
}

function _ucDetectPlatform() {
    const plat = (typeof navigator !== 'undefined' && navigator.platform ? navigator.platform : '').toLowerCase();
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : '').toLowerCase();
    if (plat.includes('win') || ua.includes('windows')) return 'windows';
    if (plat.includes('mac') || ua.includes('macintosh')) return 'macos';
    if (plat.includes('linux') || ua.includes('linux')) return 'linux';
    return 'unknown';
}

function _ucFindBestAsset(assets) {
    if (!Array.isArray(assets) || assets.length === 0) return null;

    const validAssets = assets.filter(a =>
        a && typeof a.name === 'string' && _ucIsSafeExternalUrl(a.browser_download_url)
    );
    if (validAssets.length === 0) return null;

    const platform = _ucDetectPlatform();
    const matchers = platform === 'windows'
        ? [{ ext: '.exe', suffix: '.exe' }, { ext: '.msi', suffix: '.msi' }]
        : platform === 'linux'
            ? [{ ext: '.AppImage', suffix: '.appimage' }, { ext: '.deb', suffix: '.deb' }, { ext: '.rpm', suffix: '.rpm' }]
            : platform === 'macos'
                ? [{ ext: '.dmg', suffix: '.dmg' }, { ext: '.app.tar.gz', suffix: '.app.tar.gz' }]
                : [];

    for (const m of matchers) {
        const match = validAssets.find(a => a.name.toLowerCase().endsWith(m.suffix));
        if (match) {
            return {
                name: match.name,
                url: match.browser_download_url,
                ext: m.ext
            };
        }
    }

    return null;
}

function _ucFormatPublishedDate(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    try {
        return d.toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    } catch (_) {
        return isoStr.slice(0, 10);
    }
}

function _ucRenderReleaseNotes(container, rawBody) {
    if (!container) return;
    container.textContent = '';

    const normalized = typeof rawBody === 'string' ? rawBody.replace(/\r\n?/g, '\n').trim() : '';
    if (!normalized) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'uc-notes-empty';
        emptyEl.textContent = t('uc_no_release_notes');
        container.appendChild(emptyEl);
        return;
    }

    const truncated = normalized.length > _UC_MAX_NOTES_LEN
        ? normalized.slice(0, _UC_MAX_NOTES_LEN).trimEnd() + '\n...'
        : normalized;

    const lines = truncated.split('\n');
    for (const rawLine of lines) {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();

        if (!trimmed) {
            const spacer = document.createElement('div');
            spacer.className = 'uc-notes-spacer';
            container.appendChild(spacer);
            continue;
        }

        const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
            const hEl = document.createElement('div');
            hEl.className = 'uc-notes-heading';
            hEl.textContent = headingMatch[1].replace(/\*\*(.*?)\*\*/g, '$1').trim();
            container.appendChild(hEl);
            continue;
        }

        const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
        if (bulletMatch) {
            const bEl = document.createElement('div');
            bEl.className = 'uc-notes-bullet';
            const dot = document.createElement('span');
            dot.className = 'uc-notes-bullet-dot';
            dot.textContent = '•';
            const txt = document.createElement('span');
            txt.textContent = bulletMatch[1].replace(/\*\*(.*?)\*\*/g, '$1').trim();
            bEl.appendChild(dot);
            bEl.appendChild(txt);
            container.appendChild(bEl);
            continue;
        }

        const pEl = document.createElement('div');
        pEl.className = 'uc-notes-line';
        pEl.textContent = trimmed.replace(/\*\*(.*?)\*\*/g, '$1');
        container.appendChild(pEl);
    }
}

function _ucSetInlineStatus(el, message, tone = 'info') {
    if (!el) return;
    el.textContent = message || '';
    el.classList.remove('uc-status-checking', 'uc-status-ok', 'uc-status-info', 'uc-status-warn', 'uc-status-error');
    if (message) {
        el.hidden = false;
        el.style.display = '';
        el.classList.add(`uc-status-${tone}`);
    } else {
        el.hidden = true;
        el.style.display = 'none';
    }
}

function _ucShowMessageDialog(title, message) {
    const dialog = document.getElementById('alertDialog');
    const titleEl = document.getElementById('alertTitle');
    const msgEl = document.getElementById('alertMessage');
    const btnOk = document.getElementById('btnAlertOk');

    if (!dialog || !titleEl || !msgEl || !btnOk) {
        return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message || '';
    msgEl.style.display = message ? 'block' : 'none';

    btnOk.onclick = () => {
        btnOk.onclick = null;
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
    };

    if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
    } else {
        dialog.setAttribute('open', '');
    }
}

function _ucCloseUpdateDialog() {
    const dlg = document.getElementById('updateAvailableDialog');
    if (!dlg) return;
    if (typeof dlg.close === 'function') {
        if (dlg.open) dlg.close();
    } else {
        dlg.removeAttribute('open');
    }
}

function _ucBindUpdateDialog() {
    if (_ucDialogBound) return;
    const dlg = document.getElementById('updateAvailableDialog');
    if (!dlg) return;
    _ucDialogBound = true;

    const btnLater = document.getElementById('btnUcLater');
    if (btnLater) {
        btnLater.addEventListener('click', () => {
            _ucCloseUpdateDialog();
        });
    }

    const btnSkip = document.getElementById('btnUcSkipVersion');
    if (btnSkip) {
        btnSkip.addEventListener('click', () => {
            if (_ucActiveRelease && _ucActiveRelease.tag_name) {
                _ucSkipVersion(_ucActiveRelease.tag_name);
            }
            _ucCloseUpdateDialog();
        });
    }

    const btnOpenRelease = document.getElementById('btnUcOpenRelease');
    if (btnOpenRelease) {
        btnOpenRelease.addEventListener('click', () => {
            const targetUrl = (_ucActiveRelease && _ucIsSafeExternalUrl(_ucActiveRelease.html_url))
                ? _ucActiveRelease.html_url
                : _UC_RELEASES_URL;
            nativeOpenUrl(targetUrl);
        });
    }

    const btnDownload = document.getElementById('btnUcDirectDownload');
    if (btnDownload) {
        btnDownload.addEventListener('click', () => {
            const targetUrl = _ucIsSafeExternalUrl(_ucActiveDownloadUrl)
                ? _ucActiveDownloadUrl
                : ((_ucActiveRelease && _ucIsSafeExternalUrl(_ucActiveRelease.html_url))
                    ? _ucActiveRelease.html_url
                    : _UC_RELEASES_URL);
            nativeOpenUrl(targetUrl);
        });
    }
}

function _ucOpenUpdateDialog(release, currentVersion) {
    const dlg = document.getElementById('updateAvailableDialog');
    if (!dlg) return;

    _ucBindUpdateDialog();
    _ucActiveRelease = release;

    const curEl = document.getElementById('ucCurrentVersion');
    if (curEl) curEl.textContent = currentVersion;

    const remEl = document.getElementById('ucRemoteVersion');
    if (remEl) remEl.textContent = release.tag_name || '';

    const dateEl = document.getElementById('ucPublishedDate');
    if (dateEl) {
        const formatted = _ucFormatPublishedDate(release.published_at);
        if (formatted) {
            dateEl.textContent = t('uc_published_on', { date: formatted });
            dateEl.style.display = '';
        } else {
            dateEl.textContent = '';
            dateEl.style.display = 'none';
        }
    }

    const titleEl = document.getElementById('ucReleaseTitle');
    if (titleEl) {
        const relTitle = (typeof release.name === 'string' && release.name.trim())
            ? release.name.trim()
            : (release.tag_name || '');
        titleEl.textContent = relTitle;
        titleEl.style.display = relTitle ? '' : 'none';
    }

    const notesEl = document.getElementById('ucReleaseNotes');
    _ucRenderReleaseNotes(notesEl, release.body);

    const bestAsset = _ucFindBestAsset(release.assets);
    _ucActiveDownloadUrl = bestAsset ? bestAsset.url : '';

    const btnDownload = document.getElementById('btnUcDirectDownload');
    const lblDownload = document.getElementById('ucDirectDownloadLabel');
    const btnOpenRelease = document.getElementById('btnUcOpenRelease');

    if (btnDownload) {
        if (bestAsset) {
            btnDownload.hidden = false;
            btnDownload.style.display = '';
            btnDownload.title = bestAsset.name;
            if (lblDownload) {
                lblDownload.textContent = t('uc_btn_download_asset', { ext: bestAsset.ext });
            }
            if (btnOpenRelease) btnOpenRelease.classList.remove('uc-btn-primary');
        } else {
            btnDownload.hidden = true;
            btnDownload.style.display = 'none';
            btnDownload.title = '';
            if (lblDownload) {
                lblDownload.textContent = t('uc_btn_download');
            }
            if (btnOpenRelease) btnOpenRelease.classList.add('uc-btn-primary');
        }
    }

    if (typeof dlg.showModal === 'function') {
        if (!dlg.open) dlg.showModal();
    } else {
        dlg.setAttribute('open', '');
    }
}

function _ucSetCheckingUI(isChecking, source) {
    const btnPref = document.getElementById('btnPrefCheckUpdates');
    const btnAbout = document.getElementById('btnAboutCheckUpdates');
    if (btnPref) btnPref.disabled = isChecking;
    if (btnAbout) btnAbout.disabled = isChecking;

    if (isChecking) {
        const checkingText = t('uc_status_checking');
        const prefStatus = document.getElementById('prefUpdateStatus');
        _ucSetInlineStatus(prefStatus, checkingText, 'checking');

        if (source === 'about') {
            const aboutStatus = document.getElementById('aboutUpdateStatus');
            _ucSetInlineStatus(aboutStatus, checkingText, 'checking');
        }
    }
}

function _ucDeliverManualFeedback(tone, message, source) {
    const prefStatus = document.getElementById('prefUpdateStatus');
    _ucSetInlineStatus(prefStatus, message, tone);

    if (source === 'about') {
        const aboutStatus = document.getElementById('aboutUpdateStatus');
        _ucSetInlineStatus(aboutStatus, message, tone);
    } else if (source === 'menu' || !source) {
        _ucShowMessageDialog(t('uc_dlg_check_title'), message);
    }
}

function _ucSyncDesktopVisibility() {
    const native = isNativeApp();

    const menuCheckUpdates = document.getElementById('menuCheckUpdates');
    if (menuCheckUpdates) {
        menuCheckUpdates.hidden = !native;
        menuCheckUpdates.style.display = native ? '' : 'none';
    }

    const btnAboutCheckUpdates = document.getElementById('btnAboutCheckUpdates');
    if (btnAboutCheckUpdates) {
        btnAboutCheckUpdates.hidden = !native;
        btnAboutCheckUpdates.style.display = native ? '' : 'none';
    }

    const aboutUpdateStatus = document.getElementById('aboutUpdateStatus');
    if (aboutUpdateStatus && !native) {
        aboutUpdateStatus.hidden = true;
        aboutUpdateStatus.style.display = 'none';
    }

    const prefUpdatesSection = document.getElementById('prefUpdatesSection');
    if (prefUpdatesSection) {
        prefUpdatesSection.hidden = !native;
        prefUpdatesSection.style.display = native ? '' : 'none';
    }

    const prefVerBadge = document.getElementById('prefUpdatesVersionBadge');
    if (prefVerBadge) {
        prefVerBadge.textContent = _ucGetCurrentVersion();
    }
}

/**
 * Query GitHub Releases for a newer desktop version.
 * @param {Object} [options]
 * @param {boolean} [options.manual=false] - Bypasses throttle & skippedVersion and shows user feedback.
 * @param {string} [options.source='menu'] - Trigger origin: 'startup' | 'menu' | 'about' | 'preferences'
 */
export async function uc_checkForUpdates(options = {}) {
    if (!isNativeApp()) {
        return { status: 'unsupported' };
    }

    const manual = Boolean(options && options.manual);
    const source = (options && options.source) ? options.source : (manual ? 'menu' : 'startup');

    if (_ucIsChecking) {
        return { status: 'busy' };
    }

    const prefs = uc_getUpdatePrefs();
    const currentVersion = _ucGetCurrentVersion();

    if (!manual) {
        if (prefs.checkOnStartup === false) {
            return { status: 'disabled' };
        }
        if ((Date.now() - prefs.lastCheckTs) < _UC_THROTTLE_MS) {
            return { status: 'throttled' };
        }
    }

    _ucIsChecking = true;
    if (manual) {
        _ucSetCheckingUI(true, source);
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
        ? setTimeout(() => {
            try { controller.abort(); } catch (_) {}
        }, _UC_FETCH_TIMEOUT_MS)
        : null;

    try {
        const fetchOpts = {
            method: 'GET',
            headers: {
                'Accept': 'application/vnd.github+json'
            },
            cache: 'no-store'
        };
        if (controller) {
            fetchOpts.signal = controller.signal;
        }

        const res = await fetch(_UC_API_URL, fetchOpts);

        const updatedPrefs = uc_getUpdatePrefs();
        updatedPrefs.lastCheckTs = Date.now();
        _ucSavePrefs(updatedPrefs);

        if (res.status === 404) {
            if (manual) {
                _ucDeliverManualFeedback('warn', t('uc_msg_no_releases'), source);
            }
            return { status: 'no_releases' };
        }

        if (!res.ok) {
            if (manual) {
                const errMsg = res.status === 403
                    ? t('uc_msg_rate_limited')
                    : t('uc_msg_network_error');
                _ucDeliverManualFeedback('error', errMsg, source);
            }
            return { status: 'error', httpStatus: res.status };
        }

        const data = await res.json();
        if (!data || typeof data !== 'object' || data.draft || data.prerelease || !data.tag_name) {
            if (manual) {
                _ucDeliverManualFeedback('ok', t('uc_msg_up_to_date', { version: currentVersion }), source);
            }
            return { status: 'up_to_date', version: currentVersion };
        }

        const remoteTag = String(data.tag_name).trim();
        const cmp = compareVersions(remoteTag, currentVersion);

        if (cmp > 0) {
            if (!manual && updatedPrefs.skippedVersion && updatedPrefs.skippedVersion === remoteTag) {
                return { status: 'skipped', version: remoteTag };
            }

            const statusMsg = t('uc_status_update_available', { version: remoteTag });
            const prefStatus = document.getElementById('prefUpdateStatus');
            _ucSetInlineStatus(prefStatus, statusMsg, 'ok');
            if (source === 'about') {
                const aboutStatus = document.getElementById('aboutUpdateStatus');
                _ucSetInlineStatus(aboutStatus, statusMsg, 'ok');
            }

            _ucOpenUpdateDialog(data, currentVersion);
            return { status: 'update_available', version: remoteTag, release: data };
        }

        if (manual) {
            _ucDeliverManualFeedback('ok', t('uc_msg_up_to_date', { version: currentVersion }), source);
        }
        return { status: 'up_to_date', version: currentVersion };
    } catch (_) {
        if (manual) {
            _ucDeliverManualFeedback('error', t('uc_msg_network_error'), source);
        }
        return { status: 'error' };
    } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        _ucIsChecking = false;
        if (manual) {
            _ucSetCheckingUI(false, source);
        }
    }
}

export function uc_initUpdateChecker() {
    _ucSyncDesktopVisibility();

    if (!isNativeApp()) {
        return;
    }

    _ucBindUpdateDialog();

    const prefs = uc_getUpdatePrefs();
    const cb = document.getElementById('cbPrefCheckUpdatesStartup');
    if (cb) {
        cb.checked = prefs.checkOnStartup !== false;
    }

    if (_ucStartupScheduled) return;
    _ucStartupScheduled = true;

    if (prefs.checkOnStartup !== false && (Date.now() - prefs.lastCheckTs) >= _UC_THROTTLE_MS) {
        setTimeout(() => {
            uc_checkForUpdates({ manual: false, source: 'startup' });
        }, _UC_STARTUP_DELAY_MS);
    }
}
