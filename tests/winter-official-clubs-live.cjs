// Read-only smoke test using the public publishable key and roster endpoints.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const key=fs.readFileSync(path.join(root,'config.js'),'utf8').match(/supabasePublishableKey:\s*"([^"]+)"/)[1];
const code=app.slice(app.indexOf('const SEH_WINTER_TITLE'),app.indexOf('let sehWinterRosterRequest;')+'let sehWinterRosterRequest;'.length)
  +app.slice(app.indexOf('function SEH_fetchWinterRosters()'),app.indexOf('async function SEH_addWinterTeamLink('));
const ctx={window:{EHOCKEY_CONFIG:{supabaseUrl:'https://oujqnvrczdavqbqaavuh.supabase.co',supabasePublishableKey:key}},
  fetch:(url,opts)=>fetch(String(url).startsWith('https:')?url:'https://www.svenskehockey.se/'+url,opts),
  URL,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,console};
vm.createContext(ctx);vm.runInContext(code,ctx);
(async()=>{
  const snapshot=await ctx.SEH_fetchWinterRosters();
  const team=ctx.SEH_winterPlayerTeams(snapshot).get(4835);
  assert.equal(team?.name,'DEG eSports');
  assert.equal(team.leagueId,537);
  assert.equal(ctx.SEH_winterClubStatus(snapshot,team).href,'https://sportsgamer.gg/leagues/537/teams/423');
  console.log(`Live public Winter rosters: ${snapshot.officialTeams.length} official teams; Alex96rizz → DEG eSports, league 537.`);
})().catch(e=>{console.error(e);process.exitCode=1});
