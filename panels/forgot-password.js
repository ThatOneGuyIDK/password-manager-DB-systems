/**
 * SecureVault - Forgot Password Logic
 * Handles password reset via security questions.
 *
 * Reset/key model:
 *   1. Verify security answers. The server returns a short-lived reset token
 *      and the *old* password hash (only after the answers pass).
 *   2. The client asks the server to generate the *new* password hash but not
 *      commit it yet.
 *   3. The client decrypts the local vault key with the old hash and re-encrypts
 *      it with the new hash. This happens before the DB password hash changes.
 *   4. The client confirms the reset; the server commits the new hash.
 *
 * If this device has no local vault key, reset still restores login access but
 * the user must enter their saved master key manually at the next login.
 */

let currentUsername = '';
let currentEmail = '';
let securityQuestions = [];
let resetContext = {
  token: null,
  oldPasswordHash: null,
  userId: null
};

// ==================== Initialization ====================

document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
});

/**
 * Setup event listeners for all forms
 */
function setupEventListeners() {
  // Step 1: Identity verification
  document.getElementById('identity-form').addEventListener('submit', handleIdentityVerification);

  // Step 2: Security questions
  document.getElementById('security-form').addEventListener('submit', handleSecurityAnswers);

  // Step 3: Reset password
  document.getElementById('reset-password-form').addEventListener('submit', handlePasswordReset);

  // New password strength indicator
  document.getElementById('new-master-password').addEventListener('input', handlePasswordStrength);

  // Go to login button
  document.getElementById('go-to-login').addEventListener('click', () => {
    window.location.href = 'login.html';
  });
}

// ==================== Step 1: Identity Verification ====================

/**
 * Handle identity verification form submission
 */
async function handleIdentityVerification(e) {
  e.preventDefault();

  currentUsername = document.getElementById('reset-username').value.trim();
  currentEmail = document.getElementById('reset-email').value.trim();

  if (!currentUsername || !currentEmail) {
    showToast('Please fill in all fields', 'error');
    return;
  }

  try {
    // Verify user exists and fetch security questions
    const data = await postJson(API_CONFIG.ENDPOINTS.FETCH_SECURITY_QUESTIONS, {
      username: currentUsername,
      email: currentEmail
    });

    if (data.success && data.questions && data.questions.length > 0) {
      securityQuestions = data.questions;
      renderSecurityQuestions();
      showStep('step-questions');
    } else {
      showToast(data.error || 'User not found or no security questions set', 'error');
    }
  } catch (error) {
    console.error('Identity verification failed:', error);
    showToast('Failed to verify identity', 'error');
  }
}

// ==================== Step 2: Security Questions ====================

/**
 * Render security questions dynamically
 */
function renderSecurityQuestions() {
  const container = document.getElementById('security-questions-list');
  container.innerHTML = '';

  securityQuestions.forEach((q, index) => {
    const item = document.createElement('div');
    item.className = 'security-question-item';

    const text = document.createElement('div');
    text.className = 'security-question-text';
    text.textContent = `${index + 1}. ${q.question}`;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input security-answer-input';
    input.dataset.sqId = q.sq_id;
    input.placeholder = 'Your answer';
    input.required = true;

    item.appendChild(text);
    item.appendChild(input);
    container.appendChild(item);
  });
}

/**
 * Handle security question answers submission
 */
async function handleSecurityAnswers(e) {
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

  if (answers.length === 0 || answers.length !== securityQuestions.length) {
    showToast('Please answer all security questions', 'error');
    return;
  }

  try {
    const data = await postJson(API_CONFIG.ENDPOINTS.VERIFY_SECURITY_ANSWERS, {
      username: currentUsername,
      email: currentEmail,
      answers: answers
    });

    if (!data.success) {
      showToast(data.error || 'Incorrect answers. Please try again.', 'error');
      return;
    }

    resetContext = {
      token: data.reset_token || data.resetToken || null,
      oldPasswordHash: data.old_password_hash || data.password_hash || null,
      userId: data.user_id ?? data.userId ?? null
    };

    if (!resetContext.token) {
      showToast('The server did not return a reset token. Please try again.', 'error');
      return;
    }

    showStep('step-reset');
  } catch (error) {
    console.error('Security verification failed:', error);
    showToast('Failed to verify answers', 'error');
  }
}

// ==================== Step 3: Reset Password ====================

/**
 * Handle password reset submission
 */
async function handlePasswordReset(e) {
  e.preventDefault();

  const newPassword = document.getElementById('new-master-password').value;
  const confirmPassword = document.getElementById('confirm-master-password').value;

  if (newPassword !== confirmPassword) {
    showToast('Passwords do not match', 'error');
    return;
  }

  if (newPassword.length < 8) {
    showToast('Password must be at least 8 characters', 'error');
    return;
  }

  if (!resetContext.token) {
    showToast('Your reset session expired. Please start again.', 'error');
    showStep('step-identity');
    return;
  }

  let previousVault = null;
  let rewrapWarning = '';
  let passwordCommitted = false;

  try {
    // Step A: ask the server for the new hash but do not commit it yet.
    const prepared = await postJson(API_CONFIG.ENDPOINTS.PREPARE_PASSWORD_RESET, {
      reset_token: resetContext.token,
      new_password: newPassword
    });

    if (!prepared.success) {
      showToast(prepared.error || 'Failed to prepare password reset', 'error');
      return;
    }

    // The server returns a signed commit token; confirm must use this token,
    // not the earlier security-answer token.
    const confirmToken = prepared.reset_token || prepared.resetToken || null;
    if (!confirmToken) {
      showToast('The server did not return a reset confirmation token.', 'error');
      return;
    }
    resetContext.token = confirmToken;

    const newPasswordHash = prepared.new_password_hash || prepared.password_hash || null;
    if (!newPasswordHash) {
      showToast('The server did not return the new verification data.', 'error');
      return;
    }

    // Step B: re-encrypt the local vault key before the DB hash is overwritten.
    const localVault = await SecureStorage.getLocalVault();

    if (localVault) {
      if (resetContext.userId === null) {
        showToast('The server did not identify the account. Password reset was cancelled.', 'error');
        return;
      }

      if (String(localVault.userId) !== String(resetContext.userId)) {
        showToast(
          'This device belongs to a different vault. Remove its local vault in Settings before resetting this account.',
          'error'
        );
        return;
      }

      if (!resetContext.oldPasswordHash) {
        showToast(
          'The server did not return the old verification data. Password reset was cancelled so the local vault key is not lost.',
          'error'
        );
        return;
      }

      const masterKey = await CryptoUtils.decrypt(
        localVault.wrappedKey,
        resetContext.oldPasswordHash
      );

      previousVault = localVault;
      await SecureStorage.saveWrappedVaultKey(
        localVault.userId,
        masterKey,
        newPasswordHash
      );
    } else {
      rewrapWarning = 'No local vault key was found. After the reset, enter your saved master key when you log in.';
    }

    // Step C: commit the new password hash only after local re-encryption.
    const confirmed = await postJson(API_CONFIG.ENDPOINTS.CONFIRM_PASSWORD_RESET, {
      reset_token: resetContext.token
    });

    if (!confirmed.success) {
      throw new Error(confirmed.error || 'Failed to confirm password reset');
    }

    passwordCommitted = true;
    resetContext.token = null;
  } catch (error) {
    console.error('Password reset failed:', error);

    // Roll back the local envelope so it still matches the old DB hash.
    if (previousVault && !passwordCommitted) {
      await SecureStorage.setLocalVault(previousVault);
    }

    showToast(error.message || 'Failed to reset password', 'error');
    return;
  }

  // Keep the encrypted local vault; only clear the server token and the
  // unlocked session key.
  await SecureStorage.clearSession();

  showStep('step-success');
  if (rewrapWarning) {
    showToast(rewrapWarning, 'info');
  }
}

/**
 * POST JSON without an authenticated session.
 */
async function postJson(endpoint, body) {
  const response = await fetch(`${API_CONFIG.BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return response.json();
}

/**
 * Handle password strength indicator
 */
function handlePasswordStrength(e) {
  const password = e.target.value;
  const strengthContainer = document.getElementById('reset-password-strength');
  const strengthFill = document.getElementById('reset-strength-fill');
  const strengthText = document.getElementById('reset-strength-text');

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

// ==================== Utility Functions ====================

/**
 * Show a specific step and hide others
 */
function showStep(stepId) {
  document.querySelectorAll('.reset-step').forEach(step => {
    step.classList.add('hidden');
  });
  document.getElementById(stepId).classList.remove('hidden');
}

/**
 * Show toast notification
 */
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
