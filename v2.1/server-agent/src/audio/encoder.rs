use super::AudioConfig;

/// Opus audio encoder wrapper
pub struct OpusEncoder {
    encoder: opus::Encoder,
    sample_rate: u32,
    channels: u16,
}

impl OpusEncoder {
    pub fn new(config: &AudioConfig) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let encoder = opus::Encoder::new(
            config.sample_rate,
            opus::Channels::Stereo,
            opus::Application::Audio,
        )?;

        Ok(Self {
            encoder,
            sample_rate: config.sample_rate,
            channels: config.channels,
        })
    }

    /// Encode a frame of interleaved PCM samples (i16) into Opus bytes
    pub fn encode(&mut self, pcm: &[i16]) -> Result<Vec<u8>, opus::Error> {
        let frame_size = (self.sample_rate as usize * 20 / 1000); // 20ms frames
        self.encoder.encode_vec(pcm, frame_size)
    }

    pub fn sample_rate(&self) -> u32 { self.sample_rate }
    pub fn channels(&self) -> u16 { self.channels }
}
