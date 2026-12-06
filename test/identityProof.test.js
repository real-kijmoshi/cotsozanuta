const test = require('node:test');
const assert = require('node:assert/strict');
const {seal, open, createGuest, readGuest} = require('../src/identityProof');
const secret = 'a'.repeat(48);
test('guest identities are unique and require a valid server signature', () => {
    const a = createGuest(secret), b = createGuest(secret);
    assert.notEqual(a.id,b.id); assert.equal(readGuest(a.token,secret),a.id);
    assert.equal(readGuest(a.id,secret),null);
    assert.equal(readGuest(a.token,'b'.repeat(48)),null);
    assert.equal(readGuest(a.token.slice(0,-1)+(a.token.endsWith('A')?'B':'A'),secret),null);
});
test('signed payloads cannot cross trust domains', () => {
    const a = seal({id:'example'},secret,'oauth');
    assert.deepEqual(open(a,secret,'oauth'),{id:'example'});
    assert.equal(open(a,secret,'guest'),null);
    assert.equal(open('invalid',secret,'oauth'),null);
});
