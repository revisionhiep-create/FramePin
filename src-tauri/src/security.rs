use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AllowedFileKind {
    Excalidraw,
    Image,
    Json,
}

/// Strips Windows extended-length UNC prefixes (`\\?\` and `\\?\UNC\`) returned by canonicalize.
pub fn clean_windows_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    clean_windows_path_str(&raw)
}

pub fn clean_windows_path_str(raw: &str) -> String {
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", rest)
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw.to_string()
    }
}

fn has_parent_dir(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::ParentDir))
}

/// Classifies whether a file belongs to FramePin's expanded file-type allowlist.
pub fn classify_allowed_file(path: &Path) -> Result<AllowedFileKind, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .ok_or_else(|| "File has no extension".to_string())?;

    match ext.as_str() {
        "excalidraw" => Ok(AllowedFileKind::Excalidraw),
        "png" | "jpg" | "jpeg" | "webp" => Ok(AllowedFileKind::Image),
        "json" => Ok(AllowedFileKind::Json),
        _ => Err(format!(
            "Unsupported file extension: .{}. Allowed: .excalidraw, .png, .jpg, .jpeg, .webp, .json",
            ext
        )),
    }
}

/// Validates that an existing path is safe to access (no path traversal attacks).
pub fn validate_path(path: &Path, allowed_base: Option<&Path>) -> Result<PathBuf, String> {
    if has_parent_dir(path) {
        return Err("Path traversal detected: '..' segments are not allowed".to_string());
    }

    let canonical_path = path
        .canonicalize()
        .map_err(|e| format!("Failed to canonicalize path: {}", e))?;

    if let Some(base) = allowed_base {
        let canonical_base = base
            .canonicalize()
            .map_err(|e| format!("Failed to canonicalize base path: {}", e))?;

        if !canonical_path.starts_with(&canonical_base) {
            return Err("Path traversal detected: path is outside allowed directory".to_string());
        }
    }

    Ok(canonical_path)
}

/// Validates a target path that may not exist yet (e.g. `.exports/01_slide.png`) against an optional base directory.
pub fn validate_target_path(path: &Path, allowed_base: Option<&Path>) -> Result<PathBuf, String> {
    if has_parent_dir(path) {
        return Err("Path traversal detected: '..' segments are not allowed".to_string());
    }

    if path.exists() {
        return validate_path(path, allowed_base);
    }

    let abs_candidate = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map_err(|e| format!("Failed to resolve current directory: {}", e))?
            .join(path)
    };

    let mut suffix_parts: Vec<OsString> = Vec::new();
    let mut cursor = abs_candidate.as_path();

    let canonical_ancestor = loop {
        if cursor.exists() {
            break cursor
                .canonicalize()
                .map_err(|e| format!("Failed to canonicalize ancestor path: {}", e))?;
        }
        let name = cursor
            .file_name()
            .ok_or_else(|| "Target path has no existing ancestor directory".to_string())?;
        suffix_parts.push(name.to_os_string());
        cursor = cursor
            .parent()
            .ok_or_else(|| "Target path has no existing parent directory".to_string())?;
    };

    let mut resolved = canonical_ancestor;
    for part in suffix_parts.into_iter().rev() {
        resolved.push(part);
    }

    if let Some(base) = allowed_base {
        let canonical_base = base
            .canonicalize()
            .map_err(|e| format!("Failed to canonicalize base path: {}", e))?;

        if !resolved.starts_with(&canonical_base) {
            return Err("Path traversal detected: path is outside allowed directory".to_string());
        }
    }

    Ok(resolved)
}

/// Validates that a file has the expected .excalidraw extension (case-insensitive).
pub fn validate_excalidraw_file(path: &Path) -> Result<(), String> {
    match classify_allowed_file(path)? {
        AllowedFileKind::Excalidraw => Ok(()),
        _ => Err(format!(
            "Invalid file extension: expected .excalidraw, got {}",
            path.display()
        )),
    }
}

/// Validates JSON content to ensure it's a valid Excalidraw file
pub fn validate_excalidraw_content(content: &str) -> Result<(), String> {
    let json: serde_json::Value =
        serde_json::from_str(content).map_err(|e| format!("Invalid JSON: {}", e))?;

    let obj = json.as_object().ok_or("Content is not a JSON object")?;

    match obj.get("type") {
        Some(t) if t == "excalidraw" => {}
        Some(t) => {
            return Err(format!(
                "Invalid type field: expected 'excalidraw', got {:?}",
                t
            ));
        }
        None => return Err("Missing required 'type' field".to_string()),
    }

    match obj.get("version") {
        Some(v) if v.is_number() => {}
        Some(_) => return Err("Version field must be a number".to_string()),
        None => return Err("Missing required 'version' field".to_string()),
    }

    match obj.get("elements") {
        Some(e) if e.is_array() => {}
        Some(_) => return Err("Elements field must be an array".to_string()),
        None => return Err("Missing required 'elements' field".to_string()),
    }

    Ok(())
}

/// Safely joins a filename to a directory path
pub fn safe_path_join(base: &Path, file_name: &str) -> Result<PathBuf, String> {
    let clean_name = file_name
        .trim()
        .replace('/', "_")
        .replace('\\', "_")
        .replace("..", "_");

    if clean_name.is_empty() || clean_name == "." {
        return Err("Invalid filename".to_string());
    }

    Ok(base.join(clean_name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("framepin_sec_test_{}_{}", label, nanos));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cleans_windows_unc_prefixes() {
        assert_eq!(
            clean_windows_path(Path::new(r"\\?\C:\Users\revis\art\FramePin\file.png")),
            r"C:\Users\revis\art\FramePin\file.png"
        );
        assert_eq!(
            clean_windows_path(Path::new(r"\\?\UNC\server\share\img.png")),
            r"\\server\share\img.png"
        );
        assert_eq!(
            clean_windows_path(Path::new(r"C:\Users\revis\file.excalidraw")),
            r"C:\Users\revis\file.excalidraw"
        );
    }

    #[test]
    fn classifies_allowed_and_rejected_extensions() {
        assert_eq!(
            classify_allowed_file(Path::new("01_slide.excalidraw")).unwrap(),
            AllowedFileKind::Excalidraw
        );
        assert_eq!(
            classify_allowed_file(Path::new("frame.PNG")).unwrap(),
            AllowedFileKind::Image
        );
        assert_eq!(
            classify_allowed_file(Path::new("ref.jpg")).unwrap(),
            AllowedFileKind::Image
        );
        assert_eq!(
            classify_allowed_file(Path::new("ref.jpeg")).unwrap(),
            AllowedFileKind::Image
        );
        assert_eq!(
            classify_allowed_file(Path::new("ref.webp")).unwrap(),
            AllowedFileKind::Image
        );
        assert_eq!(
            classify_allowed_file(Path::new("session.json")).unwrap(),
            AllowedFileKind::Json
        );

        assert!(classify_allowed_file(Path::new("payload.exe")).is_err());
        assert!(classify_allowed_file(Path::new("script.ps1")).is_err());
        assert!(classify_allowed_file(Path::new("notes.txt")).is_err());
        assert!(classify_allowed_file(Path::new("no_extension")).is_err());
    }

    #[test]
    fn validates_paths_and_blocks_traversal_while_allowing_tilde() {
        let root = make_temp_dir("paths");
        let project = root.join("project");
        let tilde_dir = project.join("REVISI~1");
        fs::create_dir_all(&tilde_dir).unwrap();
        let file = tilde_dir.join("01_slide.excalidraw");
        fs::write(&file, "{}").unwrap();

        let outside = root.join("outside.excalidraw");
        fs::write(&outside, "{}").unwrap();

        // Valid existing path inside project containing `~`
        assert!(validate_path(&file, Some(&project)).is_ok());

        // Traversal via .. rejected
        let traversal = project.join("..").join("outside.excalidraw");
        assert!(validate_path(&traversal, Some(&project)).is_err());
        assert!(validate_target_path(&traversal, Some(&project)).is_err());

        // Outside path without .. still blocked by allowed_base
        assert!(validate_path(&outside, Some(&project)).is_err());

        // Valid nested non-existent target inside .exports/thumbs/
        let nested_target = project.join(".exports").join("thumbs").join("01_slide.png");
        let validated_target = validate_target_path(&nested_target, Some(&project)).unwrap();
        assert!(validated_target.ends_with(Path::new(".exports").join("thumbs").join("01_slide.png")));

        let _ = fs::remove_dir_all(&root);
    }
}
