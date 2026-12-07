/**
 * SecureVault - Content Script
 * Injected into web pages to detect login forms and provide autofill functionality
 */

(function () {
  'use strict';

  let autofillButton = null;
  let detectedCredentials = [];
  let currentTabUrl = '';

  // ==================== Initialization ====================

  // Wait for DOM to be ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  function init() {
    currentTabUrl = window.location.href;
    detectLoginForm();
    observeDOMChanges();
  }

  // ==================== Form Detection ====================

  /**
   * Detect login forms on the current page
   */
  function detectLoginForm() {
    const forms = document.querySelectorAll('form');
    let hasLoginForm = false;

    forms.forEach(form => {
      const inputs = form.querySelectorAll('input');
      let hasUsername = false;
      let hasPassword = false;

      inputs.forEach(input => {
        const type = input.type.toLowerCase();
        const name = (input.name || '').toLowerCase();
        const id = (input.id || '').toLowerCase();

        if (type === 'password' || name.includes('password') || id.includes('password')) {
          hasPassword = true;
        }
        if (
          type === 'text' || type === 'email' ||
          name.includes('user') || name.includes('email') || name.includes('login') ||
          id.includes('user') || id.includes('email') || id.includes('login')
        ) {
          hasUsername = true;
        }
      });

      if (hasUsername && hasPassword) {
        hasLoginForm = true;
        injectAutofillButton(form);
      }
    });

    if (hasLoginForm) {
      requestMatchingCredentials();
    }
  }

  /**
   * Inject autofill button near the form
   */
  function injectAutofillButton(form) {
    const existing = form.parentNode?.querySelector?.('.securevault-autofill-btn');
    if (existing) {
      autofillButton = existing;
      return;
    }

    autofillButton = document.createElement('button');
    autofillButton.type = 'button';
    autofillButton.className = 'securevault-autofill-btn';
    autofillButton.innerHTML = '<img src="' + chrome.runtime.getURL('icons/lockIcon.png') + '" alt="SecureVault" style="width:16px;height:16px;"> SecureVault';
    autofillButton.title = 'Click to autofill saved credentials';
    autofillButton.style.cssText = `
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      margin: 8px 0;
      background: #1a73e8;
      color: white;
      border: none;
      border-radius: 4px;
      cursor: pointer;
      font-size: 13px;
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      transition: background 0.2s;
    `;

    autofillButton.addEventListener('mouseenter', () => {
      autofillButton.style.background = '#1557b0';
    });
    autofillButton.addEventListener('mouseleave', () => {
      autofillButton.style.background = '#1a73e8';
    });

    autofillButton.addEventListener('click', handleAutofillClick);

    // Insert before the form
    form.parentNode.insertBefore(autofillButton, form);
  }

  // ==================== Message Handling ====================

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'AUTO_FILL') return false;

    (async () => {
      try {
        await autofillForm({
          username: message.username || '',
          password: message.password || '',
          email: message.email || ''
        });
        sendResponse({ success: true });
      } catch (error) {
        sendResponse({ success: false, error: error.message });
      }
    })();

    return true;
  });

  /**
   * Handle autofill button click
   */
  async function handleAutofillClick() {
    if (detectedCredentials.length === 0) {
      showToast('No saved credentials for this site', 'info');
      return;
    }

    if (detectedCredentials.length === 1) {
      // Auto-fill the first match
      await autofillForm(detectedCredentials[0]);
    } else {
      // Show credential picker
      showCredentialPicker();
    }
  }

  /**
   * Show a picker for multiple matching credentials
   */
  function showCredentialPicker() {
    const picker = document.createElement('div');
    picker.className = 'securevault-credential-picker';
    picker.style.cssText = `
      position: fixed;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: #1e1e2e;
      border: 1px solid #4a4a5c;
      border-radius: 8px;
      padding: 16px;
      z-index: 2147483647;
      min-width: 300px;
      max-height: 400px;
      overflow-y: auto;
      box-shadow: 0 4px 20px rgba(0,0,0,0.5);
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
    `;

    const title = document.createElement('h3');
    title.textContent = 'Select a Credential';
    title.style.cssText = 'color: #1a73e8; margin: 0 0 12px 0; font-size: 16px;';
    picker.appendChild(title);

    detectedCredentials.forEach((cred, index) => {
      const item = document.createElement('div');
      item.className = 'securevault-cred-item';
      item.textContent = `${cred.site_name || cred.siteName || 'Saved login'} — ${cred.username || cred.email || ''}`;
      item.style.cssText = `
        padding: 10px 12px;
        margin: 4px 0;
        background: #2d2d3f;
        border: 1px solid #4a4a5c;
        border-radius: 4px;
        color: #ffffff;
        cursor: pointer;
        font-size: 14px;
        transition: all 0.2s;
      `;
      item.addEventListener('mouseenter', () => {
        item.style.background = '#3a3a4c';
        item.style.borderColor = '#1a73e8';
      });
      item.addEventListener('mouseleave', () => {
        item.style.background = '#2d2d3f';
        item.style.borderColor = '#4a4a5c';
      });
      item.addEventListener('click', async () => {
        await autofillForm(cred);
        picker.remove();
        const overlay = document.querySelector('.securevault-overlay');
        if (overlay) overlay.remove();
      });
      picker.appendChild(item);
    });

    // Overlay
    const overlay = document.createElement('div');
    overlay.className = 'securevault-overlay';
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(0,0,0,0.5);
      z-index: 2147483646;
    `;
    overlay.addEventListener('click', () => {
      picker.remove();
      overlay.remove();
    });

    document.body.appendChild(overlay);
    document.body.appendChild(picker);
  }

  /**
   * Autofill a form with credential data
   */
  async function autofillForm(credential) {
    const form = autofillButton?.nextElementSibling?.tagName === 'FORM'
      ? autofillButton.nextElementSibling
      : document.querySelector('form');
    if (!form) return;

    const inputs = form.querySelectorAll('input');

    inputs.forEach(input => {
      const type = input.type.toLowerCase();
      const name = (input.name || '').toLowerCase();

      if (type === 'password' || name.includes('password')) {
        input.value = credential.password;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (
        type === 'text' || type === 'email' ||
        name.includes('user') || name.includes('email') || name.includes('login')
      ) {
        if (!input.value) {
          input.value = credential.username;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });

    showToast('Credentials autofilled!', 'success');
  }

  // ==================== Background Communication ====================

  /**
   * Request matching credentials from the background
   */
  function requestMatchingCredentials() {
    chrome.runtime.sendMessage(
      { type: 'AUTOFILL_REQUEST', url: currentTabUrl },
      (response) => {
        if (response && response.success && response.credentials) {
          detectedCredentials = response.credentials;
        }
      }
    );
  }

  // ==================== DOM Observation ====================

  /**
   * Observe DOM changes for dynamically loaded forms
   */
  function observeDOMChanges() {
    const observer = new MutationObserver((mutations) => {
      let shouldDetect = false;
      mutations.forEach(mutation => {
        if (mutation.target === autofillButton) return;
        const added = Array.from(mutation.addedNodes);
        const removed = Array.from(mutation.removedNodes);
        if (added.some(node => node === autofillButton) || removed.some(node => node === autofillButton)) return;
        if (added.length > 0) shouldDetect = true;
      });
      if (shouldDetect) {
        detectLoginForm();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // ==================== Toast Notifications ====================

  /**
   * Show a toast notification on the page
   */
  function showToast(message, type = 'info') {
    const existing = document.querySelector('.securevault-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.className = 'securevault-toast';

    const colors = {
      success: '#4caf50',
      error: '#f44336',
      info: '#2196f3'
    };

    toast.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: #1e1e2e;
      color: #ffffff;
      padding: 12px 20px;
      border-radius: 4px;
      border-left: 4px solid ${colors[type] || colors.info};
      z-index: 2147483647;
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      font-size: 14px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      animation: securevaultSlideIn 0.3s ease-out;
    `;
    toast.textContent = message;

    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }

})();
