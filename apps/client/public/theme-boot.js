// Runs before the first paint so the window never flashes the wrong theme.
(function () {
  var root = document.documentElement;
  var read = function (key, fallback) {
    try {
      return localStorage.getItem('nodara.' + key) || fallback;
    } catch (error) {
      // Storage can be unavailable; the defaults still apply.
      return fallback;
    }
  };
  var theme = read('theme', 'system');
  var dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.density = read('density', 'comfortable');
  root.dataset.palette = read('palette', 'marine');
  root.dataset.face = read('face', 'sans');
})();
