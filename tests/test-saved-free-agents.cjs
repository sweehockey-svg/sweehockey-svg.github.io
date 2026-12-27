const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');
const source=fs.readFileSync(process.argv[2]||'public-hockey-snapshot-v1.js','utf8');
const k='a'.repeat(64), expired='b'.repeat(64);
async function test(full){
  const paths=[];
  const window={
    SEH_loadSavedPlayerDirectory:async()=>[{player_key:k,display_gamertag:'Directory',total_points:15}],
    SEH_loadSavedRankingRows:async()=>[{player_key:k,overall_rank:10,ranking_points:100}],
    SEH_currentPlayerStatus:{loadSavedSnapshot:async()=>({exported_at:'2026-12-25T00:00:00Z',statuses:{[k]:{kind:'free_agent'}}})}
  };
  vm.runInNewContext(source,{window,URLSearchParams,location:{search:''},fetch:async(path)=>{paths.push(path);if(path==='/data/free-agents-v1/public.json')return full?{ok:true,json:async()=>full}:{ok:false,status:404};assert.equal(path,'/data/player-profiles-v1/'+k.slice(0,2)+'/'+k+'.json');return {ok:true,json:async()=>({version:1,player_key:k,history:[{competition_code:'ECL',appearance_games:2,team_name_in_tournament:'Verified team',division:'Pro',league_name:'ECL Winter',start_date:'2026-12-01'}]})};}});
  const rows=await window.SEH_savedFreeAgentPreview();
  const active=full?full.rows.filter(r=>!r.expires_at||Date.parse(r.expires_at)>Date.now()):[{player_key:k}];const needsProfile=active.some(r=>!r.latest_ecl_team||!r.latest_ecl_division||!r.latest_ecl_season);assert.deepEqual(paths,['/data/free-agents-v1/public.json',...(needsProfile?['/data/player-profiles-v1/'+k.slice(0,2)+'/'+k+'.json']:[])]);
  return rows;
}
(async()=>{
  const latest={version:1,dataset:'free-agents-public',exported_at:'2026-12-29T00:00:00Z',rows:[{player_key:k,display_gamertag:'Listing',positions_text:'C / RW',expires_at:'2100-01-01T00:00:00Z'},{player_key:expired,display_gamertag:'Expired',expires_at:'2000-01-01T00:00:00Z'}]};
  const rows=await test(latest);
  assert.equal(rows[0].latest_ecl_team,'Verified team');assert.equal(rows[0].latest_ecl_division,'Pro');assert.equal(rows.length,1);assert.equal(rows[0].display_gamertag,'Listing');assert.equal(rows[0].total_points,15);assert.equal(rows[0].overall_rank,10);assert.equal(rows[0].snapshot_structured,true);
  assert.equal((await test({...latest,rows:[]})).length,0);
  const complete=await test({...latest,rows:[{...latest.rows[0],latest_ecl_team:'Export team',latest_ecl_division:'Elite',latest_ecl_season:'ECL Summer'}]});assert.equal(complete[0].latest_ecl_team,'Export team');
  const fallback=await test(null);assert.equal(fallback.length,1);assert.equal(fallback[0].snapshot_structured,false);
  console.log('Saved FA: structured, expired, empty and missing snapshot cases passed');
})().catch(err=>{console.error(err);process.exit(1)});


