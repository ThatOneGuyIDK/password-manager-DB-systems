/**
 * SecureVault - Storage Utilities
 * Wraps chrome.storage for session management and secure local storage
 */

const SecureStorage = {
  /**
   * Storage area for the unlocked master key. It is memory-only in Chrome and
   * is cleared when the browser closes. The persisted copy in LOCAL_VAULT is
   * always encrypted.
   */
  sessionArea() {
    if (!chrome.storage.session) {
      // The real extension requires Chrome 114+ (sidePanel), which always has
      // storage.session. Never fall back to local storage for the plaintext key.
      throw new Error('chrome.storage.session is not available in this browser.');
    }
    return chrome.storage.session;
  },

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
   * Clear the server session and the unlocked key. The encrypted local vault
   * is intentionally preserved so logging out cannot lose the master key.
   */
  async clearSession() {
    await new Promise((resolve) => {
      chrome.storage.local.remove(STORAGE_KEYS.SESSION, () => resolve());
    });
    await this.clearMasterKey();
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
   * Store the unlocked master key for the current browser session only.
   */
  async setMasterKey(masterKey) {
    const area = this.sessionArea();
    return new Promise((resolve) => {
      area.set({ [STORAGE_KEYS.MASTER_KEY]: masterKey }, () => resolve());
    });
  },

  /**
   * Retrieve the unlocked master key, if this browser session has been unlocked.
   */
  async getMasterKey() {
    const area = this.sessionArea();
    return new Promise((resolve) => {
      area.get(STORAGE_KEYS.MASTER_KEY, (result) => {
        resolve(result[STORAGE_KEYS.MASTER_KEY] || null);
      });
    });
  },

  /**
   * Remove the unlocked key without touching the encrypted local vault.
   */
  async clearMasterKey() {
    const area = this.sessionArea();
    await new Promise((resolve) => {
      area.remove(STORAGE_KEYS.MASTER_KEY, () => resolve());
    });
    // Remove legacy plaintext copies from older builds, if any.
    await new Promise((resolve) => {
      chrome.storage.local.remove(STORAGE_KEYS.MASTER_KEY, () => resolve());
    });
  },

  /**
   * Persist the encrypted vault key and its owner ID. This record is local-only.
   */
  async setLocalVault(vault) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEYS.LOCAL_VAULT]: vault }, () => resolve());
    });
  },

  async getLocalVault() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEYS.LOCAL_VAULT, (result) => {
        resolve(result[STORAGE_KEYS.LOCAL_VAULT] || null);
      });
    });
  },

  async clearLocalVault() {
    return new Promise((resolve) => {
      chrome.storage.local.remove(STORAGE_KEYS.LOCAL_VAULT, () => resolve());
    });
  },

  /**
   * Encrypt the local vault key with the server-verified password hash and
   * persist the ciphertext. The plaintext master key never goes to the server.
   *
   * @param {number|string} userId
   * @param {string} masterKey
   * @param {string} passwordHash value returned by the backend after a
   *   successful password/security-answer check
   * @returns {Promise<Object>} the stored local-vault record
   */
  async saveWrappedVaultKey(userId, masterKey, passwordHash) {
    const existing = await this.getLocalVault();
    if (existing && String(existing.userId) !== String(userId)) {
      const error = new Error('This device is linked to a different SecureVault account.');
      error.code = 'VAULT_OWNER_MISMATCH';
      throw error;
    }

    const wrappedKey = await CryptoUtils.encrypt(masterKey, passwordHash);
    const vault = {
      version: 1,
      userId: String(userId),
      wrappedKey,
      updatedAt: Date.now()
    };
    await this.setLocalVault(vault);
    return vault;
  },

  /**
   * Decrypt the local vault key using the server-verified password hash.
   * Returns null when this device has no vault, and throws when the record
   * belongs to a different account or cannot be decrypted.
   */
  async unlockLocalVault(userId, passwordHash) {
    const vault = await this.getLocalVault();
    if (!vault) return null;
    if (String(vault.userId) !== String(userId)) {
      const error = new Error('This device is linked to a different SecureVault account.');
      error.code = 'VAULT_OWNER_MISMATCH';
      throw error;
    }

    const masterKey = await CryptoUtils.decrypt(vault.wrappedKey, passwordHash);
    await this.setMasterKey(masterKey);
    return masterKey;
  },

  /**
   * Headers for authenticated API calls. The server must validate the token;
   * clients should not send a caller-supplied user_id.
   */
  async authHeaders(extra = {}) {
    const session = await this.getSession();
    return {
      'Content-Type': 'application/json',
      ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...extra
    };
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
   * Clear all local storage (factory reset / account removal).
   */
  async clearAll() {
    await new Promise((resolve) => {
      chrome.storage.local.clear(() => resolve());
    });
    if (chrome.storage.session) {
      await new Promise((resolve) => {
        chrome.storage.session.clear(() => resolve());
      });
    }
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
    if (!session || !session.token) return true;
    if (session.expiresAt) return Date.now() >= session.expiresAt;
    if (!session.loginTime) return true;

    const elapsed = (Date.now() - session.loginTime) / (1000 * 60); // minutes
    return elapsed > API_CONFIG.SESSION_TIMEOUT_MINUTES;
  }
};
