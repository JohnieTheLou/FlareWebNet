import {
  activateAccount,
  authenticate,
  completePasswordReset,
  createSession,
  ensureDemoData,
  findUser,
  getSession
} from './auth.js';

const root = document.documentElement;
const form = document.querySelector('#login-form');
const emailInput = document.querySelector('#email');
const passwordInput = document.querySelector('#password');
const emailError = document.querySelector('#email-error');
const passwordError = document.querySelector('#password-error');
const passwordToggle = document.querySelector('#toggle-password');
const themeToggle = document.querySelector('#theme-toggle');
const signInButton = document.querySelector('#sign-in-button');
const buttonLabel = signInButton?.querySelector('.button-label');
const formStatus = document.querySelector('#form-status');
const forgotPassword = document.querySelector('#forgot-password');
const rememberRow = document.querySelector('.remember-row');
const passwordGroup = passwordInput?.closest('.field-group');
const THEME_KEY = 'flarewebnet:theme';
let pendingUser = null;

function destination() {
  const requested = new URLSearchParams(location.search).get('next');
  return requested && requested.startsWith('/') ? requested : './';
}

function setTheme(theme) {
  root.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content',
    theme === 'dark' ? '#0c0e13' : '#a90000'
  );
  const next = theme === 'dark' ? 'light' : 'dark';
  themeToggle?.setAttribute('aria-label', `Switch to ${next} mode`);
  if (themeToggle) themeToggle.title = `Switch to ${next} mode`;
}

function initialTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function setError(input, element, message) {
  input.closest('.input-wrap')?.classList.toggle('invalid', Boolean(message));
  input.setAttribute('aria-invalid', String(Boolean(message)));
  element.textContent = message;
}

function validEmail() {
  const value = emailInput.value.trim();
  const message = !value ? 'Enter your work email.' : (!emailInput.validity.valid ? 'Enter a valid email address.' : '');
  setError(emailInput, emailError, message);
  return !message;
}

function validPassword() {
  const message = passwordInput.value ? '' : 'Enter your password.';
  setError(passwordInput, passwordError, message);
  return !message;
}

function refreshPendingState() {
  pendingUser = emailInput.validity.valid ? findUser(emailInput.value) : null;
  const activation = pendingUser?.status === 'pending';
  passwordGroup?.toggleAttribute('hidden', activation);
  rememberRow?.toggleAttribute('hidden', activation);
  if (buttonLabel) buttonLabel.textContent = activation ? 'Continue to activation' : 'Sign in';
  if (activation) setError(passwordInput, passwordError, '');
}

function setBusy(busy, label = 'Signing in') {
  signInButton.disabled = busy;
  signInButton.classList.toggle('loading', busy);
  if (buttonLabel) buttonLabel.textContent = busy ? label : (pendingUser?.status === 'pending' ? 'Continue to activation' : 'Sign in');
}

function showStatus(message, state = '') {
  formStatus.textContent = message;
  formStatus.className = `form-status${state ? ` ${state}` : ''}`;
  formStatus.setAttribute('role', state === 'error' ? 'alert' : 'status');
  formStatus.setAttribute('aria-live', state === 'error' ? 'assertive' : 'polite');
}

function clearStatus() {
  showStatus('');
  emailInput.closest('.input-wrap')?.classList.remove('invalid');
  passwordInput.closest('.input-wrap')?.classList.remove('invalid');
}

function showCredentialSetup({ reset = false, temporaryKey = '' } = {}) {
  const email = emailInput.value.trim().toLowerCase();
  const title = document.querySelector('#login-title');
  title.textContent = reset ? 'Change your temporary password' : 'Activate your account';
  title.nextElementSibling.textContent = reset
    ? 'Enter the temporary key and choose a permanent password.'
    : 'Enter your invitation code and choose your password.';

  form.innerHTML = `
    <div class="field-group">
      <label for="setup-code">${reset ? 'Temporary key' : 'Activation code'}</label>
      <div class="input-wrap"><input id="setup-code" autocomplete="one-time-code" value="${temporaryKey}" placeholder="${reset ? 'Temporary key' : 'ACT-XXXXXX'}" required></div>
    </div>
    <div class="field-group">
      <label for="new-password">New password</label>
      <div class="input-wrap"><input id="new-password" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters" required></div>
    </div>
    <div class="field-group">
      <label for="confirm-password">Confirm password</label>
      <div class="input-wrap"><input id="confirm-password" type="password" autocomplete="new-password" minlength="8" placeholder="Repeat your password" required></div>
    </div>
    <button class="sign-in-button" type="submit"><span class="button-label">${reset ? 'Change password' : 'Activate account'}</span></button>
    <p id="setup-status" class="form-status" role="status" aria-live="polite"></p>
    <button id="back-to-login" class="text-button setup-back" type="button">Back to sign in</button>`;

  form.querySelector('#back-to-login').addEventListener('click', () => location.reload());
  form.onsubmit = async event => {
    event.preventDefault();
    const code = form.querySelector('#setup-code').value.trim();
    const password = form.querySelector('#new-password').value;
    const confirm = form.querySelector('#confirm-password').value;
    const status = form.querySelector('#setup-status');
    if (password.length < 8) {
      status.textContent = 'Use at least 8 characters.';
      return;
    }
    if (password !== confirm) {
      status.textContent = 'The passwords do not match.';
      return;
    }
    const result = reset
      ? await completePasswordReset(email, code, password)
      : await activateAccount(email, code, password);
    if (!result.ok) {
      status.textContent = reset ? 'The temporary key is invalid.' : 'The activation code is invalid or expired.';
      return;
    }
    createSession(result.user, true);
    status.textContent = 'Account ready. Opening FlareWebNet…';
    status.classList.add('success');
    setTimeout(() => location.replace(destination()), 450);
  };
}

setTheme(initialTheme());
themeToggle?.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'));

await ensureDemoData();
if (getSession()) location.replace(destination());
passwordToggle?.addEventListener('click', () => {
  const reveal = passwordInput.type === 'password';
  passwordInput.type = reveal ? 'text' : 'password';
  passwordToggle.setAttribute('aria-pressed', String(reveal));
  passwordToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
});

emailInput.addEventListener('blur', () => { validEmail(); refreshPendingState(); });
emailInput.addEventListener('input', () => { clearStatus(); refreshPendingState(); });
passwordInput.addEventListener('input', clearStatus);

forgotPassword?.addEventListener('click', () => {
  showStatus('For this demo, ask an administrator to generate a temporary key from /admin/.');
});

form.onsubmit = async event => {
  event.preventDefault();
  if (!validEmail()) return emailInput.focus();
  refreshPendingState();
  if (pendingUser?.status === 'pending') return showCredentialSetup();
  if (!validPassword()) return passwordInput.focus();

  setBusy(true);
  const result = await authenticate(emailInput.value, passwordInput.value);
  if (result.reason === 'password-change-required') {
    setBusy(false);
    return showCredentialSetup({ reset: true, temporaryKey: passwordInput.value });
  }
  if (!result.ok) {
    const messages = {
      'disabled': 'This account is disabled. Contact your administrator.',
      'expired': 'This account license has expired.',
      'unknown-user': 'No FlareWebNet account was found for this email.',
      'invalid-credentials': 'The email or password is incorrect.'
    };
    showStatus(messages[result.reason] || 'Unable to sign in.', 'error');
    if (result.reason === 'unknown-user' || result.reason === 'invalid-credentials') {
      emailInput.closest('.input-wrap')?.classList.add('invalid');
      passwordInput.closest('.input-wrap')?.classList.add('invalid');
    }
    setBusy(false);
    return;
  }
  createSession(result.user, document.querySelector('#remember')?.checked);
  showStatus('Signed in. Opening FlareWebNet…', 'success');
  setTimeout(() => location.replace(destination()), 350);
};

