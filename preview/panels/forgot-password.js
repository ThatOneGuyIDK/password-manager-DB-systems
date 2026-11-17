/**
 * SecureVault - Forgot Password Logic
 * Handles password reset via security questions
 */

let currentUsername = '';
let currentEmail = '';
let securityQuestions = [];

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
    const response = await fetch(
      `${API_CONFIG.BASE_URL}/auth/fetch-security-questions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: currentUsername, email: currentEmail })
      }
    );

    const data = await response.json();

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
    item.innerHTML = `
      <div class="security-question-text">${index + 1}. ${q.question}</div>
      <input type="text" class="form-input security-answer-input" 
             data-sq-id="${q.sq_id}" placeholder="Your answer" required>
    `;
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

  inputs.forEach(input => {
    if (!input.value.trim()) {
      showToast('Please answer all security questions', 'error');
      return;
    }
    answers.push({
      sq_id: parseInt(input.dataset.sqId),
      answer: input.value.trim()
    });
  });

  if (answers.length === 0) return;

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}/auth/verify-security-answers`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: currentUsername,
          email: currentEmail,
          answers: answers
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      showStep('step-reset');
    } else {
      showToast(data.error || 'Incorrect answers. Please try again.', 'error');
    }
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

  try {
    const response = await fetch(
      `${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.RESET_PASSWORD}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: currentUsername,
          email: currentEmail,
          new_password: newPassword
        })
      }
    );

    const data = await response.json();

    if (data.success) {
      showStep('step-success');
    } else {
      showToast(data.error || 'Failed to reset password', 'error');
    }
  } catch (error) {
    console.error('Password reset failed:', error);
    showToast('Failed to reset password', 'error');
  }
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

  strengthFill.style.width = `${strength}%`;
  strengthFill.style.backgroundColor = info.color;
  strengthText.textContent = info.label;
  strengthText.style.color = info.color;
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
