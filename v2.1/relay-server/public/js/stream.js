// WebRTC stream player
const StreamPlayer = {
  pc: null,
  canvas: null,
  ctx: null,
  sessionId: null,
  inviteCode: null,

  // Data channel for video (RLE frames)
  videoDataChannel: null,
  // Audio
  audioElement: null,
  audioContext: null,

  // Stats
  frameCount: 0,
  startTime: 0,
  lastFpsUpdate: 0,
  lastFrameReceivedAt: 0,
  fpsEl: null,
  latencyEl: null,

  async joinSession(inviteCode) {
    this.inviteCode = inviteCode;

    // Show stream UI
    const savedVolume = localStorage.getItem('streamVolume') || '80';
    document.getElementById('app').innerHTML = `
      <div class="stream-container">
        <div class="stream-bar">
          <span class="stream-title">Session: ${inviteCode}</span>
          <div class="stream-controls">
            <input type="range" id="volume-slider" min="0" max="100" value="${savedVolume}" title="Volume">
            <button id="btn-fullscreen" class="btn btn-sm">Fullscreen</button>
            <button id="btn-leave" class="btn btn-sm btn-danger">Leave</button>
          </div>
        </div>
        <div class="stream-loading" id="stream-loading">
          <p>Connecting to stream...</p>
        </div>
        <canvas id="stream-canvas" width="1920" height="1080"></canvas>
        <div class="stream-bar">
          <span id="stream-fps" class="stream-stats">FPS: 0</span>
          <span id="stream-latency" class="stream-stats">Latency: --</span>
        </div>
      </div>
    `;

    this.canvas = document.getElementById('stream-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.fpsEl = document.getElementById('stream-fps');
    this.latencyEl = document.getElementById('stream-latency');

    // Volume control
    document.getElementById('volume-slider').addEventListener('input', (e) => {
      const vol = e.target.value / 100;
      if (this.audioElement) {
        this.audioElement.volume = vol;
      }
      localStorage.setItem('streamVolume', e.target.value);
    });

    // Fullscreen
    document.getElementById('btn-fullscreen').addEventListener('click', () => {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        this.canvas.requestFullscreen();
      }
    });

    // Leave button
    document.getElementById('btn-leave').addEventListener('click', () => {
      this.leaveSession();
    });

    // Connect WebSocket and join session
    Signaling.connect(Auth.token);

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Connection timeout')), 10000);

      const onConnected = (payload) => {
        clearTimeout(timeout);
        Signaling.off('connected', onConnected);
        resolve(payload);
      };

      const onError = (err) => {
        clearTimeout(timeout);
        Signaling.off('error', onError);
        reject(err);
      };

      Signaling.on('connected', onConnected);
      Signaling.on('error', onError);
    });

    // Use named handlers so cleanup can remove them
    this._onSessionJoined = (msg) => {
      this.sessionId = msg.payload.sessionId;
      console.log('[Stream] Joined session:', msg.payload);
      this.setupWebRTC();
    };
    this._onStreamError = (msg) => {
      console.error('[Stream] Error:', msg.payload.error);
    };
    this._onSessionEnded = () => {
      console.log('[Stream] Session ended by host');
      this.cleanup();
      App.showDashboard();
    };

    Signaling.on('session-joined', this._onSessionJoined);
    Signaling.on('error', this._onStreamError);
    Signaling.on('session-ended', this._onSessionEnded);

    // Send join request
    Signaling.send({ type: 'session-join', payload: { inviteCode } });
  },

  async setupWebRTC() {
    this.pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    // Connection state monitoring
    this.pc.onconnectionstatechange = () => {
      console.log('[Stream] Connection state:', this.pc.connectionState);
      if (this.pc && (this.pc.connectionState === 'failed' || this.pc.connectionState === 'disconnected')) {
        console.warn('[Stream] WebRTC connection lost');
      }
    };

    // Data channel for video (RLE frames) - created by agent, we receive
    this.pc.ondatachannel = (event) => {
      const dc = event.channel;
      if (dc.label === 'video-rle') {
        this.videoDataChannel = dc;
        dc.binaryType = 'arraybuffer';
        dc.onmessage = (e) => this.handleFrame(e.data);
      }
    };

    // Audio track
    this.pc.ontrack = (event) => {
      console.log('[Stream] Remote track:', event.track.kind);
      if (event.track.kind === 'audio') {
        const stream = event.streams[0];
        if (!this.audioElement) {
          this.audioElement = new Audio();
          this.audioElement.autoplay = true;
          const savedVolume = localStorage.getItem('streamVolume') || '80';
          this.audioElement.volume = parseInt(savedVolume) / 100;
        }
        this.audioElement.srcObject = stream;
      }
    };

    // ICE candidate relay
    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        Signaling.send({
          type: 'ice-candidate',
          sessionId: this.sessionId,
          payload: event.candidate,
        });
      }
    };

    this.pc.oniceconnectionstatechange = () => {
      console.log('[Stream] ICE state:', this.pc.iceConnectionState);
    };

    // Use named handlers
    this._onRtcOffer = async (msg) => {
      if (!this.pc) return;
      await this.pc.setRemoteDescription(new RTCSessionDescription(msg.payload));
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);
      Signaling.send({
        type: 'rtc-answer',
        sessionId: this.sessionId,
        payload: this.pc.localDescription,
      });
    };
    this._onIceCandidate = async (msg) => {
      if (!this.pc) return;
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(msg.payload));
      } catch (err) {
        console.error('[Stream] ICE error:', err);
      }
    };

    Signaling.on('rtc-offer', this._onRtcOffer);
    Signaling.on('ice-candidate', this._onIceCandidate);

    // Enable input capture on canvas click
    InputCapture.attach(this.canvas, this.sessionId);

    this.startTime = performance.now();
    this.frameCount = 0;
  },

  handleFrame(data) {
    // Hide loading indicator on first frame
    const loading = document.getElementById('stream-loading');
    if (loading) { loading.style.display = 'none'; }

    const decoded = RLEDecoder.decode(data);
    const imageData = RLEDecoder.getImageData(decoded);

    // Resize canvas if needed
    if (this.canvas.width !== decoded.width || this.canvas.height !== decoded.height) {
      this.canvas.width = decoded.width;
      this.canvas.height = decoded.height;
    }

    this.ctx.putImageData(imageData, 0, 0);

    // Latency stats from frame timestamp (if embedded in header)
    this.frameCount++;
    const now = performance.now();
    if (now - this.lastFpsUpdate > 1000) {
      const elapsed = (now - this.lastFpsUpdate) / 1000;
      const fps = this.frameCount / elapsed;
      this.fpsEl.textContent = `FPS: ${fps.toFixed(0)}`;
      // Measure decode time as proxy for processing latency
      if (this.lastFrameReceivedAt) {
        const decodeLatency = now - this.lastFrameReceivedAt;
        this.latencyEl.textContent = `Decode: ${decodeLatency.toFixed(1)}ms`;
      }
      this.lastFrameReceivedAt = now;
      this.frameCount = 0;
      this.lastFpsUpdate = now;
    }
  },

  leaveSession() {
    if (this.sessionId) {
      Signaling.send({ type: 'session-leave', sessionId: this.sessionId });
    }
    this.cleanup();
    App.showDashboard();
  },

  cleanup() {
    // Remove named handlers
    if (this._onSessionJoined) Signaling.off('session-joined', this._onSessionJoined);
    if (this._onStreamError) Signaling.off('error', this._onStreamError);
    if (this._onSessionEnded) Signaling.off('session-ended', this._onSessionEnded);
    if (this._onRtcOffer) Signaling.off('rtc-offer', this._onRtcOffer);
    if (this._onIceCandidate) Signaling.off('ice-candidate', this._onIceCandidate);
    this._onSessionJoined = null;
    this._onStreamError = null;
    this._onSessionEnded = null;
    this._onRtcOffer = null;
    this._onIceCandidate = null;

    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    if (this.audioElement) {
      this.audioElement.srcObject = null;
      this.audioElement = null;
    }
    this.videoDataChannel = null;
    this.canvas = null;
    this.ctx = null;
    this.sessionId = null;
    this.frameCount = 0;
    InputCapture.detach();
    RLEDecoder.reset();
  }
};
