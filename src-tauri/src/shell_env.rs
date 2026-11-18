//! The environment a login shell would give the user, for the sidecar.
//!
//! An app launched from the Dock or Finder starts with launchd's environment: PATH is /usr/bin:/bin:/usr/sbin:/sbin
//! (no Homebrew, no mise) and none of the exports in the shell's startup files. The server runs bd and the config's
//! hooks, which need both (e.g. a hook's `#!/usr/bin/env node` and the token it reads), so ask the user's login
//! shell for its environment once at launch and hand all of it to the sidecar.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

/// Brackets `env -0`'s output, so whatever the startup files print around it is ignored.
const MARKER: &str = "__ABACUS_SHELL_ENV__";
/// A startup file that waits on something (a prompt, the network) mustn't keep the app from starting.
const TIMEOUT: Duration = Duration::from_secs(5);
/// Set by the shell for itself, or meaningless in another process.
const SKIP: &[&str] = &["PWD", "OLDPWD", "SHLVL", "_"];
/// Searched after the current PATH when the shell can't be asked, so a Homebrew or mise bd is still found.
const FALLBACK_DIRS: &[&str] = &[
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "~/.local/share/mise/shims",
];

/// The login shell's environment, or why it couldn't be read.
pub fn login_env() -> Result<Vec<(String, String)>, String> {
    let shell = user_shell();
    let script = format!("printf %s {MARKER}; /usr/bin/env -0; printf %s {MARKER}");
    // -i as well as -l: zsh reads .zshrc (where `mise activate` usually lives) only for an interactive shell.
    let mut child = Command::new(&shell)
        .args(["-l", "-i", "-c", &script])
        .current_dir(std::env::var_os("HOME").unwrap_or_else(|| "/".into()))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("could not run {shell}: {e}"))?;
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let (tx, rx) = mpsc::channel();
    // Stop at the closing marker rather than EOF: a startup file can leave a background process holding stdout open.
    std::thread::spawn(move || {
        let mut out = Vec::new();
        let mut buf = [0u8; 8192];
        loop {
            match stdout.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    out.extend_from_slice(&buf[..n]);
                    if between_markers(&out).is_some() {
                        break;
                    }
                }
            }
        }
        let _ = tx.send(out);
    });
    let out = rx.recv_timeout(TIMEOUT);
    // Done with it either way; on a timeout this also unblocks the reader.
    let _ = child.kill();
    let _ = child.wait();
    let out = out.map_err(|_| format!("{shell} took over {}s to start", TIMEOUT.as_secs()))?;
    let vars = parse(&out).ok_or_else(|| format!("{shell} did not print its environment"))?;
    if !vars.iter().any(|(k, _)| k == "PATH") {
        return Err(format!("{shell} printed no PATH"));
    }
    Ok(vars)
}

/// The current PATH with the usual Homebrew and mise directories added, for when the shell can't be asked.
pub fn fallback_path() -> String {
    let home = std::env::var("HOME").unwrap_or_default();
    let mut dirs: Vec<String> = std::env::var("PATH")
        .unwrap_or_default()
        .split(':')
        .map(str::to_string)
        .collect();
    for dir in FALLBACK_DIRS {
        let dir = dir.replacen('~', &home, 1);
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    clean_path(&dirs.join(":"))
}

/// $SHELL (launchd sets it from the account, even for a Dock launch), else zsh, the macOS default.
fn user_shell() -> String {
    match std::env::var("SHELL") {
        Ok(shell) if shell.starts_with('/') && Path::new(&shell).exists() => shell,
        _ => "/bin/zsh".to_string(),
    }
}

fn between_markers(out: &[u8]) -> Option<&[u8]> {
    let marker = MARKER.as_bytes();
    let start = find(out, marker)? + marker.len();
    let len = find(&out[start..], marker)?;
    Some(&out[start..start + len])
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// `env -0`'s NUL-separated KEY=value entries from between the markers, minus SKIP. PATH loses relative entries
/// (e.g. node_modules/.bin), which would resolve against whatever directory a hook runs in.
fn parse(out: &[u8]) -> Option<Vec<(String, String)>> {
    let body = between_markers(out)?;
    let vars = body
        .split(|&b| b == 0)
        .filter_map(|entry| {
            let entry = String::from_utf8_lossy(entry);
            let (key, value) = entry.split_once('=')?;
            if key.is_empty() || SKIP.contains(&key) {
                return None;
            }
            let value = if key == "PATH" {
                clean_path(value)
            } else {
                value.to_string()
            };
            Some((key.to_string(), value))
        })
        .collect();
    Some(vars)
}

fn clean_path(path: &str) -> String {
    let mut seen: Vec<&str> = Vec::new();
    for dir in path.split(':') {
        if dir.starts_with('/') && !seen.contains(&dir) {
            seen.push(dir);
        }
    }
    seen.join(":")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn output(body: &str) -> Vec<u8> {
        format!("motd noise\n{MARKER}{body}{MARKER}trailing").into_bytes()
    }

    #[test]
    fn parses_entries_between_the_markers() {
        let vars = parse(&output("A=1\0B=x=y\0MULTI=line1\nline2\0")).unwrap();
        assert_eq!(
            vars,
            vec![
                ("A".into(), "1".into()),
                ("B".into(), "x=y".into()),
                ("MULTI".into(), "line1\nline2".into()),
            ]
        );
    }

    #[test]
    fn skips_shell_only_vars_and_malformed_entries() {
        let vars = parse(&output(
            "PWD=/\0SHLVL=2\0_=/usr/bin/env\0noequals\0=v\0KEEP=1\0",
        ))
        .unwrap();
        assert_eq!(vars, vec![("KEEP".into(), "1".into())]);
    }

    #[test]
    fn path_drops_relative_empty_and_repeated_dirs() {
        let vars = parse(&output(
            "PATH=node_modules/.bin:/opt/homebrew/bin::/usr/bin:/opt/homebrew/bin\0",
        ))
        .unwrap();
        assert_eq!(
            vars,
            vec![("PATH".into(), "/opt/homebrew/bin:/usr/bin".into())]
        );
    }

    #[test]
    fn no_closing_marker_is_no_environment() {
        assert!(parse(format!("{MARKER}A=1\0").as_bytes()).is_none());
        assert!(parse(b"A=1\0").is_none());
    }

    #[test]
    fn reads_a_real_login_shell() {
        let vars = login_env().expect("the login shell's environment");
        let path = &vars.iter().find(|(k, _)| k == "PATH").unwrap().1;
        assert!(path.split(':').any(|d| d == "/usr/bin"), "PATH: {path}");
    }
}
