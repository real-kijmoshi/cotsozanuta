// Preserve non-browser clients with no Origin/Referer, but fail closed on
// malformed origins, cross-origin browser writes and sibling subdomains.
function allowsWrite({ origin, referer, fetchSite, protocol, host, publicOrigin }) {
    if (fetchSite === 'cross-site') return false;
    const source = origin || referer;
    if (!source) return fetchSite !== 'same-site';
    try {
        const expected = new URL(publicOrigin || `${protocol}://${host}`);
        const actual = new URL(source);
        return ['http:', 'https:'].includes(actual.protocol) && actual.origin === expected.origin;
    } catch { return false; }
}
module.exports = { allowsWrite };
