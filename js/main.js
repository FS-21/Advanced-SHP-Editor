/**
 * Advanced SHP Editor
 * Copyright (C) 2026 FS-21
 * 
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Lesser General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 * 
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Lesser General Public License for more details.
 * 
 * You should have received a copy of the GNU Lesser General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { state, activeTool, isDrawing, setIsDrawing, lastPos, setLastPos } from './state.js';
import { elements } from './constants.js';
import { initImportShp, syncImporterPalette, resetImportState } from './import_shp.js';
import { initImportTmp, syncTmpImporterPalette, resetTmpImportState } from './import_tmp.js';
import { ShpFormat80, ShpTdRaFormat } from './shp_format.js';
import { TmpTsFile } from './tmp_format.js';
import { initHistoryHooks, undo, redo, pushHistory, resetHistoryForFreshOpen } from './history.js';
import {
    updateCanvasSize, renderCanvas, renderOverlay,
    updateLayersList, renderFramesList, renderPalette,
    setupZoomOptions, setupStatusCompression, syncStatusCompressionUI, createNewProject, addFrame,
    addLayer, deleteLayer, moveLayerUp, moveLayerDown, mergeLayerDown,
    applyColorReplace, getActiveLayer, addGroup, triggerSelectionFlash,
    copySelection, cutSelection, pasteClipboard, selectAll, invertSelection,
    togglePixelSelection, startMovingSelectionPixels, finishMovingSelectionPixels, updateModeButtons, combineSelection,
    setupMultiFrameOps, commitSelection, clearSelection, checkIfPixelSelected, startAnts, stopAnts, toggleReplacePanel, renderReplaceGrid, handleReplacePickerInput, addExternalShpLayer,
    setupReplacePreviewListeners, analyzeReplaceConflicts, updatePixelGrid, initPanelResizing,
    showEditorInterface, renderPaletteSimple, initFrameManager,
    showConfirm, showChoice, setColor, updateActiveLayerPreview, setupSubmenusRecursive,
    openActiveLayerProperties, setupTooltips, getLayerDataSnapshot, setupToolbarOverflow,
    showPasteNotification, initPasteRangeDialog, setHoveredPaletteIndex, isSameClipboardRgba, navigateFrame, pasteAsNewFrame
} from './ui.js';
import { initPreviewWindow, openPreview } from './preview_window.js';
import {
    magicWand, finishLassoSelection, pickColor, deleteSelection, fillSelection,
    fillCircle, fillRectangle, addReplacePair, removeReplacePairs, swapReplaceCols, processReplace, processReplaceAll,
    copyReplacePairs, pasteReplacePairs,
    updateCanvasCursor, cropToSelection, deselect, getSelectionHandleAt, handleToCursor
} from './tools.js';

import { resampleLayerData, rotateBufferArbitrary, shiftColorIndex } from './image_ops.js';
import { bresenham, setupAutoRepeat, findNearestPaletteIndex, getActivePalette } from './utils.js';
import { loadShpData, parsePaletteData, parsePaletteBuffer, handleSaveShp, handleSaveAsShp, handleSaveAll, handleClipboardPaste, processSystemImagePaste, loadTmpData, saveTmpData, handleFrameDrop, openDropImagePaletteDialog, showExportDialog } from './file_io.js';
import { initMenu, updateMenuState, setupImageMenuHandlers, initRecentFiles, saveRecentFile, setTdRaShadowMode, getRecentFilePathByName, syncMenuToggles, openPreferencesDialog } from './menu_handlers.js';
import { hkFindActionForEvent, hkIsRecording, syncMenuShortcuts, renderHotkeysPreferencesUI, hkEventToCombo } from './hotkeys.js';
import { setupPaletteMenu, setActivePaletteId, getActivePaletteId, getLib, findNodeById, updatePaletteSelectorUI } from './palette_menu.js';
import { initExternalShpDialog, openExternalShpDialog } from './external_shp.js';
import { initTabs, updateCurrentTabName, createNewTab, closeTab, switchTab, createBackgroundTabForFile, renderTabs } from './tabs.js';
import { t } from './translations.js';
import {
    isNativeApp, nativeReadFile, nativeGetCliArgs, nativeListenEvent,
    nativeExitApp, nativeReadClipboardImage, nativeReadClipboardText, nativeWriteClipboardText,
    nativeOpenUrl, nativeGetFileModifiedTime, nativeResolveDroppedFiles
} from './native_bridge.js';
import { uc_initUpdateChecker } from './update_checker.js';


// Toggle UI visibility based on whether project is loaded
export function updateUIState() {
    document.body.classList.toggle('tmp-mode', !!state.isTmpMode);

    const hasProject = state.frames.length > 0;

    // Get elements
    const topBarControls = document.getElementById('topBarControls');
    const toolProperties = document.getElementById('toolProperties');
    const headerToolProperties = document.getElementById('headerToolProperties');
    const panelRight = document.querySelector('.panel-right');
    const toolsBar = document.getElementById('toolsBar');
    const statusBar = document.querySelector('.status-bar');

    // Toggle visibility
    if (topBarControls) {
        topBarControls.style.display = hasProject ? 'flex' : 'none';
    }
    if (toolProperties) {
        toolProperties.style.display = hasProject ? 'flex' : 'none';
    }
    if (headerToolProperties) {
        headerToolProperties.style.display = hasProject ? 'block' : 'none';
    }
    if (panelRight) {
        panelRight.style.display = hasProject ? 'flex' : 'none';
    }
    if (toolsBar) {
        toolsBar.style.display = hasProject ? 'flex' : 'none';
    }
    if (statusBar) {
        statusBar.style.display = hasProject ? 'flex' : 'none';
    }

    syncStatusCompressionUI();

    // Update menu state (enabled/disabled actions)
    updateMenuState(hasProject);

    // Update tabs visual state
    if (window.renderTabs) window.renderTabs();
    if (window.renderTabList) window.renderTabList();
}


function hideSplash(immediate = false) {
    const splash = document.getElementById('splashScreen');
    if (!splash) return;
    if (immediate) {
        splash.remove();
        return;
    }
    splash.classList.add('hidden');
    setTimeout(() => splash.remove(), 1000); // Remove from DOM after transition
}

function getCliFilePaths(args) {
    return (Array.isArray(args) ? args : []).filter(a =>
        typeof a === 'string' && a.length > 0 && !a.startsWith('-')
    );
}

function init() {
    window.updateUIState = updateUIState;
    window.state = state;
    let showSplash = true;
    try {
        showSplash = localStorage.getItem('ase_pref_show_splash') !== '0';
    } catch (e) {}
    if (!showSplash) hideSplash(true);
    try {

        initLanguageSelector(); // Init translations

        initTabs(); // Initialize Chrome-like tabs

        // Refresh UI when language changes (for dynamically rendered components)
        window.addEventListener('languagechange', () => {
             updateLayersList();
             renderFramesList();
             renderPalette();
             updateUIState();
             if (typeof syncMenuShortcuts === 'function') syncMenuShortcuts();
             if (typeof renderHotkeysPreferencesUI === 'function') renderHotkeysPreferencesUI();
             if (typeof renderReplaceGrid === 'function') renderReplaceGrid();
             if (typeof refreshPalettesMenuDynamic === 'function') refreshPalettesMenuDynamic();
        });

        // Initialize Circular Dependencies Hooks
        initHistoryHooks(
            () => { // onRestore callback
                renderCanvas();
                renderOverlay(); // Ensure overlay is rendered on history restore
                if (state.selection) startAnts(); // Refresh ants if selection exists
                if (typeof renderPalette === 'function') renderPalette();
                renderFramesList();
                updateLayersList();
            },
            renderFramesList, updateLayersList, startAnts, stopAnts, updateUIState
        );

        renderPalette();
        setupZoomOptions();
        setupStatusCompression();
        setupEventListeners();
        initMenu();
        setupImageMenuHandlers();
        setupMultiFrameOps();
        initPasteRangeDialog();

        // createNewProject(state.canvasW || 60, state.canvasH || 48); // Removed to allow empty state

        updateCanvasSize(); // Ensure wrapper is hidden initially

        // Initial render
        renderReplaceGrid();
        setupReplacePreviewListeners();
        initPanelResizing();

        initNewShpDialog();

        initFrameManager(); // Initialize Frame Manager
        setupSubmenusRecursive(); // Initialize universal submenu hover logic
        setupTooltips(); // Initialize global tooltip system
        syncMenuShortcuts(); // Apply saved custom shortcuts to menu labels and tooltips
        setupToolbarOverflow(); // Initialize dynamic toolbar overflow logic

        initImportShp(handleConfirmImport);

        initImportTmp(handleConfirmImportTmp);

        initExternalShpDialog(handleConfirmExternalShp);

        initPreviewWindow();

        setupPaletteMenu();

        initRecentFiles();

        renderOverlay(); // Initialize selection button states
        updateUIState(); // Set initial state (disabled menus if no project)
        setupColorShiftUIListeners();


        // Splash Screen Logic
        if (showSplash) {
            setTimeout(() => hideSplash(false), 1500);
        }

        // Initialize UI state visibility
        updateUIState();

        // Disable native right-click context menu globally
        window.addEventListener('contextmenu', (e) => e.preventDefault());

        // Check for CLI arguments on startup (e.g. file association double-click)
        if (isNativeApp()) {
            nativeGetCliArgs().then(async args => {
                const filePaths = getCliFilePaths(args);
                if (filePaths.length > 0) {
                    hideSplash(true);
                    console.log('[Native CLI] Opening startup files:', filePaths);
                    await openNativePaths(filePaths);
                }
            }).catch(err => {
                console.warn('[Native CLI] Error checking startup args:', err);
            });
        }

        // Initialize desktop-only automatic GitHub Releases update checker
        if (typeof uc_initUpdateChecker === 'function') {
            uc_initUpdateChecker();
        }



    } catch (err) {
        console.error("CRITICAL INIT ERROR:", err);
        alert("Init Error: " + err.message + "\nStack: " + err.stack);
    }
}

// Global logger to catch early errors
window.onerror = function (msg, url, lineNo, columnNo, error) {
    console.error("Window Error:", msg, "at", url, ":", lineNo);
    alert("Global Error: " + msg + "\nAt: " + url + ":" + lineNo + ":" + columnNo);
    return false;
};

window.addEventListener('keydown', (e) => {
    if (e.key === 'Control') state.isCtrlPressed = true;
});
window.addEventListener('keyup', (e) => {
    if (e.key === 'Control') state.isCtrlPressed = false;
});

function isEditableTextInput(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'textarea') return true;
    if (tag === 'input') {
        const type = (el.type || 'text').toLowerCase();
        return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color'].includes(type);
    }
    return !!el.isContentEditable;
}

function setupEventListeners() {
    const clickMenuActionIfEnabled = (id) => {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('disabled') && !el.classList.contains('disabled-ui')) {
            el.click();
            return true;
        }
        return false;
    };

    const runPasteAction = async (pasteMode) => {
        if (!state.frames || state.frames.length === 0) return;

        if (pasteMode === 'active') {
            const replacePanel = document.getElementById('sidePanelExtra');
            const isReplaceActive = replacePanel && !replacePanel.classList.contains('collapsed');
            if (isReplaceActive && state.replaceClipboard && state.replaceClipboard.length > 0) {
                pasteReplacePairs();
                return;
            }
        }

        const interceptorMode = pasteMode === 'active' ? null : pasteMode;
        let hadExternalPaste = false;
        if (isNativeApp() || !state.clipboard || state.clipboardExternalCheckNeeded) {
            hadExternalPaste = await systemClipboardInterceptor(interceptorMode);
        }

        if (!hadExternalPaste && state.clipboard) {
            if (pasteMode === 'bottom') {
                pasteClipboard('bottom');
            } else if (pasteMode === 'frame') {
                pasteAsNewFrame();
            } else if (pasteMode === 'top') {
                pasteClipboard(true);
            } else {
                pasteClipboard(false);
            }
        }
    };

    // Unified configurable keyboard shortcut dispatcher
    window.addEventListener('keydown', async (e) => {
        if (!e.key) return;
        if (hkIsRecording()) return;

        const k = e.key.toLowerCase();
        const ctrl = e.ctrlKey || e.metaKey;

        // Native F5 reload guard when unsaved changes exist
        if (isNativeApp() && e.key === 'F5') {
            const hasUnsaved = state.tabs && state.tabs.some(tb => tb.hasChanges);
            if (hasUnsaved) {
                e.preventDefault();
                showPasteNotification(t('msg_reload_blocked_unsaved'), "warning", 4000);
                return;
            }
        }

        // Open dialog guard (preserves Cameo Generator native Ctrl+V clipboard paste)
        const openDialog = document.querySelector('dialog[open]');
        if (openDialog) {
            const cgDlg = document.getElementById('cameoGeneratorDialog');
            if (cgDlg && cgDlg.open && ctrl && k === 'v' && !e.shiftKey && !e.altKey && !isEditableTextInput(e.target)) {
                e.preventDefault();
                if (isNativeApp() && typeof window.loadCameoImageFromFile === 'function') {
                    const nativeImg = await nativeReadClipboardImage();
                    if (nativeImg && nativeImg.width && nativeImg.height && nativeImg.rgba) {
                        const tmpCanvas = document.createElement('canvas');
                        tmpCanvas.width = nativeImg.width;
                        tmpCanvas.height = nativeImg.height;
                        tmpCanvas.getContext('2d').putImageData(new ImageData(nativeImg.rgba, nativeImg.width, nativeImg.height), 0, 0);
                        const blob = await new Promise(resolve => tmpCanvas.toBlob(resolve, 'image/png'));
                        if (blob) await window.loadCameoImageFromFile(blob);
                    }
                }
            }
            return;
        }

        const targetTag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        const inEditable = isEditableTextInput(e.target) || targetTag === 'select';
        const hasProject = state.frames && state.frames.length > 0;

        // Active selection arrow-key pixel nudge (takes priority over frame navigation when a selection is active)
        if (!inEditable && hasProject && state.selection && !ctrl && !e.altKey && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
            e.preventDefault();
            if (!state.isMovingSelection && !state.floatingSelection) {
                state.isMovingSelection = true;
                startMovingSelectionPixels();
                state.isMovingSelection = false;
            }

            if (state.floatingSelection) {
                const step = e.shiftKey ? 10 : 1;
                if (k === 'arrowleft') state.floatingSelection.x -= step;
                if (k === 'arrowright') state.floatingSelection.x += step;
                if (k === 'arrowup') state.floatingSelection.y -= step;
                if (k === 'arrowdown') state.floatingSelection.y += step;

                state.selection.x = state.floatingSelection.x;
                state.selection.y = state.floatingSelection.y;

                const continueNudge = (state._nudgeHistoryPtr === state.historyPtr && state.historyPtr === state.history.length - 1);
                pushHistory(null, continueNudge ? { replaceTop: true } : null);
                state._nudgeHistoryPtr = state.historyPtr;

                renderCanvas();
                renderOverlay();
                updateActiveLayerPreview();
                try { renderFramesList(); } catch (_) { }
            }
            return;
        }

        let action = hkFindActionForEvent(e);
        if (!action) {
            const combo = hkEventToCombo(e);
            if (combo === 'Ctrl+F4') {
                action = { id: 'file_close_tab', allowInInput: true };
            } else if (combo === 'Ctrl+Shift+Z') {
                action = { id: 'edit_redo', allowInInput: false };
            }
        }
        if (!action) return;

        if (inEditable) {
            if (!(action.allowInInput && (ctrl || e.altKey))) return;
        }

        switch (action.id) {
            // --- File ---
            case 'file_new':
                e.preventDefault();
                openNewShpDialog();
                break;
            case 'file_open':
                e.preventDefault();
                if (!clickMenuActionIfEnabled('menuOpen') && elements.importShpDialog) {
                    elements.importShpDialog.showModal();
                }
                break;
            case 'file_save':
                e.preventDefault();
                if (hasProject) handleSaveShp();
                break;
            case 'file_save_as':
                e.preventDefault();
                if (hasProject) {
                    if (state.isTmpMode) {
                        saveTmpData(true);
                    } else if (window.showSaveFilePicker) {
                        handleSaveAsShp();
                    } else {
                        showExportDialog();
                    }
                }
                break;
            case 'file_save_all':
                e.preventDefault();
                handleSaveAll();
                break;
            case 'file_close_tab':
                e.preventDefault();
                if (typeof closeTab === 'function') closeTab(state.activeTabIndex);
                break;
            case 'tab_next':
                e.preventDefault();
                if (state.tabs && state.tabs.length > 1) {
                    switchTab((state.activeTabIndex + 1) % state.tabs.length);
                }
                break;
            case 'tab_prev':
                e.preventDefault();
                if (state.tabs && state.tabs.length > 1) {
                    switchTab((state.activeTabIndex - 1 + state.tabs.length) % state.tabs.length);
                }
                break;
            case 'edit_preferences':
                e.preventDefault();
                openPreferencesDialog();
                break;

            // --- Edit ---
            case 'edit_undo':
                e.preventDefault();
                if (hasProject) undo();
                break;
            case 'edit_redo':
                e.preventDefault();
                if (hasProject) redo();
                break;
            case 'edit_cut':
                e.preventDefault();
                if (hasProject) cutSelection();
                break;
            case 'edit_copy': {
                e.preventDefault();
                const replacePanel = document.getElementById('sidePanelExtra');
                if (replacePanel && !replacePanel.classList.contains('collapsed') && state.replaceSelection.size > 0) {
                    copyReplacePairs();
                } else if (hasProject) {
                    copySelection();
                }
                break;
            }
            case 'edit_paste_active':
                e.preventDefault();
                await runPasteAction('active');
                break;
            case 'edit_paste_top':
                e.preventDefault();
                await runPasteAction('top');
                break;
            case 'edit_paste_bottom':
                e.preventDefault();
                await runPasteAction('bottom');
                break;
            case 'edit_paste_frame':
                e.preventDefault();
                await runPasteAction('frame');
                break;
            case 'edit_fill':
                e.preventDefault();
                if (hasProject) fillSelection();
                break;
            case 'edit_delete': {
                e.preventDefault();
                const replacePanel = document.getElementById('sidePanelExtra');
                const isFocusInReplace = replacePanel && replacePanel.contains(document.activeElement);
                if (isFocusInReplace && !state.selection && state.replaceSelection.size > 0) {
                    removeReplacePairs();
                } else if (state.selection) {
                    deleteSelection();
                } else if (replacePanel && !replacePanel.classList.contains('collapsed') && state.replaceSelection.size > 0) {
                    removeReplacePairs();
                } else if (hasProject) {
                    deleteSelection();
                }
                break;
            }
            case 'edit_select_all': {
                e.preventDefault();
                const replacePanel = document.getElementById('sidePanelExtra');
                if (replacePanel && !replacePanel.classList.contains('collapsed')) {
                    state.replaceSelection.clear();
                    for (let i = 0; i < state.replacePairs.length; i++) state.replaceSelection.add(i);
                    renderReplaceGrid();
                } else if (hasProject) {
                    selectAll();
                }
                break;
            }
            case 'edit_deselect':
                e.preventDefault();
                if (hasProject) deselect();
                break;
            case 'edit_invert_sel':
                e.preventDefault();
                if (hasProject) invertSelection();
                break;

            // --- Frames & Navigation ---
            case 'frame_prev':
                if (hasProject && !state.selection) {
                    e.preventDefault();
                    navigateFrame(-1);
                }
                break;
            case 'frame_next':
                if (hasProject && !state.selection) {
                    e.preventDefault();
                    navigateFrame(1);
                }
                break;
            case 'frame_prev_always':
                if (hasProject) {
                    e.preventDefault();
                    navigateFrame(-1);
                }
                break;
            case 'frame_next_always':
                if (hasProject) {
                    e.preventDefault();
                    navigateFrame(1);
                }
                break;
            case 'frame_add':
                if (hasProject && !state.isTmpMode) {
                    e.preventDefault();
                    addFrame(state.canvasW, state.canvasH);
                }
                break;
            case 'frame_delete':
                if (hasProject && !state.isTmpMode && elements.btnDelFrame) {
                    e.preventDefault();
                    elements.btnDelFrame.click();
                }
                break;

            // --- View ---
            case 'view_zoom_in':
                e.preventDefault();
                clickMenuActionIfEnabled('menuZoomIn');
                break;
            case 'view_zoom_out':
                e.preventDefault();
                clickMenuActionIfEnabled('menuZoomOut');
                break;
            case 'view_zoom_100':
                e.preventDefault();
                clickMenuActionIfEnabled('menuZoom100');
                break;
            case 'view_zoom_sel':
                e.preventDefault();
                clickMenuActionIfEnabled('menuZoomToSelection');
                break;
            case 'view_show_center':
                e.preventDefault();
                clickMenuActionIfEnabled('menuShowCenter');
                break;
            case 'view_toggle_grid':
                if (hasProject) {
                    e.preventDefault();
                    state.showGrid = !state.showGrid;
                    updatePixelGrid();
                    syncMenuToggles();
                }
                break;
            case 'view_grid_light':
                e.preventDefault();
                clickMenuActionIfEnabled('menuGridShowLight');
                break;
            case 'view_grid_dark':
                e.preventDefault();
                clickMenuActionIfEnabled('menuGridShowDark');
                break;
            case 'view_preview':
                e.preventDefault();
                if (hasProject && !state.isTmpMode) openPreview();
                break;

            // --- Image ---
            case 'img_crop':
                e.preventDefault();
                clickMenuActionIfEnabled('menuCropSelection');
                break;
            case 'img_resize':
                e.preventDefault();
                if (hasProject && !state.isTmpMode && typeof window.showResizeImageDialog === 'function') {
                    window.showResizeImageDialog();
                }
                break;
            case 'img_resize_canvas':
                e.preventDefault();
                if (hasProject && !state.isTmpMode && typeof window.showUnifiedCanvasResizeDialog === 'function') {
                    window.showUnifiedCanvasResizeDialog();
                }
                break;
            case 'img_rot_cw':
                e.preventDefault();
                if (hasProject) {
                    clickMenuActionIfEnabled(state.selection ? 'menuRot90CWSel' : 'menuRot90CWFrame');
                }
                break;
            case 'img_rot_ccw':
                e.preventDefault();
                if (hasProject) {
                    clickMenuActionIfEnabled(state.selection ? 'menuRot90CCWSel' : 'menuRot90CCWFrame');
                }
                break;
            case 'img_flatten':
                e.preventDefault();
                if (hasProject) {
                    clickMenuActionIfEnabled('menuMergeAll');
                }
                break;
            case 'tool_fix_shadows':
                e.preventDefault();
                clickMenuActionIfEnabled('menuFixShadows');
                break;

            // --- Tools ---
            case 'tool_pencil':
                if (hasProject) { e.preventDefault(); setTool('pencil'); }
                break;
            case 'tool_line':
                if (hasProject) { e.preventDefault(); setTool('line'); }
                break;
            case 'tool_rect':
                if (hasProject) { e.preventDefault(); setTool('rect'); }
                break;
            case 'tool_eraser':
                if (hasProject) { e.preventDefault(); setTool('eraser'); }
                break;
            case 'tool_move':
                if (hasProject) {
                    e.preventDefault();
                    if (activeTool === 'movePixels') setTool('moveSelectionArea');
                    else setTool('movePixels');
                }
                break;
            case 'tool_select':
                if (hasProject) { e.preventDefault(); setTool('select'); }
                break;
            case 'tool_lasso':
                if (hasProject) { e.preventDefault(); setTool('lasso'); }
                break;
            case 'tool_wand':
                if (hasProject) { e.preventDefault(); setTool('wand'); }
                break;
            case 'tool_spray':
                if (hasProject) {
                    e.preventDefault();
                    setTool('spray');
                    if (state.toolSettings.brushSize === 1 && typeof updateBrushSizeDisplay === 'function') {
                        updateBrushSizeDisplay(7);
                    }
                }
                break;
            case 'tool_fill':
                if (hasProject) { e.preventDefault(); setTool('fill'); }
                break;
            case 'tool_picker':
                if (hasProject) { e.preventDefault(); setTool('picker'); }
                break;
            default:
                break;
        }
    });


    // Shortcuts
    // Shortcuts
    // elements.btnNew.onclick handled by initNewShpDialog

    // Generic element guards for toolbar/topbar buttons (some might be hidden/removed)


    // Export Dialog handled via menu_handlers.js now.
    // btnSaveShp and btnOpenShp are not in the DOM anymore.

    // Save Dialog Buttons
    if (elements.btnCancelExpShp) {
        elements.btnCancelExpShp.onclick = () => {
            if (elements.exportShpDialog) elements.exportShpDialog.close();
        };
    }
    if (elements.btnConfirmExpShp) {
        elements.btnConfirmExpShp.onclick = handleExportShp;
    }


    elements.fileInShp.onchange = async (e) => {
        if (!e.target.files.length) return;
        const files = Array.from(e.target.files);
        try {
            await openFilesBatch(files);
        } catch (err) {
            console.error(err);
            alert(t('msg_err_loading_file', { error: err.message }));
        } finally {
            if (elements.fileInShp) elements.fileInShp.value = '';
        }
    };




    // View Options
    // View Options
    // View Options logic updated to professional brush size control


    // --- TOOLS ---
    elements.btnToolPencil.onclick = () => setTool('pencil');
    // Tool Buttons
    const toolMap = {
        btnToolPencil: 'pencil',
        btnToolLine: 'line',
        btnToolRect: 'rect',
        btnToolEraser: 'eraser',
        btnToolMovePixels: 'movePixels',
        btnToolMoveSelection: 'moveSelectionArea',
        btnToolSelect: 'select',
        btnToolLasso: 'lasso',
        btnToolWand: 'wand',
        btnToolSpray: 'spray',
        btnToolFill: 'fill',
        btnToolPicker: 'picker',
        btnToolColorShift: 'colorShift'
    };

    Object.keys(toolMap).forEach(id => {
        const btn = document.getElementById(id);
        if (btn) btn.addEventListener('click', () => {
            const t = toolMap[id];
            if (activeTool === t && (t === 'select' || t === 'movePixels' || t === 'moveSelectionArea')) {
                if (state.selection) {
                    state.selection = null;
                    if (state.floatingSelection) clearSelection();
                    renderOverlay();
                } else {
                    setTool(null); // Toggle off if nothing selected
                }
            } else {
                setTool(t);
                if (t === 'spray' && state.toolSettings.brushSize === 1) {
                    if (typeof updateBrushSizeDisplay === 'function') updateBrushSizeDisplay(7);
                }
            }
        });
    });

    const btnOpenPreview = document.getElementById('btnOpenPreview');
    if (btnOpenPreview) {
        btnOpenPreview.onclick = () => openPreview();
    }

    // Tool Properties
    // Old brushSize listener removed

    // Square Properties
    if (elements.cbSquareFill) {
        elements.cbSquareFill.addEventListener('change', (e) => {
            state.toolSettings.squareFill = e.target.checked;
            if (elements.inpSquareFillColor) {
                elements.inpSquareFillColor.disabled = !e.target.checked;
            }
        });
    }

    // Custom Picker Mode for Square Fill
    if (elements.inpSquareFillColor) {
        elements.inpSquareFillColor.addEventListener('click', (e) => {
            e.preventDefault(); // Prevent default system picker
            if (elements.inpSquareFillColor.disabled) return;

            state.isPickingSquareFill = true;
            document.body.classList.add('picking-mode');
            const overlay = document.getElementById('modalOverlay');
            if (overlay) overlay.classList.add('active');
            const help = document.getElementById('pickerHelpText');
            if (help) help.style.display = 'block';
        });
    }

    // Overlay to Cancel Picking
    const overlay = document.getElementById('modalOverlay');
    if (overlay) {
        overlay.addEventListener('click', () => {
            if (state.isPickingSquareFill) {
                state.isPickingSquareFill = false;
                document.body.classList.remove('picking-mode');
                overlay.classList.remove('active');
                const help = document.getElementById('pickerHelpText');
                if (help) help.style.display = 'none';
            }
        });
    }

    if (elements.inpSquareFillColor) {
        // Keep change listener for manual input if needed, but primary is now click
        elements.inpSquareFillColor.addEventListener('input', (e) => {
            state.toolSettings.squareFillColor = e.target.value;
        });
    }

    // Initialize tool and default color (Background/Transparent)
    setTool('pencil');
    setColor(0);

    // Replace Tool
    if (elements.btnToggleSidePanel) {
        elements.btnToggleSidePanel.onclick = () => {
            toggleReplacePanel();
        };
    }

    // --- REPLACE PANEL EVENTS ---
    if (elements.btnAddPair) {
        elements.btnAddPair.onclick = addReplacePair;
    }

    if (elements.btnRemovePair) {
        elements.btnRemovePair.onclick = removeReplacePairs;
    }

    if (elements.btnSwapReplaceCols) {
        elements.btnSwapReplaceCols.onclick = swapReplaceCols;
    }

    if (elements.btnProcessReplace) {
        elements.btnProcessReplace.onclick = processReplace;
    }

    if (elements.btnProcessReplaceAll) {
        elements.btnProcessReplaceAll.onclick = processReplaceAll;
    }

    // Color Picker Buttons
    if (elements.btnPickReplaceSrc) {
        elements.btnPickReplaceSrc.onclick = () => {
            const isActive = state.isPickingForReplace && state.isPickingForReplace.side === 'src';
            if (isActive) {
                // Deactivate
                state.isPickingForReplace = null;
                elements.btnPickReplaceSrc.classList.remove('picker-active');
                document.body.classList.remove('picking-mode');
            } else {
                // Activate
                state.isPickingForReplace = { side: 'src' };
                state.multiPickCounter = 0;
                elements.btnPickReplaceSrc.classList.add('picker-active');
                if (elements.btnPickReplaceTgt) elements.btnPickReplaceTgt.classList.remove('picker-active');
                document.body.classList.add('picking-mode');
            }
        };
    }

    if (elements.btnPickReplaceTgt) {
        elements.btnPickReplaceTgt.onclick = () => {
            const isActive = state.isPickingForReplace && state.isPickingForReplace.side === 'tgt';
            if (isActive) {
                // Deactivate
                state.isPickingForReplace = null;
                elements.btnPickReplaceTgt.classList.remove('picker-active');
                document.body.classList.remove('picking-mode');
            } else {
                // Activate
                state.isPickingForReplace = { side: 'tgt' };
                state.multiPickCounter = 0;
                elements.btnPickReplaceTgt.classList.add('picker-active');
                if (elements.btnPickReplaceSrc) elements.btnPickReplaceSrc.classList.remove('picker-active');
                document.body.classList.add('picking-mode');
            }
        };
    }



    if (elements.btnBatchImport) {
        elements.btnBatchImport.onclick = () => {
            const dialog = document.getElementById('batchReplaceDialog');
            const input = document.getElementById('txtBatchInput');
            if (dialog && input) {
                // Ensure translations are applied (handles newly shown elements or late-initialized ones)
                if (typeof applyTranslations === 'function') applyTranslations();

                // Pre-fill with current pairs (Index=Index format)
                let text = "; Current replacements\n";
                state.replacePairs.forEach(p => {
                    const src = (p.srcIdx !== null && p.srcIdx !== undefined) ? p.srcIdx : "";
                    const tgt = (p.tgtIdx !== null && p.tgtIdx !== undefined) ? p.tgtIdx : "";
                    text += `${src}=${tgt}\n`;
                });
                input.value = text;

                if (typeof dialog.showModal === 'function') dialog.showModal();
                else dialog.setAttribute('open', '');
            }
        };
    }

    const btnBatchCancel = document.getElementById('btnBatchCancel');
    if (btnBatchCancel) {
        btnBatchCancel.onclick = () => {
            const dialog = document.getElementById('batchReplaceDialog');
            if (dialog) dialog.close();
        };
    }

    const btnBatchProcess = document.getElementById('btnBatchProcess');
    if (btnBatchProcess) {
        btnBatchProcess.onclick = () => {
            const input = document.getElementById('txtBatchInput');
            const status = document.getElementById('batchStatus');
            if (!input) return;

            const lines = input.value.split('\n');
            let newPairs = [];
            status.innerText = '';
            let errorMsg = '';

            for (let rawLine of lines) {
                const line = rawLine.split(';')[0].trim();
                if (!line) continue;

                const parts = line.split('=');
                if (parts.length === 2) {
                    const srcPart = parts[0].trim();
                    const tgtPart = parts[1].trim();

                    const srcRef = srcPart ? parseColorRef(srcPart) : null;
                    const tgtRef = tgtPart ? parseColorRef(tgtPart) : null;

                    if (srcPart === '' && tgtPart === '') {
                        // Empty row case: "="
                        newPairs.push({ srcIdx: null, tgtIdx: null });
                    } else if (srcPart === '' && tgtRef) {
                        // Target only case: "=20"
                        newPairs.push({ srcIdx: null, tgtIdx: tgtRef.idx !== undefined ? tgtRef.idx : null });
                    } else if (srcRef && tgtPart === '') {
                        // Source only case: "10="
                        newPairs.push({ srcIdx: srcRef.idx !== undefined ? srcRef.idx : null, tgtIdx: null });
                    } else if (srcRef && tgtRef) {
                        // Standard case: "10=20"
                        newPairs.push({
                            srcIdx: srcRef.idx !== undefined ? srcRef.idx : null,
                            tgtIdx: tgtRef.idx !== undefined ? tgtRef.idx : null
                        });
                    } else {
                        errorMsg = `Could not parse line: ${line}`;
                    }
                }
            }

            if (newPairs.length > 0 || (lines.length <= 1 && errorMsg === '')) {
                state.replacePairs = newPairs;
                renderReplaceGrid();
                const dialog = document.getElementById('batchReplaceDialog');
                if (dialog) dialog.close();
            } else {
                status.innerText = errorMsg || "No valid pairs found.";
            }
        };
    }



    // Handlers for assigning colors to Source/Target cells from the canvas/palette


    // Update palette button UI
    const el = document.getElementById('menuItemNewPalettes');
    if (el) {
        const activeId = getActivePaletteId();
        if (activeId) {
            const lib = getLib();
            const node = findNodeById(lib.custom, activeId);
            if (node) {
                updatePaletteSelectorUI('menuItemNewPalettes', node);
            }
        } else {
            const btn = el.querySelector('.menu-btn');
            if (btn) {
                let iconContainer = btn.querySelector('.menu-icon');
                if (iconContainer) iconContainer.innerText = '🎨';
                const nameSpan = btn.querySelector('span:not(.menu-icon):not(.arrow)');
                if (nameSpan) {
                    nameSpan.innerText = 'SELECT PALETTE';
                    nameSpan.setAttribute('data-i18n', 'btn_select_palette');
                }
            }
        }
    }

    // Initialize Color Replace picker logic if needed
    // (Hook for integration with palette selection)

    // Undo/Redo
    elements.btnUndo.onclick = undo;
    elements.btnRedo.onclick = redo;

    // Layers controls
    if (elements.btnAddGroup) elements.btnAddGroup.onclick = addGroup;
    if (elements.btnAddLayer) elements.btnAddLayer.onclick = addLayer;
    if (elements.btnExternalShp) elements.btnExternalShp.onclick = addExternalShpLayer;
    if (elements.btnDelLayer) elements.btnDelLayer.onclick = (e) => deleteLayer(e.shiftKey);
    if (elements.btnDuplicateLayer) elements.btnDuplicateLayer.onclick = () => duplicateLayer();
    if (elements.btnLayerMerge) elements.btnLayerMerge.onclick = mergeLayerDown;
    if (elements.btnLayerUp) elements.btnLayerUp.onclick = moveLayerUp;
    if (elements.btnLayerDown) elements.btnLayerDown.onclick = moveLayerDown;
    if (elements.btnLayerProps) elements.btnLayerProps.onclick = () => openActiveLayerProperties();

    // Replace Colors (Old Dialog - Check if elements exist)
    if (elements.btnReplaceColor) elements.btnReplaceColor.onclick = () => elements.replaceColorDialog.showModal();
    if (elements.btnRepCancel) elements.btnRepCancel.onclick = () => elements.replaceColorDialog.close();
    if (elements.btnRepApply) elements.btnRepApply.onclick = applyColorReplace;

    // Selection Modes
    const setMode = (m) => { state.selectionMode = m; updateModeButtons(); };
    if (elements.btnSelNew) elements.btnSelNew.onclick = () => setMode('new');
    if (elements.btnSelAdd) elements.btnSelAdd.onclick = () => setMode('add');
    if (elements.btnSelSub) elements.btnSelSub.onclick = () => setMode('sub');
    if (elements.btnSelInt) elements.btnSelInt.onclick = () => setMode('int');
    if (elements.btnSelXor) elements.btnSelXor.onclick = () => setMode('xor');
    updateModeButtons(); // Initialize button states

    // Magic Wand Controls
    const wandToleranceInput = document.getElementById('wandTolerance');
    const wandToleranceVal = document.getElementById('wandToleranceVal');
    const wandToleranceBar = document.getElementById('wandToleranceBar');
    const btnWandTolMinus = document.getElementById('btnWandTolMinus');
    const btnWandTolPlus = document.getElementById('btnWandTolPlus');
    const cbWandContiguous = document.getElementById('cbWandContiguous');

    function updateToleranceDisplay(value) {
        state.toolSettings.tolerance = value;
        if (wandToleranceVal) wandToleranceVal.textContent = value + '%';
        if (wandToleranceBar) {
            const pct = value; // 0-100
            wandToleranceBar.style.width = pct + '%';
        }
        if (wandToleranceInput) wandToleranceInput.value = value;
    }

    if (wandToleranceInput) {
        wandToleranceInput.addEventListener('input', (e) => {
            updateToleranceDisplay(parseInt(e.target.value));
        });
    }

    if (btnWandTolMinus) {
        setupAutoRepeat(btnWandTolMinus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.max(0, state.toolSettings.tolerance - step);
            updateToleranceDisplay(newVal);
        });
    }

    if (btnWandTolPlus) {
        setupAutoRepeat(btnWandTolPlus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.min(100, state.toolSettings.tolerance + step);
            updateToleranceDisplay(newVal);
        });
    }

    if (cbWandContiguous) {
        cbWandContiguous.addEventListener('change', (e) => {
            state.toolSettings.contiguous = e.target.checked;
        });
    }

    // --- NEW: Brush Size Professional Control ---
    function updateBrushSizeDisplay(value) {
        state.toolSettings.brushSize = value;
        if (elements.brushSizeVal) elements.brushSizeVal.textContent = value + 'px';
        if (elements.brushSize) elements.brushSize.value = value;
        if (elements.brushSizeBar && elements.brushSize) {
            const min = parseInt(elements.brushSize.min) || 1;
            const max = parseInt(elements.brushSize.max) || 30;
            const pct = ((value - min) / (max - min)) * 100;
            elements.brushSizeBar.style.width = pct + '%';
        }
    }

    if (elements.brushSize) {
        elements.brushSize.addEventListener('input', (e) => {
            updateBrushSizeDisplay(parseInt(e.target.value));
        });
    }

    if (elements.btnBrushMinus) {
        setupAutoRepeat(elements.btnBrushMinus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.max(1, state.toolSettings.brushSize - step);
            updateBrushSizeDisplay(newVal);
        });
    }

    if (elements.btnBrushPlus) {
        setupAutoRepeat(elements.btnBrushPlus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.min(30, state.toolSettings.brushSize + step);
            updateBrushSizeDisplay(newVal);
        });
    }

    // Initial sync
    updateBrushSizeDisplay(state.toolSettings.brushSize);

    // --- NEW: Brush Shape Control ---
    function updateBrushShapeDisplay(shape) {
        state.toolSettings.brushShape = shape;
        if (elements.btnBrushShapeSquare) {
            elements.btnBrushShapeSquare.classList.toggle('active', shape === 'square');
        }
        if (elements.btnBrushShapeCircle) {
            elements.btnBrushShapeCircle.classList.toggle('active', shape === 'circle');
        }
        // Force cursor re-render if canvas is active
        if (typeof updateCanvasCursor === 'function') {
            updateCanvasCursor();
        }
    }

    if (elements.btnBrushShapeSquare) {
        elements.btnBrushShapeSquare.addEventListener('click', () => updateBrushShapeDisplay('square'));
    }
    if (elements.btnBrushShapeCircle) {
        elements.btnBrushShapeCircle.addEventListener('click', () => updateBrushShapeDisplay('circle'));
    }
    updateBrushShapeDisplay(state.toolSettings.brushShape);

    // --- NEW: Spray Density Control ---
    function updateSprayDensityDisplay(value) {
        state.toolSettings.sprayDensity = value;
        if (elements.sprayDensityVal) elements.sprayDensityVal.textContent = value + '%';
        if (elements.sprayDensity) elements.sprayDensity.value = value;
        if (elements.sprayDensityBar && elements.sprayDensity) {
            const min = parseInt(elements.sprayDensity.min) || 1;
            const max = parseInt(elements.sprayDensity.max) || 100;
            const pct = ((value - min) / (max - min)) * 100;
            elements.sprayDensityBar.style.width = pct + '%';
        }
    }

    if (elements.sprayDensity) {
        elements.sprayDensity.addEventListener('input', (e) => {
            updateSprayDensityDisplay(parseInt(e.target.value));
        });
    }

    if (elements.btnSprayDensityMinus) {
        setupAutoRepeat(elements.btnSprayDensityMinus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.max(1, state.toolSettings.sprayDensity - step);
            updateSprayDensityDisplay(newVal);
        });
    }

    if (elements.btnSprayDensityPlus) {
        setupAutoRepeat(elements.btnSprayDensityPlus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.min(100, state.toolSettings.sprayDensity + step);
            updateSprayDensityDisplay(newVal);
        });
    }

    // --- NEW: Fill Tolerance Control ---
    function updateFillToleranceDisplay(value) {
        state.toolSettings.fillTolerance = value;
        if (elements.fillToleranceVal) elements.fillToleranceVal.textContent = value + '%';
        if (elements.fillTolerance) elements.fillTolerance.value = value;
        if (elements.fillToleranceBar && elements.fillTolerance) {
            const min = parseInt(elements.fillTolerance.min) || 0;
            const max = parseInt(elements.fillTolerance.max) || 100;
            const pct = ((value - min) / (max - min)) * 100;
            elements.fillToleranceBar.style.width = pct + '%';
        }
    }

    if (elements.fillTolerance) {
        elements.fillTolerance.addEventListener('input', (e) => {
            updateFillToleranceDisplay(parseInt(e.target.value));
        });
    }

    if (elements.btnFillToleranceMinus) {
        setupAutoRepeat(elements.btnFillToleranceMinus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.max(0, state.toolSettings.fillTolerance - step);
            updateFillToleranceDisplay(newVal);
        });
    }

    if (elements.btnFillTolerancePlus) {
        setupAutoRepeat(elements.btnFillTolerancePlus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const newVal = Math.min(100, state.toolSettings.fillTolerance + step);
            updateFillToleranceDisplay(newVal);
        });
    }

    if (elements.cbFillContiguous) {
        elements.cbFillContiguous.addEventListener('change', (e) => {
            state.toolSettings.fillContiguous = e.target.checked;
        });
    }

    // Initial sync for new tools
    updateSprayDensityDisplay(state.toolSettings.sprayDensity);
    updateFillToleranceDisplay(state.toolSettings.fillTolerance);

    // Canvas Interaction
    const scArea = elements.canvasScrollArea;
    let sprayInterval = null;

    const stopSpraying = () => {
        if (sprayInterval) {
            clearInterval(sprayInterval);
            sprayInterval = null;
        }
    };

    window.addEventListener('mousedown', (e) => {
        const workspace = elements.canvasScrollArea || elements.canvasArea;
        if (!workspace) return;

        // Broad detection: Is the click anywhere in the center panel area?
        if (!workspace.contains(e.target)) return;

        // Ignore UI components specifically
        if (e.target.closest('.toolbar-horizontal') || e.target.closest('.panel-header') || e.target.closest('button') || e.target.closest('select') || e.target.closest('input')) {
            return;
        }

        // Avoid blocking scrollbar clicks
        if (e.target === elements.canvasScrollArea) {
            if (e.offsetX > e.target.clientWidth || e.offsetY > e.target.clientHeight) {
                return;
            }
        }

        const { x, y } = getPos(e);
        setHoveredPaletteIndex(null);
        if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
        e.preventDefault(); // Prevent text selection/native dragging

        // --- NEW: Replace Picking from Canvas ---
        if (state.isPickingForReplace) {
            const idx = pickColor(x, y, e.ctrlKey);
            if (idx !== null && idx !== undefined) {
                handleReplacePickerInput(idx); 
                setIsDrawing(false);
                return;
            }
        }

        // 2. Move Selection Logic

        // Feature: Auto-select entire layer if calling Move without selection
        if (activeTool === 'movePixels' && !state.selection) {
            const frame = state.frames[state.currentFrameIdx];
            if (frame) {
                state.selection = {
                    type: 'rect',
                    x: 0, y: 0, w: frame.width, h: frame.height
                };
                // We don't need renderCanvas here necessarily as startMoving will handle preview
            }
        }

        // Handle scaling/rotation check
        if (activeTool === 'movePixels' && state.selection && !state.isMovingSelection) {
            const handleIdx = getSelectionHandleAt(x, y, state.selection, state.zoom);
            if (handleIdx !== null) {
                state._startedFloatingOnDrag = !state.floatingSelection;
                if (!state.floatingSelection) {
                    startMovingSelectionPixels();
                }
                if (state.floatingSelection) {
                    if (handleIdx === 8) {
                        state.isRotatingSelection = true;
                        const s = state.selection;
                        const cx = s.x + s.w / 2;
                        const cy = s.y + s.h / 2;
                        state.rotationStartAngle = Math.atan2(y - cy, x - cx);
                        state.rotationBaseAngle = 0; // Start fresh for this drag
                    } else {
                        state.isScalingSelection = true;
                        state.scaleHandleIdx = handleIdx;
                    }

                    state.dragStart = { x, y };
                    state.dragStartFloating = {
                        x: state.floatingSelection.x,
                        y: state.floatingSelection.y,
                        w: state.floatingSelection.w,
                        h: state.floatingSelection.h
                    };
                    setIsDrawing(true);
                    return;
                }
            }
        }

        if ((activeTool === 'movePixels' || activeTool === 'moveSelectionArea') && state.selection) {
            state._startedFloatingOnDrag = (activeTool === 'movePixels' && !state.floatingSelection);
            if (activeTool === 'movePixels' && !state.floatingSelection) {
                startMovingSelectionPixels();
            }

            if (activeTool === 'movePixels') {
                // Crash Fix: Ensure floatingSelection exists (it might fail if layer is hidden)
                if (state.floatingSelection) {
                    state.isMovingSelection = true;
                    state.dragStartFloating = { x: state.floatingSelection.x, y: state.floatingSelection.y };
                }
            } else {
                state.isMovingSelectionArea = true;
                state.dragStartFloating = { x: state.selection.x, y: state.selection.y };
            }

            state.dragStart = { x, y };
            setIsDrawing(true);
            setLastPos({ x, y });
            return;
        }

        setIsDrawing(true);
        setLastPos({ x, y });
        state.currentX = x;
        state.currentY = y;

        if (!activeTool) {
            return;
        }

        if (activeTool === 'select') {
            // Clear any previous selection (committing pixels if floating) before starting new selection
            if (state.floatingSelection) {
                clearSelection();
            }

            state.isSelecting = true;
            state.startSel = { x, y };
            // Track if Ctrl was held for temporary Add mode
            state.ctrlHeld = e.ctrlKey;
            // Don't clear state.selection here - let combineSelection handle it on mouseup
            // This way, the old selection stays visible until the new one is confirmed
            renderCanvas();
            renderOverlay(x, y, activeTool, { x, y });
            return;
        }
        if (activeTool === 'lasso') {
            // Clear any previous selection (committing pixels if floating) before starting new selection
            if (state.floatingSelection) {
                clearSelection();
            }

            state.isSelecting = true;
            state.startSel = [{ x, y }];
            // Track if Ctrl was held for temporary Add mode
            state.ctrlHeld = e.ctrlKey;
            // Don't clear selection if Ctrl is held (temporary Add mode)
            // or let combineSelection handle it in New mode
            renderCanvas();
            renderOverlay(x, y, activeTool, { x, y });
            return;
        }
        if (activeTool === 'wand') {
            // Clear any previous selection (committing pixels if floating) before starting new selection
            if (state.floatingSelection) {
                clearSelection();
            }

            // Track Ctrl for smart Add/Sub mode
            const wasCtrlHeld = e.ctrlKey;
            let tempMode = state.selectionMode;

            if (wasCtrlHeld) {
                // Smart behavior: Sub if clicking selected pixel, Add if clicking unselected
                const isPixelSelected = checkIfPixelSelected(x, y, state.selection);
                tempMode = isPixelSelected ? 'sub' : 'add';
            }

            // Ensure we use project coordinates for the snapshot lookup
            magicWand(Math.floor(x), Math.floor(y), tempMode);
            setIsDrawing(false);
            renderCanvas();
            renderOverlay();
            return;
        }
        if (activeTool === 'picker') {
            const idx = pickColor(x, y, e.ctrlKey);
            setIsDrawing(false);
            // Default Picker behavior (Primary Color)
            // Note: Replace picking is handled at the top of onmousedown
            return;
        }

        // Don't push history here for continuous drawing tools (pencil, eraser, spray)
        // They will push history on mouseup to ensure each stroke is saved individually
        if (activeTool === 'spray') {
            sprayInterval = setInterval(() => {
                if (isDrawing && activeTool === 'spray') {
                    handleTool(lastPos.x, lastPos.y);
                }
            }, 255);
        }
        handleTool(x, y, true);
    });

    window.addEventListener('mousemove', (e) => {
        // If actively drawing/moving, block native browser interactions (like drag-drop attempts)
        const isInteracting = isDrawing || state.isScalingSelection || state.isRotatingSelection || state.isMovingSelection || state.isMovingSelectionArea;

        if (isInteracting) {
            e.preventDefault();
        } else {
            // Optimization: Skip if mouse is NOT over the workspace area
            const scArea = elements.canvasScrollArea;
            const cvArea = elements.canvasArea;
            const isOverWorkspace = (scArea && (e.target === scArea || scArea.contains(e.target))) ||
                (cvArea && (e.target === cvArea || cvArea.contains(e.target)));
            if (!isOverWorkspace) {
                setHoveredPaletteIndex(null);
                return;
            }

            // CRITICAL FIX: Skip canvas-specific tooltip reset if hovering over any UI elements
            // This prevents the canvas picker logic from hiding our custom tooltips in the toolbar.
            if (e.target.closest('.toolbar-horizontal, .panel-header, button, select, input, .properties-panel, .ui-tooltip, #topBar')) {
                setHoveredPaletteIndex(null);
                return;
            }
        }

        const { x, y } = getPos(e);

        if (elements.coordsDisplay) {
            elements.coordsDisplay.innerText = `${x}, ${y}`;
        }
        state.currentX = x;
        state.currentY = y;

        if (state.isScalingSelection || state.isRotatingSelection) {
            updateCanvasCursor(false, handleToCursor(state.isRotatingSelection ? 8 : state.scaleHandleIdx));
        }

        // Rotate Selection Drag
        if (state.isRotatingSelection && state.floatingSelection) {
            const fs = state.floatingSelection;
            const cx = state.dragStartFloating.x + state.dragStartFloating.w / 2;
            const cy = state.dragStartFloating.y + state.dragStartFloating.h / 2;

            const currentAngle = Math.atan2(y - cy, x - cx);
            const deltaAngle = currentAngle - state.rotationStartAngle;
            state.rotationBaseAngle = deltaAngle;

            // Rotate from original data (High quality, no cumulative degradation)
            const r = rotateBufferArbitrary(fs.originalData, fs.originalW, fs.originalH, deltaAngle, Uint16Array);

            fs.data = r.data;
            fs.w = r.w;
            fs.h = r.h;
            // Center the new rotated dimensions on the same pivot
            fs.x = Math.round(cx - r.w / 2);
            fs.y = Math.round(cy - r.h / 2);

            if (fs.originalMaskData) {
                fs.maskData = rotateBufferArbitrary(fs.originalMaskData, fs.originalW, fs.originalH, deltaAngle, Uint8Array).data;
            } else {
                fs.originalMaskData = new Uint8Array(fs.originalW * fs.originalH).fill(1);
                fs.maskData = rotateBufferArbitrary(fs.originalMaskData, fs.originalW, fs.originalH, deltaAngle, Uint8Array).data;
            }

            // Sync main selection bounds
            state.selection.x = fs.x;
            state.selection.y = fs.y;
            state.selection.w = fs.w;
            state.selection.h = fs.h;
            state.selection.type = 'mask';
            if (fs.maskData) state.selection.maskData = new Uint8Array(fs.maskData);

            renderCanvas();
            renderOverlay();
            try { renderFramesList(); } catch (e) { }
            return;
        }

        // Move Selection Drag (Pixels)
        if (state.isMovingSelection && state.floatingSelection) {
            const dx = x - state.dragStart.x;
            const dy = y - state.dragStart.y;

            state.floatingSelection.x = state.dragStartFloating.x + dx;
            state.floatingSelection.y = state.dragStartFloating.y + dy;

            // Sync selection bounds
            state.selection.x = state.floatingSelection.x;
            state.selection.y = state.floatingSelection.y;

            renderCanvas();
            renderOverlay();
            try { renderFramesList(); } catch (e) { }
            return;
        }

        // Scale Selection Drag
        if (state.isScalingSelection && state.floatingSelection) {
            const dx = x - state.dragStart.x;
            const dy = y - state.dragStart.y;
            const fs = state.floatingSelection;
            const start = state.dragStartFloating;

            let x1 = start.x, y1 = start.y, x2 = start.x + start.w, y2 = start.y + start.h;

            const idx = state.scaleHandleIdx;
            // TL, TM, TR
            if (idx === 0 || idx === 1 || idx === 2) y1 = start.y + dy;
            // BL, BM, BR
            if (idx === 5 || idx === 6 || idx === 7) y2 = start.y + start.h + dy;
            // TL, ML, BL
            if (idx === 0 || idx === 3 || idx === 5) x1 = start.x + dx;
            // TR, MR, BR
            if (idx === 2 || idx === 4 || idx === 7) x2 = start.x + start.w + dx;

            // Round edges to snap precisely to game pixels
            let fx1 = Math.round(x1);
            let fy1 = Math.round(y1);
            let fx2 = Math.round(x2);
            let fy2 = Math.round(y2);

            if (e.shiftKey) {
                const origRatio = start.w / start.h;
                let newW = fx2 - fx1;
                let newH = fy2 - fy1;

                if (idx === 1 || idx === 6) {
                    // Top or Bottom (changes H) -> force W, centered
                    newW = newH * origRatio;
                    const cx = start.x + start.w / 2;
                    fx1 = cx - newW / 2;
                    fx2 = cx + newW / 2;
                } else if (idx === 3 || idx === 4) {
                    // Left or Right (changes W) -> force H, centered
                    newH = newW / origRatio;
                    const cy = start.y + start.h / 2;
                    fy1 = cy - newH / 2;
                    fy2 = cy + newH / 2;
                } else {
                    // Corners
                    if (Math.abs(newW) > Math.abs(newH * origRatio)) {
                        newH = Math.sign(newH) * Math.abs(newW / origRatio);
                    } else {
                        newW = Math.sign(newW) * Math.abs(newH * origRatio);
                    }
                    if (idx === 0) { // TL
                        fx1 = fx2 - newW; fy1 = fy2 - newH;
                    } else if (idx === 2) { // TR
                        fx2 = fx1 + newW; fy1 = fy2 - newH;
                    } else if (idx === 5) { // BL
                        fx1 = fx2 - newW; fy2 = fy1 + newH;
                    } else if (idx === 7) { // BR
                        fx2 = fx1 + newW; fy2 = fy1 + newH;
                    }
                }

                fx1 = Math.round(fx1);
                fx2 = Math.round(fx2);
                fy1 = Math.round(fy1);
                fy2 = Math.round(fy2);
            }

            // Allow scaling beyond canvas bounds: simply don't restrict fx1/fy1 or fx2/fy2
            // Constraint: minimum 1x1 width/height based on drag direction
            if (fx2 <= fx1) {
                if (idx === 0 || idx === 3 || idx === 5) fx1 = fx2 - 1;
                else fx2 = fx1 + 1;
            }
            if (fy2 <= fy1) {
                if (idx === 0 || idx === 1 || idx === 2) fy1 = fy2 - 1;
                else fy2 = fy1 + 1;
            }

            const newW = fx2 - fx1;
            const newH = fy2 - fy1;
            const newX = fx1;
            const newY = fy1;

            if (newW !== fs.w || newH !== fs.h || newX !== fs.x || newY !== fs.y) {
                fs.w = Math.round(newW);
                fs.h = Math.round(newH);
                fs.x = Math.round(newX);
                fs.y = Math.round(newY);

                // Sync selection bounds
                state.selection.x = fs.x;
                state.selection.y = fs.y;
                state.selection.w = fs.w;
                state.selection.h = fs.h;

                const protect = elements.chkScaleProtectRemap?.checked;
                const alg = document.querySelector('input[name="moveResampleAlg"]:checked')?.value || 'smart';

                if (fs.originalMaskData) {
                    fs.maskData = resampleLayerData(fs.originalMaskData, fs.originalW, fs.originalH, fs.w, fs.h, 'nearest', false, protect);
                    state.selection.maskData = fs.maskData;
                }
                fs.data = resampleLayerData(fs.originalData, fs.originalW, fs.originalH, fs.w, fs.h, alg, false, protect);

                renderCanvas();
                renderOverlay();
                try { renderFramesList(); } catch (e) { }
            }
            return;
        }

        // Move Selection Drag (Area Only)
        if (state.isMovingSelectionArea && state.selection) {
            const dx = x - state.dragStart.x;
            const dy = y - state.dragStart.y;

            state.selection.x = state.dragStartFloating.x + dx;
            state.selection.y = state.dragStartFloating.y + dy;

            renderCanvas();
            renderOverlay();
            try { renderFramesList(); } catch (e) { }
            return;
        }

        // Cursor Logic for Selection Hover (Select or Move Tools)
        if (state.selection && !isDrawing) {
            const s = state.selection;

            // Handle hover cursor
            if (activeTool === 'movePixels') {
                const handleIdx = getSelectionHandleAt(x, y, s, state.zoom);
                if (handleIdx !== null) {
                    updateCanvasCursor(false, handleToCursor(handleIdx));
                    return;
                }
            }

            // Check bounding box
            if (x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h) {
                let isHit = true;
                if (s.type === 'mask') {
                    const mx = x - s.x;
                    const my = y - s.y;
                    if (!s.maskData[my * s.w + mx]) isHit = false;
                }

                if (isHit) {
                    updateCanvasCursor(true);
                    // Hide move cursor when hovering over current selection to avoid visual clutter
                    // If we are over a selection, always show move or default, never crosshair.
                    if (['select', 'lasso', 'wand', 'movePixels', 'moveSelectionArea'].includes(activeTool)) {
                        // Render and return to avoid being overwritten by crosshair later
                        renderOverlay(x, y, activeTool, null);
                        return;
                    }
                }
            }
        }

        // Reset cursor if not hit or tool not move-capable
        updateCanvasCursor(false);

        // Hover Palette Indicator & Picker Feedback
        let hoveredPixelIdx = null;
        if (!isDrawing && x >= 0 && x < state.canvasW && y >= 0 && y < state.canvasH) {
            const frame = state.frames[state.currentFrameIdx];
            if (frame) {
                const transIdx = state.isAlphaImageMode ? 127 : 0;
                // 1. Check floating selection first if present
                if (state.floatingSelection && state.floatingSelection.data) {
                    const fs = state.floatingSelection;
                    if (x >= fs.x && x < fs.x + fs.w && y >= fs.y && y < fs.y + fs.h) {
                        const lx = x - fs.x;
                        const ly = y - fs.y;
                        const p = fs.data[ly * fs.w + lx];
                        if (p !== TRANSPARENT_COLOR && p !== transIdx && p >= 0 && p < 256) {
                            hoveredPixelIdx = p;
                        }
                    }
                }
                // 2. Check active layer
                if (hoveredPixelIdx === null) {
                    const activeLayer = getActiveLayer();
                    if (activeLayer && activeLayer.visible && activeLayer.data) {
                        const lw = activeLayer.width || state.canvasW;
                        const lh = activeLayer.height || state.canvasH;
                        const lx = activeLayer.x || 0;
                        const ly = activeLayer.y || 0;
                        const localX = Math.floor(x - lx);
                        const localY = Math.floor(y - ly);
                        if (localX >= 0 && localX < lw && localY >= 0 && localY < lh) {
                            const p = activeLayer.data[localY * lw + localX];
                            if (p !== TRANSPARENT_COLOR && p !== transIdx && p >= 0 && p < 256) {
                                hoveredPixelIdx = p;
                            }
                        }
                    }
                }
                // 3. If activeLayer is void at this position, check other visible layers top-to-bottom
                if (hoveredPixelIdx === null && frame.layers) {
                    for (let li = frame.layers.length - 1; li >= 0; li--) {
                        const l = frame.layers[li];
                        if (!l || !l.visible || !l.data) continue;
                        const lw = l.width || state.canvasW;
                        const lh = l.height || state.canvasH;
                        const lx = l.x || 0;
                        const ly = l.y || 0;
                        const localX = Math.floor(x - lx);
                        const localY = Math.floor(y - ly);
                        if (localX >= 0 && localX < lw && localY >= 0 && localY < lh) {
                            const p = l.data[localY * lw + localX];
                            if (p !== TRANSPARENT_COLOR && p !== transIdx && p >= 0 && p < 256) {
                                hoveredPixelIdx = p;
                                break;
                            }
                        }
                    }
                }
            }
        }

        // Highlight palette cell with temporary 'X'
        setHoveredPaletteIndex(hoveredPixelIdx);

        // Tooltip feedback for Picker tool
        const tooltip = document.getElementById('uiTooltip');
        if (activeTool === 'picker' && !isDrawing && hoveredPixelIdx !== null) {
            const color = state.palette[hoveredPixelIdx];
            if (tooltip && color) {
                let label = `Index: ${hoveredPixelIdx}`;
                if (state.isAlphaImageMode) {
                    if (hoveredPixelIdx === 127) label += " (Transparency/Neutral)";
                    else if (hoveredPixelIdx === 0) label += " (Black/Solid)";
                } else {
                    if (hoveredPixelIdx === 0) label += " (Transparency)";
                }
                tooltip.innerHTML = `${label}<br>RGB: ${color.r},${color.g},${color.b}`;

                const activeDialog = e.target.closest('dialog');
                const targetParent = activeDialog || document.body;
                if (tooltip.parentElement !== targetParent) {
                    targetParent.appendChild(tooltip);
                }

                tooltip.classList.add('active');
                tooltip.style.display = 'block';
                tooltip.style.left = (e.clientX + 15) + 'px';
                tooltip.style.top = (e.clientY + 15) + 'px';
            } else if (tooltip) {
                tooltip.classList.remove('active');
                tooltip.style.display = 'none';
            }
        } else if (tooltip) {
            tooltip.classList.remove('active');
            tooltip.style.display = 'none';
        }

        if (!isDrawing) {
            // Only render overlay for cursor/tool preview when not drawing
            renderOverlay(x, y, activeTool, null);
            return;
        }

        if (state.isSelecting) {
            if (activeTool === 'select') {
                // Update Rect dimensions
                // We don't change state.selection (final) yet, just visuals (rendered in overlay via startSel+currentPos)
                // renderOverlay utilizes state.startSel and the current cursor position
                // So we just need to call renderOverlay.
            } else if (activeTool === 'lasso') {
                const last = state.startSel[state.startSel.length - 1];
                if (!last || last.x !== x || last.y !== y) {
                    state.startSel.push({ x, y });
                }
            }
            renderOverlay(x, y, activeTool, state.startSel);
            return;
        }

        if (activeTool === 'line') {
            renderOverlay(x, y, activeTool, lastPos);
            return;
        }

        if (activeTool === 'rect') {
            renderOverlay(x, y, activeTool, lastPos);
            return;
        }

        // Default: Just render cursor
        renderOverlay(x, y, activeTool, null);

        if (activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'spray') {
            const points = bresenham(lastPos.x, lastPos.y, x, y);
            points.forEach(p => handleTool(p.x, p.y, false, false));
            renderCanvas();
            setLastPos({ x, y });
        }
    });

    const workspace = elements.canvasScrollArea || elements.canvasArea;
    if (workspace) {
        workspace.addEventListener('mousedown', (e) => {
            if (e.target !== elements.mainCanvas && e.target !== elements.overlayCanvas && e.target !== workspace && e.target !== elements.canvasWrapper && e.target !== elements.pixelGridOverlay && e.target.id !== 'canvasResizePreview' && e.target.tagName !== 'CANVAS' && e.target !== elements.canvasArea) {
                return; // Clicking on dialogs or scrollbars
            }
            setHoveredPaletteIndex(null);
            document.querySelectorAll('.pal-cell').forEach(cell => cell.classList.remove('picker-highlight'));
        });
        workspace.addEventListener('mouseleave', () => {
            const tooltip = document.getElementById('uiTooltip');
            if (tooltip) {
                tooltip.classList.remove('active');
                tooltip.style.display = 'none';
            }
            setHoveredPaletteIndex(null);
            document.querySelectorAll('.pal-cell').forEach(cell => cell.classList.remove('picker-highlight'));
        });
    }

    window.onmouseup = (e) => {
        stopSpraying();

        // Handle Moving Selection (Pixels or Area), Scaling or Rotating
        if (state.isMovingSelection || state.isMovingSelectionArea || state.isScalingSelection || state.isRotatingSelection) {
            let hasChanged = false;

            // Check if actual movement/scaling/rotating occurred
            if (state.isScalingSelection || state.isRotatingSelection) {
                hasChanged = true;
            } else if ((state.isMovingSelection || state.isMovingSelectionArea) && state.dragStartFloating && state.selection) {
                if (state.selection.x !== state.dragStartFloating.x || state.selection.y !== state.dragStartFloating.y) {
                    hasChanged = true;
                }
            }

            if (state.isRotatingSelection && state.floatingSelection) {
                // Commit the rotation to originalData so future scales/rotates build on this
                const fs = state.floatingSelection;
                fs.originalData = new Uint16Array(fs.data);
                fs.originalW = fs.w;
                fs.originalH = fs.h;
                if (fs.maskData) {
                    fs.originalMaskData = new Uint8Array(fs.maskData);
                }
            } else if (state.isScalingSelection && state.floatingSelection) {
                // Commit scale to originalData
                const fs = state.floatingSelection;
                fs.originalData = new Uint16Array(fs.data);
                fs.originalW = fs.w;
                fs.originalH = fs.h;
                if (fs.maskData) {
                    fs.originalMaskData = new Uint8Array(fs.maskData);
                }
            }

            state.isMovingSelection = false;
            state.isMovingSelectionArea = false;
            state.isScalingSelection = false;
            state.isRotatingSelection = false;
            state.scaleHandleIdx = null;
            state.rotationStartAngle = 0;
            state.rotationBaseAngle = 0;
            state.dragStart = null;
            state.dragStartFloating = null;
            setIsDrawing(false);

            // Commit the floating selection (merges pixels at new position)
            const startedFloating = !!state._startedFloatingOnDrag;
            state._startedFloatingOnDrag = false;
            if (state.floatingSelection && typeof commitSelection === 'function') {
                commitSelection(startedFloating && !hasChanged);
            } else if (hasChanged) {
                pushHistory();
            }
            updateLayersList();
            renderFramesList();
            return;
        }

        if (!isDrawing) return;

        // Handle Finishing Selection (Rectangle or Lasso)
        if (state.isSelecting) {
            state.isSelecting = false;
            const { x, y } = getPos(e);

            if (activeTool === 'select') {
                const sx = state.startSel.x;
                const sy = state.startSel.y;
                const w = x - sx;
                const h = y - sy;
                const wasCtrlHeld = state.ctrlHeld;
                state.ctrlHeld = false; // Reset

                // Check for Click-Only (no drag)
                if (w === 0 && h === 0) {
                    if (wasCtrlHeld) {
                        togglePixelSelection(x, y);
                        if (state.selection) startAnts();
                        renderCanvas();
                        return;
                    }
                    // For regular click without drag, fall through to create 1x1 selection
                    // or clear if needed? Standard behavior: Click clears selection.
                    if (state.selectionMode === 'new') {
                        clearSelection();
                        return;
                    }
                }

                // Create Rect Selection
                const newSel = {
                    type: 'rect',
                    x: w >= 0 ? sx : sx + w,
                    y: h >= 0 ? sy : sy + h,
                    w: Math.abs(w) + 1,
                    h: Math.abs(h) + 1
                };

                const effectiveMode = wasCtrlHeld ? 'add' : state.selectionMode;

                if (effectiveMode === 'new' || !state.selection) {
                    state.selection = newSel;
                } else {
                    state.selection = combineSelection(state.selection, newSel, effectiveMode);
                }

                startAnts();
                renderCanvas();
                renderOverlay();
                pushHistory([]); // Record selection change

            } else if (activeTool === 'lasso') {
                const wasCtrlHeld = state.ctrlHeld;
                state.ctrlHeld = false;

                if (state.startSel.length < 3) {
                    if (wasCtrlHeld && state.startSel.length === 1) {
                        const { x, y } = state.startSel[0];
                        togglePixelSelection(x, y);
                        if (state.selection) startAnts();
                        renderCanvas();
                        return;
                    }

                    const points = state.startSel;
                    const w = state.canvasW;
                    const h = state.canvasH;
                    const pixels = new Set();
                    for (let i = 0; i < points.length; i++) {
                        const p1 = points[i];
                        const p2 = points[(i + 1) % points.length];
                        const line = bresenham(p1.x, p1.y, p2.x, p2.y);
                        line.forEach(p => pixels.add(p.y * w + p.x));
                    }

                    if (pixels.size === 0) {
                        state.selection = null;
                        stopAnts();
                        renderCanvas();
                        renderOverlay();
                        return;
                    }

                    let minX = w, maxX = -1, minY = h, maxY = -1;
                    pixels.forEach(idx => {
                        const x = idx % w;
                        const y = Math.floor(idx / w);
                        if (x < minX) minX = x; if (x > maxX) maxX = x;
                        if (y < minY) minY = y; if (y > maxY) maxY = y;
                    });

                    const rw = maxX - minX + 1;
                    const rh = maxY - minY + 1;
                    const maskData = new Uint8Array(rw * rh);
                    pixels.forEach(idx => {
                        const x = idx % w;
                        const y = Math.floor(idx / w);
                        maskData[(y - minY) * rw + (x - minX)] = 1;
                    });

                    const newSel = { type: 'mask', x: minX, y: minY, w: rw, h: rh, maskData };
                    const effectiveMode = wasCtrlHeld ? 'add' : state.selectionMode;

                    if (effectiveMode === 'new' || !state.selection) {
                        state.selection = newSel;
                    } else {
                        state.selection = combineSelection(state.selection, newSel, effectiveMode);
                    }

                    startAnts();
                    renderCanvas();
                    renderOverlay();
                    state.startSel = null;
                    pushHistory([]); // Record selection change
                    return;
                }

                const originalMode = state.selectionMode;
                if (wasCtrlHeld) state.selectionMode = 'add';
                finishLassoSelection();
                if (wasCtrlHeld) state.selectionMode = originalMode;

                if (state.selection) startAnts();
                renderCanvas();
                renderOverlay();
                pushHistory([]); // Record selection change
            }
            state.startSel = null;
            setIsDrawing(false);
            return;
        }

        const { x, y } = getPos(e);

        if (activeTool === 'line') {
            const points = bresenham(lastPos.x, lastPos.y, x, y);
            const size = state.toolSettings.brushSize;

            const layer = getActiveLayer();
            if (layer && (layer.type === 'layer' || !layer.type)) { // Ensure it's a layer, not group
                let colorIdx = state.primaryColorIdx;
                const isShadowFrame = state.useShadows && (state.currentFrameIdx >= state.frames.length / 2);
                if (isShadowFrame && colorIdx > 1) colorIdx = 1;

                points.forEach(p => {
                    fillCircle(layer, p.x, p.y, size, colorIdx);
                });
                state.frames[state.currentFrameIdx]._v = (state.frames[state.currentFrameIdx]._v || 0) + 1;
                renderCanvas();
            }
        }

        if (activeTool === 'rect') {
            const layer = getActiveLayer();
            if (layer && (layer.type === 'layer' || !layer.type)) {
                let colorIdx = state.primaryColorIdx;
                const isShadowFrame = state.useShadows && (state.currentFrameIdx >= state.frames.length / 2);
                if (isShadowFrame && colorIdx > 1) colorIdx = 1;

                fillRectangle(layer, lastPos.x, lastPos.y, x, y, colorIdx, state.toolSettings.squareFill, state.toolSettings.squareFillColor, state.toolSettings.brushSize);
                state.frames[state.currentFrameIdx]._v = (state.frames[state.currentFrameIdx]._v || 0) + 1;
                renderCanvas();
            }
        }

        // Push history for continuous drawing tools and fill after stroke is complete
        if (activeTool === 'pencil' || activeTool === 'eraser' || activeTool === 'spray' || activeTool === 'fill') {
            if (isDrawing) {
                pushHistory();
            }
        }
        // Finalize rect/line with a single history entry
        if (activeTool === 'rect' || activeTool === 'line') {
            if (isDrawing) {
                pushHistory();
            }
        }

        // Update sidebar thumbnails if something was drawn
        // Use a local flag or check before resetting state
        // Update sidebar thumbnails if something was drawn
        if (isDrawing) {
            try { updateLayersList(); } catch (e) { console.error("Layers update failed", e); }
            try { renderFramesList(); } catch (e) { console.error("Frames list update failed", e); }
        }
        setIsDrawing(false);
        updateUIState();
    };

    // Frames controls
    elements.btnAddFrame.onclick = () => addFrame(state.canvasW, state.canvasH);
    elements.btnDelFrame.onclick = async (e) => {
        if (state.frames.length > 1) {
            if (!e.shiftKey) {
                const confirmed = await showConfirm(t('msg_confirm_delete_frame_single', { index: state.currentFrameIdx }));
                if (!confirmed) return;
            }
            state.frames.splice(state.currentFrameIdx, 1);
            if (state.currentFrameIdx >= state.frames.length) state.currentFrameIdx = state.frames.length - 1;
            syncLayerSelection();
            pushHistory('all');
            renderFramesList();
            updateLayersList();
            renderCanvas();
        }
    };

    // Play button removed

    // Clear overlay on mouse out
    if (elements.canvasArea) {
        elements.canvasArea.addEventListener('mouseout', () => {
            stopSpraying();
            renderOverlay(undefined, undefined, null, null);
        });
    }

    window.addEventListener('blur', stopSpraying);

    // --- SIDE PANEL EXTRA TOGGLE ---
    // --- GLOBAL TOOLTIP SYSTEM ---
    // `#pixelTooltip` logic was here, removed to unify with `ui.js` system.

    // --- SIDE PANEL EXTRA TOGGLE ---
    if (elements.btnToggleSidePanel) {
        elements.btnToggleSidePanel.onclick = () => {
            state.showSidePanel = !state.showSidePanel;
            if (elements.sidePanelExtra) {
                elements.sidePanelExtra.classList.toggle('collapsed', !state.showSidePanel);
            }
            if (elements.btnToggleSidePanel) {
                elements.btnToggleSidePanel.classList.toggle('active', state.showSidePanel);
            }

            // Reset tool state when panel is opened to prevent drawing while configured
            if (state.showSidePanel) {
                setTool(null);
            } else {
                state.isPickingForReplace = null;
                if (elements.btnPickReplaceSrc) elements.btnPickReplaceSrc.classList.remove('picker-active');
                if (elements.btnPickReplaceTgt) elements.btnPickReplaceTgt.classList.remove('picker-active');
                document.body.classList.remove('picking-mode');
            }
        };
    }

    // --- ZOOM CONTROLS ---
    // Selection Tools actions
    if (elements.btnToolCrop) elements.btnToolCrop.onclick = () => cropToSelection();
    if (elements.btnToolDeselect) elements.btnToolDeselect.onclick = () => deselect();

    if (elements.btnZoomMinus) {
        setupAutoRepeat(elements.btnZoomMinus, (ev) => {
            let val = Math.round((state.zoom || 1) * 100);
            if (ev && ev.ctrlKey) {
                val = val - 5;
            } else {
                if (val <= 100) val = 50;
                else val = Math.ceil(val / 100) * 100 - 100;
            }
            const min = parseInt(elements.inpZoom.min || 50);
            elements.inpZoom.value = Math.max(min, val);
            elements.inpZoom.dispatchEvent(new Event('input'));
        });
    }

    if (elements.btnZoomPlus) {
        setupAutoRepeat(elements.btnZoomPlus, (ev) => {
            let val = Math.round((state.zoom || 1) * 100);
            if (ev && ev.ctrlKey) {
                val = val + 5;
            } else {
                if (val < 100) val = 100;
                else val = Math.floor(val / 100) * 100 + 100;
            }
            const max = parseInt(elements.inpZoom.max || 5000);
            elements.inpZoom.value = Math.min(max, val);
            elements.inpZoom.dispatchEvent(new Event('input'));
        });
    }

    if (elements.btnToggleGrid) {
        if (localStorage.getItem('ase_pref_show_grid') === '1') {
            state.showGrid = true;
        }
        elements.btnToggleGrid.onclick = () => {
            state.showGrid = !state.showGrid;
            elements.btnToggleGrid.classList.toggle('active', state.showGrid);
            updatePixelGrid();
        };
        // Initial sync
        elements.btnToggleGrid.classList.toggle('active', state.showGrid);
    }

    // Toggle Background
    const btnToggleBg = document.getElementById('btnToggleBg');
    if (btnToggleBg) {
        btnToggleBg.onclick = () => {
            state.showBackground = !state.showBackground;
            btnToggleBg.classList.toggle('active', state.showBackground);
            renderCanvas();
        };
        // Initial sync
        btnToggleBg.classList.toggle('active', state.showBackground);
    }

    // Isometric Grid (SHP mode - dropdown)
    const selIsoGrid = document.getElementById('selIsoGrid');
    if (selIsoGrid) {
        selIsoGrid.addEventListener('change', (e) => {
            state.isoGrid = e.target.value;
            // Sync preview window dropdown if it exists
            const prevSelGrid = document.getElementById('prevSelIsoGrid');
            if (prevSelGrid) prevSelGrid.value = state.isoGrid;

            renderCanvas();
            if (typeof window.renderPreview === 'function') window.renderPreview();
        });
    }

    // Isometric Grid (TMP mode - checkbox, auto-selects TS vs RA2 by tile width)
    const cbIsoGrid = document.getElementById('cbIsoGrid');
    if (cbIsoGrid) {
        cbIsoGrid.addEventListener('change', (e) => {
            if (e.target.checked) {
                const tileW = (state.tmpHeader && state.tmpHeader.cx) || state.canvasW || 48;
                const tileH = (state.tmpHeader && state.tmpHeader.cy) || Math.floor(tileW / 2);
                state.isoGrid = TmpTsFile.prefersTsStyle(tileW, tileH) ? 'ts' : 'ra2';
            } else {
                state.isoGrid = 'none';
            }
            renderCanvas();
            if (typeof window.renderPreview === 'function') window.renderPreview();
        });
    }

    // Shadows Toggle
    const cbShadows = document.getElementById('cbUseShadows');
    if (cbShadows) {
        cbShadows.onchange = (e) => {
            state.useShadows = e.target.checked;

            // If shadow mode enabled, restrict primary color to index 1 as default
            if (state.useShadows && state.primaryColorIdx > 1) {
                state.primaryColorIdx = 1;
                state.paletteSelection.clear();
                state.paletteSelection.add(1);
            }

            renderPalette();
            renderCanvas();
            renderFramesList();
            renderFrameManager(); // Update visual cues
            if (typeof updateMenuState === 'function') updateMenuState(state.frames.length > 0);
        };
    }

    // TD/RA1 Shadow Mode Dropdown
    const selTdRaShadows = document.getElementById('selTdRaShadows');
    if (selTdRaShadows) {
        selTdRaShadows.onchange = (e) => {
            setTdRaShadowMode(e.target.value);
        };
    }

    // Relative Index Toggle (Main Toolbar)
    const cbMainRelIndex = document.getElementById('cbMainRelIndex');
    if (cbMainRelIndex) {
        cbMainRelIndex.onchange = (e) => {
            state.fmRelIndex = e.target.checked;
            
            // Sync with the frame manager checkbox if it exists
            const fmCb = document.getElementById('fmCbRelIndex');
            if (fmCb) fmCb.checked = state.fmRelIndex;

            renderFramesList();
            renderFrameManager(); // Sync if open
            if (typeof updateMenuState === 'function') updateMenuState(state.frames.length > 0);
        };
    }

    // Shadow Overlay Toggle
    const cbShowShadowOverlay = document.getElementById('cbShowShadowOverlay');
    if (cbShowShadowOverlay) {
        cbShowShadowOverlay.onchange = (e) => {
            state.showShadowOverlay = e.target.checked;
            renderCanvas();
            if (typeof syncMenuToggles === 'function') syncMenuToggles();
        };
    }
}

function parseColorRef(str) {
    if (!str) return null;
    str = str.trim();
    // Index? Ensure it's ONLY a number
    if (/^\d+$/.test(str)) {
        const idx = parseInt(str);
        if (idx >= 0 && idx <= 255) {
            const c = state.palette[idx];
            if (c) return { r: c.r, g: c.g, b: c.b, idx: idx };
            // Even if color is null in palette, we might allow the index? 
            // Better to return the index.
            return { r: 0, g: 0, b: 0, idx: idx };
        }
    }
    return null;
}

function handleConfirmExternalShp({ layerId, shpData, frameIdx, palette, index0Transparent }) {
    if (!layerId || !shpData) return;

    const frame = state.frames[state.currentFrameIdx];
    if (!frame) return;

    const findNode = (layers, id) => {
        for (const node of layers) {
            if (node.id === id) return node;
            const children = node.layers || node.children;
            if (children) {
                const found = findNode(children, id);
                if (found) return found;
            }
        }
        return null;
    };

    const layer = findNode(frame.layers, layerId);
    if (!layer) return;

    const f = shpData.frames[frameIdx];

    // Update layer properties
    layer.name = `Ext: ${shpData.filename} [#${frameIdx}]`;
    layer.extFilename = shpData.filename;
    layer.extFrameIdx = frameIdx;
    layer.extTotalFrames = shpData.frames.length;
    layer.extShpFrameData = new Uint8Array(f.originalIndices); // Copy it
    layer.extShpPalette = palette.map(c => c ? { ...c } : null);
    layer.index0Transparent = index0Transparent !== undefined ? index0Transparent : true;
    layer.extWidth = f.width;
    layer.extHeight = f.height;
    layer.extFrameX = f.x;
    layer.extFrameY = f.y;
    layer.extShpWidth = shpData.width;
    layer.extShpHeight = shpData.height;
    layer.extAllFrames = shpData.frames; // Keep all frames for property dialog navigation

    pushHistory();
    updateLayersList();
    renderCanvas();
    renderFramesList();
}

function handleConfirmImport(impShpData, impShpPalette, paletteNodeId) {
    if (!impShpData) return;

    // SHP Editor: always load into the current tab (no auto-new-tab).
    // The tab system already provides explicit "+" / File > New / context
    // menu options for the user to manage tabs as they see fit.

    // Synchronize Palette
    state.palette = impShpPalette.map(c => c ? { ...c, locked: false } : null);
    renderPalette();

    // Track palette ID so it survives dialog reopens
    if (paletteNodeId) {
        setActivePaletteId(paletteNodeId);
    }

    // Bind handle or filePath to active tab BEFORE updating tab name
    if (window._lastShpFilePath) {
        state.filePath = window._lastShpFilePath;
        state.fileHandle = null;
        if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
            state.tabs[state.activeTabIndex].filePath = window._lastShpFilePath;
            state.tabs[state.activeTabIndex].fileHandle = null;
            state.tabs[state.activeTabIndex].isNewProject = false;
        }
        if (impShpData.filename) {
            saveRecentFile(impShpData.filename, window._lastShpFilePath);
        }
        if (typeof nativeGetFileModifiedTime === 'function') {
            nativeGetFileModifiedTime(window._lastShpFilePath).then(mtime => {
                state.fileLastModified = mtime;
                if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
                    state.tabs[state.activeTabIndex].fileLastModified = mtime;
                }
            }).catch(() => {});
        }
    } else if (window._lastShpFileHandle) {
        state.fileHandle = window._lastShpFileHandle;
        state.filePath = null;
        if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
            state.tabs[state.activeTabIndex].fileHandle = window._lastShpFileHandle;
            state.tabs[state.activeTabIndex].filePath = null;
            state.tabs[state.activeTabIndex].isNewProject = false;
        }
        if (impShpData.filename) {
            saveRecentFile(impShpData.filename, window._lastShpFileHandle);
        }
    }

    // Load SHP data via native loader
    loadShpData(impShpData);
    if (impShpData.filename) {
        if (typeof updateCurrentTabName === 'function') updateCurrentTabName(impShpData.filename, false);
        window._lastShpFilename = impShpData.filename;
    }

    // Update UI and reset history
    resetHistoryForFreshOpen();

    // Update UI element visibility
    updateUIState();
}

function handleConfirmImportTmp(buffer, filename, impTmpPalette, paletteSelectedManually, paletteNodeId) {
    if (!buffer) return;

    // SHP Editor: always load into the current tab (no auto-new-tab).
    // The tab system already provides explicit "+" / File > New / context
    // menu options for the user to manage tabs as they see fit.

    // Synchronize Palette
    state.palette = impTmpPalette.map(c => c ? { ...c, locked: false } : null);
    renderPalette();

    if (paletteSelectedManually) {
        state.paletteSelectedManually = true;
    }

    // Track palette ID so it survives dialog reopens
    if (paletteNodeId) {
        setActivePaletteId(paletteNodeId);
    }

    // Bind handle or filePath to active tab BEFORE updating tab name
    if (window._lastTmpFilePath) {
        state.filePath = window._lastTmpFilePath;
        state.fileHandle = null;
        if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
            state.tabs[state.activeTabIndex].filePath = window._lastTmpFilePath;
            state.tabs[state.activeTabIndex].fileHandle = null;
            state.tabs[state.activeTabIndex].isNewProject = false;
        }
        if (filename) {
            saveRecentFile(filename, window._lastTmpFilePath);
        }
        if (typeof nativeGetFileModifiedTime === 'function') {
            nativeGetFileModifiedTime(window._lastTmpFilePath).then(mtime => {
                state.fileLastModified = mtime;
                if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
                    state.tabs[state.activeTabIndex].fileLastModified = mtime;
                }
            }).catch(() => {});
        }
    } else if (window._lastTmpFileHandle) {
        state.fileHandle = window._lastTmpFileHandle;
        state.filePath = null;
        if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
            state.tabs[state.activeTabIndex].fileHandle = window._lastTmpFileHandle;
            state.tabs[state.activeTabIndex].filePath = null;
            state.tabs[state.activeTabIndex].isNewProject = false;
        }
        if (filename) {
            saveRecentFile(filename, window._lastTmpFileHandle);
        }
    }

    // Load TMP Data
    loadTmpData(buffer, filename, true);
    if (filename) {
        if (typeof updateCurrentTabName === 'function') updateCurrentTabName(filename, false);
        window._lastTmpFilename = filename;
    }

    // Update UI and reset history
    resetHistoryForFreshOpen();

    // Update UI element visibility
    updateUIState();
}

let tempNewShpPalette = null;

export function openNewShpDialog() {
    const dialog = document.getElementById('newShpDialog');
    if (!dialog) return;

    const palPreview = document.getElementById('newShpPalPreview');
    const palInfo = document.getElementById('newShpPalInfo');
    const btnCreate = document.getElementById('btnNewShpCreate');

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    // Reset inputs
    const startW = state.canvasW || 60;
    const startH = state.canvasH || 48;
    if (document.getElementById('inpNewShpW')) document.getElementById('inpNewShpW').value = startW;
    if (document.getElementById('inpNewShpH')) document.getElementById('inpNewShpH').value = startH;
    if (document.getElementById('inpNewShpF')) document.getElementById('inpNewShpF').value = 1;
    if (document.getElementById('selNewShpFormat')) document.getElementById('selNewShpFormat').value = "ts_ra2";
    syncNewShpCompressionOptions("ts_ra2");
    if (document.getElementById('cbNewShpSolid')) document.getElementById('cbNewShpSolid').checked = true;

    // Reset Palette or Inherit from Current Project
    const hasValidPalette = state.palette &&
        state.palette.length === 256 &&
        state.palette.some(c => c !== null);

    if (hasValidPalette) {
        // Clone safely: Handle nulls to avoid { ...null } which results in {}
        tempNewShpPalette = state.palette.map(c => c ? { ...c } : null);
        window._tempNewShpPaletteId = getActivePaletteId();
        renderPaletteSimple(tempNewShpPalette, palPreview);
        if (palInfo) palInfo.innerText = "Current Project Palette";

        // Enable Create Button
        if (btnCreate) {
            btnCreate.disabled = false;
            btnCreate.removeAttribute('disabled');
            btnCreate.style.opacity = '1';
            btnCreate.style.cursor = 'pointer';
            btnCreate.style.pointerEvents = 'auto';
        }
    } else {
        tempNewShpPalette = null;
        window._tempNewShpPaletteId = null;
        renderPaletteSimple([], palPreview); // Clear preview
        if (palInfo) palInfo.innerText = "No palette loaded";

        // Disable Create Button - EXPLICITLY
        if (btnCreate) {
            btnCreate.disabled = true;
            btnCreate.setAttribute('disabled', 'true'); // Double force
            btnCreate.style.opacity = '0.5';
            btnCreate.style.cursor = 'not-allowed';
            btnCreate.style.pointerEvents = 'none'; // Prevent any clicks
        }
    }

    // Update palette button UI
    const el = document.getElementById('menuItemNewPalettes');
    if (el) {
        const activeId = getActivePaletteId();
        if (activeId) {
            const lib = getLib();
            const node = findNodeById(lib.custom, activeId);
            if (node) {
                updatePaletteSelectorUI('menuItemNewPalettes', node);
            }
        } else {
            const btn = el.querySelector('.menu-btn');
            if (btn) {
                let iconContainer = btn.querySelector('.menu-icon');
                if (iconContainer) iconContainer.innerText = '🎨';
                const nameSpan = btn.querySelector('span:not(.menu-icon):not(.arrow)');
                if (nameSpan) {
                    nameSpan.innerText = 'SELECT PALETTE';
                    nameSpan.setAttribute('data-i18n', 'btn_select_palette');
                }
            }
        }
    }
}

function syncNewShpCompressionOptions(shpFormat) {
    const compEl = document.getElementById('selNewShpComp');
    if (!compEl) return;
    if (shpFormat === 'td_ra') {
        compEl.innerHTML = `
            <option value="80">${t('opt_compression_80') || 'Format 80 (LCW)'}</option>
            <option value="0">${t('opt_compression_0') || 'Format 0 (Uncompressed)'}</option>
        `;
        const savedTdComp = localStorage.getItem('ase_pref_default_comp_td_ra');
        compEl.value = (savedTdComp === '0' || savedTdComp === '80') ? savedTdComp : '80';
    } else {
        compEl.innerHTML = `
            <option value="3">${t('opt_compression_3') || 'Type 3 (RLE)'}</option>
            <option value="1">${t('opt_compression_1') || 'Type 1 (Uncompressed)'}</option>
        `;
        const savedTsComp = localStorage.getItem('ase_pref_default_comp');
        compEl.value = (savedTsComp === '1' || savedTsComp === '3') ? savedTsComp : '3';
    }
}

function initNewShpDialog() {
    const dialog = document.getElementById('newShpDialog');
    const selFormat = document.getElementById('selNewShpFormat');
    if (selFormat) {
        selFormat.onchange = () => {
            syncNewShpCompressionOptions(selFormat.value);
        };
    }
    const btnCancel = document.getElementById('btnNewShpCancel');
    const btnCreate = document.getElementById('btnNewShpCreate');
    const btnLoadPal = document.getElementById('btnNewShpLoadPal');
    const fileInPal = document.getElementById('fileNewShpPal');
    const palPreview = document.getElementById('newShpPalPreview');
    const palInfo = document.getElementById('newShpPalInfo');

    if (!dialog) return;

    // Helper for Steppers
    const stepInput = (id, delta) => {
        const inp = document.getElementById(id);
        if (!inp) return;
        let val = parseInt(inp.value) || 0;
        val = Math.max(1, val + delta);
        inp.value = val;
    };

    // Open Dialog Logic (attached to btnNew if it exists)
    if (elements.btnNew) {
        elements.btnNew.onclick = openNewShpDialog;
    }

    if (btnCancel) {
        btnCancel.onclick = () => dialog.close();
    }

    if (btnCreate) {
        btnCreate.onclick = async () => {
            const w = parseInt(document.getElementById('inpNewShpW').value) || 60;
            const h = parseInt(document.getElementById('inpNewShpH').value) || 48;

            if (w > 5000 || h > 5000) {
                alert(t('msg_max_dimensions_crash'));
                return;
            }

            const f = parseInt(document.getElementById('inpNewShpF').value) || 1;
            const formatEl = document.getElementById('selNewShpFormat');
            const shpFormat = formatEl ? formatEl.value : 'ts_ra2';
            const compEl = document.getElementById('selNewShpComp');
            const parsedComp = compEl ? parseInt(compEl.value, 10) : NaN;
            const comp = Number.isFinite(parsedComp) ? parsedComp : (shpFormat === 'td_ra' ? 80 : 3);

            // Shadows always start disabled for new projects (toggled via toolbar later)
            const useShadows = false;

            // Solid Start?
            const solidStart = document.getElementById('cbNewShpSolid') ? document.getElementById('cbNewShpSolid').checked : true;

            let confirmed = true;
            if (state.frames.length > 0) {
                confirmed = await showConfirm(t('dlg_create_new_shp_title'), t('msg_confirm_create_new_shp'));
            }

            if (confirmed) {
                const finalPal = window.tempNewShpPalette || tempNewShpPalette;
                createNewProject(w, h, f, useShadows, finalPal, comp, solidStart, shpFormat);

                if (window._tempNewShpPaletteId) {
                    setActivePaletteId(window._tempNewShpPaletteId);
                    window._tempNewShpPaletteId = null;
                }

                // Update tab name
                const curTab = (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) ? state.tabs[state.activeTabIndex] : null;
                const isExistingNewTab = curTab && curTab.idName && !curTab.fileName && curTab.isNewProject;
                if (!isExistingNewTab) {
                    state.newFileCounter = (state.newFileCounter || 0) + 1;
                }
                const tabName = (isExistingNewTab && curTab.idName) ? curTab.idName : `New File ${state.newFileCounter}`;
                if (typeof updateCurrentTabName === 'function') {
                    updateCurrentTabName(tabName, true);
                }

                // Sync toolbar checkbox
                const cbShadows = document.getElementById('cbUseShadows');
                if (cbShadows) cbShadows.checked = false;

                if (typeof dialog.close === 'function') dialog.close();
                else dialog.removeAttribute('open');
                showEditorInterface();
            }
        };
    }
}

window.addEventListener('blur', () => {
    state.clipboardExternalCheckNeeded = true;
});

document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        state.clipboardExternalCheckNeeded = true;
    }
});

window.addEventListener('paste', (e) => {
    // Only handle image paste if we are not in an input
    if (isEditableTextInput(document.activeElement)) return;
    const cgDlg = document.getElementById('cameoGeneratorDialog');
    if (cgDlg && cgDlg.open) return;

    if (e.clipboardData && e.clipboardData.items) {
        for (const item of e.clipboardData.items) {
            if (item.type.indexOf('image') !== -1) {
                const file = item.getAsFile();
                if (file) processSystemImagePaste(file);
                break;
            }
        }
    }
});

async function decodeClipboardBlobToRgba(blob) {
    try {
        if (typeof createImageBitmap === 'function') {
            const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
            const canvas = document.createElement('canvas');
            canvas.width = bmp.width;
            canvas.height = bmp.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(bmp, 0, 0);
            if (typeof bmp.close === 'function') bmp.close();
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            return { width: canvas.width, height: canvas.height, rgba: imgData.data };
        }
    } catch (e) {
        // Fallback to HTMLImageElement below
    }
    return new Promise((resolve) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            resolve({ width: canvas.width, height: canvas.height, rgba: imgData.data });
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        img.src = url;
    });
}

/**
 * Modern Clipboard API Interceptor (Reliable Ctrl+V)
 * Bridges the gap when standard onpaste event isn't triggered or is restricted.
 */
async function systemClipboardInterceptor(pasteMode = null) {
    if (isNativeApp()) {
        const text = await nativeReadClipboardText();
        if (text === "__SHP_DATA__") {
            console.log("Internal SHP Sentinel detected via native bridge - Skipping system paste.");
            state.clipboardExternalCheckNeeded = false;
            return false;
        }
        const nativeImg = await nativeReadClipboardImage();
        if (nativeImg && nativeImg.width && nativeImg.height && nativeImg.rgba) {
            if (state.clipboard && state.lastExportedClipboardImage && isSameClipboardRgba(nativeImg, state.lastExportedClipboardImage)) {
                state.clipboardExternalCheckNeeded = false;
                return false;
            }
            const imgData = new ImageData(nativeImg.rgba, nativeImg.width, nativeImg.height);
            await processSystemImagePaste(imgData, pasteMode);
            state.clipboardExternalCheckNeeded = false;
            return true;
        }
        state.clipboardExternalCheckNeeded = false;
        return false;
    }

    if (!navigator.clipboard || !navigator.clipboard.read) {
        return false;
    }

    try {
        const clipboardItems = await navigator.clipboard.read();
        for (const item of clipboardItems) {
            // Check for our sentinel FIRST
            if (item.types.includes('text/plain')) {
                const textBlob = await item.getType('text/plain');
                const text = await textBlob.text();
                if (text === "__SHP_DATA__") {
                    console.log("Internal SHP Sentinel detected - Skipping system paste to use internal indices.");
                    state.clipboardExternalCheckNeeded = false;
                    return false; // Let the internal clipboard handler proceed
                }
            }

            // If No sentinel, proceeds with standard image paste
            for (const type of item.types) {
                if (type.startsWith('image/')) {
                    const blob = await item.getType(type);
                    if (state.clipboard && state.lastExportedClipboardImage) {
                        const decoded = await decodeClipboardBlobToRgba(blob);
                        if (decoded && isSameClipboardRgba(decoded, state.lastExportedClipboardImage)) {
                            state.clipboardExternalCheckNeeded = false;
                            return false;
                        }
                    }
                    await processSystemImagePaste(blob, pasteMode);
                    state.clipboardExternalCheckNeeded = false;
                    return true;
                }
            }
        }
        state.clipboardExternalCheckNeeded = false;
    } catch (err) {
        console.warn("Clipboard API restricted or blocked by user. Standard paste event remains fallback.");
        if (err.name === 'NotAllowedError') {
             showPasteNotification(t('msg_clipboard_blocked_browser'), "warning", 4000);
        }
    }
    return false;
}
window.systemClipboardInterceptor = systemClipboardInterceptor;

window.onload = init;

function setupColorShiftUIListeners() {
    if (!elements.btnColorShiftPlus) return;

    elements.btnColorShiftPlus.onclick = () => shiftColorIndex(state.toolSettings.colorShiftAmount);
    elements.btnColorShiftMinus.onclick = () => shiftColorIndex(-state.toolSettings.colorShiftAmount);

    if (elements.colorShiftAmount) {
        elements.colorShiftAmount.oninput = (e) => {
            const val = parseInt(e.target.value);
            state.toolSettings.colorShiftAmount = val;
            if (elements.colorShiftAmtVal) elements.colorShiftAmtVal.innerText = val;
            if (elements.colorShiftBar) elements.colorShiftBar.style.width = (val / 10 * 100) + '%';
        };
    }

    if (elements.btnColorShiftAmtMinus) {
        setupAutoRepeat(elements.btnColorShiftAmtMinus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const val = Math.max(1, state.toolSettings.colorShiftAmount - step);
            state.toolSettings.colorShiftAmount = val;
            if (elements.colorShiftAmount) elements.colorShiftAmount.value = val;
            if (elements.colorShiftAmtVal) elements.colorShiftAmtVal.innerText = val;
            if (elements.colorShiftBar) elements.colorShiftBar.style.width = (val / 10 * 100) + '%';
        });
    }

    if (elements.btnColorShiftAmtPlus) {
        setupAutoRepeat(elements.btnColorShiftAmtPlus, (ev) => {
            const step = (ev && ev.ctrlKey) ? 5 : 1;
            const val = Math.min(10, state.toolSettings.colorShiftAmount + step);
            state.toolSettings.colorShiftAmount = val;
            if (elements.colorShiftAmount) elements.colorShiftAmount.value = val;
            if (elements.colorShiftAmtVal) elements.colorShiftAmtVal.innerText = val;
            if (elements.colorShiftBar) elements.colorShiftBar.style.width = (val / 10 * 100) + '%';
        });
    }

    if (elements.radColorShiftScope) {
        elements.radColorShiftScope.forEach(rad => {
            rad.onchange = (e) => {
                state.toolSettings.colorShiftScope = e.target.value;
            };
        });
    }

    if (elements.chkIgnoreColor0) {
        elements.chkIgnoreColor0.onchange = (e) => {
            state.toolSettings.ignoreColor0 = e.target.checked;
        };
    }

    if (elements.chkCycleShiftPalette) {
        elements.chkCycleShiftPalette.onchange = (e) => {
            state.toolSettings.cycleShiftPalette = e.target.checked;
        };
    }
}

// Global zoom prevention (Ctrl+Wheel and Ctrl++/Ctrl+-)
window.addEventListener('wheel', (e) => {
    if (e.ctrlKey) {
        e.preventDefault();
    }
}, { passive: false });

window.addEventListener('keydown', (e) => {
    if (!e.key) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === '+' || k === '=' || k === '-' || k === '0' || k === 'r')) {
        // We still allow Ctrl+0 via our main shortcut listener so it triggers the "Center" button,
        // but this stops the browser's native zoom reset.
        e.preventDefault();
    }
}, { capture: true, passive: false });

// --- FILE TYPE DETECTION & GLOBAL DRAG AND DROP OVERLAY ---
export function isSupportedImageFile(f) {
    if (!f) return false;
    if (f.type && f.type.startsWith('image/')) return true;
    return /\.(png|pcx|bmp|jpe?g|jfif|pjpeg|pjp|webp|gif|avif|ico|svg|tif?f)$/i.test(f.name || '');
}

function isPdnFile(f) {
    return Boolean(f && f.name && /\.(pdn|psd|psb)$/i.test(f.name));
}

export function detectFileType(buffer) {
    if (buffer && ArrayBuffer.isView(buffer)) {
        buffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteLength + buffer.byteOffset);
    }
    if (!buffer || buffer.byteLength < 16) return 'unknown';
    const u8 = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16));
    // Reject standard image signatures immediately (PNG, JPEG, GIF, BMP, RIFF/WEBP)
    if ((u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) ||
        (u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) ||
        (u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x38) ||
        (u8[0] === 0x42 && u8[1] === 0x4D) ||
        (u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46)) {
        return 'unknown';
    }

    const dv = new DataView(buffer);
    try {
        if (TmpTsFile.isTmpBuffer(buffer)) {
            return 'tmp';
        }
    } catch (e) {}
    
    if (typeof ShpTdRaFormat !== 'undefined' && ShpTdRaFormat.isTdRaShp(buffer)) {
        return 'shp';
    }

    if (buffer.byteLength >= 32) {
        try {
            const type = dv.getUint16(0, true);
            const width = dv.getUint16(2, true);
            const height = dv.getUint16(4, true);
            const numImages = dv.getUint16(6, true);
            const headerEnd = 8 + numImages * 24;

            if (type === 0 && width > 0 && width <= 4096 && height > 0 && height <= 4096 &&
                numImages > 0 && numImages <= 10000 && buffer.byteLength >= headerEnd) {
                const checkCount = Math.min(numImages, 5);
                let headersValid = true;
                for (let i = 0; i < checkCount; i++) {
                    const fhOff = 8 + i * 24;
                    const subW = dv.getUint16(fhOff + 4, true);
                    const subH = dv.getUint16(fhOff + 6, true);
                    const dataOffset = dv.getUint32(fhOff + 20, true);
                    if (subW > width || subH > height) {
                        headersValid = false;
                        break;
                    }
                    if (dataOffset !== 0 && (dataOffset < headerEnd || dataOffset >= buffer.byteLength)) {
                        headersValid = false;
                        break;
                    }
                }
                if (headersValid) {
                    return 'shp';
                }
            }
        } catch (e) {}
    }
    
    return 'unknown';
}

let dragCounter = 0;

function showsDrop() {
    const dz = elements.dropZoneOverlay;
    if (dz) {
        dz.style.display = 'flex';
        requestAnimationFrame(() => {
            dz.style.opacity = '1';
            dz.style.visibility = 'visible';
        });
    }
}

function hidesDrop() {
    const dz = elements.dropZoneOverlay;
    if (dz) {
        dz.style.opacity = '0';
        dz.style.visibility = 'hidden';
        setTimeout(() => {
            if (dz.style.opacity === '0') dz.style.display = 'none';
        }, 300);
    }
}

document.addEventListener('dragover', (e) => {
    e.preventDefault();
});

document.addEventListener('dragenter', (e) => {
    e.preventDefault();
    if (e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        dragCounter++;
        showsDrop();
    }
});

document.addEventListener('dragleave', (e) => {
    e.preventDefault();
    if (e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        dragCounter--;
        if (dragCounter <= 0) {
            hidesDrop();
        }
    }
});

export async function processSystemFileOpen(file, handle = null, preloadedBuffer = null, filePath = null) {
    try {
        if (!filePath && file && file.path) {
            filePath = file.path;
        }
        const buffer = preloadedBuffer || await file.arrayBuffer();
        const type = detectFileType(buffer);

        // Pre-bind handle or native filePath to current tab and global state
        if (filePath) {
            state.filePath = filePath;
            state.fileHandle = null;
            window._lastShpFilePath = filePath;
            window._lastTmpFilePath = filePath;
            const mtime = await nativeGetFileModifiedTime(filePath);
            state.fileLastModified = mtime;
            if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
                state.tabs[state.activeTabIndex].filePath = filePath;
                state.tabs[state.activeTabIndex].fileHandle = null;
                state.tabs[state.activeTabIndex].fileLastModified = mtime;
                state.tabs[state.activeTabIndex].isNewProject = false;
            }
            if (typeof saveRecentFile === 'function') {
                saveRecentFile(file.name, filePath);
            }
        } else if (handle) {
            state.fileHandle = handle;
            state.filePath = null;
            window._lastShpFileHandle = handle;
            window._lastTmpFileHandle = handle;
            if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
                state.tabs[state.activeTabIndex].fileHandle = handle;
                state.tabs[state.activeTabIndex].filePath = null;
                state.tabs[state.activeTabIndex].isNewProject = false;
            }
            if (typeof saveRecentFile === 'function') {
                saveRecentFile(file.name, handle);
            }
        }

        if (type === 'tmp') {
            loadTmpData(buffer, file.name);
            if (typeof updateCurrentTabName === 'function') updateCurrentTabName(file.name);
            window._lastShpFilename = file.name;
            window._lastTmpFilename = file.name;
            resetHistoryForFreshOpen();
            if (typeof updateUIState === 'function') updateUIState();
            console.log(`[FileOpen] Loaded TMP: ${file.name} ${filePath ? '(Native Path Enabled)' : handle ? '(Direct Save Enabled)' : ''}`);
            return true;
        } else if (type === 'shp') {
            const shp = ShpFormat80.parse(buffer);
            loadShpData(shp);
            if (typeof updateCurrentTabName === 'function') updateCurrentTabName(file.name);
            window._lastShpFilename = file.name;
            resetHistoryForFreshOpen();
            if (typeof updateUIState === 'function') updateUIState();
            console.log(`[FileOpen] Loaded SHP: ${file.name} ${filePath ? '(Native Path Enabled)' : handle ? '(Direct Save Enabled)' : ''}`);
            return true;
        } else {
            console.warn(`[FileOpen] Unknown signature for: ${file.name}`);
            showPasteNotification(t('msg_unsupported_file_format', { filename: file.name }), 'error', 8000);
            return false;
        }
    } catch (err) {
        console.error(`[FileOpen] Error loading file ${file.name}:`, err);
        showPasteNotification(t('msg_error_opening_file', { filename: file.name, error: err.message }), 'error', 8000);
        return false;
    }
}

export async function openFilesBatch(files, fileHandles = [], filePaths = []) {
    if (!files || files.length === 0) return;

    const batchDialog = document.getElementById('batchLoadingDialog');
    const batchCount = document.getElementById('batchLoadingCount');
    const batchCurrentFile = document.getElementById('batchLoadingCurrentFile');
    const batchProgressFill = document.getElementById('batchLoadingProgressFill');
    const batchPercent = document.getElementById('batchLoadingPercent');
    const tr = state.translations || {};

    const isBatch = files.length >= 2;
    if (isBatch && batchDialog) {
        if (batchProgressFill) batchProgressFill.style.width = '0%';
        if (batchPercent) batchPercent.textContent = '0%';
        if (batchCount) batchCount.textContent = `0 / ${files.length}`;
        if (batchCurrentFile) {
            batchCurrentFile.textContent = (tr.lbl_batch_reading_file || 'Reading {current} of {total}: {filename}')
                .replace('{current}', '1')
                .replace('{total}', String(files.length))
                .replace('{filename}', files[0].name);
        }
        if (typeof batchDialog.showModal === 'function') {
            if (!batchDialog.open) batchDialog.showModal();
        } else {
            batchDialog.setAttribute('open', '');
        }
        // Immediate yield to let browser paint modal instantly
        await new Promise(resolve => setTimeout(resolve, 0));
    }

    // Scan files and collect all valid SHP or TMP files with live progress
    const validEntries = [];
    const invalidEntries = [];
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const handle = (fileHandles && fileHandles[i]) || null;
        let filePath = (filePaths && filePaths[i]) || (file && file.path) || null;

        if (!filePath && isNativeApp() && file && file.name) {
            try {
                const resolved = await nativeResolveDroppedFiles([file]);
                if (resolved && resolved[0]) {
                    filePath = resolved[0];
                }
            } catch (e) {}
            if (!filePath) {
                const recent = await getRecentFilePathByName(file.name);
                if (recent) {
                    try {
                        const checkMtime = await nativeGetFileModifiedTime(recent);
                        if (checkMtime) {
                            filePath = recent;
                        }
                    } catch (e) {}
                }
            }
            if (!filePath) {
                const lastDir = window._lastNativeDirectory || localStorage.getItem('last_native_directory');
                if (lastDir) {
                    const candidate = lastDir.replace(/[/\\]+$/, '') + '\\' + file.name;
                    try {
                        const checkMtime = await nativeGetFileModifiedTime(candidate);
                        if (checkMtime) {
                            filePath = candidate;
                        }
                    } catch (e) {}
                }
            }
        }

        if (filePath) {
            const dir = filePath.substring(0, Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')));
            if (dir) {
                window._lastNativeDirectory = dir;
                try { localStorage.setItem('last_native_directory', dir); } catch (e) {}
            }
        }

        if (isBatch && batchDialog) {
            const currentNum = i + 1;
            const pct = Math.round((currentNum / (files.length * 2)) * 100);
            if (batchCount) batchCount.textContent = `${currentNum} / ${files.length}`;
            if (batchProgressFill) batchProgressFill.style.width = `${pct}%`;
            if (batchPercent) batchPercent.textContent = `${pct}%`;
            if (batchCurrentFile) {
                batchCurrentFile.textContent = (tr.lbl_batch_reading_file || 'Reading {current} of {total}: {filename}')
                    .replace('{current}', String(currentNum))
                    .replace('{total}', String(files.length))
                    .replace('{filename}', file.name);
            }
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        try {
            const buffer = await file.arrayBuffer();
            const type = detectFileType(buffer);
            if (type === 'shp' || type === 'tmp') {
                validEntries.push({ file, handle, filePath, buffer, type });
            } else {
                invalidEntries.push({
                    file,
                    reason: buffer.byteLength === 0 ? 'empty' : 'invalid'
                });
            }
        } catch (err) {
            console.error("Error reading file in selection:", file.name, err);
            invalidEntries.push({ file, reason: 'read-error', error: err });
        }
    }

    if (validEntries.length === 0) {
        if (isBatch && batchDialog) {
            if (typeof batchDialog.close === 'function') batchDialog.close();
            else batchDialog.removeAttribute('open');
        }
        if (invalidEntries.length === 1) {
            const entry = invalidEntries[0];
            if (entry.reason === 'empty') {
                showPasteNotification(t('msg_file_empty', { file: entry.file.name }), 'error', 8000);
            } else if (entry.reason === 'read-error') {
                showPasteNotification(t('msg_error_opening_file', {
                    filename: entry.file.name,
                    error: entry.error?.message || String(entry.error)
                }), 'error', 8000);
            } else {
                showPasteNotification(t('msg_unsupported_file_format', { filename: entry.file.name }), 'error', 8000);
            }
        } else {
            showPasteNotification(t('msg_no_valid_shp_tmp_files'), 'error', 8000);
        }
        return;
    }

    // Determine if the current tab can be reused (only if completely empty and untouched)
    const curTab = (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) ? state.tabs[state.activeTabIndex] : null;
    const isCurrentTabEmpty = curTab && state.frames.length === 0 && !state.hasChanges && !curTab.fileName;

    const closeBatchModal = () => {
        if (isBatch && batchDialog) {
            if (typeof batchDialog.close === 'function') batchDialog.close();
            else batchDialog.removeAttribute('open');
        }
    };

    if (validEntries.length === 1) {
        closeBatchModal();
        const { file, handle, filePath, buffer } = validEntries[0];
        if (isCurrentTabEmpty) {
            await processSystemFileOpen(file, handle, buffer, filePath);
        } else {
            createNewTab(file.name, false);
            await processSystemFileOpen(file, handle, buffer, filePath);
        }
        return;
    }

    // MULTIPLE FILES (> 1 file): Keep the current active tab active without switching or churning UI!
    let startIndex = 0;
    if (isCurrentTabEmpty) {
        // Reuse current empty tab for the first file (which is already the active tab)
        const { file, handle, filePath, buffer } = validEntries[0];
        await processSystemFileOpen(file, handle, buffer, filePath);
        startIndex = 1;
    }

    for (let i = startIndex; i < validEntries.length; i++) {
        const entry = validEntries[i];
        const { file, handle, filePath } = entry;
        const currentNum = i + 1;

        if (isBatch && batchDialog) {
            const pct = Math.round(50 + (currentNum / validEntries.length) * 50);
            if (batchCount) batchCount.textContent = `${currentNum} / ${validEntries.length}`;
            if (batchProgressFill) batchProgressFill.style.width = `${pct}%`;
            if (batchPercent) batchPercent.textContent = `${pct}%`;
            if (batchCurrentFile) {
                batchCurrentFile.textContent = (tr.lbl_batch_loading_file || 'Opening {current} of {total}: {filename}')
                    .replace('{current}', String(currentNum))
                    .replace('{total}', String(validEntries.length))
                    .replace('{filename}', file.name);
            }
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        try {
            const bgTab = createBackgroundTabForFile(entry);
            if (filePath) {
                if (typeof saveRecentFile === 'function') {
                    saveRecentFile(file.name, filePath);
                }
            } else if (handle) {
                if (typeof saveRecentFile === 'function') {
                    saveRecentFile(file.name, handle);
                }
            }
            state.tabs.push(bgTab);
        } catch (err) {
            console.error('[BatchOpen] Error creating tab for:', file.name, err);
        }
    }

    // Update tab strip so all newly opened tabs appear
    renderTabs();

    if (isBatch && batchDialog) {
        if (batchProgressFill) batchProgressFill.style.width = '100%';
        if (batchPercent) batchPercent.textContent = '100%';
        await new Promise(resolve => setTimeout(resolve, 150));
        if (typeof batchDialog.close === 'function') batchDialog.close();
        else batchDialog.removeAttribute('open');

        const successMsg = (tr.msg_batch_loading_success || '✅ Opened {count} file(s) successfully')
            .replace('{count}', String(validEntries.length));
        showPasteNotification(successMsg, 'success', 2500);
    }
}

export async function openNativePaths(paths) {
    if (!paths || paths.length === 0) return;
    const files = [];
    const filePaths = [];
    for (const p of paths) {
        try {
            const u8 = await nativeReadFile(p);
            const buf = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
            const name = p.split(/[/\\]/).pop() || p;
            files.push({
                name,
                path: p,
                arrayBuffer: async () => buf
            });
            filePaths.push(p);
        } catch (err) {
            console.error('[Native File Load] Failed to read:', p, err);
        }
    }
    if (files.length > 0) {
        const cgDlg = document.getElementById('cameoGeneratorDialog');
        if (cgDlg && cgDlg.open && typeof window.loadCameoImageFromFile === 'function') {
            const imgFile = files.find(f => /\.(png|jpe?g|webp|bmp|gif|pcx)$/i.test(f.name || ''));
            if (imgFile) {
                await window.loadCameoImageFromFile(imgFile);
                return;
            }
        }
        const pdnFiles = files.filter(isPdnFile);
        const imageFiles = files.filter(isSupportedImageFile);
        const nonImageIndices = [];
        files.forEach((f, idx) => {
            if (!isSupportedImageFile(f) && !isPdnFile(f)) nonImageIndices.push(idx);
        });
        if (imageFiles.length > 0 && nonImageIndices.length === 0 && pdnFiles.length === 0) {
            if (state.frames && state.frames.length > 0) {
                await handleFrameDrop(imageFiles);
            } else {
                await openDropImagePaletteDialog(imageFiles);
            }
            return;
        }
        if (nonImageIndices.length > 0) {
            const nonImgFiles = nonImageIndices.map(i => files[i]);
            const nonImgPaths = nonImageIndices.map(i => filePaths[i]);
            await openFilesBatch(nonImgFiles, [], nonImgPaths);
        }
        if (pdnFiles.length > 0 || imageFiles.length > 0) {
            await openDropImagePaletteDialog([...pdnFiles, ...imageFiles]);
        }
    }
}

// Listen to native Tauri file drop events if in native desktop app
if (isNativeApp()) {
    nativeListenEvent('tauri://drag-drop', async (event) => {
        const payload = event?.payload;
        const paths = (payload && Array.isArray(payload.paths)) ? payload.paths
                    : (Array.isArray(payload)) ? payload
                    : (payload && typeof payload === 'object' && Array.isArray(payload.files)) ? payload.files
                    : null;
        if (Array.isArray(paths) && paths.length > 0) {
            await openNativePaths(paths);
        }
    });

    // When a second instance is launched (e.g. file association), the Rust
    // single-instance plugin forwards its argv here so files open as new tabs
    // in the already-running window instead of spawning another window.
    let _lastSingleInstanceSig = '';
    let _lastSingleInstanceTime = 0;
    const handleSingleInstanceArgs = async (rawArgs) => {
        const args = Array.isArray(rawArgs) ? rawArgs : [];
        const filePaths = getCliFilePaths(args.slice(1));
        if (filePaths.length > 0) {
            const now = Date.now();
            const sig = filePaths.join('|');
            if (sig === _lastSingleInstanceSig && (now - _lastSingleInstanceTime) < 600) {
                return;
            }
            _lastSingleInstanceSig = sig;
            _lastSingleInstanceTime = now;
            hideSplash(true);
            console.log('[SingleInstance] Opening files:', filePaths);
            await openNativePaths(filePaths);
        }
    };
    window.__handleSingleInstanceArgs = handleSingleInstanceArgs;
    nativeListenEvent('single-instance', async (event) => {
        await handleSingleInstanceArgs(event?.payload);
    });
}

// Web mode unsaved warning before tab/window close
window.addEventListener('beforeunload', (e) => {
    if (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) {
        state.saveToTab(state.tabs[state.activeTabIndex]);
    }
    const hasUnsaved = state.tabs && state.tabs.some(t => t.hasChanges);
    if (hasUnsaved) {
        e.preventDefault();
        e.returnValue = '';
        return '';
    }
});

// Intercept external links so desktop WebView2 doesn't navigate away from editor UI
document.addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (a && a.href && (a.href.startsWith('http://') || a.href.startsWith('https://') || a.href.startsWith('mailto:'))) {
        if (isNativeApp()) {
            e.preventDefault();
            nativeOpenUrl(a.href);
        }
    }
});

// File Watcher on window focus (detect external file changes on disk)
window.addEventListener('focus', async () => {
    if (!isNativeApp()) return;
    const curTab = (state.activeTabIndex >= 0 && state.tabs[state.activeTabIndex]) ? state.tabs[state.activeTabIndex] : null;
    if (!curTab || !curTab.filePath || !curTab.fileLastModified) return;

    const diskMtime = await nativeGetFileModifiedTime(curTab.filePath);
    if (diskMtime && diskMtime > curTab.fileLastModified + 2000) {
        curTab.fileLastModified = diskMtime;
        const fileName = curTab.fileName || t('lbl_untitled_file');
        const promptMsg = t('msg_file_modified_disk', { file: fileName });
        const reloadConfirmed = await showConfirm(
            t('dlg_reload_file_title'),
            promptMsg
        );
        if (reloadConfirmed) {
            try {
                const fileBytes = await nativeReadFile(curTab.filePath);
                if (!fileBytes || fileBytes.length < 16) return;
                const buf = fileBytes.buffer.slice(fileBytes.byteOffset, fileBytes.byteOffset + fileBytes.byteLength);
                if (curTab.isTmpMode) {
                    loadTmpData(buf, fileName, true);
                } else {
                    const isTdRa = (typeof ShpTdRaFormat !== 'undefined' && ShpTdRaFormat.isTdRaShp(buf));
                    const shp = isTdRa ? ShpTdRaFormat.parse(buf) : ShpFormat80.parse(buf);
                    loadShpData(shp);
                }
                curTab.fileLastModified = await nativeGetFileModifiedTime(curTab.filePath);
                curTab.hasChanges = false;
                state.hasChanges = false;
                if (window.renderTabs) window.renderTabs();
            } catch (err) {
                console.error('[File Watcher] Failed to reload file:', err);
            }
        }
    }
});

document.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragCounter = 0;
    hidesDrop();
    
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;

    const cgDlg = document.getElementById('cameoGeneratorDialog');
    if (cgDlg && cgDlg.open && typeof window.loadCameoImageFromFile === 'function') {
        const imgFile = files.find(f => /\.(png|jpe?g|webp|bmp|gif|pcx)$/i.test(f.name || ''));
        if (imgFile) {
            await window.loadCameoImageFromFile(imgFile);
            return;
        }
    }

    const items = Array.from(e.dataTransfer?.items || []);

    // Capture file system handles IMMEDIATELY before any async operations detach DataTransferItems
    const fileHandles = await Promise.all(
        files.map(async (f, idx) => {
            try {
                if (items[idx] && typeof items[idx].getAsFileSystemHandle === 'function') {
                    return await items[idx].getAsFileSystemHandle();
                }
            } catch (err) {
                console.warn('[Drop] Failed to obtain handle for item:', f.name, err);
            }
            return null;
        })
    );

    const pdnFiles = files.filter(isPdnFile);
    const imageFiles = files.filter(isSupportedImageFile);
    const nonImageIndices = [];
    files.forEach((f, idx) => {
        if (!isSupportedImageFile(f) && !isPdnFile(f)) nonImageIndices.push(idx);
    });

    if (imageFiles.length > 0 && nonImageIndices.length === 0 && pdnFiles.length === 0) {
        if (state.frames && state.frames.length > 0) {
            await handleFrameDrop(imageFiles);
        } else {
            await openDropImagePaletteDialog(imageFiles);
        }
        return;
    }

    let filePaths = files.map(f => f.path || null);
    if (isNativeApp()) {
        try {
            const lastDir = window._lastNativeDirectory || localStorage.getItem('last_native_directory') || null;
            const resolved = await nativeResolveDroppedFiles(files, lastDir);
            if (Array.isArray(resolved) && resolved.length === files.length) {
                filePaths = resolved.map((p, idx) => p || filePaths[idx] || null);
            }
        } catch (err) {
            console.warn('[Drop] Failed to resolve dropped files:', err);
        }
    }
    if (nonImageIndices.length > 0) {
        const nonImgFiles = nonImageIndices.map(i => files[i]);
        const nonImgHandles = nonImageIndices.map(i => fileHandles[i]);
        const nonImgPaths = nonImageIndices.map(i => filePaths[i]);
        await openFilesBatch(nonImgFiles, nonImgHandles, nonImgPaths);
    }
    if (pdnFiles.length > 0 || imageFiles.length > 0) {
        await openDropImagePaletteDialog([...pdnFiles, ...imageFiles]);
    }
});
