// SecureVault UI Preview — mock backend smoke test
// ==================================================
// Verifies that mock.js + demo-data.js serve the database export correctly.
// Run with:  node preview/tools/smoke-test.js
//
// What it checks (no browser needed):
//   • logins map known usernames to their real user_id, unknown ones fall back
//   • credential lists are scoped per user and JOINed like the app's query #1
//   • add / edit / delete mirror add_credential() and trg_password_history
//   • account, security questions, login history, export, password history
//   • the gallery login/logout flags
//   • demo passwords decrypt back to the DB placeholder strings (real AES-GCM)

'use strict';

const fs = require('fs');
const path = require('path');

const PREV = path.join(__dirname, '..');
let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('  ok  ' + name);
  } else {
    failed++;
    console.log('  FAIL ' + name + (detail !== undefined ? ' — ' + detail : ''));
  }
}

// ---------- browser shims for Node ----------
const store = new Map();

global.window = global;
global.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

const DEMO_MASTER_KEY = 'f3a9c4d8e1b2705689af4c1d3e7b0925a8c6f4e2d1b0987654321fedcba98765';

// ---------- load the preview scripts ----------
eval(fs.readFileSync(path.join(PREV, 'demo-data.js'), 'utf8'));
const DATA = global.window.SecureVaultDemoData;

// config.js + crypto.js declare top-level consts — in a browser those are shared
// across <script> tags, but not across Node eval()s, so expose them globally.
// (encryptDemo() needs both to run the real AES-GCM path.)
global.API_CONFIG = new Function(
  fs.readFileSync(path.join(PREV, 'utils', 'config.js'), 'utf8') + '\nreturn API_CONFIG;'
)();
global.CryptoUtils = new Function(
  fs.readFileSync(path.join(PREV, 'utils', 'crypto.js'), 'utf8') + '\nreturn CryptoUtils;'
)();

eval(fs.readFileSync(path.join(PREV, 'mock.js'), 'utf8'));

// ---------- tiny API helper (uses the intercepted fetch) ----------
const BASE = 'http://localhost:8080/api';

async function api(method, p, body) {
  const init = { method };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(BASE + p, init);
  return res.json();
}

function readDB() {
  return JSON.parse(store.get('securevault_preview_db'));
}

// ---------- oracle: derive expectations from the export itself ----------
function expectedForUser(userId) {
  return DATA.credentials
    .filter((c) => c.user_id === userId)
    .sort((a, b) => new Date(b.date_added) - new Date(a.date_added))
    .map((c) => {
      const site = DATA.sites.find((s) => s.site_id === c.site_id);
      const cat = DATA.categories.find((x) => x.category_id === site.category_id);
      const un = DATA.usernames.find((u) => u.username_id === c.username_id);
      return { site: site.name, cat: cat.category_name, un: un.username, pw: c.encrypted_password };
    });
}

(async function main() {
  console.log('demo data: version ' + DATA.dataVersion +
    ' — ' + DATA.users.length + ' users, ' + DATA.credentials.length + ' credentials');

  // ===== auth =====
  console.log('\n[auth]');
  let r = await api('POST', '/auth/login', { username: 'maya_patel', password: 'whatever' });
  check('maya_patel logs in as user 1', r.success && r.user_id === 1 && r.username === 'maya_patel');
  check('login returns the demo master key', r.master_key === DEMO_MASTER_KEY);

  r = await api('POST', '/auth/login', { username: 'daniel_kim', password: 'x' });
  check('daniel_kim logs in as user 2', r.success && r.user_id === 2);

  r = await api('POST', '/auth/login', { username: 'stranger', password: 'x' });
  check('unknown username falls back to user 1 (preview never blocks)',
    r.success && r.user_id === 1 && r.username === 'stranger');

  r = await api('POST', '/auth/fetch-security-questions', { username: 'maya_patel', email: 'maya.patel@example.com' });
  check('forgot-password questions for maya_patel = her mastersecurityquestion rows',
    r.success && r.questions.length === 1 && r.questions[0].question === 'What was the name of your first school?',
    JSON.stringify(r.questions));

  r = await api('POST', '/auth/verify-security-answers', { username: 'maya_patel', answers: ['anything'] });
  check('verify-security-answers accepts (demo)', r.success);
  r = await api('POST', '/auth/reset-password', { username: 'maya_patel', new_password: 'NewPass1!' });
  check('reset-password succeeds (demo)', r.success);

  // ===== categories / sites =====
  console.log('\n[categories & sites]');
  r = await api('GET', '/categories');
  check('8 categories from the export', r.success && r.categories.length === 8 &&
    r.categories[0].category_name === 'Email');
  r = await api('GET', '/sites');
  check('40 sites from the export', r.success && r.sites.length === 40 &&
    r.sites[0].site_name === 'Gmail');
  check('sites expose url + category (needed by the add form)',
    r.sites[0].url === 'https://mail.google.com' && r.sites[0].category_name === 'Email');

  // ===== credentials: scoping + JOIN =====
  console.log('\n[credentials list]');
  const expectedU1 = expectedForUser(1);
  const expectedU2 = expectedForUser(2);

  r = await api('POST', '/credentials', { user_id: 1 });
  check('user 1 sees only her 8 credentials', r.credentials.length === expectedU1.length,
    'got ' + r.credentials.length);
  check('JOIN matches the export (sites in date_added order)',
    r.credentials.every((c, i) => c.site_name === expectedU1[i].site),
    JSON.stringify(r.credentials.map((c) => c.site_name)));
  check('category JOIN matches', r.credentials.every((c, i) => c.category_name === expectedU1[i].cat));
  check('username JOIN matches', r.credentials.every((c, i) => c.username === expectedU1[i].un));
  check('wire fields present (credential_id, is_favorite, notes, dates…)',
    r.credentials.every((c) => typeof c.credential_id === 'number' &&
      c.is_favorite === false && 'notes' in c && 'created_at' in c && 'last_accessed' in c));
  check('Gmail is the most recent for user 1', r.credentials[0].site_name === 'Gmail');

  r = await api('POST', '/credentials', { user_id: 2 });
  check('user 2 sees only his 8 credentials (user scoping)',
    r.credentials.length === 8 && r.credentials[0].site_name === 'Outlook');

  r = await api('POST', '/credentials', {});
  check('list without user_id returns all 160 (like a missing WHERE)',
    r.credentials.length === 160, 'got ' + r.credentials.length);

  r = await api('POST', '/credentials', { user_id: 1, search: 'gmail' });
  check('search "gmail" → 1 hit for user 1', r.credentials.length === 1 &&
    r.credentials[0].site_name === 'Gmail');
  r = await api('POST', '/credentials', { user_id: 1, limit: 3 });
  check('limit: 3 honoured', r.credentials.length === 3);

  // ===== encryption round-trip =====
  console.log('\n[encryption]');
  const enc = r.credentials[0].encrypted_password;
  check('demo passwords are encrypted with the real AES-GCM (ciphertext present)',
    enc && Array.isArray(enc.ciphertext) && enc.ciphertext.length > 0);
  const decrypted = await global.CryptoUtils.decrypt(enc, DEMO_MASTER_KEY);
  check('decrypt(encrypted_password) returns the DB placeholder',
    decrypted === 'DEMO_PLACEHOLDER_PASSWORD_1', 'got ' + decrypted);

  // ===== account =====
  console.log('\n[account]');
  r = await api('POST', '/account/info', { user_id: 1 });
  check('account/info → Maya Patel', r.success && r.user.first_name === 'Maya' && r.user.last_name === 'Patel');

  r = await api('POST', '/account/security-questions', { user_id: 1 });
  check('security questions for user 1 (1 row in mastersecurityquestion)',
    r.success && r.questions.length === 1);

  r = await api('POST', '/account/login-history', { user_id: 1 });
  const seededLogins = DATA.loginHistory.filter((l) => l.user_id === 1).length;
  check('login history for user 1 = seeded rows + the 2 demo logins as user 1',
    r.history.length === seededLogins + 2, 'got ' + r.history.length);
  check('login history newest first',
    new Date(r.history[0].login_time) >= new Date(r.history[1].login_time));

  // ===== add / edit / delete =====
  console.log('\n[add / edit / delete]');
  const phBefore = readDB().passwordHistory.length;

  const fakeEnc = { ciphertext: [1, 2, 3], salt: [4, 5, 6], iv: [7, 8, 9] };
  const encryptedAnswer = await global.CryptoUtils.encrypt('pixel', DEMO_MASTER_KEY);
  r = await api('POST', '/credentials', {
    user_id: 1,
    site_name: 'GitHub',
    site_url: 'https://github.com',
    username: 'maya.patel@example.com',
    email: 'maya.patel@example.com',
    encrypted_password: JSON.stringify(fakeEnc),
    category: 'Work',
    notes: 'added in preview',
    security_question: 'What was the model of your first phone?',
    encrypted_answer: JSON.stringify(encryptedAnswer)
  });
  check('add credential → new cred_id 161', r.success && r.credential_id === 161, JSON.stringify(r));

  r = await api('POST', '/credentials', { user_id: 1 });
  check('user 1 now sees 9', r.credentials.length === 9);
  check('new credential JOINed to existing Work category',
    r.credentials.find((c) => c.credential_id === 161).category_name === 'Work');
  r = await api('POST', '/credentials', { user_id: 2 });
  check('user 2 still sees only his 8 (add scoped to user 1)', r.credentials.length === 8);
  check('encrypted payload stored verbatim (CryptoUtils object)',
    JSON.stringify(readDB().credentials.find((c) => c.cred_id === 161).encrypted_password) ===
    JSON.stringify(fakeEnc));
  check('add stores the site URL on the site row',
    (readDB().sites.find((s) => s.name === 'GitHub') || {}).url === 'https://github.com');

  const credQuestion = readDB().credentialSecurityQuestions.filter((q) => q.cred_id === 161);
  check('add stores the credential-level security question (separate subtype)',
    credQuestion.length === 1 &&
    (readDB().securityQuestions.find((s) => s.sq_id === credQuestion[0].sq_id) || {}).question ===
      'What was the model of your first phone?');
  check('credential question is not reused as a master question',
    !readDB().masterSecurityQuestions.some((m) => m.sq_id === credQuestion[0].sq_id));

  r = await api('POST', '/credentials/questions', { user_id: 1, credential_id: 161 });
  check('credential questions endpoint returns question + encrypted answer',
    r.success && r.questions.length === 1 &&
    r.questions[0].question === 'What was the model of your first phone?');
  const decAnswer = await global.CryptoUtils.decrypt(r.questions[0].answer_encrypted, DEMO_MASTER_KEY);
  check('credential answer decrypts client-side (answer check supported)',
    decAnswer === 'pixel', 'got ' + decAnswer);

  r = await api('POST', '/credentials/questions', { user_id: 2, credential_id: 161 });
  check('credential questions are user-scoped', r.success && r.questions.length === 0);

  r = await api('PUT', '/credentials', {
    credential_id: 161,
    site_name: 'GitHub',
    username: 'maya@github.io',
    password: 'NewPassword1!',
    category: 'Work',
    notes: 'edited',
    encrypted_password: JSON.stringify({ ciphertext: [9, 9], salt: [1], iv: [2] })
  });
  const edited = readDB().credentials.find((c) => c.cred_id === 161);
  const phAfter = readDB().passwordHistory.length;
  check('update changes the username row (query #11 style)', edited &&
    readDB().usernames.find((u) => u.username_id === edited.username_id).username === 'maya@github.io');
  check('password change fires the trg_password_history trigger',
    phAfter === phBefore + 1 && readDB().passwordHistory[phAfter - 1].cred_id === 161);

  r = await api('POST', '/credentials/history', { credential_id: 2 });
  check('password history endpoint serves cred 2 (2 rows in export)', r.success &&
    r.history.length === 2, 'got ' + (r.history || []).length);

  r = await api('DELETE', '/credentials/161');
  check('delete credential 161', r.success);
  check('delete also removes the credential security question',
    readDB().credentialSecurityQuestions.filter((q) => q.cred_id === 161).length === 0);
  r = await api('POST', '/credentials', { user_id: 1 });
  check('user 1 back to 8 after delete', r.credentials.length === 8);

  // ===== export =====
  console.log('\n[export & import]');
  r = await api('POST', '/credentials/export', { user_id: 1 });
  check('export scoped to user 1 (8 entries)', r.success && r.exportData.credentials.length === 8);
  check('export includes user + joinable fields',
    r.exportData.user.username === 'maya_patel' &&
    r.exportData.credentials[0].site_name === 'Gmail' && 'password' in r.exportData.credentials[0]);

  r = await api('POST', '/credentials', {
    user_id: 2,
    importData: { credentials: [{ site_name: 'Hacker News', username: 'dk', password: 'x', category: 'Work' }] }
  });
  check('import adds a credential for user 2', r.success && r.importedCount === 1);
  r = await api('POST', '/credentials', { user_id: 2 });
  check('user 2 now sees 9 (his 8 + import)', r.credentials.length === 9);
  r = await api('POST', '/credentials', { user_id: 1 });
  check('import did not leak into user 1', r.credentials.length === 8);

  // ===== register =====
  console.log('\n[register]');
  r = await api('POST', '/auth/register', {
    username: 'new_student', email: 'n@s.edu', first_name: 'New', last_name: 'Student',
    securityQuestion: 'What was the name of your first pet?'
  });
  check('register creates user 21', r.success && r.user_id === 21);
  r = await api('POST', '/account/security-questions', { user_id: 21 });
  check('new user linked to the chosen security question',
    r.questions.length === 1 && r.questions[0].question === 'What was the name of your first pet?');
  r = await api('POST', '/auth/login', { username: 'new_student', password: 'x' });
  check('new user can log in (empty vault)', r.success && r.user_id === 21);
  r = await api('POST', '/credentials', { user_id: 21 });
  check('new user vault starts empty', r.credentials.length === 0);

  // ===== gallery flags & auto-reseed =====
  console.log('\n[gallery flags & reseed]');
  store.set('securevault_preview_flag', 'login');
  eval(fs.readFileSync(path.join(PREV, 'mock.js'), 'utf8')); // fresh load, like a frame reload
  let session = JSON.parse(store.get('securevault_preview_storage'))['securevault_session'];
  check('login flag → logged in as maya_patel (user 1)',
    session && session.isLoggedIn && session.username === 'maya_patel' && session.userId === 1);
  check('login flag stored the master key',
    JSON.parse(store.get('securevault_preview_storage'))['securevault_master_key'] === DEMO_MASTER_KEY);
  check('flag consumed', !store.has('securevault_preview_flag'));

  store.set('securevault_preview_flag', 'logout');
  eval(fs.readFileSync(path.join(PREV, 'mock.js'), 'utf8'));
  session = JSON.parse(store.get('securevault_preview_storage'))['securevault_session'];
  check('logout flag → session cleared', !session);

  store.delete('securevault_preview_db'); // "Reset Demo Data"
  eval(fs.readFileSync(path.join(PREV, 'mock.js'), 'utf8'));
  check('reset re-seeds all 160 credentials from the export',
    readDB().credentials.length === 160);
  check('re-seeded db carries the dataVersion', readDB().__dataVersion === DATA.dataVersion);

  // ===== summary =====
  console.log('\n' + (failed === 0
    ? 'ALL ' + passed + ' CHECKS PASSED'
    : failed + ' FAILED / ' + passed + ' passed'));
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('SMOKE TEST CRASHED:', e);
  process.exit(1);
});
