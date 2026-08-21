export function initSidebarMenu({ onNew, onOpen, onOpenSample, onImport, onSave, onClose }) {
  const sidebar = document.querySelector('#app-sidebar');
  const panel = document.querySelector('#sidebar-panel');
  const logoButton = document.querySelector('#btn-sidebar-logo');
  const toggleButton = document.querySelector('#btn-sidebar-toggle');
  const sidebarTitle = document.querySelector('#sidebar-file-name');
  const sidebarTrigger = document.querySelector('.sidebar-trigger');
  const optionButton = document.querySelector('#btn-project-option');
  const optionSubmenu = document.querySelector('#sidebar-option-submenu');
  const accessibilityToggle = document.querySelector('#accessibility-mode-toggle');
  const saveDialog = document.querySelector('#save-dialog');
  const saveFileName = document.querySelector('#save-file-name');
  const newButton = document.querySelector('#btn-project-new');
  const openButton = document.querySelector('#btn-project-open');
  const openSubmenu = document.querySelector('#sidebar-open-submenu');
  const openFileButton = document.querySelector('#btn-open-file');
  const openSampleButton = document.querySelector('#btn-open-sample');
  const saveButton = document.querySelector('#btn-project-save');
  const closeButton = document.querySelector('#btn-project-close');
  const fileInput = document.querySelector('#project-file-input');
  const status = document.querySelector('.sidebar-project-status');
  const statusName = document.querySelector('#project-status-name');
  const message = document.querySelector('#project-action-message');

  const ACCESSIBILITY_STORAGE_KEY = 'flarewebnet-accessibility-mode';
  const DEFAULT_COLLAPSED_WIDTH = 270;
  const TITLE_BREATHING_ROOM = 18;

  let expanded = false;
  let openExpanded = false;
  let optionsExpanded = false;
  let projectOpen = true;

  function createImportControls() {
    const actions = panel?.querySelector('.sidebar-actions');
    const openGroup = openButton?.closest('.sidebar-option-group');
    if (!actions || !openGroup) return {};

    let importButton = document.querySelector('#btn-project-import');
    if (!importButton) {
      importButton = document.createElement('button');
      importButton.id = 'btn-project-import';
      importButton.className = 'sidebar-action';
      importButton.type = 'button';
      importButton.innerHTML = `
        <span class="sidebar-action-icon" aria-hidden="true">
          <img src="ImageSource/ImportIcon.png" alt="">
        </span>
        <span><strong>Import</strong><small>Import a FlareNet XML flowsheet</small></span>
        <kbd>Ctrl+I</kbd>`;
      openGroup.insertAdjacentElement('afterend', importButton);
    }

    const importDialog = document.createElement('dialog');
    importDialog.id = 'flarenet-import-dialog';
    importDialog.className = 'confirmation-dialog';
    importDialog.setAttribute('aria-labelledby', 'flarenet-import-title');
    importDialog.innerHTML = `
      <form id="flarenet-import-form">
        <h2 id="flarenet-import-title">Import FlareNet XML</h2>
        <p>Choose a FlareNet flowsheet XML file. Only .xml files are accepted.</p>
        <label style="display:grid;gap:7px;margin-top:16px;font-size:.78rem;font-weight:800">
          XML file
          <input id="flarenet-import-file" type="file"
                 accept=".xml,application/xml,text/xml"
                 style="width:100%;padding:8px;border:1px solid var(--border-color);border-radius:7px;background:var(--bg-secondary);color:var(--text-main)">
        </label>
        <div class="confirmation-actions">
          <button id="flarenet-import-cancel" class="confirmation-button secondary" type="button">Cancel</button>
          <button id="flarenet-import-confirm" class="confirmation-button" type="submit" disabled>Import</button>
        </div>
      </form>`;
    document.body.append(importDialog);

    const progressDialog = document.createElement('dialog');
    progressDialog.id = 'flarenet-import-progress-dialog';
    progressDialog.className = 'confirmation-dialog';
    progressDialog.setAttribute('aria-labelledby', 'flarenet-import-progress-title');
    progressDialog.innerHTML = `
      <form>
        <h2 id="flarenet-import-progress-title">Importing FlareNet flowsheet</h2>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px">
          <p id="flarenet-import-progress-message" role="status" aria-live="polite">Preparing import…</p>
          <strong id="flarenet-import-progress-percent" style="font-size:.82rem;white-space:nowrap">0%</strong>
        </div>
        <progress id="flarenet-import-progress" max="100" value="0"
                  style="display:block;width:100%;height:14px;accent-color:var(--accent)"></progress>
      </form>`;
    document.body.append(progressDialog);
    progressDialog.addEventListener('cancel', event => event.preventDefault());

    const warningDialog = document.createElement('dialog');
    warningDialog.id = 'flarenet-import-warning-dialog';
    warningDialog.className = 'confirmation-dialog';
    warningDialog.setAttribute('aria-labelledby', 'flarenet-import-warning-title');
    warningDialog.innerHTML = `
      <form method="dialog">
        <h2 id="flarenet-import-warning-title" style="color:#b91c1c">Import warning</h2>
        <p id="flarenet-import-warning-message"></p>
        <div class="confirmation-actions">
          <button class="confirmation-button danger" value="close" autofocus>Close</button>
        </div>
      </form>`;
    document.body.append(warningDialog);

    return {
      importButton,
      importDialog,
      importForm: importDialog.querySelector('#flarenet-import-form'),
      importFileInput: importDialog.querySelector('#flarenet-import-file'),
      importConfirmButton: importDialog.querySelector('#flarenet-import-confirm'),
      importCancelButton: importDialog.querySelector('#flarenet-import-cancel'),
      progressDialog,
      progressBar: progressDialog.querySelector('#flarenet-import-progress'),
      progressPercent: progressDialog.querySelector('#flarenet-import-progress-percent'),
      progressMessage: progressDialog.querySelector('#flarenet-import-progress-message'),
      warningDialog,
      warningMessage: warningDialog.querySelector('#flarenet-import-warning-message')
    };
  }

  const importControls = createImportControls();

  function updateCollapsedWidth() {
    if (expanded) return;
    const triggerWidth = sidebarTrigger.getBoundingClientRect().width;
    const titleBoxWidth = sidebarTitle.getBoundingClientRect().width;
    const fixedWidth = triggerWidth - titleBoxWidth;
    const requiredWidth = fixedWidth + sidebarTitle.scrollWidth + TITLE_BREATHING_ROOM;
    const sidebarLeft = sidebar.getBoundingClientRect().left;
    const viewportLimit = Math.max(DEFAULT_COLLAPSED_WIDTH, window.innerWidth - sidebarLeft - 16);
    const requestedWidth = Math.max(
      DEFAULT_COLLAPSED_WIDTH,
      Math.min(viewportLimit, Math.ceil(requiredWidth))
    );
    sidebar.style.setProperty('--collapsed-sidebar-width', requestedWidth + 'px');
  }

  function setOpenExpanded(value) {
    openExpanded = value;
    openButton.setAttribute('aria-expanded', String(openExpanded));
    openSubmenu.hidden = !openExpanded;
    if (openExpanded && optionsExpanded) setOptionsExpanded(false);
  }

  function setOptionsExpanded(value) {
    optionsExpanded = value;
    optionButton.setAttribute('aria-expanded', String(optionsExpanded));
    optionSubmenu.hidden = !optionsExpanded;
    if (optionsExpanded && openExpanded) setOpenExpanded(false);
  }

  function applyAccessibilityMode(enabled, persist = true) {
    if (enabled) document.documentElement.dataset.accessibility = 'true';
    else delete document.documentElement.dataset.accessibility;
    accessibilityToggle.checked = enabled;
    accessibilityToggle.setAttribute('aria-checked', String(enabled));
    requestAnimationFrame(updateCollapsedWidth);
    if (persist) {
      try {
        localStorage.setItem(ACCESSIBILITY_STORAGE_KEY, String(enabled));
      } catch {}
    }
  }

  function renderExpandedState() {
    if (!expanded) {
      setOpenExpanded(false);
      setOptionsExpanded(false);
    }
    sidebar.classList.toggle('expanded', expanded);
    panel.hidden = !expanded;
    [logoButton, toggleButton].forEach(button => {
      button.setAttribute('aria-expanded', String(expanded));
      button.setAttribute('aria-label', expanded ? 'Collapse menu' : 'Expand menu');
    });
    if (!expanded) requestAnimationFrame(updateCollapsedWidth);
  }

  function toggleMenu() {
    expanded = !expanded;
    renderExpandedState();
  }

  function showMessage(text = '') {
    message.textContent = text;
    message.hidden = !text;
  }

  function setProjectState(name, isOpen = true) {
    projectOpen = isOpen;
    statusName.textContent = name;
    sidebarTitle.textContent = name;
    sidebarTitle.title = name;
    updateCollapsedWidth();
    status.classList.toggle('closed', !isOpen);
    saveButton.disabled = !isOpen;
    closeButton.disabled = !isOpen;
    showMessage();
  }

  async function runAction(button, action) {
    if (!action || button.disabled) return;
    showMessage();
    button.disabled = true;
    try {
      return await action();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      button.disabled = button === closeButton ? !projectOpen : false;
    }
  }

  function showImportWarning(text) {
    const { warningDialog, warningMessage } = importControls;
    if (!warningDialog || !warningMessage) {
      window.alert(text);
      return;
    }
    warningMessage.textContent = text;
    if (!warningDialog.open) warningDialog.showModal();
  }

  function reportImportProgress(percent, text) {
    const { progressDialog, progressBar, progressPercent, progressMessage } = importControls;
    if (!progressDialog || !progressBar || !progressPercent || !progressMessage) return;

    const normalized = Math.min(100, Math.max(0, Math.round(Number(percent) || 0)));
    progressBar.value = normalized;
    progressPercent.textContent = `${normalized}%`;
    progressMessage.textContent = text || 'Importing…';
    if (!progressDialog.open) progressDialog.showModal();
  }

  async function runImport(file) {
    const { importButton, progressDialog } = importControls;
    if (!file || !importButton || !onImport || importButton.disabled) return;

    if (!/\.xml$/i.test(file.name)) {
      showImportWarning('Only XML files can be imported.');
      return;
    }

    showMessage();
    importButton.disabled = true;

    try {
      const result = await onImport(file, reportImportProgress);
      if (!result) {
        if (progressDialog?.open) progressDialog.close();
        return;
      }

      reportImportProgress(100, result.message || 'Import complete.');
      await new Promise(resolve => setTimeout(resolve, 180));
      if (progressDialog?.open) progressDialog.close();
      setProjectState(result.name || file.name.replace(/\.xml$/i, '') || file.name);
    } catch (error) {
      if (progressDialog?.open) progressDialog.close();
      showImportWarning(error instanceof Error ? error.message : String(error));
    } finally {
      importButton.disabled = false;
    }
  }

  logoButton.addEventListener('click', toggleMenu);
  toggleButton.addEventListener('click', toggleMenu);
  openButton.addEventListener('click', () => setOpenExpanded(!openExpanded));
  optionButton.addEventListener('click', () => setOptionsExpanded(!optionsExpanded));
  accessibilityToggle.addEventListener('change', () => {
    applyAccessibilityMode(accessibilityToggle.checked);
  });
  window.addEventListener('resize', updateCollapsedWidth);
  document.fonts?.ready.then(updateCollapsedWidth);

  newButton.addEventListener('click', async () => {
    const result = await runAction(newButton, onNew);
    if (result) setProjectState(result.name || 'Untitled');
  });

  openFileButton.addEventListener('click', () => {
    showMessage();
    setOpenExpanded(false);
    fileInput.value = '';
    fileInput.click();
  });

  openSampleButton.addEventListener('click', async () => {
    const result = await runAction(openSampleButton, onOpenSample);
    if (result) {
      setOpenExpanded(false);
      setProjectState(result.name || 'Sample case');
    }
  });

  importControls.importButton?.addEventListener('click', () => {
    showMessage();
    setOpenExpanded(false);
    if (!importControls.importDialog) return;
    importControls.importFileInput.value = '';
    importControls.importConfirmButton.disabled = true;
    importControls.importDialog.showModal();
  });

  importControls.importFileInput?.addEventListener('change', () => {
    const file = importControls.importFileInput.files?.[0];
    importControls.importConfirmButton.disabled = !file;
  });

  importControls.importCancelButton?.addEventListener('click', () => {
    importControls.importDialog?.close();
  });

  importControls.importForm?.addEventListener('submit', event => {
    event.preventDefault();
    const file = importControls.importFileInput.files?.[0];
    if (!file) return;
    importControls.importDialog.close();
    runImport(file);
  });

  saveButton.addEventListener('click', () => onSave?.());
  saveDialog.addEventListener('close', () => {
    const wasSaved = saveDialog.returnValue === 'saved';
    saveDialog.returnValue = '';
    if (!wasSaved) return;
    const savedName = saveFileName.value.trim().replace(/\.(json|png|pdf|xml)$/i, '');
    if (savedName) setProjectState(savedName);
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const result = await runAction(openFileButton, () => onOpen(file));
    if (result) setProjectState(result.name || file.name);
  });

  closeButton.addEventListener('click', async () => {
    const result = await runAction(closeButton, onClose);
    if (result) setProjectState('No flowsheet open', false);
  });

  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (event.target.matches('input,textarea,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if (key === 'n') {
      event.preventDefault();
      newButton.click();
    } else if (key === 'o') {
      event.preventDefault();
      openFileButton.click();
    } else if (key === 'i') {
      event.preventDefault();
      importControls.importButton?.click();
    } else if (key === 'w' && projectOpen) {
      event.preventDefault();
      closeButton.click();
    }
  });

  let savedAccessibilityMode = false;
  try {
    savedAccessibilityMode = localStorage.getItem(ACCESSIBILITY_STORAGE_KEY) === 'true';
  } catch {}
  applyAccessibilityMode(savedAccessibilityMode, false);
  renderExpandedState();
  setProjectState('Untitled');

  return { toggleMenu, setProjectState };
}
