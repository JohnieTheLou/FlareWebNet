import { CANVAS } from '../config/constants.js';
import { validateConnection } from '../services/validationService.js';
import { MODEL_DEFINITIONS } from '../models/equipmentDefinitions.js';

const PORT_SNAP_RADIUS = 24;
const PIPE_MODEL = MODEL_DEFINITIONS.find(model => model.type === 'Pipe');
const CONNECTOR_MODEL = MODEL_DEFINITIONS.find(model => model.type === 'Connector');
const DEFAULT_CONNECTION_STYLE = Object.freeze({ colour: '#0284c7', lineWidth: 3 });
const CALCULATION_STATUSES = new Set(['solved', 'not_solved', 'under_defined']);

export function createCanvasEngine() {
  const container = document.querySelector('#canvas-container');
  const stage = document.querySelector('#canvas-stage');
  const flowSvg = document.querySelector('#flow-svg');
  const dragWire = document.querySelector('#drag-wire');
  const selectionBox = document.querySelector('#selection-box');
  const contextMenu = document.querySelector('#context-menu');
  const drawCursor = document.querySelector('#draw-tool-cursor');
  const deleteConfirmation = document.querySelector('#delete-confirmation');
  const deleteConfirmationMessage = document.querySelector('#delete-confirmation-message');

  let mode = 'select';
  let scale = 1;
  let panX = 0;
  let panY = 0;
  let isPanning = false;
  let nodes = [];
  let connections = [];
  let selected = new Set();
  const selectedWires = new Set();
  let clipboard = { nodes: [], connections: [] };
  let lastContextPosition = { x: 100, y: 100 };
  let annotationStyle = { colour: '#0284c7', lineWidth: 3 };
  const selectedCanvasElements = new Set();

  function normalizeName(name) {
    return name.trim().toLocaleLowerCase();
  }

  function isNameAvailable(name, excludeNodeId = null) {
    const normalized = normalizeName(name);
    return normalized.length > 0 && !nodes.some(node =>
      node.id !== excludeNodeId && normalizeName(node.tag) === normalized);
  }

  function createUniqueName(preferredName) {
    const base = preferredName.trim().slice(0, 32) || 'Equipment';
    if (isNameAvailable(base)) return base;

    let suffixNumber = 2;
    let candidate;
    do {
      const suffix = ` (${suffixNumber})`;
      candidate = `${base.slice(0, 32 - suffix.length)}${suffix}`;
      suffixNumber += 1;
    } while (!isNameAvailable(candidate));

    return candidate;
  }

  function createDefaultName(modelType) {
    let suffixNumber = 1;
    let candidate;

    do {
      const suffix = String(suffixNumber);
      candidate = `${modelType.slice(0, 32 - suffix.length)}${suffix}`;
      suffixNumber += 1;
    } while (!isNameAvailable(candidate));

    return candidate;
  }

  function normalizeCalculationStatus(value) {
    return CALCULATION_STATUSES.has(value) ? value : 'under_defined';
  }

  function normalizeRotation(value) {
    const rotation = Number(value);
    if (!Number.isFinite(rotation)) return 0;
    return ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  }

  function applyNodeTransform(node) {
    const wrapper = document.getElementById(node.id)?.querySelector('.node-icon-wrapper');
    if (!wrapper) return;
    wrapper.style.setProperty('--node-rotation', `${node.rotation}deg`);
    wrapper.style.setProperty('--node-flip-x', node.flipHorizontal ? '-1' : '1');
    wrapper.style.setProperty('--node-flip-y', node.flipVertical ? '-1' : '1');
  }

  function transformSelectedNodes(update) {
    if (selected.size === 0) return;
    selected.forEach(id => {
      const node = nodes.find(item => item.id === id);
      if (!node) return;
      update(node);
      applyNodeTransform(node);
    });
    renderWires();
    document.dispatchEvent(new CustomEvent('webflare:project-change'));
  }

  function rotateSelectedNodes(delta) {
    transformSelectedNodes(node => {
      node.rotation = normalizeRotation(node.rotation + delta);
    });
  }

  function flipSelectedNodes(axis) {
    transformSelectedNodes(node => {
      if (axis === 'horizontal') node.flipHorizontal = !node.flipHorizontal;
      if (axis === 'vertical') node.flipVertical = !node.flipVertical;
    });
  }

  function transform() {
    stage.style.transform = `translate(${panX}px,${panY}px) scale(${scale})`;
    const gridSize = 24 * scale;
    container.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    container.style.backgroundPosition = `${panX}px ${panY}px`;
  }

  function setScale(value) {
    scale = Math.min(CANVAS.maxZoom, Math.max(CANVAS.minZoom, value));
    transform();
    renderWires();
  }

  function zoomBy(delta) {
    setScale(scale + delta);
  }

  function setMode(value) {
    deselect();
    mode = value;
    container.className = `mode-${value}`;
    drawCursor.hidden = true;
    hideContextMenu();
  }

  function clearCanvasElementSelection() {
    if (selectedCanvasElements.size === 0) return;
    selectedCanvasElements.forEach(element => element.classList.remove('selected'));
    selectedCanvasElements.clear();
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', { detail: null }));
  }

  function deselect() {
    selected.forEach(id => document.getElementById(id)?.classList.remove('selected'));
    selected.clear();
    selectedWires.clear();
    clearCanvasElementSelection();
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', { detail: null }));
    renderWires();
  }

  function selectNode(id, preserveExisting = false) {
    if (!preserveExisting) deselect();
    selected.add(id);
    document.getElementById(id)?.classList.add('selected');
  }

  function setCalculationStatus(id, value) {
    const node = nodes.find(item => item.id === id);
    if (!node || node.model.type === 'Connector') return false;
    const status = normalizeCalculationStatus(value);
    if (node.calculationStatus === status) return true;
    node.calculationStatus = status;
    const element = document.getElementById(id);
    if (element) element.dataset.calculationStatus = status;
    document.dispatchEvent(new CustomEvent('webflare:project-change'));
    return true;
  }

  function focusNode(id, obscuredRight = 0) {
    const node = nodes.find(item => item.id === id);
    if (!node) return false;
    const visibleWidth = Math.max(220, container.clientWidth - Math.max(0, obscuredRight));
    panX = visibleWidth / 2 - (node.x + CANVAS.nodeSize / 2) * scale;
    panY = container.clientHeight / 2 - (node.y + CANVAS.nodeSize / 2) * scale;
    transform();
    renderWires();
    selectNode(id);
    document.dispatchEvent(new CustomEvent('webflare:zoom'));
    return true;
  }

  function createNode(
    model,
    x,
    y,
    customTag = null,
    calculationStatus = 'under_defined',
    nodeTransform = {}
  ) {
    const id = `node_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const preferredTag = customTag || createDefaultName(model.type);
    const tag = createUniqueName(preferredTag);
    const el = document.createElement('div');

    el.className = model.type === 'Connector' ? 'flow-node model-connector' : 'flow-node';
    el.id = id;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const normalizedStatus = model.type === 'Connector'
      ? null
      : normalizeCalculationStatus(calculationStatus);
    const node = {
      id,
      model,
      tag,
      x,
      y,
      calculationStatus: normalizedStatus,
      rotation: normalizeRotation(nodeTransform.rotation),
      flipHorizontal: nodeTransform.flipHorizontal === true,
      flipVertical: nodeTransform.flipVertical === true
    };
    if (normalizedStatus) el.dataset.calculationStatus = normalizedStatus;

    const wrapper = document.createElement('div');
    wrapper.className = 'node-icon-wrapper';
    wrapper.innerHTML = model.svg;

    model.ports.forEach((portDefinition, index) => {
      const port = document.createElement('div');
      port.className = `port ${portDefinition.type}`;
      port.id = `${id}_p${index}`;
      port.style.left = portDefinition.left;
      port.style.top = portDefinition.top;
      port.dataset.nodeId = id;
      port.dataset.portType = portDefinition.type;
      port.title = portDefinition.name || portDefinition.type;
      port.addEventListener('mousedown', portDown);
      wrapper.appendChild(port);
    });

    const details = document.createElement('div');
    details.className = 'node-details';

    const label = document.createElement('div');
    label.className = 'node-tag';
    label.textContent = tag;
    label.addEventListener('dblclick', event => {
      event.stopPropagation();
      rename(id);
    });

    details.appendChild(label);
    el.append(wrapper, details);

    el.addEventListener('mousedown', event => {
      if (mode !== 'select' || event.target.classList.contains('port')) return;
      if (event.button !== 0) return;

      hideContextMenu();

      if (event.shiftKey) {
        if (selected.has(id)) {
          selected.delete(id);
          el.classList.remove('selected');
          return;
        }
        selected.add(id);
        el.classList.add('selected');
      } else if (!selected.has(id)) {
        selectNode(id);
      }

      const starts = [...selected]
        .map(nodeId => {
          const node = nodes.find(item => item.id === nodeId);
          return node && { id: nodeId, x: node.x, y: node.y };
        })
        .filter(Boolean);

      const startX = event.clientX;
      const startY = event.clientY;

      const move = moveEvent => {
        const dx = (moveEvent.clientX - startX) / scale;
        const dy = (moveEvent.clientY - startY) / scale;
        starts.forEach(start => {
          const node = nodes.find(item => item.id === start.id);
          const nodeElement = document.getElementById(start.id);
          if (!node || !nodeElement) return;
          node.x = start.x + dx;
          node.y = start.y + dy;
          nodeElement.style.left = `${node.x}px`;
          nodeElement.style.top = `${node.y}px`;
        });
        renderWires();
      };

      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };

      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });

    el.addEventListener('contextmenu', event => {
      if (mode !== 'select') return;
      event.preventDefault();
      event.stopPropagation();
      if (!selected.has(id)) selectNode(id);
      showContextMenu(event.clientX, event.clientY, true);
    });

    stage.appendChild(el);
    nodes.push(node);
    applyNodeTransform(node);
    selectNode(id);
    return id;
  }

  function rename(id) {
    const node = nodes.find(item => item.id === id);
    const el = document.getElementById(id);
    const label = el?.querySelector('.node-tag');
    if (!node || !label || el.querySelector('.node-tag-input')) return;

    const input = document.createElement('input');
    input.className = 'node-tag-input';
    input.value = node.tag;
    input.maxLength = 32;
    label.hidden = true;
    el.appendChild(input);
    input.focus();
    input.select();

    let finished = false;

    const closeEditor = nextName => {
      if (finished) return;
      finished = true;
      if (nextName) node.tag = nextName;
      label.textContent = node.tag;
      label.hidden = false;
      input.remove();
    };

    const commit = () => {
      const candidate = input.value.trim().slice(0, 32) || node.tag;
      if (!isNameAvailable(candidate, id)) {
        input.setCustomValidity('Equipment names must be unique.');
        input.reportValidity();
        input.focus();
        input.select();
        return false;
      }
      closeEditor(candidate);
      return true;
    };

    input.addEventListener('input', () => input.setCustomValidity(''));
    input.addEventListener('blur', () => {
      const candidate = input.value.trim().slice(0, 32) || node.tag;
      if (isNameAvailable(candidate, id)) closeEditor(candidate);
      else closeEditor(null);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') commit();
      if (event.key === 'Escape') closeEditor(null);
    });
  }

  function removeSelectedCanvasElements() {
    if (selectedCanvasElements.size === 0) return false;
    selectedCanvasElements.forEach(element => element.remove());
    selectedCanvasElements.clear();
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', { detail: null }));
    return true;
  }

  function removeNodes(nodeIds) {
    nodeIds.forEach(id => {
      document.getElementById(id)?.remove();
      connections = connections.filter(connection =>
        !connection.from.startsWith(id) && !connection.to.startsWith(id));
    });
    nodes = nodes.filter(node => !nodeIds.includes(node.id));
    nodeIds.forEach(id => selected.delete(id));
    selectedWires.clear();
    renderWires();
  }

  function confirmNodeDeletion(nodeIds) {
    const names = nodeIds
      .map(id => nodes.find(node => node.id === id)?.tag)
      .filter(Boolean);
    if (names.length === 0) return Promise.resolve(false);

    const message = names.length === 1
      ? `Do you want to delete ${names[0]}?`
      : `Do you want to delete these ${names.length} unit operations: ${names.join(', ')}?`;

    if (!deleteConfirmation || !deleteConfirmationMessage) {
      return Promise.resolve(window.confirm(message));
    }
    if (deleteConfirmation.open) return Promise.resolve(false);

    deleteConfirmationMessage.textContent = message;
    deleteConfirmation.returnValue = 'no';
    deleteConfirmation.showModal();

    return new Promise(resolve => {
      deleteConfirmation.addEventListener('close', () => {
        resolve(deleteConfirmation.returnValue === 'yes');
      }, { once: true });
    });
  }

  async function deleteSelected() {
    if (removeSelectedCanvasElements()) return;

    if (selected.size > 0) {
      const nodeIds = [...selected];
      if (!await confirmNodeDeletion(nodeIds)) return;
      removeNodes(nodeIds);
      return;
    }

    if (selectedWires.size > 0) {
      connections = connections.filter((_, index) => !selectedWires.has(index));
      selectedWires.clear();
      document.dispatchEvent(new CustomEvent('webflare:annotation-selection', { detail: null }));
      renderWires();
    }
  }

  function deleteSelectedWithoutConfirmation() {
    if (removeSelectedCanvasElements()) return;
    if (selected.size > 0) removeNodes([...selected]);
  }

  function nodeIdFromPortId(portId) {
    const portSeparator = portId.lastIndexOf('_p');
    return portSeparator >= 0 ? portId.slice(0, portSeparator) : '';
  }

  function copySelected() {
    if (selected.size === 0) return;
    const selectedNodeIds = new Set(selected);
    clipboard = {
      nodes: [...selectedNodeIds]
        .map(id => nodes.find(node => node.id === id))
        .filter(Boolean)
        .map(node => ({
          id: node.id,
          model: node.model,
          tag: node.tag,
          x: node.x,
          y: node.y,
          calculationStatus: node.calculationStatus,
          rotation: node.rotation,
          flipHorizontal: node.flipHorizontal,
          flipVertical: node.flipVertical
        })),
      connections: connections
        .filter(connection =>
          selectedNodeIds.has(nodeIdFromPortId(connection.from)) &&
          selectedNodeIds.has(nodeIdFromPortId(connection.to)))
        .map(connection => ({ ...connection }))
    };
    updateContextMenuState();
  }

  function cutSelected() {
    copySelected();
    deleteSelectedWithoutConfirmation();
  }

  function pasteClipboard(targetX, targetY) {
    if (clipboard.nodes.length === 0) return;
    const minX = Math.min(...clipboard.nodes.map(node => node.x));
    const minY = Math.min(...clipboard.nodes.map(node => node.y));
    const createdIds = [];
    const nodeIdMap = new Map();
    deselect();

    clipboard.nodes.forEach(item => {
      const offsetX = item.x - minX;
      const offsetY = item.y - minY;
      const x = targetX !== undefined ? targetX + offsetX : item.x + 30;
      const y = targetY !== undefined ? targetY + offsetY : item.y + 30;
      const createdId = createNode(
        item.model,
        x,
        y,
        item.tag,
        item.calculationStatus,
        item
      );
      createdIds.push(createdId);
      nodeIdMap.set(item.id, createdId);
    });

    clipboard.connections.forEach(connection => {
      const oldFromNodeId = nodeIdFromPortId(connection.from);
      const oldToNodeId = nodeIdFromPortId(connection.to);
      const newFromNodeId = nodeIdMap.get(oldFromNodeId);
      const newToNodeId = nodeIdMap.get(oldToNodeId);
      if (!newFromNodeId || !newToNodeId) return;
      connections.push({
        ...connection,
        from: `${newFromNodeId}${connection.from.slice(oldFromNodeId.length)}`,
        to: `${newToNodeId}${connection.to.slice(oldToNodeId.length)}`
      });
    });

    deselect();
    createdIds.forEach(id => selectNode(id, true));
    renderWires();
  }

  function cloneSelected() {
    if (selected.size === 0) return;
    copySelected();
    pasteClipboard();
  }

  function selectAllFlowsheetElements() {
    deselect();
    nodes.forEach(node => selectNode(node.id, true));
    connections.forEach((_, index) => selectedWires.add(index));
    renderWires();
  }

  function unselectAllFlowsheetElements() {
    deselect();
  }

  function updateContextMenuState() {
    const singleNode = selected.size === 1;
    const nodeSelection = selected.size > 0;
    const connectionSelection = selectedWires.size > 0;
    const anySelection = nodeSelection || selectedCanvasElements.size > 0 || connectionSelection;
    document.querySelector('#menu-rename')?.classList.toggle('disabled', !singleNode);
    document.querySelector('#menu-cut')?.classList.toggle('disabled', !nodeSelection);
    document.querySelector('#menu-copy')?.classList.toggle('disabled', !nodeSelection);
    document.querySelector('#menu-clone')?.classList.toggle('disabled', !nodeSelection);
    contextMenu?.querySelectorAll('.context-transform-action.menu-item').forEach(item => {
      item.classList.toggle('disabled', !nodeSelection);
    });
    document.querySelector('#menu-paste')?.classList.toggle('disabled', clipboard.nodes.length === 0);
    document.querySelector('#menu-delete')?.classList.toggle('disabled', !anySelection);
    document.querySelector('#menu-select-all')?.classList.toggle('disabled', nodes.length === 0 && connections.length === 0);
    document.querySelector('#menu-unselect-all')?.classList.toggle('disabled', selected.size === 0 && selectedWires.size === 0);
  }

  function showContextMenu(clientX, clientY, onUnitOperation = false) {
    if (!contextMenu) return;

    contextMenu.querySelectorAll('.context-selection-action').forEach(item => {
      item.hidden = onUnitOperation;
    });
    contextMenu.querySelectorAll('.context-transform-action').forEach(item => {
      item.hidden = !onUnitOperation;
    });

    const rect = container.getBoundingClientRect();
    lastContextPosition = {
      x: (clientX - rect.left - panX) / scale,
      y: (clientY - rect.top - panY) / scale
    };

    updateContextMenuState();
    contextMenu.style.display = 'block';

    const menuRect = contextMenu.getBoundingClientRect();
    const left = Math.min(clientX, window.innerWidth - menuRect.width - 6);
    const top = Math.min(clientY, window.innerHeight - menuRect.height - 6);
    contextMenu.style.left = `${Math.max(6, left)}px`;
    contextMenu.style.top = `${Math.max(6, top)}px`;
  }

  function hideContextMenu() {
    if (contextMenu) contextMenu.style.display = 'none';
  }

  function clientToCanvas(clientX, clientY) {
    const stageRect = stage.getBoundingClientRect();
    return {
      x: (clientX - stageRect.left) / scale,
      y: (clientY - stageRect.top) / scale
    };
  }

  function annotationDetail(element) {
    return {
      colour: element.dataset.colour,
      lineWidth: Number(element.dataset.lineWidth)
    };
  }

  function connectionDetail(connection) {
    return {
      colour: connection.colour || DEFAULT_CONNECTION_STYLE.colour,
      lineWidth: Number(connection.lineWidth) || DEFAULT_CONNECTION_STYLE.lineWidth
    };
  }

  function createConnection(from, to) {
    return { from, to, ...DEFAULT_CONNECTION_STYLE };
  }

  function hasProjectContent() {
    return nodes.length > 0 || connections.length > 0 ||
      stage.querySelector('.canvas-annotation,.canvas-text') !== null;
  }

  function projectEndpoint(portId) {
    const nodeId = nodeIdFromPortId(portId);
    return {
      nodeId,
      portIndex: Number(portId.slice(nodeId.length + 2))
    };
  }

  function exportProject() {
    const annotations = [...stage.querySelectorAll('.canvas-annotation')].map(element => ({
      kind: element.tagName.toLocaleLowerCase(),
      attributes: [...element.attributes]
        .filter(attribute => !['class', 'style'].includes(attribute.name))
        .reduce((result, attribute) => ({ ...result, [attribute.name]: attribute.value }), {}),
      colour: element.dataset.colour || element.getAttribute('stroke') || annotationStyle.colour,
      lineWidth: Number(element.dataset.lineWidth || element.getAttribute('stroke-width')) || annotationStyle.lineWidth
    }));

    const texts = [...stage.querySelectorAll('.canvas-text')].map(element => ({
      text: element.textContent,
      x: Number.parseFloat(element.style.left) || 0,
      y: Number.parseFloat(element.style.top) || 0
    }));

    return {
      format: 'FlareWebNet',
      version: 1,
      nodes: nodes.map(node => ({
        id: node.id,
        type: node.model.type,
        tag: node.tag,
        ...(node.calculationStatus ? { calculationStatus: node.calculationStatus } : {}),
        ...(node.rotation ? { rotation: node.rotation } : {}),
        ...(node.flipHorizontal ? { flipHorizontal: true } : {}),
        ...(node.flipVertical ? { flipVertical: true } : {}),
        x: node.x,
        y: node.y
      })),
      connections: connections.map(connection => ({
        from: projectEndpoint(connection.from),
        to: projectEndpoint(connection.to),
        colour: connection.colour || DEFAULT_CONNECTION_STYLE.colour,
        lineWidth: Number(connection.lineWidth) || DEFAULT_CONNECTION_STYLE.lineWidth
      })),
      annotations,
      texts,
      view: { scale, panX, panY }
    };
  }

  function resetProject() {
    deselect();
    nodes.forEach(node => document.getElementById(node.id)?.remove());
    stage.querySelectorAll('.canvas-annotation,.canvas-text').forEach(element => element.remove());
    nodes = [];
    connections = [];
    selected.clear();
    selectedWires.clear();
    selectedCanvasElements.clear();
    clipboard = { nodes: [], connections: [] };
    lastContextPosition = { x: 100, y: 100 };
    panX = 0;
    panY = 0;
    scale = 1;
    transform();
    renderWires();
    document.dispatchEvent(new CustomEvent('webflare:zoom'));
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', { detail: null }));
  }

  function parseProjectEndpoint(endpoint, projectNodes, label) {
    let nodeKey;
    let portIndex;

    if (endpoint && typeof endpoint === 'object') {
      nodeKey = String(endpoint.nodeId ?? endpoint.node ?? '');
      portIndex = Number(endpoint.portIndex ?? endpoint.port);
    } else if (typeof endpoint === 'string') {
      const matchingKey = [...projectNodes.keys()]
        .sort((left, right) => right.length - left.length)
        .find(key => endpoint.startsWith(`${key}_p`));
      if (matchingKey) {
        nodeKey = matchingKey;
        portIndex = Number(endpoint.slice(matchingKey.length + 2));
      }
    }

    const projectNode = projectNodes.get(nodeKey);
    if (!projectNode || !Number.isInteger(portIndex) ||
        portIndex < 0 || portIndex >= projectNode.model.ports.length) {
      throw new Error(`Connection ${label} does not reference a valid node port.`);
    }

    return { nodeKey, portIndex };
  }

  function loadProject(project) {
    if (!project || typeof project !== 'object' || !Array.isArray(project.nodes)) {
      throw new Error('The flowsheet file must contain a nodes array.');
    }
    if (project.connections !== undefined && !Array.isArray(project.connections)) {
      throw new Error('The flowsheet connections value must be an array.');
    }

    const preparedNodes = project.nodes.map((item, index) => {
      if (!item || typeof item !== 'object') throw new Error(`Node ${index + 1} is invalid.`);
      const model = MODEL_DEFINITIONS.find(definition =>
        definition.type.toLocaleLowerCase() === String(item.type ?? item.modelType ?? '').toLocaleLowerCase());
      if (!model) throw new Error(`Node ${index + 1} has an unknown equipment type.`);
      const x = Number(item.x);
      const y = Number(item.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(`Node ${index + 1} must have numeric x and y coordinates.`);
      }
      return {
        key: String(item.id ?? item.key ?? `node-${index + 1}`),
        model,
        tag: String(item.tag ?? item.name ?? model.type).slice(0, 32),
        calculationStatus: model.type === 'Connector'
          ? null
          : normalizeCalculationStatus(item.calculationStatus),
        rotation: normalizeRotation(item.rotation),
        flipHorizontal: item.flipHorizontal === true,
        flipVertical: item.flipVertical === true,
        x,
        y
      };
    });

    const keys = new Set();
    preparedNodes.forEach(item => {
      if (!item.key || keys.has(item.key)) throw new Error('Every flowsheet node must have a unique id.');
      keys.add(item.key);
    });
    const projectNodes = new Map(preparedNodes.map(item => [item.key, item]));
    const preparedConnections = (project.connections || []).map((connection, index) => {
      if (!connection || typeof connection !== 'object') {
        throw new Error(`Connection ${index + 1} is invalid.`);
      }
      return {
        from: parseProjectEndpoint(
          connection.from ?? { nodeId: connection.fromNodeId, portIndex: connection.fromPortIndex },
          projectNodes,
          `${index + 1} source`
        ),
        to: parseProjectEndpoint(
          connection.to ?? { nodeId: connection.toNodeId, portIndex: connection.toPortIndex },
          projectNodes,
          `${index + 1} target`
        ),
        colour: /^#[0-9a-f]{6}$/i.test(connection.colour || '')
          ? connection.colour
          : DEFAULT_CONNECTION_STYLE.colour,
        lineWidth: Number.isFinite(Number(connection.lineWidth))
          ? Math.min(20, Math.max(1, Number(connection.lineWidth)))
          : DEFAULT_CONNECTION_STYLE.lineWidth
      };
    });

    resetProject();
    const nodeKeyMap = new Map();
    preparedNodes.forEach(item => {
      const createdId = createNode(
        item.model,
        item.x,
        item.y,
        item.tag,
        item.calculationStatus,
        item
      );
      nodeKeyMap.set(item.key, createdId);
    });

    preparedConnections.forEach(connection => {
      connections.push({
        from: `${nodeKeyMap.get(connection.from.nodeKey)}_p${connection.from.portIndex}`,
        to: `${nodeKeyMap.get(connection.to.nodeKey)}_p${connection.to.portIndex}`,
        colour: connection.colour,
        lineWidth: connection.lineWidth
      });
    });

    (Array.isArray(project.annotations) ? project.annotations : []).forEach(item => {
      if (!item || !['path', 'rect'].includes(item.kind)) return;
      const element = document.createElementNS('http://www.w3.org/2000/svg', item.kind);
      element.setAttribute('class', `canvas-annotation canvas-${item.kind === 'path' ? 'freehand' : 'rectangle'}`);
      Object.entries(item.attributes || {}).forEach(([name, value]) => {
        if (/^(d|x|y|width|height|rx|fill|stroke|stroke-width)$/.test(name)) {
          element.setAttribute(name, String(value));
        }
      });
      element.setAttribute('fill', item.kind === 'path' ? 'none' : (item.attributes?.fill || 'none'));
      annotationStyle = {
        colour: /^#[0-9a-f]{6}$/i.test(item.colour || '') ? item.colour : '#0284c7',
        lineWidth: Math.min(20, Math.max(1, Number(item.lineWidth) || 3))
      };
      element.setAttribute('stroke', annotationStyle.colour);
      element.setAttribute('stroke-width', annotationStyle.lineWidth);
      registerAnnotation(element);
      flowSvg.appendChild(element);
    });

    (Array.isArray(project.texts) ? project.texts : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const textBox = document.createElement('div');
      textBox.className = 'canvas-text';
      textBox.contentEditable = 'true';
      textBox.spellcheck = false;
      textBox.textContent = String(item.text || 'Text');
      textBox.style.left = `${Number(item.x) || 0}px`;
      textBox.style.top = `${Number(item.y) || 0}px`;
      registerCanvasElement(textBox);
      textBox.addEventListener('mousedown', event => {
        event.stopPropagation();
        if (mode === 'canvas-select') event.preventDefault();
      });
      textBox.addEventListener('blur', () => {
        if (!textBox.textContent.trim()) textBox.remove();
      });
      stage.appendChild(textBox);
    });

    if (project.view && typeof project.view === 'object') {
      scale = Math.min(CANVAS.maxZoom, Math.max(CANVAS.minZoom, Number(project.view.scale) || 1));
      panX = Number(project.view.panX) || 0;
      panY = Number(project.view.panY) || 0;
      transform();
      document.dispatchEvent(new CustomEvent('webflare:zoom'));
    }

    renderWires();
  }

  function notifyConnectionSelection() {
    const selectedIndex = [...selectedWires][0];
    const connection = connections[selectedIndex];
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', {
      detail: connection ? connectionDetail(connection) : null
    }));
  }

  function notifyCanvasElementSelection() {
    const annotation = [...selectedCanvasElements]
      .find(element => element.classList.contains('canvas-annotation'));
    document.dispatchEvent(new CustomEvent('webflare:annotation-selection', {
      detail: annotation ? annotationDetail(annotation) : null
    }));
  }

  function selectCanvasElement(element, preserveExisting = false) {
    selected.forEach(id => document.getElementById(id)?.classList.remove('selected'));
    selected.clear();
    selectedWires.clear();
    if (!preserveExisting) clearCanvasElementSelection();
    selectedCanvasElements.add(element);
    element.classList.add('selected');
    renderWires();
    notifyCanvasElementSelection();
  }

  function registerCanvasElement(element) {
    element.addEventListener('click', event => {
      if (mode !== 'canvas-select') return;
      event.preventDefault();
      event.stopPropagation();
      selectCanvasElement(element, event.shiftKey);
    });

    element.addEventListener('contextmenu', event => {
      if (mode !== 'canvas-select') return;
      event.preventDefault();
      event.stopPropagation();
      if (!selectedCanvasElements.has(element)) selectCanvasElement(element);
      showContextMenu(event.clientX, event.clientY);
    });
  }

  function registerAnnotation(element) {
    element.dataset.colour = annotationStyle.colour;
    element.dataset.lineWidth = annotationStyle.lineWidth;
    registerCanvasElement(element);
  }

  function setAnnotationStyle(style) {
    const nextStyle = {
      colour: style.colour || annotationStyle.colour,
      lineWidth: Number(style.lineWidth) || annotationStyle.lineWidth
    };

    if (selectedWires.size > 0) {
      selectedWires.forEach(index => {
        const connection = connections[index];
        if (!connection) return;
        connection.colour = nextStyle.colour;
        connection.lineWidth = nextStyle.lineWidth;
      });
      renderWires();
      return;
    }

    annotationStyle = nextStyle;

    selectedCanvasElements.forEach(element => {
      if (!element.classList.contains('canvas-annotation')) return;
      element.dataset.colour = annotationStyle.colour;
      element.dataset.lineWidth = annotationStyle.lineWidth;
      element.setAttribute('stroke', annotationStyle.colour);
      element.setAttribute('stroke-width', annotationStyle.lineWidth);
    });

  }

  function addTextBox(clientX, clientY) {
    const point = clientToCanvas(clientX, clientY);
    const textBox = document.createElement('div');
    textBox.className = 'canvas-text';
    textBox.contentEditable = 'true';
    textBox.spellcheck = false;
    textBox.textContent = 'Text';
    textBox.style.left = `${point.x}px`;
    textBox.style.top = `${point.y}px`;

    registerCanvasElement(textBox);
    textBox.addEventListener('mousedown', event => {
      event.stopPropagation();
      if (mode === 'canvas-select') event.preventDefault();
    });
    textBox.addEventListener('blur', () => {
      if (!textBox.textContent.trim()) textBox.remove();
    });

    stage.appendChild(textBox);
    requestAnimationFrame(() => {
      textBox.focus();
      const range = document.createRange();
      range.selectNodeContents(textBox);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
  }

  function startFreehand(event) {
    event.preventDefault();
    deselect();

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const points = [clientToCanvas(event.clientX, event.clientY)];
    path.setAttribute('class', 'canvas-annotation canvas-freehand');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', annotationStyle.colour);
    path.setAttribute('stroke-width', annotationStyle.lineWidth);
    registerAnnotation(path);
    flowSvg.appendChild(path);

    const renderPath = () => {
      const commands = points.map((point, index) =>
        `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`);
      if (points.length === 1) {
        commands.push(`L ${points[0].x + 0.01} ${points[0].y + 0.01}`);
      }
      path.setAttribute('d', commands.join(' '));
    };

    const move = moveEvent => {
      const point = clientToCanvas(moveEvent.clientX, moveEvent.clientY);
      const previous = points[points.length - 1];
      if (Math.hypot(point.x - previous.x, point.y - previous.y) < 0.5) return;
      points.push(point);
      renderPath();
    };

    const finish = () => {
      renderPath();
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', finish);
      window.removeEventListener('blur', finish);
    };

    renderPath();
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', finish);
    window.addEventListener('blur', finish, { once: true });
  }

  function startRectangle(event) {
    event.preventDefault();
    deselect();

    const start = clientToCanvas(event.clientX, event.clientY);
    const rectangle = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rectangle.setAttribute('class', 'canvas-annotation canvas-rectangle');
    rectangle.setAttribute('x', start.x);
    rectangle.setAttribute('y', start.y);
    rectangle.setAttribute('width', 0);
    rectangle.setAttribute('height', 0);
    rectangle.setAttribute('rx', 3);
    rectangle.setAttribute('fill', 'none');
    rectangle.setAttribute('stroke', annotationStyle.colour);
    rectangle.setAttribute('stroke-width', annotationStyle.lineWidth);
    registerAnnotation(rectangle);
    flowSvg.appendChild(rectangle);

    let moved = false;
    const move = moveEvent => {
      moved = true;
      const current = clientToCanvas(moveEvent.clientX, moveEvent.clientY);
      rectangle.setAttribute('x', Math.min(start.x, current.x));
      rectangle.setAttribute('y', Math.min(start.y, current.y));
      rectangle.setAttribute('width', Math.abs(current.x - start.x));
      rectangle.setAttribute('height', Math.abs(current.y - start.y));
    };

    const finish = () => {
      if (!moved || (
        Number(rectangle.getAttribute('width')) < 3 &&
        Number(rectangle.getAttribute('height')) < 3
      )) {
        rectangle.setAttribute('x', start.x);
        rectangle.setAttribute('y', start.y);
        rectangle.setAttribute('width', 120);
        rectangle.setAttribute('height', 80);
      }
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', finish);
      window.removeEventListener('blur', finish);
    };

    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', finish);
    window.addEventListener('blur', finish, { once: true });
  }

  function getPortCenter(port) {
    const rect = port.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2
    };
  }

  function getConnectionValidation(source, target) {
    if (!target || target === source || !target.classList.contains('port')) {
      return { valid: false, action: null };
    }

    const sourceNode = nodes.find(node => node.id === source.dataset.nodeId);
    const targetNode = nodes.find(node => node.id === target.dataset.nodeId);

    return validateConnection(
      {
        type: source.dataset.portType,
        nodeId: source.dataset.nodeId,
        equipmentType: sourceNode?.model.type
      },
      {
        type: target.dataset.portType,
        nodeId: target.dataset.nodeId,
        equipmentType: targetNode?.model.type
      }
    );
  }

  function isValidConnectionTarget(source, target) {
    return getConnectionValidation(source, target).valid;
  }

  function findSnapTarget(source, clientX, clientY) {
    let nearest = null;
    let nearestDistance = PORT_SNAP_RADIUS;

    stage.querySelectorAll('.port').forEach(port => {
      if (!isValidConnectionTarget(source, port)) return;
      const center = getPortCenter(port);
      const distance = Math.hypot(center.x - clientX, center.y - clientY);
      if (distance <= nearestDistance) {
        nearest = port;
        nearestDistance = distance;
      }
    });

    return nearest;
  }

  function connectThroughNewModel(source, target, action) {
    const insertedModel = action === 'insert-connector' ? CONNECTOR_MODEL : PIPE_MODEL;
    const insertedType = action === 'insert-connector' ? 'Connector' : 'Pipe';
    if (!insertedModel) throw new Error(`The ${insertedType} model definition is required.`);

    const stageRect = stage.getBoundingClientRect();
    const sourceCenter = getPortCenter(source);
    const targetCenter = getPortCenter(target);
    const insertedX = ((sourceCenter.x + targetCenter.x) / 2 - stageRect.left) / scale - CANVAS.nodeSize / 2;
    const insertedY = ((sourceCenter.y + targetCenter.y) / 2 - stageRect.top) / scale - CANVAS.nodeSize / 2;
    const insertedId = createNode(insertedModel, insertedX, insertedY);
    const insertedElement = document.getElementById(insertedId);
    const insertedInlet = insertedElement?.querySelector('.port.inlet');
    const insertedOutlet = insertedElement?.querySelector('.port.outlet');

    if (!insertedInlet || !insertedOutlet) {
      document.getElementById(insertedId)?.remove();
      nodes = nodes.filter(node => node.id !== insertedId);
      throw new Error(`The automatically inserted ${insertedType} requires an inlet and an outlet.`);
    }

    connections.push(
      createConnection(source.id, insertedInlet.id),
      createConnection(insertedOutlet.id, target.id)
    );
  }

  function portDown(event) {
    if (mode !== 'select' || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();

    const start = event.currentTarget;
    if (start.dataset.portType !== 'outlet') return;

    const stageRect = stage.getBoundingClientRect();
    const startCenter = getPortCenter(start);
    const x1 = (startCenter.x - stageRect.left) / scale;
    const y1 = (startCenter.y - stageRect.top) / scale;
    let activeTarget = null;

    start.classList.add('connecting-source');
    container.classList.add('is-connecting');
    dragWire.style.display = 'block';

    const setActiveTarget = target => {
      if (target === activeTarget) return;
      activeTarget?.classList.remove('connection-target');
      activeTarget = target;
      activeTarget?.classList.add('connection-target');
    };

    const drawTo = (clientX, clientY) => {
      const target = findSnapTarget(start, clientX, clientY);
      setActiveTarget(target);

      const end = target ? getPortCenter(target) : { x: clientX, y: clientY };
      const x2 = (end.x - stageRect.left) / scale;
      const y2 = (end.y - stageRect.top) / scale;
      const dx = Math.max(30, Math.abs(x2 - x1) / 2);
      dragWire.setAttribute('d',
        `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
    };

    const cleanup = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      window.removeEventListener('blur', cancel);
      start.classList.remove('connecting-source');
      activeTarget?.classList.remove('connection-target');
      container.classList.remove('is-connecting');
      dragWire.style.display = 'none';
    };

    const move = moveEvent => {
      drawTo(moveEvent.clientX, moveEvent.clientY);
    };

    const up = upEvent => {
      const target = activeTarget || findSnapTarget(start, upEvent.clientX, upEvent.clientY);
      const validation = getConnectionValidation(start, target);
      cleanup();
      if (!validation.valid) return;

      if (validation.action === 'insert-pipe' || validation.action === 'insert-connector') {
        connectThroughNewModel(start, target, validation.action);
      } else {
        connections.push(createConnection(start.id, target.id));
      }
      renderWires();
    };

    const cancel = () => cleanup();

    drawTo(event.clientX, event.clientY);
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    window.addEventListener('blur', cancel, { once: true });
  }

  function renderWires() {
    flowSvg.querySelectorAll('.wire').forEach(wire => wire.remove());
    const stageRect = stage.getBoundingClientRect();

    connections.forEach((connection, index) => {
      const fromPort = document.getElementById(connection.from);
      const toPort = document.getElementById(connection.to);
      if (!fromPort || !toPort) return;

      const fromRect = fromPort.getBoundingClientRect();
      const toRect = toPort.getBoundingClientRect();
      const x1 = (fromRect.left + fromRect.width / 2 - stageRect.left) / scale;
      const y1 = (fromRect.top + fromRect.height / 2 - stageRect.top) / scale;
      const x2 = (toRect.left + toRect.width / 2 - stageRect.left) / scale;
      const y2 = (toRect.top + toRect.height / 2 - stageRect.top) / scale;
      const dx = Math.max(30, Math.abs(x2 - x1) / 2);

      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d',
        `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
      path.setAttribute('class', `wire ${selectedWires.has(index) ? 'selected' : ''}`);
      path.setAttribute('marker-end', 'url(#arrow)');
      path.style.stroke = connection.colour || DEFAULT_CONNECTION_STYLE.colour;
      path.style.strokeWidth = connection.lineWidth || DEFAULT_CONNECTION_STYLE.lineWidth;

      path.addEventListener('click', event => {
        if (mode !== 'select' && mode !== 'canvas-select') return;
        event.stopPropagation();
        if (!event.shiftKey) deselect();
        selectedWires.add(index);
        renderWires();
        notifyConnectionSelection();
      });

      path.addEventListener('contextmenu', event => {
        if (mode !== 'select' && mode !== 'canvas-select') return;
        event.preventDefault();
        event.stopPropagation();
        if (!selectedWires.has(index)) {
          deselect();
          selectedWires.add(index);
        }
        renderWires();
        notifyConnectionSelection();
        showContextMenu(event.clientX, event.clientY);
      });

      flowSvg.appendChild(path);
    });
  }

  function finishSelectionBox() {
    selectionBox.style.display = 'none';
  }

  container.addEventListener('mousedown', event => {
    hideContextMenu();
    if (event.target.closest(
      '#floating-dock,#quick-access-toolbar,#zoom-controller,#model-palette,#shape-editor,#flowsheet-summary,#context-menu'
    )) return;

    if (mode === 'hand' || event.button === 1) {
      isPanning = true;
      container.classList.add('is-panning');
      const startX = event.clientX - panX;
      const startY = event.clientY - panY;

      const move = moveEvent => {
        if (!isPanning) return;
        panX = moveEvent.clientX - startX;
        panY = moveEvent.clientY - startY;
        transform();
      };

      const up = () => {
        isPanning = false;
        container.classList.remove('is-panning');
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };

      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
      return;
    }

    if (event.button !== 0) return;
    if (mode === 'text') {
      addTextBox(event.clientX, event.clientY);
      return;
    }
    if (mode === 'draw') {
      startFreehand(event);
      return;
    }
    if (mode === 'shape') {
      startRectangle(event);
      return;
    }

    if ((mode !== 'select' && mode !== 'canvas-select') ||
        !(event.target === container || event.target === stage || event.target === flowSvg)) return;

    if (!event.shiftKey) deselect();
    const rect = container.getBoundingClientRect();
    const startX = event.clientX - rect.left;
    const startY = event.clientY - rect.top;

    Object.assign(selectionBox.style, {
      left: `${startX}px`,
      top: `${startY}px`,
      width: '0px',
      height: '0px',
      display: 'block'
    });

    const move = moveEvent => {
      const currentX = moveEvent.clientX - rect.left;
      const currentY = moveEvent.clientY - rect.top;
      const left = Math.min(startX, currentX);
      const top = Math.min(startY, currentY);
      const width = Math.abs(currentX - startX);
      const height = Math.abs(currentY - startY);

      Object.assign(selectionBox.style, {
        left: `${left}px`, top: `${top}px`,
        width: `${width}px`, height: `${height}px`
      });

      if (mode === 'select') {
        const canvasLeft = (left - panX) / scale;
        const canvasTop = (top - panY) / scale;
        const canvasRight = (left + width - panX) / scale;
        const canvasBottom = (top + height - panY) / scale;

        nodes.forEach(node => {
          const hit = node.x < canvasRight && node.x + 54 > canvasLeft &&
                      node.y < canvasBottom && node.y + 54 > canvasTop;
          const element = document.getElementById(node.id);
          if (hit) {
            selected.add(node.id);
            element?.classList.add('selected');
          } else if (!event.shiftKey) {
            selected.delete(node.id);
            element?.classList.remove('selected');
          }
        });
        return;
      }

      const selectionRect = {
        left: rect.left + left,
        top: rect.top + top,
        right: rect.left + left + width,
        bottom: rect.top + top + height
      };
      stage.querySelectorAll('.canvas-annotation,.canvas-text').forEach(element => {
        const elementRect = element.getBoundingClientRect();
        const hit = elementRect.left < selectionRect.right &&
                    elementRect.right > selectionRect.left &&
                    elementRect.top < selectionRect.bottom &&
                    elementRect.bottom > selectionRect.top;
        if (hit) {
          selectedCanvasElements.add(element);
          element.classList.add('selected');
        } else if (!event.shiftKey) {
          selectedCanvasElements.delete(element);
          element.classList.remove('selected');
        }
      });
    };

    const up = () => {
      finishSelectionBox();
      if (mode === 'canvas-select') notifyCanvasElementSelection();
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      window.removeEventListener('mouseup', up);
    };

    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
    window.addEventListener('mouseup', up);
  });

  container.addEventListener('contextmenu', event => {
    if (event.target.closest('#floating-dock,#quick-access-toolbar,#zoom-controller,#model-palette,#shape-editor,#flowsheet-summary,#context-menu')) return;
    event.preventDefault();
    showContextMenu(event.clientX, event.clientY);
  });

  container.addEventListener('mousemove', event => {
    const overToolUi = event.target.closest(
      '#floating-dock,#quick-access-toolbar,#zoom-controller,#model-palette,#shape-editor,#flowsheet-summary,#context-menu'
    );
    if (mode !== 'draw' || overToolUi) {
      drawCursor.hidden = true;
      return;
    }
    drawCursor.hidden = false;
    drawCursor.style.left = `${event.clientX}px`;
    drawCursor.style.top = `${event.clientY}px`;
  });

  container.addEventListener('mouseleave', () => drawCursor.hidden = true);

  container.addEventListener('wheel', event => {
    if (event.target.closest('#quick-access-toolbar,#zoom-controller,#model-palette,#shape-editor,#flowsheet-summary')) return;
    event.preventDefault();
    const rect = container.getBoundingClientRect();
    const previousScale = scale;
    const nextScale = Math.min(
      CANVAS.maxZoom,
      Math.max(CANVAS.minZoom, scale + (event.deltaY < 0 ? CANVAS.zoomStep : -CANVAS.zoomStep))
    );
    panX -= (event.clientX - rect.left - panX) * (nextScale / previousScale - 1);
    panY -= (event.clientY - rect.top - panY) * (nextScale / previousScale - 1);
    scale = nextScale;
    transform();
    renderWires();
    document.dispatchEvent(new CustomEvent('webflare:zoom'));
  }, { passive: false });

  document.querySelector('#menu-select-all')?.addEventListener('click', () => {
    selectAllFlowsheetElements();
    hideContextMenu();
  });
  document.querySelector('#menu-unselect-all')?.addEventListener('click', () => {
    unselectAllFlowsheetElements();
    hideContextMenu();
  });
  document.querySelector('#menu-rename')?.addEventListener('click', () => {
    if (selected.size === 1) rename([...selected][0]);
    hideContextMenu();
  });
  document.querySelector('#menu-rotate-clockwise')?.addEventListener('click', () => {
    rotateSelectedNodes(90);
    hideContextMenu();
  });
  document.querySelector('#menu-rotate-counterclockwise')?.addEventListener('click', () => {
    rotateSelectedNodes(-90);
    hideContextMenu();
  });
  document.querySelector('#menu-flip-horizontal')?.addEventListener('click', () => {
    flipSelectedNodes('horizontal');
    hideContextMenu();
  });
  document.querySelector('#menu-flip-vertical')?.addEventListener('click', () => {
    flipSelectedNodes('vertical');
    hideContextMenu();
  });
  document.querySelector('#menu-copy')?.addEventListener('click', () => {
    copySelected();
    hideContextMenu();
  });
  document.querySelector('#menu-cut')?.addEventListener('click', () => {
    cutSelected();
    hideContextMenu();
  });
  document.querySelector('#menu-paste')?.addEventListener('click', () => {
    pasteClipboard(lastContextPosition.x, lastContextPosition.y);
    hideContextMenu();
  });
  document.querySelector('#menu-clone')?.addEventListener('click', () => {
    cloneSelected();
    hideContextMenu();
  });
  document.querySelector('#menu-delete')?.addEventListener('click', () => {
    deleteSelected();
    hideContextMenu();
  });

  document.addEventListener('mousedown', event => {
    if (!event.target.closest('#context-menu')) hideContextMenu();
  });

  document.addEventListener('keydown', event => {
    if (event.target.matches('input,textarea,[contenteditable="true"]')) return;
    if (event.key === 'Delete' || event.key === 'Backspace') deleteSelected();
    if (event.key === 'F2' && selected.size === 1) rename([...selected][0]);
    if (!(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() === 'c') copySelected();
    if (event.key.toLowerCase() === 'x') cutSelected();
    if (event.key.toLowerCase() === 'v') pasteClipboard();
    if (event.key.toLowerCase() === 'a') selectAllFlowsheetElements();
    if (event.key.toLowerCase() === 'd') {
      event.preventDefault();
      cloneSelected();
    }
  });

  window.addEventListener('resize', renderWires);
  window.addEventListener('blur', finishSelectionBox);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) finishSelectionBox();
  });

  transform();

  return {
    setMode,
    getMode: () => mode,
    hasProjectContent,
    exportProject,
    resetProject,
    loadProject,
    focusNode,
    setCalculationStatus,
    hasSelectedAnnotation: () => selectedWires.size > 0 || [...selectedCanvasElements]
      .some(element => element.classList.contains('canvas-annotation')),
    setAnnotationStyle,
    getScale: () => scale,
    setScale,
    zoomBy,
    dropModel: (event, model) => {
      const rect = container.getBoundingClientRect();
      createNode(
        model,
        (event.clientX - rect.left - panX) / scale - 27,
        (event.clientY - rect.top - panY) / scale - 27
      );
    }
  };
}
