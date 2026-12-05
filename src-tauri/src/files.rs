//! Image files the app keeps in its config dir: note attachments (D78).
//! The webview reads them through the asset protocol (scoped to that folder); every
//! write goes through these commands, which validate the folder, the name and the size.

use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::UNIX_EPOCH,
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::lock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum PickMode {
    Read = 1,
    Write = 2,
    Dir = 4,
}

/// Paths the user chose in a native dialog this session (RUST-09), tagged by dialog mode (`Read`/`Write`/`Dir`).
/// The file commands that take a path from the webview only accept these with a matching mode, or paths inside the
/// `backups` folder of the app's config dir.
#[derive(Default)]
pub struct Picked(Mutex<HashMap<PathBuf, u8>>);

impl Picked {
    pub fn record(&self, path: PathBuf, mode: PickMode) {
        *lock(&self.0).entry(path).or_insert(0) |= mode as u8;
    }

    pub fn has(&self, path: &Path, mode: PickMode) -> bool {
        lock(&self.0).get(path).is_some_and(|&bits| (bits & mode as u8) != 0)
    }
}

/// The path as a `Path` if the user picked it in a matching dialog this session or (for file modes) it is inside
/// `<config>/backups` (the rest of the config dir holds the agent token, window state, voice models and attachments).
pub fn authorize<'a>(app: &AppHandle, picked: &Picked, path: &'a str, mode: PickMode) -> Result<&'a Path, String> {
    let p = Path::new(path);
    let own = mode != PickMode::Dir && app.path().app_config_dir().is_ok_and(|d| in_backups(&d, p));
    if own || picked.has(p, mode) {
        Ok(p)
    } else {
        Err("that file wasn't chosen in a file dialog".into())
    }
}

/// `p` is inside `<config>/backups` with no `..` component, after symlinks are resolved on both sides.
fn in_backups(config: &Path, p: &Path) -> bool {
    if p.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return false;
    }
    let Ok(backups) = fs::canonicalize(config.join("backups")) else { return false };
    // A save target may not exist yet, so resolve its folder and re-attach the name.
    let target = match fs::canonicalize(p) {
        Ok(t) => t,
        Err(_) => match (p.parent().and_then(|d| fs::canonicalize(d).ok()), p.file_name()) {
            (Some(dir), Some(name)) => dir.join(name),
            _ => return false,
        },
    };
    target.starts_with(backups)
}

/// Native open/save dialog. The returned path is remembered so the file commands accept it. A save
/// path with no extension gets the first one of `extensions`.
#[tauri::command]
pub async fn pick_path(app: AppHandle, picked: State<'_, Picked>, save: bool, name: String, extensions: Vec<String>, default_name: Option<String>, folder: Option<bool>) -> Result<Option<String>, String> {
    if folder == Some(true) {
        let dialog = app.dialog().file();
        let chosen = tauri::async_runtime::spawn_blocking(move || dialog.blocking_pick_folder()).await.map_err(|e| e.to_string())?;
        let Some(chosen) = chosen else { return Ok(None) };
        let path = chosen.into_path().map_err(|e| e.to_string())?;
        let text = path.to_str().ok_or("file paths must be valid UTF-8")?.to_owned();
        picked.record(path, PickMode::Dir);
        return Ok(Some(text));
    }
    let exts: Vec<&str> = extensions.iter().map(String::as_str).collect();
    let mut dialog = app.dialog().file().add_filter(name, &exts);
    if let Some(n) = default_name {
        dialog = dialog.set_file_name(n);
    }
    let chosen = tauri::async_runtime::spawn_blocking(move || if save { dialog.blocking_save_file() } else { dialog.blocking_pick_file() })
        .await
        .map_err(|e| e.to_string())?;
    let Some(chosen) = chosen else { return Ok(None) };
    let mut path = chosen.into_path().map_err(|e| e.to_string())?;
    if save && path.extension().is_none() && let Some(e) = extensions.first() {
        path.set_extension(e);
    }
    let text = path.to_str().ok_or("file paths must be valid UTF-8")?.to_owned();
    picked.record(path, if save { PickMode::Write } else { PickMode::Read });
    Ok(Some(text))
}

pub const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;
/// Note images (D78) and the app background image (D222). Backups carry both.
const FOLDERS: [&str; 2] = ["attachments", "backgrounds"];
// pdf and txt are file attachments (FEAT-25): previewed in the app, kept on this device only (not synced).
const EXTS: [&str; 7] = ["png", "jpg", "jpeg", "gif", "webp", "pdf", "txt"];

/// `kind` is a folder name; `name` is `<id>.<ext>` with a plain id and an image extension.
fn image_path(app: &AppHandle, kind: &str, name: &str) -> Result<PathBuf, String> {
    Ok(dir(app, kind)?.join(valid_name(name)?))
}

fn dir(app: &AppHandle, kind: &str) -> Result<PathBuf, String> {
    if !FOLDERS.contains(&kind) {
        return Err(format!("unknown file folder: {kind}"));
    }
    let d = app.path().app_config_dir().map_err(|e| e.to_string())?.join(kind);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

const RESERVED_WIN_STEMS: &[&str] = &[
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

fn valid_name(name: &str) -> Result<&str, String> {
    let (id, ext) = name.rsplit_once('.').ok_or("file name needs an extension")?;
    let id_ok = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        && !RESERVED_WIN_STEMS.iter().any(|r| id.eq_ignore_ascii_case(r));
    if id_ok && EXTS.contains(&ext.to_ascii_lowercase().as_str()) {
        Ok(name)
    } else {
        Err(format!("not an allowed image name: {name}"))
    }
}

/// Lets the webview read the attachments folder over the asset protocol. Granted at startup with the exact
/// path the commands write to; the static `$APPCONFIG/...` glob in tauri.conf.json returned 403 on Windows.
/// (The `backgrounds/` folder of v0.9 is no longer deleted: backgrounds are back, D222.)
pub fn allow_asset_dirs(app: &AppHandle) -> Result<(), String> {
    for kind in FOLDERS {
        app.asset_protocol_scope().allow_directory(dir(app, kind)?, true).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Folder path, so the frontend can build asset URLs (`convertFileSrc`).
#[tauri::command]
pub fn image_dir(app: AppHandle, kind: String) -> Result<String, String> {
    Ok(dir(&app, &kind)?.to_string_lossy().into_owned())
}

const IMAGE_SRC_EXTS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "pdf", "txt"];

/// Copy a file the user picked (dialog) into the folder as `name`.
#[tauri::command]
pub async fn import_image(app: AppHandle, picked: State<'_, Picked>, kind: String, name: String, src: String) -> Result<(), String> {
    authorize(&app, &picked, &src, PickMode::Read)?;
    let ext = Path::new(&src).extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !ext.is_some_and(|e| IMAGE_SRC_EXTS.contains(&e.as_str())) {
        return Err("that is not an image file".into());
    }
    let dst = image_path(&app, &kind, &name)?;
    tauri::async_runtime::spawn_blocking(move || {
        let size = fs::metadata(&src).map_err(|e| e.to_string())?.len();
        if size > MAX_IMAGE_BYTES {
            return Err("image is larger than 10 MB".into());
        }
        fs::copy(&src, dst).map(|_| ()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Write pasted or dropped image bytes into the folder as `name`.
#[tauri::command]
pub async fn write_image(app: AppHandle, kind: String, name: String, bytes: Vec<u8>) -> Result<(), String> {
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("image is larger than 10 MB".into());
    }
    let dst = image_path(&app, &kind, &name)?;
    tauri::async_runtime::spawn_blocking(move || fs::write(dst, bytes).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

/// Files in the folder with their modified time (unix seconds), for cleanup.
#[tauri::command]
pub async fn list_images(app: AppHandle, kind: String) -> Result<Vec<(String, u64)>, String> {
    let folder = dir(&app, &kind)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        for entry in fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if valid_name(&name).is_err() {
                continue;
            }
            let modified = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
            out.push((name, modified));
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_image(app: AppHandle, kind: String, name: String) -> Result<(), String> {
    let target = image_path(&app, &kind, &name)?;
    tauri::async_runtime::spawn_blocking(move || match fs::remove_file(target) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- .zip backups (D78): the JSON export plus `attachments/<file>` and `backgrounds/<file>` ----

const JSON_ENTRY: &str = "momentum-backup.json";
/// Same cap as `read_text_file`: the JSON is held in memory and sent over IPC.
const MAX_JSON_BYTES: u64 = 64 * 1024 * 1024;

type AnyResult<T> = Result<T, Box<dyn std::error::Error>>;

fn zip_path(path: &str) -> Result<&Path, String> {
    let p = Path::new(path);
    match p.extension().and_then(|e| e.to_str()) {
        Some(e) if e.eq_ignore_ascii_case("zip") => Ok(p),
        _ => Err("only .zip files are supported".into()),
    }
}

/// Builds the zip beside the target and renames it into place, so a failure keeps an earlier file (RUST-12).
fn zip_backup(zip_file: &Path, json: &str, folders: &[(&str, &Path)]) -> AnyResult<()> {
    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
    let mut tmp = zip_file.as_os_str().to_owned();
    tmp.push(format!(".{}.{}.tmp", std::process::id(), TMP_SEQ.fetch_add(1, Ordering::Relaxed)));
    let tmp = std::path::PathBuf::from(tmp);
    let built = zip_backup_to(&tmp, json, folders).and_then(|()| Ok(fs::rename(&tmp, zip_file)?));
    if built.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    built
}

fn zip_backup_to(zip_file: &Path, json: &str, folders: &[(&str, &Path)]) -> AnyResult<()> {
    let mut zip = zip::ZipWriter::new(fs::File::create(zip_file)?);
    zip.start_file(JSON_ENTRY, zip::write::SimpleFileOptions::default())?;
    zip.write_all(json.as_bytes())?;
    // Images are already compressed, so they are stored as-is.
    let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (kind, dir) in folders {
        for entry in fs::read_dir(dir)?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if valid_name(&name).is_ok() && entry.metadata()?.is_file() {
                zip.start_file(format!("{kind}/{name}"), stored)?;
                std::io::copy(&mut fs::File::open(entry.path())?, &mut zip)?;
            }
        }
    }
    zip.finish()?;
    Ok(())
}

/// The size in the header is checked first, then the read itself is capped, so a lying header can't bypass `limit`.
fn unzip_json(zip_file: &Path, limit: u64) -> AnyResult<String> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip_file)?)?;
    let entry = archive.by_name(JSON_ENTRY)?;
    let too_big = || format!("that backup is larger than {} MB", limit / 1024 / 1024);
    if entry.size() > limit {
        return Err(too_big().into());
    }
    let mut text = String::new();
    entry.take(limit + 1).read_to_string(&mut text)?;
    if text.len() as u64 > limit {
        return Err(too_big().into());
    }
    Ok(text)
}

/// Caps on what a backup may restore: a hostile zip can hold many entries or lots of data.
const MAX_IMAGE_ENTRIES: usize = 5000;
const MAX_IMAGE_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Restores entries `<kind>/<valid image name>` of at most 10 MB; anything else is skipped.
/// Errors if the archive has more than `MAX_IMAGE_ENTRIES` entries or total decompressed bytes across
/// all calls sharing `total` exceed `MAX_IMAGE_TOTAL_BYTES`.
fn unzip_images(zip_file: &Path, kind: &str, att_dir: &Path, total: &mut u64) -> AnyResult<u32> {
    let prefix = format!("{kind}/");
    let mut archive = zip::ZipArchive::new(fs::File::open(zip_file)?)?;
    if archive.len() > MAX_IMAGE_ENTRIES {
        return Err(format!("that backup has more than {MAX_IMAGE_ENTRIES} files").into());
    }
    let mut restored = 0;
    for i in 0..archive.len() {
        let entry = archive.by_index(i)?;
        let Some(name) = entry.name()?.strip_prefix(prefix.as_str()).filter(|n| valid_name(n).is_ok()).map(str::to_owned) else { continue };
        if entry.size() > MAX_IMAGE_BYTES {
            continue;
        }
        let mut bytes = Vec::new();
        entry.take(MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes)?;
        let len = bytes.len() as u64;
        *total = total.saturating_add(len);
        if *total > MAX_IMAGE_TOTAL_BYTES {
            return Err("that backup's images are larger than 2 GB".into());
        }
        if len <= MAX_IMAGE_BYTES {
            fs::write(att_dir.join(name), bytes)?;
            restored += 1;
        }
    }
    Ok(restored)
}

#[tauri::command]
pub async fn write_backup_zip(app: AppHandle, picked: State<'_, Picked>, path: String, json: String) -> Result<(), String> {
    authorize(&app, &picked, &path, PickMode::Write)?;
    let zip = zip_path(&path)?.to_path_buf();
    let (att, bg) = (dir(&app, "attachments")?, dir(&app, "backgrounds")?);
    tauri::async_runtime::spawn_blocking(move || {
        zip_backup(&zip, &json, &[("attachments", &att), ("backgrounds", &bg)]).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

const BACKUP_FOLDER_FILE: &str = "backup_folder.txt";

/// Where automatic backups go: the folder saved by `set_backup_folder` (errors if configured but unavailable),
/// else the app's `backups` folder.
fn backup_target(app: &AppHandle) -> Result<PathBuf, String> {
    let cfg = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let target = match fs::read_to_string(cfg.join(BACKUP_FOLDER_FILE)) {
        Ok(t) if !t.trim().is_empty() => {
            let p = PathBuf::from(t.trim());
            if !p.is_dir() {
                return Err(format!("backup folder is not available: {}", p.display()));
            }
            p
        }
        _ => cfg.join("backups"),
    };
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    Ok(target)
}

/// Remember the folder for automatic backups across restarts. Only a directory the user just chose in the
/// folder dialog is accepted (that is the one place a path gets trusted persistently); `None` goes back to the default.
#[tauri::command]
pub fn set_backup_folder(app: AppHandle, picked: State<Picked>, path: Option<String>) -> Result<(), String> {
    let file = app.path().app_config_dir().map_err(|e| e.to_string())?.join(BACKUP_FOLDER_FILE);
    let Some(path) = path else {
        return match fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    };
    if !picked.has(Path::new(&path), PickMode::Dir) || !Path::new(&path).is_dir() {
        return Err("that folder wasn't chosen in a folder dialog".into());
    }
    fs::write(file, path).map_err(|e| e.to_string())
}

/// Deletes the oldest `momentum-auto-*.zip` in `dir` beyond `keep` (the stamp in the name sorts oldest first).
fn prune_autos(dir: &Path, keep: usize) -> Result<(), String> {
    let mut autos: Vec<_> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| {
            let n = e.file_name().to_string_lossy().into_owned();
            n.starts_with("momentum-auto-") && n.ends_with(".zip")
        })
        .map(|e| e.path())
        .collect();
    autos.sort();
    let excess = autos.len().saturating_sub(keep.clamp(1, 60));
    for old in &autos[..excess] {
        let _ = fs::remove_file(old);
    }
    Ok(())
}

/// Scheduled backup (FEAT-06): a zip named `momentum-auto-<stamp>.zip` in the chosen backup folder (default: the app's
/// `backups` folder), then the oldest automatic ones beyond `keep` are deleted. The name is validated; the folder is not
/// passed in, so the webview can't point this at an arbitrary path.
#[tauri::command]
pub async fn write_auto_backup(app: AppHandle, name: String, json: String, keep: usize) -> Result<String, String> {
    let stamp_ok = !name.is_empty() && name.len() <= 40 && name.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !stamp_ok {
        return Err("bad backup name".into());
    }
    let backups = backup_target(&app)?;
    let (att, bg) = (dir(&app, "attachments")?, dir(&app, "backgrounds")?);
    tauri::async_runtime::spawn_blocking(move || {
        // Reclaim excess space first; if the disk is still full and keep > 1, prune one oldest slot and retry.
        let _ = prune_autos(&backups, keep);
        let file = backups.join(format!("momentum-auto-{name}.zip"));
        if let Err(first_err) = zip_backup(&file, &json, &[("attachments", &att), ("backgrounds", &bg)]) {
            let clamped = keep.clamp(1, 60);
            if clamped > 1 {
                let _ = prune_autos(&backups, clamped - 1);
                zip_backup(&file, &json, &[("attachments", &att), ("backgrounds", &bg)]).map_err(|e| e.to_string())?;
            } else {
                return Err(first_err.to_string());
            }
        }
        prune_autos(&backups, keep)?;
        Ok(file.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The backup's JSON text; nothing is restored until the user confirms.
#[tauri::command]
pub async fn read_backup_zip(app: AppHandle, picked: State<'_, Picked>, path: String) -> Result<String, String> {
    authorize(&app, &picked, &path, PickMode::Read)?;
    let zip = zip_path(&path)?.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || unzip_json(&zip, MAX_JSON_BYTES).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_backup_attachments(app: AppHandle, picked: State<'_, Picked>, path: String) -> Result<u32, String> {
    authorize(&app, &picked, &path, PickMode::Read)?;
    let zip = zip_path(&path)?.to_path_buf();
    let (att_dir, bg_dir) = (dir(&app, "attachments")?, dir(&app, "backgrounds")?);
    tauri::async_runtime::spawn_blocking(move || {
        let mut total = 0u64;
        let att = unzip_images(&zip, "attachments", &att_dir, &mut total).map_err(|e| e.to_string())?;
        let bg = unzip_images(&zip, "backgrounds", &bg_dir, &mut total).map_err(|e| e.to_string())?;
        Ok(att + bg)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::{in_backups, prune_autos, unzip_images, unzip_json, valid_name, zip_backup};
    use std::{fs, io::Write, path::Path};

    #[test]
    fn dialog_free_paths_are_only_the_backups_folder() {
        let base = std::env::temp_dir().join(format!("momentum-inbackups-test-{}", std::process::id()));
        let cfg = base.join("app");
        fs::create_dir_all(cfg.join("backups")).unwrap();
        fs::create_dir_all(cfg.join("backupsx")).unwrap();
        assert!(in_backups(&cfg, &cfg.join("backups").join("x.json")));
        assert!(!in_backups(&cfg, &cfg.join("agent.json")));
        assert!(!in_backups(&cfg, &cfg.join("backups").join("..").join("agent.json")));
        assert!(!in_backups(&cfg, &cfg.join("backupsx").join("x.json")));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn zip_round_trips_json_and_valid_attachments_only() {
        let base = std::env::temp_dir().join(format!("momentum-zip-test-{}", std::process::id()));
        let (src, dst) = (base.join("src"), base.join("dst"));
        fs::create_dir_all(&src).unwrap();
        fs::create_dir_all(&dst).unwrap();
        fs::write(src.join("a1.png"), b"png-bytes").unwrap();
        fs::write(src.join("notes.exe"), b"skip me").unwrap();
        let zip_file = base.join("b.zip");
        zip_backup(&zip_file, "{\"x\":1}", &[("attachments", &src)]).unwrap();
        // Add a hostile entry by hand: it must not be restored.
        let mut extra = zip::ZipWriter::new_append(fs::OpenOptions::new().read(true).write(true).open(&zip_file).unwrap()).unwrap();
        extra.start_file("attachments/../evil.png", zip::write::SimpleFileOptions::default()).unwrap();
        extra.write_all(b"x").unwrap();
        extra.finish().unwrap();

        assert_eq!(unzip_json(&zip_file, 1024).unwrap(), "{\"x\":1}");
        assert!(unzip_json(&zip_file, 3).unwrap_err().to_string().contains("larger than"));
        let mut total = 0;
        assert_eq!(unzip_images(&zip_file, "attachments", &dst, &mut total).unwrap(), 1);
        assert_eq!(total, b"png-bytes".len() as u64);
        assert_eq!(fs::read(dst.join("a1.png")).unwrap(), b"png-bytes");
        assert!(!dst.join("notes.exe").exists() && !base.join("evil.png").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn prune_keeps_newest_automatic_zips_only() {
        let d = std::env::temp_dir().join(format!("momentum-prune-test-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        for n in ["momentum-auto-2026-11-14.zip", "momentum-auto-2026-11-15.zip", "momentum-auto-2026-11-16.zip", "mine.zip"] {
            fs::write(d.join(n), b"z").unwrap();
        }
        prune_autos(&d, 2).unwrap();
        assert!(!d.join("momentum-auto-2026-11-14.zip").exists());
        assert!(d.join("momentum-auto-2026-11-15.zip").exists() && d.join("momentum-auto-2026-11-16.zip").exists() && d.join("mine.zip").exists());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn accepts_plain_ids_with_image_extensions() {
        assert!(valid_name("a1b2-c3_d.png").is_ok());
        assert!(valid_name("X.JPG").is_ok());
    }

    #[test]
    fn rejects_paths_and_other_files() {
        for bad in ["../x.png", "a/b.png", "a\\b.png", "x.exe", "x", ".png", "x.png.exe", "a b.png", "CON.png", "nul.txt", "AUX.pdf", "PRN.jpg", "COM1.png", "lpt9.webp"] {
            assert!(valid_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn picked_tracks_modes_separately() {
        let picked = super::Picked::default();
        let p = Path::new("/tmp/a.json");
        picked.record(p.to_path_buf(), super::PickMode::Read);
        assert!(picked.has(p, super::PickMode::Read));
        assert!(!picked.has(p, super::PickMode::Write));
        assert!(!picked.has(p, super::PickMode::Dir));
        picked.record(p.to_path_buf(), super::PickMode::Write);
        assert!(picked.has(p, super::PickMode::Read));
        assert!(picked.has(p, super::PickMode::Write));
    }
}
