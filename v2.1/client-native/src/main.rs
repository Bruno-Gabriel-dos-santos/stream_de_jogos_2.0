mod audio;
mod display;
mod input;
mod webrtc;

use std::sync::Arc;
use tokio::sync::Mutex;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    log::info!("Game Streaming Client v2.1.0");
    log::info!("Usage: client <relay_url> <invite_code> <token>");

    let args: Vec<String> = std::env::args().collect();
    if args.len() < 4 {
        eprintln!("Usage: {} <relay_url> <invite_code> <token>", args[0]);
        std::process::exit(1);
    }

    let relay_url = &args[1];
    let invite_code = &args[2];
    let token = &args[3];

    log::info!("Connecting to {} with invite {}", relay_url, invite_code);

    // Connect to relay and join session
    // Setup winit window + wgpu renderer
    // Setup WebRTC for video/audio
    // Input capture

    // Placeholder - full native client implementation in Phase 11
    log::info!("Native client scaffold ready");

    Ok(())
}
