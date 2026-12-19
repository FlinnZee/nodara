// Runs before the first paint so the window never flashes the wrong theme.
(function () {
  var root = document.documentElement;
  var theme = 'system';
  var density = 'comfortable';
  var accent = 'iris';
  try {
    theme = localStorage.getItem('nodara.theme') || theme;
    density = localStorage.getItem('nodara.density') || density;
    accent = localStorage.getItem('nodara.accent') || accent;
  } catch (error) {
    // Storage can be unavailable; the defaults still apply.
  }
  var dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.density = density;
  root.dataset.accent = accent;
})();
