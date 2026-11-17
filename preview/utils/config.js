/**
 * SecureVault - Configuration
 * API endpoints and extension-wide constants
 */

const API_CONFIG = {
  // Base URL for the Java (Spring Boot) backend
  BASE_URL: 'http://localhost:8080/api', // Change to your deployed Java backend URL

  // API endpoints (Java REST)
  ENDPOINTS: {
    LOGIN: '/auth/login',
    REGISTER: '/auth/register',
    RESET_PASSWORD: '/auth/reset-password',
    GET_CREDENTIALS: '/credentials',
    ADD_CREDENTIAL: '/credentials',
    UPDATE_CREDENTIAL: '/credentials',
    DELETE_CREDENTIAL: '/credentials',
    PASSWORD_HISTORY: '/credentials/history',
    CREDENTIAL_QUESTIONS: '/credentials/questions',
    UPDATE_ACCOUNT: '/account',
    EXPORT: '/credentials/export',
    GET_CATEGORIES: '/categories',
    GET_SITES: '/sites'
  },

  // Request timeout in milliseconds
  TIMEOUT: 10000,

  // Session timeout in minutes (auto-logout)
  SESSION_TIMEOUT_MINUTES: 30,

  // Encryption settings
  ENCRYPTION: {
    ALGORITHM: 'AES-GCM',
    KEY_LENGTH: 256,
    SALT_LENGTH: 16,
    IV_LENGTH: 12
  },

  // Password generator settings
  PASSWORD_GENERATOR: {
    MIN_LENGTH: 12,
    MAX_LENGTH: 64,
    DEFAULT_LENGTH: 20,
    USE_UPPERCASE: true,
    USE_LOWERCASE: true,
    USE_NUMBERS: true,
    USE_SYMBOLS: true
  }
};

// Chrome storage keys
const STORAGE_KEYS = {
  SESSION: 'securevault_session',
  MASTER_KEY: 'securevault_master_key',
  USER_PREFS: 'securevault_user_prefs',
  RECENT_CREDENTIALS: 'securevault_recent',
  FAVORITES: 'securevault_favorites'
};
