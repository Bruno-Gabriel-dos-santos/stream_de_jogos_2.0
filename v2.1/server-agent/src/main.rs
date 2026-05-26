mod auth;
mod audio;
mod capture;
mod compression;
mod config;
mod input;
mod webrtc;

use audio::AudioConfig;
use capture::{create_capture, ScreenCapture};
use compression::{FrameCompressor, rle::RLECompressor};
use config::Config;
use input::{create_input_replay, InputEvent, InputReplay};
use webrtc::signaling::{self, SignalingConnection, SignalingEvent};
use webrtc::WebRTCManager;

use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use tokio::time;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    // Load configuration
    let config = match std::env::args().nth(1) {
        Some(path) => {
            log::info!("Loading config from: {}", path);
            Config::from_file(&path)?
        }
        None => {
            log::info!("Loading config from environment");
            Config::from_env()?
        }
    };

    // Validate FPS
    if config.capture.fps == 0 {
        log::warn!("FPS is 0, defaulting to 30");
    }
    let fps = if config.capture.fps == 0 { 30 } else { config.capture.fps };

    // Verify auth token with relay
    log::info!("Authenticating with relay...");
    let agent_id = auth::verify_token(&config.relay_url, &config.agent_token).await?;
    log::info!("Authenticated as agent: {}", agent_id);

    // Initialize screen capture
    let mut capture = create_capture()?;
    capture.init(config.capture.display_index)?;
    let (width, height) = capture.dimensions();
    log::info!("Capture: {}x{} @ {}fps", width, height, fps);

    // Initialize RLE compressor
    let compressor = RLECompressor::new(config.compression.threads);

    // Initialize audio
    let audio_config = AudioConfig::default();
    let _opus_encoder = if config.audio.enabled {
        Some(audio::OpusEncoder::new(&audio_config)?)
    } else {
        None
    };

    // Initialize input replay
    let input_replay = create_input_replay().ok();

    // Connect to relay via WebSocket
    let mut signaling = signaling::connect(&config.relay_url, &config.agent_token).await?;

    // Wait for connected event
    let mut session_id: Option<String> = None;
    let mut invite_code: Option<String> = None;
    let mut streaming_active = false;
    let mut webrtc_manager: Option<WebRTCManager> = None;

    // Use interval for consistent frame rate
    let capture_interval = Duration::from_secs_f64(1.0 / fps as f64);
    let mut frame_ticker = time::interval(capture_interval);

    loop {
        tokio::select! {
            // Capture and send frames at fixed interval
            _ = frame_ticker.tick(), if streaming_active => {
                if let Some(ref session) = session_id {
                    if let Some(ref webrtc) = webrtc_manager {
                        match capture.capture_frame() {
                            Ok(frame) => {
                                match compressor.compress(&frame) {
                                    Ok(compressed) => {
                                        if let Err(e) = webrtc.send_video_frame(compressed).await {
                                            log::error!("Failed to send video frame: {}", e);
                                        }
                                    }
                                    Err(e) => log::error!("Compression error: {}", e),
                                }
                            }
                            Err(e) => log::error!("Capture error: {}", e),
                        }
                    }
                }
            }

            // Handle signaling events
            event = signaling.rx.recv() => {
                match event {
                    Some(SignalingEvent::Connected { user_id, nickname }) => {
                        log::info!("Connected to relay as {} ({})", nickname, user_id);
                        // Request session creation
                        if let Err(e) = signaling.send("session-create", serde_json::json!({
                            "title": "Game Stream",
                            "maxViewers": 10
                        })).await {
                            log::error!("Failed to send session-create: {}", e);
                        }
                    }
                    Some(SignalingEvent::SessionCreated { session_id: sid, invite_code: ic }) => {
                        session_id = Some(sid.clone());
                        invite_code = Some(ic.clone());
                        log::info!("Session created: {} (invite: {})", sid, ic);
                        // Start the session
                        if let Err(e) = signaling.send("session-start", serde_json::json!({
                            "sessionId": sid
                        })).await {
                            log::error!("Failed to send session-start: {}", e);
                        }
                    }
                    Some(SignalingEvent::SessionStarted { session_id: sid, invite_code: ic }) => {
                        session_id = Some(sid.clone());
                        invite_code = Some(ic.clone());
                        log::info!("Stream started! Invite code: {}", ic);

                        // Initialize WebRTC
                        match WebRTCManager::new(sid.clone(), vec![]).await {
                            Ok(manager) => {
                                // Create and send SDP offer
                                match manager.create_offer().await {
                                    Ok(offer) => {
                                        if let Err(e) = signaling.send("rtc-offer", serde_json::json!({
                                            "sdp": offer.sdp,
                                            "type": offer.session_description_type,
                                            "sessionId": sid,
                                        })).await {
                                            log::error!("Failed to send SDP offer: {}", e);
                                        }
                                    }
                                    Err(e) => log::error!("Failed to create SDP offer: {}", e),
                                }

                                // Listen for ICE candidates
                                let sig_write = signaling.write;
                                let sid_clone = sid.clone();
                                // ICE candidate handling would go here in a full implementation
                                // For now, webrtc_manager handles this internally

                                webrtc_manager = Some(manager);
                                streaming_active = true;
                            }
                            Err(e) => log::error!("Failed to create WebRTC manager: {}", e),
                        }
                    }
                    Some(SignalingEvent::SessionEnded { session_id: sid }) => {
                        log::info!("Session ended: {}", sid);
                        streaming_active = false;
                        session_id = None;
                        if let Some(webrtc) = webrtc_manager.take() {
                            if let Err(e) = webrtc.close().await {
                                log::error!("Error closing WebRTC: {}", e);
                            }
                        }
                    }
                    Some(SignalingEvent::ViewerJoined { viewer_id, nickname }) => {
                        log::info!("Viewer joined: {} ({})", nickname, viewer_id);
                    }
                    Some(SignalingEvent::ViewerLeft { viewer_id, nickname }) => {
                        log::info!("Viewer left: {} ({})", nickname, viewer_id);
                    }
                    Some(SignalingEvent::RtcAnswer { sdp }) => {
                        log::info!("Received SDP answer from viewer");
                        if let Some(ref webrtc) = webrtc_manager {
                            if let Err(e) = webrtc.set_remote_answer(&sdp).await {
                                log::error!("Failed to set remote answer: {}", e);
                            }
                        }
                    }
                    Some(SignalingEvent::IceCandidate { candidate, sdp_mid, sdp_mline_index }) => {
                        log::debug!("ICE candidate from viewer");
                        if let Some(ref webrtc) = webrtc_manager {
                            if let Err(e) = webrtc.add_ice_candidate(&candidate, &sdp_mid, sdp_mline_index).await {
                                log::error!("Failed to add ICE candidate: {}", e);
                            }
                        }
                    }
                    Some(SignalingEvent::Input { event }) => {
                        if let Some(ref replay) = input_replay {
                            if let Ok(input_event) = serde_json::from_value::<InputEvent>(event) {
                                if let Err(e) = replay.replay(&input_event) {
                                    log::error!("Input replay error: {}", e);
                                }
                            }
                        }
                    }
                    Some(SignalingEvent::InputBatch { events }) => {
                        if let Some(ref replay) = input_replay {
                            for ev in events {
                                if let Ok(input_event) = serde_json::from_value::<InputEvent>(ev) {
                                    if let Err(e) = replay.replay(&input_event) {
                                        log::error!("Input replay error: {}", e);
                                    }
                                }
                            }
                        }
                    }
                    Some(SignalingEvent::Error { message }) => {
                        log::error!("Relay error: {}", message);
                    }
                    Some(SignalingEvent::Disconnected) | None => {
                        log::warn!("Disconnected from relay. Exiting.");
                        break;
                    }
                }
            }
        }
    }

    capture.shutdown();
    if let Some(webrtc) = webrtc_manager {
        let _ = webrtc.close().await;
    }
    log::info!("Agent shutting down.");
    Ok(())
}
