const test = require('node:test');
const assert = require('node:assert/strict');
const { createWarmupServer } = require('../src/warmupServer');

test('warm-up server is not healthy and answers API calls with 503 JSON', async () => {
    const { server } = createWarmupServer();
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const health = await fetch(base + '/health');
        assert.equal(health.status, 503);
        assert.equal(health.headers.get('retry-after'), '5');
        assert.equal((await health.json()).status, 'starting');

        const api = await fetch(base + '/api/game/endless?audio=1');
        assert.equal(api.status, 503);
        assert.match(api.headers.get('content-type'), /application\/json/);
        assert.ok((await api.json()).error);

        const page = await fetch(base + '/');
        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-type'), /text\/html/);
        const apiLike = await fetch(base + '/apikey');
        assert.equal(apiLike.status, 200);
    } finally {
        server.closeAllConnections?.();
        await new Promise(r => server.close(r));
    }
});
