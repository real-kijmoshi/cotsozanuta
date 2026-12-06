// Shared calendar policy for the browser and server. Daily rolls over in Poland.
(function (root, factory) {
    const calendar = factory();
    if (typeof module === 'object' && module.exports) module.exports = calendar;
    else root.CZSCalendar = calendar;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const TIME_ZONE = 'Europe/Warsaw';
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
    function dayKey(now = new Date()) {
        const parts = Object.fromEntries(formatter.formatToParts(now).map(p => [p.type, p.value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
    }
    function validDay(day) {
        if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
        const d = new Date(day + 'T00:00:00Z');
        return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === day;
    }
    function shiftDay(day, count) {
        if (!validDay(day)) throw new RangeError('Invalid day');
        const d = new Date(day + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + count);
        return d.toISOString().slice(0, 10);
    }
    function nextMidnight(now = new Date()) {
        const current = dayKey(now);
        let lo = Math.floor(now.getTime() / 1000), hi = lo + 26 * 3600;
        while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);
            if (dayKey(new Date(mid * 1000)) === current) lo = mid;
            else hi = mid;
        }
        return hi * 1000;
    }
    return { TIME_ZONE, dayKey, validDay, shiftDay, nextMidnight };
});
