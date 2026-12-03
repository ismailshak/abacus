//! The abacus desktop shell: runs the compiled abacus server as a sidecar and shows it in a native window.
//!
//! The server knows nothing about Tauri. Its contract with this shell is the env flags (ABACUS_PORT,
//! ABACUS_SIDECAR=1), the `abacus ready <url>` line on stdout, and `abacus notify <json>` lines (the daily
//! digest), which this shell shows as notifications. As a sidecar it also exits when its stdin closes, which
//! covers a crash or Force Quit of this process.

#[cfg(target_os = "macos")]
mod foreground_banner;
mod shell_env;

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, RunEvent, Theme, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_window_state::StateFlags;

/// The sidecar's port. Fixed so the origin (and with it the UI's prefs) stays the same across launches, and
/// so capabilities/localhost-sidecar.json can pin it. Outside the macOS ephemeral range, and not the
/// browser build's 4747.
const PORT: u16 = 47318;
const MAIN: &str = "main";
/// The Settings… menu item, which opens config.json until the page loads (and in the error window). Once it
/// has, src/ui/lib/menu-bar.ts rebuilds the menu bar with a Settings… item of its own that opens the
/// settings dialog instead.
const SETTINGS: &str = "settings";
const ERROR: &str = "error";
/// The URL scheme macOS hands to this app (registered in tauri.conf.json): `abacus://bead/<id>`.
const SCHEME: &str = "abacus";
const READY_PREFIX: &str = "abacus ready ";
/// A notification the server asks for: `abacus notify {"title":…,"body":…}` (src/server/main.ts, the digest).
const NOTIFY_PREFIX: &str = "abacus notify ";
/// How long Cmd+Q waits for the server to drain after SIGTERM before killing it. The server's own drain is 2s.
const QUIT_GRACE: Duration = Duration::from_secs(3);
/// Lines of server output kept for the error window.
const OUTPUT_LINES: usize = 40;
/// The abacus theme's `surface`, light and dark, so a resize or a slow first paint shows no white flash.
const LIGHT_BG: tauri::window::Color = tauri::window::Color(0xF6, 0xF6, 0xF7, 0xFF);
const DARK_BG: tauri::window::Color = tauri::window::Color(0x0F, 0x0F, 0x12, 0xFF);
/// Where the board window's traffic lights sit, so they're centred on the 52px top bar and line up with its
/// 20px left padding. The top bar leaves room for them (TopBar.svelte, `html.native`).
const TRAFFIC_LIGHTS: tauri::LogicalPosition<f64> = tauri::LogicalPosition { x: 20.0, y: 24.0 };
/// The last full-screen state sent to the board's page, so a live resize doesn't eval on every frame.
static FULLSCREEN: AtomicBool = AtomicBool::new(false);

#[derive(Default)]
struct Sidecar {
    child: Mutex<Option<CommandChild>>,
    /// Gets a message when the child exits. Taken by the quit path to wait on.
    exited: Mutex<Option<mpsc::Receiver<()>>>,
    /// Set once quitting starts, so the child's exit isn't shown as a crash and the second ExitRequested goes through.
    quitting: AtomicBool,
}

/// Where the server reads config.json, resolved from the sidecar's environment. A Dock-launched app's own env
/// lacks the login shell's ABACUS_CONFIG, so Settings… must use the same one the server got.
#[derive(Default)]
struct ConfigDir(Mutex<Option<PathBuf>>);

/// The bead an `abacus://bead/<id>` link asked for, from a link opened before the board's page exists. Taken
/// when the board window is created, which loads it with `?bead=<id>`.
#[derive(Default)]
struct PendingBead(Mutex<Option<String>>);

fn main() {
    tauri::Builder::default()
        // First, so a second launch focuses this one before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            show_existing(app);
            // A link passed as an argument of the second launch (Linux and Windows do this; macOS sends it
            // as an open-URL event instead).
            for url in args.iter().filter_map(|a| a.parse::<Url>().ok()) {
                open_link(app, &url);
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Restore size and position, but not visibility: windows stay hidden until their page has loaded.
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .with_denylist(&[ERROR])
                .build(),
        )
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        // The standard macOS menus. The Edit menu is what makes Cmd+C/V/X/A work in text inputs. Once the
        // board's page loads, src/ui/lib/menu-bar.ts replaces this with the same menus plus the app's own items.
        .menu(build_menu)
        .on_menu_event(|app, event| {
            if event.id() == SETTINGS {
                open_settings(app);
            }
        })
        .manage(Sidecar::default())
        .manage(ConfigDir::default())
        .manage(PendingBead::default())
        .setup(|app| {
            let app = app.handle();
            #[cfg(target_os = "macos")]
            foreground_banner::install();
            // Registered before any notification is shown, or the plugin doesn't wait for its click.
            let handle = app.clone();
            app.notification()
                .on_action(move |_| show_attention(&handle))?;
            // Links opened while the app runs, and the one that launched it (which can arrive either way).
            let handle = app.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    open_link(&handle, &url);
                }
            });
            if let Some(urls) = app.deep_link().get_current()? {
                for url in urls {
                    open_link(app, &url);
                }
            }
            if tauri::is_dev() {
                // `bun run app:dev`: the server and Vite run from beforeDevCommand; load Vite.
                let url = app
                    .config()
                    .build
                    .dev_url
                    .clone()
                    .expect("devUrl is set in tauri.conf.json");
                // No sidecar spawn from here, so this process's env is the nearest thing to what the server got.
                let vars: Vec<_> = std::env::vars().collect();
                *app.state::<ConfigDir>().0.lock().unwrap() = Some(config_dir(&vars));
                open_window(app, MAIN, WebviewUrl::External(url), None)?;
            } else {
                // Off the main thread: asking the login shell for its environment takes a moment (up to a timeout).
                let app = app.clone();
                std::thread::spawn(move || {
                    let env = sidecar_env();
                    *app.state::<ConfigDir>().0.lock().unwrap() = Some(config_dir(&env.vars));
                    if let Err(e) = spawn_sidecar(&app, env) {
                        show_error(&app, &format!("Could not start the abacus server: {e}"));
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the board (Cmd+W, the red button) hides it; the server keeps running, and the Dock icon
            // shows it again. Cmd+Q quits.
            match event {
                WindowEvent::CloseRequested { api, .. } if window.label() == MAIN => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                // Entering and leaving full screen both end in a resize.
                WindowEvent::Resized(_) if window.label() == MAIN => {
                    if let Some(webview) = window.get_webview_window(MAIN) {
                        let full = webview.is_fullscreen().unwrap_or(false);
                        if FULLSCREEN.swap(full, Ordering::SeqCst) != full {
                            send_fullscreen(&webview, full);
                        }
                    }
                }
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build the abacus app")
        .run(|app, event| match event {
            RunEvent::Reopen { .. } => show_existing(app),
            RunEvent::ExitRequested { api, .. } => {
                let state = app.state::<Sidecar>();
                // The second pass (from app.exit below) goes through.
                if state.quitting.swap(true, Ordering::SeqCst) {
                    return;
                }
                let Some(child) = state.child.lock().unwrap().take() else {
                    return;
                };
                // Don't exit until the server has drained, or a quit mid-write could cut off a bd call.
                api.prevent_exit();
                let exited = state.exited.lock().unwrap().take();
                let app = app.clone();
                std::thread::spawn(move || {
                    stop_sidecar(child, exited);
                    app.exit(0);
                });
            }
            RunEvent::Exit => {
                // Backstop for an exit that skipped ExitRequested. The stdin close covers a crash.
                if let Some(child) = app.state::<Sidecar>().child.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
            _ => {}
        });
}

/// SIGTERM (the server drains its bd queue, up to 2s), then SIGKILL if it's still there after QUIT_GRACE.
fn stop_sidecar(child: CommandChild, exited: Option<mpsc::Receiver<()>>) {
    // SAFETY: kill(2) on our own child's pid; a stale pid at worst fails with ESRCH.
    unsafe { libc::kill(child.pid() as libc::pid_t, libc::SIGTERM) };
    let gone = exited.is_some_and(|rx| rx.recv_timeout(QUIT_GRACE).is_ok());
    if !gone {
        let _ = child.kill();
    }
}

/// The environment for the sidecar, beyond its own flags.
struct SidecarEnv {
    vars: Vec<(String, String)>,
    /// Why the login shell's environment couldn't be read, shown if the server then fails to start.
    note: Option<String>,
}

/// The login shell's environment (see shell_env), or this process's with a wider PATH if the shell can't say.
fn sidecar_env() -> SidecarEnv {
    match shell_env::login_env() {
        Ok(vars) => SidecarEnv { vars, note: None },
        Err(e) => {
            eprintln!("abacus: using a fallback PATH: {e}");
            SidecarEnv {
                vars: vec![("PATH".to_string(), shell_env::fallback_path())],
                note: Some(format!(
                    "Could not read your login shell's environment ({e}), so the server ran with a guessed PATH \
                     and without your shell's exports."
                )),
            }
        }
    }
}

/// Start the server on PORT and open the board once it prints its ready line. If it exits (at startup, e.g.
/// the port is taken, or later), show its output in an error window.
fn spawn_sidecar(app: &AppHandle, env: SidecarEnv) -> Result<(), tauri_plugin_shell::Error> {
    let state = app.state::<Sidecar>();
    // Cmd+Q while the shell was being asked: don't start a server nothing will stop.
    if state.quitting.load(Ordering::SeqCst) {
        return Ok(());
    }
    let (mut rx, child) = app
        .shell()
        .sidecar("abacus-server")?
        // The shell's variables first, so the app's own flags win.
        .envs(env.vars)
        .env("ABACUS_PORT", PORT.to_string())
        .env("ABACUS_SIDECAR", "1")
        .spawn()?;
    let note = env.note;
    let (exited_tx, exited_rx) = mpsc::channel();
    *state.child.lock().unwrap() = Some(child);
    *state.exited.lock().unwrap() = Some(exited_rx);

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut output: VecDeque<String> = VecDeque::new();
        let mut keep = |line: String| {
            if output.len() == OUTPUT_LINES {
                output.pop_front();
            }
            output.push_back(line);
        };
        let mut ready = false;
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes).trim_end().to_string();
                    println!("{line}");
                    if let Some(json) = line.strip_prefix(NOTIFY_PREFIX) {
                        notify(&app, json);
                    }
                    if !ready && line.starts_with(READY_PREFIX) {
                        ready = true;
                        let url = format!("http://127.0.0.1:{PORT}/")
                            .parse()
                            .expect("a valid URL");
                        if let Err(e) = open_window(&app, MAIN, WebviewUrl::External(url), None) {
                            keep(format!("could not open the window: {e}"));
                        }
                    }
                    keep(line);
                }
                CommandEvent::Stderr(bytes) => {
                    let line = String::from_utf8_lossy(&bytes).trim_end().to_string();
                    eprintln!("{line}");
                    keep(line);
                }
                CommandEvent::Error(e) => keep(format!("error reading the server's output: {e}")),
                CommandEvent::Terminated(status) => {
                    let _ = exited_tx.send(());
                    let state = app.state::<Sidecar>();
                    state.child.lock().unwrap().take();
                    if !state.quitting.load(Ordering::SeqCst) {
                        let how = match (status.code, status.signal) {
                            (Some(code), _) => format!("exit code {code}"),
                            (None, Some(signal)) => format!("signal {signal}"),
                            (None, None) => "unknown status".to_string(),
                        };
                        let when = if ready {
                            "stopped"
                        } else {
                            "exited before it was ready"
                        };
                        let lines: Vec<&str> = output.iter().map(String::as_str).collect();
                        let note = note
                            .as_deref()
                            .map(|n| format!("\n\n{n}"))
                            .unwrap_or_default();
                        show_error(
                            &app,
                            &format!("The server {when} ({how}).\n\n{}{note}", lines.join("\n")),
                        );
                    }
                    break;
                }
                _ => {}
            }
        }
    });
    Ok(())
}

/// A window that stays hidden until its page has loaded (no blank flash), on the abacus theme's background.
fn open_window(
    app: &AppHandle,
    label: &str,
    url: WebviewUrl,
    init_script: Option<&str>,
) -> tauri::Result<WebviewWindow> {
    let shown = Arc::new(AtomicBool::new(false));
    let (width, height, title) = if label == MAIN {
        (1280.0, 820.0, "Abacus")
    } else {
        (640.0, 420.0, "Abacus: server stopped")
    };
    let is_main = label == MAIN;
    let url = match (is_main, url) {
        (true, WebviewUrl::External(mut external)) => {
            if let Some(id) = app.state::<PendingBead>().0.lock().unwrap().take() {
                external.query_pairs_mut().append_pair("bead", &id);
            }
            WebviewUrl::External(external)
        }
        (_, url) => url,
    };
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .inner_size(width, height)
        .min_inner_size(480.0, 320.0)
        .visible(false)
        .background_color(LIGHT_BG)
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            // Every load, since a reload starts the page without the class.
            if is_main {
                let full = window.is_fullscreen().unwrap_or(false);
                FULLSCREEN.store(full, Ordering::SeqCst);
                send_fullscreen(&window, full);
            }
            // Only the first load: a later reload mustn't re-show a window the user has hidden.
            if !shown.swap(true, Ordering::SeqCst) {
                let _ = window.show();
                let _ = window.set_focus();
            }
        });
    // No title bar strip: the page runs to the window's top edge and the traffic lights float over it. The page
    // drags the window by its own top bar (data-tauri-drag-region).
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
        if is_main {
            builder = builder.traffic_light_position(TRAFFIC_LIGHTS);
        }
    }
    if let Some(script) = init_script {
        builder = builder.initialization_script(script);
    }
    let window = builder.build()?;
    if window.theme().ok() == Some(Theme::Dark) {
        let _ = window.set_background_color(Some(DARK_BG));
    }
    Ok(window)
}

/// Tell the board's page whether the window is in full screen, where the traffic lights hide and the top bar
/// drops the room it leaves for them. A class on <html>, set from here because the page gets no event for it.
fn send_fullscreen(window: &WebviewWindow, full: bool) {
    let _ = window.eval(format!(
        "document.documentElement.classList.toggle('fullscreen', {full})"
    ));
}

/// Replace the board with a window showing why the server stopped. Closing it quits the app.
fn show_error(app: &AppHandle, message: &str) {
    if app.get_webview_window(ERROR).is_none() {
        let script = format!(
            "window.__ABACUS_ERROR__ = {};",
            serde_json::to_string(message).expect("a string serializes")
        );
        if let Err(e) = open_window(
            app,
            ERROR,
            WebviewUrl::App("error.html".into()),
            Some(&script),
        ) {
            eprintln!("could not open the error window: {e}\n{message}");
            app.exit(1);
            return;
        }
    }
    // After the error window exists, so closing the board doesn't count as the last window closing.
    if let Some(main) = app.get_webview_window(MAIN) {
        let _ = main.destroy();
    }
}

/// Show a notification from an `abacus notify` line. Clicking it runs show_attention (registered in setup).
fn notify(app: &AppHandle, json: &str) {
    let message: serde_json::Value = match serde_json::from_str(json) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("abacus: ignoring a malformed notify line ({e}): {json}");
            return;
        }
    };
    let text = |key: &str| {
        message
            .get(key)
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string()
    };
    let result = app
        .notification()
        .builder()
        .title(text("title"))
        .body(text("body"))
        .show();
    if let Err(e) = result {
        eprintln!("abacus: could not show a notification: {e}");
    }
}

/// A notification was clicked: show the board and open the Big Picture's needs-attention drawer
/// (window.__abacusShowAttention, set by src/ui/components/Shell.svelte). With the error window up, just show it.
fn show_attention(app: &AppHandle) {
    show_existing(app);
    if app.get_webview_window(ERROR).is_some() {
        return;
    }
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.eval("window.__abacusShowAttention?.()");
    }
}

/// The bead id in an `abacus://bead/<id>` link, or None for any other URL.
fn bead_from_link(url: &Url) -> Option<String> {
    if url.scheme() != SCHEME || url.host_str() != Some("bead") {
        return None;
    }
    let id = url.path().strip_prefix('/')?;
    (!id.is_empty() && !id.contains('/')).then(|| id.to_string())
}

/// An `abacus://` link was opened: bring the app forward and show its bead. Before the board's page exists the
/// id is kept for the window's first load (`?bead=<id>`, which Shell.svelte reads); after, the page is asked
/// directly (window.__abacusOpenBead), which waits for the beads and ignores an id it doesn't have.
fn open_link(app: &AppHandle, url: &Url) {
    // Any abacus:// link brings the board forward, even one that names no bead.
    show_existing(app);
    let Some(id) = bead_from_link(url) else {
        eprintln!("abacus: ignoring a link it can't open: {url}");
        return;
    };
    if app.get_webview_window(ERROR).is_some() {
        return;
    }
    match app.get_webview_window(MAIN) {
        Some(window) => {
            let id = serde_json::to_string(&id).expect("a string serializes");
            let _ = window.eval(format!("window.__abacusOpenBead?.({id})"));
        }
        None => *app.state::<PendingBead>().0.lock().unwrap() = Some(id),
    }
}

/// The Dock icon or a second launch: show and focus whichever window there is.
fn show_existing(app: &AppHandle) {
    let Some(window) = app
        .get_webview_window(ERROR)
        .or_else(|| app.get_webview_window(MAIN))
    else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// The standard macOS menus with Settings… (Cmd+,) added to the app menu, where Tauri's default has none. The Edit
/// menu is what makes Cmd+C/V/X/A work in text inputs.
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    // The first submenu is the app menu: About, separator, Services… Settings… goes after the first separator.
    if let Some(tauri::menu::MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
        let settings = MenuItem::with_id(app, SETTINGS, "Settings…", true, Some("CmdOrCtrl+,"))?;
        let separator = PredefinedMenuItem::separator(app)?;
        app_menu.insert_items(&[&settings, &separator], 2)?;
    }
    Ok(menu)
}

/// Mirrors `configDirFor` in src/server/config.ts: $ABACUS_CONFIG (with a leading `~` expanded) if non-empty,
/// else ~/.config/abacus.
fn config_dir(vars: &[(String, String)]) -> PathBuf {
    let get = |key: &str| vars.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str());
    let home = get("HOME")
        .map(str::to_string)
        .or_else(|| std::env::var("HOME").ok())
        .unwrap_or_default();
    match get("ABACUS_CONFIG").filter(|v| !v.is_empty()) {
        Some("~") => PathBuf::from(home),
        Some(v) if v.starts_with("~/") => PathBuf::from(format!("{home}{}", &v[1..])),
        Some(v) => PathBuf::from(v),
        None => PathBuf::from(format!("{home}/.config/abacus")),
    }
}

/// Open config.json in the user's default app for .json; if it doesn't exist yet, reveal its folder in Finder
/// (creating the folder if needed) so there's somewhere to put one.
fn open_settings(app: &AppHandle) {
    let dir = app
        .state::<ConfigDir>()
        .0
        .lock()
        .unwrap()
        .clone()
        .unwrap_or_else(|| config_dir(&std::env::vars().collect::<Vec<_>>()));
    let file = dir.join("config.json");
    let result = if file.exists() {
        app.opener().open_path(file.to_string_lossy(), None::<&str>)
    } else {
        std::fs::create_dir_all(&dir)
            .map_err(tauri_plugin_opener::Error::from)
            .and_then(|_| app.opener().reveal_item_in_dir(&dir))
    };
    if let Err(e) = result {
        eprintln!("abacus: could not open settings ({}): {e}", file.display());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bead(link: &str) -> Option<String> {
        bead_from_link(&link.parse().unwrap())
    }

    #[test]
    fn reads_the_id_of_a_bead_link() {
        assert_eq!(bead("abacus://bead/proj-abc.15"), Some("proj-abc.15".into()));
    }

    #[test]
    fn ignores_links_that_do_not_name_a_bead() {
        assert_eq!(bead("abacus://bead/"), None);
        assert_eq!(bead("abacus://bead"), None);
        assert_eq!(bead("abacus://board/proj-abc"), None);
        assert_eq!(bead("abacus://bead/a/b"), None);
        assert_eq!(bead("https://bead/proj-abc"), None);
    }
}
