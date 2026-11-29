/* Applies the visitor's saved site theme before the page paints (no flash of the wrong colors). */
(function () {
  try {
    var t = localStorage.getItem('underune:theme');
    if (t && /^(purple|blossom|night|white|crimson)$/.test(t)) document.documentElement.setAttribute('data-site-theme', t);
  } catch (e) { /* storage blocked: default theme */ }
})();
/* Made by Crumbs + 21kid */
