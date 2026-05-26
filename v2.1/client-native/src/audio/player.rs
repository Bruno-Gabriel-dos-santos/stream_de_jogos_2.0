use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{Arc, Mutex};
use std::collections::VecDeque;

/// Simple audio player that queues Opus-decoded PCM frames for playback
pub struct AudioPlayer {
    _stream: Option<cpal::Stream>,
    buffer: Arc<Mutex<VecDeque<i16>>>,
    sample_rate: u32,
    channels: u16,
}

impl AudioPlayer {
    pub fn new() -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let host = cpal::default_host();
        let device = host.default_output_device()
            .ok_or("No audio output device available")?;

        let config = device.default_output_config()?;
        let sample_rate = config.sample_rate().0;
        let channels = config.channels();

        let buffer: Arc<Mutex<VecDeque<i16>>> = Arc::new(Mutex::new(VecDeque::new()));
        let buf_clone = Arc::clone(&buffer);

        let stream = device.build_output_stream(
            &config.into(),
            move |data: &mut [i16], _: &cpal::OutputCallbackInfo| {
                let mut buf = buf_clone.lock().unwrap();
                for sample in data.iter_mut() {
                    *sample = buf.pop_front().unwrap_or(0);
                }
            },
            |err| log::error!("Audio error: {}", err),
            None,
        )?;

        stream.play()?;

        Ok(Self {
            _stream: Some(stream),
            buffer,
            sample_rate,
            channels,
        })
    }

    /// Push decoded PCM data into the playback buffer
    pub fn push_pcm(&mut self, data: &[i16]) {
        let mut buf = self.buffer.lock().unwrap();
        buf.extend(data);
    }

    pub fn sample_rate(&self) -> u32 { self.sample_rate }
    pub fn channels(&self) -> u16 { self.channels }
}
