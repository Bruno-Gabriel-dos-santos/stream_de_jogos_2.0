// App router
const App = {
  currentView: null,

  showLogin(isRegister) {
    if (isRegister === undefined) isRegister = false;
    this.currentView = isRegister ? 'register' : 'login';
    document.getElementById('app').innerHTML = AuthPage.render(isRegister);
    AuthPage.mount(isRegister);
  },

  showDashboard() {
    this.currentView = 'dashboard';
    Dashboard.render();
    Dashboard.startAutoRefresh();
    Signaling.disconnect();
  },

  showStream(inviteCode) {
    this.currentView = 'stream';
    Dashboard.stopAutoRefresh();
    StreamPlayer.joinSession(inviteCode);
  },

  async init() {
    // Logout handler
    document.getElementById('btn-logout').addEventListener('click', () => Auth.logout());

    // Check if we have a valid token
    const loggedIn = await Auth.init();
    if (loggedIn) {
      document.getElementById('nav').classList.remove('hidden');
      document.getElementById('nav-user').textContent = Auth.user.nickname;
      this.showDashboard();
    } else {
      this.showLogin(false);
    }
  }
};

// Check URL for invite code (e.g., ?invite=CODE)
document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(location.search);
  const invite = params.get('invite');
  if (invite) {
    // Delay until app is initialized
    App.init().then(() => {
      if (Auth.token) {
        App.showStream(invite);
      }
    });
  } else {
    App.init();
  }
});
