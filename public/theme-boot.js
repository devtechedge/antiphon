(function () {
  var theme = 'dark';
  try {
    var stored = window.localStorage.getItem('antiphon-theme');
    if (stored === 'light' || stored === 'dark') theme = stored;
  } catch (error) {
    /* localStorage can be blocked; the product default is dark */
  }
  var root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#dfe5ec' : '#07131a');
})();
