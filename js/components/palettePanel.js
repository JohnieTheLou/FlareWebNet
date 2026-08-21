function panelsOverlap(first, second) {
  if (!first || !second || first.hidden || second.hidden) return false;
  const firstRect = first.getBoundingClientRect();
  const secondRect = second.getBoundingClientRect();
  return firstRect.left < secondRect.right &&
    firstRect.right > secondRect.left &&
    firstRect.top < secondRect.bottom &&
    firstRect.bottom > secondRect.top;
}

export function initPalette({ models, onDropModel }) {
  const palette = document.querySelector('#palette');
  const panel = document.querySelector('#model-palette');
  const handle = document.querySelector('#palette-drag-handle');
  const close = document.querySelector('#btn-close-palette');
  const toggle = document.querySelector('#btn-palette');

  models.forEach(model => {
    const item = document.createElement('div');
    item.className = 'palette-item';
    item.draggable = true;
    item.title = model.label;
    item.innerHTML = `${model.svg}<div class="palette-label">${model.label}</div>`;
    item.addEventListener('dragstart', event =>
      event.dataTransfer.setData('application/json', JSON.stringify(model)));
    palette.appendChild(item);
  });

  close.addEventListener('click', () => panel.hidden = true);
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) document.dispatchEvent(new CustomEvent('webflare:palette-open'));
  });
  document.addEventListener('webflare:summary-open', () => {
    const summary = document.querySelector('#flowsheet-summary');
    if (panelsOverlap(panel, summary)) panel.hidden = true;
  });

  let dragging = false;
  let dx = 0;
  let dy = 0;

  handle.addEventListener('mousedown', event => {
    if (event.target.closest('button')) return;

    const rect = panel.getBoundingClientRect();
    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.top}px`;
    panel.style.right = 'auto';

    dragging = true;
    dx = event.clientX - rect.left;
    dy = event.clientY - rect.top;
  });

  document.addEventListener('mousemove', event => {
    if (!dragging) return;
    const maxX = window.innerWidth - panel.offsetWidth - 8;
    const maxY = window.innerHeight - panel.offsetHeight - 8;
    panel.style.left = `${Math.max(8, Math.min(maxX, event.clientX - dx))}px`;
    panel.style.top = `${Math.max(8, Math.min(maxY, event.clientY - dy))}px`;
  });

  document.addEventListener('mouseup', () => dragging = false);

  const container = document.querySelector('#canvas-container');
  container.addEventListener('dragover', event => event.preventDefault());
  container.addEventListener('drop', event => {
    event.preventDefault();
    const raw = event.dataTransfer.getData('application/json');
    if (raw) onDropModel(event, JSON.parse(raw));
  });
}
