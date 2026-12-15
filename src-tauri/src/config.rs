use std::collections::{BTreeMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};

pub const MAIN_INI_FILE_NAME: &str = "Advanced-SHP-Editor.ini";
pub const CAMEO_INI_SUFFIX: &str = ".CameoGeneratorData.ini";

const VALID_LANGUAGES: &[&str] = &["en", "es", "de", "fr", "ru", "zh-hans", "zh-hant"];
const MAX_HOTKEYS: usize = 256;
const MAX_HOTKEY_KEY_LEN: usize = 64;
const MAX_HOTKEY_VALUE_LEN: usize = 64;
const MAX_SKIPPED_VERSION_LEN: usize = 64;
const MAX_PALETTE_LAST_USED: usize = 16;

const MIN_LOGICAL_WIDTH: f64 = 860.0;
const MIN_LOGICAL_HEIGHT: f64 = 560.0;
const DEFAULT_LOGICAL_WIDTH: f64 = 1240.0;
const DEFAULT_LOGICAL_HEIGHT: f64 = 760.0;
const CHROME_WIDTH_LOGICAL: f64 = 16.0;
const CHROME_HEIGHT_LOGICAL: f64 = 40.0;

static CONFIG_WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static CAMEO_WRITE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static TMP_FILE_SEQ: AtomicU64 = AtomicU64::new(1);

fn default_true() -> bool {
    true
}

fn default_language() -> String {
    "en".to_string()
}

fn default_compression() -> u8 {
    3
}

fn default_compression_td_ra() -> u8 {
    80
}

fn default_startup_palette() -> String {
    "remember".to_string()
}

fn default_palette_format() -> String {
    "westwood6".to_string()
}

fn default_cameo_game_type() -> String {
    "ra2".to_string()
}

fn default_cameo_preview_zoom() -> f64 {
    100.0
}

fn default_cameo_palette_mode() -> String {
    "full".to_string()
}

fn default_cameo_resample() -> String {
    "smart".to_string()
}

fn default_cameo_flip() -> String {
    "none".to_string()
}

fn default_cameo_zoom() -> f64 {
    100.0
}

fn default_cameo_text_bg_darkness() -> f64 {
    38.0
}

fn default_cameo_glass() -> String {
    "another_glass".to_string()
}

fn default_cameo_bevel() -> String {
    "ra2_edges".to_string()
}

fn default_cameo_corner_mask() -> String {
    "shp_blue".to_string()
}

fn default_cameo_none() -> String {
    "none".to_string()
}

fn default_text_line_style() -> String {
    "ra2_grad".to_string()
}

fn default_text_line_color() -> String {
    "#fcfcfc".to_string()
}

fn default_text_line_align() -> String {
    "center".to_string()
}

pub fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let raw = path.to_string_lossy();
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{}", rest));
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn sanitize_ini_value(raw: &str) -> String {
    raw.replace('\r', " ").replace('\n', " ")
}

fn sanitize_single_line_trimmed(raw: &str) -> String {
    sanitize_ini_value(raw).trim().to_string()
}

fn sanitize_section_id(raw: &str) -> Option<String> {
    let clean: String = raw
        .trim()
        .chars()
        .filter(|c| !c.is_control() && *c != '[' && *c != ']')
        .collect();
    let trimmed = clean.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn parse_bool(val: &str, default_val: bool) -> bool {
    match val.trim().to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" | "on" => true,
        "false" | "0" | "no" | "off" => false,
        _ => default_val,
    }
}

pub fn sanitize_language(raw: &str) -> String {
    let norm = raw.trim().to_ascii_lowercase();
    if VALID_LANGUAGES.contains(&norm.as_str()) {
        norm
    } else {
        "en".to_string()
    }
}

pub fn sanitize_default_compression(val: u8) -> u8 {
    match val {
        1 | 3 => val,
        _ => 3,
    }
}

pub fn sanitize_default_compression_td_ra(val: u8) -> u8 {
    match val {
        0 | 80 => val,
        _ => 80,
    }
}

pub fn sanitize_startup_palette(raw: &str) -> String {
    let clean = sanitize_single_line_trimmed(raw);
    if clean.is_empty() {
        "remember".to_string()
    } else {
        clean
    }
}

pub fn sanitize_palette_format(raw: &str) -> String {
    if raw.trim().eq_ignore_ascii_case("jasc8") {
        "jasc8".to_string()
    } else {
        "westwood6".to_string()
    }
}

fn sanitize_folder_path(raw: &str) -> String {
    raw.replace('\\', "/")
        .split('/')
        .map(sanitize_single_line_trimmed)
        .filter(|seg| !seg.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

fn is_valid_hotkey_key(key: &str) -> bool {
    let len = key.len();
    if len == 0 || len > MAX_HOTKEY_KEY_LEN {
        return false;
    }
    key.bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn sanitize_hotkey_value(raw: &str) -> String {
    raw.trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_HOTKEY_VALUE_LEN)
        .collect::<String>()
        .trim()
        .to_string()
}

fn sanitize_hotkeys_map(raw: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    let mut clean = BTreeMap::new();
    for (k, v) in raw {
        let tk = k.trim();
        if !is_valid_hotkey_key(tk) {
            continue;
        }
        clean.insert(tk.to_string(), sanitize_hotkey_value(v));
        if clean.len() >= MAX_HOTKEYS {
            break;
        }
    }
    clean
}

fn format_clean_num(val: f64) -> String {
    if !val.is_finite() {
        return "0".to_string();
    }
    let rounded = (val * 10000.0).round() / 10000.0;
    if rounded == 0.0 {
        return "0".to_string();
    }
    if rounded.fract() == 0.0 && rounded >= (i64::MIN as f64) && rounded <= (i64::MAX as f64) {
        return format!("{}", rounded as i64);
    }
    let s = format!("{:.4}", rounded);
    let trimmed = s.trim_end_matches('0').trim_end_matches('.');
    if trimmed.is_empty() || trimmed == "-0" {
        "0".to_string()
    } else {
        trimmed.to_string()
    }
}

fn parse_rgb_triplet(raw: &str) -> Option<[u8; 3]> {
    let mut parts = raw.trim().split(',');
    let r = parts.next()?.trim().parse::<i32>().ok()?;
    let g = parts.next()?.trim().parse::<i32>().ok()?;
    let b = parts.next()?.trim().parse::<i32>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some([
        r.clamp(0, 255) as u8,
        g.clamp(0, 255) as u8,
        b.clamp(0, 255) as u8,
    ])
}

fn normalize_palette_256(colors: &[[u8; 3]]) -> Vec<[u8; 3]> {
    let mut out = vec![[0u8; 3]; 256];
    for (dst, src) in out.iter_mut().zip(colors.iter().take(256)) {
        *dst = *src;
    }
    out
}

fn sanitize_cameo_game_type(raw: &str) -> String {
    if raw.trim().eq_ignore_ascii_case("ts") {
        "ts".to_string()
    } else {
        "ra2".to_string()
    }
}

fn sanitize_cameo_palette_mode(raw: &str) -> String {
    let norm = raw.trim().to_ascii_lowercase();
    match norm.as_str() {
        "full" | "ra2" | "ts" | "custom" => norm,
        _ => "full".to_string(),
    }
}

fn sanitize_cameo_flip(raw: &str) -> String {
    let norm = raw.trim().to_ascii_lowercase();
    match norm.as_str() {
        "none" | "h" | "v" => norm,
        _ => "none".to_string(),
    }
}

fn sanitize_cameo_align(raw: &str) -> String {
    let norm = raw.trim().to_ascii_lowercase();
    match norm.as_str() {
        "left" | "center" | "right" => norm,
        _ => "center".to_string(),
    }
}

fn sanitize_f64_clamped(val: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if val.is_finite() {
        val.clamp(min, max)
    } else {
        fallback
    }
}

fn sanitize_f64_finite(val: f64, fallback: f64) -> f64 {
    if val.is_finite() {
        val
    } else {
        fallback
    }
}

fn is_valid_element_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 64
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

// ---------------------------------------------------------------------------
// Main INI data structures (Advanced-SHP-Editor.ini)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralConfig {
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_compression")]
    pub default_compression: u8,
    #[serde(default = "default_compression_td_ra")]
    pub default_compression_td_ra: u8,
    #[serde(default = "default_startup_palette")]
    pub startup_palette: String,
    #[serde(default)]
    pub show_grid: bool,
    #[serde(default = "default_true", rename = "showCnCReloaded")]
    pub show_cncreloaded: bool,
    #[serde(default = "default_true")]
    pub show_splash: bool,
    #[serde(default)]
    pub last_native_directory: String,
}

impl Default for GeneralConfig {
    fn default() -> Self {
        Self {
            language: default_language(),
            default_compression: default_compression(),
            default_compression_td_ra: default_compression_td_ra(),
            startup_palette: default_startup_palette(),
            show_grid: false,
            show_cncreloaded: true,
            show_splash: true,
            last_native_directory: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatesConfig {
    #[serde(default = "default_true")]
    pub check_on_startup: bool,
    #[serde(default)]
    pub skipped_version: String,
    #[serde(default)]
    pub last_check_ts: u64,
}

impl Default for UpdatesConfig {
    fn default() -> Self {
        Self {
            check_on_startup: true,
            skipped_version: String::new(),
            last_check_ts: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteLastUsedEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub path: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomPaletteEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub path: String,
    #[serde(default = "default_palette_format")]
    pub format: String,
    #[serde(default)]
    pub colors: Vec<[u8; 3]>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteLibraryConfig {
    #[serde(default)]
    pub pinned: Vec<String>,
    #[serde(default)]
    pub last_used: Vec<PaletteLastUsedEntry>,
    #[serde(default)]
    pub usage_count: BTreeMap<String, u32>,
    #[serde(default)]
    pub custom_folders: Vec<String>,
    #[serde(default)]
    pub custom_palettes: Vec<CustomPaletteEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub config_path: String,
    #[serde(default = "default_true")]
    pub is_portable: bool,
    #[serde(default)]
    pub general: GeneralConfig,
    #[serde(default)]
    pub window: Option<WindowGeometry>,
    #[serde(default)]
    pub updates: UpdatesConfig,
    #[serde(default)]
    pub hotkeys: BTreeMap<String, String>,
    #[serde(default)]
    pub palette_library: PaletteLibraryConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            config_path: String::new(),
            is_portable: true,
            general: GeneralConfig::default(),
            window: None,
            updates: UpdatesConfig::default(),
            hotkeys: BTreeMap::new(),
            palette_library: PaletteLibraryConfig::default(),
        }
    }
}

// ---------------------------------------------------------------------------
// Cameo Generator companion INI data structures
// (Advanced-SHP-Editor.CameoGeneratorData.ini)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameoTextLine {
    pub id: u32,
    #[serde(default)]
    pub text: String,
    #[serde(default = "default_text_line_style")]
    pub style: String,
    #[serde(default = "default_text_line_color")]
    pub custom_color: String,
    #[serde(default = "default_text_line_align")]
    pub align: String,
    #[serde(default)]
    pub removable: bool,
    #[serde(default)]
    pub offset_x: f64,
    #[serde(default)]
    pub offset_y: f64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameoElementOffset {
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameoSourceImage {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub data_url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameoConfig {
    #[serde(default = "default_cameo_game_type")]
    pub game_type: String,
    #[serde(default = "default_cameo_preview_zoom")]
    pub preview_zoom_pct: f64,
    #[serde(default)]
    pub show_grid: bool,
    #[serde(default = "default_cameo_palette_mode")]
    pub palette_mode: String,
    #[serde(default)]
    pub custom_palette_name: String,
    #[serde(default = "default_cameo_resample")]
    pub resample: String,
    #[serde(default = "default_cameo_flip")]
    pub flip: String,
    #[serde(default)]
    pub pan_x: f64,
    #[serde(default)]
    pub pan_y: f64,
    #[serde(default = "default_cameo_zoom")]
    pub zoom_pct: f64,
    #[serde(default)]
    pub brightness: f64,
    #[serde(default)]
    pub contrast: f64,
    #[serde(default = "default_cameo_text_bg_darkness")]
    pub text_bg_darkness: f64,
    #[serde(default = "default_true")]
    pub text_shadow: bool,
    #[serde(default = "default_cameo_glass")]
    pub glass: String,
    #[serde(default = "default_cameo_bevel")]
    pub bevel: String,
    #[serde(default = "default_cameo_corner_mask")]
    pub corner_mask: String,
    #[serde(default = "default_cameo_none")]
    pub veteran: String,
    #[serde(default = "default_cameo_none")]
    pub fake_banner: String,
    #[serde(default = "default_true")]
    pub dark_corners: bool,
    #[serde(default)]
    pub badge_upgrade: bool,
    #[serde(default)]
    pub badge_amphibious: bool,
    #[serde(default)]
    pub badge_jumpjet: bool,
    #[serde(default)]
    pub element_order: Vec<String>,
    #[serde(default)]
    pub text_lines: Vec<CameoTextLine>,
    #[serde(default)]
    pub element_offsets: BTreeMap<String, CameoElementOffset>,
    #[serde(default)]
    pub hidden_elements: BTreeMap<String, bool>,
    #[serde(default)]
    pub custom_palette: Option<Vec<[u8; 3]>>,
    #[serde(default)]
    pub source_image: Option<CameoSourceImage>,
}

impl Default for CameoConfig {
    fn default() -> Self {
        Self {
            game_type: default_cameo_game_type(),
            preview_zoom_pct: default_cameo_preview_zoom(),
            show_grid: false,
            palette_mode: default_cameo_palette_mode(),
            custom_palette_name: String::new(),
            resample: default_cameo_resample(),
            flip: default_cameo_flip(),
            pan_x: 0.0,
            pan_y: 0.0,
            zoom_pct: default_cameo_zoom(),
            brightness: 0.0,
            contrast: 0.0,
            text_bg_darkness: default_cameo_text_bg_darkness(),
            text_shadow: true,
            glass: default_cameo_glass(),
            bevel: default_cameo_bevel(),
            corner_mask: default_cameo_corner_mask(),
            veteran: default_cameo_none(),
            fake_banner: default_cameo_none(),
            dark_corners: true,
            badge_upgrade: false,
            badge_amphibious: false,
            badge_jumpjet: false,
            element_order: Vec::new(),
            text_lines: Vec::new(),
            element_offsets: BTreeMap::new(),
            hidden_elements: BTreeMap::new(),
            custom_palette: None,
            source_image: None,
        }
    }
}

// ---------------------------------------------------------------------------
// Window geometry clamping against monitor work area
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

pub fn rect_intersection_area(
    ax: i32,
    ay: i32,
    aw: u32,
    ah: u32,
    bx: i32,
    by: i32,
    bw: u32,
    bh: u32,
) -> i64 {
    let x1 = (ax as i64).max(bx as i64);
    let y1 = (ay as i64).max(by as i64);
    let x2 = (ax as i64 + aw as i64).min(bx as i64 + bw as i64);
    let y2 = (ay as i64 + ah as i64).min(by as i64 + bh as i64);
    (x2 - x1).max(0) * (y2 - y1).max(0)
}

pub fn compute_clamped_window_geometry(
    saved: Option<&WindowGeometry>,
    monitors: &[MonitorRect],
    primary: Option<MonitorRect>,
) -> Option<(WindowGeometry, u32, u32)> {
    let chosen = if let Some(sw) = saved {
        monitors
            .iter()
            .copied()
            .filter_map(|m| {
                let area = rect_intersection_area(
                    sw.x, sw.y, sw.width, sw.height, m.x, m.y, m.width, m.height,
                );
                if area > 0 {
                    Some((area, m))
                } else {
                    None
                }
            })
            .max_by_key(|(area, _)| *area)
            .map(|(_, m)| m)
            .or(primary)
            .or_else(|| monitors.first().copied())?
    } else {
        primary.or_else(|| monitors.first().copied())?
    };

    if chosen.width == 0 || chosen.height == 0 {
        return None;
    }

    let scale = if chosen.scale_factor.is_finite() {
        chosen.scale_factor.max(0.5)
    } else {
        1.0
    };
    let chrome_w = (CHROME_WIDTH_LOGICAL * scale).round() as u32;
    let chrome_h = (CHROME_HEIGHT_LOGICAL * scale).round() as u32;

    let max_inner_w = chosen
        .width
        .saturating_sub(chrome_w)
        .max(320)
        .min(chosen.width)
        .max(1);
    let max_inner_h = chosen
        .height
        .saturating_sub(chrome_h)
        .max(240)
        .min(chosen.height)
        .max(1);

    let min_phys_w = ((MIN_LOGICAL_WIDTH * scale).round() as u32)
        .min(max_inner_w)
        .max(1);
    let min_phys_h = ((MIN_LOGICAL_HEIGHT * scale).round() as u32)
        .min(max_inner_h)
        .max(1);

    if let Some(sw) = saved {
        let w = sw.width.clamp(min_phys_w, max_inner_w);
        let h = sw.height.clamp(min_phys_h, max_inner_h);
        let outer_w = w.saturating_add(chrome_w).min(chosen.width);
        let outer_h = h.saturating_add(chrome_h).min(chosen.height);
        let max_x = chosen.x + (chosen.width.saturating_sub(outer_w) as i32);
        let max_y = chosen.y + (chosen.height.saturating_sub(outer_h) as i32);
        let x = sw.x.clamp(chosen.x, max_x.max(chosen.x));
        let y = sw.y.clamp(chosen.y, max_y.max(chosen.y));
        Some((
            WindowGeometry {
                x,
                y,
                width: w,
                height: h,
                maximized: sw.maximized,
            },
            min_phys_w,
            min_phys_h,
        ))
    } else {
        let desired_w = (DEFAULT_LOGICAL_WIDTH * scale).round() as u32;
        let desired_h = (DEFAULT_LOGICAL_HEIGHT * scale).round() as u32;
        let w = desired_w.min(max_inner_w).max(min_phys_w);
        let h = desired_h.min(max_inner_h).max(min_phys_h);
        let outer_w = w.saturating_add(chrome_w).min(chosen.width);
        let outer_h = h.saturating_add(chrome_h).min(chosen.height);
        let x = chosen.x + ((chosen.width.saturating_sub(outer_w)) / 2) as i32;
        let y = chosen.y + ((chosen.height.saturating_sub(outer_h)) / 2) as i32;
        Some((
            WindowGeometry {
                x,
                y,
                width: w,
                height: h,
                maximized: false,
            },
            min_phys_w,
            min_phys_h,
        ))
    }
}

// ---------------------------------------------------------------------------
// Portable-first path resolution & companion Cameo INI path
// ---------------------------------------------------------------------------

fn dir_is_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".ase-write-test.{}", std::process::id()));
    match OpenOptions::new().create(true).write(true).open(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn file_is_writable(path: &Path) -> bool {
    OpenOptions::new().append(true).open(path).is_ok()
}

fn fallback_config_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            if !appdata.trim().is_empty() {
                return PathBuf::from(appdata)
                    .join("FS-21")
                    .join("Advanced-SHP-Editor")
                    .join(MAIN_INI_FILE_NAME);
            }
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            if !profile.trim().is_empty() {
                return PathBuf::from(profile)
                    .join("AppData")
                    .join("Roaming")
                    .join("FS-21")
                    .join("Advanced-SHP-Editor")
                    .join(MAIN_INI_FILE_NAME);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
            if !xdg.trim().is_empty() {
                return PathBuf::from(xdg)
                    .join("FS-21")
                    .join("Advanced-SHP-Editor")
                    .join(MAIN_INI_FILE_NAME);
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            if !home.trim().is_empty() {
                return PathBuf::from(home)
                    .join(".config")
                    .join("FS-21")
                    .join("Advanced-SHP-Editor")
                    .join(MAIN_INI_FILE_NAME);
            }
        }
    }

    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join(MAIN_INI_FILE_NAME)
}

/// Resolves the authoritative main INI path and portable flag.
/// Portable default: `<exe_dir>/Advanced-SHP-Editor.ini` whenever writable.
/// Fallback: `%APPDATA%\FS-21\Advanced-SHP-Editor\Advanced-SHP-Editor.ini` (Windows)
/// or `$XDG_CONFIG_HOME/FS-21/Advanced-SHP-Editor/Advanced-SHP-Editor.ini` (Linux/macOS).
pub fn resolve_config_location() -> (PathBuf, bool) {
    if let Ok(exe_path) = std::env::current_exe() {
        let clean_exe = strip_verbatim_prefix(&exe_path);
        if let Some(exe_dir) = clean_exe.parent() {
            let portable_ini = exe_dir.join(MAIN_INI_FILE_NAME);
            if portable_ini.exists() {
                if file_is_writable(&portable_ini) {
                    return (portable_ini, true);
                }
            } else if dir_is_writable(exe_dir) {
                return (portable_ini, true);
            }
        }
    }

    let fb = strip_verbatim_prefix(&fallback_config_path());
    (fb, false)
}

/// Derives the companion Cameo Generator INI path in the exact same directory as `main_ini_path`.
pub fn cameo_config_path_for(main_ini_path: &Path) -> PathBuf {
    let dir = main_ini_path.parent().unwrap_or_else(|| Path::new("."));
    let stem = main_ini_path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Advanced-SHP-Editor");
    dir.join(format!("{}{}", stem, CAMEO_INI_SUFFIX))
}

// ---------------------------------------------------------------------------
// Shared INI section scanner & atomic file writer
// ---------------------------------------------------------------------------

fn scan_ini_sections(text: &str) -> BTreeMap<String, Vec<(String, String)>> {
    let mut sections: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    let mut current_section = String::new();

    for (line_idx, raw_line) in text.lines().enumerate() {
        let line_no_bom = if line_idx == 0 {
            raw_line.trim_start_matches('\u{feff}')
        } else {
            raw_line
        };
        let trimmed = line_no_bom.trim();
        if trimmed.is_empty() || trimmed.starts_with(';') || trimmed.starts_with('#') {
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') && trimmed.len() >= 2 {
            current_section = trimmed[1..trimmed.len() - 1].trim().to_string();
            sections.entry(current_section.clone()).or_default();
            continue;
        }
        if let Some((k, v)) = line_no_bom.split_once('=') {
            sections
                .entry(current_section.clone())
                .or_default()
                .push((k.trim().to_string(), v.to_string()));
        }
    }

    sections
}

fn write_text_atomic(path: &Path, text: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create config directory: {}", e))?;
        }
    }

    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(MAIN_INI_FILE_NAME);
    let seq = TMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = dir.join(format!("{}.tmp.{}.{}", file_name, std::process::id(), seq));

    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp INI file: {}", e))?;
        f.write_all(text.as_bytes())
            .map_err(|e| format!("Failed to write temp INI file: {}", e))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp INI file: {}", e))?;
    }

    if fs::rename(&tmp_path, path).is_err() {
        let mut last_err = None;
        for attempt in 0..3u8 {
            if attempt > 0 {
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
            if path.exists() {
                let _ = fs::remove_file(path);
            }
            match fs::rename(&tmp_path, path) {
                Ok(()) => {
                    last_err = None;
                    break;
                }
                Err(e) => last_err = Some(e),
            }
        }
        if let Some(e) = last_err {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Failed to commit INI file '{}': {}", path.display(), e));
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Sanitization & Serialization: Main INI (Advanced-SHP-Editor.ini)
// ---------------------------------------------------------------------------

fn sanitize_palette_library(lib: &PaletteLibraryConfig) -> PaletteLibraryConfig {
    let mut pinned = Vec::new();
    let mut seen_pinned = HashSet::new();
    for id in &lib.pinned {
        let clean = sanitize_single_line_trimmed(id).replace(',', "");
        if !clean.is_empty() && seen_pinned.insert(clean.clone()) {
            pinned.push(clean);
        }
    }

    let mut last_used = Vec::new();
    let mut seen_last = HashSet::new();
    for entry in lib.last_used.iter().take(MAX_PALETTE_LAST_USED) {
        let id = sanitize_single_line_trimmed(&entry.id);
        if id.is_empty() || !seen_last.insert(id.clone()) {
            continue;
        }
        let name = sanitize_single_line_trimmed(&entry.name);
        let path: Vec<String> = entry
            .path
            .iter()
            .map(|s| sanitize_single_line_trimmed(s))
            .filter(|s| !s.is_empty())
            .collect();
        last_used.push(PaletteLastUsedEntry { id, name, path });
    }

    let mut usage_count = BTreeMap::new();
    for (id, &count) in &lib.usage_count {
        let clean = sanitize_single_line_trimmed(id);
        if !clean.is_empty() && count > 0 {
            usage_count.insert(clean, count);
        }
    }

    let mut custom_folders = Vec::new();
    let mut seen_folders = HashSet::new();
    for folder in &lib.custom_folders {
        let clean = sanitize_folder_path(folder);
        if !clean.is_empty() && seen_folders.insert(clean.clone()) {
            custom_folders.push(clean);
        }
    }

    let mut custom_palettes = Vec::new();
    let mut seen_pals = HashSet::new();
    for pal in &lib.custom_palettes {
        let Some(id) = sanitize_section_id(&pal.id) else {
            continue;
        };
        if !seen_pals.insert(id.clone()) {
            continue;
        }
        let name = sanitize_single_line_trimmed(&pal.name);
        let path = sanitize_folder_path(&pal.path);
        let format = sanitize_palette_format(&pal.format);
        let colors = normalize_palette_256(&pal.colors);
        custom_palettes.push(CustomPaletteEntry {
            id,
            name: if name.is_empty() {
                "Custom Palette".to_string()
            } else {
                name
            },
            path,
            format,
            colors,
        });
    }

    PaletteLibraryConfig {
        pinned,
        last_used,
        usage_count,
        custom_folders,
        custom_palettes,
    }
}

fn sanitize_app_config(cfg: &mut AppConfig) {
    cfg.general.language = sanitize_language(&cfg.general.language);
    cfg.general.default_compression =
        sanitize_default_compression(cfg.general.default_compression);
    cfg.general.default_compression_td_ra =
        sanitize_default_compression_td_ra(cfg.general.default_compression_td_ra);
    cfg.general.startup_palette = sanitize_startup_palette(&cfg.general.startup_palette);
    cfg.general.last_native_directory =
        sanitize_single_line_trimmed(&cfg.general.last_native_directory);

    if let Some(ref win) = cfg.window {
        if win.width == 0 || win.height == 0 {
            cfg.window = None;
        }
    }

    cfg.updates.skipped_version = sanitize_single_line_trimmed(&cfg.updates.skipped_version)
        .chars()
        .take(MAX_SKIPPED_VERSION_LEN)
        .collect();

    cfg.hotkeys = sanitize_hotkeys_map(&cfg.hotkeys);
    cfg.palette_library = sanitize_palette_library(&cfg.palette_library);
}

pub fn serialize_main_ini(config: &AppConfig) -> String {
    let mut clean = config.clone();
    sanitize_app_config(&mut clean);

    let mut out = String::with_capacity(2048);
    out.push_str("; Advanced SHP Editor Configuration (FS-21)\n");
    out.push_str("; UTF-8 INI format — safe to edit manually while closed.\n\n");

    out.push_str("[General]\n");
    out.push_str(&format!("Language={}\n", clean.general.language));
    out.push_str(&format!(
        "DefaultCompression={}\n",
        clean.general.default_compression
    ));
    out.push_str(&format!(
        "DefaultCompressionTdRa={}\n",
        clean.general.default_compression_td_ra
    ));
    out.push_str(&format!("StartupPalette={}\n", clean.general.startup_palette));
    out.push_str(&format!("ShowGrid={}\n", clean.general.show_grid));
    out.push_str(&format!(
        "ShowCnCReloaded={}\n",
        clean.general.show_cncreloaded
    ));
    out.push_str(&format!("ShowSplash={}\n", clean.general.show_splash));
    out.push_str(&format!(
        "LastNativeDirectory={}\n",
        clean.general.last_native_directory
    ));

    if let Some(ref win) = clean.window {
        out.push_str("\n[Window]\n");
        out.push_str(&format!("X={}\n", win.x));
        out.push_str(&format!("Y={}\n", win.y));
        out.push_str(&format!("Width={}\n", win.width));
        out.push_str(&format!("Height={}\n", win.height));
        out.push_str(&format!("Maximized={}\n", win.maximized));
    }

    out.push_str("\n[Updates]\n");
    out.push_str(&format!(
        "CheckOnStartup={}\n",
        clean.updates.check_on_startup
    ));
    out.push_str(&format!("SkippedVersion={}\n", clean.updates.skipped_version));
    out.push_str(&format!("LastCheckTs={}\n", clean.updates.last_check_ts));

    if !clean.hotkeys.is_empty() {
        out.push_str("\n[Hotkeys]\n");
        for (action_id, combo) in &clean.hotkeys {
            out.push_str(&format!("{}={}\n", action_id, combo));
        }
    }

    if !clean.palette_library.pinned.is_empty() {
        out.push_str("\n[PaletteLibrary]\n");
        out.push_str(&format!(
            "Pinned={}\n",
            clean.palette_library.pinned.join(",")
        ));
    }

    for (idx, entry) in clean.palette_library.last_used.iter().enumerate() {
        out.push_str(&format!("\n[PaletteLastUsed.{}]\n", idx));
        out.push_str(&format!("Id={}\n", entry.id));
        out.push_str(&format!("Name={}\n", entry.name));
        out.push_str(&format!("Path={}\n", entry.path.join("/")));
    }

    if !clean.palette_library.usage_count.is_empty() {
        out.push_str("\n[PaletteUsage]\n");
        for (pal_id, count) in &clean.palette_library.usage_count {
            out.push_str(&format!("{}={}\n", pal_id, count));
        }
    }

    if !clean.palette_library.custom_folders.is_empty() {
        out.push_str("\n[CustomPaletteFolders]\n");
        for (idx, folder) in clean.palette_library.custom_folders.iter().enumerate() {
            out.push_str(&format!("{}={}\n", idx, folder));
        }
    }

    if !clean.palette_library.custom_palettes.is_empty() {
        out.push_str("\n[CustomPalettes]\n");
        for (idx, pal) in clean.palette_library.custom_palettes.iter().enumerate() {
            out.push_str(&format!("{}={}\n", idx, pal.id));
        }
        for pal in &clean.palette_library.custom_palettes {
            out.push_str(&format!("\n[CustomPalette.{}]\n", pal.id));
            out.push_str(&format!("Name={}\n", pal.name));
            out.push_str(&format!("Path={}\n", pal.path));
            out.push_str(&format!("Format={}\n", pal.format));
            for (c_idx, [r, g, b]) in pal.colors.iter().take(256).enumerate() {
                out.push_str(&format!("{}={},{},{}\n", c_idx, r, g, b));
            }
        }
    }

    out
}

pub fn parse_main_ini(text: &str, config_path: String, is_portable: bool) -> AppConfig {
    let mut cfg = AppConfig {
        config_path,
        is_portable,
        ..AppConfig::default()
    };

    let sections = scan_ini_sections(text);

    if let Some(entries) = sections.get("General") {
        for (k, raw_v) in entries {
            let v = raw_v.trim();
            match k.as_str() {
                "Language" => cfg.general.language = sanitize_language(v),
                "DefaultCompression" => {
                    if let Ok(n) = v.parse::<u8>() {
                        cfg.general.default_compression = sanitize_default_compression(n);
                    }
                }
                "DefaultCompressionTdRa" => {
                    if let Ok(n) = v.parse::<u8>() {
                        cfg.general.default_compression_td_ra =
                            sanitize_default_compression_td_ra(n);
                    }
                }
                "StartupPalette" => cfg.general.startup_palette = sanitize_startup_palette(v),
                "ShowGrid" => cfg.general.show_grid = parse_bool(v, false),
                "ShowCnCReloaded" => cfg.general.show_cncreloaded = parse_bool(v, true),
                "ShowSplash" => cfg.general.show_splash = parse_bool(v, true),
                "LastNativeDirectory" => {
                    cfg.general.last_native_directory = sanitize_single_line_trimmed(v);
                }
                _ => {}
            }
        }
    }

    if let Some(entries) = sections.get("Window") {
        let mut x = None;
        let mut y = None;
        let mut width = None;
        let mut height = None;
        let mut maximized = false;
        for (k, raw_v) in entries {
            let v = raw_v.trim();
            match k.as_str() {
                "X" => x = v.parse::<i32>().ok(),
                "Y" => y = v.parse::<i32>().ok(),
                "Width" => width = v.parse::<u32>().ok(),
                "Height" => height = v.parse::<u32>().ok(),
                "Maximized" => maximized = parse_bool(v, false),
                _ => {}
            }
        }
        if let (Some(xv), Some(yv), Some(wv), Some(hv)) = (x, y, width, height) {
            if wv > 0 && hv > 0 {
                cfg.window = Some(WindowGeometry {
                    x: xv,
                    y: yv,
                    width: wv,
                    height: hv,
                    maximized,
                });
            }
        }
    }

    if let Some(entries) = sections.get("Updates") {
        for (k, raw_v) in entries {
            let v = raw_v.trim();
            match k.as_str() {
                "CheckOnStartup" => cfg.updates.check_on_startup = parse_bool(v, true),
                "SkippedVersion" => {
                    cfg.updates.skipped_version = sanitize_single_line_trimmed(v)
                        .chars()
                        .take(MAX_SKIPPED_VERSION_LEN)
                        .collect();
                }
                "LastCheckTs" => {
                    if let Ok(ts) = v.parse::<u64>() {
                        cfg.updates.last_check_ts = ts;
                    }
                }
                _ => {}
            }
        }
    }

    if let Some(entries) = sections.get("Hotkeys") {
        for (k, raw_v) in entries {
            let tk = k.trim();
            if !is_valid_hotkey_key(tk) {
                continue;
            }
            if cfg.hotkeys.len() >= MAX_HOTKEYS && !cfg.hotkeys.contains_key(tk) {
                break;
            }
            cfg.hotkeys
                .insert(tk.to_string(), sanitize_hotkey_value(raw_v));
        }
    }

    if let Some(entries) = sections.get("PaletteLibrary") {
        for (k, raw_v) in entries {
            if k == "Pinned" {
                let mut seen = HashSet::new();
                cfg.palette_library.pinned.clear();
                for item in raw_v.split(',') {
                    let clean = sanitize_single_line_trimmed(item);
                    if !clean.is_empty() && seen.insert(clean.clone()) {
                        cfg.palette_library.pinned.push(clean);
                    }
                }
            }
        }
    }

    if let Some(entries) = sections.get("PaletteUsage") {
        for (k, raw_v) in entries {
            let id = sanitize_single_line_trimmed(k);
            if id.is_empty() {
                continue;
            }
            if let Ok(count) = raw_v.trim().parse::<u32>() {
                if count > 0 {
                    cfg.palette_library.usage_count.insert(id, count);
                }
            }
        }
    }

    if let Some(entries) = sections.get("CustomPaletteFolders") {
        let mut indexed: Vec<(usize, String)> = Vec::new();
        for (k, raw_v) in entries {
            if let Ok(idx) = k.trim().parse::<usize>() {
                let path = sanitize_folder_path(raw_v);
                if !path.is_empty() {
                    indexed.push((idx, path));
                }
            }
        }
        indexed.sort_by_key(|(idx, _)| *idx);
        let mut seen = HashSet::new();
        for (_, path) in indexed {
            if seen.insert(path.clone()) {
                cfg.palette_library.custom_folders.push(path);
            }
        }
    }

    let mut ordered_pal_ids: Vec<String> = Vec::new();
    if let Some(entries) = sections.get("CustomPalettes") {
        let mut indexed: Vec<(usize, String)> = Vec::new();
        for (k, raw_v) in entries {
            if let Ok(idx) = k.trim().parse::<usize>() {
                if let Some(id) = sanitize_section_id(raw_v) {
                    indexed.push((idx, id));
                }
            }
        }
        indexed.sort_by_key(|(idx, _)| *idx);
        let mut seen = HashSet::new();
        for (_, id) in indexed {
            if seen.insert(id.clone()) {
                ordered_pal_ids.push(id);
            }
        }
    }

    let mut last_used_indexed: Vec<(usize, PaletteLastUsedEntry)> = Vec::new();
    let mut custom_pal_map: BTreeMap<String, CustomPaletteEntry> = BTreeMap::new();

    for (sec_name, entries) in &sections {
        if let Some(idx_str) = sec_name.strip_prefix("PaletteLastUsed.") {
            if let Ok(idx) = idx_str.parse::<usize>() {
                let mut id = String::new();
                let mut name = String::new();
                let mut path = Vec::new();
                for (k, raw_v) in entries {
                    let v = raw_v.trim();
                    match k.as_str() {
                        "Id" => id = sanitize_single_line_trimmed(v),
                        "Name" => name = sanitize_single_line_trimmed(v),
                        "Path" => {
                            path = v
                                .split('/')
                                .map(sanitize_single_line_trimmed)
                                .filter(|s| !s.is_empty())
                                .collect();
                        }
                        _ => {}
                    }
                }
                if !id.is_empty() {
                    if name.is_empty() {
                        name = id.clone();
                    }
                    last_used_indexed.push((idx, PaletteLastUsedEntry { id, name, path }));
                }
            }
        } else if let Some(raw_id) = sec_name.strip_prefix("CustomPalette.") {
            if let Some(pal_id) = sanitize_section_id(raw_id) {
                let mut name = String::new();
                let mut path = String::new();
                let mut format = default_palette_format();
                let mut colors = vec![[0u8; 3]; 256];
                for (k, raw_v) in entries {
                    let v = raw_v.trim();
                    match k.as_str() {
                        "Name" => name = sanitize_single_line_trimmed(v),
                        "Path" => path = sanitize_folder_path(v),
                        "Format" => format = sanitize_palette_format(v),
                        other => {
                            if let Ok(c_idx) = other.parse::<usize>() {
                                if c_idx < 256 {
                                    if let Some(rgb) = parse_rgb_triplet(v) {
                                        colors[c_idx] = rgb;
                                    }
                                }
                            }
                        }
                    }
                }
                if name.is_empty() {
                    name = pal_id.clone();
                }
                custom_pal_map.insert(
                    pal_id.clone(),
                    CustomPaletteEntry {
                        id: pal_id,
                        name,
                        path,
                        format,
                        colors,
                    },
                );
            }
        }
    }

    last_used_indexed.sort_by_key(|(idx, _)| *idx);
    let mut seen_last = HashSet::new();
    for (_, entry) in last_used_indexed {
        if seen_last.insert(entry.id.clone()) {
            cfg.palette_library.last_used.push(entry);
            if cfg.palette_library.last_used.len() >= MAX_PALETTE_LAST_USED {
                break;
            }
        }
    }

    for id in ordered_pal_ids {
        if let Some(entry) = custom_pal_map.remove(&id) {
            cfg.palette_library.custom_palettes.push(entry);
        }
    }
    for (_, entry) in custom_pal_map {
        cfg.palette_library.custom_palettes.push(entry);
    }

    cfg
}

// ---------------------------------------------------------------------------
// Sanitization & Serialization: Cameo Generator INI
// (Advanced-SHP-Editor.CameoGeneratorData.ini)
// ---------------------------------------------------------------------------

fn sanitize_cameo_config(cfg: &mut CameoConfig) {
    cfg.game_type = sanitize_cameo_game_type(&cfg.game_type);
    cfg.preview_zoom_pct = sanitize_f64_clamped(cfg.preview_zoom_pct, 50.0, 2000.0, 100.0);
    cfg.palette_mode = sanitize_cameo_palette_mode(&cfg.palette_mode);
    cfg.custom_palette_name = sanitize_single_line_trimmed(&cfg.custom_palette_name);
    let resample = sanitize_single_line_trimmed(&cfg.resample);
    cfg.resample = if resample.is_empty() {
        default_cameo_resample()
    } else {
        resample
    };
    cfg.flip = sanitize_cameo_flip(&cfg.flip);
    cfg.pan_x = sanitize_f64_finite(cfg.pan_x, 0.0);
    cfg.pan_y = sanitize_f64_finite(cfg.pan_y, 0.0);
    cfg.zoom_pct = sanitize_f64_clamped(cfg.zoom_pct, 1.0, 800.0, 100.0);
    cfg.brightness = sanitize_f64_clamped(cfg.brightness, -100.0, 100.0, 0.0);
    cfg.contrast = sanitize_f64_clamped(cfg.contrast, -100.0, 100.0, 0.0);
    cfg.text_bg_darkness = sanitize_f64_clamped(cfg.text_bg_darkness, 0.0, 100.0, 38.0);

    let glass = sanitize_single_line_trimmed(&cfg.glass);
    cfg.glass = if glass.is_empty() {
        default_cameo_glass()
    } else {
        glass
    };
    let bevel = sanitize_single_line_trimmed(&cfg.bevel);
    cfg.bevel = if bevel.is_empty() {
        default_cameo_bevel()
    } else {
        bevel
    };
    let corner_mask = sanitize_single_line_trimmed(&cfg.corner_mask);
    cfg.corner_mask = if corner_mask.is_empty() {
        default_cameo_corner_mask()
    } else {
        corner_mask
    };
    let veteran = sanitize_single_line_trimmed(&cfg.veteran);
    cfg.veteran = if veteran.is_empty() {
        default_cameo_none()
    } else {
        veteran
    };
    let fake_banner = sanitize_single_line_trimmed(&cfg.fake_banner);
    cfg.fake_banner = if fake_banner.is_empty() {
        default_cameo_none()
    } else {
        fake_banner
    };

    let mut clean_order = Vec::new();
    let mut seen_order = HashSet::new();
    for item in &cfg.element_order {
        let k = sanitize_single_line_trimmed(item);
        if is_valid_element_key(&k) && seen_order.insert(k.clone()) {
            clean_order.push(k);
        }
    }
    cfg.element_order = clean_order;

    for (idx, line) in cfg.text_lines.iter_mut().enumerate() {
        if line.id == 0 {
            line.id = (idx + 1) as u32;
        }
        line.text = sanitize_ini_value(&line.text);
        let style = sanitize_single_line_trimmed(&line.style);
        line.style = if style.is_empty() {
            default_text_line_style()
        } else {
            style
        };
        let color = sanitize_single_line_trimmed(&line.custom_color);
        line.custom_color = if color.is_empty() {
            default_text_line_color()
        } else {
            color
        };
        line.align = sanitize_cameo_align(&line.align);
        line.offset_x = sanitize_f64_finite(line.offset_x, 0.0);
        line.offset_y = sanitize_f64_finite(line.offset_y, 0.0);
    }

    let mut clean_offsets = BTreeMap::new();
    for (k, v) in &cfg.element_offsets {
        let tk = k.trim();
        if is_valid_element_key(tk) {
            clean_offsets.insert(
                tk.to_string(),
                CameoElementOffset {
                    x: sanitize_f64_finite(v.x, 0.0),
                    y: sanitize_f64_finite(v.y, 0.0),
                },
            );
        }
    }
    cfg.element_offsets = clean_offsets;

    let mut clean_hidden = BTreeMap::new();
    for (k, &hidden) in &cfg.hidden_elements {
        let tk = k.trim();
        if hidden && is_valid_element_key(tk) {
            clean_hidden.insert(tk.to_string(), true);
        }
    }
    cfg.hidden_elements = clean_hidden;

    cfg.custom_palette = cfg
        .custom_palette
        .as_ref()
        .filter(|pal| pal.len() == 256)
        .map(|pal| normalize_palette_256(pal));

    cfg.source_image = cfg.source_image.as_ref().and_then(|img| {
        let data_url = sanitize_ini_value(&img.data_url).trim().to_string();
        if data_url.is_empty() {
            None
        } else {
            Some(CameoSourceImage {
                label: sanitize_single_line_trimmed(&img.label),
                data_url,
            })
        }
    });
}

pub fn serialize_cameo_ini(config: &CameoConfig) -> String {
    let mut clean = config.clone();
    sanitize_cameo_config(&mut clean);

    let mut out = String::with_capacity(2048);
    out.push_str("; Advanced SHP Editor — Cameo Generator State (FS-21)\n");
    out.push_str("; Created lazily on Cameo Generator usage; deleted on reset.\n\n");

    out.push_str("[CameoGenerator]\n");
    out.push_str(&format!("GameType={}\n", clean.game_type));
    out.push_str(&format!(
        "PreviewZoomPct={}\n",
        format_clean_num(clean.preview_zoom_pct)
    ));
    out.push_str(&format!("ShowGrid={}\n", clean.show_grid));
    out.push_str(&format!("PaletteMode={}\n", clean.palette_mode));
    out.push_str(&format!("CustomPaletteName={}\n", clean.custom_palette_name));
    out.push_str(&format!("Resample={}\n", clean.resample));
    out.push_str(&format!("Flip={}\n", clean.flip));
    out.push_str(&format!("PanX={}\n", format_clean_num(clean.pan_x)));
    out.push_str(&format!("PanY={}\n", format_clean_num(clean.pan_y)));
    out.push_str(&format!("ZoomPct={}\n", format_clean_num(clean.zoom_pct)));
    out.push_str(&format!(
        "Brightness={}\n",
        format_clean_num(clean.brightness)
    ));
    out.push_str(&format!("Contrast={}\n", format_clean_num(clean.contrast)));
    out.push_str(&format!(
        "TextBgDarkness={}\n",
        format_clean_num(clean.text_bg_darkness)
    ));
    out.push_str(&format!("TextShadow={}\n", clean.text_shadow));
    out.push_str(&format!("Glass={}\n", clean.glass));
    out.push_str(&format!("Bevel={}\n", clean.bevel));
    out.push_str(&format!("CornerMask={}\n", clean.corner_mask));
    out.push_str(&format!("Veteran={}\n", clean.veteran));
    out.push_str(&format!("FakeBanner={}\n", clean.fake_banner));
    out.push_str(&format!("DarkCorners={}\n", clean.dark_corners));
    out.push_str(&format!("BadgeUpgrade={}\n", clean.badge_upgrade));
    out.push_str(&format!("BadgeAmphibious={}\n", clean.badge_amphibious));
    out.push_str(&format!("BadgeJumpjet={}\n", clean.badge_jumpjet));
    out.push_str(&format!("ElementOrder={}\n", clean.element_order.join(",")));

    for (idx, line) in clean.text_lines.iter().enumerate() {
        out.push_str(&format!("\n[TextLine.{}]\n", idx));
        out.push_str(&format!("Id={}\n", line.id));
        out.push_str(&format!("Text={}\n", line.text));
        out.push_str(&format!("Style={}\n", line.style));
        out.push_str(&format!("CustomColor={}\n", line.custom_color));
        out.push_str(&format!("Align={}\n", line.align));
        out.push_str(&format!("Removable={}\n", line.removable));
        out.push_str(&format!("OffsetX={}\n", format_clean_num(line.offset_x)));
        out.push_str(&format!("OffsetY={}\n", format_clean_num(line.offset_y)));
    }

    if !clean.element_offsets.is_empty() {
        out.push_str("\n[ElementOffsets]\n");
        for (el_id, off) in &clean.element_offsets {
            out.push_str(&format!(
                "{}={},{}\n",
                el_id,
                format_clean_num(off.x),
                format_clean_num(off.y)
            ));
        }
    }

    if !clean.hidden_elements.is_empty() {
        out.push_str("\n[HiddenElements]\n");
        for (el_id, &hidden) in &clean.hidden_elements {
            if hidden {
                out.push_str(&format!("{}=true\n", el_id));
            }
        }
    }

    if let Some(ref pal) = clean.custom_palette {
        if pal.len() == 256 {
            out.push_str("\n[CustomPalette]\n");
            for (idx, [r, g, b]) in pal.iter().enumerate() {
                out.push_str(&format!("{}={},{},{}\n", idx, r, g, b));
            }
        }
    }

    if let Some(ref img) = clean.source_image {
        out.push_str("\n[SourceImage]\n");
        out.push_str(&format!("Label={}\n", img.label));
        out.push_str(&format!("DataUrl={}\n", img.data_url));
    }

    out
}

pub fn parse_cameo_ini(text: &str) -> CameoConfig {
    let mut cfg = CameoConfig::default();
    let sections = scan_ini_sections(text);

    if let Some(entries) = sections.get("CameoGenerator") {
        for (k, raw_v) in entries {
            let v = raw_v.trim();
            match k.as_str() {
                "GameType" => cfg.game_type = sanitize_cameo_game_type(v),
                "PreviewZoomPct" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.preview_zoom_pct = sanitize_f64_clamped(n, 50.0, 2000.0, 100.0);
                    }
                }
                "ShowGrid" => cfg.show_grid = parse_bool(v, false),
                "PaletteMode" => cfg.palette_mode = sanitize_cameo_palette_mode(v),
                "CustomPaletteName" => cfg.custom_palette_name = sanitize_single_line_trimmed(v),
                "Resample" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.resample = s;
                    }
                }
                "Flip" => cfg.flip = sanitize_cameo_flip(v),
                "PanX" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.pan_x = sanitize_f64_finite(n, 0.0);
                    }
                }
                "PanY" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.pan_y = sanitize_f64_finite(n, 0.0);
                    }
                }
                "ZoomPct" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.zoom_pct = sanitize_f64_clamped(n, 1.0, 800.0, 100.0);
                    }
                }
                "Brightness" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.brightness = sanitize_f64_clamped(n, -100.0, 100.0, 0.0);
                    }
                }
                "Contrast" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.contrast = sanitize_f64_clamped(n, -100.0, 100.0, 0.0);
                    }
                }
                "TextBgDarkness" => {
                    if let Ok(n) = v.parse::<f64>() {
                        cfg.text_bg_darkness = sanitize_f64_clamped(n, 0.0, 100.0, 38.0);
                    }
                }
                "TextShadow" => cfg.text_shadow = parse_bool(v, true),
                "Glass" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.glass = s;
                    }
                }
                "Bevel" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.bevel = s;
                    }
                }
                "CornerMask" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.corner_mask = s;
                    }
                }
                "Veteran" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.veteran = s;
                    }
                }
                "FakeBanner" => {
                    let s = sanitize_single_line_trimmed(v);
                    if !s.is_empty() {
                        cfg.fake_banner = s;
                    }
                }
                "DarkCorners" => cfg.dark_corners = parse_bool(v, true),
                "BadgeUpgrade" => cfg.badge_upgrade = parse_bool(v, false),
                "BadgeAmphibious" => cfg.badge_amphibious = parse_bool(v, false),
                "BadgeJumpjet" => cfg.badge_jumpjet = parse_bool(v, false),
                "ElementOrder" => {
                    let mut seen = HashSet::new();
                    cfg.element_order.clear();
                    for part in v.split(',') {
                        let k = sanitize_single_line_trimmed(part);
                        if is_valid_element_key(&k) && seen.insert(k.clone()) {
                            cfg.element_order.push(k);
                        }
                    }
                }
                _ => {}
            }
        }
    }

    let mut lines_indexed: Vec<(usize, CameoTextLine)> = Vec::new();
    for (sec_name, entries) in &sections {
        if let Some(idx_str) = sec_name.strip_prefix("TextLine.") {
            if let Ok(idx) = idx_str.parse::<usize>() {
                let mut line = CameoTextLine {
                    id: (idx + 1) as u32,
                    text: String::new(),
                    style: default_text_line_style(),
                    custom_color: default_text_line_color(),
                    align: default_text_line_align(),
                    removable: false,
                    offset_x: 0.0,
                    offset_y: 0.0,
                };
                for (k, raw_v) in entries {
                    let v = raw_v.trim();
                    match k.as_str() {
                        "Id" => {
                            if let Ok(id) = v.parse::<u32>() {
                                if id > 0 {
                                    line.id = id;
                                }
                            }
                        }
                        "Text" => line.text = sanitize_ini_value(raw_v),
                        "Style" => {
                            let s = sanitize_single_line_trimmed(v);
                            if !s.is_empty() {
                                line.style = s;
                            }
                        }
                        "CustomColor" => {
                            let s = sanitize_single_line_trimmed(v);
                            if !s.is_empty() {
                                line.custom_color = s;
                            }
                        }
                        "Align" => line.align = sanitize_cameo_align(v),
                        "Removable" => line.removable = parse_bool(v, false),
                        "OffsetX" => {
                            if let Ok(n) = v.parse::<f64>() {
                                line.offset_x = sanitize_f64_finite(n, 0.0);
                            }
                        }
                        "OffsetY" => {
                            if let Ok(n) = v.parse::<f64>() {
                                line.offset_y = sanitize_f64_finite(n, 0.0);
                            }
                        }
                        _ => {}
                    }
                }
                lines_indexed.push((idx, line));
            }
        }
    }
    lines_indexed.sort_by_key(|(idx, _)| *idx);
    cfg.text_lines = lines_indexed.into_iter().map(|(_, l)| l).collect();

    if let Some(entries) = sections.get("ElementOffsets") {
        for (k, raw_v) in entries {
            let tk = k.trim();
            if !is_valid_element_key(tk) {
                continue;
            }
            let mut parts = raw_v.trim().split(',');
            if let (Some(xs), Some(ys), None) = (parts.next(), parts.next(), parts.next()) {
                if let (Ok(x), Ok(y)) = (xs.trim().parse::<f64>(), ys.trim().parse::<f64>()) {
                    cfg.element_offsets.insert(
                        tk.to_string(),
                        CameoElementOffset {
                            x: sanitize_f64_finite(x, 0.0),
                            y: sanitize_f64_finite(y, 0.0),
                        },
                    );
                }
            }
        }
    }

    if let Some(entries) = sections.get("HiddenElements") {
        for (k, raw_v) in entries {
            let tk = k.trim();
            if is_valid_element_key(tk) && parse_bool(raw_v, false) {
                cfg.hidden_elements.insert(tk.to_string(), true);
            }
        }
    }

    if let Some(entries) = sections.get("CustomPalette") {
        let mut pal = vec![[0u8; 3]; 256];
        let mut parsed_count = 0usize;
        for (k, raw_v) in entries {
            if let Ok(idx) = k.trim().parse::<usize>() {
                if idx < 256 {
                    if let Some(rgb) = parse_rgb_triplet(raw_v) {
                        pal[idx] = rgb;
                        parsed_count += 1;
                    }
                }
            }
        }
        if parsed_count > 0 {
            cfg.custom_palette = Some(pal);
        }
    }

    if let Some(entries) = sections.get("SourceImage") {
        let mut label = String::new();
        let mut data_url = String::new();
        for (k, raw_v) in entries {
            match k.as_str() {
                "Label" => label = sanitize_single_line_trimmed(raw_v),
                "DataUrl" => data_url = sanitize_ini_value(raw_v).trim().to_string(),
                _ => {}
            }
        }
        if !data_url.is_empty() {
            cfg.source_image = Some(CameoSourceImage { label, data_url });
        }
    }

    cfg
}

// ---------------------------------------------------------------------------
// File-backed operations (with path-parameterized helpers for unit tests)
// ---------------------------------------------------------------------------

fn load_or_init_main_at_locked(path: &Path, is_portable: bool) -> AppConfig {
    let path_str = path.to_string_lossy().to_string();
    if path.exists() {
        return match fs::read_to_string(path) {
            Ok(content) => parse_main_ini(&content, path_str, is_portable),
            Err(_) => AppConfig {
                config_path: path_str,
                is_portable,
                ..AppConfig::default()
            },
        };
    }

    let mut defaults = AppConfig {
        config_path: path_str,
        is_portable,
        ..AppConfig::default()
    };
    let ini_text = serialize_main_ini(&defaults);
    let _ = write_text_atomic(path, &ini_text);
    sanitize_app_config(&mut defaults);
    defaults
}

fn save_main_at_locked(
    path: &Path,
    is_portable: bool,
    mut config: AppConfig,
    preserve_disk_window: bool,
) -> Result<AppConfig, String> {
    let path_str = path.to_string_lossy().to_string();
    if preserve_disk_window {
        if let Ok(existing_text) = fs::read_to_string(path) {
            let existing = parse_main_ini(&existing_text, path_str.clone(), is_portable);
            if existing.window.is_some() {
                config.window = existing.window;
            }
        }
    }
    config.config_path = path_str;
    config.is_portable = is_portable;
    sanitize_app_config(&mut config);

    let ini_text = serialize_main_ini(&config);
    write_text_atomic(path, &ini_text)?;
    Ok(config)
}

fn update_window_geometry_at_locked(
    path: &Path,
    is_portable: bool,
    geom: &WindowGeometry,
) -> Result<(), String> {
    if geom.width == 0 || geom.height == 0 {
        return Ok(());
    }
    let path_str = path.to_string_lossy().to_string();
    let (mut cfg, existed) = match fs::read_to_string(path) {
        Ok(content) => (parse_main_ini(&content, path_str, is_portable), true),
        Err(_) => (
            AppConfig {
                config_path: path_str,
                is_portable,
                ..AppConfig::default()
            },
            false,
        ),
    };
    if existed && cfg.window.as_ref() == Some(geom) {
        return Ok(());
    }
    cfg.window = Some(geom.clone());
    sanitize_app_config(&mut cfg);
    let ini_text = serialize_main_ini(&cfg);
    write_text_atomic(path, &ini_text)
}

fn load_cameo_at_locked(path: &Path) -> Option<CameoConfig> {
    if !path.exists() {
        return None;
    }
    fs::read_to_string(path)
        .ok()
        .map(|content| parse_cameo_ini(&content))
}

fn save_cameo_at_locked(path: &Path, mut config: CameoConfig) -> Result<CameoConfig, String> {
    sanitize_cameo_config(&mut config);
    let ini_text = serialize_cameo_ini(&config);
    write_text_atomic(path, &ini_text)?;
    Ok(config)
}

fn clear_cameo_at_locked(path: &Path) -> Result<(), String> {
    if path.exists() {
        fs::remove_file(path)
            .map_err(|e| format!("Failed to delete '{}': {}", path.display(), e))?;
    }
    Ok(())
}

/// Loads `Advanced-SHP-Editor.ini`, creating it immediately with clean defaults if missing.
pub fn load_or_init_config() -> AppConfig {
    let lock = CONFIG_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (path, is_portable) = resolve_config_location();
    load_or_init_main_at_locked(&path, is_portable)
}

/// Loads `Advanced-SHP-Editor.ini` without forcing disk write if absent.
pub fn load_config() -> AppConfig {
    let lock = CONFIG_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (path, is_portable) = resolve_config_location();
    let path_str = path.to_string_lossy().to_string();
    match fs::read_to_string(&path) {
        Ok(content) => parse_main_ini(&content, path_str, is_portable),
        Err(_) => AppConfig {
            config_path: path_str,
            is_portable,
            ..AppConfig::default()
        },
    }
}

/// Atomically writes `Advanced-SHP-Editor.ini` from frontend config updates,
/// preserving authoritative `[Window]` geometry already saved on disk.
pub fn save_config(config: AppConfig) -> Result<AppConfig, String> {
    let lock = CONFIG_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (path, is_portable) = resolve_config_location();
    save_main_at_locked(&path, is_portable, config, true)
}

/// Reloads `Advanced-SHP-Editor.ini` under lock, updates `[Window]` only, and saves atomically.
pub fn update_window_geometry(geom: &WindowGeometry) -> Result<(), String> {
    let lock = CONFIG_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (path, is_portable) = resolve_config_location();
    update_window_geometry_at_locked(&path, is_portable, geom)
}

/// Reads `Advanced-SHP-Editor.CameoGeneratorData.ini` ONLY if it already exists on disk.
/// Never creates the file on fresh startup.
pub fn load_cameo_config() -> Option<CameoConfig> {
    let lock = CAMEO_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (main_path, _) = resolve_config_location();
    let cameo_path = cameo_config_path_for(&main_path);
    load_cameo_at_locked(&cameo_path)
}

/// Lazily creates/updates `Advanced-SHP-Editor.CameoGeneratorData.ini` atomically.
pub fn save_cameo_config(config: CameoConfig) -> Result<CameoConfig, String> {
    let lock = CAMEO_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (main_path, _) = resolve_config_location();
    let cameo_path = cameo_config_path_for(&main_path);
    save_cameo_at_locked(&cameo_path, config)
}

/// Deletes `Advanced-SHP-Editor.CameoGeneratorData.ini` if it exists.
pub fn clear_cameo_config() -> Result<(), String> {
    let lock = CAMEO_WRITE_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (main_path, _) = resolve_config_location();
    let cameo_path = cameo_config_path_for(&main_path);
    clear_cameo_at_locked(&cameo_path)
}

// ---------------------------------------------------------------------------
// Comprehensive Unit Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_test_dir(prefix: &str) -> PathBuf {
        let seq = TMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "ase-config-test-{}-{}-{}",
            prefix,
            std::process::id(),
            seq
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn test_default_main_ini_creation_without_cameo_ini() {
        let dir = make_temp_test_dir("defaults");
        let main_ini = dir.join(MAIN_INI_FILE_NAME);
        let cameo_ini = cameo_config_path_for(&main_ini);
        assert_eq!(
            cameo_ini.file_name().and_then(|s| s.to_str()),
            Some("Advanced-SHP-Editor.CameoGeneratorData.ini")
        );
        assert_eq!(cameo_ini.parent(), main_ini.parent());

        assert!(!main_ini.exists());
        assert!(!cameo_ini.exists());

        let cfg = load_or_init_main_at_locked(&main_ini, true);
        assert!(main_ini.exists(), "Main INI must be created immediately on first run");
        assert!(
            !cameo_ini.exists(),
            "Cameo INI must NOT be created on fresh startup"
        );
        assert!(load_cameo_at_locked(&cameo_ini).is_none());

        assert_eq!(cfg.general.language, "en");
        assert_eq!(cfg.general.default_compression, 3);
        assert_eq!(cfg.general.default_compression_td_ra, 80);
        assert_eq!(cfg.general.startup_palette, "remember");
        assert!(!cfg.general.show_grid);
        assert!(cfg.general.show_cncreloaded);
        assert!(cfg.general.show_splash);
        assert_eq!(cfg.general.last_native_directory, "");
        assert!(cfg.window.is_none());
        assert!(cfg.updates.check_on_startup);
        assert_eq!(cfg.updates.skipped_version, "");
        assert_eq!(cfg.updates.last_check_ts, 0);
        assert!(cfg.hotkeys.is_empty());

        let raw = fs::read_to_string(&main_ini).expect("read generated INI");
        assert!(raw.contains("[General]"));
        assert!(raw.contains("Language=en"));
        assert!(raw.contains("DefaultCompression=3"));
        assert!(raw.contains("DefaultCompressionTdRa=80"));
        assert!(raw.contains("StartupPalette=remember"));
        assert!(raw.contains("ShowGrid=false"));
        assert!(raw.contains("ShowCnCReloaded=true"));
        assert!(raw.contains("ShowSplash=true"));
        assert!(raw.contains("LastNativeDirectory="));
        assert!(raw.contains("[Updates]"));
        assert!(raw.contains("CheckOnStartup=true"));
        assert!(raw.contains("SkippedVersion="));
        assert!(raw.contains("LastCheckTs=0"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_main_ini_full_roundtrip_all_sections_and_palette_formats() {
        // Build a lossless westwood6 256-color palette (all 64 VGA 6-bit levels exercised)
        let mut ww6_colors = Vec::with_capacity(256);
        for i in 0..256usize {
            let r6 = (i % 64) as u8;
            let g6 = ((i / 4) % 64) as u8;
            let b6 = (63 - (i % 64)) as u8;
            ww6_colors.push([
                (r6 << 2) | (r6 >> 4),
                (g6 << 2) | (g6 >> 4),
                (b6 << 2) | (b6 >> 4),
            ]);
        }

        // Build a full 8-bit jasc8 256-color palette
        let mut jasc8_colors = Vec::with_capacity(256);
        for i in 0..256usize {
            jasc8_colors.push([i as u8, (255 - i) as u8, ((i * 7) % 256) as u8]);
        }

        let cfg = AppConfig {
            config_path: r"C:\Apps\Advanced-SHP-Editor.ini".to_string(),
            is_portable: true,
            general: GeneralConfig {
                language: "zh-hant".to_string(),
                default_compression: 1,
                default_compression_td_ra: 0,
                startup_palette: "pal_custom_jasc".to_string(),
                show_grid: true,
                show_cncreloaded: false,
                show_splash: false,
                last_native_directory: r"C:\Games\RA2\Sprites".to_string(),
            },
            window: Some(WindowGeometry {
                x: 140,
                y: 90,
                width: 1360,
                height: 820,
                maximized: true,
            }),
            updates: UpdatesConfig {
                check_on_startup: false,
                skipped_version: "v4.3.0".to_string(),
                last_check_ts: 1735000000123,
            },
            hotkeys: BTreeMap::from([
                ("img_crop".to_string(), "Ctrl+Shift+X".to_string()),
                ("frame_prev".to_string(), String::new()),
                ("tool_pencil".to_string(), "B".to_string()),
            ]),
            palette_library: PaletteLibraryConfig {
                pinned: vec!["game_ra2_unittem".to_string(), "pal_custom_ww6".to_string()],
                last_used: vec![
                    PaletteLastUsedEntry {
                        id: "pal_custom_jasc".to_string(),
                        name: "Cameo HQ".to_string(),
                        path: vec![
                            "FolderA".to_string(),
                            "SubFolder".to_string(),
                            "Cameo HQ".to_string(),
                        ],
                    },
                    PaletteLastUsedEntry {
                        id: "game_ts_unittem".to_string(),
                        name: "unittem".to_string(),
                        path: vec!["unittem".to_string()],
                    },
                    PaletteLastUsedEntry {
                        id: "pal_root".to_string(),
                        name: "RootPal".to_string(),
                        path: vec![],
                    },
                ],
                usage_count: BTreeMap::from([
                    ("game_ra2_unittem".to_string(), 12),
                    ("pal_custom_ww6".to_string(), 5),
                ]),
                custom_folders: vec![
                    "FolderA".to_string(),
                    "FolderA/SubFolder".to_string(),
                    "EmptyFolder".to_string(),
                ],
                custom_palettes: vec![
                    CustomPaletteEntry {
                        id: "pal_custom_ww6".to_string(),
                        name: "UnitMod".to_string(),
                        path: String::new(),
                        format: "westwood6".to_string(),
                        colors: ww6_colors.clone(),
                    },
                    CustomPaletteEntry {
                        id: "pal_custom_jasc".to_string(),
                        name: "Cameo HQ".to_string(),
                        path: "FolderA/SubFolder".to_string(),
                        format: "jasc8".to_string(),
                        colors: jasc8_colors.clone(),
                    },
                ],
            },
        };

        let text = serialize_main_ini(&cfg);
        assert!(text.contains("[General]"));
        assert!(text.contains("Language=zh-hant"));
        assert!(text.contains("DefaultCompression=1"));
        assert!(text.contains("DefaultCompressionTdRa=0"));
        assert!(text.contains("StartupPalette=pal_custom_jasc"));
        assert!(text.contains("ShowGrid=true"));
        assert!(text.contains("ShowCnCReloaded=false"));
        assert!(text.contains("ShowSplash=false"));
        assert!(text.contains(r"LastNativeDirectory=C:\Games\RA2\Sprites"));
        assert!(text.contains("[Window]"));
        assert!(text.contains("Maximized=true"));
        assert!(text.contains("[Updates]"));
        assert!(text.contains("SkippedVersion=v4.3.0"));
        assert!(text.contains("LastCheckTs=1735000000123"));
        assert!(text.contains("[Hotkeys]"));
        assert!(text.contains("frame_prev=\n"));
        assert!(text.contains("img_crop=Ctrl+Shift+X\n"));
        assert!(text.contains("[PaletteLibrary]\nPinned=game_ra2_unittem,pal_custom_ww6\n"));
        assert!(text.contains("[PaletteLastUsed.0]\nId=pal_custom_jasc\nName=Cameo HQ\nPath=FolderA/SubFolder/Cameo HQ\n"));
        assert!(text.contains("[PaletteUsage]\ngame_ra2_unittem=12\npal_custom_ww6=5\n"));
        assert!(text.contains("[CustomPaletteFolders]\n0=FolderA\n1=FolderA/SubFolder\n2=EmptyFolder\n"));
        assert!(text.contains("[CustomPalettes]\n0=pal_custom_ww6\n1=pal_custom_jasc\n"));
        assert!(text.contains("[CustomPalette.pal_custom_ww6]\nName=UnitMod\nPath=\nFormat=westwood6\n"));
        assert!(text.contains("[CustomPalette.pal_custom_jasc]\nName=Cameo HQ\nPath=FolderA/SubFolder\nFormat=jasc8\n"));
        assert!(text.contains("255=255,0,249\n"));

        let parsed = parse_main_ini(&text, cfg.config_path.clone(), true);
        assert_eq!(parsed, cfg);

        // Verify westwood6 6-bit reconstruction is 100% bit-exact for all 256 entries
        for i in 0..256usize {
            let [r8, g8, b8] = parsed.palette_library.custom_palettes[0].colors[i];
            assert_eq!(r8 >> 2, (i % 64) as u8);
            assert_eq!(g8 >> 2, ((i / 4) % 64) as u8);
            assert_eq!(b8 >> 2, (63 - (i % 64)) as u8);
        }

        // Verify hand-edited out-of-range RGB values clamp cleanly to 0..255
        let hand_edited = "[CustomPalettes]\n0=pal_hand\n\n[CustomPalette.pal_hand]\nName=Edited\nFormat=jasc8\n0=-10, 300, 128\n255=999,-1,0\n";
        let parsed_hand = parse_main_ini(hand_edited, String::new(), true);
        assert_eq!(parsed_hand.palette_library.custom_palettes.len(), 1);
        assert_eq!(
            parsed_hand.palette_library.custom_palettes[0].colors[0],
            [0, 255, 128]
        );
        assert_eq!(
            parsed_hand.palette_library.custom_palettes[0].colors[255],
            [255, 0, 0]
        );

        // Verify bogus [General] values fall back cleanly to defaults
        let bogus = "[General]\nLanguage=klingon\nDefaultCompression=99\nDefaultCompressionTdRa=42\nStartupPalette=\n";
        let parsed_bogus = parse_main_ini(bogus, String::new(), true);
        assert_eq!(parsed_bogus.general.language, "en");
        assert_eq!(parsed_bogus.general.default_compression, 3);
        assert_eq!(parsed_bogus.general.default_compression_td_ra, 80);
        assert_eq!(parsed_bogus.general.startup_palette, "remember");
    }

    #[test]
    fn test_non_destructive_window_geometry_and_frontend_saves() {
        let dir = make_temp_test_dir("window-merge");
        let main_ini = dir.join(MAIN_INI_FILE_NAME);

        let mut initial = AppConfig::default();
        initial.general.language = "es".to_string();
        initial.general.show_grid = true;
        initial.hotkeys.insert("file_save".to_string(), "Ctrl+Shift+S".to_string());
        initial.palette_library.pinned.push("game_ra2_unittem".to_string());
        save_main_at_locked(&main_ini, true, initial.clone(), false).expect("initial save");

        // Rust lifecycle updates [Window] without clobbering [General], [Hotkeys], or [PaletteLibrary]
        let geom = WindowGeometry {
            x: 200,
            y: 120,
            width: 1280,
            height: 760,
            maximized: false,
        };
        update_window_geometry_at_locked(&main_ini, true, &geom).expect("update window geometry");

        let after_win = parse_main_ini(
            &fs::read_to_string(&main_ini).expect("read ini"),
            main_ini.to_string_lossy().to_string(),
            true,
        );
        assert_eq!(after_win.window, Some(geom.clone()));
        assert_eq!(after_win.general.language, "es");
        assert!(after_win.general.show_grid);
        assert_eq!(
            after_win.hotkeys.get("file_save").map(String::as_str),
            Some("Ctrl+Shift+S")
        );
        assert_eq!(after_win.palette_library.pinned, vec!["game_ra2_unittem"]);

        // Frontend save with window=None preserves authoritative [Window] on disk
        let mut fe_update = initial;
        fe_update.general.language = "de".to_string();
        fe_update.window = None;
        let saved_fe = save_main_at_locked(&main_ini, true, fe_update, true).expect("fe save");
        assert_eq!(saved_fe.window, Some(geom));
        assert_eq!(saved_fe.general.language, "de");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_cameo_ini_lazy_creation_full_roundtrip_and_clear_deletion() {
        let dir = make_temp_test_dir("cameo");
        let main_ini = dir.join(MAIN_INI_FILE_NAME);
        let cameo_ini = cameo_config_path_for(&main_ini);

        // Fresh startup: Cameo INI does not exist
        assert!(!cameo_ini.exists());
        assert!(load_cameo_at_locked(&cameo_ini).is_none());

        // Construct a long base64 DataUrl (> 8 KB) ending with "==" padding to test '=' preservation
        let mut long_payload = String::from("data:image/png;base64,");
        for i in 0..2048 {
            long_payload.push_str(if i % 2 == 0 { "iVBORw0K" } else { "AAAA////" });
        }
        long_payload.push_str("==");

        let custom_pal: Vec<[u8; 3]> = (0..256)
            .map(|i| [i as u8, ((i * 3) % 256) as u8, (255 - i) as u8])
            .collect();

        let cameo_cfg = CameoConfig {
            game_type: "ts".to_string(),
            preview_zoom_pct: 400.0,
            show_grid: true,
            palette_mode: "custom".to_string(),
            custom_palette_name: "My Cameo Pal".to_string(),
            resample: "xbrz".to_string(),
            flip: "h".to_string(),
            pan_x: -12.0,
            pan_y: 7.5,
            zoom_pct: 145.0,
            brightness: 15.0,
            contrast: -20.0,
            text_bg_darkness: 42.0,
            text_shadow: false,
            glass: "ra2_glass".to_string(),
            bevel: "blade".to_string(),
            corner_mask: "pcx_magenta".to_string(),
            veteran: "elite_double_shadow".to_string(),
            fake_banner: "fake_es".to_string(),
            dark_corners: false,
            badge_upgrade: true,
            badge_amphibious: true,
            badge_jumpjet: true,
            element_order: vec![
                "glass".to_string(),
                "text_3".to_string(),
                "text_2".to_string(),
                "text_1".to_string(),
                "jumpjet".to_string(),
                "amphibious".to_string(),
                "veteran".to_string(),
                "upgrade".to_string(),
                "fake".to_string(),
                "unit".to_string(),
            ],
            text_lines: vec![
                CameoTextLine {
                    id: 3,
                    text: "EXTRA=LINE".to_string(),
                    style: "custom".to_string(),
                    custom_color: "#00ff9d".to_string(),
                    align: "right".to_string(),
                    removable: true,
                    offset_x: -2.0,
                    offset_y: 3.0,
                },
                CameoTextLine {
                    id: 1,
                    text: "PRISM".to_string(),
                    style: "ra2_flat".to_string(),
                    custom_color: "#fcfcfc".to_string(),
                    align: "center".to_string(),
                    removable: false,
                    offset_x: 0.0,
                    offset_y: -1.0,
                },
                CameoTextLine {
                    id: 2,
                    text: "TANK".to_string(),
                    style: "ra2_grad".to_string(),
                    custom_color: "#fcfcfc".to_string(),
                    align: "left".to_string(),
                    removable: false,
                    offset_x: 1.0,
                    offset_y: 0.0,
                },
            ],
            element_offsets: BTreeMap::from([
                ("bg".to_string(), CameoElementOffset { x: -12.0, y: 7.5 }),
                ("veteran".to_string(), CameoElementOffset { x: 2.0, y: -3.0 }),
                ("glass".to_string(), CameoElementOffset { x: 0.0, y: 0.0 }),
            ]),
            hidden_elements: BTreeMap::from([
                ("fake".to_string(), true),
                ("glass".to_string(), true),
            ]),
            custom_palette: Some(custom_pal.clone()),
            source_image: Some(CameoSourceImage {
                label: "prism_tank.png (128x96)".to_string(),
                data_url: long_payload.clone(),
            }),
        };

        save_cameo_at_locked(&cameo_ini, cameo_cfg.clone()).expect("lazy save cameo INI");
        assert!(cameo_ini.exists(), "Cameo INI must exist after saving");

        let raw = fs::read_to_string(&cameo_ini).expect("read cameo INI");
        assert!(raw.contains("[CameoGenerator]"));
        assert!(raw.contains("[TextLine.0]"));
        assert!(raw.contains("Text=EXTRA=LINE"));
        assert!(raw.contains("[ElementOffsets]"));
        assert!(raw.contains("bg=-12,7.5"));
        assert!(raw.contains("[HiddenElements]"));
        assert!(raw.contains("fake=true"));
        assert!(raw.contains("[CustomPalette]"));
        assert!(raw.contains("255=255,253,0"));
        assert!(raw.contains("[SourceImage]"));
        assert!(raw.contains("Label=prism_tank.png (128x96)"));

        let loaded = load_cameo_at_locked(&cameo_ini).expect("load cameo INI");
        assert_eq!(loaded, cameo_cfg);
        assert_eq!(
            loaded.source_image.as_ref().map(|i| i.data_url.len()),
            Some(long_payload.len())
        );
        assert!(loaded
            .source_image
            .as_ref()
            .unwrap()
            .data_url
            .ends_with("=="));

        // Reset/Clear MUST delete the companion Cameo INI file
        clear_cameo_at_locked(&cameo_ini).expect("clear cameo INI");
        assert!(!cameo_ini.exists(), "Cameo INI must be deleted on clear");
        assert!(load_cameo_at_locked(&cameo_ini).is_none());
        // Calling clear again when absent is a safe no-op
        clear_cameo_at_locked(&cameo_ini).expect("clear absent cameo INI");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_window_clamping_against_monitor_work_area() {
        // 1080p at 125% DPI with bottom taskbar -> work area 1920x1030
        let primary = MonitorRect {
            x: 0,
            y: 0,
            width: 1920,
            height: 1030,
            scale_factor: 1.25,
        };
        // Secondary monitor to the left
        let left_mon = MonitorRect {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1040,
            scale_factor: 1.0,
        };

        // Default placement centers inside primary work area without overflowing taskbar
        let (def, min_w, min_h) =
            compute_clamped_window_geometry(None, &[primary, left_mon], Some(primary))
                .expect("default geom");
        assert!(def.x >= primary.x);
        assert!(def.y >= primary.y);
        assert!(def.width >= min_w && def.width <= primary.width);
        assert!(def.height >= min_h && def.height <= primary.height);
        let chrome_h = (CHROME_HEIGHT_LOGICAL * primary.scale_factor).round() as u32;
        assert!(def.y + (def.height + chrome_h) as i32 <= primary.y + primary.height as i32);
        assert!(!def.maximized);

        // Off-screen saved geometry (e.g. disconnected monitor) clamps back onto primary work area
        let offscreen = WindowGeometry {
            x: 6000,
            y: -4000,
            width: 5000,
            height: 4000,
            maximized: true,
        };
        let (clamped, _, _) =
            compute_clamped_window_geometry(Some(&offscreen), &[primary], Some(primary))
                .expect("clamped offscreen");
        assert!(clamped.x >= primary.x);
        assert!(clamped.y >= primary.y);
        assert!(clamped.x + clamped.width as i32 <= primary.x + primary.width as i32);
        assert!(clamped.y + (clamped.height + chrome_h) as i32 <= primary.y + primary.height as i32);
        assert!(clamped.maximized);

        // Saved geometry on valid secondary left monitor stays on left monitor
        let on_left = WindowGeometry {
            x: -1700,
            y: 80,
            width: 1200,
            height: 740,
            maximized: false,
        };
        let (left_res, _, _) =
            compute_clamped_window_geometry(Some(&on_left), &[primary, left_mon], Some(primary))
                .expect("left monitor geom");
        assert_eq!(left_res.x, -1700);
        assert_eq!(left_res.y, 80);
        assert_eq!(left_res.width, 1200);
        assert_eq!(left_res.height, 740);

        // Compact screen (1024x600 at 100% DPI) clamps cleanly without overflowing work area
        let small = MonitorRect {
            x: 0,
            y: 0,
            width: 1024,
            height: 560,
            scale_factor: 1.0,
        };
        let (small_res, _, _) =
            compute_clamped_window_geometry(None, &[small], Some(small)).expect("small geom");
        assert!(small_res.x >= 0 && small_res.y >= 0);
        assert!(small_res.width + 16 <= small.width);
        assert!(small_res.height + 40 <= small.height);
    }
}
