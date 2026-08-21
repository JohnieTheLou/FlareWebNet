import {
  addAudit,
  authenticate,
  clearSession,
  createSession,
  effectiveStatus,
  ensureDemoData,
  generateActivationToken,
  generateTemporaryKey,
  getSession,
  getUsers,
  hashSecret,
  normalizeEmail,
  saveUsers,
  validateRole
} from './auth.js';

const loginView = document.querySelector('#admin-login');
const appView = document.querySelector('#admin-app');
const loginForm = document.querySelector('#admin-login-form');
const loginStatus = document.querySelector('#admin-login-status');
const body = document.querySelector('#users-body');
const empty = document.querySelector('#empty-state');
const search = document.querySelector('#user-search');
const statusFilter = document.querySelector('#status-filter');
const userDialog = document.querySelector('#user-dialog');
const userForm = document.querySelector('#user-form');
const invitationDialog = document.querySelector('#invitation-dialog');
const deleteDialog = document.querySelector('#delete-dialog');
const resetDialog = document.querySelector('#reset-dialog');
let selectedEmail = null;

const roleNames = { admin: 'Admin', sr_engineer: 'Sr Engineer', engineer: 'Engineer', viewer: 'Viewer' };

function isoDate(days = 0) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

function selectedUser() {
  return getUsers().find(user => user.email === selectedEmail) || null;
}

function showApp() {
  loginView.hidden = true;
  appView.hidden = false;
  render();
}

function setActionState() {
  const user = selectedUser();
  for (const id of ['edit-user', 'reset-user', 'invite-user', 'delete-user']) {
    document.querySelector(`#${id}`).disabled = !user;
  }
  document.querySelector('#invite-user').disabled = !user?.activationToken;
  document.querySelector('#delete-user').disabled = !user || user.email === getSession()?.email;
}

function render() {
  const users = getUsers();
  const query = search.value.trim().toLowerCase();
  const filter = statusFilter.value;
  const visible = users.filter(user => {
    const status = effectiveStatus(user);
    return (filter === 'all' || status === filter) &&
      (!query || `${user.email} ${roleNames[user.role]} ${status}`.toLowerCase().includes(query));
  });

  body.replaceChildren(...visible.map(user => {
    const row = document.createElement('tr');
    const status = effectiveStatus(user);
    row.dataset.email = user.email;
    row.classList.toggle('selected', user.email === selectedEmail);
    row.innerHTML = `
      <td>${user.email}</td>
      <td><span class="role-label">${roleNames[user.role] || user.role}</span></td>
      <td><span class="status-badge status-${status}">${status}</span></td>
      <td>${user.expireDate || '—'}</td>
      <td>${new Date(user.createdAt).toLocaleDateString()}</td>`;
    row.addEventListener('click', () => {
      selectedEmail = selectedEmail === user.email ? null : user.email;
      render();
    });
    return row;
  }));
  empty.hidden = visible.length > 0;

  const statuses = users.map(effectiveStatus);
  document.querySelector('#metric-total').textContent = users.length;
  document.querySelector('#metric-active').textContent = statuses.filter(value => value === 'active').length;
  document.querySelector('#metric-pending').textContent = statuses.filter(value => value === 'pending').length;
  document.querySelector('#metric-attention').textContent = statuses.filter(value => ['disabled', 'expired'].includes(value)).length;
  setActionState();
}

function openUserDialog(user = null) {
  userForm.reset();
  document.querySelector('#user-form-status').textContent = '';
  document.querySelector('#original-email').value = user?.email || '';
  document.querySelector('#user-dialog-title').textContent = user ? 'Edit user' : 'Provision user';
  document.querySelector('#user-email').value = user?.email || '';
  document.querySelector('#user-email').disabled = Boolean(user);
  document.querySelector('#user-role').value = user?.role || 'engineer';
  document.querySelector('#user-status').value = user?.status || 'pending';
  document.querySelector('#user-expiry').value = user?.expireDate || isoDate(90);
  userDialog.showModal();
}

function invitationMessage(user) {
  return `Welcome to FlareWebNet.\n\nYour account: ${user.email}\nActivation code: ${user.activationToken}\nLicense expiration: ${user.expireDate}\n\nOpen FlareWebNet, enter your email, and follow the activation screen to create your password.`;
}

function showInvitation(user) {
  const message = invitationMessage(user);
  document.querySelector('#invite-email').textContent = user.email;
  document.querySelector('#invite-code').textContent = user.activationToken;
  document.querySelector('#invite-message').value = message;
  document.querySelector('#mailto-invite').href = `mailto:${encodeURIComponent(user.email)}?subject=${encodeURIComponent('Your FlareWebNet invitation')}&body=${encodeURIComponent(message)}`;
  invitationDialog.showModal();
}

await ensureDemoData();
const session = getSession();
if (session?.role === 'admin') showApp();

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  loginStatus.textContent = 'Checking Administrator access…';
  const result = await authenticate(
    document.querySelector('#admin-email').value,
    document.querySelector('#admin-password').value,
    { adminOnly: true }
  );
  if (!result.ok) {
    loginStatus.textContent = result.reason === 'admin-required'
      ? 'This account does not have Administrator authority.'
      : 'Administrator email or password is incorrect.';
    return;
  }
  createSession(result.user, false);
  showApp();
});

document.querySelector('#admin-sign-out').addEventListener('click', () => { clearSession(); location.reload(); });
search.addEventListener('input', render);
statusFilter.addEventListener('change', render);
document.querySelector('#new-user').addEventListener('click', () => openUserDialog());
document.querySelector('#edit-user').addEventListener('click', () => openUserDialog(selectedUser()));

document.querySelectorAll('[data-days]').forEach(button => button.addEventListener('click', () => {
  document.querySelector('#user-expiry').value = isoDate(Number(button.dataset.days));
}));

userForm.addEventListener('submit', event => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  const users = getUsers();
  const original = document.querySelector('#original-email').value;
  const email = normalizeEmail(document.querySelector('#user-email').value);
  const existing = users.find(user => user.email === email);
  const status = document.querySelector('#user-status').value;

  if (!original && existing) {
    document.querySelector('#user-form-status').textContent = 'A user with this email already exists.';
    return;
  }

  if (original) {
    const user = users.find(item => item.email === original);
    user.role = validateRole(document.querySelector('#user-role').value);
    user.status = status;
    user.expireDate = document.querySelector('#user-expiry').value;
    addAudit('User updated', user.email);
  } else {
    const activationToken = generateActivationToken();
    const tokenExpiry = new Date();
    tokenExpiry.setDate(tokenExpiry.getDate() + 7);
    users.push({
      email,
      role: validateRole(document.querySelector('#user-role').value),
      status: 'pending',
      passwordHash: null,
      activationToken,
      tokenExpiresAt: tokenExpiry.toISOString(),
      temporaryKeyHash: null,
      mustChangePassword: false,
      expireDate: document.querySelector('#user-expiry').value,
      createdAt: new Date().toISOString()
    });
    selectedEmail = email;
    addAudit('User provisioned', email);
  }
  saveUsers(users);
  userDialog.close();
  render();
  if (!original) showInvitation(selectedUser());
});

document.querySelector('#invite-user').addEventListener('click', () => showInvitation(selectedUser()));
document.querySelector('#copy-code').addEventListener('click', () => navigator.clipboard.writeText(document.querySelector('#invite-code').textContent));
document.querySelector('#copy-message').addEventListener('click', () => navigator.clipboard.writeText(document.querySelector('#invite-message').value));

document.querySelector('#reset-user').addEventListener('click', async () => {
  const users = getUsers();
  const user = users.find(item => item.email === selectedEmail);
  const key = generateTemporaryKey();
  user.temporaryKeyHash = await hashSecret(key);
  user.mustChangePassword = true;
  user.status = 'active';
  saveUsers(users);
  addAudit('Temporary password generated', user.email);
  document.querySelector('#temporary-key').textContent = key;
  resetDialog.showModal();
  render();
});
document.querySelector('#copy-temporary-key').addEventListener('click', () => navigator.clipboard.writeText(document.querySelector('#temporary-key').textContent));

document.querySelector('#delete-user').addEventListener('click', () => {
  document.querySelector('#delete-email-label').textContent = selectedEmail;
  document.querySelector('#delete-confirmation').value = '';
  document.querySelector('#confirm-delete').disabled = true;
  deleteDialog.showModal();
});
document.querySelector('#delete-confirmation').addEventListener('input', event => {
  document.querySelector('#confirm-delete').disabled = event.target.value !== selectedEmail;
});
document.querySelector('#delete-form').addEventListener('submit', event => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  if (document.querySelector('#delete-confirmation').value !== selectedEmail) return;
  const deleted = selectedEmail;
  saveUsers(getUsers().filter(user => user.email !== deleted));
  addAudit('User deleted', deleted);
  selectedEmail = null;
  deleteDialog.close();
  render();
});

