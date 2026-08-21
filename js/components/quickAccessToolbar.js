const MAX_UNDO_STATES = 100;
const MAX_REDO_STATES = 5;

export function initQuickAccessToolbar({ canvas, onSave, onStateRestored }) {
  const undoButton = document.querySelector('#btn-quick-undo');
  const redoButton = document.querySelector('#btn-quick-redo');
  const saveButton = document.querySelector('#btn-quick-save');
  const stage = document.querySelector('#canvas-stage');

  let current = JSON.stringify(canvas.exportProject());
  let undoStack = [];
  let redoStack = [];
  let applyingHistory = false;
  let captureTimer = 0;

  function render() {
    undoButton.disabled = undoStack.length === 0;
    redoButton.disabled = redoStack.length === 0;
    undoButton.title = undoStack.length
      ? 'Undo (Ctrl+Z) · ' + undoStack.length + ' available'
      : 'Nothing to undo';
    redoButton.title = redoStack.length
      ? 'Redo (Ctrl+Y) · ' + redoStack.length + ' of 5 available'
      : 'Nothing to redo';
  }

  function capture() {
    if (applyingHistory) return;
    const next = JSON.stringify(canvas.exportProject());
    if (next === current) return;
    undoStack.push(current);
    if (undoStack.length > MAX_UNDO_STATES) undoStack.shift();
    current = next;
    redoStack = [];
    render();
  }

  const observer = new MutationObserver(() => {
    if (applyingHistory) return;
    window.clearTimeout(captureTimer);
    captureTimer = window.setTimeout(capture, 70);
  });
  observer.observe(stage, {
    attributes: true,
    childList: true,
    characterData: true,
    subtree: true
  });

  function restore(serialized) {
    applyingHistory = true;
    canvas.loadProject(JSON.parse(serialized));
    current = serialized;
    onStateRestored?.();
    window.clearTimeout(captureTimer);
    window.setTimeout(() => {
      applyingHistory = false;
      current = JSON.stringify(canvas.exportProject());
    }, 0);
  }

  function undo() {
    if (undoStack.length === 0) return;
    redoStack.push(current);
    if (redoStack.length > MAX_REDO_STATES) redoStack.shift();
    restore(undoStack.pop());
    render();
  }

  function redo() {
    if (redoStack.length === 0) return;
    undoStack.push(current);
    if (undoStack.length > MAX_UNDO_STATES) undoStack.shift();
    restore(redoStack.pop());
    render();
  }

  function resetHistory() {
    applyingHistory = true;
    window.clearTimeout(captureTimer);
    current = JSON.stringify(canvas.exportProject());
    undoStack = [];
    redoStack = [];
    render();
    window.setTimeout(() => {
      applyingHistory = false;
      current = JSON.stringify(canvas.exportProject());
    }, 0);
  }

  undoButton.addEventListener('click', undo);
  redoButton.addEventListener('click', redo);
  saveButton.addEventListener('click', () => onSave?.());

  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.target.matches('input,textarea,select,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo();
      else undo();
    } else if (key === 'y' && !event.shiftKey) {
      event.preventDefault();
      redo();
    } else if (key === 's' && !event.shiftKey) {
      event.preventDefault();
      onSave?.();
    }
  });

  render();
  return { undo, redo, resetHistory, capture };
}
