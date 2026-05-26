use std::error::Error;
use std::fmt;

pub mod encoder;

pub use encoder::OpusEncoder;

/// Audio capture configuration
pub struct AudioConfig {
    pub sample_rate: u32,
    pub channels: u16,
    pub frame_duration_ms: u32, // 20ms is standard for Opus
}

impl Default for AudioConfig {
    fn default() -> Self {
        Self {
            sample_rate: 48000,
            channels: 2,
            frame_duration_ms: 20,
        }
    }
}

impl AudioConfig {
    pub fn frame_size(&self) -> usize {
        (self.sample_rate * self.frame_duration_ms / 1000) as usize * self.channels as usize
    }
}

/// Audio capture trait
pub trait AudioCapture: Send {
    fn start(&mut self, config: &AudioConfig) -> Result<(), AudioError>;
    fn read_frame(&mut self) -> Result<Vec<i16>, AudioError>;
    fn stop(&mut self);
}

#[derive(Debug)]
pub enum AudioError {
    DeviceNotFound,
    CaptureFailed(String),
}

impl fmt::Display for AudioError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AudioError::DeviceNotFound => write!(f, "Audio device not found"),
            AudioError::CaptureFailed(s) => write!(f, "Audio capture failed: {}", s),
        }
    }
}

impl Error for AudioError {}
