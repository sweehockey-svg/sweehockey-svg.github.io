(function () {
  'use strict';
  const origin = 'https://svensk-ehockey-elite.theswahn.chatgpt.site';
  function secPath(input) {
    if (typeof input !== 'string' || input.length > 4096) return '/';
    try {
      const url = new URL(input, origin);
      if (url.origin !== origin || !/^\/(?:tabell|matcher(?:\/[^/?#]+)?|lag(?:\/[^/?#]+)?|spelare(?:\/[^/?#]+)?|svenskkollen)?\/?$/.test(url.pathname)) return '/';
      const query = new URLSearchParams();
      for (const key of ['q', 'search', 'team', 'sort', 'dir', 'shown', 'view', 'teamTab', 'swedishView', 'category']) {
        const value = url.searchParams.get(key);
        if (value && value.length <= 200) query.set(key, value);
      }
      return url.pathname + (query.size ? '?' + query : '');
    } catch { return '/'; }
  }
  function routeHash(path) {
    path = secPath(path);
    return '#/sec-traning' + (path === '/' ? '' : '?sec=' + encodeURIComponent(path));
  }
  function currentPath() {
    const hash = String(location.hash || '').slice(1);
    return secPath(new URLSearchParams(hash.split('?').slice(1).join('?')).get('sec') || '/');
  }
  let cleanup = () => {};
  function init() {
    cleanup();
    const frame = document.getElementById('seh-sec-training-frame');
    if (!frame) return;
    const header = document.querySelector('.seh-header');
    const updateHeight = () => {
      const height = header?.getBoundingClientRect().height || 0;
      frame.style.setProperty('--seh-main-header-height', height + 'px');
    };
    const receive = event => {
      if (event.origin !== origin || event.source !== frame.contentWindow || event.data?.type !== 'seh-sec-route' || !frame.isConnected) return;
      const next = routeHash(event.data.path);
      if (location.hash !== next) history.replaceState(history.state, '', location.pathname + location.search + next);
    };
    const dispose = () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
      window.removeEventListener('message', receive);
      window.removeEventListener('hashchange', dispose);
    };
    const observer = typeof ResizeObserver === 'function' && header ? new ResizeObserver(updateHeight) : null;
    observer?.observe(header);
    window.addEventListener('resize', updateHeight);
    window.addEventListener('message', receive);
    window.addEventListener('hashchange', dispose);
    updateHeight();
    frame.src = origin + '/sec-traning' + currentPath();
    cleanup = dispose;
  }
  window.SEH_secTraining = { init, secPath, routeHash, legacyEntryUrl: path => '/' + routeHash(path) };
})();
