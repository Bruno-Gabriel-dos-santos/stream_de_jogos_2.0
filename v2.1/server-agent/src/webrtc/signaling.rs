use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc;
use tokio_tungstenite::{connect_async, tungstenite::Message};

/// WebSocket signaling message from/to relay
#[derive(Debug, Clone, Deserialize)]
pub struct SignalingMessage {
    #[serde(rename = "type")]
    pub msg_type: String,
    pub payload: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<u64>,
}

#[derive(Debug, Clone)]
pub enum SignalingEvent {
    Connected { user_id: String, nickname: String },
    Disconnected,
    SessionCreated { session_id: String, invite_code: String },
    SessionStarted { session_id: String, invite_code: String },
    SessionEnded { session_id: String },
    ViewerJoined { viewer_id: String, nickname: String },
    ViewerLeft { viewer_id: String, nickname: String },
    RtcAnswer { sdp: String },
    IceCandidate { candidate: String, sdp_mid: String, sdp_mline_index: u16 },
    Input { event: serde_json::Value },
    InputBatch { events: Vec<serde_json::Value> },
    Error { message: String },
}

pub struct SignalingConnection {
    pub write: futures_util::stream::SplitSink<tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >, Message>,
    pub rx: mpsc::UnboundedReceiver<SignalingEvent>,
}

/// Connect to relay via WebSocket, authenticate, and return a signaling connection.
pub async fn connect(
    relay_url: &str,
    token: &str,
) -> Result<SignalingConnection, Box<dyn std::error::Error + Send + Sync>> {
    let ws_url = relay_url
        .replace("http://", "ws://")
        .replace("https://", "wss://");
    let ws_url = format!("{}/ws", ws_url);

    let (ws_stream, _) = connect_async(&ws_url).await?;
    let (mut write, mut read) = ws_stream.split();

    // Send auth
    let auth_msg = serde_json::json!({
        "type": "auth",
        "payload": { "token": token }
    });
    write.send(Message::Text(auth_msg.to_string())).await?;

    let (tx, rx) = mpsc::unbounded_channel();

    // Spawn reader task
    tokio::spawn(async move {
        while let Some(msg) = read.next().await {
            match msg {
                Ok(Message::Text(text)) => {
                    let parsed: Result<SignalingMessage, _> = serde_json::from_str(&text);
                    if let Ok(msg) = parsed {
                        let event = match msg.msg_type.as_str() {
                            "auth-ok" => Some(SignalingEvent::Connected {
                                user_id: msg.payload["userId"].as_str().unwrap_or("").to_string(),
                                nickname: msg.payload["nickname"].as_str().unwrap_or("").to_string(),
                            }),
                            "session-created" => Some(SignalingEvent::SessionCreated {
                                session_id: msg.payload["sessionId"].as_str().unwrap_or("").to_string(),
                                invite_code: msg.payload["inviteCode"].as_str().unwrap_or("").to_string(),
                            }),
                            "session-started" => Some(SignalingEvent::SessionStarted {
                                session_id: msg.payload["sessionId"].as_str().unwrap_or("").to_string(),
                                invite_code: msg.payload["inviteCode"].as_str().unwrap_or("").to_string(),
                            }),
                            "session-ended" => Some(SignalingEvent::SessionEnded {
                                session_id: msg.payload["sessionId"].as_str().unwrap_or("").to_string(),
                            }),
                            "viewer-joined" => Some(SignalingEvent::ViewerJoined {
                                viewer_id: msg.payload["viewerId"].as_str().unwrap_or("").to_string(),
                                nickname: msg.payload["nickname"].as_str().unwrap_or("").to_string(),
                            }),
                            "viewer-left" => Some(SignalingEvent::ViewerLeft {
                                viewer_id: msg.payload["viewerId"].as_str().unwrap_or("").to_string(),
                                nickname: msg.payload["nickname"].as_str().unwrap_or("").to_string(),
                            }),
                            "rtc-answer" => Some(SignalingEvent::RtcAnswer {
                                sdp: msg.payload["sdp"].as_str().unwrap_or("").to_string(),
                            }),
                            "ice-candidate" => Some(SignalingEvent::IceCandidate {
                                candidate: msg.payload["candidate"].as_str().unwrap_or("").to_string(),
                                sdp_mid: msg.payload["sdpMid"].as_str().unwrap_or("").to_string(),
                                sdp_mline_index: msg.payload["sdpMLineIndex"].as_u64().unwrap_or(0) as u16,
                            }),
                            "input" => Some(SignalingEvent::Input {
                                event: msg.payload.clone(),
                            }),
                            "input-batch" => Some(SignalingEvent::InputBatch {
                                events: msg.payload["events"].as_array().cloned().unwrap_or_default(),
                            }),
                            "error" => Some(SignalingEvent::Error {
                                message: msg.payload["error"].as_str().unwrap_or("Unknown error").to_string(),
                            }),
                            _ => None,
                        };

                        if let Some(event) = event {
                            if tx.send(event).is_err() {
                                break; // Receiver dropped
                            }
                        }
                    }
                }
                Ok(Message::Close(_)) => {
                    let _ = tx.send(SignalingEvent::Disconnected);
                    break;
                }
                Err(e) => {
                    log::error!("[Signaling] WS error: {}", e);
                    let _ = tx.send(SignalingEvent::Disconnected);
                    break;
                }
                _ => {}
            }
        }
    });

    Ok(SignalingConnection { write, rx })
}

impl SignalingConnection {
    /// Send a signaling message through the WebSocket
    pub async fn send(
        &mut self,
        msg_type: &str,
        payload: serde_json::Value,
    ) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let msg = serde_json::json!({
            "type": msg_type,
            "payload": payload,
            "timestamp": now_ms,
        });
        self.write.send(Message::Text(msg.to_string())).await?;
        Ok(())
    }
}
