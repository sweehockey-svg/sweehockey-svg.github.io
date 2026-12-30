(() => {
  'use strict';
  const cache = new Map(), queue = [];
  let active = 0;
  const validKey = key => /^[a-f0-9]{32,64}$/.test(key);
  function count(snapshot, key) {
    if (snapshot?.version !== 1 || snapshot.player_key !== key ||
        !Array.isArray(snapshot.directory) || !snapshot.directory.length ||
        !snapshot.directory.every(row => row.player_key === key) || !Array.isArray(snapshot.history)) throw Error('Fel profilidentitet');
    const visible = snapshot.history.filter(window.SEH_hasDisplayablePlayerHistory);
    return new Set(visible.map(row => Number(row.league_id)).filter(id => Number.isFinite(id) && id > 0)).size;
  }
  function pump() {
    while (active < 4 && queue.length) {
      const {key,resolve,reject} = queue.shift(); active++;
      const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 15000);
      fetch('/data/player-profiles-v1/' + key.slice(0,2) + '/' + key + '.json', {signal:controller.signal})
        .then(response => {if (!response.ok) throw Error('Historik saknas');return response.json();})
        .then(snapshot => count(snapshot,key)).then(resolve,reject)
        .finally(() => {clearTimeout(timeout);active--;pump();});
    }
  }
  function load(key) {
    if (!validKey(key)) return Promise.reject(Error('Ogiltig spelarnyckel'));
    if (!cache.has(key)) {
      const pending = new Promise((resolve,reject) => {queue.push({key,resolve,reject});pump();})
        .catch(error => {cache.delete(key);throw error;});
      cache.set(key,pending);
      if (cache.size > 128) cache.delete(cache.keys().next().value);
    }
    return cache.get(key);
  }
  function hydrate(node,key) {
    load(key).then(value => {
      if (node.isConnected) {node.textContent=value.toLocaleString('sv-SE');node.title='Unika turneringar i den visningsbara profilhistoriken, inklusive kända truppnoteringar.';}
    }).catch(() => {
      if (node.isConnected) {node.textContent='–';node.title='Antalet säsonger kunde inte kontrolleras mot profilhistoriken. Öppna profilen för detaljer.';}
    });
  }
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer.unobserve(entry.target);hydrate(entry.target,entry.target.dataset.playerHistoryKey);
    }
  },{rootMargin:'100px'}) : null;
  function observe(node,key) {
    if (!node || !validKey(key)) return;
    node.textContent='–';node.title='Kontrollerar antalet säsonger mot profilhistoriken…';
    node.dataset.playerHistoryKey=key;
    if (observer) observer.observe(node);else hydrate(node,key);
  }
  const reset = () => observer?.disconnect();
  window.addEventListener('hashchange',reset);
  window.SEH_playerHistoryCounts={count,load,observe,reset};
})();
