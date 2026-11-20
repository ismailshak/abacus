//! Show notification banners while Abacus is the frontmost app.
//!
//! tauri-plugin-notification posts through mac-notification-sys, which uses the legacy NSUserNotificationCenter
//! and installs its own delegate class, `NotificationCenterDelegate` (it also routes clicks to on_action). That
//! delegate has no `userNotificationCenter:shouldPresentNotification:`, so macOS skips the banner for the
//! frontmost app and only files the notification in Notification Center. We add that one method to the existing
//! class with the objc runtime instead of replacing the delegate, so click handling is untouched.

use std::ffi::{c_char, CStr};

use objc2::ffi::{class_addMethod, sel_registerName};
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};

/// `-userNotificationCenter:shouldPresentNotification:` -> YES: always present, even when frontmost.
extern "C" fn should_present(
    _this: &AnyObject,
    _cmd: Sel,
    _center: &AnyObject,
    _notification: &AnyObject,
) -> Bool {
    Bool::YES
}

/// Call once at startup, before the first notification (the class is registered when the binary loads).
pub fn install() {
    let Some(class) = AnyClass::get(c"NotificationCenterDelegate") else {
        eprintln!(
            "abacus: notification delegate class not found; banners stay hidden while frontmost"
        );
        return;
    };
    // BOOL return; self, _cmd, center, notification. BOOL is a C bool on Apple Silicon and a signed char on Intel.
    #[cfg(target_arch = "aarch64")]
    let types: &CStr = c"B@:@@";
    #[cfg(not(target_arch = "aarch64"))]
    let types: &CStr = c"c@:@@";
    // SAFETY: should_present matches the selector's signature (BOOL, id, SEL, id, id); class is a live class.
    let imp: Imp = unsafe {
        std::mem::transmute::<extern "C" fn(&AnyObject, Sel, &AnyObject, &AnyObject) -> Bool, Imp>(
            should_present,
        )
    };
    let added = unsafe {
        class_addMethod(
            class as *const AnyClass as *mut AnyClass,
            sel_registerName(c"userNotificationCenter:shouldPresentNotification:".as_ptr())
                .expect("selector registers"),
            imp,
            types.as_ptr() as *const c_char,
        )
    };
    if !added.as_bool() {
        eprintln!("abacus: could not add shouldPresentNotification: to the notification delegate");
    }
}
