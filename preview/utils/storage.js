/**
 * SecureVault - Storage Utilities
 * Wraps chrome.storage for session management and secure local storage
 */

const SecureStorage = {
  /**
   * Get the user session
   */
  async getSession() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.SESSION, (result) => {
        resolve(result[STORAGE_KEYS.SESSION] || null);
      });
    });
  },

  /**
   * Set the user session
   */
  async setSession(sessionData) {
    return new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.SESSION]: sessionData },
        () => resolve()
      );
    });
  },

  /**
   * Clear the user session (logout)
   */
  async clearSession() {
    return new Promise((resolve) => {
      chrome.storage.local.remove(
        [STORAGE_KEYS.SESSION, STORAGE_KEYS.MASTER_KEY],
        () => resolve()
      );
    });
  },

  /**
   * Check if user is logged in
   */
  async isLoggedIn() {
    const session = await this.getSession();
    return session && session.isLoggedIn === true;
  },

  /**
   * Get the current user ID
   */
  async getUserId() {
    const session = await this.getSession();
    return session ? session.userId : null;
  },

  /**
   * Get the current username
   */
  async getUsername() {
    const session = await this.getSession();
    return session ? session.username : null;
  },

  /**
   * Store the master encryption key locally
   */
  async setMasterKey(masterKey) {
    return new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.MASTER_KEY]: masterKey },
        () => resolve()
      );
    });
  },

  /**
   * Retrieve the master encryption key
   */
  async getMasterKey() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.MASTER_KEY, (result) => {
        resolve(result[STORAGE_KEYS.MASTER_KEY] || null);
      });
    });
  },

  /**
   * Store user preferences
   */
  async setUserPrefs(prefs) {
    return new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.USER_PREFS]: prefs },
        () => resolve()
      );
    });
  },

  /**
   * Get user preferences
   */
  async getUserPrefs() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.USER_PREFS, (result) => {
        resolve(result[STORAGE_KEYS.USER_PREFS] || {});
      });
    });
  },

  /**
   * Store recent credentials for quick access
   */
  async addRecentCredential(credId) {
    const recent = await this.getRecentCredentials();
    const updated = [credId, ...recent.filter(id => id !== credId)].slice(0, 10);
    return new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.RECENT_CREDENTIALS]: updated },
        () => resolve()
      );
    });
  },

  /**
   * Get recent credentials
   */
  async getRecentCredentials() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.RECENT_CREDENTIALS, (result) => {
        resolve(result[STORAGE_KEYS.RECENT_CREDENTIALS] || []);
      });
    });
  },

  /**
   * Toggle favorite status for a credential
   */
  async toggleFavorite(credId) {
    const favorites = await this.getFavorites();
    const isFavorite = favorites.includes(credId);
    const updated = isFavorite
      ? favorites.filter(id => id !== credId)
      : [...favorites, credId];

    return new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.FAVORITES]: updated },
        () => resolve(!isFavorite)
      );
    });
  },

  /**
   * Get favorite credentials
   */
  async getFavorites() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.FAVORITES, (result) => {
        resolve(result[STORAGE_KEYS.FAVORITES] || []);
      });
    });
  },

  /**
   * Check if a credential is a favorite
   */
  async isFavorite(credId) {
    const favorites = await this.getFavorites();
    return favorites.includes(credId);
  },

  /**
   * Clear all local storage (factory reset)
   */
  async clearAll() {
    return new Promise((resolve) => {
      chrome.storage.local.clear(() => resolve());
    });
  },

  /**
   * Save theme preference
   */
  async setTheme(theme) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ theme }, () => resolve());
    });
  },

  /**
   * Get saved theme preference
   */
  async getTheme() {
    return new Promise((resolve) => {
      chrome.storage.local.get('theme', (result) => {
        resolve(result.theme || null);
      });
    });
  },

  /**
   * Check if session has expired based on timeout
   */
  async isSessionExpired() {
    const session = await this.getSession();
    if (!session || !session.loginTime) return true;

    const elapsed = (Date.now() - session.loginTime) / (1000 * 60); // minutes
    return elapsed > API_CONFIG.SESSION_TIMEOUT_MINUTES;
  }
};
