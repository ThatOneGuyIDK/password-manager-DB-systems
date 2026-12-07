/**
 * SecureVault - Login Panel Logic
 * Handles user authentication, local vault-key unlock, and registration.
 *
 * Local-key model:
 *   - The master key is generated on this device and never sent to the server.
 *   - It is persisted encrypted with the password hash returned by the server
 *     after a successful login/reset verification.
 *   - The unlocked key lives only in chrome.storage.session for this browser
 *     session. Logging out removes the token + unlocked key, never the local
 *     encrypted vault record.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Apply the saved theme before rendering authentication controls.
  applySavedTheme();

  // Check if user is already logged in
  checkAuthStatus();

  // Setup event listeners
  setupEventListeners();
});

/**
 * Apply the saved light/dark preference to the login page.
 */
async function applySavedTheme() {
  const saved = await SecureStorage.getTheme();
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
}

let vaultImportResolver = null;
let backupContinueResolver = null;

/**
 * Check if user has an active session
 */
async function checkAuthStatus() {
  const session = await SecureStorage.getSession();
  if (!session || !session.isLoggedIn) return;

  if (await SecureStorage.isSessionExpired()) {
    await SecureStorage.clearSession();
    return;
  }

  // A valid token without the session-unlocked key means the browser was
  // restarted (chrome.storage.session is memory-only). Require a fresh login
  // so the user re-unlocks the local vault key with their master password.
  const masterKey = await SecureStorage.getMasterKey();
  if (!masterKey) {
    await SecureStorage.clearSession();
    return;
  }

  // Redirect to credentials panel
  window.location.href = 'credentials.html';
}

/**
 * Setup all event listeners for login panel
 */
function setupEventListeners() {
  // Login form submission
  document.getElementById('login-form').addEventListener('submit', handleLogin);

  // Toggle password visibility
  document.getElementById('toggle-password').addEventListener('click', togglePasswordVisibility);

  // Forgot password link
  document.getElementById('forgot-password-link').addEventListener('click', handleForgotPassword);

  // Show registration modal
  document.getElementById('show-register-btn').addEventListener('click', showRegisterModal);

  // Close registration modal
  document.getElementById('close-register-modal').addEventListener('click', hideRegisterModal);
  document.getElementById('cancel-register').addEventListener('click', hideRegisterModal);

  // Submit registration form (button click + Enter inside the form)
  document.getElementById('submit-register').addEventListener('click', handleRegister);
  document.getElementById('register-form').addEventListener('submit', handleRegister);

  // Close modal on overlay click
  document.getElementById('register-modal').addEventListener('click', (e) => {
    if (e.target.id === 'register-modal') {
      hideRegisterModal();
    }
  });

  // Master-key backup modal
  document.getElementById('vault-backup-confirm').addEventListener('change', (e) => {
    document.getElementById('vault-backup-continue').disabled = !e.target.checked;
  });
  document.getElementById('vault-backup-continue').addEventListener('click', () => {
    finishVaultBackup();
  });
  document.getElementById('copy-vault-backup').addEventListener('click', () => {
    copyVaultBackupKey();
  });
  document.getElementById('download-vault-backup').addEventListener('click', () => {
    downloadVaultBackupKey();
  });

  // Master-key import modal
  document.getElementById('vault-import-submit').addEventListener('click', submitVaultImport);
  document.getElementById('vault-import-cancel').addEventListener('click', cancelVaultImport);
  document.getElementById('vault-import-key').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitVaultImport();
    }
  });
}

/**
 * Handle login form submission
 */
async function handleLogin(e) {
  e.preventDefault();

  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const rememberMe = document.getElementById('remember-me').checked;

  if (!username || !password) {
    showLoginMessage('Please enter both username and password', 'error');
    return;
  }

  // Show loading state
  setLoadingState(true);

  try {
    // Call API to authenticate
    const result = await authenticateUser(username, password);

    if (!result.success) {
      showLoginMessage(result.error || 'Invalid username or password', 'error');
      setLoadingState(false);
      return;
    }

    if (result.userId === undefined || result.userId === null) {
      showLoginMessage('The server returned an invalid account response.', 'error');
      setLoadingState(false);
      return;
    }

    // Unlock the local vault key. This happens only after the server has
    // verified the master password and returned the password hash.
    await unlockVaultForLogin(result);

    const expiresAt = result.expiresAt
      || (Date.now() + API_CONFIG.SESSION_TIMEOUT_MINUTES * 60 * 1000);

    // Store session data. The token is cleared on logout/expiry; the local
    // encrypted vault record is left untouched.
    await SecureStorage.setSession({
      isLoggedIn: true,
      userId: result.userId,
      username: result.username,
      token: result.token,
      loginTime: Date.now(),
      expiresAt,
      rememberMe: rememberMe
    });

    // Show success message
    showLoginMessage('Login successful!', 'success');

    // Redirect to credentials panel after brief delay
    setTimeout(() => {
      window.location.href = 'credentials.html';
    }, 800);
  } catch (error) {
    console.error('Login error:', error);
    showLoginMessage(error.message || 'Connection error. Please try again.', 'error');
    setLoadingState(false);
  }
}

/**
 * Authenticate user against the database.
 *
 * Backend contract (implemented later in api/DBConnection.java):
 *   POST /auth/login {username, password}
 *   -> {success, user_id, username, token, expires_at, password_hash}
 *
 * `password_hash` must only be returned after the password was verified. The
 * client uses it as the passphrase for the local AES-GCM vault-key envelope.
 */
async function authenticateUser(username, password) {
  try {
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.LOGIN}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username, password })
    });

    const result = await response.json();

    if (result.success) {
      return {
        success: true,
        userId: result.user_id ?? result.userId,
        username: result.username || username,
        passwordHash: result.password_hash || result.passwordHash || null,
        token: result.token || result.session_token || null,
        expiresAt: result.expires_at ? new Date(result.expires_at).getTime() : null
      };
    }

    return {
      success: false,
      error: result.error || 'Authentication failed'
    };
  } catch (error) {
    console.error('API call failed:', error);
    throw error;
  }
}

/**
 * Unlock (or restore) the local vault key after the server verifies a password.
 */
async function unlockVaultForLogin(authResult) {
  if (!authResult.token) {
    throw new Error('The server did not return a session token.');
  }

  if (!authResult.passwordHash) {
    throw new Error('The server did not return the verification data needed to unlock this device.');
  }

  let localVault = await SecureStorage.getLocalVault();

  if (localVault && String(localVault.userId) !== String(authResult.userId)) {
    const removeExisting = confirm(
      'This device is linked to a different SecureVault account.\n\n' +
      'Remove the local vault key from this device and continue?\n' +
      'Cloud data is not deleted, but the other account will need its master key to unlock here again.'
    );

    if (!removeExisting) {
      throw new Error('Login blocked: this device is linked to another vault.');
    }

    await SecureStorage.clearMasterKey();
    await SecureStorage.clearLocalVault();
    localVault = null;
  }

  if (!localVault) {
    const importedKey = await showVaultImportModal();
    if (!importedKey) {
      throw new Error('A master key is required on this device.');
    }

    await SecureStorage.saveWrappedVaultKey(
      authResult.userId,
      importedKey,
      authResult.passwordHash
    );
    await SecureStorage.setMasterKey(importedKey);
    return importedKey;
  }

  try {
    return await SecureStorage.unlockLocalVault(authResult.userId, authResult.passwordHash);
  } catch (error) {
    if (error.code === 'VAULT_OWNER_MISMATCH') {
      throw error;
    }

    // The local envelope may have been created with an older password hash
    // (for example, the password was reset on another device). Let the user
    // restore the same master key from their backup.
    const restore = confirm(
      'Could not unlock the local vault key with this account.\n\n' +
      'If you have your saved master key, restore it now. Otherwise cancel and check your backup.'
    );
    if (!restore) {
      throw new Error('Could not unlock the local vault key. Restore it from your saved master key.');
    }

    const importedKey = await showVaultImportModal();
    if (!importedKey) {
      throw new Error('Could not unlock the local vault key. Restore it from your saved master key.');
    }

    await SecureStorage.saveWrappedVaultKey(
      authResult.userId,
      importedKey,
      authResult.passwordHash
    );
    await SecureStorage.setMasterKey(importedKey);
    return importedKey;
  }
}

/**
 * Toggle password field visibility
 */
function togglePasswordVisibility() {
  const passwordInput = document.getElementById('password');
  const toggleBtn = document.getElementById('toggle-password');

  const eyeOpen = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const eyeOff = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3l18 18"/><path d="M10.6 10.6a3 3 0 0 0 4.2 4.2"/><path d="M9.9 4.2A10.5 10.5 0 0 1 22 12a13 13 0 0 0-4.2 5.3"/><path d="M6.1 6.1A13.6 13.6 0 0 0 2 12s3.5 7 10 7a10.5 10.5 0 0 0 4.1-.8"/></svg>';

  if (passwordInput.type === 'password') {
    passwordInput.type = 'text';
    toggleBtn.innerHTML = eyeOff;
  } else {
    passwordInput.type = 'password';
    toggleBtn.innerHTML = eyeOpen;
  }
}

/**
 * Show/hide login message
 */
function showLoginMessage(message, type) {
  const messageEl = document.getElementById('login-message');
  messageEl.textContent = message;
  messageEl.className = `login-message ${type}`;
  messageEl.classList.remove('hidden');

  // Auto-hide after 5 seconds
  setTimeout(() => {
    messageEl.classList.add('hidden');
  }, 5000);
}

/**
 * Set loading state for login button
 */
function setLoadingState(isLoading) {
  const btn = document.getElementById('login-btn');
  const btnText = btn.querySelector('.btn-text');
  const btnLoading = btn.querySelector('.btn-loading');

  if (isLoading) {
    btn.disabled = true;
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
  } else {
    btn.disabled = false;
    btnText.classList.remove('hidden');
    btnLoading.classList.add('hidden');
  }
}

/**
 * Show registration modal
 */
function showRegisterModal() {
  document.getElementById('register-modal').classList.remove('hidden');
}

/**
 * Hide registration modal
 */
function hideRegisterModal() {
  document.getElementById('register-modal').classList.add('hidden');
  document.getElementById('register-form').reset();
}

/**
 * Handle registration form submission
 */
async function handleRegister(e) {
  e.preventDefault();

  const firstName = document.getElementById('reg-first-name').value.trim();
  const lastName = document.getElementById('reg-last-name').value.trim();
  const username = document.getElementById('reg-username').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirmPassword = document.getElementById('reg-confirm-password').value;
  const securityQuestion = document.getElementById('reg-security-question').value;
  const securityAnswer = document.getElementById('reg-security-answer').value.trim();

  // Validation
  if (!firstName || !lastName || !username || !email || !password || !confirmPassword || !securityQuestion || !securityAnswer) {
    alert('Please fill in all fields');
    return;
  }

  if (password !== confirmPassword) {
    alert('Passwords do not match');
    return;
  }

  if (password.length < 8) {
    alert('Password must be at least 8 characters long');
    return;
  }

  // One account per device. Never overwrite an existing local vault key.
  const existingVault = await SecureStorage.getLocalVault();
  if (existingVault) {
    alert(
      'This device already has a SecureVault vault.\n\n' +
      'Log in with that account, or explicitly remove its local vault key in Settings before creating another account.'
    );
    return;
  }

  try {
    const result = await registerUser({
      firstName,
      lastName,
      username,
      email,
      password,
      securityQuestion,
      securityAnswer
    });

    if (!result.success) {
      alert(result.error || 'Registration failed');
      return;
    }

    const userId = result.user_id ?? result.userId;
    const passwordHash = result.password_hash || result.passwordHash || null;
    if (userId === undefined || userId === null) {
      alert('Your account was created, but the server returned an invalid account response.');
      return;
    }

    if (!passwordHash) {
      alert(
        'Your account was created, but the server did not return the verification data ' +
        'needed to secure your vault key. Please contact support before adding credentials.'
      );
      return;
    }

    // Generate the master key locally and store only its encrypted envelope.
    const masterKey = CryptoUtils.generateMasterKey();
    await SecureStorage.saveWrappedVaultKey(userId, masterKey, passwordHash);

    hideRegisterModal();
    await showVaultBackupModal(masterKey);

    document.getElementById('username').value = username;
    document.getElementById('password').focus();
    showLoginMessage('Account created. Save your master key, then log in.', 'success');
  } catch (error) {
    console.error('Registration error:', error);
    alert(error.message || 'Registration failed. Please try again.');
  }
}

/**
 * Register new user
 *
 * Backend contract (implemented later):
 *   POST /auth/register {firstName, lastName, username, email, password,
 *                        securityQuestion, securityAnswer}
 *   -> {success, user_id, password_hash}
 *
 * The password hash is generated by the server after hashing the password and
 * is returned once so the client can create the local vault-key envelope.
 */
async function registerUser(userData) {
  try {
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.REGISTER}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(userData)
    });

    return await response.json();
  } catch (error) {
    console.error('Registration API error:', error);
    throw error;
  }
}

// ==================== Master key backup / restore ====================

function normalizeVaultKey(value) {
  return String(value || '').replace(/[\s-]/g, '').toLowerCase();
}

function isValidVaultKey(value) {
  return /^[0-9a-f]{64}$/.test(value);
}

function showVaultBackupModal(masterKey) {
  return new Promise((resolve) => {
    const modal = document.getElementById('vault-backup-modal');
    const keyField = document.getElementById('vault-backup-key');
    const checkbox = document.getElementById('vault-backup-confirm');
    const continueBtn = document.getElementById('vault-backup-continue');

    keyField.value = masterKey;
    checkbox.checked = false;
    continueBtn.disabled = true;
    backupContinueResolver = resolve;
    modal.classList.remove('hidden');
  });
}

function finishVaultBackup() {
  const checkbox = document.getElementById('vault-backup-confirm');
  if (!checkbox.checked) return;

  document.getElementById('vault-backup-modal').classList.add('hidden');
  const resolve = backupContinueResolver;
  backupContinueResolver = null;
  if (resolve) resolve();
}

async function copyVaultBackupKey() {
  const key = document.getElementById('vault-backup-key').value;
  try {
    await navigator.clipboard.writeText(key);
    showLoginMessage('Master key copied to clipboard.', 'success');
  } catch (error) {
    alert('Could not copy automatically. Select the key and copy it manually.');
  }
}

function downloadVaultBackupKey() {
  const key = document.getElementById('vault-backup-key').value;
  const blob = new Blob([key], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `securevault-master-key-${new Date().toISOString().split('T')[0]}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function showVaultImportModal() {
  return new Promise((resolve) => {
    const modal = document.getElementById('vault-import-modal');
    const input = document.getElementById('vault-import-key');
    const message = document.getElementById('vault-import-message');

    input.value = '';
    message.textContent = '';
    message.className = 'text-muted';
    vaultImportResolver = resolve;
    modal.classList.remove('hidden');
    input.focus();
  });
}

function submitVaultImport() {
  const input = document.getElementById('vault-import-key');
  const message = document.getElementById('vault-import-message');
  const key = normalizeVaultKey(input.value);

  if (!isValidVaultKey(key)) {
    message.textContent = 'The master key must be 64 hexadecimal characters.';
    message.className = 'text-error';
    return;
  }

  document.getElementById('vault-import-modal').classList.add('hidden');
  const resolve = vaultImportResolver;
  vaultImportResolver = null;
  if (resolve) resolve(key);
}

function cancelVaultImport() {
  document.getElementById('vault-import-modal').classList.add('hidden');
  const resolve = vaultImportResolver;
  vaultImportResolver = null;
  if (resolve) resolve(null);
}

/**
 * Handle forgot password flow
 */
function handleForgotPassword(e) {
  e.preventDefault();
  // Redirect to the reset password page
  window.location.href = 'forgot-password.html';
}

// Export for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    handleLogin,
    authenticateUser,
    registerUser,
    togglePasswordVisibility
  };
}
