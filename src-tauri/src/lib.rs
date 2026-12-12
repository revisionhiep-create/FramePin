mod config;
mod menu;
mod security;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Position, Size, State};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ExcalidrawFile {
    pub name: String,
    pub path: String,
    pub modified: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FileContent {
    pub content: String,
    pub content_hash: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FileTreeNode {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub modified: bool,
    pub children: Option<Vec<FileTreeNode>>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Preferences {
    pub last_directory: Option<String>,
    pub recent_directories: Vec<String>,
    pub theme: String,
    pub sidebar_visible: bool,
    #[serde(default = "default_true")]
    pub show_decorations: bool,
}

fn default_true() -> bool {
    true
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            last_directory: None,
            recent_directories: Vec::new(),
            theme: "dark".to_string(),
            sidebar_visible: true,
            show_decorations: true,
        }
    }
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub config: Mutex<config::FramePinConfig>,
    pub current_directory: Mutex<Option<PathBuf>>,
    pub modified_files: Mutex<Vec<String>>,
    pub watcher: Mutex<Option<RecommendedWatcher>>,
}

fn validate_allowed_base(allowed_base: Option<&str>) -> Result<Option<PathBuf>, String> {
    match allowed_base {
        Some(base) if !base.trim().is_empty() => Ok(Some(PathBuf::from(base))),
        _ => Ok(None),
    }
}

fn is_ignored_watch_path(path: &Path) -> bool {
    if path
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("session.json"))
    {
        return true;
    }

    path.components().any(|component| {
        component
            .as_os_str()
            .to_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(".exports"))
    })
}

fn is_watched_asset_extension(path: &Path) -> bool {
    matches!(
        security::classify_allowed_file(path),
        Ok(security::AllowedFileKind::Excalidraw | security::AllowedFileKind::Image)
    )
}

#[tauri::command]
async fn get_portable_paths(state: State<'_, AppState>) -> Result<config::PortablePathsPayload, String> {
    let paths = config::ensure_portable_layout(&state.data_dir)?;
    Ok(config::PortablePathsPayload::from(&paths))
}

#[tauri::command]
async fn get_app_config(state: State<'_, AppState>) -> Result<config::FramePinConfig, String> {
    let cfg = state
        .config
        .lock()
        .map_err(|_| "Failed to lock config state".to_string())?
        .clone();
    Ok(cfg)
}

#[tauri::command]
async fn save_app_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: config::FramePinConfig,
) -> Result<(), String> {
    let (prev_on_top, merged) = {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        let prev = guard.always_on_top;
        let merged = config::merge_frontend_config(&guard, config);
        *guard = merged.clone();
        (prev, merged)
    };

    config::save_config(&state.data_dir, &merged)?;

    if prev_on_top != merged.always_on_top {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_always_on_top(merged.always_on_top);
        }
    }

    let recent_dirs: Vec<String> = merged.recent_projects.iter().map(|p| p.path.clone()).collect();
    let _ = menu::update_recent_directories_menu(&app, recent_dirs);

    Ok(())
}

#[tauri::command]
async fn set_always_on_top(
    app: AppHandle,
    state: State<'_, AppState>,
    always_on_top: bool,
) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("No main window")?;
    window
        .set_always_on_top(always_on_top)
        .map_err(|e| e.to_string())?;

    let cfg_snapshot = {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        guard.always_on_top = always_on_top;
        guard.clone()
    };

    config::save_config(&state.data_dir, &cfg_snapshot)?;
    Ok(())
}

#[tauri::command]
async fn get_always_on_top(state: State<'_, AppState>) -> Result<bool, String> {
    let guard = state
        .config
        .lock()
        .map_err(|_| "Failed to lock config state".to_string())?;
    Ok(guard.always_on_top)
}

#[tauri::command]
async fn open_in_explorer(_app: AppHandle, path: String) -> Result<(), String> {
    let target = Path::new(&path);
    let validated = security::validate_path(target, None)?;
    let clean = security::clean_windows_path(&validated);

    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer");
        if validated.is_file() {
            cmd.arg(format!("/select,{}", clean));
        } else {
            cmd.arg(&clean);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
        return Ok(());
    }

    #[cfg(not(target_os = "windows"))]
    {
        use tauri_plugin_opener::OpenerExt;
        _app.opener()
            .open_path(clean, None::<&str>)
            .map_err(|e| format!("Failed to open path: {}", e))?;
        Ok(())
    }
}

#[tauri::command]
async fn read_json_file(file_path: String, allowed_base: Option<String>) -> Result<String, String> {
    let base = validate_allowed_base(allowed_base.as_deref())?;
    let validated = security::validate_path(Path::new(&file_path), base.as_deref())?;
    match security::classify_allowed_file(&validated)? {
        security::AllowedFileKind::Json => {}
        _ => return Err("Expected a .json file".to_string()),
    }
    fs::read_to_string(&validated).map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_json_file(
    file_path: String,
    content: String,
    allowed_base: Option<String>,
) -> Result<String, String> {
    let _: serde_json::Value =
        serde_json::from_str(&content).map_err(|e| format!("Invalid JSON content: {}", e))?;

    let base = validate_allowed_base(allowed_base.as_deref())?;
    let validated = security::validate_target_path(Path::new(&file_path), base.as_deref())?;
    match security::classify_allowed_file(&validated)? {
        security::AllowedFileKind::Json => {}
        _ => return Err("Expected a .json file".to_string()),
    }

    if let Some(parent) = validated.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let tmp_path = validated.with_extension("json.tmp");
    fs::write(&tmp_path, &content).map_err(|e| e.to_string())?;
    if fs::rename(&tmp_path, &validated).is_err() {
        fs::write(&validated, &content).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(security::clean_windows_path(&validated))
}

#[tauri::command]
async fn read_binary_file(
    file_path: String,
    allowed_base: Option<String>,
) -> Result<Vec<u8>, String> {
    let base = validate_allowed_base(allowed_base.as_deref())?;
    let validated = security::validate_path(Path::new(&file_path), base.as_deref())?;
    match security::classify_allowed_file(&validated)? {
        security::AllowedFileKind::Image => {}
        _ => return Err("Expected an image file (.png, .jpg, .jpeg, .webp)".to_string()),
    }
    fs::read(&validated).map_err(|e| e.to_string())
}

#[tauri::command]
async fn write_binary_file(
    file_path: String,
    data: Vec<u8>,
    allowed_base: Option<String>,
) -> Result<String, String> {
    let base = validate_allowed_base(allowed_base.as_deref())?;
    let validated = security::validate_target_path(Path::new(&file_path), base.as_deref())?;
    match security::classify_allowed_file(&validated)? {
        security::AllowedFileKind::Image => {}
        _ => return Err("Expected an image file (.png, .jpg, .jpeg, .webp)".to_string()),
    }

    if let Some(parent) = validated.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::write(&validated, data).map_err(|e| e.to_string())?;
    Ok(security::clean_windows_path(&validated))
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAssetsPayload {
    pub images: Vec<String>,
    pub excalidraw_files: Vec<String>,
}

fn upsert_recent_project(cfg: &mut config::FramePinConfig, proj: &config::ProjectRef) {
    cfg.recent_projects
        .retain(|p| !p.path.eq_ignore_ascii_case(&proj.path));
    cfg.recent_projects.insert(0, proj.clone());
    if cfg.recent_projects.len() > 15 {
        cfg.recent_projects.truncate(15);
    }
}

fn unique_filename_in_dir(dir: &Path, desired_name: &str) -> Result<PathBuf, String> {
    let sanitized = security::safe_path_join(dir, desired_name)?;
    if !sanitized.exists() {
        return Ok(sanitized);
    }

    let stem = sanitized
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "Invalid filename".to_string())?
        .to_string();
    let ext = sanitized
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| format!(".{}", e))
        .unwrap_or_default();

    for counter in 1..=500 {
        let candidate = dir.join(format!("{}-{}{}", stem, counter, ext));
        if !candidate.exists() {
            return Ok(candidate);
        }
    }

    Err("Could not find unique filename in directory".to_string())
}

fn scan_project_assets_impl(project_dir: &Path) -> Result<ProjectAssetsPayload, String> {
    let validated = security::validate_path(project_dir, None)?;
    if !validated.is_dir() {
        return Err("Project path is not a directory".to_string());
    }

    let mut images = Vec::new();
    let mut excalidraw_files = Vec::new();

    for entry in fs::read_dir(&validated)
        .map_err(|e| format!("Failed to read project directory: {}", e))?
        .flatten()
    {
        let path = entry.path();
        if !path.is_file() || is_hidden_path(&path) {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.eq_ignore_ascii_case("session.json") {
            continue;
        }
        match security::classify_allowed_file(&path) {
            Ok(security::AllowedFileKind::Image) => images.push(name.to_string()),
            Ok(security::AllowedFileKind::Excalidraw) => excalidraw_files.push(name.to_string()),
            _ => {}
        }
    }

    images.sort();
    excalidraw_files.sort();
    Ok(ProjectAssetsPayload {
        images,
        excalidraw_files,
    })
}

fn import_image_to_project_impl(
    source_path: &Path,
    project_dir: &Path,
    target_name: Option<&str>,
) -> Result<String, String> {
    let validated_src = security::validate_path(source_path, None)?;
    let validated_proj = security::validate_path(project_dir, None)?;
    if !validated_proj.is_dir() {
        return Err("Project path is not a directory".to_string());
    }
    match security::classify_allowed_file(&validated_src)? {
        security::AllowedFileKind::Image => {}
        _ => return Err("Only .png, .jpg, .jpeg, or .webp images can be imported".to_string()),
    }

    if let Some(src_parent) = validated_src.parent() {
        if src_parent == validated_proj {
            let existing_name = validated_src
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or_else(|| "Invalid source filename".to_string())?;
            return Ok(existing_name.to_string());
        }
    }

    let desired_name = match target_name {
        Some(name) if !name.trim().is_empty() => name.trim().to_string(),
        _ => validated_src
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid source filename".to_string())?
            .to_string(),
    };

    let dst_path = unique_filename_in_dir(&validated_proj, &desired_name)?;
    fs::copy(&validated_src, &dst_path)
        .map_err(|e| format!("Failed to copy image into project: {}", e))?;

    let final_name = dst_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Failed to resolve imported filename".to_string())?;
    Ok(final_name.to_string())
}

fn copy_file_in_project_impl(
    project_dir: &Path,
    src_name: &str,
    dst_name: &str,
) -> Result<String, String> {
    let validated_proj = security::validate_path(project_dir, None)?;
    let src_path = security::validate_path(&validated_proj.join(src_name), Some(&validated_proj))?;
    match security::classify_allowed_file(&src_path)? {
        security::AllowedFileKind::Excalidraw | security::AllowedFileKind::Image => {}
        security::AllowedFileKind::Json => {
            return Err("Refusing to copy .json metadata file".to_string());
        }
    }

    let dst_path = unique_filename_in_dir(&validated_proj, dst_name)?;
    fs::copy(&src_path, &dst_path).map_err(|e| format!("Failed to duplicate file: {}", e))?;

    let final_name = dst_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid destination filename".to_string())?;
    Ok(final_name.to_string())
}

fn delete_slide_files_impl(
    project_dir: &Path,
    excalidraw_file: Option<&str>,
    base_image: Option<&str>,
    delete_base_image: bool,
    export_stem: &str,
) -> Result<(), String> {
    let validated_proj = security::validate_path(project_dir, None)?;

    if let Some(ex_name) = excalidraw_file.filter(|s| !s.trim().is_empty()) {
        let candidate = validated_proj.join(ex_name);
        if candidate.exists() {
            let validated_ex = security::validate_path(&candidate, Some(&validated_proj))?;
            security::validate_excalidraw_file(&validated_ex)?;
            let _ = fs::remove_file(&validated_ex);
        }
    }

    let clean_stem = export_stem
        .trim()
        .replace('/', "_")
        .replace('\\', "_")
        .replace("..", "_");
    if !clean_stem.is_empty() {
        let exports_dir = validated_proj.join(".exports");
        let export_candidates = [
            exports_dir.join(format!("{}.png", clean_stem)),
            exports_dir.join(format!("{}_pins.png", clean_stem)),
            exports_dir
                .join("thumbs")
                .join(format!("{}.thumb.png", clean_stem)),
        ];
        for export_path in export_candidates {
            if export_path.exists() {
                if let Ok(validated_exp) = security::validate_path(&export_path, Some(&validated_proj)) {
                    let _ = fs::remove_file(validated_exp);
                }
            }
        }
    }

    if delete_base_image {
        if let Some(img_name) = base_image.filter(|s| !s.trim().is_empty()) {
            let candidate = validated_proj.join(img_name);
            if candidate.exists() {
                let validated_img = security::validate_path(&candidate, Some(&validated_proj))?;
                if matches!(
                    security::classify_allowed_file(&validated_img),
                    Ok(security::AllowedFileKind::Image)
                ) {
                    let _ = fs::remove_file(&validated_img);
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
async fn list_projects(state: State<'_, AppState>) -> Result<Vec<config::ProjectRef>, String> {
    let portable = config::ensure_portable_layout(&state.data_dir)?;
    let mut result: Vec<config::ProjectRef> = Vec::new();

    if let Ok(entries) = fs::read_dir(&portable.projects_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() && !is_hidden_path(&path) {
                let name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Project")
                    .to_string();
                let clean = security::clean_windows_path(&path);
                result.push(config::ProjectRef {
                    name,
                    path: clean,
                    is_linked: false,
                });
            }
        }
    }

    result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    let linked = {
        let guard = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        guard.linked_projects.clone()
    };

    for proj in linked {
        let p = Path::new(&proj.path);
        if p.is_dir()
            && !result
                .iter()
                .any(|existing| existing.path.eq_ignore_ascii_case(&proj.path))
        {
            result.push(config::ProjectRef {
                name: proj.name,
                path: security::clean_windows_path(p),
                is_linked: true,
            });
        }
    }

    Ok(result)
}

#[tauri::command]
async fn create_project(
    app: AppHandle,
    name: String,
    state: State<'_, AppState>,
) -> Result<config::ProjectRef, String> {
    let portable = config::ensure_portable_layout(&state.data_dir)?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Project name cannot be empty".to_string());
    }

    let proj_dir = unique_filename_in_dir(&portable.projects_dir, trimmed)?;
    fs::create_dir_all(&proj_dir).map_err(|e| format!("Failed to create project folder: {}", e))?;

    let final_name = proj_dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(trimmed)
        .to_string();

    let session_path = proj_dir.join("session.json");
    let default_session = serde_json::json!({
        "version": 1,
        "projectName": final_name,
        "slides": [],
        "ignoredFiles": []
    });
    let session_str = serde_json::to_string_pretty(&default_session)
        .map_err(|e| format!("Failed to serialize session: {}", e))?;
    fs::write(&session_path, session_str)
        .map_err(|e| format!("Failed to create session.json: {}", e))?;

    let clean_path = security::clean_windows_path(&proj_dir);
    let proj_ref = config::ProjectRef {
        name: final_name,
        path: clean_path.clone(),
        is_linked: false,
    };

    let (cfg_snapshot, recent_dirs) = {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        guard.active_project_path = Some(clean_path);
        upsert_recent_project(&mut guard, &proj_ref);
        let recents: Vec<String> = guard.recent_projects.iter().map(|p| p.path.clone()).collect();
        (guard.clone(), recents)
    };

    config::save_config(&state.data_dir, &cfg_snapshot)?;
    let _ = menu::update_recent_directories_menu(&app, recent_dirs);

    Ok(proj_ref)
}

#[tauri::command]
async fn link_project_folder(
    app: AppHandle,
    path: String,
    state: State<'_, AppState>,
) -> Result<config::ProjectRef, String> {
    let validated = security::validate_path(Path::new(&path), None)?;
    if !validated.is_dir() {
        return Err("Selected path is not a directory".to_string());
    }

    let portable = config::ensure_portable_layout(&state.data_dir)?;
    let canonical_internal = portable
        .projects_dir
        .canonicalize()
        .unwrap_or_else(|_| portable.projects_dir.clone());
    let is_linked = !validated.starts_with(&canonical_internal);
    let clean_path = security::clean_windows_path(&validated);
    let name = validated
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Linked Project")
        .to_string();

    let proj_ref = config::ProjectRef {
        name,
        path: clean_path.clone(),
        is_linked,
    };

    let (cfg_snapshot, recent_dirs) = {
        let mut guard = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        guard.active_project_path = Some(clean_path);
        if is_linked
            && !guard
                .linked_projects
                .iter()
                .any(|p| p.path.eq_ignore_ascii_case(&proj_ref.path))
        {
            guard.linked_projects.push(proj_ref.clone());
        }
        upsert_recent_project(&mut guard, &proj_ref);
        let recents: Vec<String> = guard.recent_projects.iter().map(|p| p.path.clone()).collect();
        (guard.clone(), recents)
    };

    config::save_config(&state.data_dir, &cfg_snapshot)?;
    let _ = menu::update_recent_directories_menu(&app, recent_dirs);

    Ok(proj_ref)
}

#[tauri::command]
async fn list_project_assets(project_dir: String) -> Result<ProjectAssetsPayload, String> {
    scan_project_assets_impl(Path::new(&project_dir))
}

#[tauri::command]
async fn import_image_to_project(
    source_path: String,
    project_dir: String,
    target_name: Option<String>,
) -> Result<String, String> {
    import_image_to_project_impl(
        Path::new(&source_path),
        Path::new(&project_dir),
        target_name.as_deref(),
    )
}

#[tauri::command]
async fn copy_file_in_project(
    project_dir: String,
    src_name: String,
    dst_name: String,
) -> Result<String, String> {
    copy_file_in_project_impl(Path::new(&project_dir), &src_name, &dst_name)
}

#[tauri::command]
async fn delete_slide_files(
    project_dir: String,
    excalidraw_file: Option<String>,
    base_image: Option<String>,
    delete_base_image: bool,
    export_stem: String,
) -> Result<(), String> {
    delete_slide_files_impl(
        Path::new(&project_dir),
        excalidraw_file.as_deref(),
        base_image.as_deref(),
        delete_base_image,
        &export_stem,
    )
}

#[tauri::command]
async fn rename_slide_files(
    project_dir: String,
    old_excalidraw: Option<String>,
    new_excalidraw: Option<String>,
    old_export_stem: String,
    new_export_stem: String,
) -> Result<(), String> {
    let validated_proj = security::validate_path(Path::new(&project_dir), None)?;

    if let (Some(old_name), Some(new_name)) = (
        old_excalidraw.filter(|s| !s.trim().is_empty()),
        new_excalidraw.filter(|s| !s.trim().is_empty()),
    ) {
        let old_path = validated_proj.join(&old_name);
        if old_path.exists() {
            let validated_old = security::validate_path(&old_path, Some(&validated_proj))?;
            security::validate_excalidraw_file(&validated_old)?;
            let mut target_name = new_name;
            if !target_name.to_ascii_lowercase().ends_with(".excalidraw") {
                target_name.push_str(".excalidraw");
            }
            let target_path = security::safe_path_join(&validated_proj, &target_name)?;
            if target_path != validated_old && !target_path.exists() {
                fs::rename(&validated_old, &target_path)
                    .map_err(|e| format!("Failed to rename slide file: {}", e))?;
            }
        }
    }

    let old_stem = old_export_stem
        .trim()
        .replace('/', "_")
        .replace('\\', "_")
        .replace("..", "_");
    let new_stem = new_export_stem
        .trim()
        .replace('/', "_")
        .replace('\\', "_")
        .replace("..", "_");
    if !old_stem.is_empty() && !new_stem.is_empty() && old_stem != new_stem {
        let thumbs_dir = validated_proj.join(".exports").join("thumbs");
        let old_thumb = thumbs_dir.join(format!("{}.thumb.png", old_stem));
        let new_thumb = thumbs_dir.join(format!("{}.thumb.png", new_stem));
        if old_thumb.exists() && !new_thumb.exists() {
            let _ = fs::rename(old_thumb, new_thumb);
        }
    }

    Ok(())
}

#[tauri::command]
async fn file_exists(file_path: String, allowed_base: Option<String>) -> Result<bool, String> {
    let base = validate_allowed_base(allowed_base.as_deref())?;
    let path = Path::new(&file_path);
    if security::validate_target_path(path, base.as_deref()).is_err() {
        return Err("Invalid or disallowed file path".to_string());
    }
    Ok(path.exists())
}

#[tauri::command]
async fn select_directory(app: AppHandle) -> Result<Option<String>, String> {
    use std::sync::mpsc;
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = mpsc::channel();

    app.dialog().file().pick_folder(move |path| {
        let _ = tx.send(path);
    });

    match rx.recv() {
        Ok(Some(path)) => Ok(Some(security::clean_windows_path_str(&path.to_string()))),
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
async fn list_excalidraw_files(directory: String) -> Result<Vec<ExcalidrawFile>, String> {
    let path = Path::new(&directory);

    if !path.exists() {
        return Err("Directory does not exist".to_string());
    }

    let mut files = Vec::new();
    collect_excalidraw_files_recursive(path, &mut files)?;
    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

#[tauri::command]
async fn get_file_tree(directory: String) -> Result<Vec<FileTreeNode>, String> {
    let path = Path::new(&directory);

    if !path.exists() {
        return Err("Directory does not exist".to_string());
    }

    let mut tree = Vec::new();
    build_file_tree(path, &mut tree)?;
    tree.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.cmp(&b.name),
    });
    Ok(tree)
}

fn collect_excalidraw_files_recursive(
    dir: &Path,
    files: &mut Vec<ExcalidrawFile>,
) -> Result<(), String> {
    match fs::read_dir(dir) {
        Ok(entries) => {
            for entry in entries.flatten() {
                let path = entry.path();
                if is_hidden_path(&path) {
                    continue;
                }

                if path.is_file() {
                    if let Some(extension) = path.extension() {
                        if extension == "excalidraw" {
                            if let Some(file_name) = path.file_name() {
                                files.push(ExcalidrawFile {
                                    name: file_name.to_string_lossy().to_string(),
                                    path: security::clean_windows_path(&path),
                                    modified: false,
                                });
                            }
                        }
                    }
                } else if path.is_dir() {
                    collect_excalidraw_files_recursive(&path, files)?;
                }
            }
        }
        Err(e) => return Err(e.to_string()),
    }
    Ok(())
}

fn is_hidden_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.starts_with('.'))
}

fn build_file_tree(dir: &Path, tree: &mut Vec<FileTreeNode>) -> Result<(), String> {
    match fs::read_dir(dir) {
        Ok(entries) => {
            for entry in entries.flatten() {
                let path = entry.path();
                if is_hidden_path(&path) {
                    continue;
                }

                let name = path
                    .file_name()
                    .ok_or("Invalid file name")?
                    .to_string_lossy()
                    .to_string();

                if path.is_dir() {
                    let mut children = Vec::new();
                    build_file_tree(&path, &mut children)?;

                    children.sort_by(|a, b| match (a.is_directory, b.is_directory) {
                        (true, false) => std::cmp::Ordering::Less,
                        (false, true) => std::cmp::Ordering::Greater,
                        _ => a.name.cmp(&b.name),
                    });

                    tree.push(FileTreeNode {
                        name,
                        path: security::clean_windows_path(&path),
                        is_directory: true,
                        modified: false,
                        children: Some(children),
                    });
                } else if path.is_file() {
                    if let Some(extension) = path.extension() {
                        if extension == "excalidraw" {
                            tree.push(FileTreeNode {
                                name,
                                path: security::clean_windows_path(&path),
                                is_directory: false,
                                modified: false,
                                children: None,
                            });
                        }
                    }
                }
            }
        }
        Err(e) => return Err(e.to_string()),
    }
    Ok(())
}

#[tauri::command]
async fn read_file(file_path: String) -> Result<String, String> {
    Ok(read_excalidraw_file_with_hash(&file_path)?.content)
}

#[tauri::command]
async fn read_file_with_hash(file_path: String) -> Result<FileContent, String> {
    read_excalidraw_file_with_hash(&file_path)
}

#[tauri::command]
async fn hash_file_content(file_path: String) -> Result<String, String> {
    let path = Path::new(&file_path);
    let validated_path = security::validate_path(path, None)?;

    security::validate_excalidraw_file(&validated_path)?;
    let content = fs::read_to_string(&validated_path).map_err(|e| e.to_string())?;

    Ok(blake3_hash(&content))
}

fn read_excalidraw_file_with_hash(file_path: &str) -> Result<FileContent, String> {
    let path = Path::new(file_path);
    let validated_path = security::validate_path(path, None)?;

    security::validate_excalidraw_file(&validated_path)?;
    let content = fs::read_to_string(&validated_path).map_err(|e| e.to_string())?;

    security::validate_excalidraw_content(&content)?;

    Ok(FileContent {
        content_hash: blake3_hash(&content),
        content,
    })
}

fn blake3_hash(content: &str) -> String {
    blake3::hash(content.as_bytes()).to_hex().to_string()
}

#[tauri::command]
async fn save_file(file_path: String, content: String) -> Result<String, String> {
    let path = Path::new(&file_path);
    let validated_path = security::validate_target_path(path, None)?;

    security::validate_excalidraw_file(&validated_path)?;
    security::validate_excalidraw_content(&content)?;

    if let Some(parent) = validated_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::write(&validated_path, content).map_err(|e| e.to_string())?;

    let saved_content = fs::read_to_string(&validated_path).map_err(|e| e.to_string())?;

    Ok(blake3_hash(&saved_content))
}

#[tauri::command]
async fn save_file_as(app: AppHandle, content: String) -> Result<Option<String>, String> {
    use std::sync::mpsc;
    use tauri_plugin_dialog::DialogExt;

    let (tx, rx) = mpsc::channel();

    app.dialog()
        .file()
        .add_filter("Excalidraw", &["excalidraw"])
        .set_title("Save As")
        .save_file(move |path| {
            let _ = tx.send(path);
        });

    match rx.recv() {
        Ok(Some(path)) => {
            let path_str = security::clean_windows_path_str(&path.to_string());
            match fs::write(&path_str, content) {
                Ok(_) => Ok(Some(path_str)),
                Err(e) => Err(e.to_string()),
            }
        }
        Ok(None) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Creates a new folder in the specified directory
#[tauri::command]
async fn create_new_folder(directory: String, folder_name: String) -> Result<String, String> {
    let dir_path = Path::new(&directory);
    let validated_dir = security::validate_path(dir_path, None)?;

    if !validated_dir.is_dir() {
        return Err(format!("Path is not a directory: {}", directory));
    }

    let mut path = security::safe_path_join(&validated_dir, &folder_name)?;

    if path.exists() {
        let mut counter = 1;
        let base_name = folder_name.trim_end_matches('/').to_string();

        loop {
            let new_name = format!("{}-{}", base_name, counter);
            path = security::safe_path_join(&validated_dir, &new_name)?;

            if !path.exists() {
                break;
            }
            counter += 1;

            if counter > 100 {
                return Err("Could not find unique folder name".to_string());
            }
        }
    }

    match fs::create_dir(&path) {
        Ok(_) => {
            if !path.exists() || !path.is_dir() {
                return Err("Folder creation verification failed".to_string());
            }
            Ok(security::clean_windows_path(&path))
        }
        Err(e) => Err(format!("Failed to create folder: {}", e)),
    }
}

#[tauri::command]
async fn create_new_file(directory: String, file_name: String) -> Result<String, String> {
    let dir_path = Path::new(&directory);
    let validated_dir = security::validate_path(dir_path, None)?;

    if !validated_dir.is_dir() {
        return Err(format!("Path is not a directory: {}", directory));
    }

    let final_file_name = if file_name.ends_with(".excalidraw") {
        file_name
    } else {
        format!("{}.excalidraw", file_name)
    };

    let mut path = security::safe_path_join(&validated_dir, &final_file_name)?;

    if path.exists() {
        let mut counter = 1;
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or("Invalid file name")?
            .to_string();

        let base_stem = if stem.ends_with(".excalidraw") {
            stem.trim_end_matches(".excalidraw").to_string()
        } else {
            stem
        };

        loop {
            let new_name = format!("{}-{}.excalidraw", base_stem, counter);
            path = validated_dir.join(&new_name);

            if !path.exists() {
                break;
            }
            counter += 1;

            if counter > 100 {
                return Err("Could not find unique file name".to_string());
            }
        }
    }

    let default_content = serde_json::json!({
        "type": "excalidraw",
        "version": 2,
        "source": "FramePin",
        "elements": [],
        "appState": {
            "gridSize": null,
            "viewBackgroundColor": "#ffffff"
        },
        "files": {}
    });

    let content_str = serde_json::to_string_pretty(&default_content)
        .map_err(|e| format!("Failed to serialize content: {}", e))?;

    fs::write(&path, &content_str).map_err(|e| format!("Failed to create file: {}", e))?;

    if !path.exists() {
        return Err("File creation verification failed".to_string());
    }

    Ok(security::clean_windows_path(&path))
}

#[tauri::command]
async fn get_preferences(state: State<'_, AppState>) -> Result<Preferences, String> {
    let cfg = state
        .config
        .lock()
        .map_err(|_| "Failed to lock config state".to_string())?
        .clone();

    Ok(Preferences {
        last_directory: cfg.active_project_path,
        recent_directories: cfg.recent_projects.into_iter().map(|p| p.path).collect(),
        theme: cfg.theme,
        sidebar_visible: cfg.sidebar_visible,
        show_decorations: cfg.show_decorations,
    })
}

#[tauri::command]
async fn rename_file(old_path: String, new_name: String) -> Result<String, String> {
    let old_path_ref = Path::new(&old_path);
    let validated_old = security::validate_path(old_path_ref, None)?;

    if !validated_old.exists() {
        return Err("File does not exist".to_string());
    }

    security::validate_excalidraw_file(&validated_old)?;

    let parent = validated_old.parent().ok_or("Invalid file path")?;
    let new_path = security::safe_path_join(parent, &new_name)?;

    let new_path = if new_path.extension() != Some(std::ffi::OsStr::new("excalidraw")) {
        new_path.with_extension("excalidraw")
    } else {
        new_path
    };

    if new_path.exists() && new_path != validated_old {
        return Err("A file with that name already exists".to_string());
    }

    fs::rename(&validated_old, &new_path).map_err(|e| format!("Failed to rename file: {}", e))?;

    Ok(security::clean_windows_path(&new_path))
}

#[tauri::command]
async fn rename_folder(old_path: String, new_name: String) -> Result<String, String> {
    let old_path_ref = Path::new(&old_path);
    let validated_old = security::validate_path(old_path_ref, None)?;

    if !validated_old.exists() {
        return Err("Folder does not exist".to_string());
    }

    if !validated_old.is_dir() {
        return Err("Path is not a folder".to_string());
    }

    let parent = validated_old.parent().ok_or("Invalid folder path")?;
    let new_path = security::safe_path_join(parent, &new_name)?;

    if new_path.exists() && new_path != validated_old {
        return Err("A folder or file with that name already exists".to_string());
    }

    fs::rename(&validated_old, &new_path)
        .map_err(|e| format!("Failed to rename folder: {}", e))?;

    Ok(security::clean_windows_path(&new_path))
}

#[tauri::command]
async fn delete_file(file_path: String) -> Result<(), String> {
    let path = Path::new(&file_path);
    let validated_path = security::validate_path(path, None)?;

    if !validated_path.exists() {
        return Err("File does not exist".to_string());
    }

    match security::classify_allowed_file(&validated_path)? {
        security::AllowedFileKind::Excalidraw | security::AllowedFileKind::Image => {}
        security::AllowedFileKind::Json => {
            return Err("Refusing to delete .json metadata file via delete_file".to_string());
        }
    }

    fs::remove_file(&validated_path).map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
async fn delete_folder(folder_path: String) -> Result<(), String> {
    let path = Path::new(&folder_path);
    let validated_path = security::validate_path(path, None)?;

    if !validated_path.exists() {
        return Err("Folder does not exist".to_string());
    }

    if !validated_path.is_dir() {
        return Err("Path is not a folder".to_string());
    }

    fs::remove_dir_all(&validated_path)
        .map_err(|e| format!("Failed to delete folder: {}", e))?;

    Ok(())
}

#[tauri::command]
async fn save_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    preferences: Preferences,
) -> Result<(), String> {
    let cfg_snapshot = {
        let mut cfg = state
            .config
            .lock()
            .map_err(|_| "Failed to lock config state".to_string())?;
        cfg.active_project_path = preferences.last_directory.clone();
        cfg.recent_projects = preferences
            .recent_directories
            .iter()
            .map(|dir| {
                let name = Path::new(dir)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(dir)
                    .to_string();
                let is_linked = cfg
                    .linked_projects
                    .iter()
                    .any(|p| p.path.eq_ignore_ascii_case(dir));
                config::ProjectRef {
                    name,
                    path: dir.clone(),
                    is_linked,
                }
            })
            .collect();
        cfg.theme = preferences.theme.clone();
        cfg.sidebar_visible = preferences.sidebar_visible;
        cfg.show_decorations = preferences.show_decorations;
        cfg.clone()
    };

    config::save_config(&state.data_dir, &cfg_snapshot)?;
    let _ = menu::update_recent_directories_menu(&app, preferences.recent_directories);

    Ok(())
}

#[tauri::command]
async fn set_menu_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("No main window")?;
    if visible {
        let menu = menu::create_menu(&app).map_err(|e| e.to_string())?;
        window.set_menu(menu).map_err(|e| e.to_string())?;
    } else {
        window.remove_menu().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn set_decorations(app: AppHandle, visible: bool) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("No main window")?;
    window.set_decorations(visible).map_err(|e| e.to_string())?;
    if visible {
        let menu = menu::create_menu(&app).map_err(|e| e.to_string())?;
        window.set_menu(menu).map_err(|e| e.to_string())?;
    } else {
        window.remove_menu().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn force_close_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(cfg) = state.config.lock() {
        let _ = config::save_config(&state.data_dir, &cfg);
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn watch_directory(
    app: AppHandle,
    directory: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let path = security::validate_path(Path::new(&directory), None)?;

    {
        let mut current_dir = state
            .current_directory
            .lock()
            .map_err(|_| "Failed to lock current directory".to_string())?;
        *current_dir = Some(path.clone());
    }

    let app_handle = app.clone();
    let (tx, rx) = std::sync::mpsc::channel();

    let mut watcher = notify::recommended_watcher(tx).map_err(|e| e.to_string())?;
    watcher
        .watch(&path, RecursiveMode::NonRecursive)
        .map_err(|e| e.to_string())?;

    // Store watcher handle in AppState so it stays alive until replaced or app shutdown.
    {
        let mut guard = state
            .watcher
            .lock()
            .map_err(|_| "Failed to lock watcher state".to_string())?;
        *guard = Some(watcher);
    }

    std::thread::spawn(move || {
        loop {
            match rx.recv() {
                Ok(Ok(Event {
                    kind: EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(_),
                    paths,
                    ..
                })) => {
                    for changed_path in paths {
                        if is_ignored_watch_path(&changed_path) {
                            continue;
                        }
                        if is_watched_asset_extension(&changed_path) {
                            let clean = security::clean_windows_path(&changed_path);
                            let _ = app_handle.emit("file-system-change", &clean);
                        }
                    }
                }
                Ok(Err(e)) => eprintln!("Watch error: {:?}", e),
                Err(_) => break,
                _ => {}
            }
        }
    });

    Ok(())
}

fn collect_monitor_rects(window: &tauri::WebviewWindow) -> Vec<(i32, i32, u32, u32)> {
    window
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|m| {
            let pos = m.position();
            let size = m.size();
            (pos.x, pos.y, size.width, size.height)
        })
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let data_dir = config::resolve_data_dir()?;
            let portable = config::ensure_portable_layout(&data_dir)?;
            let mut cfg = config::load_config(&portable.data_dir);

            let active_valid = cfg
                .active_project_path
                .as_ref()
                .is_some_and(|p| Path::new(p).is_dir());
            if !active_valid {
                let default_proj = security::clean_windows_path(&portable.default_project_dir);
                cfg.active_project_path = Some(default_proj.clone());
                if !cfg
                    .recent_projects
                    .iter()
                    .any(|p| p.path.eq_ignore_ascii_case(&default_proj))
                {
                    cfg.recent_projects.insert(
                        0,
                        config::ProjectRef {
                            name: "Scratchpad".to_string(),
                            path: default_proj,
                            is_linked: false,
                        },
                    );
                }
                let _ = config::save_config(&portable.data_dir, &cfg);
            }

            let initial_on_top = cfg.always_on_top;
            let initial_bounds = cfg.window.clone();
            let initial_recent: Vec<String> =
                cfg.recent_projects.iter().map(|p| p.path.clone()).collect();

            app.manage(AppState {
                data_dir: portable.data_dir.clone(),
                config: Mutex::new(cfg),
                current_directory: Mutex::new(None),
                modified_files: Mutex::new(Vec::new()),
                watcher: Mutex::new(None),
            });

            let menu = menu::create_menu(app.handle())?;
            app.set_menu(menu)?;
            menu::setup_menu_event_handler(app.handle());
            let _ = menu::update_recent_directories_menu(app.handle(), initial_recent);

            let window = app.get_webview_window("main").unwrap();

            // Restore saved window bounds if visible on current monitors; otherwise center.
            let monitors = collect_monitor_rects(&window);
            if let Some(bounds) = initial_bounds {
                if config::is_bounds_visible_on_monitors(&bounds, &monitors) {
                    let _ = window.set_size(Size::Physical(PhysicalSize {
                        width: bounds.width,
                        height: bounds.height,
                    }));
                    let _ = window.set_position(Position::Physical(PhysicalPosition {
                        x: bounds.x,
                        y: bounds.y,
                    }));
                    if bounds.maximized {
                        let _ = window.maximize();
                    }
                } else {
                    let _ = window.center();
                }
            } else {
                let _ = window.center();
            }

            if initial_on_top {
                let _ = window.set_always_on_top(true);
            }

            let window_clone = window.clone();
            let app_handle = app.handle().clone();
            window.on_window_event(move |event| match event {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    if window_clone.is_minimized().unwrap_or(false) {
                        return;
                    }
                    let maximized = window_clone.is_maximized().unwrap_or(false);
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        if let Ok(mut cfg) = state.config.lock() {
                            if maximized {
                                if let Some(ref mut w) = cfg.window {
                                    w.maximized = true;
                                } else {
                                    cfg.window = Some(config::WindowBounds {
                                        maximized: true,
                                        ..Default::default()
                                    });
                                }
                            } else if let (Ok(pos), Ok(size)) =
                                (window_clone.outer_position(), window_clone.outer_size())
                            {
                                if size.width >= 800 && size.height >= 600 && pos.x > -30000 {
                                    cfg.window = Some(config::WindowBounds {
                                        x: pos.x,
                                        y: pos.y,
                                        width: size.width,
                                        height: size.height,
                                        maximized: false,
                                    });
                                }
                            }
                        }
                    }
                }
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        if let Ok(cfg) = state.config.lock() {
                            let _ = config::save_config(&state.data_dir, &cfg);
                        }
                    }
                    api.prevent_close();
                    let _ = window_clone.emit("check-unsaved-before-close", ());
                }
                _ => {}
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            create_project,
            link_project_folder,
            list_project_assets,
            import_image_to_project,
            copy_file_in_project,
            delete_slide_files,
            rename_slide_files,
            file_exists,
            get_portable_paths,
            get_app_config,
            save_app_config,
            set_always_on_top,
            get_always_on_top,
            open_in_explorer,
            read_json_file,
            write_json_file,
            read_binary_file,
            write_binary_file,
            select_directory,
            list_excalidraw_files,
            get_file_tree,
            read_file,
            read_file_with_hash,
            hash_file_content,
            save_file,
            save_file_as,
            create_new_file,
            create_new_folder,
            rename_file,
            rename_folder,
            delete_file,
            delete_folder,
            get_preferences,
            save_preferences,
            watch_directory,
            set_menu_visible,
            set_decorations,
            force_close_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod project_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("framepin_proj_test_{}_{}", label, nanos));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn scans_top_level_assets_and_ignores_exports_and_session() {
        let root = make_temp_dir("assets");
        fs::write(root.join("session.json"), "{}").unwrap();
        fs::write(root.join("01_intro.png"), [1, 2, 3]).unwrap();
        fs::write(root.join("02_beat.excalidraw"), "{}").unwrap();
        fs::write(root.join("notes.txt"), "ignore me").unwrap();

        let exports = root.join(".exports").join("thumbs");
        fs::create_dir_all(&exports).unwrap();
        fs::write(exports.join("01_intro.thumb.png"), [9, 9]).unwrap();
        fs::write(root.join(".exports").join("01_intro.png"), [8, 8]).unwrap();

        let assets = scan_project_assets_impl(&root).unwrap();
        assert_eq!(assets.images, vec!["01_intro.png".to_string()]);
        assert_eq!(assets.excalidraw_files, vec!["02_beat.excalidraw".to_string()]);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn imports_external_images_with_dedup_and_keeps_in_project_images() {
        let root = make_temp_dir("import");
        let project = root.join("proj");
        let external = root.join("external");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(&external).unwrap();

        let ext_img = external.join("shot.png");
        fs::write(&ext_img, [10, 20]).unwrap();

        let first = import_image_to_project_impl(&ext_img, &project, None).unwrap();
        assert_eq!(first, "shot.png");
        assert!(project.join("shot.png").exists());

        // Importing an external file with same name deduplicates instead of overwriting
        let second = import_image_to_project_impl(&ext_img, &project, None).unwrap();
        assert_eq!(second, "shot-1.png");
        assert!(project.join("shot-1.png").exists());

        // Importing an image already inside the project returns its name without duplicating
        let in_place =
            import_image_to_project_impl(&project.join("shot.png"), &project, None).unwrap();
        assert_eq!(in_place, "shot.png");
        assert!(!project.join("shot-2.png").exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn deletes_slide_files_while_preserving_linked_base_image_when_requested() {
        let root = make_temp_dir("delete");
        let project = root.join("linked_proj");
        let thumbs = project.join(".exports").join("thumbs");
        fs::create_dir_all(&thumbs).unwrap();

        let ex_file = project.join("01_shot.excalidraw");
        let img_file = project.join("01_shot.png");
        let exp_png = project.join(".exports").join("01_shot.png");
        let exp_pins = project.join(".exports").join("01_shot_pins.png");
        let thumb = thumbs.join("01_shot.thumb.png");

        fs::write(&ex_file, "{}").unwrap();
        fs::write(&img_file, [1, 2]).unwrap();
        fs::write(&exp_png, [3, 4]).unwrap();
        fs::write(&exp_pins, [5, 6]).unwrap();
        fs::write(&thumb, [7, 8]).unwrap();

        delete_slide_files_impl(
            &project,
            Some("01_shot.excalidraw"),
            Some("01_shot.png"),
            false,
            "01_shot",
        )
        .unwrap();

        assert!(!ex_file.exists());
        assert!(!exp_png.exists());
        assert!(!exp_pins.exists());
        assert!(!thumb.exists());
        assert!(img_file.exists());

        delete_slide_files_impl(&project, None, Some("01_shot.png"), true, "01_shot").unwrap();
        assert!(!img_file.exists());

        let _ = fs::remove_dir_all(&root);
    }
}
