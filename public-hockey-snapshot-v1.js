(() => {
  'use strict';
  const base='/data/winter-builds-v1/';
  const memo=new Map();
  const saved=()=>new URLSearchParams(location.search).get('historySource')!=='supabase';
  async function readSavedJson(path){
    if(!/^\/data\/[a-zA-Z0-9_./-]+\.json$/.test(path)||path.includes('..'))throw Error('Ogiltig publik datafil');
    let lastError;
    for(const url of [path,'https://raw.githubusercontent.com/sweehockey-svg/sweehockey-svg.github.io/main'+path]){
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
      try{const response=await fetch(url,{cache:'no-cache',signal:controller.signal});if(!response.ok)throw Error('Sparade uppgifter: HTTP '+response.status);return await response.json();}
      catch(error){lastError=error;}finally{clearTimeout(timer);}
    }
    throw lastError;
  }
  function load(name){
    if(!['source','team-history','clubs','official-rosters','transfers','player-cards'].includes(name))return Promise.reject(Error('Unknown snapshot'));
    if(!memo.has(name))memo.set(name,readSavedJson(base+name+'.json').then(data=>{if(data.version!==1||data.dataset!==name)throw Error('Ogiltiga sparade uppgifter');return data;}).catch(e=>{memo.delete(name);throw e;}));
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

  // Public profile history is the fallback for FA rows without saved ECL facts.
  const faHistoryMemo=new Map();
  const cleanText=value=>String(value??'').trim();
  const validText=value=>{const s=cleanText(value);return s&&s!=='–'&&s!=='-'?s:'';};
  const positive=value=>Math.max(0,Number(value)||0);
  function playedGames(row){
    return Math.max(positive(row.appearance_games),
      positive(row.total_skater_games)+positive(row.total_goalie_games),
      positive(row.regular_skater_games)+positive(row.playoff_skater_games)+positive(row.regular_goalie_games)+positive(row.playoff_goalie_games));
  }
  function historyDate(row){
    for(const value of [row.chronology_date,row.sort_date,row.start_date,row.chronology_end_date,row.end_date]){
      const date=Date.parse(cleanText(value));
      if(Number.isFinite(date))return date;
    }
    return -Infinity;
  }
  function latestEclFacts(history){
    const candidates=history.filter(row=>{
      if(cleanText(row.competition_code||row.competition_name).toUpperCase()!=='ECL'||!playedGames(row)||!validText(row.team_name_in_tournament||row.team_current_name))return false;
      return !/qualif|kval|wildcard|crossover|pre[ -]?season|promotion|relegation/i.test(cleanText(row.league_name));
    }).sort((a,b)=>historyDate(b)-historyDate(a));
    if(!candidates.length)return {};
    const newest=candidates[0], newestDate=historyDate(newest);
    const latest=candidates.filter(row=>historyDate(row)===newestDate);
    const unique=values=>[...new Set(values.map(validText).filter(Boolean))].join(' / ');
    return {
      latest_ecl_team:unique(latest.map(row=>row.team_name_in_tournament||row.team_current_name)),
      latest_ecl_division:unique(latest.map(row=>row.division)),
      latest_ecl_season:unique(latest.map(row=>row.league_name))
    };
  }
  function savedEclFacts(key){
    if(!/^[a-f0-9]{64}$/.test(key||''))return Promise.resolve({});
    if(!faHistoryMemo.has(key)){
      const promise=readSavedJson('/data/player-profiles-v1/'+key.slice(0,2)+'/'+key+'.json')
        .then(profile=>{if(profile.version!==1||profile.player_key!==key||!Array.isArray(profile.history))throw Error('Ogiltig sparad spelarprofil');return latestEclFacts(profile.history);})
        .catch(()=>{faHistoryMemo.delete(key);return {};});
      faHistoryMemo.set(key,promise);
    }
    return faHistoryMemo.get(key);
  }
  async function enrichFaHistory(rows){
    const output=rows.slice();
    let next=0;
    async function worker(){
      while(next<output.length){
        const index=next++, row=output[index];
        const team=validText(row.latest_ecl_team), division=validText(row.latest_ecl_division), season=validText(row.latest_ecl_season);
        if(team&&division&&season)continue;
        const facts=await savedEclFacts(row.player_key);
        // Keep verified export facts; do not combine facts from different clubs/seasons.
        if(team&&norm(team)!==norm(facts.latest_ecl_team))continue;
        if(division&&norm(division)!==norm(facts.latest_ecl_division))continue;
        if(season&&norm(season)!==norm(facts.latest_ecl_season))continue;
        output[index]={...row,latest_ecl_team:team||facts.latest_ecl_team||'',latest_ecl_division:division||facts.latest_ecl_division||'',latest_ecl_season:season||facts.latest_ecl_season||''};
      }
    }
    await Promise.all(Array.from({length:Math.min(output.length,6)},worker));
    return output;
  }

  let faSnapshotPromise;
  function structuredFa(){
    if(!faSnapshotPromise)faSnapshotPromise=readSavedJson('/data/free-agents-v1/public.json').then(data=>{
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
      return enrichFaHistory(full.rows.filter(row=>!row.expires_at||(Number.isFinite(Date.parse(row.expires_at))&&Date.parse(row.expires_at)>Date.now())).map(row=>{
        const dir=dirByKey.get(row.player_key)||{},rank=rankByKey.get(row.player_key)||{};
        return {...dir,...row,overall_rank:rank.overall_rank,ranking_points:rank.ranking_points,snapshot_only:true,snapshot_structured:true,snapshot_date:date};
      }));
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
    return enrichFaHistory(out);
  }
  window.SEH_savedBuildData=load;
  window.SEH_readSavedPublicJson=readSavedJson;
  window.SEH_savedBuildPlayerCards=cards;
  window.SEH_useSavedBuildData=saved;
  window.SEH_savedFreeAgentPreview=preview;
})();
