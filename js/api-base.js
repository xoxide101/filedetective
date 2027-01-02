/* FileCraft server address. When the page is served by the FileCraft server itself, /api/ is on the same
   origin. When it is served from a web folder (for example /craft/filedetective/ on a NAS), the server is
   reached through api.php next to the page, which passes each call to the FileCraft server named in
   api.local.php on that web server. Every '/api/…' request from the page goes through FC_API(). */
(function () {
  'use strict';
  const dir = location.pathname.replace(/[^/]*$/, '');
  const viaProxy = location.protocol !== 'file:' && dir !== '/';
  function FC_API(u) {
    if (!viaProxy || typeof u !== 'string' || u.indexOf('/api/') !== 0) return u;
    return dir + 'api.php' + u;
  }
  window.FC_API = FC_API;
  window.FC_API_REMOTE = viaProxy;
  /* links such as Export for AI point at /api/…: send them through the same pass-through */
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest && e.target.closest('a[href^="/api/"]');
    if (a) a.setAttribute('href', FC_API(a.getAttribute('href')));
  }, true);
  const real = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof input === 'string') input = FC_API(input);
    return real(input, init);
  };
})();
