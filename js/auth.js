const USERS_KEY = 'flarewebnet:demo-users:v1';
const SESSION_KEY = 'flarewebnet:demo-session:v1';
const AUDIT_KEY = 'flarewebnet:demo-audit:v1';

export const AUTH_KEYS = { users: USERS_KEY, session: SESSION_KEY, audit: AUDIT_KEY };

const ROLES = ['admin', 'sr_engineer', 'engineer', 'viewer'];

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function sha256Fallback(value) {
  const bytes = new TextEncoder().encode(String(value));
  const constants = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const data = new Uint8Array(paddedLength);
  data.set(bytes);
  data[bytes.length] = 0x80;

  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const words = new Uint32Array(64);
  const rotateRight = (value, count) => (value >>> count) | (value << (32 - count));

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const s0 = rotateRight(words[index - 15], 7) ^ rotateRight(words[index - 15], 18) ^ (words[index - 15] >>> 3);
      const s1 = rotateRight(words[index - 2], 17) ^ rotateRight(words[index - 2], 19) ^ (words[index - 2] >>> 10);
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = hash;
    for (let index = 0; index < 64; index += 1) {
      const sigma1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ ((~e) & g);
      const temp1 = (h + sigma1 + choose + constants[index] + words[index]) >>> 0;
      const sigma0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (sigma0 + majority) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  return hash.map(value => value.toString(16).padStart(8, '0')).join('');
}

export async function hashSecret(value) {
  const bytes = new TextEncoder().encode(String(value));
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(value);
}

function futureDate(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function ensureDemoData() {
  let users = getUsers();
  if (!users.some(user => user.email === 'admin@flarewebnet.demo')) {
    users.unshift({
      email: 'admin@flarewebnet.demo',
      role: 'admin',
      status: 'active',
      passwordHash: await hashSecret('johnie123J'),
      activationToken: null,
      tokenExpiresAt: null,
      temporaryKeyHash: null,
      mustChangePassword: false,
      expireDate: futureDate(3650),
      createdAt: new Date().toISOString()
    });
    saveUsers(users);
    addAudit('Demo administrator created', 'admin@flarewebnet.demo');
  }
  return users;
}

export function getUsers() {
  try {
    const value = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

export function effectiveStatus(user) {
  if (!user) return 'unknown';
  if (user.status === 'disabled') return 'disabled';
  if (user.expireDate && user.expireDate < new Date().toISOString().slice(0, 10)) return 'expired';
  return user.status;
}

export function findUser(email) {
  return getUsers().find(user => user.email === normalizeEmail(email));
}

export async function authenticate(email, secret, { adminOnly = false } = {}) {
  await ensureDemoData();
  const user = findUser(email);
  if (!user) return { ok: false, reason: 'unknown-user' };

  const status = effectiveStatus(user);
  if (status === 'pending') return { ok: false, reason: 'activation-required', user };
  if (status === 'disabled') return { ok: false, reason: 'disabled' };
  if (status === 'expired') return { ok: false, reason: 'expired' };
  if (adminOnly && user.role !== 'admin') return { ok: false, reason: 'admin-required' };

  const secretHash = await hashSecret(secret);
  if (user.mustChangePassword && secretHash === user.temporaryKeyHash) {
    return { ok: false, reason: 'password-change-required', user };
  }
  if (!user.passwordHash || secretHash !== user.passwordHash) {
    return { ok: false, reason: 'invalid-credentials' };
  }
  return { ok: true, user };
}

export function createSession(user, remember = false) {
  const session = {
    email: user.email,
    role: user.role,
    signedInAt: new Date().toISOString()
  };
  const target = remember ? localStorage : sessionStorage;
  const other = remember ? sessionStorage : localStorage;
  other.removeItem(SESSION_KEY);
  target.setItem(SESSION_KEY, JSON.stringify(session));
  addAudit('Signed in', user.email);
  return session;
}

export function getSession() {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const session = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
      if (session?.email) return session;
    } catch { /* ignore malformed demo data */ }
  }
  return null;
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
}

export function addAudit(action, subject, actor = getSession()?.email || 'system') {
  let audit = [];
  try { audit = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]'); } catch { /* empty */ }
  audit.unshift({ action, subject, actor, at: new Date().toISOString() });
  localStorage.setItem(AUDIT_KEY, JSON.stringify(audit.slice(0, 100)));
}

export function generateActivationToken() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `ACT-${[...bytes].map(value => chars[value % chars.length]).join('')}`;
}

export function generateTemporaryKey() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map(value => chars[value % chars.length]).join('');
}

export async function activateAccount(email, token, password) {
  const users = getUsers();
  const user = users.find(item => item.email === normalizeEmail(email));
  if (!user || user.status !== 'pending') return { ok: false, reason: 'not-pending' };
  if (String(token).trim().toUpperCase() !== user.activationToken) return { ok: false, reason: 'invalid-token' };
  if (user.tokenExpiresAt && new Date(user.tokenExpiresAt) < new Date()) return { ok: false, reason: 'token-expired' };

  user.passwordHash = await hashSecret(password);
  user.status = 'active';
  user.activationToken = null;
  user.tokenExpiresAt = null;
  saveUsers(users);
  addAudit('Account activated', user.email, user.email);
  return { ok: true, user };
}

export async function completePasswordReset(email, temporaryKey, password) {
  const users = getUsers();
  const user = users.find(item => item.email === normalizeEmail(email));
  if (!user || !user.mustChangePassword) return { ok: false, reason: 'reset-unavailable' };
  if (await hashSecret(temporaryKey) !== user.temporaryKeyHash) return { ok: false, reason: 'invalid-key' };
  user.passwordHash = await hashSecret(password);
  user.temporaryKeyHash = null;
  user.mustChangePassword = false;
  saveUsers(users);
  addAudit('Password changed', user.email, user.email);
  return { ok: true, user };
}

export function validateRole(role) {
  return ROLES.includes(role) ? role : 'engineer';
}
