#[cfg(target_os = "windows")]
mod capture_windows;
#[cfg(target_os = "linux")]
mod capture_linux;
#[cfg(target_os = "macos")]
mod capture_macos;
