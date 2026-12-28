/* Winter 27 reads the same approved public snapshots as the EA match site.
   No EA collection, SportsGamer request, database query or match decision here. */
(() => {
  'use strict';
  const ROOT='https://raw.githubusercontent.com/sweehockey-svg/ECLCHECKER/public-statistics/';
  const SITE='https://svensk-ehockey-elite.theswahn.chatgpt.site';
  const DIVISIONS=[['elite',540],['pro',541],['lite',542],['core',543],['neo',544]];
  const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
  const title=s=>s[0].toUpperCase()+s.slice(1);
  const stageMap={regular:'group',playoff:'playoffs'};
  const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const request=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('EA-statistik: HTTP '+r.status);return r;};
  async function snapshot(id,phase,entry){
    if(!entry||!/^data\/[a-f0-9]{64}\.json\.gz$/.test(entry.path)||!Number.isInteger(entry.bytes)||entry.bytes<0||entry.bytes>16*1024*1024)throw Error('Ogiltigt EA-manifest');
    const bytes=await(await request(ROOT+entry.path)).arrayBuffer();
    if(bytes.byteLength!==entry.compressedBytes||await hash(bytes)!==entry.compressedSha256)throw Error('EA-filens kontrollsumma stämmer inte');
    const unpacked=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    if(unpacked.byteLength!==entry.bytes||await hash(unpacked)!==entry.sha256)throw Error('EA-statistikens kontrollsumma stämmer inte');
    const data=JSON.parse(new TextDecoder().decode(unpacked));
    if(data.league?.id!==id||data.phase!==phase||!['teams','players','matches','standings'].every(k=>Array.isArray(data[k]))||data.matches.length!==entry.matches)throw Error('Fel division eller fas i EA-statistiken');
    return data;
  }
  const teamLink=(id,t)=>SITE+'/lag/'+encodeURIComponent(t)+'?t='+id+'&phase=all';
  const playerLink=(player,key)=>{
    if(typeof window!=='undefined'&&typeof window.SEH_playerProfileUrl==='function')return window.SEH_playerProfileUrl(key,player.tag);
    const slug=String(player.tag||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('sv-SE').replace(/[^a-z0-9]+/g,'');
    const route=slug||key;return route?'#/spelare/'+encodeURIComponent(route):'#/spelare';
  };
  function counts(data,player,team){
    let wins=0,zeros=0,complete=true,games=0;
    for(const m of data.matches){const p=m.players.find(p=>p.id===player&&p.team===team&&p.goalie);if(!p)continue;games++;
      const keepers=m.players.filter(p=>p.team===team&&p.goalie),side=m.teams.indexOf(team);
      if(keepers.length!==1||side<0){complete=false;continue;}if(m.goals[side]>m.goals[1-side])wins++;if(m.goals[1-side]===0)zeros++;
    }return {wins:complete?wins:null,shutouts:complete?zeros:null,games};
  }
  function defense(data,player,team){
    const matches=data.matches.flatMap(m=>m.players.filter(p=>p.id===player&&p.team===team&&!p.goalie&&/DEFENSEMEN$/.test(p.position))),out={gp:matches.length,partial:false};
    for(const [field,key]of [['goals','G'],['assists','ASSISTS'],['points','POINTS'],['penalties','PENALTY_MINUTES']]){const known=matches.map(p=>number(p.stats[key])).filter(v=>v!==null);out[field]=known.length?known.reduce((a,b)=>a+b,0):null;if(known.length<matches.length)out.partial=true;}return out;
  }
  function project(old,sets,manifest){
    const out={...old,version:1,season_id:'ecl27winter',exported_at:manifest.generatedAt,source:'seh-approved-ea-snapshots',partial:false,league_ids:DIVISIONS.map(x=>x[1]),teams:[],players:[],matches:[],rawTeamRows:[],metrics:[],winterOfficialRows:[],ea_rosters:[]};
    const identities=new Map();for(const p of old.players||[]){const id=/\/players\/(\d+)/.exec(p.sports_gamer_player_url||'')?.[1];if(!id)continue;const key=identities.get(id);if(key===undefined)identities.set(id,p.player_key||null);else if(key!==p.player_key)identities.set(id,null);}
    for(const [division,league]of DIVISIONS){const id='ecl-winter-27-'+division,pair=sets[id],regular=pair.group,playoff=pair.playoffs,teams=new Map(regular.teams.map(t=>[t.id,t]));
      const grouped=new Map(),groupRanks=new Map();for(const g of regular.groups||[])for(const row of g.standings||[]){grouped.set(row.id,g.name||'');groupRanks.set(row.id,row.rank);}
      for(const t of regular.teams){
        const sourceRow=regular.standings.find(r=>r.id===t.id),p=playoff.standings.find(r=>r.id===t.id);if(!sourceRow)throw Error('Laget saknas i EA-tabellen');const row={...sourceRow,rank:groupRanks.get(t.id)??sourceRow.rank};
        const base={sports_gamer_league_id:league,official_league_name:"ECL '27: Winter - "+title(division),sports_gamer_team_id:Number(t.sgId)||null,team_name_in_league:t.name,current_global_team_name:t.name,team_logo_in_league:t.logo||'',current_global_team_logo:t.logo||'',group_name:grouped.get(t.id)||'',sports_gamer_team_url:teamLink(id,t.id)};
        for(const [stage,r]of [['regular',row],['playoffs',p]]){const o={...base,statistics_stage:stage,games_played:r?.GP??0,wins:r?.W??0,losses:r?.L??0,overtime_wins:r?.OTW??0,overtime_losses:r?.OTL??0,table_points:r?.P??0,goals_for:r?.GF??0,goals_against:r?.GA??0,goal_difference:r?.GD??0};out.winterOfficialRows.push(o);out.rawTeamRows.push(o);}
        if(t.country==='SE')out.teams.push({...base,team_id:Number(t.id),ea_team_id:t.id,league_id:league,division,effective_country:'SE',current_name:t.name,name_used_in_tournament:t.name,logo_url:t.logo||'',source_url:teamLink(id,t.id),sports_gamer_url:teamLink(id,t.id),table_position:row.rank,regular_games:row.GP,games_played:row.GP,wins:row.W,losses:row.L,overtime_wins:row.OTW,overtime_losses:row.OTL,table_points:row.P,goals_for:row.GF,goals_against:row.GA,goal_diff:row.GD,playoff_games:p?.GP??0,playoff_wins:p?.W??0,playoff_losses:p?.L??0,playoff_goals_for:p?.GF??0,playoff_goals_against:p?.GA??0,playoff_status:'Ej fastställt',playoff_status_code:'UNCONFIRMED',qualified_for_playoffs:false});
        const roster=regular.players.filter(p=>p.sgId&&(p.currentTeams||[]).includes(t.id)).map(p=>({id:Number(p.sgId),name:p.tag}));
        out.ea_rosters.push({id:Number(t.sgId)||null,eaId:t.id,name:t.name,leagueId:league,leagueName:base.official_league_name,requestedDivision:league,logoUrl:t.logo||'',players:roster});
      }
      const players=new Map();for(const data of [regular,playoff])for(const p of data.players)players.set(p.id,{...players.get(p.id),...p});
      for(const p of players.values()){
        if(p.country!=='SE')continue;
        const memberships=new Set([...(regular.players.find(x=>x.id===p.id)?.seenTeams||[]),...(playoff.players.find(x=>x.id===p.id)?.seenTeams||[]),...Object.keys(regular.players.find(x=>x.id===p.id)?.byTeam||{}),...Object.keys(playoff.players.find(x=>x.id===p.id)?.byTeam||{})]);
        for(const team of memberships){if(!teams.has(team))continue;const t=teams.get(team),positions=p.positions||[];const mapped={ea_verified:true,ea_player_id:p.id,ea_profile_url:playerLink(p,identities.get(String(p.sgId))||null),player_key:identities.get(String(p.sgId))||null,sports_gamer_player_id:p.sgId||null,sports_gamer_player_url:p.sgId?'https://sportsgamer.gg/players/'+p.sgId:null,display_gamertag:p.tag,player_country:p.country,league_id:league,division,team_id:Number(team),team_name_in_tournament:t.name,primary_position:positions.some(s=>/DEFENSEMEN/.test(s))?'LD':positions.some(s=>/GOALIE/.test(s))?'G':positions.some(s=>/CENTER/.test(s))?'C':positions.some(s=>/LEFT_WING/.test(s))?'LW':'RW',ea_team_logo:t.logo||''};
          for(const [prefix,phase]of Object.entries(stageMap)){const data=pair[phase],person=data.players.find(x=>x.id===p.id),byTeam=person?.byTeam?.[team],s=byTeam?.stats||{GP:0},g=byTeam?.goalie||{GP:0},coverage=byTeam?.goalieCoverage||null,c=counts(data,p.id,team);mapped[prefix+'_ea_defense']=defense(data,p.id,team);
            mapped[prefix+'_skater_games']=number(s.GP)??0;mapped[prefix+'_goalie_games']=number(g.GP)??0;
            for(const [field,key]of [['goals','G'],['assists','ASSISTS'],['points','POINTS'],['penalty_minutes','PENALTY_MINUTES'],['plus_minus','PLUSMINUS']])mapped[prefix+'_'+field]=number(s[key]);
            const sv=coverage?.percentage?number(coverage.percentage.saves):number(g.SAVES),shots=coverage?.percentage?number(coverage.percentage.shots):number(g.GOALIE_SHOTS),ga=coverage?.byField?.GOALS_AGAINST?number(coverage.byField.GOALS_AGAINST.value):number(g.GOALS_AGAINST),gaGames=coverage?.byField?.GOALS_AGAINST?.games??g.GP;
            Object.assign(mapped,{[prefix+'_goalie_saves']:number(g.SAVES),[prefix+'_goalie_shots_against']:number(g.GOALIE_SHOTS),[prefix+'_goalie_goals_allowed']:ga,[prefix+'_goalie_save_percentage']:sv!==null&&shots>0?sv/shots:null,[prefix+'_goalie_goals_against_average']:ga!==null&&gaGames>0?ga/gaGames:null,[prefix+'_goalie_wins']:g.GP>0&&c.games===g.GP?c.wins:null,[prefix+'_goalie_shutouts']:g.GP>0&&c.games===g.GP?c.shutouts:null,[prefix+'_ea_partial']:Boolean(coverage&&coverage.knownGames<g.GP)});
          }out.players.push(mapped);
        }
      }
      for(const [phase,data]of Object.entries(pair))for(const m of data.matches){const ts=m.teams.map(t=>teams.get(t));if(ts.some(t=>!t))throw Error('Okänd klubb i EA-match');const swedish=ts.filter(t=>t.country==='SE');if(!swedish.length)continue;out.matches.push({season_id:'ecl27winter',match_id:m.id,league_id:league,division,stage:phase==='group'?'gruppspel':'slutspel',group_name:grouped.get(m.teams[0])||'',played_at:m.date,home_team:ts[0].name,away_team:ts[1].name,home_score:m.goals[0],away_score:m.goals[1],overtime:m.finish==='overtime'?'OT':'',swedish_team:swedish.map(t=>t.name).join(' / '),ea_swedish_teams:swedish.map(t=>t.name),goals_summary:null,ea_match_url:SITE+'/matcher/'+encodeURIComponent(m.id)+'?t='+id+'&phase=all',ea_date_kind:m.dateKind,ea_source:m.source?.type||'ea'});}
    }
    out.matches.sort((a,b)=>String(b.played_at).localeCompare(String(a.played_at)));return out;
  }
  let pending;
  async function load(){
    if(!pending)pending=(async()=>{const manifest=await(await request(ROOT+'manifest.json')).json();if(manifest.format!=='seh-public-statistics-v1'||!Number.isFinite(Date.parse(manifest.generatedAt)))throw Error('Ogiltigt EA-manifest');
      const pairs=await Promise.all(DIVISIONS.map(async([division])=>{const id='ecl-winter-27-'+division,t=manifest.tournaments?.[id];if(!t)throw Error('En EA-division saknas');const group=await snapshot(id,'group',t.phases.group);const playoffs=t.phases.playoffs.matches?await snapshot(id,'playoffs',t.phases.playoffs):{...group,phase:'playoffs',players:[],matches:[],standings:[]};return [id,{group,playoffs}];}));return {manifest,sets:Object.fromEntries(pairs)};
    })().catch(e=>{pending=null;throw e;});return pending;
  }
  async function season(old){const {manifest,sets}=await load();return project(old,sets,manifest);}
  async function rosters(){const data=await season({players:[],transfers:[]});return {leagueId:535,checkedAt:data.exported_at,teams:data.ea_rosters,officialTeams:data.ea_rosters,source:data.source};}
  function summary(row,prefix,goalie,base,defender=false){if(!row.ea_verified)return base;const n=v=>number(v)??NaN,copy={...base};for(const [field,key]of [['goals','goals'],['assists','assists'],['points','points'],['penalties','penalty_minutes']])copy[field]=n(row[prefix+'_'+key]);copy.gp=n(row[prefix+'_'+(goalie?'goalie':'skater')+'_games']);copy.saves=n(row[prefix+'_goalie_saves']);const pct=n(row[prefix+'_goalie_save_percentage']);copy.savePercentage=pct*100;copy.gaa=n(row[prefix+'_goalie_goals_against_average']);copy.wins=n(row[prefix+'_goalie_wins']);copy.shutouts=n(row[prefix+'_goalie_shutouts']);copy.dim=NaN;copy.eaProvisional=Boolean(row[prefix+'_ea_partial']);copy.teamLogo=row.ea_team_logo||'';if(defender){const d=row[prefix+'_ea_defense'];copy.matchShare=copy.gp>0?base.matchShare*d.gp/copy.gp:0;copy.gp=d.gp;for(const k of ['goals','assists','points','penalties'])copy[k]=n(d[k]);copy.isDefender=d.gp>0;copy.defenseVerified=true;copy.eaProvisional=d.partial;}return copy;}
  const api={season,rosters,summary,project,snapshot,DIVISIONS};if(typeof module!=='undefined'&&module.exports)module.exports=api;else window.SEH_EA_WINTER=api;
})();
