// @ts-check
/* Code in this file runs INSIDE the page (via page.evaluate / addInitScript).
   Each exported function must be self-contained: no imports, no outer variables. */

/** Installed before any page script: records layout shifts and the largest paint. */
export function metricsInitScript() {
  const w = /** @type {any} */ (window);
  if (w.__eyecheck__) return;
  const state = (w.__eyecheck__ = { cls: 0, lcp: 0 });
  try {
    new PerformanceObserver((list) => {
      for (const e of /** @type {any[]} */ (list.getEntries())) if (!e.hadRecentInput) state.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {
    /* not supported */
  }
  try {
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) state.lcp = last.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    /* not supported */
  }
}

/**
 * Look at the rendered page and report layout and content facts.
 * Must not use timers (they may be faked by --advance).
 */
export function inspectPage() {
  const html = document.documentElement;
  const body = document.body;
  const vw = html.clientWidth || window.innerWidth;

  /** @param {Element} el */
  const part = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id && el.id.length < 40) return `${tag}#${CSS.escape(el.id)}`;
    const classes = Array.from(el.classList)
      .filter((c) => c.length < 30)
      .slice(0, 2)
      .map((c) => `.${CSS.escape(c)}`)
      .join('');
    return tag + classes;
  };
  /** Short CSS-ish path, at most 3 levels. @param {Element} el */
  const describe = (el) => {
    const parts = [];
    /** @type {Element | null} */
    let e = el;
    while (e && e !== body && e !== html && parts.length < 3) {
      parts.unshift(part(e));
      if (e.id) break;
      e = e.parentElement;
    }
    return parts.join(' > ') || el.tagName.toLowerCase();
  };
  /** @param {Element} el */
  const isVisible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.01;
  };

  // --- horizontal overflow: which elements make the page wider than the screen?
  const scrollWidth = Math.max(html.scrollWidth, body ? body.scrollWidth : 0);
  /** @param {Element | null} el */
  const clipsX = (el) => !!el && ['hidden', 'clip'].includes(getComputedStyle(el).overflowX);
  /** @type {null | { pageWidth: number, viewportWidth: number, culprits: Array<{ selector: string, right: number, width: number }> }} */
  let overflow = null;
  if (body && scrollWidth > vw + 1 && !clipsX(html) && !clipsX(body)) {
    const culprits = [];
    for (const el of Array.from(body.querySelectorAll('*'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= vw + 1) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed' || cs.display === 'none') continue;
      const parent = el.parentElement;
      if (parent && parent !== body && parent !== html && parent.getBoundingClientRect().right > vw + 1) continue; // parent already counted
      let clipped = false;
      for (let p = el.parentElement; p && p !== body && p !== html; p = p.parentElement) {
        const pcs = getComputedStyle(p);
        if (pcs.overflowX !== 'visible' || pcs.position === 'fixed') {
          clipped = true;
          break;
        }
      }
      if (clipped) continue;
      culprits.push({ selector: describe(el), right: Math.round(r.right), width: Math.round(r.width) });
      if (culprits.length >= 3) break;
    }
    overflow = { pageWidth: scrollWidth, viewportWidth: vw, culprits };
  }

  // --- broken images (SVGs can legitimately report 0x0, so skip them)
  const brokenImages = Array.from(document.images)
    .filter((img) => {
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || /\.svg(\?|#|$)|^data:image\/svg/i.test(src)) return false;
      return img.complete && img.naturalWidth === 0 && img.naturalHeight === 0;
    })
    .slice(0, 10)
    .map((img) => ({ src: img.currentSrc || img.src, selector: describe(img) }));

  // --- is anything on screen at all?
  const text = (body?.innerText || '').trim();
  const media = Array.from(document.querySelectorAll('canvas, video, svg, img, iframe, object, embed, picture')).filter((el) => {
    if (!isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 400) return false;
    if (el instanceof HTMLImageElement) return el.naturalWidth > 0;
    return true;
  }).length;
  /** Elements styled as visible boxes (background/border) also count as content. */
  let styledBoxes = 0;
  if (!text && !media && body) {
    for (const el of Array.from(body.querySelectorAll('*')).slice(0, 2000)) {
      if (!isVisible(el)) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (r.width * r.height < 400) continue;
      if (cs.backgroundImage !== 'none' || (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') || parseFloat(cs.borderTopWidth) > 0) {
        styledBoxes++;
        break;
      }
    }
  }

  // --- accessibility basics
  /** @param {Element} el */
  const accessibleName = (el) => {
    const label = (el.getAttribute('aria-label') || '').trim();
    if (label) return label;
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const t = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || '')
        .join(' ')
        .trim();
      if (t) return t;
    }
    const own = (/** @type {HTMLElement} */ (el).innerText || el.textContent || '').trim();
    if (own) return own;
    const title = (el.getAttribute('title') || '').trim();
    if (title) return title;
    const altImg = Array.from(el.querySelectorAll('img[alt]')).find((i) => (i.getAttribute('alt') || '').trim());
    if (altImg) return altImg.getAttribute('alt');
    const svgTitle = el.querySelector('svg title')?.textContent?.trim();
    if (svgTitle) return svgTitle;
    if (el instanceof HTMLInputElement && el.value) return el.value;
    return '';
  };
  const imgNoAlt = Array.from(document.querySelectorAll('img:not([alt])')).filter(isVisible);
  const namelessControls = Array.from(document.querySelectorAll('button, a[href], [role="button"], [role="link"], input[type="button"], input[type="submit"]')).filter(
    (el) => isVisible(el) && !accessibleName(el),
  );
  const unlabeledInputs = Array.from(
    document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea'),
  ).filter((el) => {
    if (!isVisible(el)) return false;
    const field = /** @type {HTMLInputElement} */ (el);
    if (field.labels && field.labels.length) return false;
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return false;
    if (el.getAttribute('placeholder')) return false;
    return true;
  });

  const nav = /** @type {PerformanceNavigationTiming | undefined} */ (performance.getEntriesByType('navigation')[0]);
  const resources = /** @type {PerformanceResourceTiming[]} */ (performance.getEntriesByType('resource'));
  const transferBytes = (nav?.transferSize || 0) + resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
  const tracked = /** @type {any} */ (window).__eyecheck__ || { cls: 0, lcp: 0 };

  return {
    title: document.title.trim(),
    lang: html.getAttribute('lang') || '',
    hasViewportMeta: !!document.querySelector('meta[name="viewport"]'),
    viewportWidth: vw,
    overflow,
    brokenImages,
    textLength: text.length,
    mediaCount: media,
    styledBoxes,
    a11y: {
      imgNoAlt: { count: imgNoAlt.length, examples: imgNoAlt.slice(0, 3).map(describe) },
      namelessControls: { count: namelessControls.length, examples: namelessControls.slice(0, 3).map(describe) },
      unlabeledInputs: { count: unlabeledInputs.length, examples: unlabeledInputs.slice(0, 3).map(describe) },
    },
    metrics: {
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd) : null,
      requests: resources.length + 1,
      transferBytes,
      domNodes: document.getElementsByTagName('*').length,
      cls: Math.round(tracked.cls * 1000) / 1000,
      lcpMs: tracked.lcp ? Math.round(tracked.lcp) : null,
    },
  };
}

/**
 * Compare two PNG data URLs inside a blank page (no image libraries needed in Node).
 * Also measures how much of the CURRENT image is one solid color.
 * @param {{ current: string, baseline: string | null, threshold: number }} input
 */
export async function analyzeImages({ current, baseline, threshold }) {
  /** @param {string} src @returns {Promise<HTMLImageElement>} */
  const load = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('image decode failed'));
      img.src = src;
    });
  /** @param {HTMLImageElement} img */
  const pixels = (img) => {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height);
  };

  const cur = pixels(await load(current));
  const w = cur.width;
  const h = cur.height;
  const d = cur.data;

  // Dominant color (quantized to 5 bits per channel)
  const counts = new Map();
  let best = 0;
  let bestKey = 0;
  for (let i = 0; i < d.length; i += 4) {
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    if (n > best) {
      best = n;
      bestKey = key;
    }
  }
  const hex = (v) => (v << 3).toString(16).padStart(2, '0');
  const solid = { ratio: best / (w * h), color: `#${hex((bestKey >> 10) & 31)}${hex((bestKey >> 5) & 31)}${hex(bestKey & 31)}` };

  if (!baseline) return { width: w, height: h, solid, diff: null };

  const base = pixels(await load(baseline));
  const cw = Math.min(w, base.width);
  const ch = Math.min(h, base.height);
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const octx = /** @type {CanvasRenderingContext2D} */ (out.getContext('2d'));
  const outData = octx.createImageData(cw, ch);
  const o = outData.data;
  const b = base.data;
  let changed = 0;
  let minX = cw;
  let minY = ch;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const ic = (y * w + x) * 4;
      const ib = (y * base.width + x) * 4;
      const delta = Math.max(Math.abs(d[ic] - b[ib]), Math.abs(d[ic + 1] - b[ib + 1]), Math.abs(d[ic + 2] - b[ib + 2]), Math.abs(d[ic + 3] - b[ib + 3]));
      const io = (y * cw + x) * 4;
      if (delta > threshold) {
        changed++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        o[io] = 255;
        o[io + 1] = 0;
        o[io + 2] = 60;
        o[io + 3] = 255;
      } else {
        // faded grayscale of the new image for context
        const gray = 0.3 * d[ic] + 0.59 * d[ic + 1] + 0.11 * d[ic + 2];
        const v = Math.round(255 - (255 - gray) * 0.25);
        o[io] = v;
        o[io + 1] = v;
        o[io + 2] = v;
        o[io + 3] = 255;
      }
    }
  }
  const sizeChanged = w !== base.width || h !== base.height;
  let diffImage = null;
  if (changed > 0) {
    octx.putImageData(outData, 0, 0);
    if (maxX >= 0) {
      octx.strokeStyle = 'rgba(255,0,60,0.9)';
      octx.lineWidth = 2;
      octx.strokeRect(Math.max(0, minX - 3), Math.max(0, minY - 3), maxX - minX + 7, maxY - minY + 7);
    }
    diffImage = out.toDataURL('image/png');
  }
  return {
    width: w,
    height: h,
    solid,
    diff: {
      changedPixels: changed,
      percent: (changed / (cw * ch)) * 100,
      box: maxX >= 0 ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
      sizeChanged,
      baselineSize: { width: base.width, height: base.height },
      image: diffImage,
    },
  };
}
