function clampColour(value) {
  const number = Number.parseInt(value, 10);
  if (Number.isNaN(number)) return 0;
  return Math.max(0, Math.min(255, number));
}

function rgbToHex(red, green, blue) {
  return `#${[red, green, blue]
    .map(value => clampColour(value).toString(16).padStart(2, '0'))
    .join('')}`;
}

function hexToRgb(hex) {
  const normalized = hex.replace('#', '');
  return {
    red: Number.parseInt(normalized.slice(0, 2), 16),
    green: Number.parseInt(normalized.slice(2, 4), 16),
    blue: Number.parseInt(normalized.slice(4, 6), 16)
  };
}

export function initShapeEditor({ onStyleChange }) {
  const panel = document.querySelector('#shape-editor');
  const handle = document.querySelector('#shape-editor-drag-handle');
  const close = document.querySelector('#btn-close-shape-editor');
  const colour = document.querySelector('#shape-colour');
  const red = document.querySelector('#shape-red');
  const green = document.querySelector('#shape-green');
  const blue = document.querySelector('#shape-blue');
  const lineSize = document.querySelector('#shape-line-size');
  const lineSizeValue = document.querySelector('#shape-line-size-value');

  function currentStyle() {
    return {
      colour: colour.value,
      lineWidth: Number(lineSize.value)
    };
  }

  function notify() {
    lineSizeValue.textContent = `${lineSize.value} px`;
    onStyleChange(currentStyle());
  }

  function setColourControls(hex) {
    const rgb = hexToRgb(hex);
    colour.value = hex;
    red.value = rgb.red;
    green.value = rgb.green;
    blue.value = rgb.blue;
  }

  colour.addEventListener('input', () => {
    setColourControls(colour.value);
    notify();
  });

  [red, green, blue].forEach(input => {
    input.addEventListener('input', () => {
      input.value = clampColour(input.value);
      colour.value = rgbToHex(red.value, green.value, blue.value);
      notify();
    });
  });

  lineSize.addEventListener('input', notify);
  close.addEventListener('click', () => panel.hidden = true);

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

  function show(style = null) {
    if (style?.colour) setColourControls(style.colour);
    if (style?.lineWidth) {
      lineSize.value = style.lineWidth;
      lineSizeValue.textContent = `${style.lineWidth} px`;
    }
    panel.hidden = false;
  }

  function hide() {
    panel.hidden = true;
  }

  notify();
  return { show, hide, currentStyle };
}
