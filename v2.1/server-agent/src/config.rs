use serde::Deserialize;
use std::path::PathBuf;

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    /// Relay server URL (e.g., "http://localhost:3000")
    pub relay_url: String,
    /// JWT token for agent authentication
    pub agent_token: String,
    /// Capture configuration
    #[serde(default)]
    pub capture: CaptureConfig,
    /// Audio configuration
    #[serde(default)]
    pub audio: AudioConfig,
    /// Compression configuration
    #[serde(default)]
    pub compression: CompressionConfig,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CaptureConfig {
    /// Target FPS for capture
    #[serde(default = "default_fps")]
    pub fps: u32,
    /// Monitor/display index to capture (0 = primary)
    #[serde(default)]
    pub display_index: u32,
    /// Capture region (None = full display)
    pub region: Option<CaptureRegion>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CaptureRegion {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AudioConfig {
    /// Whether to capture audio
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Opus bitrate in bps
    #[serde(default = "default_opus_bitrate")]
    pub bitrate: u32,
    /// Audio input device name (None = system default/output loopback)
    pub device: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CompressionConfig {
    /// RLE compression enabled
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Number of threads for parallel RLE (default 3 for RGB channels)
    #[serde(default = "default_rle_threads")]
    pub threads: u32,
}

fn default_fps() -> u32 { 30 }
fn default_true() -> bool { true }
fn default_opus_bitrate() -> u32 { 128000 }
fn default_rle_threads() -> u32 { 3 }

impl Default for CaptureConfig {
    fn default() -> Self {
        Self { fps: 30, display_index: 0, region: None }
    }
}

impl Default for AudioConfig {
    fn default() -> Self {
        Self { enabled: true, bitrate: 128000, device: None }
    }
}

impl Default for CompressionConfig {
    fn default() -> Self {
        Self { enabled: true, threads: 3 }
    }
}

impl Config {
    /// Load config from a TOML file
    pub fn from_file(path: &str) -> Result<Self, Box<dyn std::error::Error>> {
        let content = std::fs::read_to_string(path)?;
        let config: Config = toml::from_str(&content)?;
        Ok(config)
    }

    /// Create from environment variables
    pub fn from_env() -> Result<Self, Box<dyn std::error::Error>> {
        Ok(Config {
            relay_url: std::env::var("RELAY_URL")
                .unwrap_or_else(|_| "http://localhost:3000".to_string()),
            agent_token: std::env::var("AGENT_TOKEN")
                .map_err(|_| "AGENT_TOKEN environment variable is required")?,
            capture: CaptureConfig::default(),
            audio: AudioConfig::default(),
            compression: CompressionConfig::default(),
        })
    }
}
