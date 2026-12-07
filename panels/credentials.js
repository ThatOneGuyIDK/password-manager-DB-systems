/**
 * SecureVault - Credentials Panel Logic
 * Main credentials management: list, search, add, edit, delete, password history
 */

// ==================== State ====================

let allCredentials = [];
let allSites = [];
let currentCredential = null;
let currentCredentialQuestions = [];
let currentCategories = [];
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
  // Show the already-loaded vault immediately; no tab switch is required.
  switchTab(currentTab);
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
  document.getElementById('settings-btn').addEventListener('click', openSettingsSidebar);

  // Refresh and logout
  document.getElementById('refresh-btn').addEventListener('click', handleRefresh);
  document.getElementById('logout-btn').addEventListener('click', handleLogout);

  // Credential form (Add tab)
  document.getElementById('credential-form').addEventListener('submit', handleAddCredential);
  document.getElementById('cancel-add-btn').addEventListener('click', () => switchTab('all'));

  // Password generator
  document.getElementById('generate-password-btn').addEventListener('click', handleGeneratePassword);
  document.getElementById('toggle-add-password').addEventListener('click', toggleAddPasswordVisibility);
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

  // Copy buttons, including dynamically rendered security answers.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.copy-btn');
    if (!btn) return;
    copyToClipboard(btn.dataset.target);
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

  // Allow several credential security questions, one answer per question.
  document.getElementById('add-security-question-btn').addEventListener('click', addCredentialSecurityQuestionRow);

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

function categoryIconSvg(categoryName) {
  const name = String(categoryName || '').toLowerCase();
  const common = 'aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  const paths = {
    email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    finance: '<path d="M3 10h18M5 10v9h14v-9M9 19v-5h6v5M3 10l9-6 9 6"/>',
    shopping: '<path d="M6 8h12l-1 13H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    education: '<path d="m3 8 9-5 9 5-9 5-9-5Z"/><path d="M7 10v5c3 3 7 3 10 0v-5M21 8v6"/>',
    entertainment: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/>',
    social: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2"/><path d="M3 20c0-3 2.7-5 6-5s6 2 6 5M14 15c2.7.3 5 2 5 5"/>',
    work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18"/>',
    utilities: '<path d="M14.7 6.3a4 4 0 0 0-5-5L12 3.6 9.6 6 7.3 3.7a4 4 0 0 0 5 5L4 17a2.1 2.1 0 0 0 3 3l7.3-7.3a4 4 0 0 0 5-5L17 8.4 14.6 6l2.3-2.3a4 4 0 0 0-2.2 2.6Z"/>'
  };
  let key = 'finance';
  if (name.includes('email') || name.includes('mail')) key = 'email';
  else if (name.includes('shopping')) key = 'shopping';
  else if (name.includes('education')) key = 'education';
  else if (name.includes('entertainment')) key = 'entertainment';
  else if (name.includes('social')) key = 'social';
  else if (name.includes('work')) key = 'work';
  else if (name.includes('utilit')) key = 'utilities';
  else if (name.includes('finance')) key = 'finance';
  else key = 'work';
  return `<svg ${common}>${paths[key]}</svg>`;
}

function renderCategoryDropdown(input, currentValue = '') {
  const wrapper = document.querySelector(`.category-dropdown[data-for="${input.id}"]`);
  if (!wrapper) return;
  wrapper.replaceChildren();

  // Keep a native select for form compatibility, while rendering accessible icons.
  input.replaceChildren();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Select type';
  input.appendChild(placeholder);
  currentCategories.forEach(cat => {
    const option = document.createElement('option');
    option.value = cat.category_name;
    option.textContent = cat.category_name;
    input.appendChild(option);
  });
  if (currentValue && currentCategories.some(cat => cat.category_name === currentValue)) input.value = currentValue;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'category-dropdown-toggle';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');

  const icon = document.createElement('span');
  icon.className = 'category-icon';
  icon.innerHTML = categoryIconSvg(currentValue);
  button.appendChild(icon);

  const label = document.createElement('span');
  label.className = 'category-dropdown-label';
  label.textContent = currentValue || 'Select type';
  button.appendChild(label);

  const chevron = document.createElement('span');
  chevron.className = 'category-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  button.appendChild(chevron);
  wrapper.appendChild(button);

  const list = document.createElement('ul');
  list.className = 'category-dropdown-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;

  const options = [{ category_id: '', category_name: 'Select type' }, ...currentCategories];
  options.forEach(cat => {
    const item = document.createElement('li');
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(cat.category_name === currentValue || (!currentValue && !cat.category_name)));

    const optionButton = document.createElement('button');
    optionButton.type = 'button';
    optionButton.className = 'category-option';
    optionButton.dataset.value = cat.category_name || '';

    const optionIcon = document.createElement('span');
    optionIcon.className = 'category-icon';
    optionIcon.innerHTML = categoryIconSvg(cat.category_name);
    optionButton.appendChild(optionIcon);

    const optionLabel = document.createElement('span');
    optionLabel.textContent = cat.category_name || 'Select type';
    optionButton.appendChild(optionLabel);

    optionButton.addEventListener('click', () => {
      setCategoryValue(input.id, optionButton.dataset.value || '');
      list.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    });
    item.appendChild(optionButton);
    list.appendChild(item);
  });
  wrapper.appendChild(list);

  button.addEventListener('click', () => {
    const opening = list.hidden;
    document.querySelectorAll('.category-dropdown-list').forEach(other => { other.hidden = true; });
    list.hidden = !opening;
    button.setAttribute('aria-expanded', String(opening));
  });
}

function setCategoryValue(inputId, value) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.value = value;
  renderCategoryDropdown(input, value);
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
        const chipIcon = document.createElement('span');
        chipIcon.className = 'category-icon';
        chipIcon.innerHTML = categoryIconSvg(cat.category_name);
        const chipLabel = document.createElement('span');
        chipLabel.textContent = cat.category_name;
        chip.append(chipIcon, chipLabel);
        container.appendChild(chip);
      });

      // Populate both category dropdowns; category is not free text.
      currentCategories = data.categories.slice();
      const categoryInputs = [
        document.getElementById('category-select'),
        document.getElementById('edit-category')
      ].filter(Boolean);
      categoryInputs.forEach(input => {
        const currentValue = input.value || '';
        renderCategoryDropdown(input, currentValue);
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
    setCategoryValue('category-select', site.category_name);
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
    const isFavorites = currentTab === 'favorites';
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></div>
        <p class="empty-state-text">${isFavorites ? 'No favorites' : 'No credentials found'}</p>
        ${isFavorites ? '' : '<button class="btn btn-primary mt-2" id="add-first-credential-btn" type="button">Add your first credential</button>'}
      </div>
    `;
    if (!isFavorites) {
      document.getElementById('add-first-credential-btn').addEventListener('click', () => switchTab('add'));
    }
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
  icon.innerHTML = SITE_ICON_SVG;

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
  favoriteBtn.innerHTML = favoriteSvg(cred.is_favorite);
  favoriteBtn.title = cred.is_favorite ? 'Remove from favorites' : 'Add to favorites';
  favoriteBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    cred.is_favorite = await SecureStorage.toggleFavorite(cred.credential_id);
    favoriteBtn.innerHTML = favoriteSvg(cred.is_favorite);
    favoriteBtn.classList.toggle('active', cred.is_favorite);
  });

  card.appendChild(icon);
  card.appendChild(info);
  card.appendChild(favoriteBtn);

  card.addEventListener('click', () => showCredentialDetail(cred));

  return card;
}

const SITE_ICON_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
const COPY_ICON_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const EYE_ICON_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_ICON_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 3l18 18"/><path d="M10.6 10.6a3 3 0 0 0 4.2 4.2"/><path d="M9.9 4.2A10.5 10.5 0 0 1 22 12a13 13 0 0 0-4.2 5.3"/><path d="M6.1 6.1A13.6 13.6 0 0 0 2 12s3.5 7 10 7a10.5 10.5 0 0 0 4.1-.8"/></svg>';
const THEME_LIGHT_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const THEME_DARK_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>';

function favoriteSvg(active) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="${active ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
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
  // Credential security questions are rendered separately from master questions.

  document.getElementById('toggle-modal-password').innerHTML = EYE_ICON_SVG;

  document.getElementById('credential-modal').classList.remove('hidden');

  await loadCredentialSecurityQuestions(cred);
}

/**
 * Pull the credential's own security question(s) and show them in the modal
 * (query #10 — credentialsecurityquestion ⋈ securityquestion)
 */
async function loadCredentialSecurityQuestions(cred) {
  const container = document.getElementById('modal-security-questions');
  const empty = document.createElement('p');
  empty.className = 'empty-state-text';
  empty.textContent = 'Loading...';
  container.replaceChildren(empty);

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
    const questions = data.success && Array.isArray(data.questions) ? data.questions : [];
    currentCredentialQuestions = questions;

    if (questions.length === 0) {
      empty.textContent = 'None';
      container.replaceChildren(empty);
      return;
    }

    const rows = await Promise.all(questions.map(async (question, index) => {
      let answer = '';
      try {
        answer = await CryptoUtils.decryptValue(question.answer_encrypted || question.answerEncrypted, masterKey);
      } catch {
        answer = 'Unable to decrypt answer';
      }

      const row = document.createElement('div');
      row.className = 'credential-security-question';

      const questionEl = document.createElement('span');
      questionEl.className = 'detail-label';
      questionEl.textContent = question.question || 'Security question';
      row.appendChild(questionEl);

      const answerWrap = document.createElement('div');
      answerWrap.className = 'security-answer-row';

      const answerEl = document.createElement('span');
      answerEl.className = 'detail-value security-answer';
      answerEl.id = `modal-security-answer-${index}`;
      answerEl.textContent = '••••••••';
      answerEl.dataset.secret = answer;
      answerWrap.appendChild(answerEl);

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'toggle-password-btn';
      toggleBtn.title = 'Show answer';
      toggleBtn.setAttribute('aria-label', 'Show answer');
      toggleBtn.innerHTML = EYE_ICON_SVG;
      toggleBtn.addEventListener('click', () => {
        const showing = answerEl.textContent !== '••••••••';
        answerEl.textContent = showing ? '••••••••' : answer;
        toggleBtn.innerHTML = showing ? EYE_ICON_SVG : EYE_OFF_ICON_SVG;
        toggleBtn.title = showing ? 'Show answer' : 'Hide answer';
        toggleBtn.setAttribute('aria-label', showing ? 'Show answer' : 'Hide answer');
      });
      answerWrap.appendChild(toggleBtn);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-btn';
      copyBtn.title = 'Copy answer';
      copyBtn.setAttribute('aria-label', 'Copy answer');
      copyBtn.dataset.target = answerEl.id;
      copyBtn.innerHTML = COPY_ICON_SVG;
      answerWrap.appendChild(copyBtn);

      row.appendChild(answerWrap);
      return row;
    }));

    container.replaceChildren(...rows);
  } catch (error) {
    console.error('Failed to load credential security questions:', error);
    empty.textContent = 'Unavailable';
    container.replaceChildren(empty);
  }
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
    btn.innerHTML = EYE_OFF_ICON_SVG;
  } else {
    passwordEl.textContent = '••••••••';
    btn.innerHTML = EYE_ICON_SVG;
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
  const securityQuestions = collectCredentialSecurityQuestions();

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
  if (securityQuestions.some(q => !q.question || !q.answer)) {
    showToast('Fill in both the security question and answer, or leave both empty', 'error');
    return;
  }

  try {
    const encryptedPassword = await CryptoUtils.encrypt(password, masterKey);
    const encryptedNotes = notes
      ? JSON.stringify(await CryptoUtils.encrypt(notes, masterKey))
      : '';
    const encryptedAnswer = securityQuestions.length > 0
      ? JSON.stringify(await CryptoUtils.encrypt(securityQuestions[0].answer, masterKey))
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
          security_question: securityQuestions.length > 0 ? securityQuestions[0].question : null,
          encrypted_answer: encryptedAnswer
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      const credentialId = data.credential_id || data.cred_id;
      for (const extra of securityQuestions.slice(1)) {
        const encryptedExtraAnswer = JSON.stringify(await CryptoUtils.encrypt(extra.answer, masterKey));
        const questionResponse = await fetch(
          `${API_CONFIG.BASE_URL}/credentials/questions/add`,
          {
            method: 'POST',
            headers: await SecureStorage.authHeaders(),
            body: JSON.stringify({
              credential_id: credentialId,
              question: extra.question,
              encrypted_answer: encryptedExtraAnswer
            })
          }
        );
        const questionResult = await questionResponse.json();
        if (!questionResult.success) throw new Error(questionResult.error || 'Could not add security question');
      }

      showToast('Credential added successfully', 'success');
      document.getElementById('credential-form').reset();
      document.getElementById('extra-security-questions').replaceChildren();
      document.getElementById('password-input').type = 'password';
      document.getElementById('toggle-add-password').innerHTML = EYE_ICON_SVG;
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

function toggleAddPasswordVisibility() {
  const input = document.getElementById('password-input');
  const btn = document.getElementById('toggle-add-password');
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  btn.innerHTML = showing ? EYE_ICON_SVG : EYE_OFF_ICON_SVG;
  btn.title = showing ? 'Show password' : 'Hide password';
  btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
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
  setCategoryValue('edit-category', currentCredential.category_name || '');
  document.getElementById('edit-username').value = currentCredential.username || '';
  document.getElementById('edit-email').value = currentCredential.email || '';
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
    email: document.getElementById('edit-email').value.trim(),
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

  let text = el.dataset.secret || el.dataset.password || el.textContent;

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

/**
 * Open Settings inside the Chrome side panel instead of a separate page.
 */
async function openSettingsSidebar() {
  await chrome.sidePanel.setOptions({
    path: 'options/options.html',
    enabled: true
  });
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
async function toggleTheme() {
  const newTheme = currentTheme === 'light' ? 'dark' : 'light';
  applyTheme(newTheme);
  updateThemeToggleIcon(newTheme);
  await SecureStorage.setTheme(newTheme);
}

/**
 * Update theme toggle button icon
 */
function updateThemeToggleIcon(theme) {
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.innerHTML = theme === 'light' ? THEME_DARK_SVG : THEME_LIGHT_SVG;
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


function addCredentialSecurityQuestionRow() {
  const container = document.getElementById("extra-security-questions");
  const row = document.createElement("div");
  row.className = "credential-security-question-row";

  const question = document.createElement("input");
  question.type = "text";
  question.className = "form-input cred-security-question-extra";
  question.setAttribute("list", "security-question-options");
  question.placeholder = "Choose or type a question";
  question.setAttribute("aria-label", "Additional security question");
  row.appendChild(question);

  const answer = document.createElement("input");
  answer.type = "text";
  answer.className = "form-input cred-security-answer-extra";
  answer.placeholder = "Answer for this question";
  answer.setAttribute("aria-label", "Additional security answer");
  row.appendChild(answer);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-secondary btn-sm";
  remove.textContent = "Remove";
  remove.addEventListener("click", () => row.remove());
  row.appendChild(remove);

  container.appendChild(row);
  question.focus();
}



function collectCredentialSecurityQuestions() {
  const questions = [];
  const firstQuestion = document.getElementById("cred-security-question").value.trim();
  const firstAnswer = document.getElementById("cred-security-answer").value.trim();
  if (firstQuestion || firstAnswer) questions.push({ question: firstQuestion, answer: firstAnswer });

  document.querySelectorAll(".credential-security-question-row").forEach(row => {
    const question = row.querySelector(".cred-security-question-extra").value.trim();
    const answer = row.querySelector(".cred-security-answer-extra").value.trim();
    if (question || answer) questions.push({ question, answer });
  });

  return questions;
}
