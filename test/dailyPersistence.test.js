const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDailyFinisher } = require('../src/dailyPersistence');
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } catch {}
function fixture() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE daily_plays (id INTEGER PRIMARY KEY, date TEXT, revealed INTEGER, outcome TEXT, finished_at INTEGER);
             CREATE TABLE daily_stats (date TEXT, outcome TEXT, words INTEGER);
             INSERT INTO daily_plays VALUES (1, '2026-12-06', 2, NULL, NULL);`);
    const adapter = { transaction: fn => (...args) => {
        db.exec('BEGIN');
        try { const result = fn(...args); db.exec('COMMIT'); return result; }
        catch (e) { db.exec('ROLLBACK'); throw e; }
    } };
    const s = {
        getPlayById: db.prepare('SELECT * FROM daily_plays WHERE id = ?'),
        finishPlay: db.prepare('UPDATE daily_plays SET outcome = ?, finished_at = ? WHERE id = ? AND outcome IS NULL'),
    };
    const addStat = (...args) => db.prepare('INSERT INTO daily_stats (date, outcome, words) VALUES (?, ?, ?)').run(...args);
    return { db, adapter, s, addStat };
}
test('daily completion retries retain the original result and one statistic', { skip: !DatabaseSync }, () => {
    const f = fixture();
    try {
        const finish = makeDailyFinisher(f.adapter, f.s, f.addStat);
        assert.equal(finish(1, 'correct').changed, true);
        const retry = finish(1, 'giveup');
        assert.equal(retry.changed, false); assert.equal(retry.play.outcome, 'correct');
        const stat = f.db.prepare('SELECT * FROM daily_stats').all();
        assert.equal(stat.length, 1); assert.equal(stat[0].words, 3);
    } finally { f.db.close(); }
});
test('daily outcome rolls back when the statistic cannot be written', { skip: !DatabaseSync }, () => {
    const f = fixture();
    try {
        const fail = makeDailyFinisher(f.adapter, f.s, () => { throw Error('disk error'); });
        assert.throws(() => fail(1, 'correct'), /disk error/);
        assert.equal(f.s.getPlayById.get(1).outcome, null);
        const finish = makeDailyFinisher(f.adapter, f.s, f.addStat);
        assert.equal(finish(1, 'correct').changed, true);
        assert.equal(f.db.prepare('SELECT count(*) AS n FROM daily_stats').get().n, 1);
    } finally { f.db.close(); }
});
