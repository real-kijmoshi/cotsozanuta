// Shared browser utilities — loaded by all HTML pages via <script src="/utils.js">
/* eslint-disable no-unused-vars */

/** XSS-escape HTML entities in user-supplied strings. */
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Debounce: delays calling `fn` until `wait` ms after the last invocation. */
function debounce(fn, wait) {
  let t;
  return function (...args) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, args), wait);
  };
}

/**
 * Small version of an album cover. Genius stores song art as
 * <hash>.<W>x<H>x<frames>.<ext> next to a 300x300 thumbnail of the same hash,
 * and Deezer covers take any size in the path. Full-size art is often
 * 1000px and hundreds of KB, far more than a 56-250px slot needs.
 * Anything unrecognised is returned unchanged.
 */
function coverThumb(url, px) {
  if (!url) return url;
  const s = String(url);
  const g = s.match(/^(https:\/\/images\.genius\.com\/[0-9a-f]+)\.(\d+)x(\d+)x(\d+)\.(\w+)$/i);
  if (g) return Number(g[2]) > 300 ? g[1] + ".300x300x" + g[4] + "." + g[5] : s;
  const d = s.match(/^(https:\/\/[a-z0-9-]+\.dzcdn\.net\/images\/cover\/[0-9a-f]+\/)\d+x\d+(-.*)$/i);
  if (d) { const n = px && px > 250 ? 500 : 250; return d[1] + n + "x" + n + d[2]; }
  return s;
}
/** <img> attributes for a cover: the small version, falling back to the original if it is missing. */
function coverAttrs(url, px) {
  const t = coverThumb(url, px);
  return 'src="' + esc(t) + '"' + (t !== url ? ' data-full="' + esc(url) + '"' : "") + ' decoding="async"';
}
/** Calls back with a cover URL that has loaded (small first, original as fallback). */
function loadCover(url, cb, px) {
  if (!url) return cb(null);
  const t = coverThumb(url, px), im = new Image();
  im.onload = () => cb(t);
  im.onerror = () => { if (t === url) return cb(null); const f = new Image(); f.onload = () => cb(url); f.onerror = () => cb(null); f.src = url; };
  im.src = t;
}

// Shared delegated behavior replaces executable HTML event attributes.
document.addEventListener("error", event => {
  const el = event.target;
  if (el?.tagName === "IMG" && el.dataset.full && el.getAttribute("src") !== el.dataset.full) { el.src = el.dataset.full; return; }
  if (el?.matches?.("img[data-hide-on-error]")) el.style.display = "none";
}, true);
document.addEventListener("click", event => {
  const button = event.target?.closest?.("[data-remove-parent]");
  if (button) button.parentElement?.remove();
});
