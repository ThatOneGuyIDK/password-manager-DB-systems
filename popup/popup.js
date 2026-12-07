/**
 * SecureVault - Popup Logic
 * Quick access popup for recent credentials and search
 */

document.addEventListener('DOMContentLoaded', () => {
  applySavedTheme();
  checkAuthAndRender();
  setupEventListeners();
});

/**
 * Apply the saved light/dark preference to the quick-access popup.
 */
async function applySavedTheme() {
  const saved = await SecureStorage.getTheme();
  if (saved === 'light' || saved === 'dark') {
    document.documentElement.setAttribute('data-theme', saved);
  }
}

/**
 * Check auth state and render appropriate UI
 */
async function checkAuthAndRender() {
  const isLoggedIn = await SecureStorage.isLoggedIn();
  const expired = await SecureStorage.isSessionExpired();
  const masterKey = isLoggedIn ? await SecureStorage.getMasterKey() : null;

  if (isLoggedIn && !expired && masterKey) {
    document.getElementById('popup-not-auth').classList.add('hidden');
    document.getElementById('popup-authenticated').classList.remove('hidden');
    loadRecentCredentials();
  } else {
    if (isLoggedIn) {
      await SecureStorage.clearSession();
    }
    document.getElementById('popup-authenticated').classList.add('hidden');
    document.getElementById('popup-not-auth').classList.remove('hidden');
  }
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  // Open full side panel
  document.getElementById('popup-open-panel').addEventListener('click', () => {
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    window.close();
  });

  // Go to login
  document.getElementById('popup-go-login').addEventListener('click', () => {
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    window.close();
  });

  // Add credential
  document.getElementById('popup-add-credential').addEventListener('click', () => {
    chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
    window.close();
  });

  // Export
  document.getElementById('popup-export').addEventListener('click', handleExport);

  // Settings opens in the same side-panel surface, not a separate page.
  document.getElementById('popup-settings').addEventListener('click', openSettingsSidebar);

  // Logout
  document.getElementById('popup-logout').addEventListener('click', handleLogout);

  // Quick search
  let searchTimeout;
  document.getElementById('popup-search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    const query = e.target.value.trim();

    if (query.length === 0) {
      document.getElementById('popup-search-results').classList.add('hidden');
      document.getElementById('popup-authenticated').classList.remove('hidden');
      return;
    }

    searchTimeout = setTimeout(() => {
      performSearch(query);
    }, 300);
  });
}

/**
 * Open Settings inside the Chrome side panel.
 */
async function openSettingsSidebar() {
  await chrome.sidePanel.setOptions({
    path: 'options/options.html',
    enabled: true
  });
  await chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
  window.close();
}

/**
 * Load recent credentials
 */
async function loadRecentCredentials() {
  const container = document.getElementById('popup-recent-list');

  try {
    const masterKey = await SecureStorage.getMasterKey();

    if (!masterKey) {
      container.innerHTML = '<p class="no-results">Session incomplete. Please log in again.</p>';
      return;
    }

    // Fetch credentials from Java backend
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CREDENTIALS}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ limit: 5 })
      }
    );

    const data = await response.json();

    if (!data.success || !data.credentials || data.credentials.length === 0) {
      container.innerHTML = '<p class="no-results">No saved credentials yet</p>';
      return;
    }

    // Decrypt and render
    const items = await Promise.all(
      data.credentials.map(async (cred) => {
        try {
          const decryptedPassword = await CryptoUtils.decryptValue(cred.encrypted_password, masterKey);
          return { ...cred, decryptedPassword };
        } catch (error) {
          return { ...cred, decryptedPassword: '' };
        }
      })
    );

    container.innerHTML = '';
    items.forEach((cred) => {
      const item = createRecentItem(cred);
      container.appendChild(item);
    });
  } catch (error) {
    console.error('Failed to load recent credentials:', error);
    container.innerHTML = '<p class="no-results">Failed to load credentials</p>';
  }
}

/**
 * Create a recent credential item element
 */
function createRecentItem(cred) {
  const item = document.createElement('div');
  item.className = 'recent-item';

  const icon = document.createElement('div');
  icon.className = 'recent-item-icon';
  icon.innerHTML = getSiteIcon(cred.site_name);

  const info = document.createElement('div');
  info.className = 'recent-item-info';

  const site = document.createElement('div');
  site.className = 'recent-item-site';
  site.textContent = cred.site_name;

  const username = document.createElement('div');
  username.className = 'recent-item-username';
  username.textContent = cred.username;

  info.appendChild(site);
  info.appendChild(username);
  item.appendChild(icon);
  item.appendChild(info);

  // Click to copy password
  item.addEventListener('click', async () => {
    if (!cred.decryptedPassword) {
      showToast('Could not decrypt this password', 'error');
      return;
    }
    await navigator.clipboard.writeText(cred.decryptedPassword);
    showToast('Password copied to clipboard', 'success');
  });

  return item;
}

/**
 * Get a standard SVG icon for a site
 */
function getSiteIcon(siteName) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
}

/**
 * Perform a quick search
 */
async function performSearch(query) {
  const resultsSection = document.getElementById('popup-search-results');
  const resultsList = document.getElementById('popup-results-list');
  const authSection = document.getElementById('popup-authenticated');

  try {
    const masterKey = await SecureStorage.getMasterKey();
    if (!masterKey) {
      resultsList.innerHTML = '<p class="no-results">Please log in again to unlock your vault.</p>';
      authSection.classList.add('hidden');
      resultsSection.classList.remove('hidden');
      return;
    }

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CREDENTIALS}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ search: query })
      }
    );

    const data = await response.json();

    if (!data.success || !data.credentials || data.credentials.length === 0) {
      resultsList.innerHTML = '<p class="no-results">No matching credentials found</p>';
      authSection.classList.add('hidden');
      resultsSection.classList.remove('hidden');
      return;
    }

    // Decrypt and render
    const items = await Promise.all(
      data.credentials.map(async (cred) => {
        try {
          const decryptedPassword = await CryptoUtils.decryptValue(cred.encrypted_password, masterKey);
          return { ...cred, decryptedPassword };
        } catch (error) {
          return { ...cred, decryptedPassword: '' };
        }
      })
    );

    resultsList.innerHTML = '';
    items.forEach((cred) => {
      const item = createRecentItem(cred);
      resultsList.appendChild(item);
    });

    authSection.classList.add('hidden');
    resultsSection.classList.remove('hidden');
  } catch (error) {
    console.error('Search failed:', error);
    resultsList.innerHTML = '<p class="no-results">Search failed</p>';
  }
}

/**
 * Handle export
 */
async function handleExport() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.EXPORT}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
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
      showToast('Export downloaded', 'success');
    }
  } catch (error) {
    console.error('Export failed:', error);
    showToast('Export failed', 'error');
  }
}

/**
 * Handle logout
 */
async function handleLogout() {
  await SecureStorage.clearSession();
  chrome.runtime.sendMessage({ type: 'LOGOUT' });
  window.close();
}

/**
 * Show toast notification in popup
 */
function showToast(message, type = 'info') {
  // For popup, use a simple alert-style notification
  const toast = document.createElement('div');
  toast.style.cssText = `
    position: fixed;
    bottom: 40px;
    left: 10px;
    right: 10px;
    background: ${type === 'success' ? '#4caf50' : type === 'error' ? '#f44336' : '#2196f3'};
    color: white;
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    text-align: center;
    z-index: 9999;
  `;
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 2000);
}
