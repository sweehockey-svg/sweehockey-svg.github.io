const appOrigin='https://svensk-ehockey-elite.theswahn.chatgpt.site',frame=document.getElementById('sec-portal');
function secRoute(input){
 if(typeof input!=='string'||input.length>2048)return '/';
 try{const u=new URL(input,appOrigin);if(u.origin!==appOrigin||!/^\/(?:tabell|matcher(?:\/[^/?#]+)?|lag(?:\/[^/?#]+)?|spelare(?:\/[^/?#]+)?|svenskkollen)?\/?$/.test(u.pathname))return '/';const q=new URLSearchParams();for(const key of ['view','teamTab','swedishView','category']){const value=u.searchParams.get(key);if(value&&/^[\p{L}\p{N}_-]{1,60}$/u.test(value))q.set(key,value);}return u.pathname+(q.size?'?'+q:'');}catch{return '/';}
}
function loadRoute(){const route=secRoute(location.hash.slice(1)||'/'),target=appOrigin+'/sec-traning'+route;if(frame.src!==target)frame.src=target;}
window.addEventListener('hashchange',loadRoute);
window.addEventListener('message',event=>{if(event.origin!==appOrigin||event.source!==frame.contentWindow||event.data?.type!=='seh-sec-route')return;const route=secRoute(event.data.path),next=route==='/'?'': '#'+route;if(location.hash!==next)history.replaceState(null,'',location.pathname+location.search+next);});
loadRoute();

// Standalone SEC Träning entry point; no main-site navigation changes.
