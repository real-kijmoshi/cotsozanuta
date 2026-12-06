const test = require('node:test');
const assert = require('node:assert/strict');
const { ownsSession, issueOnce, consumePending } = require('../src/rankedLifecycle');
const fresh = () => ({ pendingId: null, usedSongs: new Set(), issued: [], accountId: null, guestUid: 'guest' });
const never = () => false;
const next = { id: 7, payload: { words: ['sample'] } };
test('concurrent fetches and retries do not reroll or reset timer', async () => {
    const s = fresh(); let calls = 0;
    const prepare = async () => { calls++; await new Promise(r => setImmediate(r)); return next; };
    const [a,b] = await Promise.all([issueOnce(s,prepare,never),issueOnce(s,prepare,never)]);
    const issued = s.issuedAt;
    assert.deepEqual(a,b); assert.equal(calls,1); assert.equal(s.pendingId,7);
    assert.deepEqual(await issueOnce(s,prepare,never),a); assert.equal(s.issuedAt,issued);
    assert.deepEqual(s.issued,[7]); assert.equal(s.usedSongs.has(7),true);
});
test('consumption allows exactly one new issuance', async () => {
    const s = fresh(); await issueOnce(s,async()=>next,never); consumePending(s);
    assert.equal(s.pendingId,null); assert.equal(s.pendingPayload,null);
    await issueOnce(s,async()=>({id:8,payload:{words:['new']}}),never);
    assert.deepEqual(s.issued,[7,8]);
});
test('failed preparation leaves no pending song and can retry', async () => {
    const s = fresh(); await assert.rejects(issueOnce(s,async()=>{throw Error('offline')},never));
    assert.equal(s.issuePromise,null); assert.equal(s.pendingId,null);
    assert.deepEqual(await issueOnce(s,async()=>next,never),next.payload);
});
test('finish during preparation cannot resurrect the run', async () => {
    const s = fresh(); const p = issueOnce(s,async()=>{s.finished=true;return next},never);
    assert.equal(await p,null); assert.equal(s.pendingId,null);
});
test('expiry during preparation cannot publish a song', async () => {
    const s = fresh(); let expired=false;
    assert.equal(await issueOnce(s,async()=>{expired=true;return next},()=>expired),null);
    assert.equal(s.finished,true); assert.equal(s.pendingId,null);
});
test('account ownership cannot be replaced by matching guest header', () => {
    assert.equal(ownsSession({accountId:1,guestUid:'guest'},{user:{id:2},uid:'guest'}),false);
    assert.equal(ownsSession({accountId:1},{user:{id:1}}),true);
    assert.equal(ownsSession({accountId:1},{uid:'guest'}),false);
});
test('guest ownership requires original uid and allows contextual sign-in', () => {
    const s=fresh(); assert.equal(ownsSession(s,{uid:'other'}),false);
    assert.equal(ownsSession(s,{uid:'guest',user:{id:3}}),true);
    assert.equal(ownsSession(s,{}),false);
});
