import fs from 'node:fs/promises';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
const root=new URL('../turneringar/',import.meta.url),source=await fs.readFile(new URL('demo.js',root),'utf8'),app=await fs.readFile(new URL('app.js',root),'utf8'),html=await fs.readFile(new URL('demo.html',root),'utf8');
const storage=new Map([['supabase-real-session','untouched'],['unrelated','untouched']]);let failWrite=false;
const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>{if(failWrite)throw Error('quota');storage.set(k,v)}};
const context={window:{},document:{getElementById:()=>null},localStorage,crypto:webcrypto,console};
vm.runInNewContext(source,context);let client=context.window.SEH_OWN_DEMO.createClient();
const read=async n=>{const r=await client.rpc(n);assert(!r.error,r.error?.message);return r.data};
const command=async(op,data,id=webcrypto.randomUUID())=>{const r=await client.rpc('seh_own_command',{p_op:op,p_data:data,p_request_id:id});assert(!r.error,r.error?.message);return r.data};
const bad=async(op,data)=>{const r=await client.rpc('seh_own_command',{p_op:op,p_data:data,p_request_id:webcrypto.randomUUID()});assert(r.error,'Expected validation failure')};
const cup=(await read('seh_own_competitions'))[0];assert.equal(cup.min_roster,2);
const request=webcrypto.randomUUID(),team=await command('team_create',{name:'Mitt provlag',ea_club_id:'98765'},request);
assert.equal((await command('team_create',{name:'Mitt provlag',ea_club_id:'98765'},request)).id,team.id);
assert.equal((await read('seh_own_state')).teams.length,1);
const entry=await command('entry_create',{competition_id:cup.id,team_id:team.id});
assert.equal(new Date(cup.starts_at).getSeconds(),0);assert.equal(new Date(cup.starts_at).getMilliseconds(),0);
const from=cup.starts_at;
await command('player_add',{entry_id:entry.id,revision:0,player_id:'101',position:'C',valid_from:from});
const result=await command('player_add',{entry_id:entry.id,revision:1,gamertag:'Min testspelare',position:'G',valid_from:from,country:'SE'});
await bad('player_add',{entry_id:entry.id,revision:2,gamertag:'Min testspelare',position:'G',valid_from:from});
await bad('player_add',{entry_id:entry.id,revision:1,player_id:103,position:'LD',valid_from:from});
assert.equal((await client.rpc('seh_own_search_players',{p_query:'testspelare'})).data.length,1);
await command('entry_submit',{entry_id:entry.id,revision:2});
await bad('entry_review',{entry_id:entry.id,revision:3,status:'approved',reason:'Provbeslut'});
for(const player_id of [101,result.player_id]){const link=await command('ea_link_request',{player_id,ea_player_id:String(player_id+9000000),platform:'ps5'});await command('ea_link_review',{id:link.id,status:'confirmed',reason:'Endast fiktiv demokontroll'})}
await command('entry_review',{entry_id:entry.id,revision:3,status:'approved',reason:'Godkänd i lokalt demo'});
assert.equal((await read('seh_own_state')).entries[0].status,'approved');
// Reopening the adapter reads only the dedicated local key and keeps data across reloads.
client=context.window.SEH_OWN_DEMO.createClient();assert.equal((await read('seh_own_state')).rosters.length,2);
assert.equal(storage.get('supabase-real-session'),'untouched');
const oldCount=(await read('seh_own_state')).teams.length;failWrite=true;
await bad('team_create',{name:'Får inte sparas',ea_club_id:'67890'});assert.equal((await read('seh_own_state')).teams.length,oldCount);failWrite=false;
context.window.SEH_OWN_DEMO.reset();client=context.window.SEH_OWN_DEMO.createClient();assert.equal((await read('seh_own_state')).teams.length,0);assert.equal(storage.get('unrelated'),'untouched');assert.equal(storage.get('supabase-real-session'),'untouched');
assert(html.includes("connect-src 'none'"));assert(html.includes("form-action 'none'"));assert(!/supabase-js|src="\/config.js"|https:\/\/cdn/.test(html));
assert(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/.test(source));
// Exercise the common app's startup boundary: demo must never create a live client,
// including when the demo adapter is absent. Live mode must ignore the demo adapter.
async function startup(path,adapter){const nodes=Object.fromEntries(['account','tabs','workspace','notice','retry'].map(id=>[id,{innerHTML:'',textContent:'',className:'',focus(){}}]));let live=0,demo=0;
 const client={auth:{getSession:async()=>({data:{session:null}})},rpc:async()=>({data:[]})};
 const win={supabase:{createClient(){live++;return client}},SEH_CONFIG:{supabaseUrl:'https://must-not-be-contacted.invalid',supabaseAnonKey:'public-test'}};
 if(adapter)win.SEH_OWN_DEMO={createClient(){demo++;return client}};
 vm.runInNewContext(app,{window:win,document:{getElementById:id=>nodes[id]||null,querySelectorAll:()=>[]},location:new URL('https://localhost/turneringar/'+path),URL,console,setTimeout,clearTimeout,crypto:webcrypto});await new Promise(r=>setImmediate(r));return{live,demo,nodes};
}
assert.equal((await startup('demo.html',true)).live,0);assert.equal((await startup('demo.html',true)).demo,1);
const missing=await startup('demo.html',false);assert.equal(missing.live,0);assert(missing.nodes.notice.textContent.includes('Demoläget kunde inte laddas'));
const normal=await startup('',true);assert.equal(normal.demo,0);assert.equal(normal.live,1);
console.log('PASS: signup, existing/new players, review, persistence, reset, failed storage, no live-client fallback, live-mode isolation and network policy.');
