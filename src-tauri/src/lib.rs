mod agent;
mod files;
mod net;
mod secrets;
mod voice;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        OnceLock,
    },
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_window_state::StateFlags;
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_URL: &str = "sqlite:momentum.db";
const DB_FILE: &str = "momentum.db";
const KEEP_BACKUPS: usize = 10;

/// `MOMENTUM_TRACE_STARTUP=1` prints each startup step's time since launch to stderr (D386).
/// The unix time lets it be lined up with the webview's `performance.timeOrigin`.
fn trace(step: &str) {
    static START: OnceLock<Option<Instant>> = OnceLock::new();
    if let Some(start) = START.get_or_init(|| std::env::var_os("MOMENTUM_TRACE_STARTUP").map(|_| Instant::now())) {
        let unix = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
        eprintln!("startup {:>6.1} ms  {step}  (unix {unix})", start.elapsed().as_secs_f64() * 1000.0);
    }
}

/// Locks a mutex, recovering the data if an earlier holder panicked, so one panic can't poison every later call.
pub(crate) fn lock<T>(m: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "settings",
            sql: include_str!("../migrations/0001_settings.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "tasks",
            sql: include_str!("../migrations/0002_tasks.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "calendar events",
            sql: include_str!("../migrations/0003_events.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "habits",
            sql: include_str!("../migrations/0004_habits.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "focus, countdowns, reminder log",
            sql: include_str!("../migrations/0005_focus_countdowns_reminders.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "rest days and celebrations",
            sql: include_str!("../migrations/0006_progress.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "nested folders",
            sql: include_str!("../migrations/0007_folder_parent.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "countdowns become calendar events",
            sql: include_str!("../migrations/0008_countdowns_to_events.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "sync outbox, state and triggers",
            sql: include_str!("../migrations/0009_sync.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "deadline, duration, someday, waiting; calendar subscriptions",
            sql: include_str!("../migrations/0010_planning_subscriptions.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "sync: purge marker, set deltas for exdates and tags",
            sql: include_str!("../migrations/0011_sync_purge_sets.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "calendar events linked to Google or Outlook",
            sql: include_str!("../migrations/0012_calendar_links.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "series remember the zone their start was written in",
            sql: include_str!("../migrations/0013_rrule_tz.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 14,
            description: "tasks can be assigned to a member of the share",
            sql: include_str!("../migrations/0014_task_assignee.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "auto-plan blocks",
            sql: include_str!("../migrations/0015_plan_blocks.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 16,
            description: "task activity becomes the change log",
            sql: include_str!("../migrations/0016_change_log.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "learn durations: hand-entered actual time, confirmed long sessions",
            sql: include_str!("../migrations/0017_learn_durations.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "study mode: study plans and generated sessions",
            sql: include_str!("../migrations/0018_study_mode.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "foreign-key and query indexes",
            sql: include_str!("../migrations/0019_audit_indexes.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// Copies the database aside when the app ships a migration the database hasn't seen.
/// Runs in `setup`, before the frontend opens the database (which is when the SQL plugin migrates).
/// Copies into temp files first and cleans up on any partial failure so no corrupt backup is left behind.
fn backup_before_migrate(dir: &Path, latest: i64) -> std::io::Result<()> {
    let marker = dir.join("schema_version");
    let seen = fs::read_to_string(&marker).ok().and_then(|s| s.trim().parse::<i64>().ok());
    if seen == Some(latest) {
        return Ok(());
    }
    let db = dir.join(DB_FILE);
    if db.exists() {
        let backups = dir.join("backups");
        fs::create_dir_all(&backups)?;
        // Reclaim space before copying so nearly-full disks don't permanently block backups.
        let _ = prune_backups(&backups, KEEP_BACKUPS.saturating_sub(1));
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let name = format!("momentum-v{}-{stamp}.db", seen.unwrap_or(0));
        let mut staged: Vec<(PathBuf, PathBuf)> = Vec::new();
        let copy_res = (|| -> std::io::Result<()> {
            let tmp_db = backups.join(format!(".tmp-{name}"));
            fs::copy(&db, &tmp_db)?;
            staged.push((tmp_db, backups.join(&name)));
            // WAL sidecars hold committed pages that may not be checkpointed into the main file yet.
            for ext in ["-wal", "-shm"] {
                let side = dir.join(format!("{DB_FILE}{ext}"));
                if side.exists() {
                    let tmp_side = backups.join(format!(".tmp-{name}{ext}"));
                    fs::copy(&side, &tmp_side)?;
                    staged.push((tmp_side, backups.join(format!("{name}{ext}"))));
                }
            }
            for (src, dst) in &staged {
                fs::rename(src, dst)?;
            }
            Ok(())
        })();
        if let Err(e) = copy_res {
            for (src, dst) in &staged {
                let _ = fs::remove_file(src);
                let _ = fs::remove_file(dst);
            }
            return Err(e);
        }
        prune_backups(&backups, KEEP_BACKUPS)?;
    }
    fs::create_dir_all(dir)?;
    fs::write(marker, latest.to_string())
}

fn prune_backups(dir: &Path, keep: usize) -> std::io::Result<()> {
    let mut dbs: Vec<_> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|e| {
            let name = e.file_name();
            let s = name.to_string_lossy();
            !s.starts_with(".tmp-") && s.ends_with(".db")
        })
        .collect();
    dbs.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    let excess = dbs.len().saturating_sub(keep);
    for old in &dbs[..excess] {
        let path = old.path();
        let _ = fs::remove_file(&path);
        for ext in ["-wal", "-shm"] {
            let mut side = path.as_os_str().to_owned();
            side.push(ext);
            let _ = fs::remove_file(PathBuf::from(side));
        }
    }
    Ok(())
}

/// Mirrors the "close to tray" setting (the frontend sets it after loading settings).
struct CloseToTray(AtomicBool);

#[tauri::command]
fn set_close_to_tray(state: tauri::State<CloseToTray>, enabled: bool) {
    state.0.store(enabled, Ordering::Relaxed);
}

/// Set once a quit has been requested, so the second exit request goes through.
static QUITTING: AtomicBool = AtomicBool::new(false);

/// Quits after the main window has saved pending settings (it answers `app:quit` with `quit_app`);
/// exits anyway after 1.5s if the page never answers.
fn request_quit<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.emit_to("main", "app:quit", ()).is_err() {
        return app.exit(0);
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        app.exit(0);
    });
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/// Backup export, .ics import and Todoist/TickTick import: read or write a file the user picked in a
/// native dialog. Limited to the extensions the app uses so the command can't touch arbitrary files.
fn checked_path(p: &Path) -> Result<&Path, String> {
    match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()) {
        Some(ext) if ext == "json" || ext == "ics" || ext == "csv" => Ok(p),
        _ => Err("only .json, .ics and .csv files are supported".into()),
    }
}

#[tauri::command]
async fn write_text_file(app: AppHandle, picked: tauri::State<'_, files::Picked>, path: String, contents: String) -> Result<(), String> {
    let target = checked_path(files::authorize(&app, &picked, &path, files::PickMode::Write)?)?.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || write_atomic(&target, contents.as_bytes()))
        .await
        .map_err(|e| e.to_string())?
}

/// Writes next to the target and renames, so a failed write cannot destroy an earlier file (RUST-12).
fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    static TMP_SEQ: AtomicU64 = AtomicU64::new(0);
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}.{}.tmp", std::process::id(), TMP_SEQ.fetch_add(1, Ordering::Relaxed)));
    let tmp = PathBuf::from(tmp);
    let result = fs::write(&tmp, bytes).and_then(|()| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| e.to_string())
}

const PNG_MAGIC: &[u8] = &[0x89, b'P', b'N', b'G'];
const MAX_PNG_BYTES: usize = 8 * 1024 * 1024;

/// Statistics share card: PNG bytes to a path the user picked, which must be a .png (D93).
fn check_png(path: &str, bytes: &[u8]) -> Result<(), String> {
    let png = Path::new(path).extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("png"));
    if !png {
        return Err("only .png files are supported".into());
    }
    if bytes.len() > MAX_PNG_BYTES || !bytes.starts_with(PNG_MAGIC) {
        return Err("not a PNG image, or too large".into());
    }
    Ok(())
}

#[tauri::command]
async fn write_png(app: AppHandle, picked: tauri::State<'_, files::Picked>, path: String, bytes: Vec<u8>) -> Result<(), String> {
    files::authorize(&app, &picked, &path, files::PickMode::Write)?;
    check_png(&path, &bytes)?;
    let target = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || write_atomic(&target, &bytes))
        .await
        .map_err(|e| e.to_string())?
}

const MAX_TEXT_BYTES: u64 = 64 * 1024 * 1024;

#[tauri::command]
async fn read_text_file(app: AppHandle, picked: tauri::State<'_, files::Picked>, path: String) -> Result<String, String> {
    let p = checked_path(files::authorize(&app, &picked, &path, files::PickMode::Read)?)?.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        if fs::metadata(&p).map_err(|e| e.to_string())?.len() > MAX_TEXT_BYTES {
            return Err("that file is larger than 64 MB".into());
        }
        fs::read_to_string(&p).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Where manual and pre-migration backups go (created on demand).
#[tauri::command]
fn backups_dir(app: AppHandle) -> Result<String, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("backups");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Bring the main window back from the tray / background.
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The main window has drawn its first frame (D386): show it, unless launched into the tray, then build the
/// popups (`create: false` in tauri.conf.json). Built before setup, their three webviews held the window
/// back about 400 ms and competed with its first paint. Runs once; setup calls it too, late, as a fallback.
#[tauri::command]
fn first_paint(app: AppHandle) {
    app_ready(&app);
}

/// Current UI zoom scale (f64 bits), mirrored to every popup and newly opened window.
static UI_ZOOM: AtomicU64 = AtomicU64::new(0x3ff0_0000_0000_0000); // 1.0f64.to_bits()

fn current_zoom() -> f64 {
    f64::from_bits(UI_ZOOM.load(Ordering::Relaxed)).clamp(0.5, 2.0)
}

/// Applies `scale` to every existing webview window and remembers it for future popups.
#[tauri::command]
fn set_all_zoom(app: AppHandle, scale: f64) -> Result<(), String> {
    let clamped = if scale.is_finite() { scale.clamp(0.5, 2.0) } else { 1.0 };
    UI_ZOOM.store(clamped.to_bits(), Ordering::Relaxed);
    for (_, w) in app.webview_windows() {
        let _ = w.set_zoom(clamped);
    }
    Ok(())
}

/// Ensures a deferred popup window (`quickadd`, `mini`, `reminder`) exists, building it lazily if needed.
fn ensure_popup(app: &AppHandle, label: &str) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(label) {
        return Some(w);
    }
    let cfg = app.config().app.windows.iter().find(|w| !w.create && w.label == label)?;
    match tauri::WebviewWindowBuilder::from_config(app, cfg).and_then(|b| b.build()) {
        Ok(w) => {
            let z = current_zoom();
            if (z - 1.0).abs() > f64::EPSILON {
                let _ = w.set_zoom(z);
            }
            Some(w)
        }
        Err(e) => {
            // Another thread may have just built it; check again before logging.
            if let Some(w) = app.get_webview_window(label) {
                return Some(w);
            }
            eprintln!("could not create the {} window: {e}", cfg.label);
            None
        }
    }
}

#[tauri::command]
async fn ensure_window(app: AppHandle, label: String) -> Result<(), String> {
    if !matches!(label.as_str(), "quickadd" | "mini" | "reminder") {
        return Err("unknown window".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        ensure_popup(&app, &label).map(|_| ()).ok_or_else(|| format!("could not create the {label} window"))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn app_ready(app: &AppHandle) {
    static DONE: AtomicBool = AtomicBool::new(false);
    if DONE.swap(true, Ordering::SeqCst) {
        return;
    }
    trace("first paint");
    // Launched at login: start in the tray so reminders run without a window popping up.
    if !std::env::args().any(|a| a == "--minimized") {
        show_main(app);
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let labels: Vec<String> = app.config().app.windows.iter().filter(|w| !w.create).map(|w| w.label.clone()).collect();
        for label in labels {
            let _ = ensure_popup(&app, &label);
        }
        trace("popups created");
    });
}

/// Physical-pixel rectangle: (x, y, width, height).
type Rect = (i32, i32, u32, u32);

/// Shrinks `win` to fit inside `area` and slides it fully in; `center` ignores `win`'s position.
fn fit_rect(win: Rect, area: Rect, center: bool) -> Rect {
    let (w, h) = (win.2.min(area.2), win.3.min(area.3));
    let x = if center { area.0 + (area.2 - w) as i32 / 2 } else { win.0.clamp(area.0, area.0 + (area.2 - w) as i32) };
    let y = if center { area.1 + (area.3 - h) as i32 / 2 } else { win.1.clamp(area.1, area.1 + (area.3 - h) as i32) };
    (x, y, w, h)
}

/// Keeps a window inside the monitor's work area without drifting its size on platforms where
/// `outer_size > inner_size`. Only calls `set_size`/`set_position` when the rect actually changes.
fn fit_window_to_work_area(w: &tauri::WebviewWindow, center_if_needed: bool) -> tauri::Result<()> {
    if w.is_maximized()? {
        return Ok(());
    }
    let current = w.current_monitor()?;
    let fallback_center = current.is_none();
    let Some(m) = current.or(w.primary_monitor()?) else { return Ok(()) };
    let (a, p, outer, inner) = (m.work_area(), w.outer_position()?, w.outer_size()?, w.inner_size()?);
    let (x, y, width, height) = fit_rect(
        (p.x, p.y, outer.width, outer.height),
        (a.position.x, a.position.y, a.size.width, a.size.height),
        center_if_needed || fallback_center,
    );
    if width != outer.width || height != outer.height {
        let dw = outer.width.saturating_sub(inner.width);
        let dh = outer.height.saturating_sub(inner.height);
        w.set_size(tauri::PhysicalSize::new(width.saturating_sub(dw), height.saturating_sub(dh)))?;
    }
    if x != p.x || y != p.y {
        w.set_position(tauri::PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

/// Keeps the main window inside the monitor's work area (the part not covered by the taskbar).
/// A first launch is centered; a restored window only moves or shrinks if it does not fit.
/// A maximized window is left to the OS.
fn fit_main_to_work_area(app: &tauri::App, first_run: bool) -> tauri::Result<()> {
    let Some(w) = app.get_webview_window("main") else { return Ok(()) };
    fit_window_to_work_area(&w, first_run)
}

fn show_quick_add(app: &AppHandle) {
    if let Some(w) = ensure_popup(app, "quickadd") {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Shows the mini window, or hides it when it is already up (tray, header button and hotkey).
#[tauri::command]
fn toggle_mini(app: AppHandle) {
    let Some(w) = ensure_popup(&app, "mini") else { return };
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
    } else {
        let _ = fit_window_to_work_area(&w, false);
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Opens a list in its own read-only window (FEAT-27). The view id is checked: it ends up in a URL.
#[tauri::command]
async fn open_pop_window(app: AppHandle, view: String) -> Result<(), String> {
    if view.is_empty() || !view.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-')) {
        return Err("invalid view".into());
    }
    static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(1);
    let label = format!("pop-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let w = tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::App(format!("index.html?window=pop&view={view}").into()))
        .title("Momentum")
        .inner_size(340.0, 520.0)
        .min_inner_size(260.0, 300.0)
        .decorations(false)
        .always_on_top(true)
        .disable_drag_drop_handler()
        .build()
        .map_err(|e| e.to_string())?;
    let z = current_zoom();
    if (z - 1.0).abs() > f64::EPSILON {
        let _ = w.set_zoom(z);
    }
    Ok(())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Momentum", true, None::<&str>)?;
    let quick = MenuItem::with_id(app, "quick", "Quick add…", true, None::<&str>)?;
    let mini = MenuItem::with_id(app, "mini", "Mini window", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Momentum", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quick, &mini, &PredefinedMenuItem::separator(app)?, &quit])?;
    let mut tray = TrayIconBuilder::with_id("momentum")
        .tooltip("Momentum")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quick" => show_quick_add(app),
            "mini" => toggle_mini(app.clone()),
            // Real quit: bypasses the window's close-to-tray handler.
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                // Click toggles the quick view (Today, timer, matrix); "Open Momentum" stays in the menu (FEAT-18).
                toggle_mini(tray.app_handle().clone());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    trace("run");
    // reqwest is built with `rustls-no-provider` (via the updater), and only the updater installed a
    // provider, lazily: a calendar refresh or voice download before the update check panicked. Once, here.
    let _ = rustls::crypto::ring::default_provider().install_default();
    // webkit2gtk's DMA-BUF renderer shows a blank window under many Linux GPU/driver combinations
    // (AppImage especially); the software path is fast enough for this UI. Respect an explicit choice.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        // SAFETY: still single-threaded, before the runtime and any webview exist.
        unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") };
    }
    let migrations = migrations();
    let latest = migrations.iter().map(|m| m.version).max().unwrap_or(0);
    let app = tauri::Builder::default()
        // Must be first: a second launch (e.g. from the Start menu while in the tray) focuses the
        // running instance instead of opening the database twice and double-firing reminders.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations)
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Size, position and maximized survive restarts. The main window starts hidden and is shown
        // in `setup` once it has been fitted to the work area; popups are placed by their own code.
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_filter(|label| label == "main" || label == "mini")
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .manage(CloseToTray(AtomicBool::new(true)))
        .manage(voice::Voice::default())
        .manage(files::Picked::default())
        .manage(agent::Agent::default())
        // A reload or crash recovery drops the main window's agent listener until it registers again (AGENT-08).
        .on_page_load(|webview, payload| {
            if webview.label() == "main" && matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                agent::page_loading(webview.app_handle());
            }
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                trace(&format!("page loaded: {}", webview.label()));
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_close_to_tray,
            quit_app,
            first_paint,
            set_all_zoom,
            ensure_window,
            agent::agent_reply,
            agent::agent_ready,
            agent::agent_tokens,
            agent::agent_cli_info,
            agent::agent_cli_path,
            secrets::secret_get,
            secrets::secret_set,
            secrets::secret_delete,
            toggle_mini,
            open_pop_window,
            write_text_file,
            write_png,
            read_text_file,
            backups_dir,
            files::image_dir,
            files::pick_path,
            files::import_image,
            files::write_image,
            files::list_images,
            files::delete_image,
            files::write_backup_zip,
            files::write_auto_backup,
            files::set_backup_folder,
            files::read_backup_zip,
            files::restore_backup_attachments,
            net::fetch_ics,
            voice::voice_model_status,
            voice::voice_download,
            voice::voice_cancel_download,
            voice::voice_remove,
            voice::voice_start,
            voice::voice_input_devices,
            voice::voice_stop,
            voice::voice_cancel
        ])
        // Closing the main window either hides it to the tray or quits the whole app. The hidden
        // popup windows would otherwise keep the process alive with no way back in.
        .on_window_event(|window, event| {
            // A popup closed by Alt+F4 or Cmd+W would be destroyed and could never be shown again.
            if window.label() != "main" {
                // Pop-out windows are created on demand, so closing one really closes it.
                if window.label().starts_with("pop-") {
                    return;
                }
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.state::<CloseToTray>().0.load(Ordering::Relaxed) {
                    let _ = window.hide();
                } else {
                    request_quit(window.app_handle());
                }
            }
        })
        .setup(move |app| {
            trace("setup (config windows created)");
            // A failed backup or tray must not stop the app from opening; the backup retries next launch.
            if let Err(e) = backup_before_migrate(&app.path().app_config_dir()?, latest) {
                eprintln!("could not back up the database before migrating: {e}");
            }
            if let Err(e) = build_tray(app) {
                eprintln!("could not build the tray icon: {e}");
            }
            // Agents (D264): a failure here only turns the CLI off.
            if let Err(e) = agent::start(app.handle()) {
                eprintln!("could not start the agent API: {e}");
                // The window isn't up to hear an event yet; it asks in `agent_ready` and shows a toast.
                agent::note_start_error(app.handle(), e.to_string());
            }
            // Without it images don't show, but the app still works.
            if let Err(e) = files::allow_asset_dirs(app.handle()) {
                eprintln!("could not allow the image folders: {e}");
            }
            let first_run = !app.path().app_config_dir()?.join(".window-state.json").exists();
            // The window starts hidden; a failed fit must not keep it that way (D76).
            if let Err(e) = fit_main_to_work_area(app, first_run) {
                eprintln!("could not fit the main window to the work area: {e}");
            }
            // The window shows on the frontend's `first_paint`; if that never comes (a script error), show it anyway.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(5));
                app_ready(&handle);
            });
            trace("setup done");
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Momentum");
    trace("built (plugins initialised)");
    app.run(|_app, _event| {
        // Cmd+Q, Dock > Quit and OS shutdown: let the main window flush settings first (once).
        if let tauri::RunEvent::ExitRequested { api, code: None, .. } = &_event && !QUITTING.load(Ordering::SeqCst) {
            api.prevent_exit();
            request_quit(_app);
        }
        if let tauri::RunEvent::Exit = _event {
            agent::stop(_app);
        }
        // Clicking the Dock icon while the window is hidden in the menu bar (close-to-tray).
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            show_main(_app);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{check_png, fit_rect, write_atomic};

    #[test]
    fn atomic_write_replaces_and_leaves_no_temp() {
        let dir = std::env::temp_dir().join(format!("momentum-atomic-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let f = dir.join("a.json");
        std::fs::write(&f, "old").unwrap();
        write_atomic(&f, b"new").unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "new");
        assert!(!dir.join("a.json.tmp").exists());
        // A missing folder fails without touching anything.
        assert!(write_atomic(&dir.join("nope").join("a.json"), b"x").is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn png_writes_are_validated() {
        let png = [0x89, b'P', b'N', b'G', 1];
        assert!(check_png("a/card.PNG", &png).is_ok());
        assert!(check_png("a/card.json", &png).is_err());
        assert!(check_png("a/card.png", b"nope").is_err());
        assert!(check_png("a/card.png", &vec![0u8; 9 * 1024 * 1024]).is_err());
    }

    const AREA: (i32, i32, u32, u32) = (0, 0, 1366, 728);

    #[test]
    fn shrinks_to_the_work_area() {
        assert_eq!(fit_rect((100, 100, 1280, 820), AREA, false), (86, 0, 1280, 728));
    }
    #[test]
    fn leaves_a_window_that_fits() {
        assert_eq!(fit_rect((50, 20, 900, 600), AREA, false), (50, 20, 900, 600));
    }
    #[test]
    fn pulls_an_offscreen_window_back() {
        assert_eq!(fit_rect((5000, -300, 900, 600), AREA, false), (466, 0, 900, 600));
    }
    #[test]
    fn centers_on_first_run_in_a_secondary_monitor() {
        assert_eq!(fit_rect((0, 0, 1280, 820), (1920, 0, 1920, 1040), true), (2240, 110, 1280, 820));
    }
}
