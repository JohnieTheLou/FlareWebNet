export function initBottomToolbar({ onModeChange }) {
  const modeButtons = {
    hand: document.querySelector('#btn-hand'),
    text: document.querySelector('#btn-text'),
    draw: document.querySelector('#btn-draw'),
    shape: document.querySelector('#btn-shape')
  };
  const selectTool = document.querySelector('#select-tool');
  const selectButton = document.querySelector('#btn-select');
  const selectMenu = document.querySelector('#select-mode-menu');
  const selectOptions = [...document.querySelectorAll('[data-select-mode]')];
  const theme = document.querySelector('#btn-theme-toggle');
  const themeLabel = document.querySelector('#theme-mode-label');
  const lightIcon = theme.querySelector('[data-theme-icon="light"]');
  const darkIcon = theme.querySelector('[data-theme-icon="dark"]');

  function setMode(mode) {
    const selectActive = mode === 'select' || mode === 'canvas-select';
    selectButton.classList.toggle('active', selectActive);
    selectButton.setAttribute('aria-pressed', String(selectActive));
    selectOptions.forEach(option => {
      const active = option.dataset.selectMode === mode;
      option.classList.toggle('active', active);
      option.setAttribute('aria-checked', String(active));
    });

    Object.entries(modeButtons).forEach(([buttonMode, button]) => {
      const active = buttonMode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    selectMenu.hidden = true;
    selectButton.setAttribute('aria-expanded', 'false');
    onModeChange(mode);
  }

  function renderTheme() {
    const currentTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const lightMode = currentTheme === 'light';
    themeLabel.textContent = lightMode ? 'Light' : 'Dark';
    lightIcon.toggleAttribute('hidden', !lightMode);
    darkIcon.toggleAttribute('hidden', lightMode);
    theme.title = `Switch to ${lightMode ? 'Dark' : 'Light'} mode`;
    theme.setAttribute('aria-label', theme.title);
  }

  Object.entries(modeButtons).forEach(([mode, button]) =>
    button.addEventListener('click', () => setMode(mode)));

  selectButton.addEventListener('click', event => {
    event.stopPropagation();
    selectMenu.hidden = !selectMenu.hidden;
    selectButton.setAttribute('aria-expanded', String(!selectMenu.hidden));
  });

  selectOptions.forEach(option => option.addEventListener('click', () =>
    setMode(option.dataset.selectMode)));

  document.addEventListener('click', event => {
    if (selectTool.contains(event.target)) return;
    selectMenu.hidden = true;
    selectButton.setAttribute('aria-expanded', 'false');
  });

  theme.addEventListener('click', () => {
    const root = document.documentElement;
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    renderTheme();
  });

  renderTheme();
  return { setMode };
}
