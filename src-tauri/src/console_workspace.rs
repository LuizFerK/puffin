use std::{
    fs,
    io::{self, Write},
    path::Path,
};

use rand::RngCore;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

const WORKSPACE: &str = "console-tabs.json";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadedWorkspace {
    workspace: Option<Value>,
    legacy_query: String,
}

fn read_json(path: &Path) -> Result<Option<Value>, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|e| format!("Could not read {}: {e}", path.display())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

fn load_workspace(dir: &Path) -> Result<LoadedWorkspace, String> {
    let workspace = read_json(&dir.join(WORKSPACE))?;
    let mut legacy_query = String::new();
    if workspace.is_none() {
        // A single old draft is not worth blocking the console over, so anything unexpected migrates as empty
        if let Ok(Some(legacy)) = read_json(&dir.join("queries.json")) {
            legacy_query = legacy
                .pointer("/consoleState/queryText")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned();
        }
    } else if workspace.as_ref().is_some_and(Value::is_null) {
        return Err("Invalid console-tabs.json".into());
    }
    Ok(LoadedWorkspace {
        workspace,
        legacy_query,
    })
}

fn save_workspace(dir: &Path, workspace: &Value) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let path = dir.join(WORKSPACE);
    let tmp = dir.join(format!(
        ".{WORKSPACE}-{:016x}.tmp",
        rand::rngs::OsRng.next_u64()
    ));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    let written = (|| {
        serde_json::to_writer(&mut file, workspace).map_err(io::Error::other)?;
        file.write_all(b"\n")?;
        file.sync_all()
    })();
    drop(file);
    let result = written.and_then(|()| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    #[cfg(unix)]
    if result.is_ok() {
        fs::File::open(dir)?.sync_all()?;
    }
    result
}

#[tauri::command]
pub(crate) async fn load_console_workspace(app: AppHandle) -> Result<LoadedWorkspace, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || load_workspace(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn save_console_workspace(app: AppHandle, workspace: Value) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || save_workspace(&dir, &workspace))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Could not save {WORKSPACE}: {e}"))
}

// Moves an unreadable workspace out of the way, keeping it next to the new one, so the console can start over
fn set_aside_workspace(dir: &Path) -> io::Result<String> {
    let name = format!("console-tabs-{:08x}.json.bak", rand::rngs::OsRng.next_u32());
    fs::rename(dir.join(WORKSPACE), dir.join(&name))?;
    Ok(dir.join(name).display().to_string())
}

#[tauri::command]
pub(crate) async fn set_aside_console_workspace(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tokio::task::spawn_blocking(move || set_aside_workspace(&dir))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Could not move {WORKSPACE} aside: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn migration_preserves_legacy_file_and_rejects_corrupt_workspace() {
        let dir =
            std::env::temp_dir().join(format!("puffin-test-{:016x}", rand::rngs::OsRng.next_u64()));
        fs::create_dir(&dir).unwrap();
        let legacy =
            br#"{"consoleState":{"queryText":"SELECT 1"},"savedQueries":[1],"historyQueries":[2]}"#;
        fs::write(dir.join("queries.json"), legacy).unwrap();
        assert_eq!(load_workspace(&dir).unwrap().legacy_query, "SELECT 1");

        // A failed rename must not leave a temporary file or modify the old draft.
        fs::create_dir(dir.join(WORKSPACE)).unwrap();
        assert!(save_workspace(&dir, &json!({"version": 1})).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir(dir.join(WORKSPACE)).unwrap();

        let workspace = json!({"version": 1, "open": [{"queryText": "SELECT 1"}]});
        save_workspace(&dir, &workspace).unwrap();
        assert_eq!(load_workspace(&dir).unwrap().workspace, Some(workspace));
        assert_eq!(fs::read(dir.join("queries.json")).unwrap(), legacy);
        fs::write(dir.join(WORKSPACE), b"invalid").unwrap();
        assert!(load_workspace(&dir).is_err());

        // Setting it aside keeps its bytes and lets the console start over
        let kept = set_aside_workspace(&dir).unwrap();
        assert_eq!(fs::read(&kept).unwrap(), b"invalid");
        assert_eq!(load_workspace(&dir).unwrap().workspace, None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn malformed_legacy_draft_migrates_as_empty() {
        let dir =
            std::env::temp_dir().join(format!("puffin-test-{:016x}", rand::rngs::OsRng.next_u64()));
        fs::create_dir(&dir).unwrap();
        for legacy in [&br#"{"consoleState":{"queryText":3}}"#[..], b"[]", b"invalid"] {
            fs::write(dir.join("queries.json"), legacy).unwrap();
            assert_eq!(load_workspace(&dir).unwrap().legacy_query, "");
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
