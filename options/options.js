/**
 * SecureVault - Options / Settings Page Logic
 * Handles account settings, security, preferences, and data management
 */

document.addEventListener('DOMContentLoaded', () => {
  checkAuthStatus();
  setupTabNavigation();
  setupEventListeners();
  loadAccountInfo();
  loadSecurityQuestions();
  loadLoginHistory();
  loadPreferences();
});

/**
 * Check if user is authenticated
 */
async function checkAuthStatus() {
  const isLoggedIn = await SecureStorage.isLoggedIn();
  if (!isLoggedIn) {
    window.location.href = '../panels/login.html';
  }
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
  // Back button
  document.getElementById('back-to-panel').addEventListener('click', () => {
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    window.close();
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
      `${API_CONFIG.BASE_URL}/account/info`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: session.userId })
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

  const session = await SecureStorage.getSession();

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.UPDATE_ACCOUNT}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.userId,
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

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.UPDATE_ACCOUNT}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.userId,
          current_password: currentPassword,
          new_password: newPassword
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      showToast('Password updated successfully', 'success');
      document.getElementById('change-password-form').reset();
    } else {
      showToast(data.error || 'Failed to update password', 'error');
    }
  } catch (error) {
    showToast('Failed to update password', 'error');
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

  strengthFill.style.width = `${strength}%`;
  strengthFill.style.backgroundColor = info.color;
  strengthText.textContent = info.label;
  strengthText.style.color = info.color;
}

// ==================== Security Tab ====================

/**
 * Load security questions for the user
 */
async function loadSecurityQuestions() {
  try {
    const session = await SecureStorage.getSession();

    const response = await fetch(
      `${API_CONFIG.BASE_URL}/account/security-questions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: session.userId })
      }
    );

    const data = await response.json();

    if (data.success && data.questions) {
      const container = document.getElementById('security-questions-container');
      container.innerHTML = '';

      data.questions.forEach((q, index) => {
        const item = document.createElement('div');
        item.className = 'security-question-item';
        item.innerHTML = `
          <div class="security-question-text">${q.question}</div>
          <input type="text" class="form-input security-answer-input" 
                 data-sq-id="${q.sq_id}" placeholder="Your answer">
        `;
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

  const session = await SecureStorage.getSession();
  const inputs = document.querySelectorAll('.security-answer-input');
  const answers = [];

  inputs.forEach(input => {
    answers.push({
      sq_id: parseInt(input.dataset.sqId),
      answer: input.value
    });
  });

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}/account/security-questions`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.userId,
          answers: answers
        })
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
    const session = await SecureStorage.getSession();

    const response = await fetch(
      `${API_CONFIG.BASE_URL}/account/login-history`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: session.userId })
      }
    );

    const data = await response.json();

    if (data.success && data.history) {
      const container = document.getElementById('login-history-container');
      container.innerHTML = '';

      data.history.slice(0, 10).forEach(entry => {
        const item = document.createElement('div');
        item.className = 'login-history-item';
        item.innerHTML = `
          <span>${new Date(entry.login_time).toLocaleString()}</span>
          <span class="${entry.success ? 'login-success' : 'login-failure'}">
            ${entry.success ? '✓ Success' : '✗ Failed'}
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
 * Toggle master key visibility
 */
async function toggleMasterKeyVisibility() {
  const keyDisplay = document.getElementById('master-key-value');
  const btn = document.getElementById('show-master-key');

  if (!masterKeyVisible) {
    const masterKey = await SecureStorage.getMasterKey();
    keyDisplay.textContent = masterKey || 'No key stored';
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
  const masterKey = await SecureStorage.getMasterKey();
  if (masterKey) {
    await navigator.clipboard.writeText(masterKey);
    showToast('Master key copied to clipboard', 'success');
  }
}

/**
 * Export master key to file
 */
async function exportMasterKey() {
  const masterKey = await SecureStorage.getMasterKey();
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
    const session = await SecureStorage.getSession();

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.EXPORT}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: session.userId })
      }
    );

    const data = await response.json();

    if (data.success && data.exportData) {
      const blob = new Blob([JSON.stringify(data.exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `securevault-export-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Credentials exported successfully', 'success');
    } else {
      showToast('Export failed', 'error');
    }
  } catch (error) {
    showToast('Export failed', 'error');
  }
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

    const session = await SecureStorage.getSession();

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.ADD_CREDENTIAL}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: session.userId,
          importData: data
        })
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
  if (!confirm('Are you sure you want to clear all local data? You will need to log in again.')) {
    return;
  }

  if (!confirm('This will remove your master key and session data. Continue?')) {
    return;
  }

  await SecureStorage.clearAll();
  showToast('Local data cleared. Redirecting to login...', 'info');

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
