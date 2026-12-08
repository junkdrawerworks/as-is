// The pictures: every house is drawn from its numbers, so each area looks the way its level says, before and after.
// exterior(): the front of the house. cutaway(): the front wall off, roof to basement. detail(): one area up close.
import { AREAS, ISSUES } from './data.js';

const INK = '#3d352d';
// Text that comes from outside a drawing (a label, a house's address and number, a problem's name, a house's colours)
// goes in as text, never as markup: a drawing doesn't trust its input.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, ch => ESC[ch]);
// A house's colours, escaped the same way (the tree's number stays a number).
const huesOf = h => Object.fromEntries(Object.entries(h.colors || {}).map(([k, v]) => [k, typeof v === 'number' ? v : esc(v)]));
// Ids for gradients, clips, hatching and masks. Each drawing is made with placeholders and seal() names them after
// the finished drawing, so the same drawing is always the same HTML (the page then leaves it alone instead of
// rebuilding it), and two different drawings on one page never share an id.
let uid = 0;
const id = p => `${p}@${++uid}@`;
function seal(svg) {
  if (!svg.includes('@')) return svg;
  const bare = svg.replace(/@\d+@/g, '@');
  let h = 0x811c9dc5;
  for (let i = 0; i < bare.length; i++) h = Math.imul(h ^ bare.charCodeAt(i), 0x01000193);
  const tag = (h >>> 0).toString(36), names = new Map();
  return svg.replace(/@(\d+)@/g, (m, n) => {
    if (!names.has(n)) names.set(n, `-${tag}-${names.size}`);
    return names.get(n);
  });
}
const f = n => Math.round(n * 10) / 10;
const R = (x, y, w, h, fill, extra = '') => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" ${extra}/>`;
const P = (pts, fill, extra = '') => `<polygon points="${pts.map(p => p.map(f).join(',')).join(' ')}" fill="${fill}" ${extra}/>`;
const L = (x1, y1, x2, y2, stroke, w = 1, extra = '') => `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
const C = (x, y, r, fill, extra = '') => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" ${extra}/>`;
const E = (x, y, rx, ry, fill, extra = '') => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" ${extra}/>`;
const PATH = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const ST = (w = 1) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`;

// A tiny seeded random, so the same house always gets the same cracks and weeds.
function rnd(seed) { let s = seed >>> 0 || 1; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k))));
  return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`;
};

// ================= Outside =================
const GRASS = ['#a89b6a', '#9fa167', '#8ea563', '#7dab60', '#6fab5b', '#64a657'];

function layout(h) {
  switch (h.style) {
    case 'colonial': return { body: [115, 92, 170, 106], roof: [[101, 95], [200, 50], [299, 95]], door: [189, 157, 22, 41], wins: [[130, 150, 28, 32], [242, 150, 28, 32], [130, 106, 28, 30], [186, 106, 28, 30], [242, 106, 28, 30]], chimney: [254, 56, 15, 34] };
    case 'bungalow': return { body: [95, 120, 210, 78], roof: [[83, 124], [200, 66], [317, 124]], door: [189, 150, 22, 45], wins: [[118, 153, 38, 28], [244, 153, 38, 28], [186, 92, 28, 18]], porch: true, chimney: [262, 76, 14, 30] };
    case 'cape': return { body: [105, 136, 190, 62], roof: [[93, 139], [200, 58], [307, 139]], door: [189, 152, 22, 46], wins: [[124, 153, 30, 28], [246, 153, 30, 28]], dormers: [[136, 100], [236, 100]] };
    default: return { body: [62, 128, 276, 70], roof: [[48, 131], [200, 88], [352, 131]], door: [152, 152, 22, 46], wins: [[78, 148, 42, 28], [186, 146, 52, 32]], garage: [262, 144, 62, 54] };
  }
}

function roofDraw(pts, lv, color, seed, isHouse = true) {
  const r = rnd(seed), cid = id('rc');
  const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
  const minY = Math.min(...pts.map(p => p[1])), maxY = Math.max(...pts.map(p => p[1]));
  let base = lv >= 5 ? '#4b5259' : lv === 4 ? shade(color, -0.12) : lv <= 1 ? shade(color, 0.12) : lv === 2 ? shade(color, 0.06) : color;
  let s = `<clipPath id="${cid}"><polygon points="${pts.map(p => p.join(',')).join(' ')}"/></clipPath>`;
  s += P(pts, base, ST(1.2));
  s += `<g clip-path="url(#${cid})">`;
  if (lv >= 5) {
    for (let x = minX; x < maxX; x += 7) s += L(x, minY, x, maxY, '#3a4046', 1.6) + L(x + 1.5, minY, x + 1.5, maxY, '#616a72', 0.6);
  } else {
    for (let y = maxY - 5; y > minY; y -= 6) {
      s += L(minX, y, maxX, y, shade(base, -0.25), 0.8);
      if (lv === 4) s += L(minX, y + 2, maxX, y + 2, shade(base, -0.12), 0.5);
      if (lv <= 3) for (let x = minX + (y % 12 ? 0 : 5); x < maxX; x += 10) s += L(x, y, x, y + 6, shade(base, -0.2), 0.5);
    }
    if (lv <= 2) for (let i = 0; i < 9; i++) { const x = minX + r() * (maxX - minX); s += L(x, minY + r() * 10, x + 2, maxY, shade(base, -0.18), 3, 'opacity=".25"'); }
    if (lv <= 1) {
      for (let i = 0; i < 10; i++) s += R(minX + r() * (maxX - minX), minY + 8 + r() * (maxY - minY - 10), 7, 5, '#2e2a26', 'opacity=".85"');
      for (let i = 0; i < 6; i++) s += E(minX + r() * (maxX - minX), minY + 10 + r() * (maxY - minY - 10), 8, 3, '#6d7a3b', 'opacity=".7"');
    }
    if (lv === 3) for (let i = 0; i < 4; i++) s += R(minX + 20 + r() * (maxX - minX - 40), minY + 10 + r() * (maxY - minY - 16), 12, 6, shade(base, -0.3));
    if (lv === 0) {
      const cx = minX + (maxX - minX) * (0.3 + r() * 0.3), cy = minY + (maxY - minY) * 0.55;
      s += P([[cx - 30, cy - 12], [cx + 28, cy - 16], [cx + 34, cy + 14], [cx - 26, cy + 18]], '#2d6fb0', ST(1));
      s += L(cx - 30, cy - 12, cx + 34, cy + 14, '#5b93cc', 1) + C(cx - 28, cy - 11, 1.5, '#ddd') + C(cx + 32, cy + 13, 1.5, '#ddd');
    }
  }
  s += '</g>';
  if (isHouse) {
    const eave = pts.filter(p => p[1] === maxY);
    if (eave.length === 2) {
      const [a, b] = eave[0][0] < eave[1][0] ? eave : [eave[1], eave[0]];
      if (lv <= 1) s += L(a[0], a[1] + 2, (a[0] + b[0]) / 2, a[1] + 2, '#8a8a84', 3) + L((a[0] + b[0]) / 2, a[1] + 2, (a[0] + b[0]) / 2 + 40, a[1] + 16, '#8a8a84', 3);
      else s += L(a[0], a[1] + 2, b[0], b[1] + 2, lv >= 4 ? '#ece9e2' : '#bdb8ad', 3);
    }
  }
  return s;
}

function sidingDraw(x, y, w, hgt, color, lv, seed) {
  const r = rnd(seed);
  const c = lv <= 2 ? shade(color, lv <= 1 ? 0.18 : 0.1) : lv === 5 ? shade(color, -0.04) : color;
  let s = R(x, y, w, hgt, c, ST(1.2));
  for (let yy = y + 6; yy < y + hgt; yy += 6) s += L(x, yy, x + w, yy, shade(c, -0.12), 0.6);
  if (lv <= 1) for (let i = 0; i < 9; i++) s += E(x + 8 + r() * (w - 16), y + 6 + r() * (hgt - 12), 4 + r() * 6, 2 + r() * 3, '#efe9dc', 'opacity=".9"');
  if (lv <= 2) for (let i = 0; i < 5; i++) { const xx = x + r() * w; s += L(xx, y + 2, xx, y + hgt * (0.3 + r() * 0.4), '#6b6152', 2, 'opacity=".15"'); }
  if (lv === 5) {
    s += R(x, y + hgt - 20, w, 20, '#b9ab97', ST(1));
    for (let i = 0; i < 14; i++) { const yy = y + hgt - 17 + (i % 3) * 6; s += R(x + 2 + ((i * 37) % (w - 14)), yy, 12, 5, i % 2 ? '#a39580' : '#cbbfae', 'rx="1"'); }
  }
  return s;
}

function windowDraw([x, y, w, hgt], lv, trim, seed, shutters, bold) {
  const r = rnd(seed);
  let s = '';
  if (shutters && lv >= 3) {
    const sc = lv >= 4 ? bold : shade(bold, 0.3);
    s += R(x - 9, y - 1, 7, hgt + 2, sc, ST(0.8)) + R(x + w + 2, y - 1, 7, hgt + 2, sc, ST(0.8));
  }
  if (shutters && lv === 1) s += `<rect x="${x + w + 2}" y="${y + 2}" width="7" height="${hgt}" fill="${shade(bold, 0.4)}" ${ST(0.8)} transform="rotate(14 ${x + w + 2} ${y + 2})"/>`;
  const frame = lv >= 5 ? '#2b2b2b' : lv <= 1 ? '#d9d2c2' : trim;
  s += R(x - 2, y - 2, w + 4, hgt + 4, frame, ST(1));
  if (lv === 0) {
    s += R(x, y, w, hgt, '#c8a96a', ST(0.8));
    s += L(x, y, x + w, y + hgt, '#9c7f48', 1) + L(x + w, y, x, y + hgt, '#9c7f48', 1);
    return s;
  }
  s += R(x, y, w, hgt, lv >= 4 ? '#a9c6d3' : '#bcd0d6');
  s += P([[x + w * 0.15, y + hgt], [x + w * 0.55, y], [x + w * 0.75, y], [x + w * 0.35, y + hgt]], '#ffffff', 'opacity=".35"');
  s += L(x + w / 2, y, x + w / 2, y + hgt, frame, 1.5) + L(x, y + hgt / 2, x + w, y + hgt / 2, frame, 1.5);
  if (lv === 1) s += `<path d="M${x + 3} ${y + 3} l${w * 0.2} ${hgt * 0.25} l-3 ${hgt * 0.2}" stroke="#555" fill="none" stroke-width=".8"/>`;
  s += R(x - 3, y + hgt + 1, w + 6, 3, frame, ST(0.8));
  void r;
  return s;
}

function doorDraw([x, y, w, hgt], lv, colors) {
  let s = '';
  const c = lv <= 1 ? '#8b7a62' : lv === 2 ? shade(colors.door, 0.2) : lv === 3 ? colors.door : lv === 4 ? colors.bold : '#8a5a3b';
  if (lv === 5) s += R(x - 8, y, 6, hgt, '#cfe0e6', ST(0.8)) + R(x + w + 2, y, 6, hgt, '#cfe0e6', ST(0.8));
  s += R(x - 2, y - 3, w + 4, hgt + 3, lv >= 5 ? '#2b2b2b' : '#efe9dc', ST(1));
  s += R(x, y, w, hgt, c, ST(1));
  if (lv === 5) { s += R(x + 4, y + 5, w - 8, hgt * 0.45, '#cfe0e6', ST(0.6)); for (let i = 1; i < 4; i++) s += L(x + 3, y + hgt * 0.55 + i * 5, x + w - 3, y + hgt * 0.55 + i * 5, '#6d4429', 0.8); }
  else { s += R(x + 4, y + 5, w - 8, hgt * 0.35, shade(c, -0.12), ST(0.5)); s += R(x + 4, y + hgt * 0.5, w - 8, hgt * 0.4, shade(c, -0.12), ST(0.5)); }
  if (lv <= 1) s += E(x + w * 0.6, y + hgt * 0.4, 4, 6, '#c9bda5') + E(x + w * 0.3, y + hgt * 0.75, 3, 4, '#c9bda5');
  s += C(x + w - 4, y + hgt * 0.55, 1.4, lv >= 4 ? '#c8a24a' : '#777');
  if (lv >= 4) s += R(x - 12, y + 6, 5, 9, '#2b2b2b', 'rx="1"') + C(x - 9.5, y + 11, 2, '#ffe9a8') + R(x + w + 7, y + 6, 5, 9, '#2b2b2b', 'rx="1"') + C(x + w + 9.5, y + 11, 2, '#ffe9a8');
  // The house number over the door, or beside it under the lantern where the eave is too low (the cape's).
  const [nx, ny] = colors.numBeside ? [x + w + 3, y + 18] : [x + w / 2 - 6, y - 12];
  if (lv >= 3) s += R(nx, ny, 12, 6, '#2b2b2b', 'rx="1"') + `<text x="${nx + 6}" y="${ny + 4.5}" font-size="5" text-anchor="middle" fill="#fff" font-family="sans-serif">${esc(colors.num || 12)}</text>`;
  return s;
}

function bush(x, y, rr, lv, r) {
  if (lv <= 1) {
    let s = '';
    for (let i = 0; i < 6; i++) s += E(x + (r() - 0.5) * rr * 2.2, y - r() * rr * 1.4, rr * (0.6 + r() * 0.6), rr * (0.5 + r() * 0.6), i % 2 ? '#6f7d45' : '#7d8a4c');
    return s;
  }
  if (lv === 2) return E(x, y - rr * 0.6, rr * 0.9, rr * 0.7, '#73884f', ST(0.6)) + E(x + rr * 0.5, y - rr * 0.9, rr * 0.4, rr * 0.4, '#7d9157');
  return E(x, y - rr * 0.65, rr, rr * 0.75, lv >= 4 ? '#4f8a4e' : '#5d8f52', ST(0.6)) + E(x - rr * 0.3, y - rr * 0.9, rr * 0.35, rr * 0.25, '#6ea563', 'opacity=".7"');
}

function treeDraw(x, base, kind, lv) {
  const leaf = lv === 0 ? '#8d8a55' : ['#5f8f4f', '#6b9a52', '#4f7f4a', '#7a9a4f'][kind % 4];
  let s = R(x - 4, base - 46, 8, 46, '#6b5240', ST(0.8));
  if (kind % 2) s += E(x, base - 62, 30, 26, leaf, ST(0.8)) + E(x - 14, base - 50, 16, 13, shade(leaf, -0.08)) + E(x + 14, base - 72, 14, 11, shade(leaf, 0.1));
  else s += P([[x - 26, base - 30], [x, base - 98], [x + 26, base - 30]], shade(leaf, -0.15), ST(0.8)) + P([[x - 20, base - 52], [x, base - 104], [x + 20, base - 52]], shade(leaf, -0.05));
  return s;
}

function landscape(lay, lv, r, door) {
  const [bx, , bw] = lay.body, base = 198;
  let s = '';
  if (lv >= 3) s += R(bx - 6, base - 4, bw + 12, 8, lv >= 4 ? '#5a3f2c' : '#6b4b35', 'rx="3"');
  if (lv === 5) for (let x = bx - 6; x < bx + bw + 6; x += 7) s += E(x, base + 4, 3.5, 2, '#bdb4a4', ST(0.4));
  const spots = [];
  for (let x = bx + 10; x < bx + bw - 4; x += lv <= 1 ? 22 : 30) if (Math.abs(x - (door[0] + door[2] / 2)) > 22) spots.push(x);
  for (const x of spots) s += bush(x, base + 2, lv <= 1 ? 13 : 10, lv, r);
  if (lv >= 4) for (const x of spots) for (let i = 0; i < 4; i++) s += C(x - 8 + r() * 16, base - 3 - r() * 8, 1.6, ['#e86a7a', '#f2c94c', '#ffffff', '#b07ad8'][i % 4]);
  if (lv === 5) s += R(door[0] - 18, base - 14, 9, 12, '#7b6a58', ST(0.6)) + E(door[0] - 13.5, base - 17, 7, 5, '#4f8a4e') + R(door[0] + door[2] + 9, base - 14, 9, 12, '#7b6a58', ST(0.6)) + E(door[0] + door[2] + 13.5, base - 17, 7, 5, '#4f8a4e');
  if (lv <= 1) for (let i = 0; i < 18; i++) { const x = r() * 400, y = 205 + r() * 26; s += `<path d="M${f(x)} ${f(y)} l-2 -6 M${f(x)} ${f(y)} l1 -7 M${f(x)} ${f(y)} l3 -5" stroke="#6d7a3b" stroke-width="1" fill="none"/>`; }
  if (lv === 0) s += E(70, 222, 9, 4, '#2c2c2c', ST(0.6)) + E(70, 222, 4, 1.8, '#6b6b6b') + E(330, 220, 8, 6, '#3d3d3d') + E(340, 223, 7, 5, '#2f2f2f');
  return s;
}

export function exterior(h, lv, opts = {}) {
  const lay = layout(h), r = rnd(h.id * 97 + 13), c = huesOf(h);
  const curb = lv.curb, roof = lv.roof;
  const [bx, by, bw, bh] = lay.body;
  let s = `<svg viewBox="${esc(opts.viewBox || '0 0 400 250')}" xmlns="http://www.w3.org/2000/svg" class="art" role="${opts.tappable ? 'group' : 'img'}" aria-label="${esc(opts.label || 'The front of the house')}"${opts.fill ? ' preserveAspectRatio="xMidYMax slice"' : ''}>`;
  const sky = id('sky');
  s += `<defs><linearGradient id="${sky}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bcd8e6"/><stop offset="1" stop-color="#eef0e4"/></linearGradient></defs>`;
  s += R(0, 0, 400, 250, `url(#${sky})`);
  s += E(80, 40, 30, 9, '#ffffff', 'opacity=".7"') + E(105, 36, 22, 8, '#ffffff', 'opacity=".7"') + E(310, 28, 26, 7, '#ffffff', 'opacity=".6"');
  for (let i = 0; i < 9; i++) s += E(i * 50 + r() * 20, 196, 34, 22, i % 2 ? '#a9bca2' : '#9fb59a');
  s += R(0, 196, 400, 54, GRASS[curb]);
  s += R(0, 232, 400, 9, '#d9d3c7') + R(0, 241, 400, 9, '#8a8580');
  // Walkway from the door to the sidewalk.
  const dx = lay.door[0] + lay.door[2] / 2;
  s += P([[dx - 11, 198], [dx + 11, 198], [dx + 15, 232], [dx - 15, 232]], curb >= 5 ? '#c9bfae' : '#cfc9bd', ST(0.8));
  if (curb >= 5) for (let y = 203; y < 232; y += 6) s += L(dx - 13, y, dx + 13, y, '#a99e8b', 0.6);
  if (curb <= 2) s += `<path d="M${dx - 6} 205 l5 7 l-3 6 l6 8" stroke="#8d877b" fill="none" stroke-width=".8"/>`;
  if (curb === 5) for (const yy of [210, 224]) s += R(dx - 19, yy - 6, 2, 6, '#2b2b2b') + C(dx - 18, yy - 7, 1.6, '#ffe9a8') + R(dx + 17, yy - 6, 2, 6, '#2b2b2b') + C(dx + 18, yy - 7, 1.6, '#ffe9a8');
  s += treeDraw(c.tree % 2 ? 30 : 372, 206, c.tree, curb);
  if (lay.chimney) s += R(...lay.chimney, '#9c5b48', ST(1)) + R(lay.chimney[0] - 2, lay.chimney[1] - 3, lay.chimney[2] + 4, 4, '#7d4636', ST(0.8));
  s += sidingDraw(bx, by, bw, bh, c.siding, curb, h.id + 3);
  if (lay.garage) {
    const [gx, gy, gw, gh] = lay.garage;
    s += R(gx, gy, gw, gh, curb <= 1 ? '#e2dccd' : '#f1ede4', ST(1));
    for (let y = gy + gh / 4; y < gy + gh; y += gh / 4) s += L(gx, y, gx + gw, y, '#bfb8a8', 1);
    if (curb >= 4) s += R(gx + 4, gy + 5, gw - 8, 7, '#a9c6d3', ST(0.5));
    s += P([[gx - 6, 198], [gx + gw + 6, 198], [gx + gw + 22, 241], [gx - 22, 241]], '#c9c3b6', ST(0.6));
  }
  s += roofDraw(lay.roof, roof, c.roof, h.id * 7 + 1);
  if (lay.dormers) {
    for (const [x, y] of lay.dormers) {
      s += R(x, y + 14, 30, 24, c.siding, ST(1));
      s += windowDraw([x + 7, y + 19, 16, 15], curb, c.trim, x, false, c.bold);
      s += roofDraw([[x - 5, y + 16], [x + 15, y], [x + 35, y + 16]], roof, c.roof, x, false);
    }
  }
  if (lay.porch) {
    s += R(bx - 6, 133, bw + 12, 9, roof >= 5 ? '#4b5259' : shade(c.roof, -0.05), ST(1));
    s += R(bx - 2, 190, bw + 4, 8, curb <= 1 ? '#b9ae99' : '#d8cfbf', ST(1));
    for (const x of [bx + 6, bx + 62, bx + bw - 70, bx + bw - 14]) s += P([[x, 142], [x + 8, 142], [x + 10, 190], [x - 2, 190]], c.trim, ST(0.8));
    if (curb >= 4) s += R(bx + 22, 176, 26, 6, '#7a5b42', 'rx="2"') + R(bx + 24, 182, 2, 8, '#5b4030') + R(bx + 44, 182, 2, 8, '#5b4030');
  }
  for (const w of lay.wins) s += windowDraw(w, curb, c.trim, w[0], h.style !== 'bungalow' || w[1] > 120, c.bold);
  s += doorDraw(lay.door, curb, { ...c, num: (parseInt(h.address) || 12) % 1000, numBeside: h.style === 'cape' });
  if (h.style === 'colonial' && curb >= 3) s += P([[lay.door[0] - 6, lay.door[1] - 4], [lay.door[0] + lay.door[2] / 2, lay.door[1] - 14], [lay.door[0] + lay.door[2] + 6, lay.door[1] - 4]], c.trim, ST(0.8));
  s += landscape(lay, curb, r, lay.door);
  // Props for where the house is in the flip.
  if (opts.phase === 'reno') {
    s += R(22, 208, 60, 24, '#2f6f9f', ST(1)) + P([[18, 208], [86, 208], [82, 214], [22, 214]], '#285e88') + `<text x="52" y="226" text-anchor="middle" font-size="7" fill="#fff" font-family="sans-serif" font-weight="700">ROLL-OFF</text>`;
    s += R(30, 200, 14, 8, '#8a6a4a') + R(48, 198, 10, 10, '#b5b0a6') + R(62, 201, 12, 7, '#6f6150');
  }
  if (['listed', 'contract', 'sold'].includes(opts.phase)) s += saleSign(h, opts.phase);
  // Work on the outside while the job runs: a bar on the roof's face and on the lawn (a check when it's done), and a
  // ladder against the eave while the roof is being done, on the side away from the tree (a ranch's on its driveway).
  if (opts.progress) {
    const [[ex0, eaveY], [ax, ay], [ex1]] = lay.roof;
    for (const area of ['roof', 'curb']) {
      const p = opts.progress[area];
      if (p == null) continue;
      const [cx, cy] = area === 'roof' ? [{ colonial: 227, bungalow: 238, cape: 200 }[h.style] ?? ax + 40, (ay + eaveY) / 2 + 8] : [h.style === 'ranch' ? 212 : 290, 216];
      if (p >= 1) s += C(cx, cy, 6, '#2e7d4f', 'stroke="#fff" stroke-width="1.2"') + PATH(`M${f(cx - 3)} ${f(cy)} l2 2.4 l4 -4.6`, 'none', 'stroke="#fff" stroke-width="1.6" stroke-linecap="round"');
      else s += R(cx - 20, cy - 2.5, 40, 5, '#3d352d', 'rx="2.5" opacity=".8"') + R(cx - 19, cy - 1.5, 38 * p, 3, '#f2c230', 'rx="1.5"');
      if (area === 'roof' && p > 0 && p < 1) {
        const right = h.style === 'ranch' || h.colors.tree % 2 === 1, sgn = right ? 1 : -1;
        const x0 = right ? bx + bw + 10 : bx - 10, x1 = right ? bx + bw - 2 : bx + 2, y0 = 199, y1 = eaveY + 3;
        const len = Math.hypot(x1 - x0, y1 - y0), nx = (y0 - y1) / len * 3 * sgn, ny = (x1 - x0) / len * 3 * sgn;
        let lad = L(x0 - nx, y0 - ny, x1 - nx, y1 - ny, '#9aa1a7', 1.6) + L(x0 + nx, y0 + ny, x1 + nx, y1 + ny, '#9aa1a7', 1.6);
        for (let t = 0.08; t < 0.98; t += 9 / len) lad += L(x0 + (x1 - x0) * t - nx, y0 + (y1 - y0) * t - ny, x0 + (x1 - x0) * t + nx, y0 + (y1 - y0) * t + ny, '#9aa1a7', 1.1);
        s += lad;
        void ex0; void ex1;
      }
    }
  }
  // Problems you know about, outside only (the cutaway shows the rest): a roof problem on the roof's face, a curb one at
  // the front of the house. Each is { area, name }, or (from older callers) its name alone, which goes on the front.
  let onRoof = 0, onFront = 0;
  for (const t of opts.issues || []) {
    const name = typeof t === 'string' ? t : t?.name;
    if (t?.area === 'roof') { const [[, eaveY], [ax, ay]] = lay.roof; s += flag(ax - 40 + onRoof++ * 18, (ay + eaveY) / 2 + 8, name); }
    else if (typeof t === 'string' || t?.area === 'curb') s += flag(bx + 12 + onFront++ * 18, by + 12, name);
  }
  if (opts.tappable) {
    s += `<g class="hot" data-act="area" data-area="roof" tabindex="0" role="button" aria-label="Roof"><title>Roof</title>${P(lay.roof, 'transparent')}</g>`;
    s += `<g class="hot" data-act="area" data-area="curb" tabindex="0" role="button" aria-label="Curb appeal"><title>Curb appeal</title>${R(bx, by, bw, bh, 'transparent')}${R(0, 198, 400, 34, 'transparent')}</g>`;
  }
  s += '</svg>';
  return seal(s);
}

// The roof's sheet frames the roof itself, 2.2 wide to 1 high: from just over the ridge to just under the gutter, and
// as wide as that allows around the ridge. A low ranch roof fills it instead of sitting in a strip over the whole front.
// The yard sign: on a ranch left of the walk (the driveway is on the right), out on the lawn unless the tree is there;
// otherwise on the side without the tree, its arm reaching away from the house. Big enough to read FOR SALE, and the
// PENDING or SOLD rider under it.
function saleSign(h, phase) {
  const treeLeft = h.colors.tree % 2;
  const [px, dir] = h.style === 'ranch' ? (treeLeft ? [140, -1] : [8, 1]) : treeLeft ? [318, 1] : [82, -1];
  const bx = dir > 0 ? px + 8 : px - 56, cx = bx + 24;
  let s = R(px, 162, 4, 70, '#3d352d') + R(dir > 0 ? px : px - 58 + 4, 162, 58, 3.5, '#3d352d');
  s += L(bx + 6, 165.5, bx + 6, 170, '#3d352d', 0.8) + L(bx + 42, 165.5, bx + 42, 170, '#3d352d', 0.8) + R(bx, 170, 48, 30, '#ffffff', ST(1.2));
  s += `<text x="${cx}" y="184" font-size="9" text-anchor="middle" fill="#a33a2c" font-family="sans-serif" font-weight="800">FOR SALE</text>`;
  s += `<text x="${cx}" y="194" font-size="5.6" text-anchor="middle" fill="#3d352d" font-family="sans-serif" font-weight="600">ASHBY REALTY</text>`;
  if (phase !== 'listed') s += R(bx, 203, 48, 13, phase === 'sold' ? '#a33a2c' : '#2f5d86', ST(0.8)) + `<text x="${cx}" y="212.6" font-size="8.6" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="800">${phase === 'sold' ? 'SOLD' : 'PENDING'}</text>`;
  return s;
}

export function roofBox(h) {
  const pts = layout(h).roof;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const y0 = Math.min(...ys) - 10, hgt = Math.max(...ys) + 14 - y0, w = hgt * 2.2;
  return `${f((Math.min(...xs) + Math.max(...xs)) / 2 - w / 2)} ${f(y0)} ${f(w)} ${f(hgt)}`;
}

function flag(x, y, text) {
  return `<g class="flag">${R(x - 7, y - 7, 14, 14, '#c0392b', 'rx="3" stroke="#fff" stroke-width="1.5"')}<text x="${x}" y="${y + 3.5}" font-size="10" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="800">!</text><title>${esc(text)}</title></g>`;
}

// ================= Inside =================
const WALL = ['#cfc5a6', '#d8cea3', '#e2c7b1', '#e4dfd5', '#ebe7df', '#cdd6cf'];

function wallDraw(w, hgt, lv, r, room) {
  let s = R(0, 0, w, hgt, WALL[lv]);
  if (lv === 2 && room === 'living') { s = R(0, 0, w, hgt, '#9b7653'); for (let x = 4; x < w; x += 7) s += L(x, 0, x, hgt, '#7f5e40', 0.8); }
  if (lv === 5) {
    if (room === 'bedroom') s = R(0, 0, w, hgt, '#3d5a63');
    s += R(0, hgt * 0.58, w, hgt * 0.42, '#f3f1ec');
    for (let x = 6; x < w - 8; x += 16) s += R(x, hgt * 0.62, 12, hgt * 0.32, 'none', `stroke="#d9d5cc" stroke-width=".8"`);
  }
  // Crown molding at 4 and up: a 6-unit profile with a shadow line under it.
  if (lv >= 4) s += R(0, 0, w, 6, '#f6f4ef') + L(0, 2, w, 2, '#e2ddd2', 0.8) + L(0, 4.2, w, 4.2, '#e8e4db', 0.6) + L(0, 6, w, 6, '#cfc8ba', 0.8) + R(0, 6.4, w, 1.6, '#000', 'opacity=".07"');
  if (lv <= 1) {
    for (let i = 0; i < 3; i++) s += E(r() * w, r() * hgt * 0.4, 6 + r() * 10, 4 + r() * 8, '#b39b6e', 'opacity=".45"');
    for (let i = 0; i < (lv === 0 ? 2 : 1); i++) { const x = 6 + r() * (w - 16), y = hgt * 0.3 + r() * hgt * 0.4; s += PATH(`M${f(x)} ${f(y)} l6 -4 l5 5 l-3 6 l-7 -1z`, lv === 0 ? '#5c5144' : '#bdb293'); }
  }
  return s;
}

const FLOOR = ['#c9a46a', '#8a6f55', '#b8a58a', '#d2b088', '#b98b5b', '#a87445'];
function floorDraw(w, y, fh, lv, r, kind = 'room') {
  let s = '';
  if (kind === 'wet' && lv >= 1 && lv <= 2) {
    s += R(0, y, w, fh, '#cfc8b5');
    for (let x = 0; x < w; x += 8) for (let yy = y; yy < y + fh; yy += 4) if (((x / 8) + (yy - y) / 4) % 2 < 1) s += R(x, yy, 8, 4, lv === 1 ? '#b6ab8f' : '#bdb5a1');
    return s;
  }
  if (kind === 'wet' && lv >= 4) {
    s += R(0, y, w, fh, lv === 5 ? '#e9e6e0' : '#d8d4cc');
    for (let x = 0; x < w; x += 12) s += L(x, y, x, y + fh, '#bfbab0', 0.6);
    // Marble veins: two or three short ones per tile, each running 6 to 14 units sideways (long diagonals read as cracks).
    if (lv === 5) for (let x = 0; x < w; x += 12) for (let i = 2 + (r() < 0.5 ? 1 : 0); i > 0; i--) {
      const x0 = x + r() * 12, y0 = y + 1 + r() * (fh - 2), dx = (6 + r() * 8) * (r() < 0.5 ? -1 : 1);
      s += L(x0, y0, x0 + dx, Math.max(y + 1, Math.min(y + fh - 1, y0 + (r() - 0.5) * fh * 0.4)), '#cbc6bc', 0.45);
    }
    return s;
  }
  s += R(0, y, w, fh, FLOOR[lv]);
  if (lv === 0) { for (let x = 0; x < w; x += 28) s += L(x, y, x, y + fh, '#a8874f', 0.8); s += E(w * 0.6, y + fh / 2, 9, fh * 0.3, '#5c4630', 'opacity=".7"'); }
  if (lv === 1) for (let i = 0; i < 3; i++) s += E(r() * w, y + fh * 0.5, 7, fh * 0.25, '#6d5641', 'opacity=".6"');
  if (lv === 2) for (let x = 0; x < w; x += 5) s += L(x, y, x + 2, y + fh, '#a8957a', 0.4);
  if (lv === 3) for (let x = 0; x < w; x += 18) s += L(x, y, x + 3, y + fh, '#b8956c', 0.7);
  if (lv === 4) for (let x = 0; x < w; x += 24) s += L(x, y, x + 4, y + fh, '#9a7048', 0.8);
  // Herringbone, in courses about 12 units deep (one course on a cutaway's floor, three on the Floors sheet's).
  if (lv === 5) {
    const rows = Math.max(1, Math.round(fh / 12)), rh = fh / rows;
    for (let k = 0; k < rows; k++) {
      const yb = y + (k + 1) * rh;
      for (let x = -10; x < w; x += 8) s += PATH(`M${x} ${f(yb)} l4 ${f(-rh / 2)} l-4 ${f(-rh / 2)} M${x + 4} ${f(yb - rh / 2)} l4 ${f(rh / 2)}`, 'none', 'stroke="#8a5c35" stroke-width=".7"');
    }
  }
  return s;
}

function baseboard(w, y, lv) { return R(0, y - 3, w, 3, lv >= 3 ? '#f6f4ef' : '#7a5c42'); }

function winDraw(x, y, w, hgt, lv) {
  let s = R(x - 2, y - 2, w + 4, hgt + 4, lv >= 5 ? '#2b2b2b' : '#f3f1ec', ST(0.7));
  s += R(x, y, w, hgt, lv <= 0 ? '#c8a96a' : '#bfd8e2');
  if (lv > 0) s += L(x + w / 2, y, x + w / 2, y + hgt, lv >= 5 ? '#2b2b2b' : '#f3f1ec', 1.2) + P([[x + w * 0.2, y + hgt], [x + w * 0.5, y], [x + w * 0.65, y], [x + w * 0.35, y + hgt]], '#fff', 'opacity=".35"');
  return s;
}

function kitchen(w, hgt, lv, paint, r) {
  const fh = hgt * 0.13, fy = hgt - fh, cy = hgt * 0.6;
  let s = wallDraw(w, hgt, paint, r, 'kitchen') + floorDraw(w, fy, fh, lv, r, 'wet') + baseboard(w, fy, paint);
  const cab = ['#6b4a35', '#5a3d2b', '#b88a4f', '#e9e6df', '#f3f1ec', '#253b55'][lv];
  const counter = ['#b9a27a', '#c2a679', '#d9cba8', '#c79a5e', '#f6f5f1', '#ecebe7'][lv];
  const appl = ['#cfcac0', '#c9a227', '#e8dcc2', '#f4f4f2', '#bfc4c7', '#c7ccd0'][lv];
  const wx = w * 0.42, ww = w * 0.2;
  s += winDraw(wx, hgt * 0.17, ww, hgt * 0.24, lv);
  if (lv >= 4) { for (let y = cy - hgt * 0.17; y < cy; y += 4) s += L(w * 0.18, y, w * 0.98, y, '#d9d6cf', 0.5); s += R(w * 0.18, cy - hgt * 0.17, w * 0.8, hgt * 0.17, lv === 5 ? '#e7e2d8' : '#f7f6f2', 'opacity=".55"'); }
  // Fridge
  const fx = w * 0.03, fw = w * 0.14;
  if (lv === 0) s += R(fx, hgt * 0.22, fw, fy - hgt * 0.22, 'none', 'stroke="#8f8676" stroke-dasharray="3 2" stroke-width="1"');
  else { s += R(fx, hgt * 0.22, fw, fy - hgt * 0.22, appl, ST(0.9)); s += L(fx, hgt * 0.42, fx + fw, hgt * 0.42, shade(appl, -0.2), 0.8) + R(fx + fw - 4, hgt * 0.3, 1.5, 8, '#555') + R(fx + fw - 4, hgt * 0.47, 1.5, 12, '#555'); }
  // Uppers
  const upper = (x, ww2) => {
    if (lv === 0) return L(x, hgt * 0.2, x + ww2, hgt * 0.2, '#8f8676', 1, 'stroke-dasharray="3 2"');
    if (lv === 5) return R(x, hgt * 0.16, ww2, hgt * 0.22, '#f3f1ec', ST(0.8)) + L(x + ww2 / 2, hgt * 0.16, x + ww2 / 2, hgt * 0.38, INK, 0.5);
    let u = R(x, hgt * 0.16, ww2, hgt * 0.22, lv === 1 ? cab : lv === 4 ? '#f3f1ec' : cab, ST(0.8));
    for (let i = 0; i < 2; i++) u += R(x + 2 + i * ww2 / 2, hgt * 0.18, ww2 / 2 - 4, hgt * 0.18, 'none', `stroke="${shade(cab, -0.25)}" stroke-width=".6"`);
    return u;
  };
  s += upper(w * 0.2, w * 0.2) + upper(w * 0.65, w * 0.32);
  if (lv === 5) { s += P([[w * 0.72, hgt * 0.4], [w * 0.92, hgt * 0.4], [w * 0.87, hgt * 0.24], [w * 0.77, hgt * 0.24]], '#e7e4de', ST(0.8)) + R(w * 0.79, 0, w * 0.06, hgt * 0.24, '#e7e4de', ST(0.8)); }
  // Base run and counter
  s += R(w * 0.18, cy, w * 0.8, fy - cy, lv === 0 ? '#7e6a52' : cab, ST(0.9));
  for (let x = w * 0.18; x < w * 0.97; x += w * 0.1) {
    const missing = (lv === 0) || (lv === 1 && Math.abs(x - w * 0.38) < 2);
    s += R(x + 2, cy + 5, w * 0.1 - 4, fy - cy - 8, missing ? '#2f2720' : 'none', `stroke="${shade(cab, -0.3)}" stroke-width=".7"`);
    if (!missing && lv >= 1) s += lv >= 4 ? R(x + w * 0.05 - 3, cy + 7, 6, 1.4, lv === 5 ? '#c8a24a' : '#333') : C(x + w * 0.05, cy + 9, 1, lv === 1 ? '#c9a227' : '#555');
  }
  if (lv === 0) s += PATH(`M${w * 0.18} ${cy} l${w * 0.2} 0 l4 4 l6 -3 l${w * 0.15} 0 l0 4 l-${w * 0.39} 0z`, counter, ST(0.8));
  else s += R(w * 0.17, cy - 3, w * 0.82, 4, counter, ST(0.8));
  if (lv === 4 || lv === 5) s += L(w * 0.2, cy - 2, w * 0.35, cy - 1, '#c9c6c0', 0.5);
  // Sink under the window, range at the right
  if (lv > 0) s += R(wx + ww * 0.25, cy - 5, ww * 0.5, 2, lv >= 4 ? '#9aa0a4' : '#c2c2bd') + PATH(`M${wx + ww / 2} ${cy - 5} l0 -7 l4 0`, 'none', `stroke="${lv >= 4 ? (lv === 5 ? '#c8a24a' : '#2b2b2b') : '#999'}" stroke-width="1.4"`);
  const rx = w * 0.76, rw = w * 0.15;
  if (lv > 0) { s += R(rx, cy - 1, rw, fy - cy + 1, appl, ST(0.9)); s += R(rx + 2, cy + 6, rw - 4, (fy - cy) * 0.6, shade(appl, -0.3), ST(0.5)); s += L(rx + 2, cy + 1, rx + rw - 2, cy + 1, '#444', 1); }
  if (lv === 5) {
    s += R(w * 0.28, fy - hgt * 0.24, w * 0.34, hgt * 0.24, '#253b55', ST(0.9)) + R(w * 0.27, fy - hgt * 0.26, w * 0.36, 4, '#ecebe7', ST(0.7));
    for (const x of [w * 0.34, w * 0.56]) s += L(x, 0, x, hgt * 0.32, '#2b2b2b', 0.7) + PATH(`M${x - 5} ${hgt * 0.32} l10 0 l-2 -5 l-6 0z`, '#c8a24a', ST(0.5));
  }
  // Light
  if (lv === 2) s += R(w * 0.4, 1, w * 0.24, 5, '#f4f0e0', ST(0.6));
  else if (lv === 1 || lv === 0) s += L(w * 0.5, 0, w * 0.5, 10, '#333', 0.7) + C(w * 0.5, 12, 2.5, lv ? '#fff3b0' : '#999');
  else if (lv >= 3 && lv < 5) s += L(w * 0.52, 0, w * 0.52, hgt * 0.1, '#2b2b2b', 0.7) + PATH(`M${w * 0.52 - 5} ${hgt * 0.1 + 6} l10 0 l-3 -6 l-4 0z`, lv === 4 ? '#2b2b2b' : '#f3f1ec', ST(0.5));
  if (lv === 0) s += E(w * 0.8, hgt * 0.32, 14, 10, '#a8925f', 'opacity=".5"');
  return s;
}

function bath(w, hgt, lv, paint, r) {
  const fh = hgt * 0.13, fy = hgt - fh;
  let s = wallDraw(w, hgt, paint, r, 'bath') + floorDraw(w, fy, fh, lv, r, 'wet');
  if (lv === 1) { s += R(0, hgt * 0.45, w, fy - hgt * 0.45, '#e7a9b0'); for (let x = 0; x < w; x += 6) s += L(x, hgt * 0.45, x, fy, '#d48e97', 0.4); for (let y = hgt * 0.45; y < fy; y += 6) s += L(0, y, w, y, '#d48e97', 0.4); s += R(0, hgt * 0.45 - 2, w, 3, '#2b2b2b'); }
  if (lv >= 4) { const x0 = 0, x1 = w * 0.42; s += R(x0, hgt * 0.08, x1, fy - hgt * 0.08, '#f4f3ef'); for (let y = hgt * 0.08; y < fy; y += 4) s += L(x0, y, x1, y, '#dcd9d2', 0.4); }
  // Tub or shower on the left
  if (lv === 5) {
    s += PATH(`M${w * 0.06} ${fy - hgt * 0.2} q0 ${hgt * 0.2} ${w * 0.17} ${hgt * 0.2} q${w * 0.17} 0 ${w * 0.17} ${-hgt * 0.2}z`, '#ffffff', ST(0.9));
    // The floor-mounted spout, clear of the toilet tank in a narrow bath.
    s += PATH(`M${f(Math.min(w * 0.42, w * 0.47 - 9))} ${f(fy)} l0 ${f(-hgt * 0.3)} q0 -5 -5 -5`, 'none', 'stroke="#c8a24a" stroke-width="1.6"');
  } else if (lv === 4) {
    s += R(w * 0.41, hgt * 0.1, 2, fy - hgt * 0.1, '#2b2b2b') + R(w * 0.02, hgt * 0.1, w * 0.39, fy - hgt * 0.1, '#dfeef3', 'opacity=".35"');
    s += PATH(`M${w * 0.2} ${hgt * 0.18} l0 -6 l6 0`, 'none', 'stroke="#2b2b2b" stroke-width="1.4"') + R(w * 0.18, hgt * 0.18, 8, 2, '#2b2b2b');
  } else if (lv > 0) {
    const tub = ['#ffffff', '#e7a9b0', '#e8dcc2', '#ffffff'][lv];
    s += R(w * 0.02, fy - hgt * 0.22, w * 0.4, hgt * 0.22, tub, ST(0.9));
    if (lv === 2 || lv === 3) { s += L(w * 0.02, hgt * 0.12, w * 0.42, hgt * 0.12, '#888', 1); s += PATH(`M${w * 0.04} ${hgt * 0.12} q${w * 0.06} ${hgt * 0.3} 0 ${fy - hgt * 0.36}`, lv === 3 ? '#e8eef0' : '#cdbf9a', 'opacity=".85"'); }
    if (lv === 1) s += E(w * 0.22, fy - hgt * 0.12, w * 0.1, 3, '#b58a5b', 'opacity=".5"');
  } else {
    s += R(w * 0.02, fy - hgt * 0.22, w * 0.4, hgt * 0.22, '#d8d1c1', ST(0.9)) + PATH(`M${w * 0.1} ${fy - hgt * 0.22} l5 8 l-3 6`, 'none', 'stroke="#555" stroke-width=".8"');
  }
  // Vanity and mirror on the right
  const vx = w * 0.56, vw = w * (lv === 5 ? 0.42 : 0.3), vy = hgt * 0.6;
  const vcol = ['#8d7a5f', '#ffffff', '#b88a4f', '#f3f1ec', '#9b7653', '#f3f1ec'][lv];
  if (lv === 1) s += R(vx + vw * 0.3, vy, vw * 0.4, fy - vy, '#fff', ST(0.8)) + R(vx, vy - 4, vw, 6, '#fff', ST(0.8));
  else if (lv === 4) s += R(vx, vy, vw, (fy - vy) * 0.7, vcol, ST(0.8)) + R(vx, vy - 3, vw, 4, '#f4f3ef', ST(0.7));
  else s += R(vx, vy, vw, fy - vy, vcol, ST(0.8)) + R(vx - 1, vy - 3, vw + 2, 4, lv === 5 ? '#ecebe7' : '#e8e0cf', ST(0.7));
  const mirrors = lv === 5 ? [vx + vw * 0.25, vx + vw * 0.75] : [vx + vw / 2];
  for (const mx of mirrors) {
    if (lv === 0) s += R(mx - 9, hgt * 0.22, 18, 22, '#9fb2b8', ST(0.7)) + PATH(`M${mx - 7} ${hgt * 0.24} l6 8 l-3 9 M${mx} ${hgt * 0.32} l6 -5`, 'none', 'stroke="#fff" stroke-width=".8"');
    else if (lv >= 4) { const rx = Math.min(9, vw * 0.22); s += E(mx, hgt * 0.33, rx, rx * 11 / 9, '#cfe0e6', `stroke="${lv === 5 ? '#c8a24a' : '#2b2b2b'}" stroke-width="1.4"`); }
    else s += R(mx - 10, hgt * 0.22, 20, 22, lv === 1 ? '#b9c7cc' : '#cfe0e6', ST(0.7));
    if (lv >= 1 && lv <= 4) s += PATH(`M${mx} ${vy - 3} l0 -5 l3 0`, 'none', `stroke="${lv === 4 ? '#2b2b2b' : '#999'}" stroke-width="1.2"`);
    if (lv === 5) s += PATH(`M${mx} ${vy - 3} l0 -5 l3 0`, 'none', 'stroke="#c8a24a" stroke-width="1.2"');
  }
  if (lv === 2) for (let i = 0; i < 4; i++) s += C(vx + vw * 0.2 + i * vw * 0.2, hgt * 0.18, 2, '#fff8d0', ST(0.4));
  // Rust down the medicine cabinet's hinge side.
  if (lv === 1) { const mx = vx + vw / 2; s += R(mx + 8, hgt * 0.22 + 2, 2.5, 6, '#a0522d', 'opacity=".7"') + L(mx + 9.2, hgt * 0.22 + 8, mx + 9.2, hgt * 0.22 + 12, '#a0522d', 0.8, 'opacity=".5"'); }
  // Toilet between them
  const tx = w * 0.47;
  if (lv === 0) s += E(tx, fy - 1, 5, 1.6, '#3a3530');
  else s += R(tx - 4, fy - hgt * 0.22, 8, hgt * 0.08, '#fdfdfb', ST(0.7)) + PATH(`M${tx - 6} ${fy - hgt * 0.12} l12 0 l-2 ${hgt * 0.12} l-8 0z`, '#fdfdfb', ST(0.7));
  if (lv === 0) for (let i = 0; i < 7; i++) s += E(w * 0.05 + r() * w * 0.12, hgt * 0.1 + r() * hgt * 0.2, 2 + r() * 3, 1.5 + r() * 2, '#2f3a2c', 'opacity=".6"');
  if (lv === 5) s += C(w * 0.5, 6, 4, '#c8a24a', 'opacity=".9"') + L(w * 0.5, 0, w * 0.5, 3, '#c8a24a', 0.8);
  return s;
}

function sofa(x, y, w, kind) {
  if (kind === 'old') return R(x, y - 16, w, 16, '#8b6b4a', ST(0.8)) + R(x - 3, y - 22, w + 6, 8, '#7a5c3e', ST(0.8)) + R(x - 4, y - 14, 6, 14, '#7a5c3e', ST(0.6)) + R(x + w - 2, y - 14, 6, 14, '#7a5c3e', ST(0.6)) + L(x + w / 3, y - 16, x + w / 3, y, '#6a4f36', 0.8) + L(x + 2 * w / 3, y - 16, x + 2 * w / 3, y, '#6a4f36', 0.8);
  return R(x - 6, y + 1, w + 12, 3, '#d9c9a8', 'rx="1"') + R(x, y - 13, w, 11, '#8fa3a8', ST(0.8)) + R(x, y - 22, w, 10, '#9eb1b5', ST(0.8)) + R(x + 3, y - 2, 2, 3, '#2b2b2b') + R(x + w - 5, y - 2, 2, 3, '#2b2b2b') + R(x + w * 0.15, y - 20, 9, 7, '#e3b25a', 'rx="2"');
}

// floor: how much of the room's height the floor takes (more on the Floors sheet, where the floor is the subject).
function living(w, hgt, floors, paint, r, furnish, floor = 0.13) {
  const fh = hgt * floor, fy = hgt - fh;
  let s = wallDraw(w, hgt, paint, r, 'living') + floorDraw(w, fy, fh, floors, r) + baseboard(w, fy, paint);
  s += winDraw(w * 0.55, hgt * 0.2, w * 0.3, hgt * 0.32, paint);
  if (furnish === 'old') { s += sofa(w * 0.12, fy, w * 0.36, 'old'); s += R(w * 0.66, fy - 12, 14, 12, '#c2a77d', ST(0.6)) + R(w * 0.7, fy - 22, 12, 10, '#b89a6c', ST(0.6)); }
  if (furnish === 'staged') {
    s += R(w * 0.1, fy - 1, w * 0.6, 2, '#c9b89a');
    s += sofa(w * 0.14, fy, w * 0.4, 'new');
    s += R(w * 0.18, hgt * 0.2, w * 0.2, hgt * 0.18, '#f2ede2', ST(0.7)) + PATH(`M${w * 0.19} ${hgt * 0.36} l${w * 0.06} ${-hgt * 0.08} l${w * 0.05} ${hgt * 0.05} l${w * 0.07} ${-hgt * 0.1} l0 ${hgt * 0.13}z`, '#7aa2a6');
    s += R(w * 0.8, fy - 10, 8, 10, '#c9b08a', ST(0.6)) + E(w * 0.8 + 4, fy - 16, 9, 9, '#5e8f57');
  }
  return s;
}

// An inside door and its casing, by the paint and trim level: none at 0 (a hole where it hung), a scuffed slab with a
// broken casing at 1, a flat builder door in brown casing at 2, painted with white casing at 3, a two-panel door in
// wider casing at 4, and at 5 a head cap and plinth blocks on the casing as well.
function innerDoor(x, y, dw, dh, lv, cw) {
  const trim = lv >= 3 ? '#f6f4ef' : lv === 2 ? '#7a5c42' : '#bfae8c';
  let s = '';
  if (lv >= 1) s += R(x - cw, y - cw, cw, dh + cw, trim, ST(0.4)) + R(x - cw, y - cw, dw + cw * 2, cw, trim, ST(0.4));
  if (lv >= 2) s += R(x + dw, y - cw, cw, dh + cw, trim, ST(0.4));
  else if (lv === 1) s += R(x + dw, y + dh * 0.45, cw, dh * 0.55, trim, ST(0.4)) + `<rect x="${f(x + dw)}" y="${f(y + dh * 0.02)}" width="${f(cw)}" height="${f(dh * 0.36)}" fill="${trim}" ${ST(0.4)} transform="rotate(9 ${f(x + dw + cw)} ${f(y + dh * 0.38)})"/>`;
  if (lv === 0) return s + R(x, y, dw, dh, '#4a4036', ST(0.5)) + R(x + 1, y + dh * 0.3, 1.2, 3, '#8a7a5c') + R(x + 1, y + dh * 0.7, 1.2, 3, '#8a7a5c');
  const door = ['', '#d8ceb6', '#c49a6c', '#f3f1ec', '#f3f1ec', '#f3f1ec'][lv];
  s += R(x, y, dw, dh, door, ST(0.5));
  if (lv === 2) for (let i = 1; i < 4; i++) s += L(x + dw * i / 4, y + 1, x + dw * i / 4, y + dh - 1, '#b58a5e', 0.4);
  if (lv >= 4) for (const [py, ph] of [[0.08, 0.38], [0.52, 0.4]]) s += R(x + dw * 0.18, y + dh * py, dw * 0.64, dh * ph, 'none', `stroke="#d6d1c6" stroke-width=".9"`) + L(x + dw * 0.18, y + dh * (py + ph), x + dw * 0.82, y + dh * (py + ph), '#e9e5dc', 0.6);
  if (lv === 1) s += E(x + dw * 0.35, y + dh * 0.8, dw * 0.18, 1.6, '#8f8574', 'opacity=".5"') + E(x + dw * 0.6, y + dh * 0.66, dw * 0.12, 1.2, '#8f8574', 'opacity=".45"') + E(x + dw * 0.4, y + dh * 0.9, dw * 0.22, 1.4, '#8f8574', 'opacity=".4"');
  s += C(x + dw - Math.max(2, dw * 0.14), y + dh * 0.53, Math.max(0.9, dw * 0.05), lv >= 5 ? '#c8a24a' : lv === 4 ? '#2b2b2b' : lv <= 2 ? '#c9a227' : '#999');
  if (lv === 5) s += R(x - cw - 1.5, y - cw - 3, dw + cw * 2 + 3, 3, trim, ST(0.4)) + R(x - cw - 0.5, y + dh - 6, cw + 1, 6, trim, ST(0.4)) + R(x + dw - 0.5, y + dh - 6, cw + 1, 6, trim, ST(0.4));
  return s;
}
// An outlet low on the wall: a cracked beige plate at 2 and below, white at 3 and up.
function outletPlate(x, y, lv) {
  const plate = lv >= 3 ? '#fbfaf6' : '#e3d6b8';
  let s = R(x - 1.8, y - 2.8, 3.6, 5.6, plate, ST(0.35) + ' rx=".5"') + R(x - 0.9, y - 1.8, 1.8, 1.4, '#6b6458') + R(x - 0.9, y + 0.4, 1.8, 1.4, '#6b6458');
  if (lv <= 2) s += L(x - 1.6, y - 2.4, x + 1.4, y + 2.6, '#8c7f66', 0.4);
  return s;
}

function bedroom(w, hgt, floors, paint, r, furnish) {
  const fh = hgt * 0.13, fy = hgt - fh;
  let s = wallDraw(w, hgt, paint, r, 'bedroom') + floorDraw(w, fy, fh, floors, r) + baseboard(w, fy, paint);
  s += winDraw(w * 0.06, hgt * 0.2, w * 0.22, hgt * 0.3, paint);
  // The door at the right; an outlet under the window, left of where the nightstand stands. Both show the trim level.
  const dh = fy * 0.78, dw = Math.min(w * 0.12, dh * 0.42), cw = paint >= 4 ? 3.5 : 2, dx = w * 0.97 - cw - dw;
  s += innerDoor(dx, fy - dh, dw, dh, paint, cw);
  s += outletPlate(w * 0.4 - 18, fy - 9, paint);
  // The bed, between the nightstand and the door (shorter in a narrow room, so it clears the casing).
  const bx = w * 0.4, bw = Math.min(w * 0.4, dx - cw - 2 - bx);
  if (furnish === 'old') s += R(bx, fy - 14, bw, 10, '#d9d2c0', ST(0.7)) + R(bx, fy - 4, 3, 4, '#555') + R(bx + bw - 3, fy - 4, 3, 4, '#555') + PATH(`M${f(bx)} ${f(fy - 14)} q${f(bw / 2)} 6 ${f(bw)} 0`, '#c4b8a0');
  if (furnish === 'staged') {
    s += R(bx, fy - 30, 4, 30, '#8a6d4f') + R(bx, fy - 30, w * 0.04, 22, '#8a6d4f', ST(0.6));
    s += R(bx, fy - 14, bw, 12, '#f4f1ea', ST(0.7)) + R(bx + bw * 0.55, fy - 14, bw * 0.45, 12, '#c9a46a', ST(0.5)) + R(bx + w * 0.03, fy - 20, Math.min(w * 0.1, bw * 0.3), 6, '#ffffff', ST(0.5) + ' rx="2"');
    s += R(bx - 12, fy - 12, 10, 12, '#b48d63', ST(0.5)) + PATH(`M${f(bx - 13)} ${f(fy - 20)} l12 0 l-3 -7 l-6 0z`, '#efe3c6', ST(0.5));
  }
  return s;
}

const BLOCK = ['#a9a397', '#b1ab9f', '#b8b2a6', '#c4bfb4', '#bfc3c4', '#c9ccce'];
// Where each system sits across the basement, as fractions of its width. The cutaway's tap areas are these slices, and
// everything basement() draws for a system stays inside its own, so a tap lands on what's drawn under the finger.
export const BASEMENT_SLICES = { hvac: [0, 0.24], plumbing: [0.24, 0.44], electric: [0.44, 0.62], foundation: [0.62, 1] };
// mark: wrap each system's pieces in <g data-in="area"> (for the test that keeps them in their slices).
function basement(w, hgt, lv, r, mark = false) {
  const found = lv.foundation, hv = lv.hvac, el = lv.electric, pl = lv.plumbing;
  const part = (area, svg) => (mark && svg ? `<g data-in="${area}">${svg}</g>` : svg);
  let s = R(0, 0, w, hgt, BLOCK[found]);
  for (let y = 0; y < hgt; y += 9) for (let x = (y / 9) % 2 ? 0 : 9; x < w; x += 18) s += R(x, y, 18, 9, 'none', `stroke="${shade(BLOCK[found], -0.12)}" stroke-width=".5"`);
  const fy = hgt * 0.86;
  s += R(0, fy, w, hgt - fy, found >= 5 ? '#8e9aa3' : '#a39e94');
  if (found >= 5) s += R(0, fy, w, 2, '#b6c1c8') + E(w * 0.3, fy + 4, w * 0.15, 1.2, '#c9d3d9', 'opacity=".7"');
  // Damp and efflorescence show on every wall; the crack, the standing water and the bowing wall are the foundation's.
  if (found <= 2) for (let i = 0; i < 4; i++) s += E(r() * w, hgt * (0.2 + r() * 0.5), 8, 14, '#8c8574', 'opacity=".25"');
  if (found <= 1) {
    s += part('foundation', PATH(`M${f(w * 0.68)} 4 l6 9 l-4 6 l8 10 l-3 8 l7 12`, 'none', 'stroke="#3b342c" stroke-width="1.6"'));
    // Efflorescence: short white drips down the block.
    for (let i = 0; i < 7; i++) { const x = w * 0.05 + r() * w * 0.9, y0 = hgt * (0.42 + r() * 0.2); s += L(x, y0, x + (r() - 0.5) * 3, y0 + 6 + r() * 10, '#efede4', 1.8, 'opacity=".55" stroke-linecap="round"'); }
  }
  if (found === 0) s += part('foundation', E(w * 0.8, fy + 4, w * 0.15, 3, '#6d9fc4', 'opacity=".8"') + PATH(`M${f(w * 0.85)} 0 q-12 ${f(hgt * 0.45)} 0 ${f(fy)}`, 'none', 'stroke="#3b342c" stroke-width="1.2" stroke-dasharray="4 2"'));
  if (found >= 4) s += part('foundation', R(w * 0.92, fy - 6, 14, 8, '#7a838a', ST(0.6)) + R(w * 0.92 + 4, fy - 20, 3, 14, '#e8e8e4', ST(0.4)));
  // Sealed: the cracks caulked in grey at 3. Braced: steel braces against the wall from 4 (one behind the stairs).
  if (found === 3) s += part('foundation', [[w * 0.68, 4, 'l6 9 l-4 6 l8 10 l-3 8 l7 12'], [w * 0.94, 10, 'l3 8 l-2 6 l3 7']].map(([x, y, d]) => PATH(`M${f(x)} ${y} ${d}`, 'none', 'stroke="#8f8a80" stroke-width="2.4" stroke-linejoin="round"') + PATH(`M${f(x)} ${y} ${d}`, 'none', 'stroke="#c9c4b8" stroke-width=".8"')).join(''));
  if (found >= 4) s += part('foundation', [w * 0.655, w * 0.78].map(x => R(x - 1.8, 6, 3.6, fy - 6, '#5f676e', ST(0.4)) + L(x, 7, x, fy - 1, '#7d868d', 0.8) + R(x - 3.5, 6, 7, 2, '#4f565c') + R(x - 3.5, fy - 2, 7, 2, '#4f565c')).join(''));
  // Joists along the top and the supply pipes under them
  s += R(0, 0, w, 6, '#9b7b55');
  for (let x = 4; x < w; x += 14) s += R(x, 0, 5, 9, '#8a6b48');
  const pipeA = pl >= 4 ? '#d24a3f' : pl === 3 ? '#c27c4a' : '#8d8478', pipeB = pl >= 4 ? '#3f7fd2' : pipeA;
  s += L(0, 13, w * 0.55, 13, pipeA, 2.4) + L(0, 17, w * 0.55, 17, pipeB, 2.4);
  if (pl <= 1) s += part('plumbing', [0, 1, 2, 3, 4].map(i => C(w * (0.26 + i * 0.04), 15, 1.6, '#a0522d')).join(''));
  // Heating and cooling: the furnace (an octopus at 1; an air handler at 5), the AC coil on top and its copper line set
  // out through the joists where there's central air, and the thermostat on the wall beside it.
  const hx = w * 0.06, hw = w * 0.15, top = fy - hgt * 0.5, ch = hgt * 0.1;
  let hvac = '';
  const lineSet = (y, fresh) => L(hx, y, hx - 3, y, fresh ? '#222' : '#4a4743', 2.2) + L(hx - 3, y, hx - 3, 6, fresh ? '#222' : '#4a4743', 2.2)
    + L(hx, y + 3, hx - 6, y + 3, fresh ? '#c9824a' : '#8a6a4a', 1.2) + L(hx - 6, y + 3, hx - 6, 6, fresh ? '#c9824a' : '#8a6a4a', 1.2);
  if (hv === 1) {
    hvac += E(hx + hw / 2, fy - hgt * 0.25, hw * 0.6, hgt * 0.26, '#8e8a80', ST(1));
    for (const a of [-1, -0.4, 0.4, 1]) hvac += L(hx + hw / 2, fy - hgt * 0.45, hx + hw / 2 + a * hw * 0.62, 8, '#9c978c', 6, 'stroke-linecap="round"');
  } else if (hv === 5) {
    // A heat pump's air handler: a taller, narrower cabinet, no flue, the line set to the outside unit.
    const at = fy - hgt * 0.62;
    hvac += R(hx + hw * 0.08, at, hw * 0.84, hgt * 0.62, '#e9eaec', ST(1)) + R(hx + hw * 0.08, at, hw * 0.84, hgt * 0.16, '#dfe2e5', ST(0.6));
    for (let k = 0; k < 4; k++) hvac += L(hx + hw * 0.22, fy - hgt * (0.12 + k * 0.05), hx + hw * 0.78, fy - hgt * (0.12 + k * 0.05), '#b9bec3', 0.8);
    hvac += R(hx + hw * 0.25, 6, hw * 0.5, at - 6, '#b9b6ae', ST(0.7)) + lineSet(at + hgt * 0.06, true);
  } else {
    const col = ['#8a6a4a', '#8e8a80', '#d9cfb8', '#d9cfb8', '#f2f1ee'][hv];
    const coil = hv >= 2;
    hvac += R(hx, top, hw, hgt * 0.5, col, ST(1)) + R(hx + hw * 0.15, fy - hgt * 0.42, hw * 0.7, hgt * 0.12, shade(col, -0.15), ST(0.5));
    hvac += R(hx + hw * 0.25, 6, hw * 0.5, top - (coil ? ch : 0) - 6, '#b9b6ae', ST(0.7));
    if (coil) {
      // The AC's A-coil box: rust-streaked on the old system, clean once serviced or new.
      hvac += R(hx + hw * 0.04, top - ch, hw * 0.92, ch, ['', '', '#c4bca9', '#d6d0c2', '#eeede9'][hv], ST(0.8));
      if (hv === 2) for (const k of [0.2, 0.45, 0.7]) hvac += L(hx + hw * k, top - ch + 1, hx + hw * k + 1, top - 1, '#9a5a32', 1, 'opacity=".6"');
      hvac += lineSet(top - ch / 2 - 1.5, hv >= 4);
      // The filter slot between them: grey at 2, a fresh white filter from 3.
      hvac += R(hx - 1, top - 1.2, hw + 2, 2.4, hv >= 3 ? '#fbfaf4' : '#9b958a', ST(0.4));
    }
    if (hv === 4) hvac += L(hx + hw * 0.85, top, hx + hw * 0.85, 4, '#ffffff', 3) + L(hx + hw * 0.85, top, hx + hw * 0.85, 4, '#c9c6be', 0.5);
    if (hv === 0) hvac += L(hx + 3, fy - hgt * 0.46, hx + hw - 3, fy - 4, '#c0392b', 2) + L(hx + hw - 3, fy - hgt * 0.46, hx + 3, fy - 4, '#c0392b', 2) + R(hx + hw * 0.3, fy - hgt * 0.3, hw * 0.4, 7, '#c0392b');
    // The service tag from the last visit, big enough to read as one.
    if (hv === 3) hvac += R(hx + hw * 0.55, top + hgt * 0.2, 9, 12, '#fdfbf4', 'stroke="#2e8b57" stroke-width="1.2" rx="1"') + C(hx + hw * 0.55 + 4.5, top + hgt * 0.2 + 2.2, 0.9, '#2e8b57') + L(hx + hw * 0.55 + 2, top + hgt * 0.2 + 5.5, hx + hw * 0.55 + 7, top + hgt * 0.2 + 5.5, '#2e8b57', 0.8) + L(hx + hw * 0.55 + 2, top + hgt * 0.2 + 8, hx + hw * 0.55 + 6, top + hgt * 0.2 + 8, '#2e8b57', 0.8);
  }
  // The thermostat, on the wall between the furnace and the edge of its slice: a round dial at 2 and below, digital at
  // 3, programmable at 4, smart at 5.
  // Sized to the gap (7 units wide where there's room).
  const tw = Math.min(7, w * 0.03 - 2.4), u = tw / 7, tx = hx + hw + 1.2, ty = hgt * 0.3;
  if (hv <= 2) hvac += C(tx + 3.5 * u, ty + 4.5 * u, 3.5 * u, '#d9cfb8', ST(0.5)) + C(tx + 3.5 * u, ty + 4.5 * u, 2 * u, '#efe9dc') + L(tx + 3.5 * u, ty + 4.5 * u, tx + 4.8 * u, ty + 3 * u, '#a33a2c', 0.6);
  else if (hv === 3) hvac += R(tx, ty, tw, 9 * u, '#f4f2ec', ST(0.5) + ' rx="1"') + R(tx + u, ty + 1.5 * u, 5 * u, 3 * u, '#9fc49a');
  else if (hv === 4) hvac += R(tx, ty, tw, 9.5 * u, '#f4f2ec', ST(0.5) + ' rx="1"') + R(tx + u, ty + 1.2 * u, 5 * u, 3 * u, '#a9d0e6') + [1.8, 3.5, 5.2].map(k => C(tx + k * u, ty + 6.6 * u, 0.7 * u, '#6d675d')).join('');
  else hvac += R(tx, ty, tw, 9 * u, '#2b2b2b', 'rx="3"') + C(tx + 3.5 * u, ty + 4.5 * u, 2.4 * u, '#7fd1b9');
  s += part('hvac', hvac);
  // Water heater; a burst pipe sprays over it
  const wx = w * 0.3, ww = w * 0.1;
  let plumb = '';
  if (pl === 5) plumb += R(wx, hgt * 0.25, ww * 1.1, hgt * 0.24, '#f2f1ee', ST(0.9)) + R(wx + 2, hgt * 0.29, ww * 0.4, 4, '#7fd1b9') + R(wx + ww * 1.15, hgt * 0.3, w * 0.02, hgt * 0.2, '#cfd6da', ST(0.6));
  else {
    const col = ['#8f8269', '#9a8f7a', '#cfc7b6', '#cfc7b6', '#f2f1ee'][pl];
    plumb += R(wx, fy - hgt * 0.46, ww, hgt * 0.46, col, ST(0.9) + ' rx="3"') + L(wx + ww / 2, fy - hgt * 0.46, wx + ww / 2, 17, pipeA, 2);
    if (pl <= 1) plumb += PATH(`M${f(wx + ww)} ${f(fy - hgt * 0.2)} q4 6 2 ${f(hgt * 0.2)}`, 'none', 'stroke="#6d9fc4" stroke-width="1.4"') + E(wx + ww + 3, fy + 3, 6, 2, '#6d9fc4');
    if (pl === 0) { const bx = f(w * 0.36); plumb += PATH(`M${bx} 15 l6 6 M${bx} 15 l8 1 M${bx} 15 l4 8`, 'none', 'stroke="#6d9fc4" stroke-width="1.6"') + E(w * 0.36, fy + 3, w * 0.06, 2.4, '#6d9fc4'); }
    if (pl === 3) plumb += C(wx + ww / 2 - 4, 22, 2.2, '#c0392b') + C(wx + ww / 2 + 4, 22, 2.2, '#2f5d86');
  }
  s += part('plumbing', plumb);
  // Electrical: the panel (fuses to 1, breakers from 2, a white directory card on it from 3, bigger from 4), low on the
  // wall to its left an outlet (two-prong at 1) or from 3 a GFCI with its test buttons, and at 5 recessed cans in the
  // joists and an EV charger, also left of the panel, above the GFCI.
  const ex = w * 0.5, ew = w * (el >= 4 ? 0.09 : 0.07), py = hgt * 0.24, ph = hgt * (el >= 4 ? 0.3 : 0.22);
  const ecol = el <= 1 ? '#7b7569' : '#9aa0a4';
  let elec = R(ex, py, ew, ph, ecol, ST(0.9));
  const rows = Math.min(el >= 4 ? 6 : 4, Math.floor((ph - 3) / 4)), bw = el >= 3 ? ew * 0.55 - 2 : ew - 6;
  if (el <= 1) for (let i = 0; i < 4; i++) elec += C(ex + ew * (i % 2 ? 0.68 : 0.32), hgt * 0.29 + Math.floor(i / 2) * 8, 2.4, '#c9a227', ST(0.4));
  else for (let i = 0; i < rows; i++) elec += R(ex + (el >= 3 ? 2 : 3), py + 2 + i * 4, bw, 2, '#2b2b2b');
  if (el >= 3) {
    const cx0 = ex + ew * 0.6;
    elec += R(cx0, py + 1.5, ew * 0.4 - 1.5, ph - 3, '#fbfaf5', ST(0.3));
    for (let k = 0; k < Math.floor((ph - 6) / 3); k++) elec += L(cx0 + 1, py + 4 + k * 3, ex + ew - 2.5, py + 4 + k * 3, '#a7a399', 0.4);
  }
  if (el === 0) elec += E(ex + ew / 2, hgt * 0.2, 9, 5, '#2b2520', 'opacity=".55"') + PATH(`M${f(ex + 4)} ${f(hgt * 0.46)} q4 12 -4 20 M${f(ex + ew - 4)} ${f(hgt * 0.46)} q6 8 2 16`, 'none', 'stroke="#2b2b2b" stroke-width="1"');
  if (el >= 4) elec += L(ex + ew / 2, py, ex + ew / 2, 6, '#9aa0a4', 3);
  const oy = hgt * 0.62;
  if (el === 1 || el === 2) {
    const ox = ex - 6;
    elec += R(ox - 2, oy - 3, 4, 6, '#e6dcc4', ST(0.4) + ' rx=".6"');
    for (const dy of [-1.6, 1]) elec += R(ox - 1.1, oy + dy, 0.6, 1.3, '#4a443b') + R(ox + 0.5, oy + dy, 0.6, 1.3, '#4a443b') + (el === 2 ? C(ox, oy + dy + 1.9, 0.35, '#4a443b') : '');
  }
  if (el >= 3) {
    const gx = ex - 9;
    elec += R(gx, oy - 4.5, 6, 9, '#fbfaf5', ST(0.4) + ' rx=".6"') + R(gx + 1.5, oy - 0.9, 3, 0.9, '#c0392b') + R(gx + 1.5, oy + 0.4, 3, 0.9, '#2b2b2b');
    for (const dy of [-3.3, 2.2]) elec += R(gx + 1.8, oy + dy, 0.6, 1.2, '#4a443b') + R(gx + 3.6, oy + dy, 0.6, 1.2, '#4a443b');
  }
  if (el === 5) {
    elec += R(ex - 4 - w * 0.04, hgt * 0.34, w * 0.04, hgt * 0.16, '#2b2b2b', 'rx="3"') + C(ex - 4 - w * 0.02, hgt * 0.4, 2.5, '#7fd1b9');
    for (const cx of [w * 0.47, w * 0.595]) elec += P([[cx - 2.5, 8.5], [cx + 2.5, 8.5], [cx + 5, 26], [cx - 5, 26]], '#fff4c2', 'opacity=".35"') + R(cx - 3, 6, 6, 2.5, '#efeee9', ST(0.3));
  }
  s += part('electric', elec);
  // Stairs
  const sx = w * 0.7;
  for (let i = 0; i < 6; i++) s += R(sx + i * w * 0.03, fy - (i + 1) * hgt * 0.12, w * 0.06, 3, '#9b7b55', ST(0.5));
  s += L(sx, fy, sx + w * 0.2, 6, '#7a5f40', 2);
  return s;
}
// The basement on its own with each system's pieces marked, for the test.
export const basementParts = (w, hgt, lv) => basement(w, hgt, lv, rnd(1), true);

function atticDraw(pts, lv, roofColor) {
  // Roof cut in section: the shingles on top, rafters and insulation under them.
  const [[x0, y0], [xa, ya], [x1, y1]] = pts;
  let s = P([[x0 - 6, y0 + 3], [xa, ya - 6], [x1 + 6, y1 + 3], [x1, y1], [xa, ya + 5], [x0, y0]], lv >= 5 ? '#4b5259' : lv <= 1 ? shade(roofColor, 0.12) : roofColor, ST(1));
  s += P([[x0 + 6, y0], [xa, ya + 8], [x1 - 6, y1]], '#e3d4b8');
  for (let i = 1; i < 6; i++) { const t = i / 6; s += L(xa, ya + 8, x0 + 6 + (x1 - x0 - 12) * t, y0, '#c9b28a', 1.2); }
  s += PATH(`M${x0 + 10} ${y0} ` + Array.from({ length: 24 }, (_, i) => `q${(x1 - x0 - 20) / 48} -5 ${(x1 - x0 - 20) / 24} 0`).join(' '), lv <= 1 ? '#c9a3a3' : '#e9b3b3', 'opacity=".9"');
  if (lv === 0) s += P([[xa - 70, ya + 20], [xa - 20, ya + 4], [xa - 12, ya + 10], [xa - 64, ya + 28]], '#2d6fb0', ST(0.8));
  if (lv <= 1) for (let i = 0; i < 3; i++) s += PATH(`M${xa + 30 + i * 30} ${ya + 24 + i * 8} l-3 ${12 + i * 3}`, 'none', 'stroke="#fff7c2" stroke-width="2.4" opacity=".7"');
  if (lv <= 1) s += E(xa + 50, y0 - 3, 10, 2, '#6d9fc4', 'opacity=".6"');
  return s;
}

// The roof's tap area, grown by d along both slopes (its eaves narrow to nothing, and its peak is about 40 px on a
// phone), but no lower than the eaves, where the rooms' own tap areas start.
function padRoof([[x0, y0], [xa, ya], [x1]], d) {
  const len = Math.hypot(xa - x0, ya - y0), rise = y0 - ya;
  return [[x0 - d * len / rise, y0], [xa, ya - d * len / (xa - x0)], [x1 + d * len / rise, y0]];
}

// Where each room sits in the cutaway, by style.
function rooms(h) {
  if (h.stories >= 2) return {
    roof: [[16, 64], [200, 18], [384, 64]], floors: [[24, 66, 176, 68, 'bedroom'], [202, 66, 174, 68, 'bath'], [24, 138, 176, 68, 'living'], [202, 138, 174, 68, 'kitchen']],
    base: [24, 214, 352, 72], ground: 208,
  };
  const apex = h.style === 'cape' ? 22 : h.style === 'bungalow' ? 36 : 50;
  return {
    roof: [[14, 98], [200, apex], [386, 98]], floors: [[22, 100, 98, 104, 'living'], [122, 100, 104, 104, 'kitchen'], [228, 100, 70, 104, 'bath'], [300, 100, 78, 104, 'bedroom']],
    base: [22, 214, 356, 72], ground: 208,
  };
}

const ROOM_AREA = { living: 'floors', kitchen: 'kitchen', bath: 'baths', bedroom: 'paint' };
export const ROOM_LABEL = { living: 'Living room', kitchen: 'Kitchen', bath: 'Bathroom', bedroom: 'Bedroom' };

function roomArt(kind, w, hgt, lv, r, furnish, floor) {
  if (kind === 'kitchen') return kitchen(w, hgt, lv.kitchen, lv.paint, r);
  if (kind === 'bath') return bath(w, hgt, lv.baths, lv.paint, r);
  if (kind === 'living') return living(w, hgt, lv.floors, lv.paint, r, furnish, floor);
  return bedroom(w, hgt, lv.floors, lv.paint, r, furnish);
}

// opts: furnish ('old' | 'empty' | 'staged'), tappable, progress ({ area: 0..1 }), issues ([{ area, name }]), selected.
export function cutaway(h, lv, opts = {}) {
  const lay = rooms(h), r = rnd(h.id * 31 + 7);
  // Tappable, it's a group of buttons (one per area) rather than a picture, so a screen reader reaches them.
  let s = `<svg viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg" class="art" role="${opts.tappable ? 'group' : 'img'}" aria-label="${esc(opts.label || 'Inside the house, with the front wall taken off')}">`;
  s += R(0, 0, 400, 300, '#dfe9ec');
  s += R(0, lay.ground, 400, 92, '#8b6a4a');
  for (let i = 0; i < 70; i++) s += C(r() * 400, lay.ground + 4 + r() * 88, 0.6 + r() * 1.2, '#a5835f');
  s += R(0, lay.ground - 4, 400, 5, GRASS[lv.curb]);
  // The shell
  const [, , , base] = lay.roof;
  void base;
  const [bx, by, bw, bh] = lay.base;
  s += R(bx - 6, lay.floors[0][1] - 2, bw + 12, lay.ground - lay.floors[0][1] + 2, '#f1ece2', ST(1.2));
  s += atticDraw(lay.roof, lv.roof, huesOf(h).roof);
  for (const [x, y, w, hgt, kind] of lay.floors) {
    s += `<svg x="${x}" y="${y}" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" overflow="hidden">${roomArt(kind, w, hgt, lv, r, opts.furnish)}</svg>`;
    s += R(x, y, w, hgt, 'none', ST(1.2));
  }
  s += R(bx - 6, by - 6, bw + 12, bh + 10, '#8f8a80', ST(1.2));
  s += `<svg x="${bx}" y="${by}" width="${bw}" height="${bh}" viewBox="0 0 ${bw} ${bh}" overflow="hidden">${basement(bw, bh, lv, r)}</svg>`;
  s += R(bx, by, bw, bh, 'none', ST(1));
  // Marks for the roof go inside the attic, about 8 units above the eave and in from the slope by as much as a mark
  // needs: atticX(n) for the nth flag from the left, atticX(0, true) for the check mark at the right.
  const [[ex0, eaveY], [eax, eay], [ex1]] = lay.roof, atticY = eaveY - 8;
  const inset = (eaveY - (atticY - 7)) / (eaveY - (eay + 8));
  const atticX = (n, right = false) => (right ? ex1 - 6 - inset * (ex1 - 6 - eax) - 9 : ex0 + 6 + inset * (eax - ex0 - 6) + 9 + (n - 1) * 16);
  // Work in progress, issues, and the places you can tap.
  const regions = [...lay.floors.map(([x, y, w, hgt, kind]) => ({ area: ROOM_AREA[kind], x, y, w, h: hgt, label: ROOM_LABEL[kind] })),
    { area: 'roof', x: 30, y: lay.roof[1][1], w: 340, h: lay.roof[0][1] - lay.roof[1][1], label: 'Roof' },
    ...Object.entries(BASEMENT_SLICES).map(([area, [lo, hi]]) => ({ area, x: bx + bw * lo, y: by, w: bw * (hi - lo), h: bh, label: AREAS[area].name }))];
  if (opts.progress) {
    for (const g of regions) {
      const p = opts.progress[g.area];
      if (p == null) continue;
      if (p < 1) {
        // Hatched while the crew is on it; planned but not started, a dashed outline and an empty bar, so waiting
        // doesn't look like working.
        if (p > 0) {
          const hid = id('hatch');
          s += `<defs><pattern id="${hid}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="8" fill="#f2c230" opacity=".28"/></pattern></defs>`;
          if (g.area !== 'roof') s += R(g.x, g.y, g.w, g.h, `url(#${hid})`);
        } else if (g.area !== 'roof') s += R(g.x + 2, g.y + 2, g.w - 4, g.h - 4, 'none', 'stroke="#f2c230" stroke-width="1.4" stroke-dasharray="4 3" rx="2"');
        const bwid = Math.min(g.w - 10, 60);
        const yy = g.area === 'roof' ? g.y + g.h - 16 : g.y + g.h - 10;
        s += R(g.x + (g.w - bwid) / 2, yy, bwid, 5, '#3d352d', 'rx="2.5" opacity=".8"') + R(g.x + (g.w - bwid) / 2 + 1, yy + 1, Math.max(0, (bwid - 2) * p), 3, '#f2c230', 'rx="1.5"');
      } else {
        const cx = g.area === 'roof' ? atticX(0, true) : g.x + g.w - 10, cy = g.area === 'roof' ? atticY : g.y + 10;
        s += C(cx, cy, 6, '#2e7d4f', 'stroke="#fff" stroke-width="1.2"') + PATH(`M${cx - 3} ${cy} l2 2.4 l4 -4.6`, 'none', 'stroke="#fff" stroke-width="1.6" stroke-linecap="round"');
      }
    }
  }
  if (opts.issues?.length) {
    const seen = {};
    for (const is of opts.issues) {
      const g = regions.find(x => x.area === is.area) || regions[0];
      const n = seen[g.area] = (seen[g.area] || 0) + 1;
      s += g.area === 'roof' ? flag(atticX(n), atticY, is.name) : flag(g.x + 10 + (n - 1) * 16, g.y + 10, is.name);
    }
  }
  if (opts.tappable) {
    for (const g of regions) {
      const sel = opts.selected === g.area ? ' sel' : '';
      s += `<g class="hot${sel}" data-act="area" data-area="${esc(g.area)}" tabindex="0" role="button" aria-label="${esc(g.label)}"><title>${esc(g.label)}</title>`;
      s += g.area === 'roof' ? P(padRoof(lay.roof, 10), 'transparent', 'class="pad"') + P(lay.roof, 'transparent') : R(g.x, g.y, g.w, g.h, 'transparent', 'rx="2"');
      s += '</g>';
    }
  }
  s += '</svg>';
  return seal(s);
}

// One area, up close. Systems show the whole basement with that piece in a spotlight.
// The spotlight on a system's sheet is its tap slice (and 2 units either side, so its border clears what's drawn at the
// slice's edge), so everything drawn for it is lit.
const SPOT = Object.fromEntries(['hvac', 'plumbing', 'electric'].map(a => [a, [BASEMENT_SLICES[a][0] * 400 - 2, 4, (BASEMENT_SLICES[a][1] - BASEMENT_SLICES[a][0]) * 400 + 4, 178]]));
// Where the before/after slider starts on an area's sheet, in percent of the width: through the middle of the
// equipment as basement() draws it (the furnace at 6-21%, the water heater at 30-40%, the panel at 50-59%), so the
// old one shows on the left and the new one on the right. Rooms, the roof and the yard split down the middle.
const SPLIT = { hvac: 14, plumbing: 35, electric: 54 };
export const splitFor = area => SPLIT[area] ?? 50;
// On an area's sheet the detail sits in the before/after slider, whose Now and tier tags cover its top corners: on a
// 320 px phone, the left 75 units of a 400-unit drawing and the right 185 ('Top of the line'), down to about 41 units.
// A flag there goes no higher than TAGS_Y.
const TAGS_Y = 54;
const clearOfTags = (x, y, w) => [x, x < 80 || x > w - 190 ? Math.max(y, TAGS_Y) : y];
export function detail(h, lv, area, opts = {}) {
  const r = rnd(h.id * 31 + 7);
  if (area === 'curb') return exterior(h, lv, { ...opts, tappable: false });
  if (area === 'roof') return exterior(h, lv, { ...opts, tappable: false, viewBox: roofBox(h) });
  const kind = { kitchen: 'kitchen', baths: 'bath', floors: 'living', paint: 'bedroom' }[area];
  if (kind) {
    const w = 360, hgt = 220;
    // A floor problem on the floor; others at the left, below where the slider's tags sit.
    const at = area === 'floors' ? i => [16 + i * 18, hgt - 16] : i => clearOfTags(16 + i * 18, 16, w);
    // The room is drawn at half size and scaled up: its fixtures (a toilet, a mirror, a lamp, the bulbs over a vanity)
    // are sized for the cutaway's rooms, and at the sheet's full width they were doll-sized beside a full-size tub. On
    // the Floors sheet the floor takes the lower third. The flags go over it in the sheet's own units.
    const room = roomArt(kind, w / 2, hgt / 2, lv, r, opts.furnish, area === 'floors' ? 0.34 : undefined);
    return `<svg viewBox="0 0 ${w} ${hgt}" xmlns="http://www.w3.org/2000/svg" class="art" role="img" aria-label="${esc(opts.label || ROOM_LABEL[kind])}"><svg width="${w}" height="${hgt}" viewBox="0 0 ${w / 2} ${hgt / 2}">${room}</svg>${flags(opts.issues, at)}</svg>`;
  }
  const w = 400, hgt = 200;
  // Like a room, the basement is drawn smaller and scaled up (by 1.5), so its fittings (a thermostat, an outlet, a
  // service tag) are big enough to tell one level from the next. Everything else sits at the same fractions.
  const k = 1.5;
  let s = `<svg viewBox="0 0 ${w} ${hgt}" xmlns="http://www.w3.org/2000/svg" class="art" role="img" aria-label="${esc(opts.label || AREAS[area]?.name || area)}"><svg width="${w}" height="${hgt}" viewBox="0 0 ${f(w / k)} ${f(hgt / k)}">${basement(w / k, hgt / k, lv, r)}</svg>`;
  // A system's problem goes on its spotlight, at its top left and down from there, never as high as the slider's tags
  // where they reach. That keeps it on the 'Now' side of the slider, which starts through the middle of the equipment
  // (SPLIT). The foundation's, with the slider down the middle, at the left below the tags.
  let at = i => clearOfTags(16 + i * 18, 16, w);
  if (SPOT[area]) {
    const [x, y, sw, sh] = SPOT[area], m = id('spot');
    s += `<mask id="${m}"><rect width="${w}" height="${hgt}" fill="#fff"/><rect x="${x}" y="${y}" width="${sw}" height="${sh}" rx="8" fill="#000"/></mask>`;
    s += R(0, 0, w, hgt, '#1d1a16', `opacity=".5" mask="url(#${m})"`) + R(x, y, sw, sh, 'none', 'rx="8" stroke="#f2c230" stroke-width="2.5"');
    at = i => { const [fx, fy] = clearOfTags(Math.max(x, 2) + 14, y + 12, w); return [fx, fy + i * 18]; };
  }
  return seal(s + flags(opts.issues, at) + '</svg>');
}
function flags(list, at) {
  return (list || []).map((t, i) => flag(...at(i), typeof t === 'string' ? t : t.name)).join('');
}

export function issueList(d, areaFilter) {
  return Object.entries(d.issues || {}).filter(([, s]) => ['known', 'found', 'patched'].includes(s.state) && s.decided !== false)
    .map(([iid, s]) => ({ iid, area: ISSUES[iid].area, name: ISSUES[iid].name + (s.state === 'patched' ? ' (patched)' : '') }))
    .filter(x => !areaFilter || x.area === areaFilter);
}
