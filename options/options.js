/**
 * SecureVault - Options / Settings Page Logic
 * Handles account settings, security, preferences, and data management
 */

document.addEventListener('DOMContentLoaded', () => {
  applySavedTheme();
  checkAuthStatus();
  setupTabNavigation();
  setupEventListeners();
  loadAccountInfo();
  loadSecurityQuestions();
  loadLoginHistory();
  loadPreferences();
  startSessionExpiryWatcher();
  watchSessionRemoval();
});

/**
 * Apply the saved light/dark preference to Settings.
 */
async function applySavedTheme() {
  const saved = await SecureStorage.getTheme();
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
}

/**
 * Check if user is authenticated
 */
async function checkAuthStatus() {
  const isLoggedIn = await SecureStorage.isLoggedIn();
  const expired = await SecureStorage.isSessionExpired();

  if (!isLoggedIn || expired) {
    if (isLoggedIn) {
      await SecureStorage.clearSession();
    }
    window.location.href = '../panels/login.html';
  }
}

/**
 * Force a fresh login when the server token expires while settings stay open.
 */
function startSessionExpiryWatcher() {
  if (window.__securevaultExpiryWatcher) return;

  window.__securevaultExpiryWatcher = setInterval(async () => {
    if (await SecureStorage.isSessionExpired()) {
      await SecureStorage.clearSession();
      window.location.href = '../panels/login.html';
    }
  }, 30000);
}

/**
 * React immediately when another page or the background clears the token.
 */
function watchSessionRemoval() {
  if (window.__securevaultSessionWatcher) return;
  window.__securevaultSessionWatcher = true;

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const change = changes[STORAGE_KEYS.SESSION];
    if (change && !change.newValue) {
      window.location.href = '../panels/login.html';
    }
  });
}

/**
 * Setup tab navigation
 */
function setupTabNavigation() {
  const tabs = document.querySelectorAll('.settings-tab');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active from all tabs and content
      tabs.forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.settings-tab-content').forEach(c => {
        c.classList.add('hidden');
        c.classList.remove('active');
      });

      // Activate clicked tab
      tab.classList.add('active');
      const tabId = `tab-${tab.dataset.tab}`;
      document.getElementById(tabId).classList.remove('hidden');
      document.getElementById(tabId).classList.add('active');
    });
  });
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Back button switches the side panel back to the vault.
  document.getElementById('back-to-panel').addEventListener('click', async () => {
    await chrome.sidePanel.setOptions({
      path: 'panels/credentials.html',
      enabled: true
    });
  });

  // Account form
  document.getElementById('account-form').addEventListener('submit', handleAccountUpdate);

  // Change password form
  document.getElementById('change-password-form').addEventListener('submit', handleChangePassword);

  // New password strength indicator
  document.getElementById('new-password').addEventListener('input', handleNewPasswordStrength);

  // Security questions form
  document.getElementById('security-questions-form').addEventListener('submit', handleSecurityUpdate);

  // Master key actions
  document.getElementById('show-master-key').addEventListener('click', toggleMasterKeyVisibility);
  document.getElementById('copy-master-key').addEventListener('click', copyMasterKey);
  document.getElementById('export-master-key').addEventListener('click', exportMasterKey);

  // Preferences
  document.getElementById('save-preferences').addEventListener('click', savePreferences);

  // Data management
  document.getElementById('export-credentials').addEventListener('click', exportCredentials);
  document.getElementById('import-credentials').addEventListener('click', importCredentials);
  document.getElementById('clear-local-data').addEventListener('click', clearLocalData);
}

// ==================== Account Tab ====================

/**
 * Load current account information
 */
async function loadAccountInfo() {
  try {
    const session = await SecureStorage.getSession();
    if (!session) return;

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.ACCOUNT_INFO}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
      }
    );

    const data = await response.json();

    if (data.success && data.user) {
      document.getElementById('account-username').value = data.user.username || '';
      document.getElementById('account-email').value = data.user.email || '';
      document.getElementById('account-first-name').value = data.user.first_name || '';
      document.getElementById('account-last-name').value = data.user.last_name || '';
    }
  } catch (error) {
    console.error('Failed to load account info:', error);
  }
}

/**
 * Handle account information update
 */
async function handleAccountUpdate(e) {
  e.preventDefault();

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.UPDATE_ACCOUNT}`,
      {
        method: 'PUT',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({
          email: document.getElementById('account-email').value,
          first_name: document.getElementById('account-first-name').value,
          last_name: document.getElementById('account-last-name').value
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      showToast('Account updated successfully', 'success');
    } else {
      showToast(data.error || 'Failed to update account', 'error');
    }
  } catch (error) {
    showToast('Failed to update account', 'error');
  }
}

/**
 * Handle master password change
 */
async function handleChangePassword(e) {
  e.preventDefault();

  const currentPassword = document.getElementById('current-password').value;
  const newPassword = document.getElementById('new-password').value;
  const confirmPassword = document.getElementById('confirm-new-password').value;

  if (newPassword !== confirmPassword) {
    showToast('Passwords do not match', 'error');
    return;
  }

  if (newPassword.length < 8) {
    showToast('Password must be at least 8 characters', 'error');
    return;
  }

  const session = await SecureStorage.getSession();
  if (!session) {
    window.location.href = '../panels/login.html';
    return;
  }

  // Two-phase password change:
  //   1. server verifies the current password and returns old/new hashes
  //      without committing the new hash;
  //   2. client re-encrypts the local vault key with the new hash;
  //   3. client confirms, and only then does the server update the DB.
  let previousVault = null;
  let passwordCommitted = false;

  try {
    const prepareResponse = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.PREPARE_PASSWORD_CHANGE}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword
        })
      }
    );

    const prepared = await prepareResponse.json();

    if (!prepared.success) {
      showToast(prepared.error || 'Failed to verify current password', 'error');
      return;
    }

    const oldHash = prepared.old_password_hash || prepared.password_hash || null;
    const newHash = prepared.new_password_hash || null;
    const changeToken = prepared.change_token || prepared.reset_token || null;

    if (!oldHash || !newHash || !changeToken) {
      showToast('The server did not return the data required to re-encrypt the local vault.', 'error');
      return;
    }

    const localVault = await SecureStorage.getLocalVault();

    if (localVault) {
      if (String(localVault.userId) !== String(session.userId)) {
        showToast('This device belongs to a different vault. Password change cancelled.', 'error');
        return;
      }

      let masterKey;
      try {
        masterKey = await CryptoUtils.decrypt(localVault.wrappedKey, oldHash);
      } catch (error) {
        showToast('Could not unlock the local vault key. Password change cancelled.', 'error');
        return;
      }

      previousVault = localVault;
      await SecureStorage.saveWrappedVaultKey(session.userId, masterKey, newHash);
    }

    const confirmResponse = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.CONFIRM_PASSWORD_CHANGE}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ change_token: changeToken })
      }
    );

    const confirmed = await confirmResponse.json();

    if (!confirmed.success) {
      throw new Error(confirmed.error || 'Failed to confirm password change');
    }

    // The DB hash is now committed. Do not roll back the local envelope if a
    // later non-critical step (such as refreshing the token) fails.
    passwordCommitted = true;

    if (confirmed.token) {
      await SecureStorage.setSession({
        ...session,
        token: confirmed.token,
        expiresAt: confirmed.expires_at
          ? new Date(confirmed.expires_at).getTime()
          : session.expiresAt
      });
    }

    showToast(
      localVault
        ? 'Password updated and local vault key re-encrypted.'
        : 'Password updated. Enter your saved master key at next login.',
      'success'
    );
    document.getElementById('change-password-form').reset();
  } catch (error) {
    console.error('Password change failed:', error);

    // If the DB hash was not committed, put the old local envelope back so it
    // still matches the password the server will accept.
    if (previousVault && !passwordCommitted) {
      await SecureStorage.setLocalVault(previousVault);
    }

    showToast(error.message || 'Failed to update password', 'error');
  }
}

/**
 * Handle new password strength indicator
 */
function handleNewPasswordStrength(e) {
  const password = e.target.value;
  const strengthContainer = document.getElementById('new-password-strength');
  const strengthFill = document.getElementById('new-strength-fill');
  const strengthText = document.getElementById('new-strength-text');

  if (password.length === 0) {
    strengthContainer.style.display = 'none';
    return;
  }

  strengthContainer.style.display = 'block';
  const strength = CryptoUtils.calculateStrength(password);
  const info = CryptoUtils.getStrengthInfo(strength);
  const level = info.label.toLowerCase().replace(/\s+/g, '-');

  strengthFill.style.width = `${strength}%`;
  strengthFill.className = `strength-fill ${level}`;
  strengthText.className = `strength-text ${level}`;
  strengthText.textContent = info.label;
}

// ==================== Security Tab ====================

/**
 * Load security questions for the user
 */
async function loadSecurityQuestions() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.SECURITY_QUESTIONS}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
      }
    );

    const data = await response.json();

    if (data.success && data.questions) {
      const container = document.getElementById('security-questions-container');
      container.innerHTML = '';

      data.questions.forEach((q, index) => {
        const item = document.createElement('div');
        item.className = 'security-question-item';

        const text = document.createElement('div');
        text.className = 'security-question-text';
        text.textContent = q.question;

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'form-input security-answer-input';
        input.dataset.sqId = q.sq_id;
        input.placeholder = 'Your answer';

        item.appendChild(text);
        item.appendChild(input);
        container.appendChild(item);
      });
    }
  } catch (error) {
    console.error('Failed to load security questions:', error);
  }
}

/**
 * Handle security question answer update
 */
async function handleSecurityUpdate(e) {
  e.preventDefault();

  const inputs = document.querySelectorAll('.security-answer-input');
  const answers = [];

  for (const input of inputs) {
    if (!input.value.trim()) {
      showToast('Please answer all security questions', 'error');
      return;
    }
    answers.push({
      sq_id: parseInt(input.dataset.sqId, 10),
      answer: input.value.trim()
    });
  }

  if (answers.length === 0) {
    showToast('No security questions to update', 'error');
    return;
  }

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.SECURITY_QUESTIONS}`,
      {
        method: 'PUT',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ answers: answers })
      }
    );

    const data = await response.json();

    if (data.success) {
      showToast('Security answers updated', 'success');
    } else {
      showToast(data.error || 'Failed to update answers', 'error');
    }
  } catch (error) {
    showToast('Failed to update security answers', 'error');
  }
}

/**
 * Load login history
 */
async function loadLoginHistory() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.LOGIN_HISTORY}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
      }
    );

    const data = await response.json();

    if (data.success && data.history) {
      const container = document.getElementById('login-history-container');
      container.innerHTML = '';

      data.history.slice(0, 10).forEach(entry => {
        const success = entry.success === true || entry.success === 1 || entry.success === '1';
        const item = document.createElement('div');
        item.className = 'login-history-item';
        item.innerHTML = `
          <span>${new Date(entry.login_time).toLocaleString()}</span>
          <span class="${success ? 'login-success' : 'login-failure'}">
            ${success ? '✓ Success' : '✗ Failed'}
          </span>
        `;
        container.appendChild(item);
      });
    }
  } catch (error) {
    console.error('Failed to load login history:', error);
  }
}

// ==================== Master Key ====================

let masterKeyVisible = false;

/**
 * Return the unlocked master key. If the browser session no longer holds it,
 * ask for the master password and re-verify it with the server before using
 * the returned hash to decrypt the local vault envelope.
 */
async function ensureUnlockedMasterKey() {
  let masterKey = await SecureStorage.getMasterKey();

  const session = await SecureStorage.getSession();
  const expired = await SecureStorage.isSessionExpired();

  if (masterKey && session && !expired) return masterKey;

  if (!session || expired) {
    if (session) {
      await SecureStorage.clearSession();
    }
    window.location.href = '../panels/login.html';
    return null;
  }

  const password = prompt('Enter your master password to unlock the vault key:');
  if (!password) return null;

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.VERIFY_PASSWORD}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: session.username, password })
      }
    );

    const data = await response.json();
    const passwordHash = data.password_hash || data.passwordHash || null;

    if (!data.success || !passwordHash) {
      showToast('Master password verification failed', 'error');
      return null;
    }

    masterKey = await SecureStorage.unlockLocalVault(session.userId, passwordHash);
    if (!masterKey) {
      showToast('No local vault key exists on this device. Restore it from your backup.', 'error');
    }
    return masterKey;
  } catch (error) {
    console.error('Master key unlock failed:', error);
    showToast('Could not unlock the local vault key', 'error');
    return null;
  }
}

/**
 * Toggle master key visibility
 */
async function toggleMasterKeyVisibility() {
  const keyDisplay = document.getElementById('master-key-value');
  const btn = document.getElementById('show-master-key');

  if (!masterKeyVisible) {
    const masterKey = await ensureUnlockedMasterKey();
    if (!masterKey) return;

    keyDisplay.textContent = masterKey;
    btn.textContent = 'Hide Key';
    masterKeyVisible = true;
  } else {
    keyDisplay.textContent = '••••••••••••••••';
    btn.textContent = 'Show Key';
    masterKeyVisible = false;
  }
}

/**
 * Copy master key to clipboard
 */
async function copyMasterKey() {
  const masterKey = await ensureUnlockedMasterKey();
  if (masterKey) {
    await navigator.clipboard.writeText(masterKey);
    showToast('Master key copied to clipboard', 'success');
  }
}

/**
 * Export master key to file
 */
async function exportMasterKey() {
  const masterKey = await ensureUnlockedMasterKey();
  if (masterKey) {
    const blob = new Blob([masterKey], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `securevault-master-key-${new Date().toISOString().split('T')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Master key exported', 'success');
  }
}

// ==================== Preferences ====================

/**
 * Load saved preferences
 */
async function loadPreferences() {
  const prefs = await SecureStorage.getUserPrefs();

  if (prefs.sessionTimeout) {
    document.getElementById('session-timeout').value = prefs.sessionTimeout;
  }
  if (prefs.passwordLength) {
    document.getElementById('default-password-length').value = prefs.passwordLength;
  }
  if (prefs.useUppercase !== undefined) {
    document.getElementById('use-uppercase').checked = prefs.useUppercase;
  }
  if (prefs.useNumbers !== undefined) {
    document.getElementById('use-numbers').checked = prefs.useNumbers;
  }
  if (prefs.useSymbols !== undefined) {
    document.getElementById('use-symbols').checked = prefs.useSymbols;
  }
}

/**
 * Save user preferences
 */
async function savePreferences() {
  const prefs = {
    sessionTimeout: parseInt(document.getElementById('session-timeout').value),
    passwordLength: parseInt(document.getElementById('default-password-length').value),
    useUppercase: document.getElementById('use-uppercase').checked,
    useNumbers: document.getElementById('use-numbers').checked,
    useSymbols: document.getElementById('use-symbols').checked
  };

  await SecureStorage.setUserPrefs(prefs);
  showToast('Preferences saved', 'success');
}

// ==================== Data Management ====================

/**
 * Export all credentials
 */
async function exportCredentials() {
  try {
    const masterKey = await ensureUnlockedMasterKey();
    if (!masterKey) {
      showToast('Export failed', 'error');
      return;
    }

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.EXPORT}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
      }
    );

    const data = await response.json();
    const credentials = data.success && data.exportData
      ? (data.exportData.credentials || [])
      : (data.credentials || []);

    if (!data.success) {
      showToast('Export failed', 'error');
      return;
    }

    const rows = await Promise.all(credentials.map(async (cred) => {
      const questionsResponse = await fetch(
        `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.CREDENTIAL_QUESTIONS}`,
        {
          method: 'POST',
          headers: await SecureStorage.authHeaders(),
          body: JSON.stringify({ credential_id: cred.credential_id })
        }
      ).catch(() => null);

      const questionsData = questionsResponse ? await questionsResponse.json().catch(() => ({})) : {};
      const questions = questionsData.success && questionsData.questions ? questionsData.questions : [];
      const questionRows = await Promise.all(questions.map(async (q) => ({
        security_question: q.question || '',
        security_answer: await decryptExportValue(q.answer_encrypted, masterKey)
      })));

      return {
        site_name: cred.site_name || '',
        url: cred.url || '',
        category: cred.category_name || '',
        username: cred.username || '',
        email: cred.email || '',
        password: await decryptExportValue(cred.encrypted_password, masterKey),
        notes: await decryptExportValue(cred.notes, masterKey),
        security_question: questionRows.map(q => q.security_question).join(' | '),
        security_answer: questionRows.map(q => q.security_answer).join(' | '),
        created_at: cred.created_at || '',
        updated_at: cred.updated_at || ''
      };
    }));

    const columns = ['site_name', 'url', 'category', 'username', 'email', 'password', 'notes', 'security_question', 'security_answer', 'created_at', 'updated_at'];
    const csv = [
      columns.join(','),
      ...rows.map(row => columns.map(col => csvEscape(row[col])).join(','))
    ].join('\\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `securevault-export-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Credentials exported successfully', 'success');
  } catch (error) {
    showToast('Export failed', 'error');
  }
}

async function decryptExportValue(value, masterKey) {
  if (!value) return '';
  try {
    if (typeof value === 'string' && CryptoUtils.parseEncryptedValue(value)) {
      return await CryptoUtils.decryptValue(value, masterKey);
    }
    if (typeof value === 'object') {
      return await CryptoUtils.decryptValue(JSON.stringify(value), masterKey);
    }
    return value;
  } catch {
    return '';
  }
}

function csvEscape(value) {
  const s = value == null ? '' : String(value);
  return /[",\\n\\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Import credentials from file
 */
async function importCredentials() {
  const fileInput = document.getElementById('import-file');
  const file = fileInput.files[0];

  if (!file) {
    showToast('Please select a file to import', 'error');
    return;
  }

  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const importData = Array.isArray(data)
      ? data
      : (data.credentials || data.exportData?.credentials || []);

    if (!Array.isArray(importData) || importData.length === 0) {
      showToast('No credentials found in import file', 'error');
      return;
    }

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.IMPORT}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ importData })
      }
    );

    const result = await response.json();

    if (result.success) {
      showToast(`Imported ${result.importedCount || 0} credentials`, 'success');
      fileInput.value = '';
    } else {
      showToast(result.error || 'Import failed', 'error');
    }
  } catch (error) {
    showToast('Failed to parse import file', 'error');
  }
}

/**
 * Clear all local data
 */
async function clearLocalData() {
  if (!confirm(
    'Remove this device\'s SecureVault vault?\n\n' +
    'This deletes the encrypted master key from this device and signs you out. ' +
    'Your cloud data is not deleted, but you will need your saved master key to access it again.'
  )) {
    return;
  }

  if (!confirm('This cannot be undone. Continue?')) {
    return;
  }

  await SecureStorage.clearAll();
  showToast('Local vault removed. Redirecting to login...', 'info');

  setTimeout(() => {
    window.location.href = '../panels/login.html';
  }, 2000);
}

// ==================== Toast Notifications ====================

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}
