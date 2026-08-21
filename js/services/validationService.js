const PIPE_TYPE = 'Pipe';
const CONNECTOR_TYPE = 'Connector';

function getEquipmentKind(type) {
  if (type === PIPE_TYPE) return 'pipe';
  if (type === CONNECTOR_TYPE) return 'connector';
  return 'non-pipe-equipment';
}

export function validateConnection(sourcePort, targetPort) {
  if (!sourcePort || !targetPort) return { valid: false, action: null, message: 'Both ports are required.' };
  if (sourcePort.type !== 'outlet') return { valid: false, action: null, message: 'Connection must start from an outlet.' };
  if (targetPort.type !== 'inlet') return { valid: false, action: null, message: 'Connection must end at an inlet.' };
  if (sourcePort.nodeId === targetPort.nodeId) return { valid: false, action: null, message: 'A unit cannot connect to itself.' };

  const sourceKind = getEquipmentKind(sourcePort.equipmentType);
  const targetKind = getEquipmentKind(targetPort.equipmentType);

  if (sourceKind === 'pipe' && targetKind === 'pipe') {
    return { valid: true, action: 'insert-connector', message: 'A Connector will be inserted between the Pipes.' };
  }

  const requiresPipe =
    (sourceKind === 'non-pipe-equipment' && targetKind === 'non-pipe-equipment') ||
    (sourceKind === 'connector' && targetKind === 'non-pipe-equipment') ||
    (sourceKind === 'non-pipe-equipment' && targetKind === 'connector');

  if (requiresPipe) {
    return { valid: true, action: 'insert-pipe', message: 'A Pipe will be inserted to satisfy the connection rule.' };
  }

  const isEquipmentPipePair =
    (sourceKind === 'non-pipe-equipment' && targetKind === 'pipe') ||
    (sourceKind === 'pipe' && targetKind === 'non-pipe-equipment');
  const isPipeConnectorPair =
    (sourceKind === 'pipe' && targetKind === 'connector') ||
    (sourceKind === 'connector' && targetKind === 'pipe');

  if (isEquipmentPipePair || isPipeConnectorPair) return { valid: true, action: 'direct', message: '' };
  return { valid: false, action: null, message: 'Connectors can connect only through Pipes.' };
}
