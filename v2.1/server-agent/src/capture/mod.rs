use std::time::Duration;

/// Common trait for desktop capture across platforms
pub trait ScreenCapture: Send {
    /// Initialize the capture device
    fn init(&mut self, display_index: u32) -> Result<(), CaptureError>;

    /// Capture a single frame. Returns raw RGB 24-bit pixels (width * height * 3 bytes)
    fn capture_frame(&mut self) -> Result<CapturedFrame, CaptureError>;

    /// Get current display dimensions
    fn dimensions(&self) -> (u32, u32);

    /// Get the dirty rectangles (changed regions since last frame), if available.
    /// None = entire frame changed.
    fn dirty_rects(&self) -> Option<&[DirtyRect]>;

    /// Cleanup resources
    fn shutdown(&mut self) {}
}

#[derive(Debug, Clone)]
pub struct CapturedFrame {
    /// RGB 24-bit pixel data (width * height * 3 bytes)
    pub data: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// Time when the frame was captured (for latency measurement)
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct DirtyRect {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug)]
pub enum CaptureError {
    InitFailed(String),
    CaptureFailed(String),
    NoFrame,
    PlatformNotSupported,
}

impl std::fmt::Display for CaptureError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CaptureError::InitFailed(s) => write!(f, "Capture init failed: {}", s),
            CaptureError::CaptureFailed(s) => write!(f, "Capture failed: {}", s),
            CaptureError::NoFrame => write!(f, "No frame available"),
            CaptureError::PlatformNotSupported => write!(f, "Platform not supported"),
        }
    }
}

impl std::error::Error for CaptureError {}

// Platform-specific implementations
#[cfg(target_os = "windows")]
mod platform_windows;
#[cfg(target_os = "windows")]
pub use platform_windows::WindowsScreenCapture;

#[cfg(target_os = "linux")]
mod platform_linux;
#[cfg(target_os = "linux")]
pub use platform_linux::LinuxScreenCapture;

#[cfg(target_os = "macos")]
mod platform_macos;
#[cfg(target_os = "macos")]
pub use platform_macos::MacScreenCapture;

/// Create the appropriate screen capture for the current platform
pub fn create_capture() -> Result<Box<dyn ScreenCapture>, CaptureError> {
    #[cfg(target_os = "windows")]
    {
        Ok(Box::new(WindowsScreenCapture::new()?))
    }
    #[cfg(target_os = "linux")]
    {
        Ok(Box::new(LinuxScreenCapture::new()?))
    }
    #[cfg(target_os = "macos")]
    {
        Ok(Box::new(MacScreenCapture::new()?))
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        Err(CaptureError::PlatformNotSupported)
    }
}
