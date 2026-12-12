use crate::security;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct PortablePaths {
    pub data_dir: PathBuf,
    pub config_path: PathBuf,
    pub projects_dir: PathBuf,
    pub default_project_dir: PathBuf,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PortablePathsPayload {
    pub data_dir: String,
    pub config_path: String,
    pub projects_dir: String,
    pub default_project_dir: String,
}

impl Default for PortablePathsPayload {
    fn default() -> Self {
        Self {
            data_dir: String::new(),
            config_path: String::new(),
            projects_dir: String::new(),
            default_project_dir: String::new(),
        }
    }
}

impl From<&PortablePaths> for PortablePathsPayload {
    fn from(paths: &PortablePaths) -> Self {
        Self {
            data_dir: security::clean_windows_path(&paths.data_dir),
            config_path: security::clean_windows_path(&paths.config_path),
            projects_dir: security::clean_windows_path(&paths.projects_dir),
            default_project_dir: security::clean_windows_path(&paths.default_project_dir),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

impl Default for WindowBounds {
    fn default() -> Self {
        Self {
            x: 100,
            y: 100,
            width: 1440,
            height: 900,
            maximized: false,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PanelLayoutConfig {
    pub slides_dock: String,
    pub comments_dock: String,
    pub slides_collapsed: bool,
    pub comments_collapsed: bool,
    pub left_width: u32,
    pub right_width: u32,
    pub stack_split_ratio: f32,
}

impl Default for PanelLayoutConfig {
    fn default() -> Self {
        Self {
            slides_dock: "left".to_string(),
            comments_dock: "right".to_string(),
            slides_collapsed: false,
            comments_collapsed: false,
            left_width: 260,
            right_width: 320,
            stack_split_ratio: 0.5,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CanvasDefaults {
    pub artboard_theme: String,
    pub default_width: u32,
    pub default_height: u32,
    pub onion_skin_enabled: bool,
    pub touch_pan_only: bool,
}

impl Default for CanvasDefaults {
    fn default() -> Self {
        Self {
            artboard_theme: "light".to_string(),
            default_width: 1920,
            default_height: 1080,
            onion_skin_enabled: false,
            touch_pan_only: false,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectRef {
    pub name: String,
    pub path: String,
    pub is_linked: bool,
}

impl Default for ProjectRef {
    fn default() -> Self {
        Self {
            name: String::new(),
            path: String::new(),
            is_linked: false,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct FramePinConfig {
    pub version: u32,
    pub window: Option<WindowBounds>,
    pub layout: PanelLayoutConfig,
    pub canvas: CanvasDefaults,
    pub active_project_path: Option<String>,
    pub recent_projects: Vec<ProjectRef>,
    pub linked_projects: Vec<ProjectRef>,
    pub burn_pins_on_export: bool,
    pub always_on_top: bool,
    pub show_xy_coords: bool,
    pub theme: String,
    pub sidebar_visible: bool,
    pub show_decorations: bool,
    pub hotkeys: BTreeMap<String, String>,
}

impl Default for FramePinConfig {
    fn default() -> Self {
        Self {
            version: 1,
            window: None,
            layout: PanelLayoutConfig::default(),
            canvas: CanvasDefaults::default(),
            active_project_path: None,
            recent_projects: Vec::new(),
            linked_projects: Vec::new(),
            burn_pins_on_export: true,
            always_on_top: false,
            show_xy_coords: false,
            theme: "dark".to_string(),
            sidebar_visible: true,
            show_decorations: true,
            hotkeys: BTreeMap::new(),
        }
    }
}

/// Resolves the portable `FramePin_data` directory next to the executable (or project root in dev mode).
pub fn resolve_data_dir() -> Result<PathBuf, String> {
    let exe_path = std::env::current_exe()
        .map_err(|e| format!("Failed to resolve current executable path: {}", e))?;
    let exe_dir = exe_path
        .parent()
        .ok_or_else(|| "Executable has no parent directory".to_string())?;

    let data_dir = resolve_data_dir_from_exe_dir(exe_dir);
    eprintln!(
        "[FramePin] Portable data directory: {}",
        security::clean_windows_path(&data_dir)
    );
    Ok(data_dir)
}

fn resolve_data_dir_from_exe_dir(exe_dir: &Path) -> PathBuf {
    #[cfg(debug_assertions)]
    {
        // In `cargo tauri dev`, the binary runs from `src-tauri/target/debug` (or `target/debug`).
        // Walk up past `target` and optional `src-tauri` so `FramePin_data/` lives in the workspace root.
        let mut cursor = Some(exe_dir);
        while let Some(dir) = cursor {
            if dir.file_name().and_then(|n| n.to_str()) == Some("target") {
                if let Some(target_parent) = dir.parent() {
                    let root = if target_parent.file_name().and_then(|n| n.to_str())
                        == Some("src-tauri")
                    {
                        target_parent.parent().unwrap_or(target_parent)
                    } else {
                        target_parent
                    };
                    return root.join("FramePin_data");
                }
            }
            cursor = dir.parent();
        }
        exe_dir.join("FramePin_data")
    }

    #[cfg(not(debug_assertions))]
    {
        exe_dir.join("FramePin_data")
    }
}

/// Ensures `<data_dir>`, `<data_dir>/projects/`, `config.json`, and default `Scratchpad` project exist.
pub fn ensure_portable_layout(data_dir: &Path) -> Result<PortablePaths, String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed to create FramePin_data directory: {}", e))?;

    let projects_dir = data_dir.join("projects");
    fs::create_dir_all(&projects_dir)
        .map_err(|e| format!("Failed to create projects directory: {}", e))?;

    let config_path = data_dir.join("config.json");
    if !config_path.exists() {
        save_config(data_dir, &FramePinConfig::default())?;
    }

    let scratchpad_dir = projects_dir.join("Scratchpad");
    let mut existing_projects: Vec<PathBuf> = fs::read_dir(&projects_dir)
        .map_err(|e| format!("Failed to inspect projects directory: {}", e))?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
        .collect();
    existing_projects.sort();

    let default_project_dir = if existing_projects.is_empty() {
        fs::create_dir_all(&scratchpad_dir)
            .map_err(|e| format!("Failed to create default Scratchpad project: {}", e))?;
        let session_path = scratchpad_dir.join("session.json");
        if !session_path.exists() {
            let default_session = serde_json::json!({
                "version": 1,
                "projectName": "Scratchpad",
                "slides": []
            });
            let content = serde_json::to_string_pretty(&default_session)
                .map_err(|e| format!("Failed to serialize default session: {}", e))?;
            fs::write(&session_path, content)
                .map_err(|e| format!("Failed to write default session.json: {}", e))?;
        }
        scratchpad_dir
    } else if scratchpad_dir.is_dir() {
        scratchpad_dir
    } else {
        existing_projects[0].clone()
    };

    Ok(PortablePaths {
        data_dir: data_dir.to_path_buf(),
        config_path,
        projects_dir,
        default_project_dir,
    })
}

/// Preserves Rust-owned window bounds when saving UI config updates from the frontend.
pub fn merge_frontend_config(
    existing: &FramePinConfig,
    mut incoming: FramePinConfig,
) -> FramePinConfig {
    incoming.window = existing.window.clone();
    incoming
}

pub fn load_config(data_dir: &Path) -> FramePinConfig {
    let config_path = data_dir.join("config.json");
    match fs::read_to_string(&config_path) {
        Ok(content) => serde_json::from_str::<FramePinConfig>(&content).unwrap_or_default(),
        Err(_) => FramePinConfig::default(),
    }
}

pub fn save_config(data_dir: &Path, config: &FramePinConfig) -> Result<(), String> {
    fs::create_dir_all(data_dir)
        .map_err(|e| format!("Failed to create data directory for config: {}", e))?;

    let config_path = data_dir.join("config.json");
    let tmp_path = data_dir.join("config.json.tmp");

    let serialized = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Failed to serialize config: {}", e))?;

    fs::write(&tmp_path, &serialized)
        .map_err(|e| format!("Failed to write temporary config file: {}", e))?;

    if fs::rename(&tmp_path, &config_path).is_err() {
        // Fallback on Windows if target exists and atomic rename fails due to file lock/handle
        fs::write(&config_path, &serialized)
            .map_err(|e| format!("Failed to write config.json: {}", e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(())
}

/// Validates that restored window bounds intersect at least one active monitor cleanly
/// so the window never spawns off-screen or at Windows' minimized (-32000, -32000) position.
pub fn is_bounds_visible_on_monitors(
    bounds: &WindowBounds,
    monitors: &[(i32, i32, u32, u32)],
) -> bool {
    if bounds.width < 800 || bounds.height < 600 || monitors.is_empty() {
        return false;
    }

    let win_left = bounds.x as i64;
    let win_top = bounds.y as i64;
    let win_right = win_left + bounds.width as i64;
    let win_bottom = win_top + bounds.height as i64;

    monitors.iter().any(|&(mx, my, mw, mh)| {
        let mon_left = mx as i64;
        let mon_top = my as i64;
        let mon_right = mon_left + mw as i64;
        let mon_bottom = mon_top + mh as i64;

        let inter_left = win_left.max(mon_left);
        let inter_right = win_right.min(mon_right);
        let inter_top = win_top.max(mon_top);
        let inter_bottom = win_bottom.min(mon_bottom);

        let inter_w = inter_right - inter_left;
        let inter_h = inter_bottom - inter_top;

        // Titlebar must also be reachable (window top cannot be completely above this monitor)
        let titlebar_reachable = win_top >= mon_top - 40 && win_top < mon_bottom - 30;

        inter_w >= 100 && inter_h >= 50 && titlebar_reachable
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("framepin_cfg_test_{}_{}", label, nanos));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn creates_portable_layout_and_preserves_existing_projects() {
        let root = make_temp_dir("layout");
        let data_dir = root.join("FramePin_data");

        let paths = ensure_portable_layout(&data_dir).unwrap();
        assert!(paths.config_path.exists());
        assert!(paths.projects_dir.exists());
        assert!(paths.default_project_dir.exists());
        assert!(paths.default_project_dir.join("session.json").exists());

        // Remove Scratchpad and add a custom project; re-running should NOT recreate Scratchpad
        fs::remove_dir_all(&paths.default_project_dir).unwrap();
        let custom = paths.projects_dir.join("MyStoryboard");
        fs::create_dir_all(&custom).unwrap();

        ensure_portable_layout(&data_dir).unwrap();
        assert!(!paths.default_project_dir.exists());
        assert!(custom.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn saves_and_loads_config_roundtrip() {
        let root = make_temp_dir("roundtrip");
        let data_dir = root.join("FramePin_data");
        ensure_portable_layout(&data_dir).unwrap();

        let mut cfg = FramePinConfig::default();
        cfg.always_on_top = true;
        cfg.burn_pins_on_export = false;
        cfg.layout.slides_dock = "right".to_string();
        cfg.layout.left_width = 300;
        cfg.window = Some(WindowBounds {
            x: 120,
            y: 80,
            width: 1280,
            height: 800,
            maximized: false,
        });
        cfg.recent_projects.push(ProjectRef {
            name: "Scratchpad".to_string(),
            path: r"C:\FramePin\FramePin_data\projects\Scratchpad".to_string(),
            is_linked: false,
        });
        cfg.hotkeys
            .insert("brushLarger".to_string(), "F14".to_string());

        save_config(&data_dir, &cfg).unwrap();
        let loaded = load_config(&data_dir);
        assert_eq!(loaded, cfg);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn validates_window_bounds_against_monitors() {
        let monitors = vec![(0, 0, 1920, 1080), (-1920, 0, 1920, 1080)];

        // Primary monitor valid
        assert!(is_bounds_visible_on_monitors(
            &WindowBounds {
                x: 100,
                y: 100,
                width: 1440,
                height: 900,
                maximized: false,
            },
            &monitors
        ));

        // Secondary monitor with negative X valid
        assert!(is_bounds_visible_on_monitors(
            &WindowBounds {
                x: -1600,
                y: 120,
                width: 1280,
                height: 800,
                maximized: false,
            },
            &monitors
        ));

        // Disconnected third monitor off-screen to the right -> rejected
        assert!(!is_bounds_visible_on_monitors(
            &WindowBounds {
                x: 3000,
                y: 100,
                width: 1440,
                height: 900,
                maximized: false,
            },
            &monitors
        ));

        // Windows minimized (-32000, -32000) -> rejected
        assert!(!is_bounds_visible_on_monitors(
            &WindowBounds {
                x: -32000,
                y: -32000,
                width: 1440,
                height: 900,
                maximized: false,
            },
            &monitors
        ));

        // Too small -> rejected
        assert!(!is_bounds_visible_on_monitors(
            &WindowBounds {
                x: 100,
                y: 100,
                width: 400,
                height: 300,
                maximized: false,
            },
            &monitors
        ));
    }

    #[test]
    fn merge_frontend_config_preserves_window_bounds() {
        let mut existing = FramePinConfig::default();
        existing.window = Some(WindowBounds {
            x: 240,
            y: 120,
            width: 1600,
            height: 920,
            maximized: true,
        });

        let mut incoming = FramePinConfig::default();
        incoming.window = None;
        incoming.burn_pins_on_export = false;
        incoming.layout.slides_collapsed = true;

        let merged = merge_frontend_config(&existing, incoming);
        assert_eq!(merged.window, existing.window);
        assert!(!merged.burn_pins_on_export);
        assert!(merged.layout.slides_collapsed);
    }

    #[test]
    fn ensure_portable_layout_uses_existing_project_when_scratchpad_deleted() {
        let root = std::env::temp_dir().join(format!(
            "framepin_layout_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let data_dir = root.join("FramePin_data");
        let custom_project = data_dir.join("projects").join("MyStoryboard");
        fs::create_dir_all(&custom_project).unwrap();

        let paths = ensure_portable_layout(&data_dir).unwrap();
        assert!(!data_dir.join("projects").join("Scratchpad").exists());
        assert_eq!(paths.default_project_dir, custom_project);

        let _ = fs::remove_dir_all(&root);
    }
}
