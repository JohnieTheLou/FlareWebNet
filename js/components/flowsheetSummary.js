function panelsOverlap(first, second) {
  if (!first || !second || first.hidden || second.hidden) return false;
  const firstRect = first.getBoundingClientRect();
  const secondRect = second.getBoundingClientRect();
  return firstRect.left < secondRect.right &&
    firstRect.right > secondRect.left &&
    firstRect.top < secondRect.bottom &&
    firstRect.bottom > secondRect.top;
}

const STATUS_OPTIONS = [
  { value: 'solved', label: 'Solved' },
  { value: 'under_defined', label: 'Under-defined' },
  { value: 'not_solved', label: 'Not solved' }
];

export function initFlowsheetSummary({ canvas, models }) {
  const panel = document.querySelector('#flowsheet-summary');
  const toggle = document.querySelector('#flowsheet-summary-toggle');
  const body = document.querySelector('#flowsheet-summary-body');
  const list = document.querySelector('#flowsheet-summary-list');
  const empty = document.querySelector('#flowsheet-summary-empty');
  const allFilter = document.querySelector('#summary-filter-all');
  const statusFilter = document.querySelector('#summary-filter-status');
  const nameFilter = document.querySelector('#summary-filter-name');
  const typeFilter = document.querySelector('#summary-filter-type');
  const solvedCount = document.querySelector('#summary-solved-count');
  const underDefinedCount = document.querySelector('#summary-under-defined-count');
  const notSolvedCount = document.querySelector('#summary-not-solved-count');
  const stage = document.querySelector('#canvas-stage');
  const palette = document.querySelector('#model-palette');
  const modelByType = new Map(models.map(model => [model.type, model]));

  let expanded = false;
  let activeNodeId = null;

  function unitOperations() {
    return canvas.exportProject().nodes
      .sort((left, right) => left.tag.localeCompare(right.tag, undefined, {
        numeric: true,
        sensitivity: 'base'
      }));
  }

  function setExpanded(value) {
    expanded = Boolean(value);
    panel.classList.toggle('is-collapsed', !expanded);
    body.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) {
      document.dispatchEvent(new CustomEvent('webflare:summary-open'));
      render();
    }
  }

  function updateTypeFilter(nodes) {
    const selectedType = typeFilter.value;
    const types = [...new Set(nodes.map(node => node.type))]
      .sort((left, right) => left.localeCompare(right));
    typeFilter.replaceChildren(new Option('Type', ''));
    types.forEach(type => typeFilter.add(new Option(modelByType.get(type)?.label || type, type)));
    typeFilter.value = types.includes(selectedType) ? selectedType : '';
  }

  function renderCounts(nodes) {
    const counts = { solved: 0, under_defined: 0, not_solved: 0 };
    nodes.forEach(node => {
      const status = counts[node.calculationStatus] === undefined
        ? 'under_defined'
        : node.calculationStatus;
      counts[status] += 1;
    });
    solvedCount.textContent = counts.solved;
    underDefinedCount.textContent = counts.under_defined;
    notSolvedCount.textContent = counts.not_solved;
  }

  function matchesFilters(node) {
    const status = node.calculationStatus || 'under_defined';
    const name = nameFilter.value.trim().toLocaleLowerCase();
    return (!statusFilter.value || status === statusFilter.value) &&
      (!name || node.tag.toLocaleLowerCase().includes(name)) &&
      (!typeFilter.value || node.type === typeFilter.value);
  }

  function statusSelect(node) {
    const select = document.createElement('select');
    const currentStatus = node.calculationStatus || 'under_defined';
    select.className = `summary-status-select status-${currentStatus.replace('_', '-')}`;
    select.setAttribute('aria-label', `Calculation state for ${node.tag}`);
    STATUS_OPTIONS.forEach(status => select.add(new Option(status.label, status.value)));
    select.value = currentStatus;
    select.addEventListener('mousedown', event => event.stopPropagation());
    select.addEventListener('dblclick', event => event.stopPropagation());
    select.addEventListener('change', event => {
      event.stopPropagation();
      canvas.setCalculationStatus(node.id, select.value);
      render();
    });
    return select;
  }

  function createRow(node) {
    const row = document.createElement('div');
    row.className = `summary-row${activeNodeId === node.id ? ' is-active' : ''}`;
    row.dataset.nodeId = node.id;
    row.setAttribute('role', 'listitem');
    row.tabIndex = 0;
    row.title = `Double-click to locate ${node.tag}`;

    const icon = document.createElement('span');
    icon.className = 'summary-row-icon';
    icon.innerHTML = modelByType.get(node.type)?.svg || '';

    const name = document.createElement('span');
    name.className = 'summary-row-name';
    name.textContent = node.tag;

    const locate = () => {
      activeNodeId = node.id;
      canvas.focusNode(node.id, panel.getBoundingClientRect().width + 56);
      render();
    };
    row.addEventListener('click', () => {
      activeNodeId = node.id;
      list.querySelectorAll('.summary-row').forEach(item =>
        item.classList.toggle('is-active', item === row));
    });
    row.addEventListener('dblclick', locate);
    row.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      locate();
    });

    row.append(icon, name, statusSelect(node));
    return row;
  }

  function render() {
    const nodes = unitOperations();
    renderCounts(nodes);
    updateTypeFilter(nodes);
    const filtered = nodes.filter(matchesFilters);
    list.replaceChildren(...filtered.map(createRow));
    list.hidden = filtered.length === 0;
    empty.hidden = filtered.length !== 0;
    allFilter.classList.toggle('active',
      !statusFilter.value && !nameFilter.value.trim() && !typeFilter.value);
  }

  function resetFilters() {
    statusFilter.value = '';
    nameFilter.value = '';
    typeFilter.value = '';
    render();
  }

  toggle.addEventListener('click', () => setExpanded(!expanded));
  allFilter.addEventListener('click', resetFilters);
  statusFilter.addEventListener('change', render);
  nameFilter.addEventListener('input', render);
  typeFilter.addEventListener('change', render);
  document.addEventListener('webflare:palette-open', () => {
    if (expanded && panelsOverlap(panel, palette)) setExpanded(false);
  });
  document.addEventListener('webflare:project-change', render);

  const observer = new MutationObserver(render);
  observer.observe(stage, { childList: true, characterData: true, subtree: true });

  setExpanded(false);
  render();
  return { render, collapse: () => setExpanded(false) };
}
