import { MODEL_DEFINITIONS } from '../models/equipmentDefinitions.js';

const EQUIPMENT_SECTIONS = Object.freeze([
  { section: 'Connectors', item: 'Connector', type: 'Connector' },
  { section: 'ControlValves', item: 'ControlValve', type: 'ControlValve' },
  { section: 'FlowBleeds', item: 'FlowBleed', type: 'FlowBleed' },
  { section: 'HorizontalSeparators', item: 'HorizontalSeparator', type: 'HorizontalSeparator' },
  { section: 'OrificePlates', item: 'OrificePlate', type: 'OrificePlate' },
  { section: 'Pipes', item: 'Pipe', type: 'Pipe' },
  { section: 'ReliefValves', item: 'ReliefValve', type: 'ReliefValve' },
  { section: 'Tees', item: 'Tee', type: 'Tee' },
  { section: 'FlareTips', item: 'FlareTip', type: 'FlareTip' },
  { section: 'VerticalSeparators', item: 'VerticalSeparator', type: 'VerticalSeparator' }
]);

const CONNECTION_FIELDS = Object.freeze([
  { name: 'UpstreamConnection', localPort: 1 },
  { name: 'DownstreamConnection', localPort: 2 },
  { name: 'BranchstreamConnection', localPort: 3 }
]);

const FLARENET_TO_WEB_PORT = Object.freeze({
  Connector: Object.freeze({ 1: 0, 2: 1 }),
  ControlValve: Object.freeze({ 1: 0 }),
  FlowBleed: Object.freeze({ 1: 0, 2: 1 }),
  FlareTip: Object.freeze({ 1: 0 }),
  HorizontalSeparator: Object.freeze({ 1: 0, 2: 2, 3: 1 }),
  OrificePlate: Object.freeze({ 1: 0, 2: 1 }),
  Pipe: Object.freeze({ 1: 0, 2: 1 }),
  ReliefValve: Object.freeze({ 1: 0 }),
  Tee: Object.freeze({ 1: 0, 2: 2, 3: 1 }),
  VerticalSeparator: Object.freeze({ 1: 0, 2: 1 })
});

const IMPORT_OFFSET_X = 320;
const IMPORT_OFFSET_Y = 80;

export class FlareNetImportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FlareNetImportError';
  }
}

function directChild(element, tagName) {
  return [...(element?.children || [])].find(child => child.tagName === tagName) || null;
}

function directChildren(element, tagName) {
  return [...(element?.children || [])].filter(child => child.tagName === tagName);
}

function valueOf(element, tagName) {
  return directChild(element, tagName)?.getAttribute('Value') ?? '';
}

function numericValue(element, tagName) {
  const raw = valueOf(element, tagName).trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function normalizePortNumber(value) {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : null;
}

function endpointKey(name, port) {
  return `${name}\u0000${port}`;
}

function connectionKey(left, right) {
  return [endpointKey(left.name, left.port), endpointKey(right.name, right.port)]
    .sort()
    .join('\u0001');
}

function modelForType(type) {
  return MODEL_DEFINITIONS.find(model => model.type === type) || null;
}

function webPortIndex(type, flareNetPort) {
  const index = FLARENET_TO_WEB_PORT[type]?.[flareNetPort];
  return Number.isInteger(index) ? index : null;
}

function defaultPortRole(type, flareNetPort) {
  const model = modelForType(type);
  const index = webPortIndex(type, flareNetPort);
  return model && index !== null ? model.ports[index]?.type || null : null;
}

function decodeRotationFlip(value) {
  const code = Math.min(7, Math.max(0, Math.trunc(Number(value) || 0)));

  if (code < 4) {
    return { rotation: code * 90, flipHorizontal: false, flipVertical: false };
  }

  // FlareNet's RotationFlipType follows the eight-state RotateFlip convention.
  // CSS applies rotate() before the stored scale flip matrix, so 90/270 are
  // swapped for the flipped states to preserve the same visual orientation.
  const flippedRotation = { 4: 0, 5: 270, 6: 180, 7: 90 }[code];
  return {
    rotation: flippedRotation,
    flipHorizontal: true,
    flipVertical: false
  };
}

async function progress(onProgress, percent, message) {
  onProgress?.(percent, message);
  await new Promise(resolve => requestAnimationFrame(resolve));
}

function validateFlareNetDocument(document) {
  const root = document.documentElement;
  if (!root || root.tagName !== 'Flarenet_Data') {
    throw new FlareNetImportError(
      'This XML is not a FlareNet flowsheet. The root element must be <Flarenet_Data>.'
    );
  }

  const layout = directChild(root, 'PFDLayout');
  if (!layout || directChildren(layout, 'PFDItem').length === 0) {
    throw new FlareNetImportError(
      'This XML does not contain a FlareNet PFD layout and cannot be imported.'
    );
  }

  const hasEquipmentSection = EQUIPMENT_SECTIONS.some(definition => {
    const section = directChild(root, definition.section);
    return section && directChildren(section, definition.item).length > 0;
  });

  if (!hasEquipmentSection) {
    throw new FlareNetImportError(
      'No supported FlareNet unit operations were found in this XML.'
    );
  }
}

function extractLayout(root) {
  const layout = directChild(root, 'PFDLayout');
  const layoutByName = new Map();

  directChildren(layout, 'PFDItem').forEach(item => {
    const name = valueOf(item, 'ItemName').trim();
    if (!name) return;

    const x = numericValue(item, 'XPosition');
    const y = numericValue(item, 'YPosition');
    if (x === null || y === null) return;

    layoutByName.set(name, {
      x,
      y,
      transform: decodeRotationFlip(valueOf(item, 'RotationFlipType'))
    });
  });

  return layoutByName;
}

function extractEquipment(root, layoutByName) {
  const equipment = new Map();
  const warnings = [];

  EQUIPMENT_SECTIONS.forEach(definition => {
    const section = directChild(root, definition.section);
    if (!section) return;

    directChildren(section, definition.item).forEach(element => {
      const name = valueOf(element, 'Name').trim();
      if (!name) {
        warnings.push(`${definition.type}: skipped an unnamed object.`);
        return;
      }
      if (equipment.has(name)) {
        throw new FlareNetImportError(
          `The FlareNet XML contains duplicate object name "${name}".`
        );
      }

      const layout = layoutByName.get(name);
      equipment.set(name, {
        name,
        type: definition.type,
        element,
        layout
      });
    });
  });

  if (equipment.size === 0) {
    throw new FlareNetImportError('No supported FlareNet unit operations could be imported.');
  }

  return { equipment, warnings };
}

function extractConnections(equipment) {
  const connections = new Map();
  const warnings = [];

  equipment.forEach(item => {
    CONNECTION_FIELDS.forEach(field => {
      const remoteName = valueOf(item.element, field.name).trim();
      if (!remoteName) return;

      const remote = equipment.get(remoteName);
      if (!remote) {
        warnings.push(
          `${item.name}: connection to unsupported or missing object "${remoteName}" was skipped.`
        );
        return;
      }

      const remotePort = normalizePortNumber(valueOf(item.element, `${field.name}At`));
      if (remotePort === null) {
        warnings.push(`${item.name}: connection to "${remoteName}" has no valid port number.`);
        return;
      }

      const localPort = field.localPort;
      if (webPortIndex(item.type, localPort) === null ||
          webPortIndex(remote.type, remotePort) === null) {
        warnings.push(
          `${item.name} ↔ ${remoteName}: an unsupported FlareNet port was skipped.`
        );
        return;
      }

      const left = { name: item.name, type: item.type, port: localPort };
      const right = { name: remote.name, type: remote.type, port: remotePort };
      const key = connectionKey(left, right);
      if (!connections.has(key)) connections.set(key, { left, right });
    });
  });

  return { connections: [...connections.values()], warnings };
}

function distancesToTips(equipment, connections) {
  const adjacency = new Map([...equipment.keys()].map(name => [name, new Set()]));
  connections.forEach(connection => {
    adjacency.get(connection.left.name)?.add(connection.right.name);
    adjacency.get(connection.right.name)?.add(connection.left.name);
  });

  const distances = new Map();
  const queue = [];

  equipment.forEach(item => {
    if (item.type !== 'FlareTip') return;
    distances.set(item.name, 0);
    queue.push(item.name);
  });

  for (let index = 0; index < queue.length; index += 1) {
    const name = queue[index];
    const nextDistance = distances.get(name) + 1;
    adjacency.get(name)?.forEach(neighbor => {
      if (distances.has(neighbor)) return;
      distances.set(neighbor, nextDistance);
      queue.push(neighbor);
    });
  }

  return distances;
}

function orientConnection(connection, distances) {
  const leftDistance = distances.get(connection.left.name);
  const rightDistance = distances.get(connection.right.name);

  if (Number.isFinite(leftDistance) && Number.isFinite(rightDistance) &&
      leftDistance !== rightDistance) {
    return leftDistance > rightDistance
      ? { from: connection.left, to: connection.right }
      : { from: connection.right, to: connection.left };
  }

  const leftRole = defaultPortRole(connection.left.type, connection.left.port);
  const rightRole = defaultPortRole(connection.right.type, connection.right.port);

  if (leftRole === 'outlet' && rightRole === 'inlet') {
    return { from: connection.left, to: connection.right };
  }
  if (rightRole === 'outlet' && leftRole === 'inlet') {
    return { from: connection.right, to: connection.left };
  }

  if (connection.left.type === 'FlareTip') {
    return { from: connection.right, to: connection.left };
  }
  if (connection.right.type === 'FlareTip') {
    return { from: connection.left, to: connection.right };
  }

  return { from: connection.left, to: connection.right };
}

function buildProject(equipment, rawConnections, layoutByName) {
  const ids = new Map();
  const nodes = [];
  const missingLayout = [];

  let fallbackIndex = 0;
  equipment.forEach((item, name) => {
    const model = modelForType(item.type);
    if (!model) return;

    const nodeId = `flarenet-${nodes.length + 1}`;
    ids.set(name, nodeId);

    let x;
    let y;
    let transform = { rotation: 0, flipHorizontal: false, flipVertical: false };

    if (item.layout) {
      x = item.layout.x + IMPORT_OFFSET_X;
      y = item.layout.y + IMPORT_OFFSET_Y;
      transform = item.layout.transform;
    } else {
      const column = fallbackIndex % 6;
      const row = Math.floor(fallbackIndex / 6);
      x = IMPORT_OFFSET_X + column * 110;
      y = IMPORT_OFFSET_Y + 700 + row * 100;
      fallbackIndex += 1;
      missingLayout.push(name);
    }

    nodes.push({
      id: nodeId,
      type: item.type,
      tag: name,
      calculationStatus: item.type === 'Connector' ? undefined : 'under_defined',
      x,
      y,
      ...(transform.rotation ? { rotation: transform.rotation } : {}),
      ...(transform.flipHorizontal ? { flipHorizontal: true } : {}),
      ...(transform.flipVertical ? { flipVertical: true } : {})
    });
  });

  const distances = distancesToTips(equipment, rawConnections);
  const connections = rawConnections
    .map(connection => orientConnection(connection, distances))
    .map(connection => {
      const fromNodeId = ids.get(connection.from.name);
      const toNodeId = ids.get(connection.to.name);
      const fromPortIndex = webPortIndex(connection.from.type, connection.from.port);
      const toPortIndex = webPortIndex(connection.to.type, connection.to.port);

      if (!fromNodeId || !toNodeId || fromPortIndex === null || toPortIndex === null) return null;
      return {
        from: { nodeId: fromNodeId, portIndex: fromPortIndex },
        to: { nodeId: toNodeId, portIndex: toPortIndex }
      };
    })
    .filter(Boolean);

  return {
    project: {
      format: 'FlareWebNet',
      version: 1,
      nodes,
      connections,
      annotations: [],
      texts: [],
      view: { scale: 1, panX: 0, panY: 0 }
    },
    missingLayout,
    stats: {
      unitOperations: nodes.length,
      connections: connections.length,
      layoutItems: layoutByName.size
    }
  };
}

export async function importFlareNetFile(file, { onProgress } = {}) {
  if (!(file instanceof File)) {
    throw new FlareNetImportError('No XML file was selected for import.');
  }
  if (!/\.xml$/i.test(file.name)) {
    throw new FlareNetImportError('Only XML files can be imported.');
  }

  await progress(onProgress, 5, 'Reading XML file…');
  const text = await file.text();

  await progress(onProgress, 15, 'Parsing XML…');
  const parser = new DOMParser();
  const document = parser.parseFromString(text, 'application/xml');
  if (document.querySelector('parsererror')) {
    throw new FlareNetImportError('The selected file is not a valid XML document.');
  }

  await progress(onProgress, 25, 'Checking FlareNet flowsheet signature…');
  validateFlareNetDocument(document);
  const root = document.documentElement;

  await progress(onProgress, 40, 'Reading PFD layout…');
  const layoutByName = extractLayout(root);

  await progress(onProgress, 55, 'Translating unit operations…');
  const extracted = extractEquipment(root, layoutByName);

  await progress(onProgress, 72, 'Resolving port connections…');
  const network = extractConnections(extracted.equipment);

  await progress(onProgress, 86, 'Building FlareWebNet flowsheet…');
  const built = buildProject(extracted.equipment, network.connections, layoutByName);

  await progress(onProgress, 92, 'Preparing canvas…');

  return {
    ...built,
    warnings: [
      ...extracted.warnings,
      ...network.warnings,
      ...built.missingLayout.map(name => `${name}: no PFD position was found; a fallback position was used.`)
    ]
  };
}
