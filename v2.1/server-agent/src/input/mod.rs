use serde::{Deserialize, Serialize};

/// Input event received from a viewer
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum InputEvent {
    #[serde(rename = "keydown")]
    KeyDown {
        key: String,
        code: String,
        #[serde(default)]
        modifiers: Modifiers,
    },
    #[serde(rename = "keyup")]
    KeyUp {
        key: String,
        code: String,
        #[serde(default)]
        modifiers: Modifiers,
    },
    #[serde(rename = "mousemove")]
    MouseMove {
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        dx: f64,
        #[serde(default)]
        dy: f64,
    },
    #[serde(rename = "mousedown")]
    MouseDown {
        button: u8,
        #[serde(default)]
        modifiers: Modifiers,
    },
    #[serde(rename = "mouseup")]
    MouseUp {
        button: u8,
        #[serde(default)]
        modifiers: Modifiers,
    },
    #[serde(rename = "mousewheel")]
    MouseWheel {
        #[serde(default)]
        delta_x: f64,
        #[serde(default)]
        delta_y: f64,
        #[serde(default)]
        delta_z: f64,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Modifiers {
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub meta: bool,
}

/// Platform-specific input replay
pub trait InputReplay: Send {
    fn replay(&self, event: &InputEvent) -> Result<(), InputError>;
}

#[derive(Debug)]
pub enum InputError {
    ReplayFailed(String),
    PlatformNotSupported,
}

impl std::fmt::Display for InputError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            InputError::ReplayFailed(s) => write!(f, "Input replay failed: {}", s),
            InputError::PlatformNotSupported => write!(f, "Input replay not supported on this platform"),
        }
    }
}

impl std::error::Error for InputError {}

// Platform-specific input replay
#[cfg(target_os = "windows")]
mod replay_windows;
#[cfg(target_os = "windows")]
pub use replay_windows::WindowsInputReplay;

#[cfg(target_os = "linux")]
mod replay_linux;
#[cfg(target_os = "linux")]
pub use replay_linux::LinuxInputReplay;

#[cfg(target_os = "macos")]
mod replay_macos;
#[cfg(target_os = "macos")]
pub use replay_macos::MacInputReplay;

/// Create the appropriate input replay for the current platform
pub fn create_input_replay() -> Result<Box<dyn InputReplay>, InputError> {
    #[cfg(target_os = "windows")]
    {
        Ok(Box::new(WindowsInputReplay::new()))
    }
    #[cfg(target_os = "linux")]
    {
        Ok(Box::new(LinuxInputReplay::new()))
    }
    #[cfg(target_os = "macos")]
    {
        Ok(Box::new(MacInputReplay::new()?))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        Err(InputError::PlatformNotSupported)
    }
}
