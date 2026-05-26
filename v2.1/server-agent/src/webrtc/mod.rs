use std::sync::Arc;
use tokio::sync::Mutex;
use webrtc::peer_connection::peer_connection_state::RTCPeerConnectionState;
use webrtc::peer_connection::RTCPeerConnection;
use webrtc::api::APIBuilder;
use webrtc::api::media_engine::MIME_TYPE_OPUS;
use webrtc::data_channel::RTCDataChannel;
use webrtc::ice_transport::ice_server::RTCIceServer;
use webrtc::media::rtp::rtp_codec::RTPCodecCapability;
use webrtc::media::track::track_local::track_local_static_sample::TrackLocalStaticSample;
use webrtc::media::track::track_local::TrackLocal;
use webrtc::rtp_transceiver::rtp_codec::RTCRtpCodecCapability;

pub mod signaling;

pub struct WebRTCManager {
    pub peer_connection: Arc<RTCPeerConnection>,
    pub data_channel: Option<Arc<RTCDataChannel>>,
    pub audio_track: Option<Arc<TrackLocalStaticSample>>,
    session_id: String,
}

impl WebRTCManager {
    pub async fn new(session_id: String, ice_servers: Vec<RTCIceServer>) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let mut media_engine = webrtc::api::media_engine::MediaEngine::new();
        // Register Opus codec for audio
        media_engine.register_codec(
            RTCRtpCodecCapability {
                mime_type: MIME_TYPE_OPUS.to_string(),
                clock_rate: 48000,
                channels: 2,
                sdp_fmtp_line: "minptime=10;useinbandfec=1".to_string(),
                rtcp_feedback: vec![],
            },
            webrtc::api::media_engine::CodecKind::Audio,
        )?;

        let api = APIBuilder::new()
            .with_media_engine(media_engine)
            .build();

        let pc = api.new_peer_connection(webrtc::peer_connection::configuration::RTCConfiguration {
            ice_servers,
            ..Default::default()
        }).await?;

        // Create audio track
        let audio_track = Arc::new(TrackLocalStaticSample::new(
            RTPCodecCapability {
                mime_type: MIME_TYPE_OPUS.to_string(),
                clock_rate: 48000,
                channels: 2,
                sdp_fmtp_line: "minptime=10;useinbandfec=1".to_string(),
                rtcp_feedback: vec![],
            },
            "audio".to_string(),
            "stream".to_string(),
        ));

        let track_clone = Arc::clone(&audio_track) as Arc<dyn TrackLocal + Send + Sync>;
        pc.add_track(track_clone).await?;

        // Create data channel for video frames
        let dc = pc.create_data_channel("video-rle", None).await?;

        dc.on_open(Box::new(|| {
            log::info!("[WebRTC] DataChannel opened");
            Box::pin(async {})
        }));

        Ok(Self {
            peer_connection: Arc::new(pc),
            data_channel: Some(Arc::new(dc)),
            audio_track: Some(audio_track),
            session_id,
        })
    }

    pub async fn create_offer(&self) -> Result<webrtc::peer_connection::sdp::session_description::RTCSessionDescription, Box<dyn std::error::Error + Send + Sync>> {
        let offer = self.peer_connection.create_offer(None).await?;
        self.peer_connection.set_local_description(offer.clone()).await?;
        Ok(offer)
    }

    pub async fn set_remote_answer(&self, sdp: &str) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let answer = webrtc::peer_connection::sdp::session_description::RTCSessionDescription::answer(sdp.to_string())?;
        self.peer_connection.set_remote_description(answer).await?;
        Ok(())
    }

    pub async fn add_ice_candidate(&self, candidate: &str, sdp_mid: &str, sdp_mline_index: u16) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        let candidate = webrtc::ice::candidate::ICECandidateInit {
            candidate: candidate.to_string(),
            sdp_mid: Some(sdp_mid.to_string()),
            sdp_mline_index: Some(sdp_mline_index),
            username_fragment: None,
        };
        self.peer_connection.add_ice_candidate(candidate).await?;
        Ok(())
    }

    pub fn on_connection_state_change(&self, callback: impl Fn(RTCPeerConnectionState) + Send + Sync + 'static) {
        self.peer_connection.on_peer_connection_state_change(Box::new(move |s: RTCPeerConnectionState| {
            callback(s);
            Box::pin(async {})
        }));
    }

    pub fn on_ice_candidate(&self, callback: impl Fn(Option<webrtc::ice::candidate::ICECandidate>) + Send + Sync + 'static) {
        self.peer_connection.on_ice_candidate(Box::new(move |c: Option<webrtc::ice::candidate::ICECandidate>| {
            callback(c);
            Box::pin(async {})
        }));
    }

    pub async fn send_video_frame(&self, data: Vec<u8>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        if let Some(ref dc) = self.data_channel {
            if dc.ready_state() == webrtc::data_channel::data_channel_state::RTCDataChannelState::Open {
                dc.send(&bytes::Bytes::from(data)).await?;
            }
        }
        Ok(())
    }

    pub async fn send_audio_frame(&self, data: Vec<u8>) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        if let Some(ref track) = self.audio_track {
            let sample = webrtc::media::Sample {
                data: bytes::Bytes::from(data),
                duration: std::time::Duration::from_millis(20),
                ..Default::default()
            };
            track.write_sample(&sample).await?;
        }
        Ok(())
    }

    pub async fn close(&self) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
        self.peer_connection.close().await?;
        Ok(())
    }
}
