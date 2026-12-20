import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionStore, validSession} from '../src/sessionStore.js';
const origin='https://factory-test.invalid';
const token=(expiry)=>Buffer.from(JSON.stringify({u:'operator',e:expiry/1000})).toString('base64url')+'.signed';
const record=()=>({origin,token:token(Date.now()+3600000),user:'operator',role:'operator'});
function device() {
  let value=null;
  const keys=new Map();
  return {
    adapter:{read:async()=>value,write:async v=>{value=v},clear:async()=>{value=null}},
    legacy:{getItem:k=>keys.get(k)??null,removeItem:k=>keys.delete(k),setItem:(k,v)=>keys.set(k,v)},
    raw:()=>value
  };
}
test('remembered login survives cold start; logout and non-remembered login clear the device',async()=>{
  const d=device(),r=record();
  await createSessionStore(origin,d.adapter,d.legacy).save(r);
  assert.deepEqual(await createSessionStore(origin,d.adapter,d.legacy).restore(),r);
  assert.equal(d.raw().includes('password'),false);
  await createSessionStore(origin,d.adapter,d.legacy).clear();
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
});
test('expired, changed-origin, invalid or incomplete session is rejected',async()=>{
  const d=device();
  const r=record();
  assert.equal(validSession({...r,token:token(Date.now()-1000)},origin),false);
  assert.equal(validSession({...r,user:null},origin),false);
  assert.equal(validSession(r,'https://other.invalid'),false);
  await d.adapter.write(JSON.stringify({...r,token:token(Date.now()-1000)}));
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
  assert.equal(d.raw(),null);
  await d.adapter.write('{bad');
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
  assert.equal(d.raw(),null);
});
test('old remembered login migrates atomically and legacy credentials are removed',async()=>{
  const d=device(),r=record();
  for(const [k,v] of Object.entries({'token':r.token,'jawai-token-origin':origin,user:r.user}))d.legacy.setItem(k,v);
  assert.deepEqual(await createSessionStore(origin,d.adapter,d.legacy).restore(),{...r,role:null});
  assert.equal(d.legacy.getItem('token'),null);
  assert.equal(d.legacy.getItem('user'),null);
  await createSessionStore(origin,d.adapter,d.legacy).clear();
  assert.equal(await createSessionStore(origin,d.adapter,d.legacy).restore(),null);
});
test('storage failure is reported; clearing is serialized after an in-progress save',async()=>{
  const d=device(),r=record();
  const store=createSessionStore(origin,d.adapter,d.legacy);
  const save=store.save(r); const clear=store.clear();
  await Promise.all([save,clear]);
  assert.equal(await store.restore(),null);
  const broken=createSessionStore(origin,{...d.adapter,write:async()=>{throw Error('device unavailable')}},d.legacy);
  await assert.rejects(broken.save(r),/device unavailable/);
});
