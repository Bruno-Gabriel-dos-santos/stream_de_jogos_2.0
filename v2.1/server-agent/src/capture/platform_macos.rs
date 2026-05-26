use super::{CaptureError, CapturedFrame, DirtyRect, ScreenCapture};
use std::time::{SystemTime, UNIX_EPOCH};

// macOS screen capture using CoreGraphics as fallback.
// Primary path is ScreenCaptureKit (requires macOS 12.3+).
// CoreGraphics works on all macOS versions.

pub struct MacScreenCapture {
    initialized: bool,
    width: u32,
    height: u32,
    display_index: u32,
}

impl MacScreenCapture {
    pub fn new() -> Result<Self, CaptureError> {
        Ok(Self {
            initialized: false,
            width: 1920,
            height: 1080,
            display_index: 0,
        })
    }
}

impl ScreenCapture for MacScreenCapture {
    fn init(&mut self, display_index: u32) -> Result<(), CaptureError> {
        self.display_index = display_index;

        #[cfg(target_os = "macos")]
        {
            use core_foundation::base::TCFType;
            use core_graphics::display::{CGDisplay, CGDisplayBounds};

            // Get display dimensions
            if let Some(display) = CGDisplay::active_displays()
                .ok()
                .and_then(|displays| displays.get(display_index as usize).copied())
            {
                let bounds = CGDisplayBounds(display);
                self.width = bounds.size.width as u32;
                self.height = bounds.size.height as u32;
            }
        }

        self.initialized = true;
        log::info!("macOS capture initialized: {}x{}", self.width, self.height);
        Ok(())
    }

    fn capture_frame(&mut self) -> Result<CapturedFrame, CaptureError> {
        if !self.initialized {
            return Err(CaptureError::CaptureFailed("Not initialized".into()));
        }

        let size = (self.width * self.height * 3) as usize;
        let mut data = vec![0u8; size];

        #[cfg(target_os = "macos")]
        {
            use core_graphics::image::CGImage;
            use core_graphics::display::CGDisplay;
            use core_graphics::color_space::CGColorSpace;

            if let Some(display) = CGDisplay::active_displays()
                .ok()
                .and_then(|d| d.get(self.display_index as usize).copied())
            {
                if let Some(image) = CGDisplay::screenshot(display) {
                    // CGDisplay::screenshot returns CGImage
                    // Get pixel data
                    let width = image.width() as u32;
                    let height = image.height() as u32;
                    let bpr = image.bytes_per_row();
                    let raw_data = image.data();

                    if let Some(pixels) = raw_data {
                        let bytes = pixels.as_ref();
                        // Convert BGRA to RGB
                        let mut idx = 0;
                        for row in 0..height as usize {
                            let row_start = row * bpr;
                            for col in 0..width as usize {
                                let src = row_start + col * 4;
                                if src + 3 < bytes.len() && idx + 2 < data.len() {
                                    data[idx] = bytes[src + 2];     // R
                                    data[idx + 1] = bytes[src + 1]; // G
                                    data[idx + 2] = bytes[src];     // B
                                    idx += 3;
                                }
                            }
                        }
                    }
                }
            }
        }

        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;

        Ok(CapturedFrame {
            data,
            width: self.width,
            height: self.height,
            timestamp_ms: now,
        })
    }

    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn dirty_rects(&self) -> Option<&[DirtyRect]> {
        None
    }
}
