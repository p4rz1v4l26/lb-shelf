// Everything drawn on canvas: covers, shelf dividers, case backs, signs, lanterns, POP cards.
// Theme: a warm, slightly worn Japanese rental video shop (レンタルビデオ).

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const INK = '#2a2420', PAPER = '#f3ead6', RED = '#b8322a', WOOD = '#6b4426', INDIGO = '#25375a', MUSTARD = '#d9a441';
const JP = 'Dela, "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
const HAND = 'Yomogi, "Hiragino Maru Gothic ProN", cursive';

// [accent, background, secondary] — faded, printed-paper colours
const PALETTES = [
  ['#c8553d', '#f2e8cf', '#2d3047'], ['#e0a458', '#2b2d42', '#f4f1de'], ['#588b8b', '#f2e3bc', '#c8553d'],
  ['#d9a441', '#3d2c2e', '#efe6d2'], ['#8f2d56', '#f6efe0', '#218380'], ['#d1495b', '#2a4d69', '#e9e2d0'],
  ['#a44a3f', '#f1e9da', '#6b8f71'], ['#eaac8b', '#2f2a3a', '#b56576'], ['#e9c46a', '#264653', '#e76f51'],
  ['#e63946', '#f1faee', '#1d3557'], ['#b08968', '#3b2a20', '#ede0d4'], ['#bc4749', '#f2e8cf', '#386641'],
  ['#f4a261', '#1f2d3a', '#e9d8a6'], ['#3a6ea5', '#efe4cf', '#c0392b'],
];
export const palette = (film) => PALETTES[hash(film.id) % PALETTES.length];

function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 150;
}

// shared paper grain
let grain = null;
function grainCanvas() {
  if (grain) return grain;
  grain = document.createElement('canvas'); grain.width = grain.height = 256;
  const g = grain.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return grain;
}
function paperize(ctx, x, y, w, h, alpha = 0.1) {
  ctx.save();
  ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
  const g = grainCanvas();
  for (let yy = y; yy < y + h; yy += 256) for (let xx = x; xx < x + w; xx += 256) ctx.drawImage(g, xx, yy);
  ctx.restore();
}

// ---------- stars ----------
function starPath(ctx, cx, cy, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** Rating as stars centred on (cx, cy). count=null → 5 slots with empty outlines. */
export function drawStars(ctx, rating, cx, cy, size, { on = RED, off = 'rgba(42,36,32,0.25)', count = null, outline = true } = {}) {
  const n = count ?? 5;
  const gap = size * 0.16;
  const total = n * size + (n - 1) * gap;
  let x = cx - total / 2 + size / 2;
  for (let i = 0; i < n; i++) {
    const fill = Math.max(0, Math.min(1, rating - i));
    if (count == null && outline) {
      starPath(ctx, x, cy, size / 2);
      ctx.strokeStyle = off; ctx.lineWidth = Math.max(1, size * 0.06); ctx.stroke();
    }
    if (fill > 0) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x - size / 2, cy - size / 2 - 2, size * fill, size + 4); ctx.clip();
      starPath(ctx, x, cy, size / 2); ctx.fillStyle = on; ctx.fill();
      ctx.restore();
    }
    x += size + gap;
  }
  return total;
}
export function drawStarLabel(ctx, rating, cx, cy, size, color = RED) {
  drawStars(ctx, rating, cx, cy, size, { on: color, count: Math.ceil(rating) });
}
export function starsText(r) { return r ? '★'.repeat(Math.floor(r)) + (r % 1 ? '½' : '') : ''; }

// ---------- text helpers ----------
function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
function fitTitle(ctx, text, maxW, maxH, font, maxSize, minSize = 8) {
  for (let s = maxSize; s >= minSize; s -= 1) {
    ctx.font = `${s}px ${font}`;
    const lines = wrap(ctx, text, maxW);
    if (!lines.some((l) => ctx.measureText(l).width > maxW) && lines.length * s * 1.04 <= maxH) return { size: s, lines };
  }
  ctx.font = `${minSize}px ${font}`;
  return { size: minSize, lines: wrap(ctx, text, maxW).slice(0, Math.max(1, Math.floor(maxH / minSize))) };
}
function fitLine(ctx, text, maxW, size, font, min = 10) {
  ctx.font = `${size}px ${font}`;
  while (ctx.measureText(text).width > maxW && size > min) { size -= 2; ctx.font = `${size}px ${font}`; }
  return size;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- front cover ----------
const THIS_YEAR = new Date().getFullYear();
function releaseTier(year) {
  if (!year) return { jp: '旧作', en: 'CLASSIC', col: '#2f6f9f' };
  if (year >= THIS_YEAR - 1) return { jp: '新作', en: 'NEW', col: '#c0392b' };
  if (year >= THIS_YEAR - 3) return { jp: '準新作', en: 'RECENT', col: '#d9822b' };
  return { jp: '旧作', en: 'CLASSIC', col: '#2f6f9f' };
}

/** A cover: poster image if we have one, otherwise a generated vintage design. Adds the rental sticker. */
export function drawFront(ctx, x, y, w, h, film, img) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  if (img) {
    const ir = img.width / img.height, r = w / h;
    let sw = img.width, sh = img.height, sx = 0, sy = 0;
    if (ir > r) { sw = img.height * r; sx = (img.width - sw) / 2; } else { sh = img.width / r; sy = (img.height - sh) / 2; }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    // years on a sunny shelf: a touch of fade and warmth
    ctx.fillStyle = 'rgba(255, 236, 200, 0.08)'; ctx.fillRect(x, y, w, h);
  } else {
    proceduralCover(ctx, x, y, w, h, film);
  }
  if (w >= 60) {
    paperize(ctx, x, y, w, h, 0.12);
    rentalSticker(ctx, x + w * 0.17, y + h * 0.1, w * 0.13, film.year);
    // plastic case sheen
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(0.3, 'rgba(255,255,255,0)');
    g.addColorStop(0.75, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.06)');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

function rentalSticker(ctx, cx, cy, r, year) {
  const t = releaseTier(year);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = r * 0.3; ctx.shadowOffsetY = r * 0.08;
  ctx.fillStyle = '#fbf6ea'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = t.col; ctx.beginPath(); ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const s = fitLine(ctx, t.jp, r * 1.45, r * 0.72, JP, 6);
  ctx.font = `${s}px ${JP}`; ctx.fillText(t.jp, cx, cy - r * 0.08);
  ctx.font = `${Math.round(r * 0.3)}px Anton`; ctx.fillText(t.en, cx, cy + r * 0.5);
  ctx.restore();
}

function proceduralCover(ctx, x, y, w, h, film) {
  const hsh = hash(film.id);
  const [a, bg, c] = palette(film);
  const style = (hsh >> 4) % 6;
  const light = isLight(bg);
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  const cx = x + w / 2;
  ctx.save();
  if (style === 0) { // sun disc over horizon bands
    ctx.fillStyle = a; ctx.beginPath(); ctx.arc(cx, y + h * 0.58, w * 0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = c;
    for (let i = 0; i < 4; i++) ctx.fillRect(x, y + h * (0.72 + i * 0.06), w, h * (0.012 + i * 0.008));
  } else if (style === 1) { // Showa stripes
    const cols = [a, c, MUSTARD];
    cols.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(x + w * (0.62 + i * 0.1), y, w * 0.07, h); });
    ctx.fillStyle = a; ctx.fillRect(x, y + h * 0.82, w, h * 0.04);
  } else if (style === 2) { // framed window
    ctx.fillStyle = a; ctx.fillRect(x + w * 0.1, y + h * 0.42, w * 0.8, h * 0.44);
    ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, w * 0.02); ctx.strokeRect(x + w * 0.07, y + h * 0.4, w * 0.86, h * 0.48);
    ctx.fillStyle = c; ctx.beginPath(); ctx.arc(cx, y + h * 0.66, w * 0.14, 0, Math.PI * 2); ctx.fill();
  } else if (style === 3) { // seigaiha waves
    const r = w / 6;
    for (let row = 0; row < 8; row++) {
      const yy = y + h * 0.45 + row * r * 0.5;
      for (let col = -1; col < 8; col++) {
        const xx = x + col * r * 2 + (row % 2) * r;
        for (let k = 3; k > 0; k--) { ctx.fillStyle = k % 2 ? a : bg; ctx.beginPath(); ctx.arc(xx, yy, (r * k) / 3, Math.PI, 0); ctx.fill(); }
      }
    }
  } else if (style === 4) { // halftone fade
    ctx.fillStyle = a;
    const step = w / 11;
    for (let yy = y + h * 0.35; yy < y + h + step; yy += step) for (let xx = x; xx < x + w + step; xx += step) {
      const t = (yy - y - h * 0.35) / (h * 0.65);
      ctx.beginPath(); ctx.arc(xx + ((yy / step) % 2) * step * 0.5, yy, Math.max(0, step * 0.48 * t), 0, Math.PI * 2); ctx.fill();
    }
  } else { // split block with rule
    ctx.fillStyle = a; ctx.fillRect(x, y + h * 0.45, w, h * 0.55);
    ctx.fillStyle = c; ctx.fillRect(x, y + h * 0.43, w, h * 0.02);
  }
  ctx.restore();

  if (w < 60) { // tiny LOD: suggest a title block
    ctx.fillStyle = light ? 'rgba(42,36,32,0.8)' : 'rgba(255,248,235,0.85)';
    ctx.fillRect(x + w * 0.15, y + h * 0.16, w * 0.7, h * 0.05);
    ctx.fillRect(x + w * 0.22, y + h * 0.24, w * 0.56, h * 0.05);
    return;
  }
  const pad = w * 0.08;
  const { size, lines } = fitTitle(ctx, film.title.toUpperCase(), w - pad * 2, h * 0.24, 'Anton', Math.round(h * 0.12));
  ctx.font = `${size}px Anton`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillStyle = light ? INK : '#fbf3e4';
  const top = y + h * 0.2;
  lines.forEach((l, i) => ctx.fillText(l, cx, top + i * size * 1.04));
  // bottom brand strip
  ctx.fillStyle = light ? INK : 'rgba(0,0,0,0.45)';
  ctx.fillRect(x, y + h * 0.92, w, h * 0.08);
  ctx.fillStyle = light ? '#fbf3e4' : c;
  ctx.font = `${Math.round(h * 0.036)}px Anton`; ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.fillText('LB-SHELF VIDEO', x + w * 0.06, y + h * 0.96);
  ctx.textAlign = 'right'; ctx.fillText(film.year ? String(film.year) : '', x + w * 0.94, y + h * 0.96);
}

// ---------- shelf divider card ----------
export function drawDivider(ctx, x, y, w, h, label, count) {
  ctx.save();
  ctx.fillStyle = PAPER; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = RED; ctx.fillRect(x, y, w, h * 0.16);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const cy = y + h * 0.5;
  if (label.kind === 'stars') {
    const n = Math.ceil(label.value);
    const size = Math.min(w * 0.34, h * 0.14);
    const rows = Math.ceil(n / 2);
    for (let r = 0; r < rows; r++) {
      const cnt = Math.min(2, n - r * 2);
      drawStars(ctx, Math.min(cnt, label.value - r * 2), x + w / 2, cy + (r - (rows - 1) / 2) * size * 1.15, size, { on: RED, count: cnt });
    }
  } else {
    const { size, lines } = fitTitle(ctx, label.text, w * 0.84, h * 0.42, 'Anton', Math.round(h * 0.18), 6);
    ctx.font = `${size}px Anton`; ctx.fillStyle = INK;
    lines.forEach((l, i) => ctx.fillText(l, x + w / 2, cy - h * 0.04 + (i - (lines.length - 1) / 2) * size * 1.05));
  }
  if (w >= 60) {
    if (label.jp) {
      const s = fitLine(ctx, label.jp, w * 0.84, Math.round(h * 0.075), JP, 6);
      ctx.font = `${s}px ${JP}`; ctx.fillStyle = RED;
      ctx.fillText(label.jp, x + w / 2, y + h * 0.78);
    }
    ctx.font = `${Math.round(h * 0.07)}px ${JP}`; ctx.fillStyle = PAPER;
    ctx.fillText('棚', x + w / 2, y + h * 0.08);
    ctx.fillStyle = INK; ctx.font = `${Math.round(h * 0.06)}px ${JP}`;
    ctx.fillText(`${count}本`, x + w / 2, y + h * 0.91);
    paperize(ctx, x, y, w, h, 0.1);
  }
  ctx.restore();
}

export function drawRented(ctx, x, y, w, h) {
  ctx.save();
  ctx.fillStyle = '#efe4cc'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = RED; ctx.lineWidth = Math.max(1, w * 0.03);
  ctx.strokeRect(x + w * 0.1, y + h * 0.1, w * 0.8, h * 0.8);
  if (w >= 60) {
    ctx.fillStyle = RED; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(h * 0.15)}px ${JP}`;
    ['貸', '出', '中'].forEach((ch, i) => ctx.fillText(ch, x + w / 2, y + h * (0.3 + i * 0.17)));
    ctx.font = `${Math.round(h * 0.055)}px Anton`; ctx.fillText('ON LOAN', x + w / 2, y + h * 0.83);
  }
  ctx.restore();
}

// ---------- back of the case ----------
const BLURBS = [
  'No review on file. The rating says it all.',
  'Logged without a word. Some films leave you speechless.',
  'No notes, just a rating.',
  'The reviewer kept their thoughts to themselves this time.',
];
function fmtDate(iso) {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d)) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase();
}

export function drawBack(film, username, W = 512, H = 768) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const [a] = palette(film);
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  // colour band down the left like a printed sleeve
  ctx.fillStyle = a; ctx.fillRect(0, 0, 18, H);
  ctx.fillStyle = INK; ctx.fillRect(18, 0, 3, H);

  const pad = 44;
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const { size, lines } = fitTitle(ctx, film.title.toUpperCase(), W - pad - 30, 130, 'Anton', 60, 22);
  ctx.font = `${size}px Anton`; ctx.fillStyle = INK;
  lines.forEach((l, i) => ctx.fillText(l, pad, 34 + i * size * 1.04));
  let y = 34 + lines.length * size * 1.04 + 8;
  ctx.font = '22px DotGothic'; ctx.fillStyle = '#7a6a58';
  ctx.fillText([film.year, film.watchCount > 1 ? `WATCHED ${film.watchCount}×` : null].filter(Boolean).join('   ·   '), pad, y);
  y += 46;

  // rating panel
  ctx.strokeStyle = INK; ctx.lineWidth = 2.5;
  roundRect(ctx, pad - 6, y, W - pad - 24, 150, 6); ctx.stroke();
  ctx.fillStyle = INK; ctx.fillRect(pad - 6, y, W - pad - 24, 34);
  ctx.fillStyle = PAPER; ctx.font = `19px ${JP}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('評価', pad + 6, y + 17);
  ctx.textAlign = 'right'; ctx.font = '18px DotGothic';
  ctx.fillText(username ? `RATED BY @${username.toUpperCase()}` : 'RATING', W - 36, y + 18);
  ctx.textAlign = 'center';
  const mid = (pad - 6 + W - 30) / 2;
  if (film.rating) {
    drawStars(ctx, film.rating, mid, y + 88, 58);
    ctx.font = '22px DotGothic'; ctx.fillStyle = RED;
    ctx.fillText(`${film.rating.toFixed(1)} / 5`, mid, y + 132);
  } else {
    ctx.font = `40px ${JP}`; ctx.fillStyle = 'rgba(42,36,32,0.35)';
    ctx.fillText('未評価', mid, y + 82);
    ctx.font = '20px DotGothic'; ctx.fillText('NOT RATED', mid, y + 124);
  }
  y += 176;

  // review, written in pen
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const isReal = !!film.review;
  const review = film.review || BLURBS[hash(film.id) % BLURBS.length];
  ctx.font = isReal ? '33px Caveat' : 'italic 21px Inter';
  ctx.fillStyle = isReal ? '#23366b' : 'rgba(42,36,32,0.5)';
  const lh = isReal ? 33 : 29;
  const maxW = W - pad - 40;
  let rl = review.split(/\n+/).flatMap((p) => wrap(ctx, p, maxW));
  const maxLines = Math.max(1, Math.floor((H - 215 - y) / lh));
  if (rl.length > maxLines) { rl = rl.slice(0, maxLines); rl[maxLines - 1] = rl[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
  if (isReal) { // ruled lines like a notepad
    ctx.strokeStyle = 'rgba(37,55,90,0.15)'; ctx.lineWidth = 1;
    for (let i = 0; i <= maxLines; i++) { ctx.beginPath(); ctx.moveTo(pad, y + i * lh + lh - 2); ctx.lineTo(W - 34, y + i * lh + lh - 2); ctx.stroke(); }
  }
  rl.forEach((l, i) => ctx.fillText(l, pad, y + i * lh));

  // hanko stamps
  if (film.rewatch) hanko(ctx, W - 108, H - 280, 56, '再', 'REWATCH', -0.2);
  if (film.liked) hanko(ctx, W - (film.rewatch ? 228 : 108), H - 272, 44, '♥', 'LIKED', 0.15);

  // footer
  const fy = H - 192;
  ctx.fillStyle = INK; ctx.fillRect(pad, fy, W - pad - 34, 2);
  ctx.font = `17px ${JP}`; ctx.fillStyle = '#7a6a58';
  ctx.fillText('最終鑑賞  LAST WATCHED', pad, fy + 16);
  ctx.font = '36px DotGothic'; ctx.fillStyle = INK;
  ctx.fillText(fmtDate(film.watchedDate) || 'SOMETIME', pad, fy + 40);
  ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.strokeRect(pad, fy + 96, 60, 60);
  ctx.font = '42px Anton'; ctx.textAlign = 'center';
  ctx.fillText(film.rating ? String(Math.round(film.rating * 2)) : '–', pad + 30, fy + 101);
  ctx.textAlign = 'left'; ctx.font = '17px DotGothic'; ctx.fillStyle = '#7a6a58';
  ctx.fillText('OUT OF 10 · LOGGED ON LETTERBOXD', pad + 74, fy + 104);
  ctx.font = `16px ${JP}`;
  ctx.fillText('巻き戻してご返却ください', pad + 74, fy + 130);
  barcode(ctx, W - 34 - 130, fy + 22, 130, 56, hash(film.id + 'bc'));
  ctx.font = '16px DotGothic'; ctx.textAlign = 'center';
  ctx.fillText(String(hash(film.id)).padStart(10, '0').slice(0, 10), W - 34 - 65, fy + 84);
  paperize(ctx, 0, 0, W, H, 0.14);
  return cv;
}

function hanko(ctx, cx, cy, r, glyph, en, rot) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = RED; ctx.lineWidth = r * 0.1;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.lineWidth = r * 0.03; ctx.stroke();
  ctx.fillStyle = RED; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(r * 0.85)}px ${JP}`; ctx.fillText(glyph, 0, -r * 0.1);
  ctx.font = `${Math.round(r * 0.26)}px Anton`; ctx.fillText(en, 0, r * 0.52);
  ctx.restore();
}

function barcode(ctx, x, y, w, h, seed) {
  ctx.fillStyle = '#fffaf0'; ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
  ctx.fillStyle = INK;
  let s = seed, xx = x;
  while (xx < x + w) {
    s = (s * 1103515245 + 12345) >>> 0;
    const bw = 1 + (s % 3), gap = 1 + ((s >> 3) % 3);
    if (xx + bw > x + w) break;
    ctx.fillRect(xx, y, bw, h); xx += bw + gap;
  }
}

// ---------- wood ----------
export function woodFill(ctx, x, y, w, h, base = WOOD, seed = 1) {
  ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  for (let i = 0; i < h / 3; i++) {
    ctx.strokeStyle = `rgba(${r() < 0.5 ? '30,15,5' : '255,220,170'},${0.04 + r() * 0.08})`;
    ctx.lineWidth = 1 + r() * 2;
    const yy = y + r() * h;
    ctx.beginPath(); ctx.moveTo(x, yy);
    ctx.bezierCurveTo(x + w * 0.3, yy + (r() - 0.5) * 8, x + w * 0.7, yy + (r() - 0.5) * 8, x + w, yy + (r() - 0.5) * 4);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- signs ----------
/** A hanging shop sign: wood frame, paper panel, ink lettering, optional Japanese sub line. */
export function kanbanCanvas(main, sub, { w = 2048, h = 420, panel = PAPER, ink = INK, subColor = RED, vertical = null } = {}) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  woodFill(ctx, 0, 0, w, h, WOOD, 7);
  const b = h * 0.08;
  ctx.fillStyle = panel; ctx.fillRect(b, b, w - b * 2, h - b * 2);
  paperize(ctx, b, b, w - b * 2, h - b * 2, 0.12);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let left = b, right = w - b;
  if (vertical) { // red vertical tag on the left
    const vw = h * 0.42;
    ctx.fillStyle = RED; ctx.fillRect(b, b, vw, h - b * 2);
    ctx.fillStyle = PAPER;
    const chars = [...vertical];
    const cs = Math.min(vw * 0.62, (h - b * 2) / (chars.length + 0.6));
    ctx.font = `${cs}px ${JP}`;
    chars.forEach((ch, i) => ctx.fillText(ch, b + vw / 2, h / 2 + (i - (chars.length - 1) / 2) * cs * 1.05));
    left += vw;
  }
  const cxm = (left + right) / 2, avail = right - left - h * 0.2;
  const mainSize = fitLine(ctx, main, avail, h * (sub ? 0.4 : 0.52), JP, 20);
  ctx.font = `${mainSize}px ${JP}`; ctx.fillStyle = ink;
  ctx.fillText(main, cxm, sub ? h * 0.42 : h / 2);
  if (sub) {
    const ss = fitLine(ctx, sub, avail, h * 0.16, JP, 12);
    ctx.font = `${ss}px ${JP}`; ctx.fillStyle = subColor;
    ctx.fillText(sub, cxm, h * 0.76);
  }
  return cv;
}

const KANJI_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
export function aisleSignCanvas(num, labels) {
  const W = 1024, H = 440;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  woodFill(ctx, 0, 0, W, H, WOOD, num * 13);
  ctx.fillStyle = PAPER; ctx.fillRect(28, 28, W - 56, H - 56);
  paperize(ctx, 28, 28, W - 56, H - 56, 0.12);
  // number disc
  ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(160, 190, 108, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAPER; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '150px Anton'; ctx.fillText(String(num), 160, 196);
  ctx.fillStyle = INK; ctx.font = `44px ${JP}`;
  ctx.fillText(`通路 ${KANJI_NUM[num - 1] || num}`, 160, 355);
  ctx.fillStyle = 'rgba(42,36,32,0.2)'; ctx.fillRect(300, 60, 3, H - 120);
  const shown = labels.slice(0, 3);
  const rowH = (H - 90) / Math.max(1, shown.length);
  const cx = 300 + (W - 330) / 2;
  shown.forEach((lab, i) => {
    const cy = 45 + rowH * (i + 0.5);
    if (lab.kind === 'stars') drawStarLabel(ctx, lab.value, cx, cy, Math.min(rowH * 0.6, 112), RED);
    else {
      const s = fitLine(ctx, lab.text, W - 380, Math.min(rowH * 0.62, 112), 'Anton', 20);
      ctx.font = `${s}px Anton`; ctx.fillStyle = INK; ctx.fillText(lab.text, cx, cy + 4);
    }
  });
  if (labels.length > 3) { ctx.font = `30px ${JP}`; ctx.fillStyle = RED; ctx.fillText(`ほか${labels.length - 3}`, W - 100, H - 60); }
  return cv;
}

export function statsBoardCanvas(st, username, source) {
  const W = 1024, H = 1280;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  // cork
  ctx.fillStyle = '#b5895a'; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '70,40,15' : '230,190,140'},${Math.random() * 0.35})`; ctx.fillRect(Math.random() * W, Math.random() * H, 3, 3); }
  woodFill(ctx, 0, 0, W, 40, WOOD, 3); woodFill(ctx, 0, H - 40, W, 40, WOOD, 4);
  woodFill(ctx, 0, 0, 40, H, WOOD, 5); woodFill(ctx, W - 40, 0, 40, H, WOOD, 6);
  // paper notice
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.012);
  const pw = 820, ph = 1090;
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#f7f0df'; ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
  ctx.shadowColor = 'transparent';
  ctx.translate(-pw / 2, -ph / 2);
  ctx.fillStyle = RED; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.font = `92px ${JP}`; ctx.fillText('お知らせ', pw / 2, 50);
  ctx.font = '40px DotGothic'; ctx.fillStyle = INK; ctx.fillText('STORE NOTICE', pw / 2, 160);
  ctx.font = `46px ${HAND}`; ctx.fillText(username ? `@${username} の棚` : 'your shelves', pw / 2, 220);
  const rows = [
    ['Tapes on the shelves', `${st.count.toLocaleString()}本`],
    ['Average rating', st.avg ? `${st.avg.toFixed(2)} ★` : '—'],
    ['Five-star tapes', String(st.fives)],
    ['Favourite decade', st.topDecade ? `${st.topDecade}s` : '—'],
    ['Reviews written', String(st.reviews)],
  ];
  ctx.textAlign = 'left';
  rows.forEach(([k, v], i) => {
    const yy = 320 + i * 84;
    ctx.font = `42px ${HAND}`; ctx.fillStyle = '#4a3f36'; ctx.fillText(k, 60, yy);
    ctx.textAlign = 'right'; ctx.fillStyle = INK; ctx.fillText(v, pw - 60, yy); ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(42,36,32,0.12)'; ctx.beginPath(); ctx.moveTo(60, yy + 62); ctx.lineTo(pw - 60, yy + 62); ctx.stroke();
  });
  const max = Math.max(1, ...st.dist);
  const bx = 70, by = 1000, bw = (pw - 140) / 10;
  st.dist.forEach((n, i) => {
    const hh = (n / max) * 200;
    ctx.fillStyle = i >= 8 ? RED : 'rgba(42,36,32,0.55)';
    ctx.fillRect(bx + i * bw + 7, by - hh, bw - 14, hh);
  });
  ctx.fillStyle = INK; ctx.fillRect(bx - 8, by, pw - bx * 2 + 16, 3);
  ctx.font = '30px DotGothic'; ctx.textAlign = 'center';
  ctx.fillText('½★', bx + bw / 2, by + 14); ctx.fillText('★★★★★', pw - bx - bw * 1.1, by + 14);
  if (source === 'rss') { ctx.font = `30px ${HAND}`; ctx.fillStyle = '#7a6a58'; ctx.fillText('(recent diary only)', pw / 2, 280); }
  ctx.restore();
  // pins
  for (const [px, py] of [[W / 2 - 360, 120], [W / 2 + 360, 116]]) {
    ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(px - 5, py - 5, 5, 0, Math.PI * 2); ctx.fill();
  }
  return cv;
}

/** Red paper lantern skin, wraps around a lathe. */
export function lanternCanvas(text = 'ビデオ') {
  const W = 1024, H = 512;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#7a1712'); g.addColorStop(0.5, '#e0442f'); g.addColorStop(1, '#7a1712');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(60,10,5,0.35)'; ctx.lineWidth = 3;
  for (let y = 20; y < H; y += 26) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.fillStyle = '#1b1210'; ctx.fillRect(0, 0, W, 30); ctx.fillRect(0, H - 30, W, 30);
  ctx.fillStyle = '#1b1210'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const chars = [...text];
  const cs = Math.min(150, (H - 120) / chars.length);
  ctx.font = `${cs}px ${JP}`;
  for (const cx of [W * 0.25, W * 0.75]) chars.forEach((ch, i) => ctx.fillText(ch, cx, H / 2 + (i - (chars.length - 1) / 2) * cs * 1.02));
  return cv;
}

/** Indigo noren curtain with the shop name in white. */
export function norenCanvas() {
  const W = 1024, H = 640;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = INDIGO; ctx.fillRect(0, 0, W, H);
  paperize(ctx, 0, 0, W, H, 0.18);
  ctx.strokeStyle = '#f3ead6'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(W / 2, H * 0.36, 120, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#f3ead6'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `150px ${JP}`; ctx.fillText('映', W / 2, H * 0.37);
  ctx.font = `92px ${JP}`;
  ctx.fillText('レンタルビデオ', W / 2, H * 0.78);
  return cv;
}

/** Hand-written shop POP cards, 4 variants in a 2×2 atlas. */
export const POP_VARIANTS = 4;
export function popAtlasCanvas() {
  const cw = 320, ch = 200;
  const cv = document.createElement('canvas'); cv.width = cw * 2; cv.height = ch * 2;
  const ctx = cv.getContext('2d');
  const cards = [
    { bg: '#fff3a8', jp: '店長のおすすめ!', en: 'STAFF PICK', ink: RED },
    { bg: '#ffd9e0', jp: '名作!', en: 'A TRUE CLASSIC', ink: '#c2185b' },
    { bg: '#fffaf0', jp: '必見!!', en: 'MUST SEE', ink: RED },
    { bg: '#d8f0ff', jp: '傑作です', en: 'MASTERPIECE', ink: '#1d4e89' },
  ];
  cards.forEach((c, i) => {
    const x = (i % 2) * cw, y = Math.floor(i / 2) * ch;
    ctx.fillStyle = c.bg; ctx.fillRect(x + 4, y + 4, cw - 8, ch - 8);
    // burst
    ctx.save(); ctx.translate(x + cw - 46, y + 46); ctx.fillStyle = MUSTARD;
    ctx.beginPath();
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, r = k % 2 ? 22 : 36; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '34px Anton'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★', 0, 2);
    ctx.restore();
    ctx.fillStyle = c.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const s = fitLine(ctx, c.jp, cw - 110, 62, HAND, 20);
    ctx.font = `${s}px ${HAND}`; ctx.fillText(c.jp, x + 22, y + 82);
    ctx.font = '30px Caveat'; ctx.fillStyle = INK; ctx.fillText(c.en, x + 24, y + 150);
    ctx.strokeStyle = c.ink; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 22, y + 118); ctx.lineTo(x + cw - 80, y + 114); ctx.stroke();
  });
  return cv;
}

// ---------- image loading ----------
const imgCache = new Map();
let active = 0;
const queue = [];
const MAX_CONCURRENT = 6;

export function getImage(url) {
  const e = imgCache.get(url);
  return e && e.state === 'ok' ? e.img : null;
}

export function requestImage(url, priority = 0) {
  if (!url) return Promise.resolve(null);
  let e = imgCache.get(url);
  if (e) return e.promise;
  e = { state: 'queued', img: null };
  e.promise = new Promise((resolve) => { e.resolve = resolve; });
  imgCache.set(url, e);
  queue.push({ url, e, priority });
  pump();
  return e.promise;
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    queue.sort((a, b) => a.priority - b.priority);
    const { url, e } = queue.shift();
    active++;
    e.state = 'loading';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => { active--; e.state = 'ok'; e.img = img; e.resolve(img); pump(); };
    img.onerror = () => { active--; e.state = 'err'; imgCache.delete(url); e.resolve(null); pump(); }; // not remembered: a later request retries
    img.src = url;
  }
}

// ---------- Top 4 showcase panel ----------
/** Back panel of the Top 4 display: header, big rank numerals behind the tapes, and an info card under each tape. */
export function top4PanelCanvas(top, username, allFilms) {
  const W = 2048, H = 1792; // 2.4 m × 2.1 m
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const px = W / 2.4; // pixels per metre
  woodFill(ctx, 0, 0, W, H, WOOD, 99);
  const b = 0.06 * px;
  ctx.fillStyle = PAPER; ctx.fillRect(b, b, W - b * 2, H - b * 2);
  paperize(ctx, b, b, W - b * 2, H - b * 2, 0.12);
  // header (top 0.42 m)
  ctx.fillStyle = RED; ctx.fillRect(b, b, W - b * 2, 0.36 * px);
  ctx.fillStyle = PAPER; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `${0.15 * px}px ${JP}`;
  ctx.fillText('マイベスト4', W * 0.27, b + 0.18 * px);
  ctx.font = `${0.17 * px}px Anton`;
  ctx.fillText('TOP 4', W * 0.56, b + 0.185 * px);
  const who = username ? `@${username.toUpperCase()}'S FAVOURITES` : 'FAVOURITES';
  const ws = fitLine(ctx, who, 0.56 * px, Math.round(0.05 * px), 'DotGothic', 12);
  ctx.font = `${ws}px DotGothic`;
  ctx.fillText(who, W * 0.84, b + 0.19 * px);

  const rated = allFilms.filter((f) => f.rating).map((f) => f.rating);
  const yearNow = new Date().getFullYear();
  const xs = [-0.825, -0.275, 0.275, 0.825];
  top.forEach((film, i) => {
    if (!film) return;
    const cx = W / 2 + xs[i] * px;
    const yFromTop = (m) => H - m * px; // metres above floor → canvas y
    // big outlined rank numeral behind the tape
    ctx.save();
    ctx.font = `${0.62 * px}px Anton`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(184,50,42,0.28)'; ctx.lineWidth = 0.012 * px;
    ctx.strokeText(String(i + 1), cx, yFromTop(1.36));
    ctx.restore();
    // info card (from 0.12 m to 0.98 m above floor)
    const cw = 0.5 * px, top0 = yFromTop(0.93), ch = 0.82 * px, x0 = cx - cw / 2;
    ctx.fillStyle = '#fffaf0'; ctx.fillRect(x0, top0, cw, ch);
    ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.strokeRect(x0, top0, cw, ch);
    ctx.fillStyle = INK; ctx.fillRect(x0, top0, cw, 0.1 * px);
    ctx.fillStyle = PAPER; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `${0.065 * px}px Anton`; ctx.fillText(`No.${i + 1}`, x0 + 0.025 * px, top0 + 0.052 * px);
    ctx.textAlign = 'right'; ctx.font = `${0.05 * px}px ${JP}`; ctx.fillText(`第${i + 1}位`, x0 + cw - 0.025 * px, top0 + 0.052 * px);
    let y = top0 + 0.13 * px;
    const pad = 0.025 * px, inner = cw - pad * 2;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    const { size, lines } = fitTitle(ctx, film.title.toUpperCase(), inner, 0.12 * px, 'Anton', Math.round(0.06 * px), 18);
    ctx.font = `${size}px Anton`; ctx.fillStyle = INK;
    lines.forEach((l, k) => ctx.fillText(l, x0 + pad, y + k * size * 1.04));
    y += lines.length * size * 1.04 + 0.01 * px;
    ctx.font = `${0.032 * px}px DotGothic`; ctx.fillStyle = '#7a6a58';
    ctx.fillText(film.year ? `${film.year} · ${yearNow - film.year} YEARS OLD` : 'YEAR UNKNOWN', x0 + pad, y);
    y += 0.055 * px;
    if (film.rating) drawStars(ctx, film.rating, x0 + cw / 2, y + 0.03 * px, 0.06 * px);
    else { ctx.font = `${0.035 * px}px ${JP}`; ctx.fillStyle = 'rgba(42,36,32,0.4)'; ctx.textAlign = 'center'; ctx.fillText('未評価 · NOT RATED', x0 + cw / 2, y); ctx.textAlign = 'left'; }
    y += 0.085 * px;
    const facts = [];
    if (film.rating && rated.length > 4) {
      const below = rated.filter((r) => r < film.rating).length;
      const pct = Math.round((below / rated.length) * 100);
      facts.push(pct >= 1 ? `RATED ABOVE ${pct}% OF YOUR SHELF` : 'HONESTLY? NOT YOUR HIGHEST RATED');
    }
    facts.push(film.watchCount > 1 ? `WATCHED ${film.watchCount}×` : film.rewatch ? 'REWATCHED' : 'WATCHED ONCE');
    if (film.watchedDate) facts.push(`LAST SEEN ${fmtDate(film.watchedDate)}`);
    if (film.liked) facts.push('♥ LIKED');
    ctx.font = `${0.03 * px}px DotGothic`; ctx.fillStyle = INK;
    for (const f of facts) {
      const s = fitLine(ctx, f, inner, Math.round(0.03 * px), 'DotGothic', 12);
      ctx.font = `${s}px DotGothic`; ctx.fillText(f, x0 + pad, y); y += 0.045 * px;
    }
    if (film.review) {
      y += 0.01 * px;
      ctx.font = `${0.042 * px}px Caveat`; ctx.fillStyle = '#23366b';
      let rl = wrap(ctx, `“${film.review.replace(/\s+/g, ' ')}”`, inner);
      const room = Math.max(0, Math.floor((top0 + ch - pad - y) / (0.042 * px)));
      if (rl.length > room) { rl = rl.slice(0, room); if (room) rl[room - 1] = rl[room - 1].replace(/\s*\S*$/, '') + '…”'; }
      rl.forEach((l, k) => ctx.fillText(l, x0 + pad, y + k * 0.042 * px));
    }
  });
  if (top.filter(Boolean).length < 4) {
    ctx.font = `${0.04 * px}px ${HAND}`; ctx.fillStyle = '#7a6a58'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('pick up any tape and press T to put it here', W / 2, H - 0.06 * px - 0.04 * px);
  }
  return cv;
}
