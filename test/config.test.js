const test = require('node:test');
const assert = require('node:assert/strict');
process.env.GENIUS_ACCESS_TOKEN ||= 'test-token';
process.env.ADMIN_JWT_SECRET ||= 'a'.repeat(48);
const { parseTrustProxy } = require('../src/config');

test('TRUST_PROXY defaults to one hop and accepts hop counts, booleans and subnet lists', () => {
    assert.equal(parseTrustProxy(undefined), 1);
    assert.equal(parseTrustProxy(''), 1);
    assert.equal(parseTrustProxy('2'), 2);
    assert.equal(parseTrustProxy('0'), 0);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('TRUE'), true);
    assert.deepEqual(parseTrustProxy('loopback, 10.0.0.0/8'), ['loopback', '10.0.0.0/8']);
});
