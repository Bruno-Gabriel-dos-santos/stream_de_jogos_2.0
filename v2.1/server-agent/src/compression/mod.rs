pub mod rle;

use crate::capture::CapturedFrame;

/// Compression trait for frame encoding
pub trait FrameCompressor: Send {
    /// Compress a captured frame into a binary buffer ready for transmission
    fn compress(&self, frame: &CapturedFrame) -> Result<Vec<u8>, CompressionError>;
}

#[derive(Debug)]
pub enum CompressionError {
    EncodeFailed(String),
}

impl std::fmt::Display for CompressionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CompressionError::EncodeFailed(s) => write!(f, "Compression failed: {}", s),
        }
    }
}

impl std::error::Error for CompressionError {}
