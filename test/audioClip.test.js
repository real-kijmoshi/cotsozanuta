const test = require("node:test");
const assert = require("node:assert");
const { filters } = require("../src/audioClip");

test("clip filters fade both edges and cap the level", () => {
    const f = filters(2000, -3);
    assert.match(f, /volume=-3\.0dB/);
    assert.match(f, /alimiter/);
    assert.match(f, /afade=t=in/);
    assert.match(f, /afade=t=out:st=1\.940/);
    assert.doesNotMatch(filters(30000, 0), /afade=t=out/);
});
