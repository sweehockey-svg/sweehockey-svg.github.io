(() => {
 'use strict';
 const demoMode=location.pathname.endsWith('/turneringar/demo.html');
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const labels={draft:'Utkast',registration_open:'Anmälan öppen',registration_closed:'Anmälan stängd',archived:'Arkiverad',submitted:'Inskickad',approved:'Godkänd',rejected:'Avslagen',pending:'Väntar på granskning',confirmed:'Bekräftad av admin'};
 const date=v=>v?new Date(v).toLocaleString('sv-SE',{dateStyle:'medium',timeStyle:'short'}):'–';
 const local=v=>{if(!v)return '';const d=new Date(v);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
 const iso=v=>{const d=new Date(v);if(!v||!Number.isFinite(d.getTime()))throw Error('Ange ett giltigt datum.');return d.toISOString()};
 const positions=['LW','C','RW','LD','RD','G'];
 const option=(id,name,selected)=>`<option value="${esc(id)}"${String(id)===String(selected)?' selected':''}>${esc(name)}</option>`;
 let sb,session=null,state={admin:false,competitions:[],teams:[],entries:[],rosters:[],ea_links:[],audit:[]},publicCups=[],busy=false,unavailable=false;
 let tab='overview',selectedCup=new URL(location.href).searchParams.get('cup')||'',selectedEntry='',lastSearch=[];
 function notice(text,error=false){$('notice').textContent=text;$('notice').className=error?'notice error':'notice';}
 async function rpc(name,args={}) {
  if(!sb)throw Error('Inloggningen kunde inte laddas. Ladda om sidan.');
  let timer;const result=await Promise.race([sb.rpc(name,args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Tjänsten svarar inte just nu. Dina formuläruppgifter finns kvar.')),15000)})]).finally(()=>clearTimeout(timer));
  if(result.error){const e=result.error;throw Error(e.status===402||/402|quota|egress/i.test(e.message||'')?'Tjänsten är tillfälligt begränsad. Anmälan kan inte sparas just nu. Försök igen senare.':e.code==='23505'?'Den posten eller kopplingen finns redan. Läs in igen. Om samma EA-klubb är anmäld av någon annan behöver arrangören granska det.':e.message||'Ändringen kunde inte sparas.');}
  return result.data;
 }
 function activeCup(){return state.competitions.find(c=>c.id===selectedCup)||publicCups.find(c=>c.id===selectedCup)}
 function entry(){return state.entries.find(e=>e.id===selectedEntry)}
 const teamName=id=>state.teams.find(t=>t.id===id)?.name||'Lag';
 const cupName=id=>state.competitions.find(c=>c.id===id)?.name||'Turnering';
 function setTab(value){tab=value;render();$('workspace').focus();}
 async function refresh(){
  publicCups=await rpc('seh_own_competitions');
  if(session)state=await rpc('seh_own_state');
  else state={admin:false,competitions:[],teams:[],entries:[],rosters:[],ea_links:[],audit:[]};
  unavailable=false;render();
 }
 async function command(op,data){
  if(busy)return;busy=true;let committed=false;const controls=[...document.querySelectorAll('button[data-write],form button')].filter(b=>!b.disabled);controls.forEach(b=>b.disabled=true);
  try{
   // One command ID per click. A network timeout never silently retries a write.
   const result=await rpc('seh_own_command',{p_op:op,p_data:data,p_request_id:crypto.randomUUID()});
   committed=true;
   if(op==='entry_create')selectedEntry=result.id;
   await refresh();notice(demoMode?'Sparat bara i demoläget i den här webbläsaren.':'Sparat i databasen.');return result;
  }catch(e){if(committed)e.message=demoMode?'Teständringen sparades lokalt, men listan kunde inte läsas in. Ladda om sidan.':'Ändringen är sparad, men listan kunde inte läsas in. Ladda om för att se den.';notice(e.message,true);throw e;}
  finally{busy=false;controls.filter(b=>b.isConnected).forEach(b=>b.disabled=false);}
 }
 function cupCard(c){const open=c.status==='registration_open'&&Date.now()<Date.parse(c.registration_closes_at);return `<article class="card cup"><div class="row"><span class="tag ${open?'gold':''}">${esc(labels[c.status]||c.status)}</span><span class="muted">${esc(c.season)}</span></div><h2>${esc(c.name)}</h2><p>${date(c.starts_at)} – ${date(c.ends_at)}</p><dl><div><dt>Trupp</dt><dd>${c.min_roster}–${c.max_roster} spelare</dd></div><div><dt>Sista anmälan</dt><dd>${date(c.registration_closes_at)}</dd></div></dl><button data-cup="${esc(c.id)}" ${open?'':'disabled'}>${open?'Anmäl lag':'Anmälan är stängd'}</button></article>`}
 function render(){
  $('account').innerHTML=demoMode?'<span class="tag gold">Demokonto · ingen inloggning behövs</span>':session?`<span>Inloggad</span><button id="logout" class="quiet">Logga ut</button>`:'<button id="login">Logga in med Discord</button>';
  $('tabs').innerHTML=`<button data-tab="overview" aria-selected="${tab==='overview'}">Turneringar</button>${session?`<button data-tab="registration" aria-selected="${tab==='registration'}">Mina lag & anmälningar</button>`:''}${state.admin?`<button data-tab="admin" aria-selected="${tab==='admin'}">Arrangör</button>`:''}`;
  if(!session&&tab!=='overview')tab='overview';
  const view=$('workspace');
  if(tab==='overview')view.innerHTML=`<div class="section-title"><div><p class="eyebrow">VÅRA EGNA TÄVLINGAR</p><h2>Välj turnering</h2></div><p>Lagansvarig anmäler laget och lägger till spelarna i truppen.</p></div><div class="cards">${publicCups.length?publicCups.map(cupCard).join(''):unavailable?'<div class="card empty"><h3>Turneringarna kunde inte läsas in</h3><p>Försök igen när tjänsten är tillgänglig. Inga anmälningar kan skickas just nu.</p></div>':'<div class="card empty"><h3>Ingen anmälan är öppen ännu</h3><p>Här visas egna turneringar när arrangören öppnar anmälan.</p></div>'}</div>`;
  if(tab==='registration')renderRegistration(view);
  if(tab==='admin')renderAdmin(view);
  if(unavailable&&tab!=='overview'&&!state.entries.length)view.innerHTML='<section class="card"><h2>Anmälningarna kunde inte läsas in</h2><p>Läs in igen innan du börjar. Inga nya uppgifter har sparats.</p></section>';
  bind();
 }
 function renderRegistration(view){
  const cups=state.competitions.filter(c=>c.status==='registration_open'&&Date.now()<Date.parse(c.registration_closes_at));
  const c=activeCup(),e=entry();
  view.innerHTML=`<div class="section-title"><div><p class="eyebrow">LAGANSVARIG</p><h2>Lag, anmälan och trupp</h2></div><button id="export" class="quiet">Exportera mina uppgifter</button></div>
  <div class="two"><section class="card"><h3>Skapa lag</h3><form id="team-form"><label>Lagnamn<input name="name" required minlength="2" maxlength="100"></label><label>EA Club ID<input name="ea_club_id" required inputmode="numeric" pattern="[1-9][0-9]{0,19}" maxlength="20"></label><p class="hint">NHL 27 · PS5 / Xbox Series · common-gen5. Klubbnumret anges av lagansvarig; det är inte en automatisk EA-verifiering.</p><button>Skapa lag</button></form></section>
  <section class="card"><h3>Anmäl ett lag</h3><form id="entry-form"><label>Turnering<select name="competition_id" required><option value="">Välj turnering</option>${cups.map(x=>option(x.id,x.name,selectedCup)).join('')}</select></label><label>Lag<select name="team_id" required><option value="">Välj lag</option>${state.teams.map(x=>option(x.id,x.name)).join('')}</select></label><button ${cups.length&&state.teams.length?'':'disabled'}>Börja anmälan</button></form><p class="hint">Anmälan börjar som utkast. Lägg till truppen innan du skickar den till arrangören.</p></section></div>
  <section class="card spaced"><h3>Mina anmälningar</h3><div class="entry-list">${state.entries.map(x=>`<button class="entry-button ${x.id===selectedEntry?'selected':''}" data-entry="${esc(x.id)}"><strong>${esc(teamName(x.team_id))}</strong><span>${esc(cupName(x.competition_id))} · ${esc(labels[x.status])}</span></button>`).join('')||'<p>Du har inga anmälningar ännu.</p>'}</div></section>
  ${e?rosterPanel(e,state.competitions.find(x=>x.id===e.competition_id)):''}`;
 }
 function rosterPanel(e,c){
  const members=state.rosters.filter(r=>r.entry_id===e.id),at=Date.parse(c.starts_at),count=members.filter(r=>Date.parse(r.valid_from)<=at&&Date.parse(r.valid_until)>at).length;
  const canEdit=state.admin||(!['approved','rejected'].includes(e.status)&&Date.now()<Date.parse(c.roster_locks_at)&&c.status==='registration_open');
  return `<section class="card spaced"><div class="row"><div><p class="eyebrow">${esc(c.name)}</p><h2>${esc(teamName(e.team_id))}</h2><p>${esc(labels[e.status])} · ${count}/${c.max_roster} spelare vid start · EA-klubb ${esc(e.ea_club_id)}</p></div><span class="tag">Trupplås ${date(c.roster_locks_at)}</span></div>
  ${!canEdit?'<p class="notice">Truppen är låst. Ändringar hanteras av arrangören och sparas i historiken.</p>':''}
  ${members.length?`<div class="table-scroll"><table><thead><tr><th>Spelare</th><th>Position</th><th>Från</th><th>Till</th><th>EA-koppling</th></tr></thead><tbody>${members.map(r=>`<tr><td><strong>${esc(r.gamertag)}</strong><small>Spelar-ID ${r.player_id}</small></td><td>${esc(r.position)}</td><td>${date(r.valid_from)}</td><td>${date(r.valid_until)}</td><td>${state.ea_links.filter(l=>l.player_id===r.player_id).map(l=>`<small>${esc(l.platform)} · ${esc(l.ea_player_id)} · ${esc(labels[l.status])}</small>`).join('')||'Saknas'}</td></tr>`).join('')}</tbody></table></div>`:'<p>Truppen är tom.</p>'}
  ${canEdit?`<div class="two spaced"><section><h3>Välj befintlig spelare</h3><form id="search-form" class="search"><label>Sök i spelarregistret<input id="player-query" name="query" type="search" minlength="2" maxlength="80" required placeholder="Skriv gamertag"></label><button class="quiet">Sök</button></form><form id="existing-player-form"><label>Sökresultat<select id="existing-player" name="player_id" required><option value="">Sök och välj spelare</option></select></label>${rosterFields(c)}<button>Lägg till vald spelare</button></form></section>
  <section><details><summary>Spelaren finns inte i databasen</summary><form id="new-player-form"><label>Gamertag<input name="gamertag" minlength="2" maxlength="100" required></label><label>Land<select name="country"><option value="">Ej angivet</option><option value="SE">Sverige</option><option value="FI">Finland</option><option value="NO">Norge</option><option value="DK">Danmark</option><option value="DE">Tyskland</option><option value="GB">Storbritannien</option><option value="US">USA</option><option value="CA">Kanada</option></select></label>${rosterFields(c)}<p class="hint">${demoMode?'Testspelaren läggs bara till i ditt lokala demoregister.':'En ny post skapas i vårt gemensamma spelarregister. Ett befintligt namn slås aldrig ihop automatiskt.'}</p><button>Skapa spelare och lägg till i truppen</button></form></details></section></div>`:''}
  ${members.length?`<details class="spaced"><summary>Koppla spelare till EA</summary><form id="ea-link-form"><label>Spelare<select name="player_id">${[...new Map(members.map(r=>[r.player_id,r])).values()].map(r=>option(r.player_id,r.gamertag)).join('')}</select></label><div class="two"><label>EA Player ID<input name="ea_player_id" inputmode="numeric" pattern="[1-9][0-9]{0,24}" required maxlength="25"></label><label>Plattform<select name="platform"><option value="ps5">PS5</option><option value="xbsx">Xbox Series</option></select></label></div><p class="hint">Använd spelarens ID ur EA-underlaget, inte klubb-ID eller gamertag. Kopplingen väntar på administratörens kontroll. Ett namnbyte skapar ingen ny spelare.</p><button>Skicka EA-koppling för granskning</button></form></details>`:''}
  ${e.status==='draft'?`<div class="row spaced"><p>Minst ${c.min_roster} spelare krävs. Arrangören granskar anmälan och EA-kopplingarna.</p><button data-write data-submit="${e.id}" ${canEdit&&count>=c.min_roster?'':'disabled'}>Skicka anmälan</button></div>`:''}
  ${e.review_note?`<p class="notice">Arrangörens besked: ${esc(e.review_note)}</p>`:''}
  ${canEdit&&members.length?`<details class="spaced"><summary>Avsluta en truppregistrering</summary><form id="end-roster-form"><label>Registrering<select name="roster_id">${members.map(r=>option(r.id,`${r.gamertag} · ${date(r.valid_from)} – ${date(r.valid_until)}`)).join('')}</select></label><label>Gäller till<input name="valid_until" type="datetime-local" required></label><label>Motivering<input name="reason" minlength="3" maxlength="1000" required></label><button class="quiet">Spara slutdatum</button><p class="hint">Registreringen ligger kvar i historiken. Den raderas inte.</p></form></details>`:''}</section>`;
 }
 function rosterFields(c){return `<div class="two"><label>Position<select name="position">${positions.map(p=>option(p,p)).join('')}</select></label><label>Registrerad från<input name="valid_from" type="datetime-local" value="${local(c.starts_at)}" required></label></div>${state.admin?'<label>Motivering vid ändring av låst trupp<input name="reason" maxlength="1000"></label>':''}`}
 function renderAdmin(view){
  if(!state.admin){view.textContent='Adminbehörighet krävs.';return;}
  view.innerHTML=`<div class="section-title"><div><p class="eyebrow">ARRANGÖR</p><h2>Egna turneringar</h2></div><button id="export" class="quiet">Exportera förberedelsen</button></div><p class="notice">Förberedelseläge. Inga egna turneringar kopplas till matchhämtning, resultatpublicering eller nuvarande ECL-synk.</p>
  <details class="card"><summary>Skapa turnering</summary><form id="competition-form"><div class="two"><label>Namn<input name="name" minlength="2" maxlength="100" required></label><label>Säsong<input name="season" maxlength="80" required placeholder="2027"></label><label>Start<input name="starts_at" type="datetime-local" required></label><label>Slut<input name="ends_at" type="datetime-local" required></label><label>Sista anmälan<input name="registration_closes_at" type="datetime-local" required></label><label>Trupplås<input name="roster_locks_at" type="datetime-local" required></label><label>Minsta trupp<input name="min_roster" type="number" min="1" max="30" value="6" required></label><label>Största trupp<input name="max_roster" type="number" min="1" max="40" value="15" required></label></div><button>Skapa utkast</button></form></details>
  <div class="cards spaced">${state.competitions.map(c=>`<article class="card"><span class="tag">${esc(labels[c.status])}</span><h3>${esc(c.name)}</h3><p>${date(c.starts_at)} – ${date(c.ends_at)}</p><p>${c.min_roster}–${c.max_roster} spelare · Hämtning av</p><div class="row"><button data-write data-cup-status="${c.id}" data-status="${c.status==='registration_open'?'registration_closed':'registration_open'}">${c.status==='registration_open'?'Stäng anmälan':'Öppna anmälan'}</button><button class="quiet" data-copy-cup="${c.id}">Kopiera anmälningslänk</button></div></article>`).join('')||'<p>Inga egna turneringar har skapats ännu.</p>'}</div>
  <section class="card spaced"><h3>Inskickade lag</h3>${state.entries.filter(e=>e.status==='submitted').map(e=>`<article class="review"><h4>${esc(teamName(e.team_id))} · ${esc(cupName(e.competition_id))}</h4><button class="quiet" data-entry="${e.id}">Granska trupp</button><label>Beslutets motivering<input id="reason-${e.id}" maxlength="1000" minlength="3"></label><div class="row"><button data-write data-review="${e.id}" data-status="approved">Godkänn anmälan</button><button data-write class="quiet" data-review="${e.id}" data-status="rejected">Avslå</button></div></article>`).join('')||'<p>Inga anmälningar väntar på beslut.</p>'}</section>
  <section class="card spaced"><h3>EA-kopplingar att granska</h3><p>Bekräfta spelar-ID och plattform mot ditt underlag. Detta markeras som ett administrativt beslut.</p>${state.ea_links.filter(l=>l.status==='pending').map(l=>`<article class="review"><strong>${esc(state.rosters.find(r=>r.player_id===l.player_id)?.gamertag||`Spelar-ID ${l.player_id}`)}</strong><p>${esc(l.platform)} · EA Player ID ${esc(l.ea_player_id)}</p><label>Kontrollunderlag och motivering<input id="reason-${l.id}" minlength="3" maxlength="1000"></label><div class="row"><button data-write data-link-review="${l.id}" data-status="confirmed">Bekräfta koppling</button><button data-write class="quiet" data-link-review="${l.id}" data-status="rejected">Avslå koppling</button></div></article>`).join('')||'<p>Inga EA-kopplingar väntar på granskning.</p>'}</section>
  <section class="card spaced"><h3>Registrera lagbyte</h3><form id="transfer-form"><label>Spelare och nuvarande lag<select name="roster_id" required><option value="">Välj registrering</option>${state.rosters.filter(r=>state.entries.find(e=>e.id===r.entry_id)?.status==='approved').map(r=>option(r.id,`${r.gamertag} · ${teamName(state.entries.find(e=>e.id===r.entry_id)?.team_id)} · ${cupName(state.entries.find(e=>e.id===r.entry_id)?.competition_id)}`)).join('')}</select></label><label>Nytt lag<select name="target_entry_id" required><option value="">Välj godkänd anmälan</option>${state.entries.filter(e=>e.status==='approved').map(e=>option(e.id,`${teamName(e.team_id)} · ${cupName(e.competition_id)}`)).join('')}</select></label><label>Gäller från<input name="valid_from" type="datetime-local" required></label><label>Motivering<input name="reason" minlength="3" maxlength="1000" required></label><button>Spara lagbyte med historik</button></form></section>
  <details class="card spaced"><summary>Senaste ändringar</summary><ul class="audit">${state.audit.map(x=>`<li><strong>${esc(x.op)}</strong> · ${date(x.created_at)}${x.reason?`<p>${esc(x.reason)}</p>`:''}</li>`).join('')||'<li>Inga ändringar.</li>'}</ul></details>`;
 }
 const formData=form=>Object.fromEntries(new FormData(form));
 function onForm(id,fn){const f=$(id);if(f)f.addEventListener('submit',async ev=>{ev.preventDefault();if(!f.reportValidity()||busy)return;try{await fn(formData(f))}catch(e){notice(e.message,true)}})}
 function bind(){
  $('login')?.addEventListener('click',async()=>{try{const {error}=await sb.auth.signInWithOAuth({provider:'discord',options:{redirectTo:location.origin+'/turneringar/'+(selectedCup?'?cup='+encodeURIComponent(selectedCup):'')}});if(error)throw error;}catch(e){notice(e.message,true)}});
  $('logout')?.addEventListener('click',async()=>{try{const {error}=await sb.auth.signOut();if(error)throw error;session=null;state={admin:false,competitions:[],teams:[],entries:[],rosters:[],ea_links:[],audit:[]};selectedEntry='';tab='overview';render();await refresh()}catch(e){notice(e.message,true)}});
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
  document.querySelectorAll('[data-cup]').forEach(b=>b.onclick=()=>{selectedCup=b.dataset.cup;history.replaceState(null,'','?cup='+encodeURIComponent(selectedCup));if(!session){notice('Logga in med Discord för att anmäla laget.');$('login')?.focus();return;}setTab('registration')});
  document.querySelectorAll('[data-entry]').forEach(b=>b.onclick=()=>{selectedEntry=b.dataset.entry;selectedCup=entry()?.competition_id;setTab('registration')});
  onForm('team-form',d=>command('team_create',d));
  onForm('entry-form',d=>command('entry_create',d));
  onForm('search-form',async d=>{lastSearch=await rpc('seh_own_search_players',{p_query:d.query});$('existing-player').innerHTML='<option value="">Välj spelare</option>'+lastSearch.map(p=>option(p.id,`${p.display_gamertag} · ID ${p.id}${p.native_player?' · ny i registret':''}`)).join('');notice(lastSearch.length?'Välj rätt person i sökresultatet.':'Ingen spelare hittades. Du kan lägga till en ny spelare.');});
  for(const id of ['existing-player-form','new-player-form'])onForm(id,d=>command('player_add',{...d,entry_id:entry().id,revision:entry().revision,valid_from:iso(d.valid_from)}));
  onForm('ea-link-form',d=>command('ea_link_request',d));
  onForm('end-roster-form',d=>command('roster_end',{...d,entry_id:entry().id,revision:entry().revision,valid_until:iso(d.valid_until)}));
  document.querySelectorAll('[data-submit]').forEach(b=>b.onclick=()=>command('entry_submit',{entry_id:entry().id,revision:entry().revision}).catch(()=>{}));
  onForm('competition-form',d=>command('competition_save',{...d,min_roster:Number(d.min_roster),max_roster:Number(d.max_roster),...Object.fromEntries(['starts_at','ends_at','registration_closes_at','roster_locks_at'].map(k=>[k,iso(d[k])]))}));
  document.querySelectorAll('[data-cup-status]').forEach(b=>b.onclick=()=>{const c=state.competitions.find(c=>c.id===b.dataset.cupStatus);command('competition_save',{...c,status:b.dataset.status}).catch(()=>{})});
  document.querySelectorAll('[data-copy-cup]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(location.origin+'/turneringar/'+(demoMode?'demo.html':'')+'?cup='+encodeURIComponent(b.dataset.copyCup));notice('Anmälningslänken är kopierad.');}catch{notice(location.origin+'/turneringar/'+(demoMode?'demo.html':'')+'?cup='+encodeURIComponent(b.dataset.copyCup))}});
  document.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>{const e=state.entries.find(e=>e.id===b.dataset.review);command('entry_review',{entry_id:e.id,revision:e.revision,status:b.dataset.status,reason:$('reason-'+e.id).value}).catch(()=>{})});
  document.querySelectorAll('[data-link-review]').forEach(b=>b.onclick=()=>command('ea_link_review',{id:b.dataset.linkReview,status:b.dataset.status,reason:$('reason-'+b.dataset.linkReview).value}).catch(()=>{}));
  onForm('transfer-form',d=>{const r=state.rosters.find(r=>r.id===d.roster_id),e=state.entries.find(e=>e.id===r.entry_id);return command('transfer',{...d,entry_id:e.id,revision:e.revision,valid_from:iso(d.valid_from)})});
  $('export')?.addEventListener('click',()=>{const blob=new Blob([JSON.stringify({format:demoMode?'seh-own-demo-v1':'seh-own-preparation-v1',exported_at:new Date().toISOString(),sync_enabled:false,state},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(demoMode?'demo-egna-turneringar-':'egna-turneringar-')+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)});
 }
 $('retry').onclick=async()=>{try{notice('Försöker igen…');await refresh();notice('Uppgifterna är inlästa.')}catch(e){notice(e.message,true)}};
 async function start(){
  render();
  try{
   if(demoMode){
    if(!window.SEH_OWN_DEMO?.createClient)throw Error('Demoläget kunde inte laddas. Ladda om sidan.');
    sb=window.SEH_OWN_DEMO.createClient();
    session=(await sb.auth.getSession()).data.session;
    await refresh();notice('Demoläge – alla uppgifter stannar i den här webbläsaren.');return;
   }
   const config=window.SEH_CONFIG||window.EHOCKEY_CONFIG||{};
   if(!window.supabase?.createClient||!config.supabaseUrl)throw Error('Sidans anslutning kunde inte laddas. Ladda om sidan.');
   sb=window.supabase.createClient(config.supabaseUrl,config.supabasePublishableKey||config.supabaseAnonKey);
   session=(await sb.auth.getSession()).data?.session||null;
   await refresh();notice('');
  }catch(e){unavailable=true;notice(e.message||'Tjänsten är tillfälligt otillgänglig. Försök igen senare.',true);render();}
 }
 start();
})();
