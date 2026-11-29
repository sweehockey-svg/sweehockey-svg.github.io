const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const constants=app.slice(app.indexOf('const SEH_WINTER_TITLE'),app.indexOf('let sehWinterRosterRequest;'));
const helpers=app.slice(app.indexOf('function SEH_winterOfficialTeams('),app.indexOf('async function SEH_addWinterTeamLink('));
const ctx={window:{},URL}; vm.createContext(ctx); vm.runInContext(constants+helpers,ctx);
const player=(league,team=423,id=4835)=>({sports_gamer_league_id:league,sports_gamer_team_id:team,sports_gamer_player_id:id,
  team_name_in_league:team===423?'DEG eSports':'Another team',display_gamertag:'Alex96rizz',listed_in_roster:1,game_mode_id:3,
  official_league_name:"ECL '27: Winter - Pro Qualifier | S1"});
const official=ctx.SEH_winterOfficialTeams([player(537),player(537),player(534),player(535),player(545),player(546),
  {...player(537,999,777),listed_in_roster:0},{...player(537,999,888),game_mode_id:1}]);
assert.equal(official.length,1,'only listed 6v6 Winter qualifiers/divisions');
assert.equal(official[0].players.length,1,'duplicate role rows count once');
const snapshot={leagueId:535,teams:[{id:100,name:'Old registration',players:[{id:4835}]}],officialTeams:official};
const membership=ctx.SEH_winterPlayerTeams(snapshot).get(4835);
assert.equal(membership.name,'DEG eSports','official qualifier outranks registration');
assert.equal(ctx.SEH_winterClubStatus(snapshot,membership).href,'https://sportsgamer.gg/leagues/537/teams/423');
assert.equal(ctx.SEH_winterTeamUrl(membership),'https://sportsgamer.gg/leagues/537/teams/423');
assert.ok(!ctx.SEH_winterLabel(membership).includes('Anmäld'));
const teams=ctx.SEH_winterOfficialTeams([player(537),player(538,424),player(539,425),player(541,426)]);
assert.equal(ctx.SEH_winterPlayerTeams({...snapshot,officialTeams:teams}).get(4835).id,426,'division outranks S3, S2, S1');
assert.equal(ctx.SEH_winterPlayerTeams({...snapshot,officialTeams:teams.slice(0,3)}).get(4835).id,425,'S3 outranks S2 and S1');
assert.equal(ctx.SEH_winterPlayerTeams({...snapshot,officialTeams:ctx.SEH_winterOfficialTeams([player(537),player(537,999)])}).get(4835),null,'same-priority conflict is not guessed');
for(const id of [536,537,538,539,540,541,542,543,544]) assert.equal(ctx.SEH_winterOfficialTeams([player(id)]).length,1);
console.log('Official Winter clubs: qualifiers, stages, divisions, deduplication, conflicts and correct source URLs passed.');
