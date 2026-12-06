// Daily outcome and the public histogram are one database transaction.
// A retry reads the already persisted outcome; it never creates another stat.
function makeDailyFinisher(db, s, addStat) {
    return db.transaction((id, outcome) => {
        const play = s.getPlayById.get(id);
        if (!play) throw new Error('Daily play not found');
        if (play.outcome) return { play, changed: false };
        const now = Date.now();
        if (!s.finishPlay.run(outcome, now, id).changes) {
            return { play: s.getPlayById.get(id), changed: false };
        }
        addStat(play.date, outcome, play.revealed + 1);
        return { play: { ...play, outcome, finished_at: now }, changed: true };
    });
}
module.exports = { makeDailyFinisher };
