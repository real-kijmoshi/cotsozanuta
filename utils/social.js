// ── Accounts & competition storage ──────────────────────────────
// Everything that belongs to a player identity lives here: accounts, login
// sessions, server-verified daily plays (→ daily ranking, streaks, profiles),
// every ranked run (→ monthly seasons), achievements, leagues and challenges.
//
// Shares the SQLite handle with utils/db.js. All statements are prepared once
// at load; hot paths (session lookup, daily actions) are single indexed reads.
const base = require("./db");
const db = base.raw;

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    username    TEXT    NOT NULL,
    username_lc TEXT    NOT NULL UNIQUE,
    pass_hash   TEXT    NOT NULL,
    created_at  INTEGER NOT NULL,
    last_seen   INTEGER
  );

  -- Anonymous browser ids (czs_userId) a user has logged in from.
  CREATE TABLE IF NOT EXISTS user_devices (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    uid     TEXT    NOT NULL,
    PRIMARY KEY (user_id, uid)
  );
  CREATE INDEX IF NOT EXISTS idx_ud_uid ON user_devices(uid);

  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT    PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_as_user ON auth_sessions(user_id);

  -- One row per player × date × game type. revealed = extra reveals on top of
  -- the first word / fragment, so "words needed" = revealed + 1.
  -- on_time = started on the puzzle's own date (only those are ranked).
  -- imported = carried over from the browser's local history at sign-up.
  CREATE TABLE IF NOT EXISTS daily_plays (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    player_key  TEXT    NOT NULL,
    user_id     INTEGER REFERENCES users(id) ON DELETE CASCADE,
    date        TEXT    NOT NULL,
    game_type   TEXT    NOT NULL,
    song_id     INTEGER,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    revealed    INTEGER NOT NULL DEFAULT 0,
    wrong       INTEGER NOT NULL DEFAULT 0,
    outcome     TEXT,
    on_time     INTEGER NOT NULL DEFAULT 0,
    imported    INTEGER NOT NULL DEFAULT 0,
    UNIQUE (player_key, date, game_type)
  );
  CREATE INDEX IF NOT EXISTS idx_dp_rank ON daily_plays(date, game_type, on_time, outcome, revealed);
  CREATE INDEX IF NOT EXISTS idx_dp_user ON daily_plays(user_id, date);

  -- Every submitted ranked run (the all-time board keeps only bests).
  CREATE TABLE IF NOT EXISTS ranked_runs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name       TEXT    NOT NULL,
    mode       TEXT    NOT NULL,
    game_type  TEXT    NOT NULL,
    score      INTEGER NOT NULL,
    season     TEXT    NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rr_season ON ranked_runs(season, mode, game_type, score DESC);
  CREATE INDEX IF NOT EXISTS idx_rr_user   ON ranked_runs(user_id);

  CREATE TABLE IF NOT EXISTS user_achievements (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code        TEXT    NOT NULL,
    unlocked_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, code)
  );

  CREATE TABLE IF NOT EXISTS leagues (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    code       TEXT    NOT NULL UNIQUE,
    owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS league_members (
    league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (league_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_lm_user ON league_members(user_id);

  -- Challenge = a frozen song sequence for a ranked sub-mode. The list grows
  -- on demand when a challenger gets further than anyone before.
  CREATE TABLE IF NOT EXISTS challenges (
    code          TEXT    PRIMARY KEY,
    mode          TEXT    NOT NULL,
    game_type     TEXT    NOT NULL,
    songs         TEXT    NOT NULL,
    creator_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    creator_name  TEXT    NOT NULL,
    creator_score INTEGER NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS challenge_results (
    code       TEXT    NOT NULL REFERENCES challenges(code) ON DELETE CASCADE,
    player_key TEXT    NOT NULL,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name       TEXT    NOT NULL,
    score      INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (code, player_key)
  );
  CREATE INDEX IF NOT EXISTS idx_cr_code_score ON challenge_results(code, score DESC);

  -- Finished live 1v1 duels (the match itself lives in memory, see src/duels.js).
  CREATE TABLE IF NOT EXISTS duels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    code        TEXT    NOT NULL,
    game_type   TEXT    NOT NULL,
    p1_user     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    p1_name     TEXT    NOT NULL,
    p1_score    INTEGER NOT NULL,
    p2_user     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    p2_name     TEXT    NOT NULL,
    p2_score    INTEGER NOT NULL,
    winner      INTEGER NOT NULL,          -- 0 draw, 1 / 2 player
    forfeit     INTEGER NOT NULL DEFAULT 0,
    rounds      INTEGER NOT NULL,
    finished_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_duels_p1 ON duels(p1_user, finished_at DESC);
  CREATE INDEX IF NOT EXISTS idx_duels_p2 ON duels(p2_user, finished_at DESC);
`);

// account_id on the legacy tables (leaderboard bests, per-game results).
(function addAccountColumns() {
  for (const table of ["leaderboard", "game_results"]) {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some(c => c.name === "account_id")) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN account_id INTEGER;`);
    }
    db.exec(`CREATE INDEX IF NOT EXISTS idx_${table}_account ON ${table}(account_id);`);
  }
})();

// Discord login: linked Discord account (id + display name). pass_hash is ''
// for accounts created through Discord until the player sets a password.
(function addDiscordColumns() {
  const cols = db.prepare("PRAGMA table_info(users)").all();
  if (!cols.some(c => c.name === "discord_id")) db.exec("ALTER TABLE users ADD COLUMN discord_id TEXT;");
  if (!cols.some(c => c.name === "discord_name")) db.exec("ALTER TABLE users ADD COLUMN discord_name TEXT;");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord ON users(discord_id) WHERE discord_id IS NOT NULL;");
})();

// Additive migrations only; do not rewrite historical rows.
for (const [table, column, type] of [["ranked_runs", "guest_id", "TEXT"], ["duels", "match_id", "TEXT"]]) {
    if (!db.prepare("PRAGMA table_info(" + table + ")").all().some(c => c.name === column)) {
        db.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + type);
    }
}
db.exec("CREATE INDEX IF NOT EXISTS idx_rr_guest ON ranked_runs(guest_id)");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_duel_match ON duels(match_id) WHERE match_id IS NOT NULL");
db.exec("CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)");
const { dayKey: today } = require("../public/calendar");
const seasonOf = (d = today()) => d.slice(0, 7);
// Daily points (leagues): 1 word → 10 pts … 10+ words → 1 pt; give-up → 0.
const POINTS_SQL = "MAX(1, 10 - dp.revealed)";

const s = {
  // users
  userById:        db.prepare("SELECT id, username, created_at FROM users WHERE id = ?"),
  userByNameLc:    db.prepare("SELECT id, username, pass_hash, created_at FROM users WHERE username_lc = ?"),
  insertUser:      db.prepare("INSERT INTO users (username, username_lc, pass_hash, created_at, last_seen) VALUES (?, ?, ?, ?, ?)"),
  setPass:         db.prepare("UPDATE users SET pass_hash = ? WHERE id = ?"),
  userAuthInfo:    db.prepare("SELECT pass_hash, discord_id, discord_name FROM users WHERE id = ?"),
  userByDiscord:   db.prepare("SELECT id, username, created_at FROM users WHERE discord_id = ?"),
  setDiscord:      db.prepare("UPDATE users SET discord_id = ?, discord_name = ? WHERE id = ?"),
  touchUser:       db.prepare("UPDATE users SET last_seen = ? WHERE id = ?"),
  deleteUser:      db.prepare("DELETE FROM users WHERE id = ?"),
  linkDevice:      db.prepare("INSERT OR IGNORE INTO user_devices (user_id, uid) VALUES (?, ?)"),
  deviceOwner:     db.prepare("SELECT user_id FROM user_devices WHERE uid = ? LIMIT 1"),
  countUsers:      db.prepare("SELECT COUNT(*) AS n FROM users"),

  // sessions
  insertOAuthState: db.prepare("INSERT INTO oauth_states(state,expires_at) VALUES (?,?)"),
  consumeOAuthState: db.prepare("DELETE FROM oauth_states WHERE state = ? AND expires_at >= ?"),
  purgeOAuthStates: db.prepare("DELETE FROM oauth_states WHERE expires_at < ?"),
  insertSession:   db.prepare("INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"),
  sessionUser:     db.prepare("SELECT u.id, u.username, u.created_at, u.last_seen, s.expires_at FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?"),
  deleteSession:   db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?"),
  deleteUserSess:  db.prepare("DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?"),
  purgeSessions:   db.prepare("DELETE FROM auth_sessions WHERE expires_at < ?"),

  // daily plays
  getPlay:         db.prepare("SELECT * FROM daily_plays WHERE player_key = ? AND date = ? AND game_type = ?"),
  getPlayById:     db.prepare("SELECT * FROM daily_plays WHERE id = ?"),
  archiveImportedPlay: db.prepare("UPDATE daily_plays SET player_key = ? WHERE id = ? AND imported = 1"),
  hasDailyPlay:    db.prepare("SELECT 1 FROM daily_plays WHERE date = ? AND imported = 0 LIMIT 1"),
  insertPlay:      db.prepare("INSERT INTO daily_plays (player_key, user_id, date, game_type, song_id, started_at, on_time) VALUES (?, ?, ?, ?, ?, ?, ?)"),
  insertImported:  db.prepare("INSERT OR IGNORE INTO daily_plays (player_key, user_id, date, game_type, started_at, finished_at, revealed, outcome, on_time, imported) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1)"),
  setRevealed:     db.prepare("UPDATE daily_plays SET revealed = ? WHERE id = ? AND outcome IS NULL"),
  setWrong:        db.prepare("UPDATE daily_plays SET wrong = ?, revealed = ? WHERE id = ? AND outcome IS NULL"),
  finishPlay:      db.prepare("UPDATE daily_plays SET outcome = ?, finished_at = ? WHERE id = ? AND outcome IS NULL"),
  adoptGuestPlays: db.prepare("UPDATE OR IGNORE daily_plays SET player_key = ?, user_id = ? WHERE player_key = ?"),
  dailyTop:        db.prepare(`SELECT u.username, dp.revealed + 1 AS words, dp.finished_at - dp.started_at AS durationMs
                               FROM daily_plays dp JOIN users u ON u.id = dp.user_id
                               WHERE dp.date = ? AND dp.game_type = ? AND dp.on_time = 1 AND dp.outcome = 'correct'
                               ORDER BY dp.revealed ASC, durationMs ASC, dp.finished_at ASC LIMIT ?`),
  dailyCount:      db.prepare(`SELECT COUNT(*) AS n FROM daily_plays WHERE date = ? AND game_type = ? AND on_time = 1 AND outcome = 'correct' AND user_id IS NOT NULL`),
  dailyRankOf:     db.prepare(`SELECT COUNT(*) + 1 AS rank FROM daily_plays
                               WHERE date = ? AND game_type = ? AND on_time = 1 AND outcome = 'correct' AND user_id IS NOT NULL
                                 AND (revealed < ? OR (revealed = ? AND finished_at - started_at < ?))`),
  userPlays:       db.prepare("SELECT date, game_type, revealed, outcome, on_time, started_at, finished_at, imported FROM daily_plays WHERE user_id = ? AND outcome IS NOT NULL ORDER BY date"),
  userWinDates:    db.prepare("SELECT DISTINCT date FROM daily_plays WHERE user_id = ? AND outcome = 'correct' ORDER BY date"),
  userDailyAgg:    db.prepare(`SELECT COUNT(*) AS wins, MIN(revealed) AS bestRevealed,
                                      MIN(CASE WHEN on_time = 1 THEN finished_at - started_at END) AS fastestMs,
                                      SUM(CASE WHEN game_type = 'audio' AND revealed = 0 THEN 1 ELSE 0 END) AS audioOneShot
                               FROM daily_plays WHERE user_id = ? AND outcome = 'correct'`),

  // Achievements use only server-played (not imported) history.
  verifiedWinDates: db.prepare("SELECT DISTINCT date FROM daily_plays WHERE user_id = ? AND outcome = 'correct' AND imported = 0 ORDER BY date"),
  verifiedDailyAgg: db.prepare(`SELECT COUNT(*) AS wins, MIN(revealed) AS bestRevealed,
                                      MIN(CASE WHEN on_time = 1 THEN finished_at - started_at END) AS fastestMs,
                                      SUM(CASE WHEN game_type = 'audio' AND revealed = 0 THEN 1 ELSE 0 END) AS audioOneShot
                               FROM daily_plays WHERE user_id = ? AND outcome = 'correct' AND imported = 0`),

  // ranked
  lbTop:           db.prepare(`SELECT l.name, l.score, l.date, l.account_id IS NOT NULL AS verified
                               FROM leaderboard l WHERE l.mode = ? AND l.game_type = ? ORDER BY l.score DESC, l.date ASC LIMIT ?`),
  lbByAccount:     db.prepare("SELECT id, score FROM leaderboard WHERE mode = ? AND game_type = ? AND account_id = ?"),
  lbByGuestName:   db.prepare("SELECT id, score FROM leaderboard WHERE mode = ? AND game_type = ? AND account_id IS NULL AND LOWER(name) = ?"),
  lbByGuestDevice: db.prepare("SELECT id, score FROM leaderboard WHERE mode = ? AND game_type = ? AND account_id IS NULL AND user_id = ? ORDER BY score DESC LIMIT 1"),
  lbInsert:        db.prepare("INSERT INTO leaderboard (name, score, date, user_id, mode, game_type, account_id) VALUES (?, ?, ?, ?, ?, ?, ?)"),
  lbUpdate:        db.prepare("UPDATE leaderboard SET score = ?, date = ?, name = ? WHERE id = ?"),
  lbRename:        db.prepare("UPDATE leaderboard SET name = ? WHERE id = ?"),
  lbDelete:        db.prepare("DELETE FROM leaderboard WHERE id = ?"),
  lbRank:          db.prepare("SELECT COUNT(*) + 1 AS rank FROM leaderboard WHERE mode = ? AND game_type = ? AND score > ?"),
  lbTrim:          db.prepare("DELETE FROM leaderboard WHERE mode = ? AND game_type = ? AND id NOT IN (SELECT id FROM leaderboard WHERE mode = ? AND game_type = ? ORDER BY score DESC, date ASC LIMIT 200)"),
  lbGuestRows:     db.prepare("SELECT id, mode, game_type, score FROM leaderboard WHERE user_id = ? AND account_id IS NULL"),
  lbAttach:        db.prepare("UPDATE leaderboard SET account_id = ?, name = ? WHERE id = ?"),
  insertRun:       db.prepare("INSERT INTO ranked_runs (user_id, name, mode, game_type, score, season, created_at, guest_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
  adoptRankedRuns: db.prepare("UPDATE ranked_runs SET user_id = ?, name = ? WHERE guest_id = ? AND user_id IS NULL"),
  seasonTop:       db.prepare(`SELECT MAX(name) AS name, MAX(score) AS score, MAX(user_id IS NOT NULL) AS verified, COUNT(*) AS runs
                               FROM ranked_runs WHERE season = ? AND mode = ? AND game_type = ?
                               GROUP BY COALESCE('u' || user_id, 'g' || guest_id, 'n' || LOWER(name))
                               ORDER BY score DESC, MIN(created_at) ASC LIMIT ?`),
  seasonPersonal: db.prepare("SELECT MAX(score) AS best, COUNT(*) AS runs FROM ranked_runs WHERE season = ? AND mode = ? AND game_type = ? AND (CASE WHEN ? IS NOT NULL THEN user_id = ? ELSE user_id IS NULL AND guest_id = ? END)"),
  seasonList:      db.prepare("SELECT DISTINCT season FROM ranked_runs ORDER BY season DESC LIMIT 24"),
  userBests:       db.prepare("SELECT mode, game_type, MAX(score) AS best, COUNT(*) AS runs FROM ranked_runs WHERE user_id = ? GROUP BY mode, game_type"),
  userSeasonBests: db.prepare("SELECT season, mode, game_type, MAX(score) AS best FROM ranked_runs WHERE user_id = ? GROUP BY season, mode, game_type"),
  seasonRankOf:    db.prepare(`SELECT COUNT(*) + 1 AS rank FROM (
                                 SELECT MAX(score) AS best FROM ranked_runs WHERE season = ? AND mode = ? AND game_type = ?
                                 GROUP BY COALESCE('u' || user_id, 'g' || guest_id, 'n' || LOWER(name))) WHERE best > ?`),

  // endless / all results
  attachResults:   db.prepare("UPDATE game_results SET account_id = ? WHERE user_id = ? AND account_id IS NULL"),
  userResultAgg:   db.prepare(`SELECT CASE WHEN mode = 'audio' THEN 'audio' ELSE 'tekst' END AS cat,
                                      COUNT(*) AS played, SUM(outcome = 'correct') AS wins
                               FROM game_results WHERE account_id = ? AND mode IN ('endless','audio') GROUP BY cat`),

  // achievements
  insertAch:       db.prepare("INSERT OR IGNORE INTO user_achievements (user_id, code, unlocked_at) VALUES (?, ?, ?)"),
  userAch:         db.prepare("SELECT code, unlocked_at FROM user_achievements WHERE user_id = ? ORDER BY unlocked_at"),

  // leagues
  insertLeague:    db.prepare("INSERT INTO leagues (name, code, owner_id, created_at) VALUES (?, ?, ?, ?)"),
  leagueByCode:    db.prepare("SELECT l.*, (SELECT COUNT(*) FROM league_members m WHERE m.league_id = l.id) AS members FROM leagues l WHERE l.code = ?"),
  leagueDelete:    db.prepare("DELETE FROM leagues WHERE id = ?"),
  leagueSuccessor: db.prepare("SELECT user_id FROM league_members WHERE league_id = ? AND user_id != ? ORDER BY joined_at, user_id LIMIT 1"),
  leagueTransfer:  db.prepare("UPDATE leagues SET owner_id = ? WHERE id = ? AND owner_id = ?"),
  leaguesOwned:    db.prepare("SELECT id FROM leagues WHERE owner_id = ?"),
  joinLeague:      db.prepare("INSERT OR IGNORE INTO league_members (league_id, user_id, joined_at) VALUES (?, ?, ?)"),
  leaveLeague:     db.prepare("DELETE FROM league_members WHERE league_id = ? AND user_id = ?"),
  isMember:        db.prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?"),
  myLeagues:       db.prepare(`SELECT l.id, l.name, l.code, l.owner_id = ? AS owner,
                                      (SELECT COUNT(*) FROM league_members m WHERE m.league_id = l.id) AS members
                               FROM league_members lm JOIN leagues l ON l.id = lm.league_id
                               WHERE lm.user_id = ? ORDER BY lm.joined_at`),
  countMyLeagues:  db.prepare("SELECT COUNT(*) AS n FROM league_members WHERE user_id = ?"),
  leagueStandings: db.prepare(`SELECT u.username, u.id AS userId,
                                      COALESCE(SUM(CASE WHEN dp.date >= ? AND dp.outcome = 'correct' THEN ${POINTS_SQL} END), 0) AS week,
                                      COALESCE(SUM(CASE WHEN dp.date >= ? AND dp.outcome = 'correct' THEN ${POINTS_SQL} END), 0) AS month,
                                      COALESCE(SUM(CASE WHEN dp.date >= ? AND dp.outcome = 'correct' THEN 1 END), 0) AS weekWins
                               FROM league_members lm JOIN users u ON u.id = lm.user_id
                               LEFT JOIN daily_plays dp ON dp.user_id = u.id AND dp.on_time = 1 AND dp.date >= ?
                               WHERE lm.league_id = ? GROUP BY u.id`),
  leagueToday:     db.prepare(`SELECT dp.user_id AS userId, dp.game_type, dp.outcome, dp.revealed + 1 AS words
                               FROM daily_plays dp JOIN league_members lm ON lm.user_id = dp.user_id
                               WHERE lm.league_id = ? AND dp.date = ? AND dp.on_time = 1 AND dp.outcome IS NOT NULL`),

  // challenges
  insertChallenge: db.prepare("INSERT INTO challenges (code, mode, game_type, songs, creator_id, creator_name, creator_score, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
  challenge:       db.prepare("SELECT * FROM challenges WHERE code = ?"),
  setChSongs:      db.prepare("UPDATE challenges SET songs = ? WHERE code = ?"),
  adoptChallengeResults: db.prepare("UPDATE OR IGNORE challenge_results SET player_key = ?, user_id = ?, name = ? WHERE player_key = ?"),
  insertChResult:  db.prepare("INSERT OR IGNORE INTO challenge_results (code, player_key, user_id, name, score, created_at) VALUES (?, ?, ?, ?, ?, ?)"),
  chResults:       db.prepare("SELECT name, score, user_id IS NOT NULL AS verified, player_key FROM challenge_results WHERE code = ? ORDER BY score DESC, created_at ASC LIMIT 50"),
  chResultCount:   db.prepare("SELECT COUNT(*) AS n FROM challenge_results WHERE code = ?"),
  chWins:          db.prepare(`SELECT COUNT(*) AS n FROM challenge_results r JOIN challenges c ON c.code = r.code
                               WHERE r.user_id = ? AND (c.creator_id IS NULL OR c.creator_id != ?) AND r.score > c.creator_score`),

  // ── duels ──
  insertDuel:      db.prepare(`INSERT OR IGNORE INTO duels (code, game_type, p1_user, p1_name, p1_score, p2_user, p2_name, p2_score, winner, forfeit, rounds, finished_at, match_id)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  userDuelAgg:     db.prepare(`SELECT COUNT(*) AS played,
                                 SUM((p1_user = @u AND winner = 1) OR (p2_user = @u AND winner = 2)) AS wins,
                                 SUM(winner = 0) AS draws
                               FROM duels WHERE p1_user = @u OR p2_user = @u`),
  userDuelsRecent: db.prepare(`SELECT game_type, finished_at, forfeit,
                                 CASE WHEN p1_user = @u THEN p1_score ELSE p2_score END AS my_score,
                                 CASE WHEN p1_user = @u THEN p2_score ELSE p1_score END AS opp_score,
                                 CASE WHEN p1_user = @u THEN p2_name ELSE p1_name END AS opp_name,
                                 CASE WHEN p1_user = @u THEN p2_user ELSE p1_user END AS opp_user,
                                 CASE WHEN winner = 0 THEN 'draw' WHEN (p1_user = @u AND winner = 1) OR (p2_user = @u AND winner = 2) THEN 'win' ELSE 'loss' END AS result
                               FROM duels WHERE p1_user = @u OR p2_user = @u ORDER BY finished_at DESC LIMIT 10`),
};

// Purge expired login sessions hourly.
setInterval(() => { try { s.purgeSessions.run(Date.now()); } catch { /* ignore */ } }, 3600_000).unref();

module.exports = {
  db, s, today, seasonOf, POINTS_SQL,
  normalizeMode: base.normalizeMode,
  normalizeGameType: base.normalizeGameType,
  RANKED_MODES: base.RANKED_MODES,
  GAME_TYPES: base.GAME_TYPES,
};
