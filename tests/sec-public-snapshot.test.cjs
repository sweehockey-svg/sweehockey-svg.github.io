const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const {validate} = require("../scripts/refresh-sec-snapshot.cjs");
const cups = Array.from({length:40}, (_,i)=>({id:String(i+1),matches:[]}));
const data = {version:1,dataset:"sec-cups",exported_at:"2026-12-28T00:00:00Z",cups};
test("export accepts a full snapshot, rejects missing/invalid cups",()=>{
  assert.equal(validate(data),data);
  assert.throws(()=>validate({...data,cups:cups.slice(1)}));
  assert.throws(()=>validate({...data,cups:[...cups.slice(1),{id:"new"}]},data));
  assert.throws(()=>validate({...data,exported_at:"invalid"}));
});
const loader=fs.readFileSync(require.resolve("../SEC/public-cups-v1.js"),"utf8");
async function run(fetch) {
  const window={};
  vm.runInNewContext(loader,{window,fetch,console:{warn(){}}});
  return window.SEC_publicCups();
}
const ok = doc => ({ok:true,json:async()=>doc});
test("public loader uses GitHub only when snapshot exists",async()=>{
  const requests=[];
  const result=await run(async url=>{requests.push(url);return ok(data)});
  assert.equal(result.archive,false);
  assert.deepEqual(requests,["/SEC/data/cups-v1.json"]);
});
test("missing snapshot loads all archives without calling Supabase",async()=>{
  const requests=[];
  const result=await run(async url=>{requests.push(url);return url.endsWith("cups-v1.json")?{ok:false,status:404}:ok({cups:[cups[0]]})});
  assert.equal(result.archive,true);
  assert.equal(result.cups.length,3);
  assert.equal(requests.length,4);
  assert.ok(requests.every(url=>url.startsWith("/SEC/data/")));
});
test("missing or corrupted archive fails rather than rendering incomplete data",async()=>{
  await assert.rejects(run(async()=>({ok:false,status:404})));
});
