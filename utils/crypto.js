/**
 * SecureVault - Cryptography Utilities
 * Handles encryption, decryption, hashing, and key management
 * All encryption/decryption happens locally on the device
 */

const CryptoUtils = {
  /**
   * Generate a random salt
   */
  async generateSalt() {
    return crypto.getRandomValues(new Uint8Array(API_CONFIG.ENCRYPTION.SALT_LENGTH));
  },

  /**
   * Generate a random initialization vector
   */
  async generateIV() {
    return crypto.getRandomValues(new Uint8Array(API_CONFIG.ENCRYPTION.IV_LENGTH));
  },

  /**
   * Derive an encryption key from a password using PBKDF2
   */
  async deriveKey(password, salt) {
    const encoder = new TextEncoder();
    const passwordBuffer = encoder.encode(password);

    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      passwordBuffer,
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt,
        iterations: 100000,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: API_CONFIG.ENCRYPTION.ALGORITHM, length: API_CONFIG.ENCRYPTION.KEY_LENGTH },
      false,
      ['encrypt', 'decrypt']
    );
  },

  /**
   * Encrypt a string value
   * Returns a JSON object with the encrypted data, salt, and IV
   */
  async encrypt(plaintext, masterKey) {
    const encoder = new TextEncoder();
    const salt = await this.generateSalt();
    const iv = await this.generateIV();
    const key = await this.deriveKey(masterKey, salt);

    const ciphertext = await crypto.subtle.encrypt(
      { name: API_CONFIG.ENCRYPTION.ALGORITHM, iv: iv },
      key,
      encoder.encode(plaintext)
    );

    return {
      ciphertext: Array.from(new Uint8Array(ciphertext)),
      salt: Array.from(salt),
      iv: Array.from(iv)
    };
  },

  /**
   * Decrypt an encrypted value
   * Expects the format returned by encrypt()
   */
  async decrypt(encryptedData, masterKey) {
    const ciphertext = new Uint8Array(encryptedData.ciphertext);
    const salt = new Uint8Array(encryptedData.salt);
    const iv = new Uint8Array(encryptedData.iv);

    const key = await this.deriveKey(masterKey, salt);

    const plaintext = await crypto.subtle.decrypt(
      { name: API_CONFIG.ENCRYPTION.ALGORITHM, iv: iv },
      key,
      ciphertext
    );

    return new TextDecoder().decode(plaintext);
  },

  /**
   * Normalize an encrypted field returned by the API. MySQL returns these
   * values as JSON strings, while a local object may already be parsed.
   */
  parseEncryptedValue(value) {
    if (!value) return null;
    if (typeof value === 'object' && value.ciphertext) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return parsed && parsed.ciphertext ? parsed : null;
      } catch (error) {
        return null;
      }
    }
    return null;
  },

  /**
   * Decrypt an encrypted field received from the API (object or JSON string).
   */
  async decryptValue(value, masterKey) {
    const envelope = this.parseEncryptedValue(value);
    if (!envelope) {
      throw new Error('Invalid encrypted value');
    }
    return this.decrypt(envelope, masterKey);
  },

  /**
   * Hash a password for storage (using SHA-256 with salt)
   * For master passwords, the hash is stored in the DB for authentication
   */
  async hashPassword(password, salt) {
    const encoder = new TextEncoder();
    const saltedPassword = new Uint8Array(encoder.encode(password).length + salt.length);
    saltedPassword.set(encoder.encode(password));
    saltedPassword.set(salt, encoder.encode(password).length);

    const hashBuffer = await crypto.subtle.digest('SHA-256', saltedPassword);
    return Array.from(new Uint8Array(hashBuffer));
  },

  /**
   * Generate a secure master key for the user
   * This key is used to encrypt/decrypt all credentials locally
   */
  generateMasterKey() {
    const array = new Uint8Array(32);
    crypto.getRandomValues(array);
    return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
  },

  /**
   * Generate a secure random password
   */
  generatePassword(options = {}) {
    const length = options.length || API_CONFIG.PASSWORD_GENERATOR.DEFAULT_LENGTH;
    const useUpper = options.useUppercase ?? API_CONFIG.PASSWORD_GENERATOR.USE_UPPERCASE;
    const useLower = options.useLowercase ?? API_CONFIG.PASSWORD_GENERATOR.USE_LOWERCASE;
    const useNumbers = options.useNumbers ?? API_CONFIG.PASSWORD_GENERATOR.USE_NUMBERS;
    const useSymbols = options.useSymbols ?? API_CONFIG.PASSWORD_GENERATOR.USE_SYMBOLS;

    let charset = '';
    const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const lower = 'abcdefghijklmnopqrstuvwxyz';
    const numbers = '0123456789';
    const symbols = '!@#$%^&*()_+-=[]{}|;:,.<>?';

    if (useUpper) charset += upper;
    if (useLower) charset += lower;
    if (useNumbers) charset += numbers;
    if (useSymbols) charset += symbols;

    if (charset.length === 0) charset = lower;

    const randomValues = new Uint32Array(length);
    crypto.getRandomValues(randomValues);

    let password = '';
    for (let i = 0; i < length; i++) {
      password += charset[randomValues[i] % charset.length];
    }

    // Ensure at least one character from each selected type
    const required = [];
    if (useUpper) required.push(upper);
    if (useLower) required.push(lower);
    if (useNumbers) required.push(numbers);
    if (useSymbols) required.push(symbols);

    for (let i = 0; i < required.length && i < length; i++) {
      const pos = randomValues[i] % length;
      password = password.substring(0, pos) + required[i][randomValues[i] % required[i].length] + password.substring(pos + 1);
    }

    return password;
  },

  /**
   * Calculate password strength (0-100)
   */
  calculateStrength(password) {
    let score = 0;
    const checks = {
      length: password.length >= 12,
      upper: /[A-Z]/.test(password),
      lower: /[a-z]/.test(password),
      numbers: /[0-9]/.test(password),
      symbols: /[^A-Za-z0-9]/.test(password),
      veryLong: password.length >= 16,
      noCommon: !/password|123456|qwerty|letmein|admin/i.test(password)
    };

    Object.values(checks).forEach(check => {
      if (check) score += Math.floor(100 / Object.values(checks).length);
    });

    return Math.min(100, score);
  },

  /**
   * Get strength label and color
   */
  getStrengthInfo(strength) {
    if (strength >= 80) return { label: 'Very Strong', color: '#4caf50' };
    if (strength >= 60) return { label: 'Strong', color: '#8bc34a' };
    if (strength >= 40) return { label: 'Moderate', color: '#ffeb3b' };
    if (strength >= 20) return { label: 'Weak', color: '#ff9800' };
    return { label: 'Very Weak', color: '#f44336' };
  },

  /**
   * Convert ArrayBuffer to base64 string
   */
  arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    bytes.forEach(b => binary += String.fromCharCode(b));
    return btoa(binary);
  },

  /**
   * Convert base64 string to ArrayBuffer
   */
  base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }
};
