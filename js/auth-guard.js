(function guardFlareWebNet() {
  const SESSION_KEY = 'flarewebnet:demo-session:v1';
  const USERS_KEY = 'flarewebnet:demo-users:v1';

  function read(storage, key) {
    try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
  }

  const session = read(sessionStorage, SESSION_KEY) || read(localStorage, SESSION_KEY);
  const users = read(localStorage, USERS_KEY) || [];
  const user = users.find(item => item.email === session?.email);
  const today = new Date().toISOString().slice(0, 10);
  const invalid = !session || !user || user.status !== 'active' ||
    user.status === 'disabled' || (user.expireDate && user.expireDate < today);

  if (invalid) {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
    const next = `${location.pathname}${location.search}`;
    location.replace(`login.html?next=${encodeURIComponent(next)}`);
    return;
  }

  const permissions = {
    canRead: true,
    canWrite: user.role !== 'viewer',
    canImport: user.role === 'admin' || user.role === 'sr_engineer',
    canAdmin: user.role === 'admin'
  };

  window.FlareWebNetSession = { email: user.email, role: user.role };
  window.FlareWebNetPermissions = Object.freeze(permissions);
  document.documentElement.dataset.authRole = user.role;

  window.addEventListener('DOMContentLoaded', () => {
    const account = document.createElement('button');
    account.type = 'button';
    account.className = 'flare-account-button';
    account.title = `${user.email} · ${user.role.replace('_', ' ')} · Click to sign out`;
    account.setAttribute('aria-label', `Signed in as ${user.email}. Sign out`);
    account.textContent = user.email.slice(0, 1).toUpperCase();
    account.addEventListener('click', async () => {
      const requestSignOut = window.FlareWebNetRequestSignOut;
      if (typeof requestSignOut === 'function' && !await requestSignOut()) return;
      if (typeof requestSignOut !== 'function' && !confirm(`Sign out ${user.email}?`)) return;
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
      location.replace('login.html');
    });
    document.body.append(account);
    const accountStyle = document.createElement('style');
    accountStyle.textContent = `
      .flare-account-button{position:fixed;top:14px;right:14px;z-index:10000;width:38px;height:38px;border:1px solid rgba(255,255,255,.7);border-radius:50%;background:linear-gradient(145deg,#ef1717,#970000);box-shadow:0 7px 20px rgba(120,0,0,.3);color:#fff;font:800 15px system-ui;cursor:pointer}
      .flare-account-button:hover{transform:translateY(-1px);box-shadow:0 9px 25px rgba(120,0,0,.38)}
      #zoom-controller{right:64px}
    `;
    if (!permissions.canImport) {
      accountStyle.textContent += `
        #btn-project-import,
        #flarenet-import-dialog,
        #flarenet-import-progress-dialog { display:none !important; }
      `;
    }
    document.head.append(accountStyle);
  });

  if (!permissions.canImport) {
    const blockImport = event => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('#btn-project-import,#flarenet-import-form')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    document.addEventListener('click', blockImport, true);
    document.addEventListener('submit', blockImport, true);
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'i') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }

  if (user.role === 'viewer') {
    document.documentElement.classList.add('viewer-mode');
    const editingSelector = '.node,.wire-hit,.canvas-annotation,#model-palette,#shape-editor,#quick-access-toolbar';
    window.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `
        .viewer-mode #model-palette,
        .viewer-mode #shape-editor,
        .viewer-mode #quick-access-toolbar,
        .viewer-mode [data-mode="draw"],
        .viewer-mode [data-mode="shape"] { display:none !important; }
      `;
      document.head.append(style);
      document.body.dataset.viewerMode = 'true';
    });
    document.addEventListener('keydown', event => {
      if (['Delete', 'Backspace'].includes(event.key) || ((event.ctrlKey || event.metaKey) && 'xvd'.includes(event.key.toLowerCase()))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    document.addEventListener('contextmenu', event => {
      if (event.target.closest(editingSelector)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    document.addEventListener('mousedown', event => {
      if (event.target.closest(editingSelector)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }
})();
