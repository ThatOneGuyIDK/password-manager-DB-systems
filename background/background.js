/**
 * SecureVault - Background Service Worker
 * Handles side panel routing, session management, message passing, and alarms
 */

// Shared modules. The encrypted local vault and the session-only unlocked key
// live in these helpers.
importScripts('/utils/config.js', '/utils/crypto.js', '/utils/storage.js');

// ==================== Side Panel Routing ====================

chrome.sidePanel.setOptions({ enabled: true });

// On install, set up alarms and default state
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

// ==================== Side Panel Open Handler ====================

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Check auth state when side panel opens
chrome.sidePanel.setOptions({ enabled: true });

// ==================== Message Passing ====================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'CHECK_AUTH':
      handleCheckAuth(sendResponse);
      return true; // Keep message channel open for async response

    case 'LOGOUT':
      handleLogout(sender);
      sendResponse({ success: true });
      break;

    case 'OPEN_SIDE_PANEL':
      chrome.sidePanel.open({ windowId: sender.tab?.windowId });
      sendResponse({ success: true });
      break;

    case 'GET_CURRENT_TAB_URL':
      if (sender.tab) {
        sendResponse({ url: sender.tab.url });
      } else {
        sendResponse({ url: null });
      }
      break;

    case 'AUTOFILL_REQUEST':
      handleAutofillRequest(message, sender, sendResponse);
      return true;

    case 'REFRESH_PANEL':
      handleRefreshPanel(sender);
      sendResponse({ success: true });
      break;

    default:
      sendResponse({ success: false, error: 'Unknown message type' });
  }
});

/**
 * Handle auth check request
 */
async function handleCheckAuth(sendResponse) {
  try {
    const session = await SecureStorage.getSession();
    const expired = await SecureStorage.isSessionExpired();

    if (session && session.isLoggedIn && !expired) {
      const masterKey = await SecureStorage.getMasterKey();
      sendResponse({
        authenticated: Boolean(masterKey),
        session,
        shouldRedirect: masterKey ? 'credentials' : 'login'
      });
      return;
    }

    if (session) {
      // Expired/missing token: clear only the server session + unlocked key.
      await SecureStorage.clearSession();
    }

    sendResponse({
      authenticated: false,
      session: null,
      shouldRedirect: 'login'
    });
  } catch (error) {
    console.error('Auth check failed:', error);
    sendResponse({
      authenticated: false,
      session: null,
      shouldRedirect: 'login',
      error: error.message
    });
  }
}

/**
 * Handle logout request
 */
async function handleLogout(sender) {
  // Logout clears the token and the unlocked session key, never the encrypted
  // local vault record.
  await SecureStorage.clearSession();

  // Clear any alarms
  chrome.alarms.clearAll();

  // Redirect side panel to login
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.sidePanel.open({ windowId: tabs[0].windowId });
    }
  });
}

/**
 * Handle autofill request from content script
 */
async function handleAutofillRequest(message, sender, sendResponse) {
  try {
    const session = await SecureStorage.getSession();
    if (!session?.isLoggedIn || await SecureStorage.isSessionExpired()) {
      sendResponse({ success: false, error: 'Not authenticated' });
      return;
    }

    const masterKey = await SecureStorage.getMasterKey();
    if (!masterKey) {
      sendResponse({ success: false, error: 'Vault is locked' });
      return;
    }

    // Fetch matching credentials for the URL. The server resolves the user
    // from the bearer token.
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CREDENTIALS}`, {
      method: 'POST',
      headers: await SecureStorage.authHeaders(),
      body: JSON.stringify({ filter_url: message.url })
    });

    const result = await response.json();

    // Decrypt only in the extension context before handing values to the
    // content script.
    const credentials = await Promise.all(
      (result.credentials || []).map(async (cred) => {
        try {
          const password = await CryptoUtils.decryptValue(cred.encrypted_password, masterKey);
          return { ...cred, password };
        } catch (error) {
          return { ...cred, password: '' };
        }
      })
    );

    sendResponse({ success: true, credentials });
  } catch (error) {
    console.error('Autofill request failed:', error);
    sendResponse({ success: false, error: error.message });
  }
}

/**
 * Refresh the side panel
 */
function handleRefreshPanel(sender) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.sidePanel.open({ windowId: tabs[0].windowId });
    }
  });
}

// ==================== Session Timeout Alarm ====================

// Set up periodic alarm to check session
chrome.alarms.create('sessionCheck', { periodInMinutes: 5 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'sessionCheck') {
    checkSessionTimeout();
  }
});

/**
 * Check if session has timed out and redirect to login
 */
async function checkSessionTimeout() {
  const session = await SecureStorage.getSession();

  if (session && session.isLoggedIn && await SecureStorage.isSessionExpired()) {
    // Lock the vault: drop the token and the session-only unlocked key. The
    // encrypted local vault record stays on disk for the next login.
    await SecureStorage.clearSession();

    // Force any open extension page back to login.
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        if (tab.url && tab.url.includes('credentials.html')) {
          chrome.tabs.update(tab.id, { url: chrome.runtime.getURL('panels/login.html') });
        }
      });
    });
  }
}

// ==================== Context Menu ====================

const CONTEXT_MENU_ID = 'securevaultAddCredential';

function setupContextMenu() {
  // chrome.contextMenus is only present when the "contextMenus" permission is
  // granted. Guard so a missing API cannot break service-worker registration.
  if (!chrome.contextMenus) return;

  chrome.contextMenus.remove(CONTEXT_MENU_ID, () => {
    // Ignore "no such menu item" when the worker restarts.
    void chrome.runtime.lastError;

    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: 'Save password to SecureVault',
      contexts: ['page']
    }, () => {
      // Reading lastError prevents noisy unchecked-error warnings.
      void chrome.runtime.lastError;
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenu();
});

setupContextMenu();

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === CONTEXT_MENU_ID) {
      chrome.sidePanel.open({ windowId: tab.windowId });
    }
  });
}

// ==================== Service Worker Keep-Alive ====================

// Prevent service worker from going idle during active use
let keepAliveInterval;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'keepalive') {
    keepAliveInterval = setInterval(() => {}, 1000);
    port.onDisconnect.addListener(() => {
      clearInterval(keepAliveInterval);
    });
  }
});

console.log('SecureVault service worker initialized');
