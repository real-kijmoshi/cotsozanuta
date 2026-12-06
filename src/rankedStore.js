// Single-writer SQLite storage. No external service required.
function encode(session) {
    const { issuePromise, ...data } = session;
    return JSON.stringify({ ...data, usedSongs: [...session.usedSongs] });
}
function decode(json) {
    const data = JSON.parse(json);
    return { ...data, usedSongs: new Set(data.usedSongs || []) };
}
function makeRankedStore(db) {
    db.exec(`CREATE TABLE IF NOT EXISTS ranked_sessions_v2 (
      id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, state_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ranked_sessions_updated ON ranked_sessions_v2(updated_at);`);
    const put = db.prepare("INSERT INTO ranked_sessions_v2(id,updated_at,state_json) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,state_json=excluded.state_json");
    const list = db.prepare("SELECT id,state_json FROM ranked_sessions_v2 WHERE updated_at >= ?");
    const purge = db.prepare("DELETE FROM ranked_sessions_v2 WHERE updated_at < ?");
    return {
        save(session) { put.run(session.id, Date.now(), encode(session)); },
        restore(cutoff) { return list.all(cutoff).map(r => [r.id, decode(r.state_json)]); },
        purge(cutoff) { purge.run(cutoff); },
    };
}
module.exports = { encode, decode, makeRankedStore };
