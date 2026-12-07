(() => {
  'use strict';

  const DEV_API_ORIGIN = 'https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
  const ACCESS_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
  const TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
  const SESSION_TTL_MAX_MS = 60 * 60 * 1000 + 60 * 1000;
  const OFFLINE_PROFILE_KEY = 'v3:offline-profile:v1';
  const OFFLINE_PROFILE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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

    const offlineStorage = () => {
      const storageApi = window.LugdurumStorageV3;
      if (!storageApi || typeof storageApi.create !== 'function') return null;
      try { return options.storage || storageApi.create(options.storageOptions || {}); }
      catch { return null; }
    };

    const readOfflineProfile = async () => {
      const storage = offlineStorage();
      if (!storage || typeof storage.get !== 'function') return null;
      try {
        const entry = await storage.get('sync_meta', OFFLINE_PROFILE_KEY);
        const value = entry?.value;
        const savedAt = Date.parse(String(value?.saved_at || ''));
        const userId = String(value?.user_id || '').trim();
        const role = String(value?.role || '');
        if (!userId || userId.length > 128 || !['admin', 'vendeur'].includes(role) ||
            !Number.isFinite(savedAt) || savedAt > now() + 5 * 60 * 1000 ||
            now() - savedAt > OFFLINE_PROFILE_TTL_MS) return null;
        return { user_id: userId, nom: String(value.nom || ''), role, saved_at: new Date(savedAt).toISOString() };
      } catch { return null; }
    };

    const canResumeOffline = async () => Boolean(
      isLocalPreview() && config.modules?.closure === 'v3' &&
      window.navigator?.onLine === false && await readOfflineProfile()
    );

    const rememberOfflineProfile = async (user) => {
      const storage = offlineStorage();
      if (!storage || typeof storage.putMeta !== 'function') return;
      const value = {
        user_id: String(user.user_id),
        nom: String(user.nom || ''),
        role: String(user.role),
        saved_at: new Date(now()).toISOString()
      };
      try {
        if (typeof storage.deleteMeta === 'function') await storage.deleteMeta(OFFLINE_PROFILE_KEY);
        await storage.putMeta(OFFLINE_PROFILE_KEY, value);
      } catch { /* Online login remains usable if IndexedDB cannot remember an offline profile. */ }
    };

    const forgetOfflineProfile = async () => {
      const storage = offlineStorage();
      if (!storage || typeof storage.deleteMeta !== 'function') return;
      try { await storage.deleteMeta(OFFLINE_PROFILE_KEY); } catch { /* Best effort on logout. */ }
    };

    const getSession = () => session ? Object.freeze({
      user: Object.freeze({ ...session.user }),
      expiresAt: session.expiresAt,
      offline: Boolean(session.offline)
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
      if (!session || session.offline) return;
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
        expiresAt,
        offline: false
      };
      await rememberOfflineProfile(session.user);
      scheduleExpiry();
      emitChange(true, 'login');
      return getSession();
    };

    const getAccessToken = async () => {
      expireSession();
      return token;
    };

    const resumeOffline = async () => {
      if (window.navigator?.onLine !== false || config.modules?.closure !== 'v3' || !isLocalPreview()) return null;
      const user = await readOfflineProfile();
      if (!user) return null;
      clearSession('offline_resume', true);
      token = '';
      session = {
        user: { user_id: user.user_id, nom: user.nom, role: user.role },
        expiresAt: 0,
        offline: true
      };
      emitChange(true, 'offline_resume');
      return getSession();
    };

    const logout = async () => {
      clearSession('logout');
      await forgetOfflineProfile();
    };
    const isAuthenticated = () => {
      expireSession();
      return Boolean(session && (session.offline || token));
    };

    return Object.freeze({ login, logout, getAccessToken, getSession, isAuthenticated, canResumeOffline, resumeOffline });
  }

  function mountLoginPanel(auth) {
    const root = document.getElementById('v3AuthPanel');
    const form = document.getElementById('v3AuthForm');
    const userInput = document.getElementById('v3AuthUserId');
    const keyInput = document.getElementById('v3AuthAccessKey');
    const submitButton = document.getElementById('v3AuthSubmit');
    const logoutButton = document.getElementById('v3AuthLogout');
    const offlineButton = document.getElementById('v3AuthOffline');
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
      offline_profile_missing: 'Aucun profil local de clôture disponible. Connecte-toi en ligne une première fois.',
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

    const refreshOfflineButton = async () => {
      if (!offlineButton) return;
      offlineButton.hidden = true;
      if (auth.isAuthenticated()) return;
      offlineButton.hidden = !(await auth.canResumeOffline());
    };

    const renderSession = () => {
      const current = auth.getSession();
      const signedIn = Boolean(current && auth.isAuthenticated());
      form.hidden = signedIn;
      logoutButton.hidden = !signedIn;
      sessionLine.hidden = !signedIn;
      if (signedIn && current.offline) {
        const role = current.user.role === 'admin' ? 'administrateur' : 'vendeur';
        sessionLine.textContent = 'Mode hors ligne : ' + (current.user.nom || current.user.user_id) + ' (' + role + ') · cache et file locale uniquement';
      } else if (signedIn) {
        const role = current.user.role === 'admin' ? 'administrateur' : 'vendeur';
        const expires = new Date(current.expiresAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        sessionLine.textContent = `Connecté : ${current.user.nom || current.user.user_id} (${role}) · session jusqu’à ${expires}`;
      } else {
        sessionLine.textContent = '';
      }
      void refreshOfflineButton();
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

    logoutButton.addEventListener('click', async () => {
      await auth.logout();
      renderSession();
      showStatus('Session fermée et profil hors ligne effacé de cet appareil.');
      userInput.focus();
    });

    offlineButton?.addEventListener('click', async () => {
      if (offlineButton.disabled) return;
      offlineButton.disabled = true;
      try {
        const resumed = await auth.resumeOffline();
        if (!resumed) throw errorWithCode('offline_profile_missing');
        renderSession();
        showStatus('Mode hors ligne : données en cache et nouvelles opérations restent sur cet appareil. Reconnecte-toi pour synchroniser.', false);
      } catch (error) {
        showStatus(errorMessage(error?.code), true);
      } finally {
        offlineButton.disabled = false;
        void refreshOfflineButton();
      }
    });

    window.addEventListener('lugdurum-v3-auth-change', (event) => {
      renderSession();
      if (!event.detail?.authenticated && event.detail?.reason === 'expired') {
        showStatus('Session expirée. Connecte-toi de nouveau.', true);
      }
    });
    window.addEventListener('offline', () => { void refreshOfflineButton(); });
    window.addEventListener('online', () => { void refreshOfflineButton(); });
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
