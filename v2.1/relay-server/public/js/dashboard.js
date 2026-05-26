// Dashboard page - session management
const Dashboard = {
  sessions: [],
  refreshInterval: null,

  async render() {
    document.getElementById('app').innerHTML = `
      <div class="dashboard-header">
        <h2>Sessions</h2>
        <button id="btn-create-session" class="btn btn-primary">New Session</button>
      </div>
      <div id="sessions-list" class="sessions-list">
        <p class="loading-text">Loading sessions...</p>
      </div>
    `;

    document.getElementById('btn-create-session').addEventListener('click', () => this.showCreateModal());
    await this.loadSessions();
  },

  async loadSessions() {
    const list = document.getElementById('sessions-list');
    if (list) list.innerHTML = '<p class="loading-text">Loading sessions...</p>';
    try {
      const res = await Auth.api('/api/sessions');
      const data = await res.json();
      this.sessions = data.sessions;
      this.renderList();
    } catch (err) {
      console.error('Failed to load sessions:', err);
      if (list) list.innerHTML = '<p style="color:#f85149">Failed to load sessions.</p>';
    }
  },

  renderList() {
    const list = document.getElementById('sessions-list');
    if (!list) return;

    if (this.sessions.length === 0) {
      list.innerHTML = '<p style="color:#8b949e">No sessions yet. Create one to start streaming.</p>';
      return;
    }

    list.innerHTML = this.sessions.map(s => `
      <div class="session-card">
        <div class="session-info">
          <h3>${this.escapeHtml(s.title || 'Untitled Session')}</h3>
          <div class="meta">
            <span class="status-badge status-${s.status}">${s.status}</span>
            ${s.invite_code ? `<span class="invite-code">${s.invite_code}</span>` : ''}
            ${s.max_viewers ? ` · max ${s.max_viewers} viewers` : ''}
            ${s.created_at ? ` · ${new Date(s.created_at).toLocaleDateString()}` : ''}
          </div>
        </div>
        <div class="session-actions">
          ${s.status === 'idle' ? `<button class="btn btn-sm" data-action="start" data-id="${s.id}">Start</button>` : ''}
          ${s.status === 'live' ? `
            <button class="btn btn-sm" data-action="copy" data-code="${s.invite_code}">Copy Invite</button>
            <button class="btn btn-sm" data-action="view" data-code="${s.invite_code}">View</button>
            <button class="btn btn-sm btn-danger" data-action="end" data-id="${s.id}">End</button>
          ` : ''}
          ${s.status === 'ended' ? `<button class="btn btn-sm" data-action="reuse" data-id="${s.id}">Reuse</button>` : ''}
          <button class="btn btn-sm btn-danger" data-action="delete" data-id="${s.id}">Delete</button>
        </div>
      </div>
    `).join('');

    // Attach event listeners
    list.querySelectorAll('button[data-action]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        const code = btn.dataset.code;

        switch (action) {
          case 'start': this.startSession(id); break;
          case 'copy': navigator.clipboard.writeText(code); break;
          case 'view': this.viewSession(code); break;
          case 'end': this.endSession(id); break;
          case 'reuse': this.reuseSession(id); break;
          case 'delete': this.deleteSession(id); break;
        }
      });
    });
  },

  escapeHtml(str) {
    const el = document.createElement('span');
    el.textContent = str;
    return el.innerHTML;
  },

  showCreateModal() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal">
        <h3>New Streaming Session</h3>
        <form id="create-form">
          <div class="form-group">
            <label for="session-title">Title</label>
            <input type="text" id="session-title" placeholder="My Game Stream">
          </div>
          <div class="form-group">
            <label for="session-viewers">Max Viewers</label>
            <select id="session-viewers">
              <option value="5">5</option>
              <option value="10" selected>10</option>
              <option value="25">25</option>
              <option value="50">50</option>
            </select>
          </div>
          <div id="create-error" class="form-error"></div>
          <div class="modal-buttons">
            <button type="button" class="btn" id="btn-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary">Create</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector('#btn-cancel').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    overlay.querySelector('#create-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = document.getElementById('session-title').value;
      const maxViewers = parseInt(document.getElementById('session-viewers').value);
      const errorEl = document.getElementById('create-error');

      try {
        const res = await Auth.api('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title || 'Untitled Session', maxViewers }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        overlay.remove();
        await this.loadSessions();
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });
  },

  async startSession(id) {
    try {
      await Auth.api(`/api/sessions/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'live' }),
      });
      await this.loadSessions();
    } catch (err) {
      console.error('Failed to start session:', err);
    }
  },

  async endSession(id) {
    try {
      await Auth.api(`/api/sessions/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ended' }),
      });
      await this.loadSessions();
    } catch (err) {
      console.error('Failed to end session:', err);
    }
  },

  async reuseSession(id) {
    try {
      await Auth.api(`/api/sessions/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'idle' }),
      });
      // Also regenerate invite code
      const res = await Auth.api(`/api/sessions/${id}/regenerate-invite`, { method: 'POST' });
      await this.loadSessions();
    } catch (err) {
      console.error('Failed to reuse session:', err);
    }
  },

  async deleteSession(id) {
    if (!confirm('Delete this session?')) return;
    try {
      await Auth.api(`/api/sessions/${id}`, { method: 'DELETE' });
      await this.loadSessions();
    } catch (err) {
      console.error('Failed to delete session:', err);
    }
  },

  viewSession(inviteCode) {
    StreamPlayer.joinSession(inviteCode);
  },

  startAutoRefresh() {
    this.refreshInterval = setInterval(() => this.loadSessions(), 15000);
  },

  stopAutoRefresh() {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
  }
};
