(() => {
  'use strict';

  const DEV_API_ORIGIN = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
  const ACCESS_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
  const TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
  const SESSION_TTL_MAX_MS = 60 * 60 * 1000 + 60 * 1000;

  const errorWithCode = (code) => Object.assign(new Error(code), { code });

  const isLocalPreview = () => {
    const config = window.LugdurumV3Config;
    const localHosts = new Set(['localhost', '127.0.0.1']);
    const params = new URLSearchParams(window.location.search || '');
    return Boolean(config && config.environment === 'development' &&
      Object.values(config.modules || {}).includes('v3') && params.get('backend') === 'v3' &&
      localHosts.has(String(window.location.hostname || '').toLowerCase()));
  };

  function createAuth(options = {}) {
    const config = options.config || window.LugdurumV3Config || {};
    let apiOrigin;
    try {
      const parsed = new URL(options.apiBaseUrl || config.apiBaseUrl || '');
      if (parsed.protocol !== 'https:' || parsed.origin !== DEV_API_ORIGIN ||
          (parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
        throw errorWithCode('api_origin_not_allowed');
      }
      apiOrigin = parsed.origin;
    } catch (error) {
      if (error?.code === 'api_origin_not_allowed') throw error;
      throw errorWithCode('api_origin_not_allowed');
    }

    const fetchImpl = options.fetchImpl || window.fetch?.bind(window);
    const now = options.now || (() => Date.now());
    const setTimer = options.setTimeout || window.setTimeout?.bind(window) || setTimeout;
    const clearTimer = options.clearTimeout || window.clearTimeout?.bind(window) || clearTimeout;
    let token = '';
    let session = null;
    let expiryTimer = null;

    const getSession = () => session ? Object.freeze({
      user: Object.freeze({ ...session.user }),
      expiresAt: session.expiresAt
    }) : null;

    const emitChange = (authenticated, reason = '') => {
      if (typeof window.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return;
      const current = getSession();
      window.dispatchEvent(new CustomEvent('lugdurum-v3-auth-change', {
        detail: { authenticated, reason, session: current }
      }));
    };

    const clearSession = (reason = 'logout', emit = true) => {
      const hadSession = Boolean(session || token);
      if (expiryTimer !== null) clearTimer(expiryTimer);
      expiryTimer = null;
      token = '';
      session = null;
      if (emit && hadSession) emitChange(false, reason);
    };

    const expireSession = () => {
      if (!session) return;
      if (session.expiresAt > now()) return;
      clearSession('expired');
    };

    const scheduleExpiry = () => {
      if (expiryTimer !== null) clearTimer(expiryTimer);
      const delay = Math.max(0, session.expiresAt - now());
      expiryTimer = setTimer(() => {
        expiryTimer = null;
        expireSession();
      }, delay);
    };

    const login = async ({ userId, accessKey } = {}) => {
      const safeUserId = String(userId || '').trim();
      const safeAccessKey = String(accessKey || '').trim();
      if (!safeUserId || safeUserId.length > 128 || !ACCESS_KEY_PATTERN.test(safeAccessKey)) {
        throw errorWithCode('invalid_credentials');
      }
      if (typeof fetchImpl !== 'function') throw errorWithCode('network_unavailable');

      clearSession('replaced', true);
      let response;
      try {
        response = await fetchImpl(`${apiOrigin}/api/v3/auth/login`, {
          method: 'POST',
          mode: 'cors',
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ user_id: safeUserId, access_key: safeAccessKey })
        });
      } catch {
        throw errorWithCode('network_unavailable');
      }

      let payload = null;
      try { payload = await response.json(); } catch { payload = null; }
      if (!response.ok || !payload?.ok) {
        const code = response.status === 401 ? 'invalid_credentials' :
          String(payload?.error || (response.status === 503 ? 'auth_unavailable' : 'login_failed'));
        throw errorWithCode(code);
      }

      const expiresAt = Date.parse(payload.expires_at || '');
      const user = payload.authenticated_user;
      const accessToken = String(payload.access_token || '');
      if (!TOKEN_PATTERN.test(accessToken) || !Number.isFinite(expiresAt) ||
          expiresAt <= now() || expiresAt > now() + SESSION_TTL_MAX_MS ||
          !user || String(user.user_id || '') !== safeUserId ||
          !['admin', 'vendeur'].includes(String(user.role || ''))) {
        throw errorWithCode('invalid_session_response');
      }

      token = accessToken;
      session = {
        user: {
          user_id: String(user.user_id),
          nom: String(user.nom || ''),
          role: String(user.role)
        },
        expiresAt
      };
      scheduleExpiry();
      emitChange(true, 'login');
      return getSession();
    };

    const getAccessToken = async () => {
      expireSession();
      return token;
    };

    const logout = () => clearSession('logout');
    const isAuthenticated = () => {
      expireSession();
      return Boolean(session && token);
    };

    return Object.freeze({ login, logout, getAccessToken, getSession, isAuthenticated });
  }

  function mountLoginPanel(auth) {
    const root = document.getElementById('v3AuthPanel');
    const form = document.getElementById('v3AuthForm');
    const userInput = document.getElementById('v3AuthUserId');
    const keyInput = document.getElementById('v3AuthAccessKey');
    const submitButton = document.getElementById('v3AuthSubmit');
    const logoutButton = document.getElementById('v3AuthLogout');
    const sessionLine = document.getElementById('v3AuthSession');
    const statusLine = document.getElementById('v3AuthStatus');
    if (!root || !form || !userInput || !keyInput || !submitButton || !logoutButton || !sessionLine || !statusLine) return;

    root.hidden = false;
    const showStatus = (message, isError = false) => {
      statusLine.textContent = message;
      statusLine.classList.toggle('isError', isError);
      statusLine.setAttribute('role', isError ? 'alert' : 'status');
    };
    const errorMessage = (code) => ({
      invalid_credentials: 'Identifiant ou clé d’accès invalide.',
      auth_not_configured: 'L’authentification de préproduction n’est pas encore configurée.',
      auth_unavailable: 'L’authentification est temporairement indisponible.',
      authentication_unavailable: 'L’authentification est temporairement indisponible.',
      origin_not_allowed: 'Cette origine locale n’est pas autorisée par le Worker de développement.',
      api_origin_not_allowed: 'L’API configurée n’est pas le Worker de développement Lugdurum.',
      invalid_session_response: 'Le Worker a renvoyé une réponse de session invalide.',
      network_unavailable: 'Worker inaccessible. Vérifie la connexion puis réessaie.',
      login_failed: 'Connexion impossible. Réessaie dans un instant.'
    })[code] || 'Connexion impossible. Vérifie les identifiants puis réessaie.';

    const renderSession = () => {
      const current = auth.getSession();
      const signedIn = Boolean(current && auth.isAuthenticated());
      form.hidden = signedIn;
      logoutButton.hidden = !signedIn;
      sessionLine.hidden = !signedIn;
      if (signedIn) {
        const role = current.user.role === 'admin' ? 'administrateur' : 'vendeur';
        const expires = new Date(current.expiresAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        sessionLine.textContent = `Connecté : ${current.user.nom || current.user.user_id} (${role}) · session jusqu’à ${expires}`;
      } else {
        sessionLine.textContent = '';
      }
    };

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitButton.disabled) return;
      submitButton.disabled = true;
      showStatus('Connexion au Worker de développement…');
      const userId = userInput.value;
      const accessKey = keyInput.value;
      try {
        await auth.login({ userId, accessKey });
        renderSession();
        showStatus('Session ouverte dans cette page. La clé n’a pas été enregistrée.');
      } catch (error) {
        renderSession();
        showStatus(errorMessage(error?.code), true);
      } finally {
        keyInput.value = '';
        submitButton.disabled = false;
      }
    });

    logoutButton.addEventListener('click', () => {
      auth.logout();
      renderSession();
      showStatus('Session fermée dans cette page.');
      userInput.focus();
    });

    window.addEventListener('lugdurum-v3-auth-change', (event) => {
      renderSession();
      if (!event.detail?.authenticated && event.detail?.reason === 'expired') {
        showStatus('Session expirée. Connecte-toi de nouveau.', true);
      }
    });
    renderSession();
    if (!auth.isAuthenticated()) showStatus('Préproduction V3 active. La clé n’est conservée que pendant la connexion.');
  }

  if (!isLocalPreview()) return;
  const auth = createAuth();
  window.LugdurumV3Auth = auth;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mountLoginPanel(auth), { once: true });
  } else {
    mountLoginPanel(auth);
  }
})();
