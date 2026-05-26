// WebSocket signaling client
const Signaling = {
  ws: null,
  connected: false,
  handlers: {},

  connect(token) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    this.ws = new WebSocket(url);

    this.ws.onopen = () => {
      // Reset reconnect counter on successful connection
      this._reconnectAttempts = 0;
      // Send auth immediately
      this.send({ type: 'auth', payload: { token } });
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        // First message is auth-ok
        if (msg.type === 'auth-ok') {
          this.connected = true;
          this.emit('connected', msg.payload);
          return;
        }
        if (msg.type === 'auth-error') {
          this.connected = false;
          this.emit('error', new Error(msg.payload.error));
          return;
        }
        // Route to handler
        this.emit(msg.type, msg);
        // Also emit generic 'message'
        this.emit('message', msg);
      } catch (err) {
        console.error('[WS] Parse error:', err);
      }
    };

    this.ws.onclose = (event) => {
      this.connected = false;
      console.log(`[WS] Disconnected: ${event.code} ${event.reason}`);
      this.emit('disconnected', event);
      // Never reconnect on client errors (4xxx codes)
      if (event.code >= 4000 && event.code < 5000) {
        console.log('[WS] Client error, not reconnecting');
        return;
      }
      // Exponential backoff with max retries
      if (!this._reconnectAttempts) this._reconnectAttempts = 0;
      if (this._reconnectAttempts >= 10) {
        console.log('[WS] Max reconnect attempts reached');
        return;
      }
      const delay = Math.min(1000 * Math.pow(2, this._reconnectAttempts), 30000);
      this._reconnectAttempts++;
      console.log(`[WS] Reconnecting in ${delay}ms (attempt ${this._reconnectAttempts}/10)`);
      setTimeout(() => {
        if (Auth.token) this.connect(Auth.token);
      }, delay);
    };

    this.ws.onerror = (err) => {
      console.error('[WS] Error:', err);
    };
  },

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  },

  on(type, handler) {
    if (!this.handlers[type]) this.handlers[type] = [];
    this.handlers[type].push(handler);
  },

  off(type, handler) {
    if (!this.handlers[type]) return;
    this.handlers[type] = this.handlers[type].filter(h => h !== handler);
  },

  emit(type, data) {
    if (this.handlers[type]) {
      for (const h of this.handlers[type]) h(data);
    }
  },

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
  }
};
