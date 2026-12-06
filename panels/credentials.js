/**
 * SecureVault - Credentials Panel Logic
 * Main credentials management: list, search, add, edit, delete, password history
 */

// ==================== State ====================

let allCredentials = [];
let allSites = [];
let currentCredential = null;
let currentCredentialQuestions = [];
let currentTab = 'all';
let currentCategoryFilter = '';
let masterKey = null;
let passwordVisible = false;
let currentTheme = 'dark';

// ==================== Initialization ====================

document.addEventListener('DOMContentLoaded', () => {
  checkAuthStatus();
  setupEventListeners();
  loadTheme();
  startSessionExpiryWatcher();
  watchSessionRemoval();
});

/**
 * Check if user is authenticated
 */
async function checkAuthStatus() {
  const isLoggedIn = await SecureStorage.isLoggedIn();
  const isExpired = await SecureStorage.isSessionExpired();

  if (!isLoggedIn || isExpired) {
    await SecureStorage.clearSession();
    window.location.href = 'login.html';
    return;
  }

  await initializePanel();
}

/**
 * Force a fresh login when the server token expires, even if the side panel
 * stays open. Also drops the in-memory unlocked key.
 */
function startSessionExpiryWatcher() {
  if (window.__securevaultExpiryWatcher) return;

  window.__securevaultExpiryWatcher = setInterval(async () => {
    if (await SecureStorage.isSessionExpired()) {
      masterKey = null;
      await SecureStorage.clearSession();
      window.location.href = 'login.html';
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
      masterKey = null;
      window.location.href = 'login.html';
    }
  });
}

/**
 * Initialize the credentials panel
 */
async function initializePanel() {
  masterKey = await SecureStorage.getMasterKey();
  if (!masterKey) {
    // Keep the encrypted local vault, but require a fresh login to unlock it.
    await SecureStorage.clearSession();
    window.location.href = 'login.html';
    return;
  }

  await loadCategories();
  await loadSites();
  await loadCredentials();
}

// ==================== Event Listeners ====================

function setupEventListeners() {
  // Tab navigation (nav-tab class)
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Search
  let searchTimeout;
  document.getElementById('search-input').addEventListener('input', (e) => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => filterCredentials(e.target.value), 300);
  });

  // Category filter chips
  document.getElementById('category-filters').addEventListener('click', (e) => {
    if (e.target.classList.contains('filter-chip')) {
      document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
      e.target.classList.add('active');
      currentCategoryFilter = e.target.dataset.category;
      renderCredentialList();
    }
  });

  // Theme toggle
  document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
  document.getElementById('settings-btn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Refresh and logout
  document.getElementById('refresh-btn').addEventListener('click', handleRefresh);
  document.getElementById('logout-btn').addEventListener('click', handleLogout);

  // Credential form (Add tab)
  document.getElementById('credential-form').addEventListener('submit', handleAddCredential);
  document.getElementById('cancel-add-btn').addEventListener('click', () => switchTab('all'));

  // Password generator
  document.getElementById('generate-password-btn').addEventListener('click', handleGeneratePassword);
  document.getElementById('password-input').addEventListener('input', updatePasswordStrength);

  // Modal close
  document.getElementById('close-modal').addEventListener('click', closeModal);

  // Modal actions
  document.getElementById('toggle-modal-password').addEventListener('click', togglePasswordVisibility);
  document.getElementById('edit-credential-btn').addEventListener('click', handleEditCredential);
  document.getElementById('edit-credential-form').addEventListener('submit', saveEditCredential);
  document.getElementById('cancel-edit-btn').addEventListener('click', closeEditModal);
  document.getElementById('close-edit-modal').addEventListener('click', closeEditModal);
  document.getElementById('edit-credential-modal').addEventListener('click', (e) => {
    if (e.target.id === 'edit-credential-modal') closeEditModal();
  });
  document.getElementById('delete-credential-btn').addEventListener('click', handleDeleteCredential);
  document.getElementById('fill-credential-btn').addEventListener('click', handleAutoFill);

  // Copy buttons in modal
  document.querySelectorAll('.copy-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      copyToClipboard(targetId);
    });
  });

  // Close modal on overlay click
  document.getElementById('credential-modal').addEventListener('click', (e) => {
    if (e.target.id === 'credential-modal') closeModal();
  });

  // Website selector → prefill the URL / reveal the new-site name field
  document.getElementById('site-select').addEventListener('change', handleSiteSelectionChange);

  // Add new site button → switch the form into "new site" mode
  document.getElementById('add-new-site-btn').addEventListener('click', () => {
    document.getElementById('site-select').value = '__new__';
    handleSiteSelectionChange();
    document.getElementById('new-site-name-input').focus();
  });

  // Credential security question — check an answer in the detail modal
  document.getElementById('check-security-answer-btn').addEventListener('click', checkSecurityAnswer);

  // Empty state add button
  const emptyAddBtn = document.getElementById('add-credential-btn-empty');
  if (emptyAddBtn) {
    emptyAddBtn.addEventListener('click', () => switchTab('add'));
  }
}

// ==================== Tab Navigation ====================

function switchTab(tab) {
  currentTab = tab;

  document.querySelectorAll('.nav-tab').forEach(btn => btn.classList.remove('active'));
  document.querySelector(`.nav-tab[data-tab="${tab}"]`).classList.add('active');

  const searchSection = document.getElementById('search-filter-section');
  const credentialList = document.getElementById('credential-list');
  const addForm = document.getElementById('add-credential-form');

  // Hide all sections
  searchSection.classList.add('hidden');
  credentialList.classList.add('hidden');
  addForm.classList.add('hidden');

  if (tab === 'add') {
    addForm.classList.remove('hidden');
  } else {
    searchSection.classList.remove('hidden');
    credentialList.classList.remove('hidden');
    renderCredentialList();
  }
}

// ==================== Credential Loading ====================

async function loadCredentials() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CREDENTIALS}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({})
      }
    );

    const data = await response.json();

    if (data.success && data.credentials) {
      allCredentials = await Promise.all(
        data.credentials.map(async (cred) => {
          let decryptedPassword = '••••••••';
          let decryptedNotes = '';

          try {
            decryptedPassword = await CryptoUtils.decryptValue(cred.encrypted_password, masterKey);
          } catch {
            // Keep the masked value instead of blocking the whole list.
          }

          try {
            decryptedNotes = await decryptNotes(cred.notes, masterKey);
          } catch {
            decryptedNotes = '';
          }

          return { ...cred, decryptedPassword, decryptedNotes };
        })
      );

      document.getElementById('loading-state').classList.add('hidden');
      renderCredentialList();
    } else {
      showToast(data.error || 'Failed to load credentials', 'error');
    }
  } catch (error) {
    console.error('Failed to load credentials:', error);
    showToast('Failed to connect to server', 'error');
  }
}

/**
 * Decrypt a notes field. Supports the encrypted JSON envelope and falls back
 * to raw text for legacy rows that were stored before notes were encrypted.
 */
async function decryptNotes(value, key) {
  if (!value) return '';

  const envelope = CryptoUtils.parseEncryptedValue(value);
  if (envelope) {
    return CryptoUtils.decrypt(envelope, key);
  }

  // Not an encrypted envelope: legacy plaintext note.
  return typeof value === 'string' ? value : '';
}

async function loadCategories() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_CATEGORIES}`,
      {
        method: 'GET',
        headers: await SecureStorage.authHeaders()
      }
    );

    const data = await response.json();

    if (data.success && data.categories) {
      const container = document.getElementById('category-filters');
      // Keep the "All" chip
      data.categories.forEach(cat => {
        const chip = document.createElement('button');
        chip.className = 'filter-chip';
        chip.dataset.category = cat.category_name;
        chip.textContent = cat.category_name;
        container.appendChild(chip);
      });

      // Also populate the select in the add form
      const select = document.getElementById('category-select');
      data.categories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.category_name;
        option.textContent = cat.category_name;
        select.appendChild(option);
      });
    }
  } catch (error) {
    console.error('Failed to load categories:', error);
  }
}

async function loadSites() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.GET_SITES}`,
      {
        method: 'GET',
        headers: await SecureStorage.authHeaders()
      }
    );

    const data = await response.json();

    if (data.success && data.sites) {
      allSites = data.sites;
      const select = document.getElementById('site-select');
      const newSiteOption = select.querySelector('option[value="__new__"]');

      // Drop previously loaded site options (keep the two placeholders)
      Array.from(select.querySelectorAll('option[data-site]')).forEach(o => o.remove());

      data.sites.forEach(site => {
        const option = document.createElement('option');
        option.value = site.site_name;
        option.textContent = site.site_name;
        option.dataset.site = '1';
        option.dataset.url = site.url || '';
        if (newSiteOption) {
          select.insertBefore(option, newSiteOption);
        } else {
          select.appendChild(option);
        }
      });
    }
  } catch (error) {
    console.error('Failed to load sites:', error);
  }
}

/**
 * Toggle the "new site" fields and prefill the URL for an existing site
 */
function handleSiteSelectionChange() {
  const select = document.getElementById('site-select');
  const nameGroup = document.getElementById('new-site-name-group');
  const nameInput = document.getElementById('new-site-name-input');
  const urlInput = document.getElementById('site-url-input');
  const categorySelect = document.getElementById('category-select');
  const isNew = select.value === '__new__';

  nameGroup.classList.toggle('hidden', !isNew);

  if (isNew) {
    nameInput.value = '';
    urlInput.value = '';
    urlInput.required = true;
    nameInput.focus();
    return;
  }

  urlInput.required = false;
  const site = allSites.find(
    s => String(s.site_name).toLowerCase() === String(select.value).toLowerCase()
  );
  urlInput.value = site ? (site.url || '') : '';

  // Keep the credential type in sync with the site's category (table-driven)
  if (site && site.category_name) {
    categorySelect.value = site.category_name;
  }
}

// ==================== Credential Rendering ====================

function renderCredentialList() {
  const container = document.getElementById('credential-list');
  let filtered = [...allCredentials];

  // Filter by tab
  if (currentTab === 'favorites') {
    filtered = filtered.filter(c => c.is_favorite);
  } else if (currentTab === 'recent') {
    filtered.sort((a, b) => new Date(b.last_accessed) - new Date(a.last_accessed));
    filtered = filtered.slice(0, 10);
  }

  // Filter by category
  if (currentCategoryFilter) {
    filtered = filtered.filter(c => c.category_name === currentCategoryFilter);
  }

  // Filter by search
  const searchTerm = (document.getElementById('search-input')?.value || '').toLowerCase();
  if (searchTerm) {
    filtered = filtered.filter(c =>
      (c.site_name || '').toLowerCase().includes(searchTerm) ||
      (c.username || '').toLowerCase().includes(searchTerm) ||
      (c.category_name || '').toLowerCase().includes(searchTerm)
    );
  }

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🔑</div>
        <p class="empty-state-text">No credentials found</p>
        <button class="btn btn-primary mt-2" id="add-first-credential-btn" type="button">Add your first credential</button>
      </div>
    `;
    document.getElementById('add-first-credential-btn').addEventListener('click', () => switchTab('add'));
    return;
  }

  container.innerHTML = '';
  filtered.forEach(cred => {
    container.appendChild(createCredentialCard(cred));
  });
}

function filterCredentials(searchTerm) {
  renderCredentialList();
}

function createCredentialCard(cred) {
  const card = document.createElement('div');
  card.className = 'credential-card';
  card.dataset.credId = cred.credential_id;

  const icon = document.createElement('div');
  icon.className = 'credential-card-icon';
  icon.textContent = getSiteIcon(cred.site_name);

  const info = document.createElement('div');
  info.className = 'credential-card-info';

  const site = document.createElement('div');
  site.className = 'credential-card-site';
  site.textContent = cred.site_name;

  const username = document.createElement('div');
  username.className = 'credential-card-username';
  username.textContent = cred.username;

  info.appendChild(site);
  info.appendChild(username);

  if (cred.category_name) {
    const category = document.createElement('div');
    category.className = 'credential-card-category';
    category.textContent = cred.category_name;
    info.appendChild(category);
  }

  const favoriteBtn = document.createElement('button');
  favoriteBtn.className = `credential-card-favorite ${cred.is_favorite ? 'active' : ''}`;
  favoriteBtn.textContent = cred.is_favorite ? '★' : '☆';
  favoriteBtn.title = cred.is_favorite ? 'Remove from favorites' : 'Add to favorites';
  favoriteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    cred.is_favorite = await SecureStorage.toggleFavorite(cred.credential_id);
    favoriteBtn.textContent = cred.is_favorite ? '★' : '☆';
    favoriteBtn.classList.toggle('active', cred.is_favorite);
  });

  card.appendChild(icon);
  card.appendChild(info);
  card.appendChild(favoriteBtn);

  card.addEventListener('click', () => showCredentialDetail(cred));

  return card;
}

function getSiteIcon(siteName) {
  const name = (siteName || '').toLowerCase();
  if (name.includes('gmail') || name.includes('mail')) return '📧';
  if (name.includes('google')) return '🔍';
  if (name.includes('github')) return '🐙';
  if (name.includes('twitter') || name.includes('x.com')) return '🐦';
  if (name.includes('facebook')) return '📘';
  if (name.includes('amazon')) return '📦';
  if (name.includes('netflix')) return '🎬';
  if (name.includes('spotify')) return '🎵';
  if (name.includes('youtube')) return '📺';
  if (name.includes('linkedin')) return '💼';
  if (name.includes('reddit')) return '👽';
  return '🌐';
}

// ==================== Credential Detail Modal ====================

async function showCredentialDetail(cred) {
  currentCredential = cred;
  currentCredentialQuestions = [];
  passwordVisible = false;

  document.getElementById('modal-site-name').textContent = cred.site_name;
  document.getElementById('modal-username').textContent = cred.username;
  document.getElementById('modal-password').textContent = '••••••••';
  document.getElementById('modal-password').dataset.password = cred.decryptedPassword;
  document.getElementById('modal-email').textContent = cred.email || 'N/A';
  document.getElementById('modal-url').textContent = cred.url || 'N/A';
  document.getElementById('modal-category').textContent = cred.category_name || 'None';
  document.getElementById('modal-notes').textContent = cred.decryptedNotes || 'No notes';
  document.getElementById('modal-updated').textContent = new Date(cred.updated_at || cred.created_at).toLocaleString();

  // Credential security question (separate from the master question)
  document.getElementById('modal-security-question').textContent = 'Loading…';
  document.getElementById('modal-security-check-row').classList.add('hidden');
  document.getElementById('modal-security-check-result').textContent = '';
  document.getElementById('modal-security-answer-input').value = '';

  document.getElementById('toggle-modal-password').textContent = '👁️';

  document.getElementById('credential-modal').classList.remove('hidden');

  await loadCredentialSecurityQuestions(cred);
}

/**
 * Pull the credential's own security question(s) and show them in the modal
 * (query #10 — credentialsecurityquestion ⋈ securityquestion)
 */
async function loadCredentialSecurityQuestions(cred) {
  const questionEl = document.getElementById('modal-security-question');
  const checkRow = document.getElementById('modal-security-check-row');

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.CREDENTIAL_QUESTIONS}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({ credential_id: cred.credential_id })
      }
    );

    const data = await response.json();

    if (data.success && data.questions && data.questions.length > 0) {
      currentCredentialQuestions = data.questions;
      questionEl.textContent = data.questions.map(q => q.question).join(' / ');
      checkRow.classList.remove('hidden');
    } else {
      questionEl.textContent = 'None';
      checkRow.classList.add('hidden');
    }
  } catch (error) {
    console.error('Failed to load credential security questions:', error);
    questionEl.textContent = 'Unavailable';
    checkRow.classList.add('hidden');
  }
}

/**
 * Check a typed answer against the credential's encrypted security answer(s)
 */
async function checkSecurityAnswer() {
  const input = document.getElementById('modal-security-answer-input');
  const resultEl = document.getElementById('modal-security-check-result');
  const answer = input.value.trim();

  if (!answer) {
    showToast('Enter an answer to check', 'error');
    return;
  }
  if (!currentCredentialQuestions.length) {
    showToast('No security question saved for this credential', 'error');
    return;
  }

  resultEl.textContent = 'Checking…';
  resultEl.className = 'text-muted';

  let matched = false;
  for (const question of currentCredentialQuestions) {
    try {
      const stored = await CryptoUtils.decryptValue(question.answer_encrypted, masterKey);
      if (String(stored).trim().toLowerCase() === answer.toLowerCase()) {
        matched = true;
        break;
      }
    } catch (error) {
      // answer not decryptable with this key — try the next one
    }
  }

  resultEl.textContent = matched ? '✅ Correct' : '❌ Not quite';
  resultEl.className = matched ? 'text-success' : 'text-error';
}

function closeModal() {
  document.getElementById('credential-modal').classList.add('hidden');
  currentCredential = null;
  currentCredentialQuestions = [];
  passwordVisible = false;
}

function togglePasswordVisibility() {
  const passwordEl = document.getElementById('modal-password');
  const btn = document.getElementById('toggle-modal-password');

  passwordVisible = !passwordVisible;

  if (passwordVisible) {
    passwordEl.textContent = passwordEl.dataset.password;
    btn.textContent = '🙈';
  } else {
    passwordEl.textContent = '••••••••';
    btn.textContent = '👁️';
  }
}

// ==================== Add Credential ====================

async function handleAddCredential(e) {
  e.preventDefault();

  const siteSelect = document.getElementById('site-select');
  const isNewSite = siteSelect.value === '__new__';
  const siteName = isNewSite
    ? document.getElementById('new-site-name-input').value.trim()
    : siteSelect.value;
  const siteUrl = document.getElementById('site-url-input').value.trim();
  const username = document.getElementById('username-input').value.trim();
  const email = document.getElementById('email-input').value.trim();
  const password = document.getElementById('password-input').value;
  const category = document.getElementById('category-select').value;
  const notes = document.getElementById('notes-input').value.trim();
  const securityQuestion = document.getElementById('cred-security-question').value.trim();
  const securityAnswer = document.getElementById('cred-security-answer').value.trim();

  if (!siteName || !username || !password || !category) {
    showToast('Please fill in all required fields', 'error');
    return;
  }

  if (isNewSite && !siteUrl) {
    showToast('Please enter the new site URL', 'error');
    return;
  }

  // The credential security question is optional — but if one half is filled
  // in, both halves are required (question + answer go together).
  if ((securityQuestion && !securityAnswer) || (!securityQuestion && securityAnswer)) {
    showToast('Fill in both the security question and answer, or leave both empty', 'error');
    return;
  }

  try {
    const encryptedPassword = await CryptoUtils.encrypt(password, masterKey);
    const encryptedNotes = notes
      ? JSON.stringify(await CryptoUtils.encrypt(notes, masterKey))
      : '';
    const encryptedAnswer = (securityQuestion && securityAnswer)
      ? JSON.stringify(await CryptoUtils.encrypt(securityAnswer, masterKey))
      : null;

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.ADD_CREDENTIAL}`,
      {
        method: 'POST',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify({
          site_name: siteName,
          site_url: siteUrl,
          username: username,
          email: email,
          encrypted_password: JSON.stringify(encryptedPassword),
          category: category,
          notes: encryptedNotes,
          security_question: securityQuestion || null,
          encrypted_answer: encryptedAnswer
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      showToast('Credential added successfully', 'success');
      document.getElementById('credential-form').reset();
      document.getElementById('password-strength').style.display = 'none';
      document.getElementById('new-site-name-group').classList.add('hidden');
      document.getElementById('site-url-input').required = false;
      await loadSites();
      await loadCredentials();
      switchTab('all');
    } else {
      showToast(data.error || 'Failed to add credential', 'error');
    }
  } catch (error) {
    console.error('Failed to add credential:', error);
    showToast('Failed to add credential', 'error');
  }
}

function handleGeneratePassword() {
  const password = CryptoUtils.generatePassword({
    length: 20,
    useUppercase: true,
    useLowercase: true,
    useNumbers: true,
    useSymbols: true
  });

  document.getElementById('password-input').value = password;
  updatePasswordStrength({ target: { value: password } });
}

function updatePasswordStrength(e) {
  const password = e.target.value;
  const strengthContainer = document.getElementById('password-strength');
  const strengthFill = document.getElementById('strength-fill');
  const strengthText = document.getElementById('strength-text');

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

// ==================== Edit Credential ====================

function handleEditCredential() {
  if (!currentCredential) return;

  document.getElementById('edit-site-name').value = currentCredential.site_name || '';
  document.getElementById('edit-category').value = currentCredential.category_name || '';
  document.getElementById('edit-username').value = currentCredential.username || '';
  document.getElementById('edit-password').value = currentCredential.decryptedPassword === '••••••••'
    ? ''
    : (currentCredential.decryptedPassword || '');
  document.getElementById('edit-notes').value = currentCredential.decryptedNotes || '';
  document.getElementById('edit-credential-modal').classList.remove('hidden');
}

function closeEditModal() {
  document.getElementById('edit-credential-modal').classList.add('hidden');
}

async function saveEditCredential(e) {
  e.preventDefault();
  if (!currentCredential) return;

  const password = document.getElementById('edit-password').value;
  const passwordToSave = password && password !== '••••••••' ? password : null;

  await saveEditedCredential({
    site_name: document.getElementById('edit-site-name').value.trim(),
    category: document.getElementById('edit-category').value.trim(),
    username: document.getElementById('edit-username').value.trim(),
    password: passwordToSave,
    notes: document.getElementById('edit-notes').value
  });
}

async function saveEditedCredential(data) {
  try {
    const { password, notes, ...searchableFields } = data;
    const encryptedNotes = notes
      ? JSON.stringify(await CryptoUtils.encrypt(notes, masterKey))
      : '';

    const body = {
      credential_id: currentCredential.credential_id,
      ...searchableFields,
      notes: encryptedNotes
    };

    if (password) {
      const encryptedPassword = await CryptoUtils.encrypt(password, masterKey);
      body.encrypted_password = JSON.stringify(encryptedPassword);
    }

    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.UPDATE_CREDENTIAL}`,
      {
        method: 'PUT',
        headers: await SecureStorage.authHeaders(),
        body: JSON.stringify(body)
      }
    );

    const result = await response.json();

    if (result.success) {
      showToast('Credential updated successfully', 'success');
      closeEditModal();
      closeModal();
      await loadCredentials();
    } else {
      showToast(result.error || 'Failed to update credential', 'error');
    }
  } catch (error) {
    console.error('Failed to update credential:', error);
    showToast('Failed to update credential', 'error');
  }
}

// ==================== Delete Credential ====================

function handleDeleteCredential() {
  if (!currentCredential) return;

  if (!confirm(`Delete credential for "${currentCredential.site_name}"?`)) return;

  deleteCredential();
}

async function deleteCredential() {
  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.DELETE_CREDENTIAL}/${currentCredential.credential_id}`,
      {
        method: 'DELETE',
        headers: await SecureStorage.authHeaders()
      }
    );

    const data = await response.json();

    if (data.success) {
      showToast('Credential deleted successfully', 'success');
      closeModal();
      await loadCredentials();
    } else {
      showToast(data.error || 'Failed to delete credential', 'error');
    }
  } catch (error) {
    console.error('Failed to delete credential:', error);
    showToast('Failed to delete credential', 'error');
  }
}

// ==================== Auto-Fill ====================

async function handleAutoFill() {
  if (!currentCredential) return;

  if (!masterKey || await SecureStorage.isSessionExpired()) {
    await handleLogout();
    return;
  }

  try {
    // Send message to content script to auto-fill
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    chrome.tabs.sendMessage(tab.id, {
      type: 'AUTO_FILL',
      username: currentCredential.username,
      password: currentCredential.decryptedPassword,
      email: currentCredential.email
    }, (response) => {
      if (chrome.runtime.lastError) {
        showToast('Content script not available', 'error');
      } else if (response && response.success) {
        showToast('Credentials filled', 'success');
      }
    });
  } catch (error) {
    showToast('Auto-fill failed', 'error');
  }
}

// ==================== Utility Functions ====================

async function copyToClipboard(elementId) {
  const el = document.getElementById(elementId);
  if (!el) return;

  if (!masterKey || await SecureStorage.isSessionExpired()) {
    await handleLogout();
    return;
  }

  let text = el.dataset.password || el.textContent;

  try {
    await navigator.clipboard.writeText(text);
    showToast('Copied to clipboard', 'success');
  } catch (error) {
    showToast('Failed to copy', 'error');
  }
}

async function handleRefresh() {
  await loadCredentials();
  showToast('Credentials refreshed', 'success');
}

async function handleLogout() {
  masterKey = null;
  await SecureStorage.clearSession();
  chrome.runtime.sendMessage({ type: 'LOGOUT' });
  window.location.href = 'login.html';
}

// ==================== Theme Functions ====================

/**
 * Load saved theme preference
 */
async function loadTheme() {
  const theme = await SecureStorage.getTheme();
  if (theme) {
    currentTheme = theme;
    applyTheme(theme);
    updateThemeToggleIcon(theme);
  } else {
    // Auto-detect system preference
    if (window.matchMedia('(prefers-color-scheme: light)').matches) {
      currentTheme = 'light';
      applyTheme('light');
      updateThemeToggleIcon('light');
    }
  }
}

/**
 * Apply theme to the document
 */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  currentTheme = theme;
}

/**
 * Toggle between light and dark theme
 */
function toggleTheme() {
  const newTheme = currentTheme === 'light' ? 'dark' : 'light';
  applyTheme(newTheme);
  updateThemeToggleIcon(newTheme);
  SecureStorage.setTheme(newTheme);
}

/**
 * Update theme toggle button icon
 */
function updateThemeToggleIcon(theme) {
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.textContent = theme === 'light' ? '☀️' : '🌙';
    btn.title = theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode';
  }
}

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
