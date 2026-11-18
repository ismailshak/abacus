fn main() {
    // App commands called from the sidecar's origin need an app manifest (AppManifest::commands) and
    // an allow-<cmd> in the capability; there are none yet.
    tauri_build::build()
}
