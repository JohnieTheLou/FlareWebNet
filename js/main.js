import { MODEL_DEFINITIONS } from './models/equipmentDefinitions.js';
import { createCanvasEngine } from './components/canvasEngine.js';
import { initPalette } from './components/palettePanel.js';
import { initBottomToolbar } from './components/bottomToolbar.js';
import { initZoomController } from './components/zoomController.js';
import { initShapeEditor } from './components/shapeEditor.js';
import { initSidebarMenu } from './components/sidebarMenu.js';
import { initQuickAccessToolbar } from './components/quickAccessToolbar.js';
import { initFlowsheetSummary } from './components/flowsheetSummary.js';
import { initUnitOperationForms } from './components/unitOperationForm.js';
import { initSaveService } from './services/saveService.js';
import { initRecoveryService } from './services/recoveryService.js';
import { importFlareNetFile } from './services/flarenetImportService.js';
import { enableConnectorCalculationStatus } from './services/connectorCalculationStatus.js';

const canvas = createCanvasEngine();
enableConnectorCalculationStatus(canvas);
initUnitOperationForms({ canvas });
const recovery = initRecoveryService({ canvas });
const shapeEditor = initShapeEditor({
  onStyleChange: style => canvas.setAnnotationStyle(style)
});

initPalette({
  models: MODEL_DEFINITIONS,
  onDropModel: (event, model) => canvas.dropModel(event, model)
});

const flowsheetSummary = initFlowsheetSummary({
  canvas,
  models: MODEL_DEFINITIONS
});

initBottomToolbar({
  onModeChange: mode => {
    canvas.setMode(mode);
    if (mode === 'draw' || mode === 'shape') shapeEditor.show();
    else if (!canvas.hasSelectedAnnotation()) shapeEditor.hide();
  }
});

const zoom = initZoomController({
  getScale: canvas.getScale,
  setScale: value => {
    canvas.setScale(value);
    zoom.render();
  },
  zoomBy: delta => {
    canvas.zoomBy(delta);
    zoom.render();
  }
});

document.addEventListener('webflare:zoom', zoom.render);
document.addEventListener('webflare:annotation-selection', event => {
  if (event.detail) {
    shapeEditor.show(event.detail);
    return;
  }
  if (canvas.getMode() !== 'draw' && canvas.getMode() !== 'shape') {
    shapeEditor.hide();
  }
});
zoom.render();

const projectConfirmation = document.querySelector('#project-confirmation');
const projectConfirmationTitle = document.querySelector('#project-confirmation-title');
const projectConfirmationMessage = document.querySelector('#project-confirmation-message');

function confirmProjectAction(title, message) {
  if (!canvas.hasProjectContent()) return Promise.resolve(true);
  if (!projectConfirmation || !projectConfirmationTitle || !projectConfirmationMessage) {
    return Promise.resolve(window.confirm(message));
  }
  if (projectConfirmation.open) return Promise.resolve(false);

  projectConfirmationTitle.textContent = title;
  projectConfirmationMessage.textContent = message;
  projectConfirmation.returnValue = 'cancel';
  projectConfirmation.showModal();

  return new Promise(resolve => {
    projectConfirmation.addEventListener('close', () => {
      resolve(projectConfirmation.returnValue === 'continue');
    }, { once: true });
  });
}

const saveService = initSaveService({
  getProject: canvas.exportProject,
  getDefaultName: () => document.querySelector('#project-status-name')?.textContent || 'Untitled'
});

function createSaveBeforeExitDialog() {
  const dialog = document.createElement('dialog');
  dialog.className = 'confirmation-dialog';
  dialog.setAttribute('aria-labelledby', 'save-before-exit-title');
  dialog.innerHTML = `
    <form method="dialog">
      <h2 id="save-before-exit-title">Save your work?</h2>
      <p id="save-before-exit-message">Do you want to save your work before continuing?</p>
      <div class="confirmation-actions">
        <button class="confirmation-button secondary" value="cancel">Cancel</button>
        <button class="confirmation-button secondary" value="discard">Don't Save</button>
        <button class="confirmation-button" value="save" autofocus>Save</button>
      </div>
    </form>`;
  document.body.append(dialog);
  return dialog;
}

const saveBeforeExitDialog = createSaveBeforeExitDialog();
const saveBeforeExitTitle = saveBeforeExitDialog.querySelector('#save-before-exit-title');
const saveBeforeExitMessage = saveBeforeExitDialog.querySelector('#save-before-exit-message');

function chooseSaveBeforeExit(actionLabel) {
  if (!canvas.hasProjectContent()) return Promise.resolve('discard');
  if (saveBeforeExitDialog.open) return Promise.resolve('cancel');

  saveBeforeExitTitle.textContent = `Save before ${actionLabel}?`;
  saveBeforeExitMessage.textContent = `Do you want to save your work before ${actionLabel}?`;
  saveBeforeExitDialog.returnValue = 'cancel';
  saveBeforeExitDialog.showModal();

  return new Promise(resolve => {
    saveBeforeExitDialog.addEventListener('close', () => {
      resolve(saveBeforeExitDialog.returnValue || 'cancel');
    }, { once: true });
  });
}

function saveAndWait() {
  const saveDialog = document.querySelector('#save-dialog');
  if (!saveDialog || saveDialog.open) return Promise.resolve(false);
  saveService.open();
  return new Promise(resolve => {
    saveDialog.addEventListener('close', () => {
      resolve(saveDialog.returnValue === 'saved');
    }, { once: true });
  });
}

async function allowExit(actionLabel) {
  const choice = await chooseSaveBeforeExit(actionLabel);
  if (choice === 'cancel') return false;
  if (choice === 'discard') return true;
  if (choice === 'save') return saveAndWait();
  return false;
}

function chooseSampleCase(samples) {
  const validSamples = samples.filter(sample =>
    sample && /^[a-z0-9._-]+\.json$/i.test(String(sample.file || ''))
  );
  if (validSamples.length === 0) return Promise.resolve(null);

  const dialog = document.createElement('dialog');
  dialog.className = 'confirmation-dialog';
  dialog.setAttribute('aria-labelledby', 'sample-case-title');

  const form = document.createElement('form');
  form.method = 'dialog';

  const title = document.createElement('h2');
  title.id = 'sample-case-title';
  title.textContent = 'Open Sample';

  const description = document.createElement('p');
  description.textContent = 'Choose a bundled sample flowsheet to open.';

  const sampleList = document.createElement('div');
  sampleList.style.cssText = 'display:grid;gap:8px;margin:16px 0;max-height:320px;overflow:auto;';

  validSamples.forEach((sample, index) => {
    const button = document.createElement('button');
    button.type = 'submit';
    button.value = String(index);
    button.className = 'confirmation-button secondary';
    button.style.cssText = 'width:100%;text-align:left;display:flex;justify-content:space-between;align-items:center;gap:12px;';

    const name = document.createElement('strong');
    name.textContent = String(sample.name || sample.file.replace(/\.json$/i, ''));
    const fileName = document.createElement('span');
    fileName.textContent = sample.file;
    fileName.style.cssText = 'font-size:.74rem;font-weight:600;opacity:.65;';

    button.append(name, fileName);
    sampleList.append(button);
  });

  const actions = document.createElement('div');
  actions.className = 'confirmation-actions';
  const cancel = document.createElement('button');
  cancel.type = 'submit';
  cancel.value = 'cancel';
  cancel.className = 'confirmation-button secondary';
  cancel.textContent = 'Cancel';
  actions.append(cancel);

  form.append(title, description, sampleList, actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();

  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const selectedIndex = Number.parseInt(dialog.returnValue, 10);
      const selected = Number.isInteger(selectedIndex) ? validSamples[selectedIndex] || null : null;
      dialog.remove();
      resolve(selected);
    }, { once: true });
  });
}

let history;

initSidebarMenu({
  onNew: async () => {
    const confirmed = await confirmProjectAction(
      'Create a new flowsheet?',
      'The current flowsheet will be cleared. This action cannot be undone.'
    );
    if (!confirmed) return null;
    recovery.clear();
    canvas.resetProject();
    zoom.render();
    history?.resetHistory();
    recovery.capture();
    return { name: 'Untitled' };
  },
  onOpen: async file => {
    const confirmed = await confirmProjectAction(
      'Open another flowsheet?',
      'The current flowsheet will be replaced by the selected file.'
    );
    if (!confirmed) return null;

    let project;
    try {
      project = JSON.parse(await file.text());
    } catch {
      throw new Error('The selected file is not valid JSON.');
    }
    canvas.loadProject(project);
    zoom.render();
    history?.resetHistory();
    recovery.capture();
    return { name: file.name.replace(/\.json$/i, '') || file.name };
  },
  onOpenSample: async () => {
    let manifest;
    try {
      const manifestResponse = await fetch('SampleCase/index.json', { cache: 'no-store' });
      if (!manifestResponse.ok) throw new Error();
      manifest = await manifestResponse.json();
    } catch {
      throw new Error('The sample case list could not be loaded.');
    }

    const samples = Array.isArray(manifest.samples) ? manifest.samples : [];
    const sample = await chooseSampleCase(samples);
    if (!sample) return null;

    const confirmed = await confirmProjectAction(
      `Open ${sample.name || sample.file}?`,
      'The current flowsheet will be replaced by the selected sample case.'
    );
    if (!confirmed) return null;

    let project;
    try {
      const sampleResponse = await fetch(`SampleCase/${encodeURIComponent(sample.file)}`, {
        cache: 'no-store'
      });
      if (!sampleResponse.ok) throw new Error();
      project = await sampleResponse.json();
    } catch {
      throw new Error(`The sample case '${sample.file}' could not be loaded.`);
    }

    canvas.loadProject(project);
    zoom.render();
    history?.resetHistory();
    recovery.capture();
    return { name: String(sample.name || sample.file.replace(/\.json$/i, '')) };
  },
  onImport: async (file, reportProgress) => {
    const confirmed = await confirmProjectAction(
      'Import FlareNet flowsheet?',
      'The current flowsheet will be replaced by the selected FlareNet XML.'
    );
    if (!confirmed) return null;

    const imported = await importFlareNetFile(file, { onProgress: reportProgress });

    reportProgress?.(96, 'Rendering unit operations and connections…');
    canvas.loadProject(imported.project);
    recovery.clear();
    zoom.render();
    history?.resetHistory();
    flowsheetSummary.render();
    recovery.capture();

    await new Promise(resolve => requestAnimationFrame(resolve));
    const warningText = imported.warnings.length > 0
      ? ` ${imported.warnings.length} unsupported item(s) were skipped.`
      : '';
    return {
      name: file.name.replace(/\.xml$/i, '') || file.name,
      message: `Imported ${imported.stats.unitOperations} unit operations and ${imported.stats.connections} connections.${warningText}`
    };
  },
  onSave: saveService.open,
  onClose: async () => {
    if (!await allowExit('closing the flowsheet')) return null;
    recovery.clear();
    canvas.resetProject();
    zoom.render();
    history?.resetHistory();
    recovery.capture();
    return { closed: true };
  }
});

window.FlareWebNetRequestSignOut = async () => {
  if (!await allowExit('signing out')) return false;
  recovery.clear();
  canvas.resetProject();
  recovery.capture();
  return true;
};

history = initQuickAccessToolbar({
  canvas,
  onSave: saveService.open,
  onStateRestored: () => {
    zoom.render();
    flowsheetSummary.render();
  }
});

const selectionBox = document.querySelector('#selection-box');
const clearSelectionMarquee = () => {
  if (selectionBox) selectionBox.style.display = 'none';
};
window.addEventListener('mouseup', clearSelectionMarquee);
window.addEventListener('blur', clearSelectionMarquee);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearSelectionMarquee();
});
