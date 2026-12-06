// Pure ranked transitions. All callers share one in-flight issuance per run.
const crypto = require("node:crypto");
function ownsSession(session, req) {
    if (session.accountId != null) return req.user?.id === session.accountId;
    return !!session.guestUid && req.uid === session.guestUid;
}

async function issueOnce(session, prepare, expired) {
    if (session.finished || expired(session)) {
        session.finished = true;
        return null;
    }
    if (session.pendingId != null) return session.pendingPayload;
    if (session.issuePromise) return session.issuePromise;
    const task = Promise.resolve().then(async () => {
        const next = await prepare();
        if (!next || session.finished || expired(session)) {
            if (expired(session)) session.finished = true;
            return null;
        }
        session.pendingId = next.id;
        session.pendingPayload = next.payload;
        session.issuedAt = Date.now();
        if (session.startedAt == null) session.startedAt = session.issuedAt;
        session.roundId = crypto.randomUUID();
        session.lastActivity = session.issuedAt;
        session.wrongGuesses = 0;
        session.audioStep = 0;
        session.usedSongs.add(next.id);
        if (session.issued.length < 400) session.issued.push(next.id);
        return next.payload;
    });
    session.issuePromise = task;
    try { return await task; }
    finally { if (session.issuePromise === task) session.issuePromise = null; }
}

function consumePending(session) {
    session.pendingId = null;
    session.pendingPayload = null;
    session.issuedAt = null;
    session.lastActivity = Date.now();
}

module.exports = { ownsSession, issueOnce, consumePending };
