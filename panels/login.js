/**
 * SecureVault - Login Panel Logic
 * Handles user authentication and session management
 */

document.addEventListener('DOMContentLoaded', () => {
  // Check if user is already logged in
  checkAuthStatus();
  
  // Setup event listeners
  setupEventListeners();
});

/**
 * Check if user has an active session
 */
async function checkAuthStatus() {
  const session = await SecureStorage.getSession();
  if (session && session.isLoggedIn) {
    // Redirect to credentials panel
    window.location.href = 'credentials.html';
  }
}

/**
 * Setup all event listeners for login panel
 */
function setupEventListeners() {
  // Login form submission
  document.getElementById('login-form').addEventListener('submit', handleLogin);
  
  // Toggle password visibility
  document.getElementById('toggle-password').addEventListener('click', togglePasswordVisibility);
  
  // Forgot password link
  document.getElementById('forgot-password-link').addEventListener('click', handleForgotPassword);
  
  // Show registration modal
  document.getElementById('show-register-btn').addEventListener('click', showRegisterModal);
  
  // Close registration modal
  document.getElementById('close-register-modal').addEventListener('click', hideRegisterModal);
  document.getElementById('cancel-register').addEventListener('click', hideRegisterModal);
  
  // Submit registration form
  document.getElementById('submit-register').addEventListener('click', handleRegister);
  
  // Close modal on overlay click
  document.getElementById('register-modal').addEventListener('click', (e) => {
    if (e.target.id === 'register-modal') {
      hideRegisterModal();
    }
  });
}

/**
 * Handle login form submission
 */
async function handleLogin(e) {
  e.preventDefault();
  
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const rememberMe = document.getElementById('remember-me').checked;
  
  if (!username || !password) {
    showLoginMessage('Please enter both username and password', 'error');
    return;
  }
  
  // Show loading state
  setLoadingState(true);
  
  try {
    // Call API to authenticate
    const result = await authenticateUser(username, password);
    
    if (result.success) {
      // Store session data
      await SecureStorage.setSession({
        isLoggedIn: true,
        userId: result.userId,
        username: result.username,
        loginTime: Date.now(),
        rememberMe: rememberMe
      });
      
      // Show success message
      showLoginMessage('Login successful!', 'success');
      
      // Redirect to credentials panel after brief delay
      setTimeout(() => {
        window.location.href = 'credentials.html';
      }, 1000);
    } else {
      showLoginMessage(result.error || 'Invalid username or password', 'error');
      setLoadingState(false);
    }
  } catch (error) {
    console.error('Login error:', error);
    showLoginMessage('Connection error. Please try again.', 'error');
    setLoadingState(false);
  }
}

/**
 * Authenticate user against the database
 */
async function authenticateUser(username, password) {
  try {
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.LOGIN}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ username, password })
    });
    
    const result = await response.json();
    
    if (result.success) {
      return {
        success: true,
        userId: result.user_id,
        username: result.username
      };
    } else {
      return {
        success: false,
        error: result.error || 'Authentication failed'
      };
    }
  } catch (error) {
    console.error('API call failed:', error);
    throw error;
  }
}

/**
 * Toggle password field visibility
 */
function togglePasswordVisibility() {
  const passwordInput = document.getElementById('password');
  const toggleBtn = document.getElementById('toggle-password');
  
  if (passwordInput.type === 'password') {
    passwordInput.type = 'text';
    toggleBtn.textContent = '🙈';
  } else {
    passwordInput.type = 'password';
    toggleBtn.textContent = '👁️';
  }
}

/**
 * Show/hide login message
 */
function showLoginMessage(message, type) {
  const messageEl = document.getElementById('login-message');
  messageEl.textContent = message;
  messageEl.className = `login-message ${type}`;
  messageEl.classList.remove('hidden');
  
  // Auto-hide after 5 seconds
  setTimeout(() => {
    messageEl.classList.add('hidden');
  }, 5000);
}

/**
 * Set loading state for login button
 */
function setLoadingState(isLoading) {
  const btn = document.getElementById('login-btn');
  const btnText = btn.querySelector('.btn-text');
  const btnLoading = btn.querySelector('.btn-loading');
  
  if (isLoading) {
    btn.disabled = true;
    btnText.classList.add('hidden');
    btnLoading.classList.remove('hidden');
  } else {
    btn.disabled = false;
    btnText.classList.remove('hidden');
    btnLoading.classList.add('hidden');
  }
}

/**
 * Show registration modal
 */
function showRegisterModal() {
  document.getElementById('register-modal').classList.remove('hidden');
}

/**
 * Hide registration modal
 */
function hideRegisterModal() {
  document.getElementById('register-modal').classList.add('hidden');
  document.getElementById('register-form').reset();
}

/**
 * Handle registration form submission
 */
async function handleRegister(e) {
  e.preventDefault();
  
  const username = document.getElementById('reg-username').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirmPassword = document.getElementById('reg-confirm-password').value;
  const securityQuestion = document.getElementById('reg-security-question').value;
  const securityAnswer = document.getElementById('reg-security-answer').value.trim();
  
  // Validation
  if (!username || !email || !password || !confirmPassword || !securityQuestion || !securityAnswer) {
    alert('Please fill in all fields');
    return;
  }
  
  if (password !== confirmPassword) {
    alert('Passwords do not match');
    return;
  }
  
  if (password.length < 8) {
    alert('Password must be at least 8 characters long');
    return;
  }
  
  try {
    const result = await registerUser({
      username,
      email,
      password,
      securityQuestion,
      securityAnswer
    });
    
    if (result.success) {
      alert('Account created successfully! You can now login.');
      hideRegisterModal();
      document.getElementById('username').value = username;
      document.getElementById('password').focus();
    } else {
      alert(result.error || 'Registration failed');
    }
  } catch (error) {
    console.error('Registration error:', error);
    alert('Registration failed. Please try again.');
  }
}

/**
 * Register new user
 */
async function registerUser(userData) {
  try {
    const response = await fetch(`${API_CONFIG.BASE_URL}${API_CONFIG.ENDPOINTS.REGISTER}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(userData)
    });
    
    return await response.json();
  } catch (error) {
    console.error('Registration API error:', error);
    throw error;
  }
}

/**
 * Handle forgot password flow
 */
function handleForgotPassword(e) {
  e.preventDefault();
  // Redirect to the reset password page
  window.location.href = 'forgot-password.html';
}

// Export for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    handleLogin,
    authenticateUser,
    registerUser,
    togglePasswordVisibility
  };
}
