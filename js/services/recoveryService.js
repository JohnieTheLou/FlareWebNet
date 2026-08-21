const RECOVERY_KEY = 'flarewebnet:flowsheet-recovery:v1';
const CAPTURE_DELAY_MS = 120;

export function initRecoveryService({ canvas }) {
  const stage = document.querySelector('#canvas-stage');
  let captureTimer = 0;
  let restoring = false;

  function clear() {
    window.clearTimeout(captureTimer);
    localStorage.removeItem(RECOVERY_KEY);
  }

  function capture() {
    if (restoring) return;
    window.clearTimeout(captureTimer);
    try {
      localStorage.setItem(RECOVERY_KEY, JSON.stringify({
        version: 1,
        savedAt: new Date().toISOString(),
        project: canvas.exportProject()
      }));
    } catch {
      // Recovery is best-effort and must never block normal flowsheet editing.
    }
  }

  function scheduleCapture() {
    if (restoring) return;
    window.clearTimeout(captureTimer);
    captureTimer = window.setTimeout(capture, CAPTURE_DELAY_MS);
  }

  function restore() {
    let snapshot;
    try {
      snapshot = JSON.parse(localStorage.getItem(RECOVERY_KEY) || 'null');
    } catch {
      clear();
      return false;
    }

    if (!snapshot?.project) return false;

    restoring = true;
    try {
      canvas.loadProject(snapshot.project);
      return true;
    } catch {
      clear();
      return false;
    } finally {
      restoring = false;
    }
  }

  const restored = restore();

  const observer = new MutationObserver(scheduleCapture);
  if (stage) {
    observer.observe(stage, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true
    });
  }

  document.addEventListener('webflare:project-change', scheduleCapture);
  window.addEventListener('pagehide', capture);

  return { restored, capture, clear };
}
