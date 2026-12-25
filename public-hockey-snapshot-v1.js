(() => {
  'use strict';
  const base='/data/winter-builds-v1/';
  const memo=new Map();
  const saved=()=>new URLSearchParams(location.search).get('historySource')!=='supabase';
  function load(name){
    if(!['source','team-history','clubs','official-rosters','transfers','player-cards'].includes(name))return Promise.reject(Error('Unknown snapshot'));
    if(!memo.has(name))memo.set(name,fetch(base+name+'.json').then(r=>{if(!r.ok)throw Error('Sparade uppgifter: HTTP '+r.status);return r.json();}).then(data=>{if(data.version!==1||data.dataset!==name)throw Error('Ogiltiga sparade uppgifter');return data;}).catch(e=>{memo.delete(name);throw e;}));
    return memo.get(name);
  }
  const norm=s=>String(s||'').trim().toLocaleLowerCase('sv-SE').replace(/\s+/g,' ');
  async function cards(names){
    const rows=(await load('player-cards')).rows;
    if(!Array.isArray(names))return rows;
    const counts=new Map();
    for(const row of rows){const key=norm(row.display_gamertag);if(!counts.has(key))counts.set(key,[]);counts.get(key).push(row);}
    return [...new Set(names.map(norm))].flatMap(key=>{const matches=counts.get(key)||[];return matches.length===1?matches:[];});
  }
  let faSnapshotPromise;
  function structuredFa(){
    if(!faSnapshotPromise)faSnapshotPromise=fetch('/data/free-agents-v1/public.json').then(r=>{
      if(!r.ok)throw Error('Sparade FA-annonser: HTTP '+r.status); return r.json();
    }).then(data=>{
      if(data.version!==1||data.dataset!=='free-agents-public'||!Number.isFinite(Date.parse(data.exported_at))||
         !Array.isArray(data.rows)||data.rows.some(r=>!r||typeof r.display_gamertag!=='string'||(r.player_key!==null&&!/^[a-f0-9]{64}$/.test(r.player_key))))throw Error('Ogiltiga sparade FA-annonser');
      return data;
    }).catch(error=>{faSnapshotPromise=null;throw error;});
    return faSnapshotPromise;
  }
  async function preview(){
    const [directory,ranks,snapshot,full]=await Promise.all([
      window.SEH_loadSavedPlayerDirectory().catch(()=>[]),
      window.SEH_loadSavedRankingRows().catch(()=>[]),
      window.SEH_currentPlayerStatus.loadSavedSnapshot().catch(()=>null),
      structuredFa().catch(()=>null)
    ]);
    const rankByKey=new Map(ranks.map(r=>[r.player_key,r]));
    const dirByKey=new Map(directory.map(r=>[r.player_key,r]));
    if(full){
      const date=String(full.exported_at).slice(0,10);
      return full.rows.filter(row=>!row.expires_at||(Number.isFinite(Date.parse(row.expires_at))&&Date.parse(row.expires_at)>Date.now())).map(row=>{
        const dir=dirByKey.get(row.player_key)||{},rank=rankByKey.get(row.player_key)||{};
        return {...dir,...row,overall_rank:rank.overall_rank,ranking_points:rank.ranking_points,snapshot_only:true,snapshot_structured:true,snapshot_date:date};
      });
    }
    if(!snapshot)throw Error('Sparad FA-status saknas');
    const date=String(snapshot.exported_at||'').slice(0,10);
    const out=[];
    for(const row of directory){
      const status=snapshot.statuses?.[row.player_key];
      if(status?.kind!=='free_agent'||(status.expiresAt&&Date.parse(status.expiresAt)<=Date.now()))continue;
      const rank=rankByKey.get(row.player_key)||{};
      out.push({...row,overall_rank:rank.overall_rank,ranking_points:rank.ranking_points,snapshot_only:true,snapshot_structured:false,snapshot_date:date,positions_text:row.primary_position||'',levels_text:'',looking_for_levels:[],current_status:'free_agent'});
    }
    return out;
  }
  window.SEH_savedBuildData=load;
  window.SEH_savedBuildPlayerCards=cards;
  window.SEH_useSavedBuildData=saved;
  window.SEH_savedFreeAgentPreview=preview;
})();