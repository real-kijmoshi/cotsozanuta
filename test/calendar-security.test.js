const test = require('node:test');
const assert = require('node:assert/strict');
const { dayKey, validDay, shiftDay, nextMidnight } = require('../public/calendar');
const { allowsWrite } = require('../src/middleware/csrf');
test('Warsaw winter and summer dates roll over at local midnight', () => {
    assert.equal(dayKey(new Date('2026-12-06T22:59:59Z')), '2026-12-06');
    assert.equal(dayKey(new Date('2026-12-06T23:00:00Z')), '2026-12-07');
    assert.equal(dayKey(new Date('2026-07-01T22:00:00Z')), '2026-07-02');
});
test('DST transition day has the correct next midnight', () => {
    assert.equal(nextMidnight(new Date('2026-03-28T23:00:00Z')), Date.parse('2026-03-29T22:00:00Z'));
    assert.equal(nextMidnight(new Date('2026-10-24T22:00:00Z')), Date.parse('2026-10-25T23:00:00Z'));
});
test('date-only arithmetic and calendar validation', () => {
    assert.equal(validDay('2026-02-30'),false);
    assert.equal(validDay('2024-02-29'),true);
    assert.equal(shiftDay('2026-12-31',1),'2027-01-01');
    assert.equal(shiftDay('2026-03-29',-1),'2026-03-28');
});
const same = { protocol:'https',host:'beta.cotsozanuta.pl' };
test('CSRF exact origin including scheme and port', () => {
    assert.equal(allowsWrite({...same,origin:'https://beta.cotsozanuta.pl'}),true);
    for (const origin of ['https://cotsozanuta.pl','https://foo.beta.cotsozanuta.pl','http://beta.cotsozanuta.pl','https://beta.cotsozanuta.pl:444','null','not a URL']) assert.equal(allowsWrite({...same,origin}),false,origin);
});
test('CSRF handles referer, configured reverse proxy origin and absent browser metadata', () => {
    assert.equal(allowsWrite({...same,referer:'https://beta.cotsozanuta.pl/ligi'}),true);
    assert.equal(allowsWrite({...same,fetchSite:'cross-site'}),false);
    assert.equal(allowsWrite({...same,fetchSite:'same-site'}),false);
    assert.equal(allowsWrite(same),true);
    assert.equal(allowsWrite({protocol:'http',host:'localhost:3000',publicOrigin:'https://beta.cotsozanuta.pl',origin:'https://beta.cotsozanuta.pl'}),true);
});
