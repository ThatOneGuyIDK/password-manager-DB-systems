/**
 * SecureVault — DB functionality layer (STUB TEMPLATE)
 * ====================================================
 * This file is the bridge between the UI pages and the MySQL database.
 * Every command the UI needs is declared here with the exact inputs it
 * receives and the output shape it expects — the function BODIES are left
 * empty on purpose (they are the part we implement ourselves).
 *
 * The commands are derived from `password_manager_app_queries.sql`
 * (query numbers below refer to that file) and mirror the request bodies
 * the UI pages already send to the backend:
 *
 *   UI page                     current call                        → this module
 *   ---------------------------------------------------------------------------
 *   panels/login.js             POST /auth/login                    DBFunctionality.login()
 *                               POST /auth/register                 DBFunctionality.register()
 *   panels/forgot-password.js   POST /auth/fetch-security-questions DBFunctionality.fetchSecurityQuestions()
 *                               POST /auth/verify-security-answers  DBFunctionality.verifySecurityAnswers()
 *                               POST /auth/prepare-password-reset   DBFunctionality.preparePasswordReset()
 *                               POST /auth/confirm-password-reset   DBFunctionality.confirmPasswordReset()
 *   options/options.js          POST /auth/verify-password          DBFunctionality.verifyPassword()
 *                               POST /auth/prepare-password-change  DBFunctionality.preparePasswordChange()
 *                               POST /auth/confirm-password-change  DBFunctionality.confirmPasswordChange()
 *   panels/credentials.js       POST /credentials                   DBFunctionality.getCredentials()
 *                               POST /credentials (add)             DBFunctionality.addCredential()
 *                               PUT  /credentials                   DBFunctionality.updateCredential()
 *                               DEL  /credentials/{id}              DBFunctionality.deleteCredential()
 *                               POST /credentials/questions        DBFunctionality.getCredentialSecurityQuestions()
 *                               GET  /categories                    DBFunctionality.getCategories()
 *                               GET  /sites                         DBFunctionality.getSites()
 *   popup/popup.js              POST /credentials {limit:5}         DBFunctionality.getCredentials({limit})
 *                               POST /credentials {search}          DBFunctionality.searchCredentials()
 *                               POST /credentials/export            DBFunctionality.exportCredentials()
 *   options/options.js          POST /account/info                  DBFunctionality.getAccountInfo()
 *                               PUT  /account                       DBFunctionality.updateAccount()
 *                               POST /account/security-questions    DBFunctionality.getMasterSecurityQuestions()
 *                               PUT  /account/security-questions    DBFunctionality.updateMasterSecurityAnswers()
 *                               POST /account/login-history         DBFunctionality.getLoginHistory()
 *                               GET  /credentials/history           DBFunctionality.getPasswordHistory()
 *                               POST /credentials/export            DBFunctionality.exportCredentials()
 *                               POST /credentials/import {importData} DBFunctionality.importCredentials()
 *
 * ── How to implement ──────────────────────────────────────────────────────
 * Each function should either:
 *   (a) call the matching backend endpoint backed by `api/DBFunctionality.java`
 *       and return its JSON, or
 *   (b) talk to the Java backend at API_CONFIG.BASE_URL.
 *
 * Keep the returned JSON shape exactly as documented — the UI reads
 * `data.success` on every response. The Java backend must answer the same
 * endpoints with these shapes.
 *
 * ── Rules from the queries file (apply to every function) ─────────────────
 *  • Bind every parameter (prepared statements) — never string-concatenate SQL.
 *  • Get `user_id` from the authenticated session — never trust a client id.
 *    (The functions accept it as input only because the current UI sends it;
 *    the backend must validate it against the session.)
 *  • Passwords and security answers are hashed (bcrypt) before storing or
 *    comparing. Credential passwords, credential notes, and credential-level
 *    security answers are encrypted client-side (CryptoUtils) — the DB stores
 *    the ciphertext object only. Site names, usernames, and categories stay
 *    searchable.
 *  • App writes must COMMIT (the test blocks in the queries file ROLLBACK).
 *  • Error 1644 = "a security question cannot belong to both subtypes".
 */

// ==================== Helpers ====================

/**
 * Thrown by every stub until it is implemented.
 * @param {string} name function name
 * @returns {Error} error with code DB_NOT_IMPLEMENTED
 */
function dbNotImplemented(name) {
  var error = new Error(
    'DBFunctionality.' + name + '() is not implemented yet — ' +
    'see utils/DB_functionality.js for the SQL query and input contract.'
  );
  error.code = 'DB_NOT_IMPLEMENTED';
  return error;
}

// ==================== Shared types ====================

/**
 * A credential row as the UI consumes it (output of the JOIN in query #1).
 * @typedef {Object} Credential
 * @property {number} credential_id  credential.cred_id
 * @property {number} user_id        credential.user_id
 * @property {string} site_name      site.name
 * @property {string} url            site.url
 * @property {string} username       username.username
 * @property {string} email          username.email
 * @property {string|{ciphertext:number[], salt:number[], iv:number[]}} encrypted_password
 * @property {string} category_name  category.category_name
 * @property {boolean} is_favorite   UI-only flag (chrome.storage, not a DB column)
 * @property {string} notes          credential.notes
 * @property {string} created_at     credential.date_added
 * @property {string} updated_at     (not in schema — use date_added)
 * @property {string} last_accessed  (not in schema — use date_added)
 */

/**
 * Result envelope returned by every function.
 * @typedef {Object} DbResult
 * @property {boolean} success
 * @property {string} [error]
 */

// ==================== Auth & session ====================

const DBFunctionality = {

  /**
   * Verify a user's login and return their identity.
   *
   * SQL      : query #2 — SELECT user_id, username, master_password_hash FROM user
   * UI       : panels/login.js · authenticateUser()  (replaces POST /auth/login)
   * Tables   : user
   *
   * @param {Object} input
   * @param {string} input.username  login.html #username
   * @param {string} input.password  login.html #password — compare with master_password_hash
   * @returns {Promise<{success: boolean, user_id?: number, username?: string, token?: string, expires_at?: string, password_hash?: string, error?: string}>}
   */
  async login({ username, password }) {
    throw dbNotImplemented('login');
  },

  /**
   * Create a new user + link their master security question.
   *
   * SQL      : query #14 — CALL register_user(first, last, username, hash, email, question, answer_hash)
   * UI       : panels/login.html register modal · login.js · handleRegister()
   *            (replaces POST /auth/register)
   * Tables   : user, securityquestion, mastersecurityquestion
   *
   * @param {Object} input
   * @param {string} input.username          reg-username
   * @param {string} input.email             reg-email
   * @param {string} input.password          reg-password   (hash before storing)
   * @param {string} input.securityQuestion  reg-security-question (question TEXT, not sq_id)
   * @param {string} input.securityAnswer    reg-security-answer  (hash before storing)
   * @param {string} input.firstName         required by the DB (NOT NULL)
   * @param {string} input.lastName          required by the DB (NOT NULL)
   * @returns {Promise<DbResult & {user_id?: number, password_hash?: string}>}
   */
  async register({ username, email, password, securityQuestion, securityAnswer, firstName, lastName }) {
    throw dbNotImplemented('register');
  },

  /**
   * Step 1 of the reset flow: look up a user and return their master questions.
   *
   * SQL      : query #9 — mastersecurityquestion ⋈ securityquestion WHERE user_id
   * UI       : panels/forgot-password.js · fetchSecurityQuestions()
   *            (replaces POST /auth/fetch-security-questions)
   * Tables   : user, securityquestion, mastersecurityquestion
   *
   * @param {Object} input
   * @param {string} input.username  fp-username
   * @param {string} input.email     fp-email — must match the user row
   * @returns {Promise<DbResult & {questions?: Array<{sq_id:number, question:string}>}>}
   */
  async fetchSecurityQuestions({ username, email }) {
    throw dbNotImplemented('fetchSecurityQuestions');
  },

  /**
   * Step 2 of the reset flow: check the answers (bcrypt compare, never plaintext).
   *
   * SQL      : query #9 — compare bcrypt(answer) with mastersecurityquestion.answer_hash
   * UI       : panels/forgot-password.js · verifySecurityAnswers()
   *            (replaces POST /auth/verify-security-answers)
   * Tables   : mastersecurityquestion
   *
   * @param {Object} input
   * @param {string} input.username
   * @param {string} input.email
   * @param {Array<{sq_id:number, answer:string}>} input.answers
   * @returns {Promise<DbResult & {reset_token?: string, user_id?: number, old_password_hash?: string}>}
   */
  async verifySecurityAnswers({ username, email, answers }) {
    throw dbNotImplemented('verifySecurityAnswers');
  },

  /**
   * Re-verify the current master password so the options page can unlock the
   * encrypted local vault key without creating a new login session.
   *
   * Backend header only:
   *   POST /auth/verify-password {username, password}
   *   -> {success, password_hash}
   *
   * @param {Object} input
   * @param {string} input.username
   * @param {string} input.password
   * @returns {Promise<DbResult & {password_hash?: string}>}
   */
  async verifyPassword({ username, password }) {
    throw dbNotImplemented('verifyPassword');
  },

  /**
   * Phase 1 of a security-question password reset. The server verifies the
   * reset token, generates a bcrypt hash for the new password but does NOT
   * commit it to `user.master_password_hash` yet. It returns the old hash
   * (needed to decrypt the local vault key) and the new hash (needed to
   * re-encrypt it).
   *
   * Backend header only:
   *   POST /auth/prepare-password-reset {reset_token, new_password}
   *   -> {success, old_password_hash, new_password_hash, reset_token}
   *
   * @param {Object} input
   * @param {string} input.resetToken token returned by verifySecurityAnswers
   * @param {string} input.newPassword
   * @returns {Promise<DbResult & {old_password_hash?: string, new_password_hash?: string, reset_token?: string}>}
   * @note confirmPasswordReset must use the reset_token returned here, not the original resetToken.
   */
  async preparePasswordReset({ resetToken, newPassword }) {
    throw dbNotImplemented('preparePasswordReset');
  },

  /**
   * Phase 2 of a security-question password reset. Commits the new password
   * hash only after the client has successfully re-encrypted its local vault
   * key. If this fails, the client restores the old local envelope.
   *
   * Backend header only:
   *   POST /auth/confirm-password-reset {reset_token}
   *   -> {success}
   *
   * @param {Object} input
   * @param {string} input.resetToken token returned by preparePasswordReset
   * @returns {Promise<DbResult>}
   */
  async confirmPasswordReset({ resetToken }) {
    throw dbNotImplemented('confirmPasswordReset');
  },

  /**
   * Phase 1 of a normal master-password change. Verifies the current password
   * and returns old/new hashes without committing the new one.
   *
   * Backend header only:
   *   POST /auth/prepare-password-change {current_password, new_password}
   *   -> {success, old_password_hash, new_password_hash, change_token}
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {string} input.currentPassword
   * @param {string} input.newPassword
   * @returns {Promise<DbResult & {old_password_hash?: string, new_password_hash?: string, change_token?: string}>}
   */
  async preparePasswordChange({ userId, currentPassword, newPassword }) {
    throw dbNotImplemented('preparePasswordChange');
  },

  /**
   * Phase 2 of a normal master-password change. Commits the new hash after
   * the local vault key has been re-encrypted.
   *
   * Backend header only:
   *   POST /auth/confirm-password-change {change_token}
   *   -> {success, token?, expires_at?}
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {string} input.changeToken
   * @returns {Promise<DbResult & {token?: string, expires_at?: string}>}
   */
  async confirmPasswordChange({ userId, changeToken }) {
    throw dbNotImplemented('confirmPasswordChange');
  },

  /**
   * Record a login attempt (successful or failed) in the history table.
   *
   * SQL      : query #8 — INSERT INTO loginhistory (user_id, login_time, success)
   * UI       : called from login() / forgot-password flows after verification
   * Tables   : loginhistory
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {boolean} input.success
   * @returns {Promise<DbResult>}
   */
  async recordLogin({ userId, success }) {
    throw dbNotImplemented('recordLogin');
  },

  /**
   * Recent login history for the account page.
   *
   * SQL      : query #8 — SELECT ... FROM loginhistory WHERE user_id = ? ORDER BY login_time DESC
   * UI       : options/options.js · loadLoginHistory()  (replaces POST /account/login-history)
   * Tables   : loginhistory
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} [input.limit=10]  the options page shows 10
   * @returns {Promise<DbResult & {history?: Array<{user_id:number, login_time:string, success:boolean}>}>}
   */
  async getLoginHistory({ userId, limit }) {
    throw dbNotImplemented('getLoginHistory');
  },

  /**
   * Account header info for the options page.
   *
   * SQL      : query #2 variant — SELECT user_id, first_name, last_name, username, email FROM user WHERE user_id = ?
   * UI       : options/options.js · loadAccountInfo()  (replaces POST /account/info)
   * Tables   : user
   *
   * @param {Object} input
   * @param {number} input.userId
   * @returns {Promise<DbResult & {user?: {user_id:number, username:string, email:string, first_name:string, last_name:string}}>}
   */
  async getAccountInfo({ userId }) {
    throw dbNotImplemented('getAccountInfo');
  },

  /**
   * Update account information.
   *
   * SQL      : UPDATE user SET email = ?, first_name = ?, last_name = ? WHERE user_id = ?
   * UI       : options/options.js · handleAccountUpdate()  (replaces PUT /account)
   * Tables   : user
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {string} input.email
   * @param {string} input.first_name
   * @param {string} input.last_name
   * @returns {Promise<DbResult>}
   */
  async updateAccount({ userId, email, first_name, last_name }) {
    throw dbNotImplemented('updateAccount');
  },

  /**
   * Replace the hashed answers for the user's master questions.
   *
   * SQL      : UPDATE mastersecurityquestion SET answer_hash = ? WHERE user_id = ? AND sq_id = ?
   * UI       : options/options.js · handleSecurityUpdate()  (replaces PUT /account/security-questions)
   * Tables   : mastersecurityquestion
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {Array<{sq_id:number, answer:string}>} input.answers
   * @returns {Promise<DbResult>}
   */
  async updateMasterSecurityAnswers({ userId, answers }) {
    throw dbNotImplemented('updateMasterSecurityAnswers');
  },

  /**
   * The user's master security questions (questions only — never return answer_hash).
   *
   * SQL      : query #9 — mastersecurityquestion ⋈ securityquestion WHERE user_id
   * UI       : options/options.js · loadSecurityQuestions()  (replaces POST /account/security-questions)
   * Tables   : securityquestion, mastersecurityquestion
   *
   * @param {Object} input
   * @param {number} input.userId
   * @returns {Promise<DbResult & {questions?: Array<{sq_id:number, question:string}>}>}
   */
  async getMasterSecurityQuestions({ userId }) {
    throw dbNotImplemented('getMasterSecurityQuestions');
  },

  // ==================== Credentials (vault) ====================

  /**
   * All credentials for a user, joined with site / category / username (query #1).
   * Pass `limit` for the popup's recent-credentials list.
   *
   * SQL      : query #1 — credential ⋈ site ⋈ username LEFT JOIN category
   * UI       : panels/credentials.js · loadCredentials()      (POST /credentials)
   *            popup/popup.js · loadRecentCredentials()       (POST /credentials {limit:5})
   * Tables   : credential, site, category, username
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} [input.limit]  optional row limit (popup uses 5)
   * @returns {Promise<DbResult & {credentials?: Credential[]}>}
   */
  async getCredentials({ userId, limit }) {
    throw dbNotImplemented('getCredentials');
  },

  /**
   * Search a user's credentials by site name or username (LIKE).
   *
   * SQL      : query #3 — WHERE s.name LIKE ? OR un.username LIKE ?
   * UI       : panels/credentials.js search box; popup/popup.js instant search
   *            (replaces POST /credentials {search})
   * Tables   : credential, site, username
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {string} input.search  substring; wrap in %…% in the query
   * @returns {Promise<DbResult & {credentials?: Credential[]}>}
   */
  async searchCredentials({ userId, search }) {
    throw dbNotImplemented('searchCredentials');
  },

  /**
   * Filter a user's credentials by category.
   * (The current UI filters client-side; this is the server-side query #4.)
   *
   * SQL      : query #4 — WHERE c.user_id = ? AND cat.category_id = ?
   * UI       : panels/credentials.js category chips (available for when the
   *            filtering moves to the backend)
   * Tables   : credential, site, category, username
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.categoryId
   * @returns {Promise<DbResult & {credentials?: Credential[]}>}
   */
  async getCredentialsByCategory({ userId, categoryId }) {
    throw dbNotImplemented('getCredentialsByCategory');
  },

  /**
   * Add a credential. Uses the stored procedure when the site already exists;
   * otherwise find-or-create site + username rows first (the procedure creates
   * the username row, the site must exist — resolve site_id in the backend).
   *
   * SQL      : query #12 — CALL add_credential(user_id, site_id, username, email, encrypted_password, notes)
   * UI       : panels/credentials.js · handleAddCredential()  (replaces POST /credentials add)
   * Tables   : credential, site, username, category
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} [input.siteId]     if known; otherwise resolve from siteName
   * @param {string} [input.siteName]   add-form #site-select (or the new-site name)
   * @param {string} [input.siteUrl]    add-form #site-url-input — stored on site.url
   *                                    (site.url is NOT NULL, so required for a new site)
   * @param {string} input.username     add-form #username-input
   * @param {string} input.email        add-form #email-input
   * @param {{ciphertext:number[], salt:number[], iv:number[]}} input.encryptedPassword
   *                                    already encrypted client-side (CryptoUtils)
   * @param {string} [input.category]   Credential Type — the site's category_name
   *                                    (credential types are modelled as category;
   *                                    find-or-create the category/site)
   * @param {string} [input.notes]
   * @returns {Promise<DbResult & {cred_id?: number}>}
   */
  async addCredential({ userId, siteId, siteName, siteUrl, username, email, encryptedPassword, category, notes }) {
    throw dbNotImplemented('addCredential');
  },

  /**
   * Attach an optional security question to one credential — this is the
   * credential-level question, separate from the user's master question.
   * Find-or-create a securityquestion row (subtype 'C'), then insert the
   * credentialsecurityquestion row. A question already used as a master
   * question must NOT be reused (error 1644).
   *
   * SQL      : INSERT INTO securityquestion (question) VALUES (?);
   *            INSERT INTO credentialsecurityquestion (sq_id, cred_id, answer_encrypted) VALUES (?, ?, ?)
   * UI       : panels/credentials.js · handleAddCredential() (optional section)
   * Tables   : securityquestion, credentialsecurityquestion
   *
   * @param {Object} input
   * @param {number} input.userId          ownership check via credential.user_id
   * @param {number} input.credId          credential.cred_id
   * @param {string} input.question        add-form #cred-security-question
   * @param {{ciphertext:number[], salt:number[], iv:number[]}} input.answerEncrypted
   *                                       CryptoUtils.encrypt(answer, masterKey)
   * @returns {Promise<DbResult & {sq_id?: number}>}
   */
  async addCredentialSecurityQuestion({ userId, credId, question, answerEncrypted }) {
    throw dbNotImplemented('addCredentialSecurityQuestion');
  },

  /**
   * Update a credential's editable fields (site, category, username/email,
   * notes, password). Changing encrypted_password fires trg_password_history.
   *
   * SQL      : queries #5 (notes), #6 (password + trigger), #11 (username/email)
   * UI       : panels/credentials.js · saveEditedCredential()  (replaces PUT /credentials)
   * Tables   : credential, username, site, category, passwordhistory (trigger)
   *
   * @param {Object} input
   * @param {number} input.userId       ownership check — the backend must verify
   * @param {number} input.credId       credential.cred_id
   * @param {string} [input.siteName]
   * @param {string} [input.category]
   * @param {string} [input.username]
   * @param {string} [input.email]
   * @param {string} [input.notes]
   * @param {{ciphertext:number[], salt:number[], iv:number[]}} [input.encryptedPassword]
   * @returns {Promise<DbResult>}
   */
  async updateCredential({ userId, credId, siteName, category, username, email, notes, encryptedPassword }) {
    throw dbNotImplemented('updateCredential');
  },

  /**
   * Update only the notes of a credential owned by the user.
   *
   * SQL      : query #5 — UPDATE credential SET notes = ? WHERE cred_id = ? AND user_id = ?
   * UI       : (subset of the edit flow — available as a targeted command)
   * Tables   : credential
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @param {string} input.notes
   * @returns {Promise<DbResult>}
   */
  async updateCredentialNotes({ userId, credId, notes }) {
    throw dbNotImplemented('updateCredentialNotes');
  },

  /**
   * Change only the credential password (the trg_password_history trigger
   * automatically inserts the old value into passwordhistory).
   *
   * SQL      : query #6 — UPDATE credential SET encrypted_password = ? ...
   * UI       : (subset of the edit flow — available as a targeted command)
   * Tables   : credential, passwordhistory (trigger)
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @param {{ciphertext:number[], salt:number[], iv:number[]}} input.encryptedPassword
   * @returns {Promise<DbResult>}
   */
  async updateCredentialPassword({ userId, credId, encryptedPassword }) {
    throw dbNotImplemented('updateCredentialPassword');
  },

  /**
   * Update the username/email row attached to a credential owned by the user.
   *
   * SQL      : query #11 — UPDATE username un JOIN credential c ... WHERE c.cred_id = ? AND c.user_id = ?
   * UI       : (subset of the edit flow — available as a targeted command)
   * Tables   : username, credential
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @param {string} input.username
   * @param {string} input.email
   * @returns {Promise<DbResult>}
   */
  async updateCredentialUsername({ userId, credId, username, email }) {
    throw dbNotImplemented('updateCredentialUsername');
  },

  /**
   * Delete a credential (and its username row) via the stored procedure.
   *
   * SQL      : query #13 — CALL delete_credential(user_id, cred_id)
   * UI       : panels/credentials.js · handleDeleteCredential()  (replaces DELETE /credentials/{id})
   * Tables   : credential, username, credentialsecurityquestion
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @returns {Promise<DbResult>}
   */
  async deleteCredential({ userId, credId }) {
    throw dbNotImplemented('deleteCredential');
  },

  /**
   * Password change history for one credential.
   *
   * SQL      : query #7 — passwordhistory ⋈ credential ⋈ site WHERE c.user_id = ? AND c.cred_id = ?
   * UI       : available for a "history" view (API_CONFIG.ENDPOINTS.PASSWORD_HISTORY)
   * Tables   : passwordhistory, credential, site
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @returns {Promise<DbResult & {history?: Array<{cred_id:number, site_name:string, date_changed:string, old_encrypted_password:string}>}>}
   */
  async getPasswordHistory({ userId, credId }) {
    throw dbNotImplemented('getPasswordHistory');
  },

  /**
   * Security questions attached to one credential (subtype of securityquestion).
   *
   * SQL      : query #10 — credentialsecurityquestion ⋈ securityquestion ⋈ credential ⋈ site
   * UI       : credential detail modal · loadCredentialSecurityQuestions()
   *            (POST /credentials/questions) — displays the question and lets
   *            the user check an answer client-side
   * Tables   : credentialsecurityquestion, securityquestion, credential, site
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {number} input.credId
   * @returns {Promise<DbResult & {questions?: Array<{sq_id:number, site_name:string, question:string, answer_encrypted:string}>}>}
   */
  async getCredentialSecurityQuestions({ userId, credId }) {
    throw dbNotImplemented('getCredentialSecurityQuestions');
  },

  // ==================== Lookups ====================

  /**
   * All categories for the filter chips + add form.
   *
   * SQL      : SELECT category_id, category_name FROM category ORDER BY category_name
   * UI       : panels/credentials.js · loadCategories()  (replaces GET /categories)
   * Tables   : category
   *
   * @returns {Promise<DbResult & {categories?: Array<{category_id:number, category_name:string}>}>}
   */
  async getCategories() {
    throw dbNotImplemented('getCategories');
  },

  /**
   * All sites for the add-credential dropdown.
   *
   * SQL      : SELECT site_id, name AS site_name FROM site ORDER BY name
   * UI       : panels/credentials.js · loadSites()  (replaces GET /sites)
   * Tables   : site
   *
   * @returns {Promise<DbResult & {sites?: Array<{site_id:number, site_name:string}>}>}
   */
  async getSites() {
    throw dbNotImplemented('getSites');
  },

  // ==================== Data / portability ====================

  /**
   * Export the user's vault (options Data tab + popup export button).
   *
   * SQL      : query #1 — build the export from the joined credential rows
   * UI       : options/options.js + popup/popup.js · exportCredentials()
   *            (replaces POST /credentials/export)
   * Tables   : credential, site, category, username
   *
   * @param {Object} input
   * @param {number} input.userId
   * @returns {Promise<DbResult & {exportData?: {
   *   app: string, exported_at: string,
   *   user: {username: string, email: string},
   *   credentials: Array<{site_name: string, url: string, category_name: string,
   *     username: string, email: string, encrypted_password: string, notes: string,
   *     created_at: string, updated_at: string, last_accessed: string}>
   * }}>}
   */
  async exportCredentials({ userId }) {
    throw dbNotImplemented('exportCredentials');
  },

  /**
   * Import credentials — call addCredential() for every item (query #12).
   *
   * SQL      : query #12 — CALL add_credential(...) per imported row
   * UI       : options/options.js · handleImport()  (replaces POST /credentials/import {importData})
   * Tables   : credential, site, username, category
   *
   * @param {Object} input
   * @param {number} input.userId
   * @param {Array<{site_name:string, username:string, email?:string,
   *   encrypted_password:string, site_url?:string, url?:string,
   *   category?:string, category_name?:string, notes?:string}>} input.importData
   * @returns {Promise<DbResult & {importedCount?: number}>}
   */
  async importCredentials({ userId, importData }) {
    throw dbNotImplemented('importCredentials');
  }
};

/* ============================================================================
 * Queries that are NOT UI functionality (documented for completeness)
 * ============================================================================
 *  #13, #15  Cleanup of test rows — not an app feature (do not wire to the UI).
 *  #16–#19   Subtype-conflict checks: a security question may not belong to
 *            both mastersecurityquestion and credentialsecurityquestion.
 *            The database raises error 1644; the app should surface it as a
 *            validation error instead of retrying.
 *  #20       Row-count verification used after testing.
 *
 * Adding a credential therefore must NOT reuse an existing sq_id across the
 * two question subtypes (queries 16–19 guard this in the database).
 * ========================================================================== */
