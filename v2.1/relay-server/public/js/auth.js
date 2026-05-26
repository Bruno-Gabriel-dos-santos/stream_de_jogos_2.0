// Auth state
const Auth = {
  token: localStorage.getItem('token'),
  user: null,

  async init() {
    if (this.token) {
      try {
        const res = await fetch('/api/me', { headers: { Authorization: `Bearer ${this.token}` } });
        if (res.ok) {
          const data = await res.json();
          this.user = data.user;
          return true;
        }
      } catch {}
      this.token = null;
      localStorage.removeItem('token');
    }
    return false;
  },

  setToken(token) {
    this.token = token;
    localStorage.setItem('token', token);
  },

  logout() {
    this.token = null;
    this.user = null;
    localStorage.removeItem('token');
    document.getElementById('nav').classList.add('hidden');
    App.showLogin();
  },

  async api(url, options = {}) {
    const headers = { ...options.headers, Authorization: `Bearer ${this.token}` };
    return fetch(url, { ...options, headers });
  }
};

// Login / Register page
const AuthPage = {
  render(isRegister = false) {
    const title = isRegister ? 'Register' : 'Sign In';
    return `
      <div class="form-card">
        <h2>${title}</h2>
        <div id="auth-error" class="form-error"></div>
        <form id="auth-form">
          ${isRegister ? `
            <div class="form-group">
              <label for="auth-email">Email</label>
              <input type="email" id="auth-email" required autocomplete="email">
            </div>
          ` : ''}
          <div class="form-group">
            <label for="auth-nick">${isRegister ? 'Nickname' : 'Email or Nickname'}</label>
            <input type="text" id="auth-nick" required autocomplete="username">
          </div>
          <div class="form-group">
            <label for="auth-pass">Password</label>
            <input type="password" id="auth-pass" required minlength="8" autocomplete="current-password">
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%">${title}</button>
        </form>
        <div class="form-link">
          ${isRegister
            ? 'Already have an account? <a id="link-login">Sign in</a>'
            : 'No account? <a id="link-register">Create one</a>'}
        </div>
      </div>
    `;
  },

  mount(isRegister) {
    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorEl = document.getElementById('auth-error');
      errorEl.textContent = '';

      const nick = document.getElementById('auth-nick').value;
      const pass = document.getElementById('auth-pass').value;

      try {
        let res;
        if (isRegister) {
          const email = document.getElementById('auth-email').value;
          res = await fetch('/api/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, nickname: nick, password: pass }),
          });
        } else {
          res = await fetch('/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ emailOrNick: nick, password: pass }),
          });
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Request failed');

        Auth.setToken(data.token);
        Auth.user = data.user;
        document.getElementById('nav').classList.remove('hidden');
        document.getElementById('nav-user').textContent = Auth.user.nickname;
        App.showDashboard();
      } catch (err) {
        errorEl.textContent = err.message;
      }
    });

    const linkLogin = document.getElementById('link-login');
    const linkRegister = document.getElementById('link-register');
    if (isRegister && linkLogin) {
      linkLogin.addEventListener('click', () => App.showLogin(false));
    } else if (!isRegister && linkRegister) {
      linkRegister.addEventListener('click', () => App.showLogin(true));
    }
  }
};
