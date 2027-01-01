/* Local-only demo adapter. No network, Supabase SDK, account session or production import. */
(() => {
 'use strict';
 const KEY='seh-own-tournament-demo-v1',copy=v=>JSON.parse(JSON.stringify(v));
 const later=days=>{const d=new Date(Date.now()+days*86400000);d.setSeconds(0,0);return d.toISOString()};
 const error=message=>{throw Error(message)};
 const requireValue=(ok,message)=>{if(!ok)error(message)};
 const name=value=>{const s=String(value||'').trim();requireValue(s.length>=2&&s.length<=100,'Ange ett namn med 2–100 tecken.');return s};
 const stamp=v=>{requireValue(typeof v==='string'&&Number.isFinite(Date.parse(v)),'Ange ett giltigt datum.');return new Date(v).toISOString()};
 const numeric=(v,max)=>{v=String(v||'');requireValue(new RegExp('^[1-9][0-9]{0,'+max+'}$').test(v),'Ange ett giltigt numeriskt EA-ID.');return v};
 const reason=d=>{requireValue(String(d.reason||'').trim().length>=3,'Ange en motivering med minst tre tecken.');return d.reason.trim()};
 const sameName=(a,b)=>a.trim().toLocaleLowerCase('sv-SE')===b.trim().toLocaleLowerCase('sv-SE');
 function seed(){return {version:1,next:1001,players:[{id:101,display_gamertag:'DEMO-Forward',native_player:false},{id:102,display_gamertag:'DEMO-Goalie',native_player:false},{id:103,display_gamertag:'DEMO-Back',native_player:false}],requests:[],state:{admin:true,competitions:[{id:'demo-cup',name:'Democup · prova laganmälan',season:'Demo',starts_at:later(14),ends_at:later(45),registration_closes_at:later(7),roster_locks_at:later(10),min_roster:2,max_roster:15,status:'registration_open',revision:0,sync_enabled:false,source_mode:'own-ea'}],teams:[],entries:[],rosters:[],ea_links:[],audit:[]}}}
 function checkStored(d){return d?.version===1&&Number.isSafeInteger(d.next)&&Array.isArray(d.players)&&Array.isArray(d.requests)&&d.state&&['competitions','teams','entries','rosters','ea_links','audit'].every(k=>Array.isArray(d.state[k]))}
 function persist(d){const text=JSON.stringify(d);requireValue(text.length<1000000,'Demot är fullt. Nollställ det för att börja om.');try{localStorage.setItem(KEY,text)}catch{error('Webbläsaren kan inte spara demot lokalt. Tillåt lokal lagring eller prova en annan webbläsare.')}}
 function load(){let raw;try{raw=localStorage.getItem(KEY)}catch{error('Demoläget behöver lokal lagring i webbläsaren. Ingen databas används.')}if(raw){try{const d=JSON.parse(raw);if(checkStored(d))return d}catch{}error('Sparade demouppgifter kunde inte läsas. Nollställ demot för att börja om.')}const d=seed();persist(d);return d}
 const overlap=(a,b)=>a.valid_from<b.valid_until&&a.valid_until>b.valid_from;
 const active=(r,at)=>r.valid_from<=at&&r.valid_until>at;
 function checkRoom(s,e,c,r){const others=s.rosters.filter(x=>x.entry_id===e.id&&overlap(x,r));const points=[r.valid_from,...others.map(x=>x.valid_from).filter(x=>x>r.valid_from&&x<r.valid_until)];requireValue(points.every(at=>others.filter(x=>active(x,at)).length<c.max_roster),'Truppen blir för stor under den valda perioden.')}
 function change(db,op,d){
  const s=db.state,id=crypto.randomUUID();let result={id};
  const get=(list,key,message)=>list.find(x=>x.id===key)||error(message);
  const entry=()=>{const e=get(s.entries,d.entry_id,'Anmälan hittades inte.');requireValue(e.revision===Number(d.revision),'Anmälan har ändrats. Läs in igen.');return e};
  if(op==='team_create'){
   requireValue(s.teams.length<100,'Nollställ demot för att skapa fler lag.');
   const club=numeric(d.ea_club_id,19);requireValue(!s.teams.some(t=>t.ea_club_id===club),'Du har redan ett demolag med samma EA Club ID.');
   s.teams.push({id,name:name(d.name),ea_club_id:club,platform:'common-gen5',revision:0});
  }else if(op==='entry_create'){
   const c=get(s.competitions,d.competition_id,'Välj en demoturnering.'),t=get(s.teams,d.team_id,'Välj ett demolag.');
   requireValue(c.status==='registration_open'&&Date.now()<Date.parse(c.registration_closes_at),'Anmälan är stängd. Nollställ demot för nya provdatum.');
   requireValue(!s.entries.some(e=>e.competition_id===c.id&&e.team_id===t.id),'Laget har redan en anmälan till turneringen.');
   s.entries.push({id,competition_id:c.id,team_id:t.id,ea_club_id:t.ea_club_id,status:'draft',revision:0});
  }else if(op==='player_add'){
   const e=entry(),c=get(s.competitions,e.competition_id,'Turneringen saknas.');
   if(['approved','rejected'].includes(e.status))reason(d);
   let p=d.player_id?db.players.find(p=>String(p.id)===String(d.player_id)):null;
   if(d.player_id)requireValue(p,'Välj en spelare ur demoregistret.');
   const tag=p?.display_gamertag||name(d.gamertag);
   if(!p)requireValue(!db.players.some(x=>sameName(x.display_gamertag,tag)),'Namnet finns redan i demoregistret. Sök och välj spelaren.');
   const r={id,entry_id:e.id,player_id:p?.id||db.next,gamertag:tag,position:d.position,valid_from:stamp(d.valid_from),valid_until:c.ends_at};
   requireValue(['LW','C','RW','LD','RD','G'].includes(r.position),'Välj en giltig position.');
   requireValue(r.valid_from>=c.starts_at&&r.valid_from<c.ends_at,'Registreringen måste börja inom turneringens datum.');
   requireValue(!s.rosters.some(x=>x.player_id===r.player_id&&s.entries.find(t=>t.id===x.entry_id)?.competition_id===c.id&&overlap(x,r)),'Spelaren har redan en överlappande truppregistrering i turneringen.');
   checkRoom(s,e,c,r);
   if(!p){requireValue(db.players.length<500,'Demoregistret är fullt.');p={id:db.next++,display_gamertag:tag,native_player:true,country:d.country||null};db.players.push(p)}
   s.rosters.push(r);e.revision++;result={id:e.id,player_id:p.id};
  }else if(op==='ea_link_request'){
   const player_id=Number(d.player_id),ea_player_id=numeric(d.ea_player_id,24);
   requireValue(s.rosters.some(r=>r.player_id===player_id),'Välj en registrerad demospelare.');
   requireValue(['ps5','xbsx'].includes(d.platform),'Välj plattform.');
   requireValue(!s.ea_links.some(l=>l.player_id===player_id&&l.ea_player_id===ea_player_id&&l.platform===d.platform),'Den demokopplingen finns redan.');
   s.ea_links.push({id,player_id,ea_player_id,platform:d.platform,status:'pending'});
  }else if(op==='entry_submit'){
   const e=entry(),c=get(s.competitions,e.competition_id,'Turneringen saknas.');
   requireValue(e.status==='draft','Anmälan är redan inskickad.');
   requireValue(c.status==='registration_open'&&Date.now()<Date.parse(c.registration_closes_at),'Anmälan är stängd.');
   const n=s.rosters.filter(r=>r.entry_id===e.id&&active(r,c.starts_at)).length;
   requireValue(n>=c.min_roster&&n<=c.max_roster,'Lägg till rätt antal spelare före inskickning.');e.status='submitted';e.revision++;
  }else if(op==='entry_review'){
   const e=entry(),c=get(s.competitions,e.competition_id,'Turneringen saknas.');reason(d);
   requireValue(e.status==='submitted'&&['approved','rejected'].includes(d.status),'Välj en inskickad anmälan.');
   if(d.status==='approved'){
    const members=s.rosters.filter(r=>r.entry_id===e.id&&active(r,c.starts_at));
    requireValue(members.length>=c.min_roster&&members.length<=c.max_roster,'Kontrollera truppstorleken.');
    requireValue(members.every(r=>s.ea_links.some(l=>l.player_id===r.player_id&&l.status==='confirmed')),'Bekräfta först spelarnas EA-kopplingar i demoarrangörsvyn. Ingen verklig EA-kontroll görs.');
   }e.status=d.status;e.review_note=d.reason;e.revision++;
  }else if(op==='ea_link_review'){
   const l=get(s.ea_links,d.id,'Kopplingen hittades inte.');reason(d);
   requireValue(l.status==='pending'&&['confirmed','rejected'].includes(d.status),'Välj en väntande koppling.');
   if(d.status==='confirmed')requireValue(!s.ea_links.some(x=>x.id!==l.id&&x.status==='confirmed'&&x.ea_player_id===l.ea_player_id&&x.platform===l.platform&&x.player_id!==l.player_id),'Det EA-ID:t är redan kopplat till en annan demospelare.');
   l.status=d.status;l.review_note=d.reason;
  }else if(op==='roster_end'){
   const e=entry(),r=get(s.rosters,d.roster_id,'Registreringen hittades inte.'),until=stamp(d.valid_until);reason(d);
   requireValue(r.entry_id===e.id&&until>r.valid_from&&until<r.valid_until,'Välj ett slutdatum inom registreringen.');r.valid_until=until;e.revision++;
  }else if(op==='transfer'){
   const e=entry(),r=get(s.rosters,d.roster_id,'Registreringen saknas.'),target=get(s.entries,d.target_entry_id,'Välj nytt lag.'),at=stamp(d.valid_from);reason(d);
   requireValue(r.entry_id===e.id&&e.id!==target.id&&target.competition_id===e.competition_id&&e.status==='approved'&&target.status==='approved','Välj två godkända lag i samma turnering.');
   requireValue(at>r.valid_from&&at<r.valid_until,'Lagbytet måste ske inom registreringen.');
   const c=get(s.competitions,e.competition_id,'Turneringen saknas.'),next={...r,id,entry_id:target.id,valid_from:at};checkRoom(s,target,c,next);
   requireValue(!s.rosters.some(x=>x.id!==r.id&&x.player_id===r.player_id&&s.entries.find(t=>t.id===x.entry_id)?.competition_id===c.id&&overlap(x,next)),'Spelaren har en annan överlappande registrering.');
   r.valid_until=at;s.rosters.push(next);e.revision++;target.revision++;
  }else if(op==='competition_save'){
   const fields={name:name(d.name),season:String(d.season||'').trim(),starts_at:stamp(d.starts_at),ends_at:stamp(d.ends_at),registration_closes_at:stamp(d.registration_closes_at),roster_locks_at:stamp(d.roster_locks_at),min_roster:Number(d.min_roster),max_roster:Number(d.max_roster)};
   requireValue(fields.season.length>0&&fields.season.length<=80&&fields.ends_at>fields.starts_at&&fields.registration_closes_at<=fields.roster_locks_at&&fields.roster_locks_at<=fields.ends_at,'Kontrollera säsong och datum.');
   requireValue(Number.isInteger(fields.min_roster)&&Number.isInteger(fields.max_roster)&&fields.min_roster>=1&&fields.min_roster<=30&&fields.max_roster>=fields.min_roster&&fields.max_roster<=40,'Kontrollera truppgränserna.');
   if(d.id){const c=get(s.competitions,d.id,'Turneringen saknas.');requireValue(c.revision===Number(d.revision),'Turneringen har ändrats. Läs in igen.');requireValue(['draft','registration_open','registration_closed','archived'].includes(d.status),'Ogiltigt läge.');Object.assign(c,fields,{status:d.status,revision:c.revision+1})}
   else s.competitions.push({...fields,id,status:'draft',revision:0,source_mode:'own-ea',sync_enabled:false});
  }else error('Åtgärden finns inte i demoläget.');
  s.audit.unshift({op,created_at:new Date().toISOString(),reason:d.reason||'Lokalt demotest'});s.audit=s.audit.slice(0,100);return result;
 }
 function createClient(){
  let db=load();
  return {auth:{getSession:async()=>({data:{session:{user:{id:'demo-local-only'}}}})},rpc:async(rpc,args={})=>{
   try{
    if(rpc==='seh_own_competitions')return{data:copy(db.state.competitions.filter(c=>['registration_open','registration_closed'].includes(c.status)))};
    if(rpc==='seh_own_state')return{data:copy(db.state)};
    if(rpc==='seh_own_search_players'){const query=String(args.p_query||'').trim().toLocaleLowerCase('sv-SE');return{data:query.length<2?[]:copy(db.players.filter(p=>p.display_gamertag.toLocaleLowerCase('sv-SE').includes(query)).slice(0,30))}}
    requireValue(rpc==='seh_own_command','Demot tillåter endast sina egna lokala kommandon.');
    const fp=JSON.stringify([args.p_op,args.p_data]),previous=db.requests.find(r=>r.id===args.p_request_id);
    if(previous){requireValue(previous.fp===fp,'Demobegäran har redan använts.');return{data:copy(previous.result)}}
    requireValue(typeof args.p_request_id==='string'&&args.p_request_id.length>0,'Begärans-ID saknas.');
    const next=copy(db),result=change(next,args.p_op,args.p_data||{});next.requests.unshift({id:args.p_request_id,fp,result});next.requests=next.requests.slice(0,100);
    persist(next);db=next;return{data:copy(result)};
   }catch(e){return{error:{message:e.message}}}
  }};
 }
 function reset(){const d=seed();persist(d);return true}
 window.SEH_OWN_DEMO=Object.freeze({createClient,reset});
 const button=document.getElementById('reset-demo');
 if(button)button.addEventListener('click',()=>{try{reset();location.reload()}catch(e){document.getElementById('demo-storage-note').textContent=e.message}});
})();
