// Song title search for the answer box. People type on phones: no Polish
// letters, no punctuation, words in any order, the odd typo. Normalisation is
// done per character so an index in the folded title is the same index in the
// original title, which lets the client highlight what matched.

const fold = (s) => {
    let out = "";
    for (const ch of String(s).toLowerCase()) {
        let c = ch === "ł" ? "l" : ch.normalize("NFD").replace(/\p{M}/gu, "");
        if (c.length !== 1) c = c.charAt(0) || " ";
        out += /[\p{L}\p{N}]/u.test(c) ? c : " ";
    }
    return out;
};

const words = (folded) => {
    const out = [];
    const re = /[\p{L}\p{N}]+/gu;
    let m;
    while ((m = re.exec(folded))) out.push({ w: m[0], at: m.index });
    return out;
};

// One typo: a missing, extra or wrong letter, or two neighbours swapped.
function within1(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    if (a.length === b.length) {
        const d = [];
        for (let k = 0; k < a.length && d.length < 3; k++) if (a[k] !== b[k]) d.push(k);
        if (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]) return true;
    }
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i++; j++; continue; }
        if (++edits > 1) return false;
        if (a.length > b.length) i++;
        else if (b.length > a.length) j++;
        else { i++; j++; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

// Lower score = better. null = no match.
function score(title, q, qWords) {
    const t = fold(title);
    const tc = t.replace(/\s+/g, " ").trim();
    if (!q) return null;
    if (tc === q) return { s: 0, hl: [t.search(/\S/), t.search(/\S/) + tc.length] };
    if (tc.startsWith(q)) { const a = t.search(/\S/); return { s: 1, hl: [a, a + q.length] }; }
    const tw = words(t);
    const sub = t.indexOf(q);
    if (sub >= 0) {
        const atWord = tw.some((x) => x.at === sub);
        return { s: atWord ? 2 : 3, hl: [sub, sub + q.length] };
    }
    // every query word starts some title word, any order
    let first = null;
    const allPrefix = qWords.every((qw) => {
        const hit = tw.find((x) => x.w.startsWith(qw));
        if (hit && (first === null || hit.at < first[0])) first = [hit.at, hit.at + qw.length];
        return !!hit;
    });
    if (allPrefix) return { s: 4, hl: first };
    // one typo per query word (words of 4+ letters), against a title word or its prefix
    let firstTypo = null;
    const typo = qWords.every((qw) => {
        const hit = tw.find((x) => x.w.startsWith(qw)
            || (qw.length >= 4 && (within1(qw, x.w) || within1(qw, x.w.slice(0, qw.length)))));
        if (hit && firstTypo === null) firstTypo = [hit.at, hit.at + Math.min(hit.w.length, qw.length)];
        return !!hit;
    });
    if (typo) return { s: 5, hl: firstTypo };
    return null;
}

function searchSongs(songs, query, limit = 10) {
    const q = fold(query).replace(/\s+/g, " ").trim();
    if (q.length < 2) return [];
    const qWords = q.split(" ");
    const seen = new Set();
    const hits = [];
    for (const song of songs) {
        if (!song || seen.has(song.id)) continue;
        const r = score(song.title || "", q, qWords);
        if (!r) continue;
        seen.add(song.id);
        hits.push({ song, s: r.s, hl: r.hl, len: (song.title || "").length });
    }
    hits.sort((a, b) => a.s - b.s || a.len - b.len);
    return hits.slice(0, limit).map((h) => ({ ...h.song, hl: h.hl }));
}

module.exports = { fold, searchSongs };
