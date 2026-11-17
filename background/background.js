/**
 * SecureVault - Background Service Worker
 * Handles side panel routing, session management, message passing, and alarms
 */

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
    const result = await chrome.storage.local.get([STORAGE_KEYS.SESSION, STORAGE_KEYS.MASTER_KEY]);
    const session = result[STORAGE_KEYS.SESSION];
    const masterKey = result[STORAGE_KEYS.MASTER_KEY];

    if (session && session.isLoggedIn && masterKey) {
      // Check if session has expired
      const elapsed = (Date.now() - session.loginTime) / (1000 * 60);
      const expired = elapsed > API_CONFIG.SESSION_TIMEOUT_MINUTES;

      sendResponse({
        authenticated: !expired,
        session: expired ? null : session,
        shouldRedirect: expired ? 'login' : 'credentials'
      });
    } else {
      sendResponse({
        authenticated: false,
        session: null,
        shouldRedirect: 'login'
      });
    }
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
  await chrome.storage.local.remove([STORAGE_KEYS.SESSION, STORAGE_KEYS.MASTER_KEY]);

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
    const session = await chrome.storage.local.get(STORAGE_KEYS.SESSION);
    if (!session[STORAGE_KEYS.SESSION]?.isLoggedIn) {
      sendResponse({ success: false, error: 'Not authenticated' });
      return;
    }

    // Fetch matching credentials for the URL
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CREDENTIALS}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: session[STORAGE_KEYS.SESSION].userId,
        filter_url: message.url
      })
    });

    const result = await response.json();
    sendResponse({ success: true, credentials: result.credentials || [] });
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
  const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION);
  const session = result[STORAGE_KEYS.SESSION];

  if (session && session.isLoggedIn) {
    const elapsed = (Date.now() - session.loginTime) / (1000 * 60);
    if (elapsed > API_CONFIG.SESSION_TIMEOUT_MINUTES) {
      await chrome.storage.local.remove([STORAGE_KEYS.SESSION, STORAGE_KEYS.MASTER_KEY]);
      // Force redirect by updating any open side panels
      chrome.tabs.query({}), (tabs) => {
        tabs.forEach(tab => {
          if (tab.url && tab.url.includes('credentials.html')) {
            chrome.tabs.update(tab.id, { url: chrome.runtime.getURL('panels/login.html') });
          }
        });
      });
    }
  }
}

// ==================== Context Menu ====================

chrome.contextMenus.onRemoved.addListener(() => {
  chrome.contextMenus.create({
    id: 'securevaultAddCredential',
    title: 'Save password to SecureVault',
    contexts: ['page']
  });
});

chrome.contextMenus.create({
  id: 'securevaultAddCredential',
  title: 'Save password to SecureVault',
  contexts: ['page']
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'securevaultAddCredential') {
    chrome.sidePanel.open({ windowId: tab.windowId });
  }
});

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
