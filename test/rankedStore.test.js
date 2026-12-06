const test = require('node:test');
const assert = require('node:assert/strict');
const { makeRankedStore, encode, decode } = require('../src/rankedStore');
const { DatabaseSync } = require('node:sqlite');
test('ranked state serialization preserves sets and excludes promises', () => {
    const data = decode(encode({id:'s',usedSongs:new Set([7]),issuePromise:Promise.resolve(),pendingId:7}));
    assert.equal(data.usedSongs.has(7),true); assert.equal(data.pendingId,7);
    assert.equal(data.issuePromise,undefined);
});
test('durable store restores pending clue and receipt after reopening', () => {
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(),'czs-ranked-'));
    const file = path.join(dir,'fixture.sqlite');
    try {
        let db = new DatabaseSync(file);
        let store = makeRankedStore(db);
        store.save({id:'s',usedSongs:new Set([7]),pendingId:7,issuedAt:123,score:1,receipt:{score:1}});
        db.close();
        db = new DatabaseSync(file); store = makeRankedStore(db);
        const [[id,s]] = store.restore(0);
        assert.equal(id,'s'); assert.equal(s.issuedAt,123); assert.equal(s.usedSongs.has(7),true);
        assert.deepEqual(s.receipt,{score:1}); store.purge(Date.now()+1);
        assert.equal(store.restore(0).length,0); db.close();
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
test('session receipt and result can be committed or rolled back together', () => {
    const db = new DatabaseSync(':memory:'); const store = makeRankedStore(db);
    db.exec('CREATE TABLE results(id TEXT PRIMARY KEY)');
    const session = {id:'s',usedSongs:new Set(),score:2};
    store.save(session);
    db.exec('BEGIN'); db.prepare('INSERT INTO results VALUES (?)').run('s');
    store.save({...session,receipt:{score:2}}); db.exec('ROLLBACK');
    assert.equal(store.restore(0)[0][1].receipt,undefined);
    assert.equal(db.prepare('SELECT count(*) n FROM results').get().n,0);
    db.exec('BEGIN'); db.prepare('INSERT INTO results VALUES (?)').run('s');
    store.save({...session,receipt:{score:2}}); db.exec('COMMIT');
    assert.deepEqual(store.restore(0)[0][1].receipt,{score:2}); db.close();
});
