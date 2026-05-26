use super::{CompressionError, FrameCompressor};
use crate::capture::CapturedFrame;
use std::sync::Arc;

/// RLE Compressor — parallel RGB run-length encoding using tokio::spawn_blocking.
///
/// Output format:
///   [width: u32 LE][height: u32 LE]
///   [R-channel: u32 size LE][R data...]
///   [G-channel: u32 size LE][G data...]
///   [B-channel: u32 size LE][B data...]
///
/// Each channel encoding:
///   Sequence of (count: u16 LE, value: u8) pairs.
///   Repeated count times, then next pair.
pub struct RLECompressor {
    num_threads: u32,
}

impl RLECompressor {
    pub fn new(num_threads: u32) -> Self {
        Self { num_threads: num_threads.max(1).min(3) }
    }
}

impl Default for RLECompressor {
    fn default() -> Self {
        Self { num_threads: 3 }
    }
}

/// Extract a single channel from interleaved RGB data at the given offset (0=R, 1=G, 2=B)
fn extract_channel(data: Arc<[u8]>, channel_offset: usize) -> Vec<u8> {
    data.iter()
        .skip(channel_offset)
        .step_by(3)
        .copied()
        .collect()
}

impl FrameCompressor for RLECompressor {
    fn compress(&self, frame: &CapturedFrame) -> Result<Vec<u8>, CompressionError> {
        let total_pixels = (frame.width * frame.height) as usize;
        let expected_size = total_pixels * 3;

        if frame.data.len() != expected_size {
            return Err(CompressionError::EncodeFailed(
                format!("Unexpected data size: {} (expected {})", frame.data.len(), expected_size)
            ));
        }

        // Use Arc to share frame data without cloning
        let frame_data: Arc<[u8]> = Arc::from(frame.data.as_slice());

        // Process channels sequentially inside spawn_blocking (avoids blocking tokio worker)
        // The 3 channels are processed in parallel within a single spawn_blocking call
        let num_threads = self.num_threads;
        let frame_data_clone = Arc::clone(&frame_data);

        let (r_encoded, g_encoded, b_encoded) = tokio::task::block_in_place(move || {
            let r_data = extract_channel(frame_data_clone, 0);
            let g_data = extract_channel(Arc::clone(&frame_data_clone), 1);
            let b_data = extract_channel(frame_data_clone, 2);

            if num_threads >= 2 {
                // Use rayon-style scoped threads (safe since OS threads, not tokio)
                let r_handle = std::thread::spawn({
                    let d = r_data;
                    move || rle_encode_channel(&d)
                });
                let g_handle = std::thread::spawn({
                    let d = g_data;
                    move || rle_encode_channel(&d)
                });
                let b_encoded = rle_encode_channel(&b_data);

                let r_encoded = r_handle.join().unwrap_or_else(|_| vec![]);
                let g_encoded = g_handle.join().unwrap_or_else(|_| vec![]);
                (r_encoded, g_encoded, b_encoded)
            } else {
                let r_encoded = rle_encode_channel(&r_data);
                let g_encoded = rle_encode_channel(&g_data);
                let b_encoded = rle_encode_channel(&b_data);
                (r_encoded, g_encoded, b_encoded)
            }
        });

        // Assemble output buffer
        let header_size = 4 + 4 + 4 + 4 + 4; // w + h + r_len + g_len + b_len
        let total_size = header_size + r_encoded.len() + g_encoded.len() + b_encoded.len();
        let mut output = vec![0u8; total_size];

        let mut offset = 0;

        // Width (u32 LE)
        output[offset..offset + 4].copy_from_slice(&frame.width.to_le_bytes());
        offset += 4;

        // Height (u32 LE)
        output[offset..offset + 4].copy_from_slice(&frame.height.to_le_bytes());
        offset += 4;

        // R channel
        let r_len = r_encoded.len() as u32;
        output[offset..offset + 4].copy_from_slice(&r_len.to_le_bytes());
        offset += 4;
        output[offset..offset + r_encoded.len()].copy_from_slice(&r_encoded);
        offset += r_encoded.len();

        // G channel
        let g_len = g_encoded.len() as u32;
        output[offset..offset + 4].copy_from_slice(&g_len.to_le_bytes());
        offset += 4;
        output[offset..offset + g_encoded.len()].copy_from_slice(&g_encoded);
        offset += g_encoded.len();

        // B channel
        let b_len = b_encoded.len() as u32;
        output[offset..offset + 4].copy_from_slice(&b_len.to_le_bytes());
        offset += 4;
        output[offset..offset + b_encoded.len()].copy_from_slice(&b_encoded);

        Ok(output)
    }
}

/// Run-length encode a single channel.
/// For each run of identical consecutive bytes, emit (count: u16, value: u8).
/// Maximum run length is 65535 (u16::MAX).
fn rle_encode_channel(data: &[u8]) -> Vec<u8> {
    let mut encoded = Vec::with_capacity(data.len() / 2); // optimistic estimate
    let len = data.len();
    let mut i = 0;

    while i < len {
        let value = data[i];
        let mut count = 1u16;
        i += 1;

        // Count consecutive equal values, bounded by u16::MAX
        while i < len && data[i] == value && count < u16::MAX {
            count += 1;
            i += 1;
        }

        encoded.extend_from_slice(&count.to_le_bytes());
        encoded.push(value);
    }

    encoded
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rle_encode_simple() {
        let data = vec![0, 0, 0, 128, 128, 255];
        let encoded = rle_encode_channel(&data);
        // (3, 0), (2, 128), (1, 255)
        assert_eq!(encoded.len(), 9); // 3 pairs * (2 + 1) bytes
        assert_eq!(&encoded[0..2], &3u16.to_le_bytes()); // count 3
        assert_eq!(encoded[2], 0u8); // value 0
        assert_eq!(&encoded[3..5], &2u16.to_le_bytes()); // count 2
        assert_eq!(encoded[5], 128u8); // value 128
        assert_eq!(&encoded[6..8], &1u16.to_le_bytes()); // count 1
        assert_eq!(encoded[8], 255u8); // value 255
    }

    #[test]
    fn test_rle_compressor_basic() {
        let compressor = RLECompressor::default();
        // 2x2 RGB image: all black
        let frame = CapturedFrame {
            data: vec![0u8; 12], // 2*2*3 = 12 bytes
            width: 2,
            height: 2,
            timestamp_ms: 1000,
        };

        let compressed = compressor.compress(&frame).unwrap();
        assert!(compressed.len() >= 12); // header at minimum (w+h+r_len+g_len+b_len = 4+4+4+4+4 = 20)
        // Check width and height in header
        assert_eq!(u32::from_le_bytes(compressed[0..4].try_into().unwrap()), 2);
        assert_eq!(u32::from_le_bytes(compressed[4..8].try_into().unwrap()), 2);
    }

    #[test]
    fn test_rle_round_trip() {
        let compressor = RLECompressor::default();
        let width = 4u32;
        let height = 3u32;
        let pixels = (width * height * 3) as usize;
        let mut data = vec![0u8; pixels];
        // Create a pattern
        for i in 0..pixels {
            data[i] = (i % 256) as u8;
        }

        let frame = CapturedFrame { data, width, height, timestamp_ms: 2000 };
        let compressed = compressor.compress(&frame).unwrap();

        // Decode manually to verify
        let mut offset = 0;
        assert_eq!(u32::from_le_bytes(compressed[offset..offset+4].try_into().unwrap()), width);
        offset += 4;
        assert_eq!(u32::from_le_bytes(compressed[offset..offset+4].try_into().unwrap()), height);
        offset += 4;

        let total_pixels = (width * height) as usize;
        // Decode each channel
        let mut decoded = vec![0u8; total_pixels * 3];
        for channel in 0..3 {
            let channel_len = u32::from_le_bytes(compressed[offset..offset+4].try_into().unwrap()) as usize;
            offset += 4;
            let channel_data = &compressed[offset..offset + channel_len];
            offset += channel_len;

            let mut pixel_idx = channel;
            let mut ci = 0;
            while ci < channel_len && pixel_idx < total_pixels * 3 {
                let count = u16::from_le_bytes(channel_data[ci..ci+2].try_into().unwrap()) as usize;
                let value = channel_data[ci + 2];
                ci += 3;
                for _ in 0..count {
                    if pixel_idx < total_pixels * 3 {
                        decoded[pixel_idx] = value;
                        pixel_idx += 3;
                    }
                }
            }
        }

        // Compare
        assert_eq!(decoded, frame.data);
    }
}
