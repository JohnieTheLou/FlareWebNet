import { MODEL_DEFINITIONS } from '../models/equipmentDefinitions.js';

const DEFAULT_WIDTH = 420;
const DEFAULT_HEIGHT = 300;
const EDGE_MARGIN = 8;

function ensureStylesheet() {
  if (document.querySelector('link[data-unit-operation-form-styles]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'css/unit-operation-form.css';
  link.dataset.unitOperationFormStyles = 'true';
  document.head.appendChild(link);
}

function nodeModel(type) {
  return MODEL_DEFINITIONS.find(model => model.type === type);
}

function portLabel(type, index) {
  const port = nodeModel(type)?.ports?.[index];
  return port?.name || port?.type || `Port ${index + 1}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function initUnitOperationForms({ canvas }) {
  ensureStylesheet();

  const container = document.querySelector('#canvas-container');
  const openForms = new Map();
  const ignoredByNodeId = new Map();
  let topZIndex = 40;

  const originalExportProject = canvas.exportProject.bind(canvas);
  const originalLoadProject = canvas.loadProject.bind(canvas);
  const originalResetProject = canvas.resetProject.bind(canvas);

  canvas.exportProject = () => {
    const project = originalExportProject();
    project.nodes = project.nodes.map(node => ({
      ...node,
      ...(ignoredByNodeId.get(node.id) ? { ignored: true } : {})
    }));
    return project;
  };

  canvas.loadProject = project => {
    closeAll();
    ignoredByNodeId.clear();
    originalLoadProject(project);
    const liveNodes = originalExportProject().nodes;
    const sourceNodes = Array.isArray(project?.nodes) ? project.nodes : [];
    liveNodes.forEach((node, index) => {
      if (sourceNodes[index]?.ignored) ignoredByNodeId.set(node.id, true);
    });
  };

  canvas.resetProject = () => {
    closeAll();
    ignoredByNodeId.clear();
    originalResetProject();
  };

  function projectSnapshot() {
    return canvas.exportProject();
  }

  function liveNode(nodeId) {
    return projectSnapshot().nodes.find(node => node.id === nodeId);
  }

  function connectionRows(nodeId) {
    const project = projectSnapshot();
    const current = project.nodes.find(node => node.id === nodeId);
    if (!current) return [];
    const nodesById = new Map(project.nodes.map(node => [node.id, node]));

    return project.connections.flatMap(connection => {
      const fromHere = connection.from?.nodeId === nodeId;
      const toHere = connection.to?.nodeId === nodeId;
      if (!fromHere && !toHere) return [];

      const localEndpoint = fromHere ? connection.from : connection.to;
      const remoteEndpoint = fromHere ? connection.to : connection.from;
      const remoteNode = nodesById.get(remoteEndpoint?.nodeId);

      return [{
        direction: fromHere ? 'Outlet' : 'Inlet',
        port: portLabel(current.type, Number(localEndpoint?.portIndex) || 0),
        connectedTo: remoteNode?.tag || 'Unknown',
        connectedType: remoteNode?.type || 'Unknown',
        connectedPort: remoteNode
          ? portLabel(remoteNode.type, Number(remoteEndpoint?.portIndex) || 0)
          : 'Unknown'
      }];
    });
  }

  function bringToFront(form) {
    topZIndex += 1;
    form.style.zIndex = String(topZIndex);
  }

  function clampPosition(form) {
    const rect = form.getBoundingClientRect();
    const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - rect.width - EDGE_MARGIN);
    const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - rect.height - EDGE_MARGIN);
    form.style.left = `${Math.max(EDGE_MARGIN, Math.min(maxLeft, rect.left))}px`;
    form.style.top = `${Math.max(EDGE_MARGIN, Math.min(maxTop, rect.top))}px`;
  }

  function closeForm(nodeId) {
    const form = openForms.get(nodeId);
    if (!form) return;
    form.remove();
    openForms.delete(nodeId);
  }

  function closeAll() {
    [...openForms.keys()].forEach(closeForm);
  }

  function selectNodeForExistingDelete(nodeId) {
    const element = document.getElementById(nodeId);
    if (!element) return false;
    element.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: element.getBoundingClientRect().left + 4,
      clientY: element.getBoundingClientRect().top + 4
    }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    return true;
  }

  function requestDelete(nodeId) {
    if (!selectNodeForExistingDelete(nodeId)) {
      closeForm(nodeId);
      return;
    }
    container.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Delete',
      bubbles: true,
      cancelable: true
    }));
  }

  function renderConnections(form, nodeId) {
    const node = liveNode(nodeId);
    if (!node) {
      closeForm(nodeId);
      return;
    }

    const title = form.querySelector('.unit-operation-window-title');
    const icon = form.querySelector('.unit-operation-window-icon');
    const body = form.querySelector('.unit-operation-connections');
    const ignore = form.querySelector('.unit-operation-ignore input');
    const model = nodeModel(node.type);

    title.textContent = node.tag;
    title.title = node.tag;
    icon.innerHTML = model?.svg || '';
    ignore.checked = Boolean(ignoredByNodeId.get(nodeId));

    const rows = connectionRows(nodeId);
    if (rows.length === 0) {
      body.innerHTML = '<p class="unit-operation-empty">No connections.</p>';
      return;
    }

    body.innerHTML = `
      <table aria-label="Connection information">
        <thead>
          <tr><th>Direction</th><th>Port</th><th>Connected to</th><th>Type</th></tr>
        </thead>
        <tbody>
          ${rows.map(row => `
            <tr>
              <td>${escapeHtml(row.direction)}</td>
              <td>${escapeHtml(row.port)}</td>
              <td>${escapeHtml(row.connectedTo)}<br><small>${escapeHtml(row.connectedPort)}</small></td>
              <td>${escapeHtml(row.connectedType)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  function makeDraggable(form, handle) {
    handle.addEventListener('mousedown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      event.preventDefault();
      bringToFront(form);

      const rect = form.getBoundingClientRect();
      const dx = event.clientX - rect.left;
      const dy = event.clientY - rect.top;

      const move = moveEvent => {
        const maxLeft = Math.max(EDGE_MARGIN, window.innerWidth - form.offsetWidth - EDGE_MARGIN);
        const maxTop = Math.max(EDGE_MARGIN, window.innerHeight - form.offsetHeight - EDGE_MARGIN);
        form.style.left = `${Math.max(EDGE_MARGIN, Math.min(maxLeft, moveEvent.clientX - dx))}px`;
        form.style.top = `${Math.max(EDGE_MARGIN, Math.min(maxTop, moveEvent.clientY - dy))}px`;
      };

      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };

      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  function openForm(nodeId) {
    const existing = openForms.get(nodeId);
    if (existing) {
      renderConnections(existing, nodeId);
      bringToFront(existing);
      return;
    }

    const node = liveNode(nodeId);
    if (!node) return;

    const form = document.createElement('section');
    form.className = 'unit-operation-window floating-panel';
    form.dataset.nodeId = nodeId;
    form.setAttribute('aria-label', `${node.tag} properties`);
    form.style.width = `${DEFAULT_WIDTH}px`;
    form.style.height = `${DEFAULT_HEIGHT}px`;
    form.innerHTML = `
      <header class="unit-operation-window-header">
        <span class="unit-operation-window-icon" aria-hidden="true"></span>
        <strong class="unit-operation-window-title"></strong>
        <button class="icon-btn unit-operation-close" type="button" title="Close" aria-label="Close">×</button>
      </header>
      <div class="unit-operation-window-body">
        <div class="unit-operation-tabs" role="tablist">
          <button class="unit-operation-tab" type="button" role="tab" aria-selected="true">Connections</button>
        </div>
        <div class="unit-operation-connections" role="tabpanel"></div>
      </div>
      <footer class="unit-operation-window-footer">
        <button class="unit-operation-delete" type="button">Delete</button>
        <label class="unit-operation-ignore"><span>Ignore</span><input type="checkbox"></label>
      </footer>`;

    document.body.appendChild(form);
    openForms.set(nodeId, form);
    renderConnections(form, nodeId);
    bringToFront(form);

    const sourceRect = document.getElementById(nodeId)?.getBoundingClientRect();
    const preferredLeft = sourceRect ? sourceRect.right + 18 : (window.innerWidth - DEFAULT_WIDTH) / 2;
    const preferredTop = sourceRect ? sourceRect.top : 112;
    form.style.left = `${Math.max(EDGE_MARGIN, Math.min(window.innerWidth - DEFAULT_WIDTH - EDGE_MARGIN, preferredLeft))}px`;
    form.style.top = `${Math.max(EDGE_MARGIN, Math.min(window.innerHeight - DEFAULT_HEIGHT - EDGE_MARGIN, preferredTop))}px`;

    form.querySelector('.unit-operation-close').addEventListener('click', () => closeForm(nodeId));
    form.querySelector('.unit-operation-delete').addEventListener('click', () => requestDelete(nodeId));
    form.querySelector('.unit-operation-ignore input').addEventListener('change', event => {
      if (event.target.checked) ignoredByNodeId.set(nodeId, true);
      else ignoredByNodeId.delete(nodeId);
      document.dispatchEvent(new CustomEvent('webflare:project-change'));
    });
    form.addEventListener('mousedown', () => bringToFront(form));
    makeDraggable(form, form.querySelector('.unit-operation-window-header'));
  }

  container.addEventListener('dblclick', event => {
    if (event.target.closest('.node-tag,.node-tag-input,.port')) return;
    const nodeElement = event.target.closest('.flow-node');
    if (!nodeElement) return;
    event.preventDefault();
    event.stopPropagation();
    openForm(nodeElement.id);
  }, true);

  const refreshOpenForms = () => {
    openForms.forEach((form, nodeId) => renderConnections(form, nodeId));
  };

  document.addEventListener('webflare:project-change', refreshOpenForms);
  document.addEventListener('mouseup', () => requestAnimationFrame(refreshOpenForms));
  window.addEventListener('resize', () => openForms.forEach(clampPosition));

  const observer = new MutationObserver(() => requestAnimationFrame(refreshOpenForms));
  observer.observe(document.querySelector('#canvas-stage'), {
    childList: true,
    subtree: true,
    characterData: true
  });

  return { openForm, closeForm, closeAll };
}
