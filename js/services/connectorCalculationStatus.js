const CALCULATION_STATUSES = new Set(['solved', 'not_solved', 'under_defined']);
const DEFAULT_STATUS = 'under_defined';

function normalizeStatus(value) {
  return CALCULATION_STATUSES.has(value) ? value : DEFAULT_STATUS;
}

export function enableConnectorCalculationStatus(canvas) {
  if (!canvas || canvas.__connectorCalculationStatusEnabled) return canvas;

  const connectorStatuses = new Map();
  const originalExportProject = canvas.exportProject.bind(canvas);
  const originalLoadProject = canvas.loadProject.bind(canvas);
  const originalResetProject = canvas.resetProject.bind(canvas);
  const originalSetCalculationStatus = canvas.setCalculationStatus.bind(canvas);
  const stage = document.querySelector('#canvas-stage');

  function connectorNodes() {
    return originalExportProject().nodes.filter(node => node.type === 'Connector');
  }

  function applyStatus(nodeId, value) {
    const status = normalizeStatus(value);
    connectorStatuses.set(nodeId, status);
    const element = document.getElementById(nodeId);
    if (element) element.dataset.calculationStatus = status;
    return status;
  }

  function syncNewConnectors() {
    const activeIds = new Set();
    connectorNodes().forEach(node => {
      activeIds.add(node.id);
      applyStatus(node.id, connectorStatuses.get(node.id));
    });
    [...connectorStatuses.keys()].forEach(id => {
      if (!activeIds.has(id)) connectorStatuses.delete(id);
    });
  }

  canvas.exportProject = () => {
    const project = originalExportProject();
    project.nodes.forEach(node => {
      if (node.type !== 'Connector') return;
      node.calculationStatus = normalizeStatus(
        connectorStatuses.get(node.id) || document.getElementById(node.id)?.dataset.calculationStatus
      );
    });
    return project;
  };

  canvas.setCalculationStatus = (id, value) => {
    const node = originalExportProject().nodes.find(item => item.id === id);
    if (node?.type !== 'Connector') return originalSetCalculationStatus(id, value);

    const status = applyStatus(id, value);
    document.dispatchEvent(new CustomEvent('webflare:project-change'));
    return Boolean(status);
  };

  canvas.loadProject = project => {
    const requestedStatusesByTag = new Map(
      (Array.isArray(project?.nodes) ? project.nodes : [])
        .filter(node => node?.type === 'Connector')
        .map(node => [String(node.tag ?? node.name ?? ''), normalizeStatus(node.calculationStatus)])
    );

    connectorStatuses.clear();
    const result = originalLoadProject(project);
    connectorNodes().forEach(node => {
      applyStatus(node.id, requestedStatusesByTag.get(node.tag));
    });
    document.dispatchEvent(new CustomEvent('webflare:project-change'));
    return result;
  };

  canvas.resetProject = (...args) => {
    connectorStatuses.clear();
    return originalResetProject(...args);
  };

  if (stage) {
    const observer = new MutationObserver(syncNewConnectors);
    observer.observe(stage, { childList: true });
  }

  syncNewConnectors();
  Object.defineProperty(canvas, '__connectorCalculationStatusEnabled', {
    value: true,
    configurable: false,
    enumerable: false,
    writable: false
  });
  return canvas;
}
