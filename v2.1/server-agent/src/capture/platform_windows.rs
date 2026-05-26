use super::{CaptureError, CapturedFrame, DirtyRect, ScreenCapture};
use std::time::{SystemTime, UNIX_EPOCH};

pub struct WindowsScreenCapture {
    initialized: bool,
    width: u32,
    height: u32,
    display_index: u32,
}

impl WindowsScreenCapture {
    pub fn new() -> Result<Self, CaptureError> {
        Ok(Self {
            initialized: false,
            width: 1920,
            height: 1080,
            display_index: 0,
        })
    }
}

impl ScreenCapture for WindowsScreenCapture {
    fn init(&mut self, display_index: u32) -> Result<(), CaptureError> {
        self.display_index = display_index;
        // Use DXGI Desktop Duplication API
        // In production: D3D11CreateDevice → IDXGIDevice → GetAdapter → GetOutput → DuplicateOutput
        // For now, use GDI fallback to get dimensions
        #[cfg(windows)]
        {
            use windows::Win32::Graphics::Gdi::{
                GetDC, ReleaseDC, GetDeviceCaps, HORZRES, VERTRES,
            };
            unsafe {
                let dc = GetDC(None);
                if dc.is_invalid() {
                    return Err(CaptureError::InitFailed("GetDC failed".into()));
                }
                self.width = GetDeviceCaps(dc, HORZRES) as u32;
                self.height = GetDeviceCaps(dc, VERTRES) as u32;
                ReleaseDC(None, dc);
            }
        }
        self.initialized = true;
        log::info!("Windows capture initialized: {}x{}", self.width, self.height);
        Ok(())
    }

    fn capture_frame(&mut self) -> Result<CapturedFrame, CaptureError> {
        if !self.initialized {
            return Err(CaptureError::CaptureFailed("Not initialized".into()));
        }

        let size = (self.width * self.height * 3) as usize;
        let mut data = vec![0u8; size];

        #[cfg(windows)]
        {
            use windows::Win32::Graphics::Gdi::{
                GetDC, ReleaseDC, CreateCompatibleDC, DeleteDC,
                CreateCompatibleBitmap, SelectObject, DeleteObject,
                BitBlt, GetDIBits, BITMAPINFO, BITMAPINFOHEADER,
                SRCCOPY, BI_RGB, DIB_RGB_COLORS,
                HDC, HBITMAP, HGDIOBJ,
            };
            use windows::Win32::Graphics::Dxgi::Common::RECT;

            unsafe {
                let screen_dc = GetDC(None);
                if screen_dc.is_invalid() {
                    return Err(CaptureError::CaptureFailed("GetDC failed".into()));
                }
                let mem_dc = CreateCompatibleDC(screen_dc);
                if mem_dc.is_invalid() {
                    ReleaseDC(None, screen_dc);
                    return Err(CaptureError::CaptureFailed("CreateCompatibleDC failed".into()));
                }

                let bitmap = CreateCompatibleBitmap(screen_dc, self.width as i32, self.height as i32);
                if bitmap.is_invalid() {
                    DeleteDC(mem_dc);
                    ReleaseDC(None, screen_dc);
                    return Err(CaptureError::CaptureFailed("CreateCompatibleBitmap failed".into()));
                }

                let old_obj = SelectObject(mem_dc, bitmap);
                let result = BitBlt(
                    mem_dc, 0, 0, self.width as i32, self.height as i32,
                    screen_dc, 0, 0, SRCCOPY,
                );

                if result.is_err() {
                    SelectObject(mem_dc, old_obj);
                    DeleteObject(bitmap);
                    DeleteDC(mem_dc);
                    ReleaseDC(None, screen_dc);
                    return Err(CaptureError::CaptureFailed("BitBlt failed".into()));
                }

                // GetDIBits to get RGB data (bottom-up DIB)
                let mut bmi = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER {
                        biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                        biWidth: self.width as i32,
                        biHeight: -(self.height as i32), // top-down
                        biPlanes: 1,
                        biBitCount: 24,
                        biCompression: BI_RGB.0 as u32,
                        biSizeImage: 0,
                        biXPelsPerMeter: 0,
                        biYPelsPerMeter: 0,
                        biClrUsed: 0,
                        biClrImportant: 0,
                    },
                    bmiColors: [Default::default(); 1],
                };

                GetDIBits(
                    mem_dc,
                    bitmap,
                    0,
                    self.height,
                    Some(data.as_mut_ptr() as *mut _),
                    &mut bmi,
                    DIB_RGB_COLORS,
                );

                SelectObject(mem_dc, old_obj);
                DeleteObject(bitmap);
                DeleteDC(mem_dc);
                ReleaseDC(None, screen_dc);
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
        None // GDI fallback: always full frame
    }
}
