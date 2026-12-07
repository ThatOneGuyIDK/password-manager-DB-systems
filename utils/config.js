/**
 * SecureVault - Configuration
 * API endpoints and extension-wide constants
 */

const API_CONFIG = {
  // Base URL for the Java backend (local now, GCP-hosted later)
  BASE_URL: 'https://securevault-backend-565075256103.us-east4.run.app/api', // Change to your deployed Java backend URL

  // API endpoints (Java REST)
  ENDPOINTS: {
    LOGIN: '/auth/login',
    REGISTER: '/auth/register',
    VERIFY_PASSWORD: '/auth/verify-password',
    FETCH_SECURITY_QUESTIONS: '/auth/fetch-security-questions',
    VERIFY_SECURITY_ANSWERS: '/auth/verify-security-answers',
    PREPARE_PASSWORD_RESET: '/auth/prepare-password-reset',
    CONFIRM_PASSWORD_RESET: '/auth/confirm-password-reset',
    PREPARE_PASSWORD_CHANGE: '/auth/prepare-password-change',
    CONFIRM_PASSWORD_CHANGE: '/auth/confirm-password-change',
    GET_CREDENTIALS: '/credentials',
    ADD_CREDENTIAL: '/credentials',
    UPDATE_CREDENTIAL: '/credentials',
    DELETE_CREDENTIAL: '/credentials',
    PASSWORD_HISTORY: '/credentials/history',
    CREDENTIAL_QUESTIONS: '/credentials/questions',
    IMPORT: '/credentials/import',
    ACCOUNT_INFO: '/account/info',
    UPDATE_ACCOUNT: '/account',
    SECURITY_QUESTIONS: '/account/security-questions',
    LOGIN_HISTORY: '/account/login-history',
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
  LOCAL_VAULT: 'securevault_local_vault',
  USER_PREFS: 'securevault_user_prefs',
  RECENT_CREDENTIALS: 'securevault_recent',
  FAVORITES: 'securevault_favorites'
};
