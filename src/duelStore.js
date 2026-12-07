// Durable single-writer room checkpoints. Runtime handles are never serialized.
function makeDuelStore(db) {
    db.exec("CREATE TABLE IF NOT EXISTS active_duel_rooms (code TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, state_json TEXT NOT NULL)");
    const put=db.prepare("INSERT INTO active_duel_rooms(code,updated_at,state_json) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET updated_at=excluded.updated_at,state_json=excluded.state_json");
    const remove=db.prepare("DELETE FROM active_duel_rooms WHERE code=?");
    const purge=db.prepare("DELETE FROM active_duel_rooms WHERE updated_at < ? AND json_extract(state_json,'$.pendingCompletion') IS NULL");
    const get=db.prepare("SELECT state_json,updated_at FROM active_duel_rooms ORDER BY (json_extract(state_json,'$.pendingCompletion') IS NOT NULL) DESC, updated_at DESC LIMIT ?");
    function save(room, now=Date.now()) {
        const {timer,next,players,used,recovering,recoveryTimer,recoveryAt,botTimers,...fields}=room;
        const clean={...fields,used:[...used],players:players.map(({streams,dcTimer,...p})=>p)};
        put.run(room.code,now,JSON.stringify(clean));
    }
    function restore(cutoff,limit=500) {
        purge.run(cutoff);
        return get.all(limit).map(row=>{
            const data=JSON.parse(row.state_json);
            return {...data,used:new Set(data.used),timer:null,next:null,players:data.players.map(p=>({...p,streams:new Set(),dcTimer:null})),recoveryAt:row.updated_at};
        });
    }
    return {save,restore,remove:code=>remove.run(code)};
}
module.exports={makeDuelStore};
