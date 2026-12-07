const test = require("node:test");
const assert = require("node:assert");
const { fold, searchSongs } = require("../utils/songSearch");

const S = (id, title) => ({ id, title });
const songs = [
    S(1, "Żółw"), S(2, "Cotso za nuta"), S(3, "Nie mów nic (feat. Ktoś)"), S(4, "Łza"),
    S(5, "Zółw remix"), S(6, "Ostatni raz"), S(1, "Żółw"), S(7, "Ja to ja"),
];
const ids = (q) => searchSongs(songs, q).map((s) => s.id);

test("fold keeps one character per character", () => {
    const t = "Nie mów nic (feat. Ktoś)";
    assert.strictEqual(fold(t).length, [...t].length);
    assert.strictEqual(fold("Łza Żółw"), "lza zolw");
});

test("no Polish letters, case or punctuation needed", () => {
    assert.deepStrictEqual(ids("zolw"), [1, 5]);
    assert.deepStrictEqual(ids("LZA"), [4]);
    assert.deepStrictEqual(ids("nie mow nic feat"), [3]);
});

test("exact beats prefix beats inside a word; duplicates dropped", () => {
    assert.strictEqual(ids("zolw")[0], 1);
    assert.strictEqual(ids("zolw").filter((x) => x === 1).length, 1);
    assert.deepStrictEqual(ids("ja to ja"), [7]);
});

test("words in any order and one typo", () => {
    assert.deepStrictEqual(ids("nuta cotso"), [2]);
    assert.deepStrictEqual(ids("ostanti"), [6]);
    assert.deepStrictEqual(ids("xx"), []);
});

test("highlight range points at the match in the original title", () => {
    const [hit] = searchSongs(songs, "mow nic");
    const t = [...hit.title];
    assert.strictEqual(t.slice(hit.hl[0], hit.hl[1]).join(""), "mów nic");
});
