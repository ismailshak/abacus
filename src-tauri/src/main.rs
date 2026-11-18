//! The abacus desktop shell: runs the compiled abacus server as a sidecar and shows it in a native window.
//!
//! The server knows nothing about Tauri. Its contract with this shell is the env flags (ABACUS_PORT,
//! ABACUS_SIDECAR=1) and the `abacus ready <url>` line on stdout. As a sidecar it also exits when its stdin
//! closes, which covers a crash or Force Quit of this process.

mod shell_env;

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use tauri::menu::Menu;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, RunEvent, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_window_state::StateFlags;

/// The sidecar's port. Fixed so the origin (and with it the UI's prefs) stays the same across launches, and
/// so capabilities/localhost-sidecar.json can pin it. Outside the macOS ephemeral range, and not the
/// browser build's 4747.
const PORT: u16 = 47318;
const MAIN: &str = "main";
const ERROR: &str = "error";
const READY_PREFIX: &str = "abacus ready ";
/// How long Cmd+Q waits for the server to drain after SIGTERM before killing it. The server's own drain is 2s.
const QUIT_GRACE: Duration = Duration::from_secs(3);
/// Lines of server output kept for the error window.
const OUTPUT_LINES: usize = 40;
/// The default theme's `surface`, light and dark, so a resize or a slow first paint shows no white flash.
const LIGHT_BG: tauri::window::Color = tauri::window::Color(0xF6, 0xF6, 0xF7, 0xFF);
const DARK_BG: tauri::window::Color = tauri::window::Color(0x0F, 0x0F, 0x12, 0xFF);

#[derive(Default)]
struct Sidecar {
    child: Mutex<Option<CommandChild>>,
    /// Gets a message when the child exits. Taken by the quit path to wait on.
    exited: Mutex<Option<mpsc::Receiver<()>>>,
    /// Set once quitting starts, so the child's exit isn't shown as a crash and the second ExitRequested goes through.
    quitting: AtomicBool,
}

fn main() {
    tauri::Builder::default()
        // First, so a second launch focuses this one before anything else starts.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_existing(app)
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Restore size and position, but not visibility: windows stay hidden until their page has loaded.
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .with_denylist(&[ERROR])
                .build(),
        )
        .plugin(tauri_plugin_shell::init())
        // The standard macOS menus. The Edit menu is what makes Cmd+C/V/X/A work in text inputs.
        .menu(|app| Menu::default(app))
        .manage(Sidecar::default())
        .setup(|app| {
            let app = app.handle();
            if tauri::is_dev() {
                // `bun run app:dev`: the server and Vite run from beforeDevCommand; load Vite.
                let url = app
                    .config()
                    .build
                    .dev_url
                    .clone()
                    .expect("devUrl is set in tauri.conf.json");
                open_window(app, MAIN, WebviewUrl::External(url), None)?;
            } else {
                // Off the main thread: asking the login shell for its environment takes a moment (up to a timeout).
                let app = app.clone();
                std::thread::spawn(move || {
                    let env = sidecar_env();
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
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN {
                    api.prevent_close();
                    let _ = window.hide();
                }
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

/// A window that stays hidden until its page has loaded (no blank flash), on the default theme's background.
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
    let mut builder = WebviewWindowBuilder::new(app, label, url)
        .title(title)
        .inner_size(width, height)
        .min_inner_size(480.0, 320.0)
        .visible(false)
        .background_color(LIGHT_BG)
        .on_page_load(move |window, payload| {
            // Only the first load: a later reload mustn't re-show a window the user has hidden.
            if payload.event() == PageLoadEvent::Finished && !shown.swap(true, Ordering::SeqCst) {
                let _ = window.show();
                let _ = window.set_focus();
            }
        });
    if let Some(script) = init_script {
        builder = builder.initialization_script(script);
    }
    let window = builder.build()?;
    if window.theme().ok() == Some(Theme::Dark) {
        let _ = window.set_background_color(Some(DARK_BG));
    }
    Ok(window)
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
