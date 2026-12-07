export function initHalloweenTheme() {
  const isHalloween = false; // Activar en temporada de Halloween

  if (!isHalloween) return;

  document.body.classList.add('theme-halloween');
}

export function renderThemeToggle() {
  // Desactivado fuera de temporada para evitar botones flotantes y animaciones innecesarias.
}
