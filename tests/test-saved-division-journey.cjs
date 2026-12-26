const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const key='a'.repeat(64),other='b'.repeat(64);
const rows=[
 {league_id:540,league_name:"ECL '27: Winter - Elite",competition_code:'ECL',division:'Elite',chronology_date:'2026-12-08',total_skater_games:4,team_name_in_tournament:'Team A'},
 {league_id:491,league_name:"ECL '26: Winter - Neo",competition_name:'ECL',division:'Neo',chronology_date:'2025-12-08',total_skater_games:10,team_name_in_tournament:'Team B'},
 {league_id:482,league_name:'ECL Elite Qualifier',competition_code:'ECL',division:'Elite',chronology_date:'2025-11-08',total_skater_games:4},
 {league_id:527,league_name:'SCL',competition_code:'SCL',division:'Pro',chronology_date:'2026-10-01',total_skater_games:10},
 {league_id:541,league_name:'ECL Pro',competition_code:'ECL',division:'Pro',chronology_date:'2026-12-08',total_skater_games:0}
];
const calls=[];let bad=false;
const context={window:{addEventListener(){},supabase:{createClient(){throw Error('Unexpected Supabase access')}}},location:{hash:'#/spelare/test-player',search:''},document:{documentElement:{},readyState:'loading',addEventListener(){},querySelector(){throw Error('Unexpected DOM name lookup')}},MutationObserver:class{observe(){}},URLSearchParams,console,fetch:async path=>{calls.push(path);return {ok:true,json:async()=>path.endsWith('index.json')?{version:1,players:{testplayer:key}}:{version:1,player_key:bad?other:path.split('/').pop().replace('.json',''),history:rows}}}};
const src=fs.readFileSync(process.argv[2]||'player-division-curve-v1.js','utf8').replace(/\}\)\(\);\s*$/,'window.__test={resolvePublicPlayerKey,loadHistory,normalizeHistory};})();');
vm.runInNewContext(src,context);
(async()=>{const t=context.window.__test;assert.equal(await t.resolvePublicPlayerKey(),key);assert.equal(calls.length,1);const result=await t.loadHistory(key);assert.equal(result.length,2);assert.equal(result[0].division,'Neo');assert.equal(result[1].division,'Elite');assert.equal(result[1].games,4);assert.equal(calls.length,2);await t.loadHistory(key);assert.equal(calls.length,2);
context.location.hash='#/spelare/test-player?pk='+other;assert.equal(await t.resolvePublicPlayerKey(),other);assert.equal(calls.length,2);
context.location.hash='#/spelare/'+key;assert.equal(await t.resolvePublicPlayerKey(),key);bad=true;context.location.hash='#/spelare/'+other;const wrong='c'.repeat(64);await assert.rejects(t.loadHistory(wrong),/Ogiltig sparad spelarhistorik/);assert.equal(calls.length,3);console.log('Saved division journey: slug, PK, direct key, cache, history filters, identity guard passed');})().catch(err=>{console.error(err);process.exit(1)});
