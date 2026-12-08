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

// What the listing names that shows on the outside: a three-car or detached garage, or a carport in place of a garage.
const feat = (h, name) => (h.features || []).some(x => x?.[0] === name);
const ridge = h => h.hood === 'ridgeline';
// The front of the house by its style, and by what the listing says: a ranch's garage is a carport when the listing
// says so, and a Ridgeline ranch has a front gable over its living room; a Ridgeline colonial has a one-story wing on
// its left and a Brookfield one with a three-car garage has it on its right (each moves the house over to make room);
// a bungalow or cape with a detached garage has it set back on the side away from the tree.
function layout(h) {
  let lay;
  switch (h.style) {
    case 'colonial': lay = { body: [115, 92, 170, 106], roof: [[101, 95], [200, 50], [299, 95]], door: [189, 157, 22, 41], wins: [[130, 150, 28, 32], [242, 150, 28, 32], [130, 106, 28, 30], [186, 106, 28, 30], [242, 106, 28, 30]], chimney: [254, 56, 15, 34] }; break;
    case 'bungalow': lay = { body: [95, 120, 210, 78], roof: [[83, 124], [200, 66], [317, 124]], door: [189, 150, 22, 45], wins: [[118, 153, 38, 28], [244, 153, 38, 28], [186, 92, 28, 18]], porch: true, chimney: [262, 76, 14, 30] }; break;
    case 'cape': lay = { body: [105, 136, 190, 62], roof: [[93, 139], [200, 58], [307, 139]], door: [189, 152, 22, 46], wins: [[124, 153, 30, 28], [246, 153, 30, 28]], dormers: [[136, 100], [236, 100]] }; break;
    default: lay = { body: [62, 128, 276, 70], roof: [[48, 131], [200, 88], [352, 131]], door: [152, 152, 22, 46], wins: [[78, 148, 42, 28], [186, 146, 52, 32]], garage: [262, 144, 62, 54] };
  }
  lay.dx = 0;
  if (h.style === 'colonial' && (ridge(h) || feat(h, 'Three-car garage'))) {
    const dx = lay.dx = ridge(h) ? 40 : -50, x = p => [p[0] + dx, ...p.slice(1)];
    Object.assign(lay, { body: x(lay.body), roof: lay.roof.map(x), door: x(lay.door), wins: lay.wins.map(x), chimney: x(lay.chimney) });
    if (ridge(h)) lay.wing = [75, 140, 80, 58];
    else lay.garage3 = [235, 150, 122, 48];
  }
  if (h.style === 'ranch') {
    if (feat(h, 'Carport, no garage')) { lay.carport = lay.garage; delete lay.garage; }
    if (ridge(h)) lay.gable = [62, 150];
  }
  if ((h.style === 'bungalow' || h.style === 'cape') && feat(h, 'Detached garage')) lay.detached = h.colors?.tree % 2 ? [318, 156, 62, 34] : [20, 156, 62, 34];
  return lay;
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
  // A detached garage, set back on its lot: drawn first, smaller and higher than the house, its drive to the sidewalk.
  if (lay.detached) {
    const [gx, gy, gw, gh] = lay.detached;
    s += P([[gx + 10, gy + gh], [gx + gw - 10, gy + gh], [gx + gw - 2, 232], [gx + 2, 232]], '#c9c3b6', ST(0.6));
    s += sidingDraw(gx, gy, gw, gh, c.siding, curb, h.id + 5);
    s += roofDraw([[gx - 5, gy + 2], [gx + gw / 2, gy - 16], [gx + gw + 5, gy + 2]], roof, c.roof, h.id * 7 + 5, false);
    s += R(gx + 10, gy + 8, gw - 20, gh - 8, curb <= 1 ? '#e2dccd' : '#f1ede4', ST(0.8));
    for (let y = gy + 8 + (gh - 8) / 4; y < gy + gh - 1; y += (gh - 8) / 4) s += L(gx + 10, y, gx + gw - 10, y, '#bfb8a8', 0.8);
  }
  // A Ridgeline colonial's wing: one story on its left, under a low roof that runs into the house.
  if (lay.wing) {
    const [wx, wy, ww, wh] = lay.wing;
    s += sidingDraw(wx, wy, ww, wh, c.siding, curb, h.id + 7);
    s += roofDraw([[wx - 6, wy + 3], [wx + 30, wy - 20], [wx + ww + 14, wy - 20], [wx + ww + 14, wy + 3]], roof, c.roof, h.id * 7 + 9);
    s += windowDraw([wx + 12, wy + 16, 56, 30], curb, c.trim, wx, true, c.bold);
  }
  s += sidingDraw(bx, by, bw, bh, c.siding, curb, h.id + 3);
  // A Brookfield colonial's three-car garage, on its right under a lower hipped roof, and its wide drive.
  if (lay.garage3) {
    const [gx, gy, gw, gh] = lay.garage3;
    s += P([[gx + 2, 198], [gx + gw - 2, 198], [gx + gw + 12, 241], [gx - 10, 241]], '#c9c3b6', ST(0.6));
    s += sidingDraw(gx, gy, gw, gh, c.siding, curb, h.id + 11);
    s += roofDraw([[gx - 2, gy + 3], [gx + 18, gy - 18], [gx + gw - 20, gy - 18], [gx + gw + 5, gy + 3]], roof, c.roof, h.id * 7 + 11);
    for (let i = 0; i < 3; i++) {
      const x = gx + 6 + i * 39, y = gy + 14, w = 33, hh = gh - 14;
      s += R(x, y, w, hh, curb <= 1 ? '#e2dccd' : '#f1ede4', ST(0.8));
      for (let yy = y + hh / 4; yy < y + hh - 1; yy += hh / 4) s += L(x, yy, x + w, yy, '#bfb8a8', 0.8);
      if (curb >= 4) s += R(x + 3, y + 3, w - 6, 5, '#a9c6d3', ST(0.4));
    }
  }
  // A carport where a ranch's garage would be: posts under a beam, its back in shade, the side door and the slab.
  if (lay.carport) {
    const [gx, gy, gw, gh] = lay.carport;
    s += R(gx, gy + 6, gw, gh - 6, '#8b857a') + R(gx, gy + gh - 8, gw, 8, '#b5afa3') + R(gx + gw * 0.6, gy + 18, 13, gh - 26, '#a7a094', ST(0.6)) + C(gx + gw * 0.6 + 10, gy + 18 + (gh - 26) * 0.55, 1, '#555');
    s += R(gx + 6, gy + gh - 18, 9, 10, '#4f5a52', ST(0.5)) + R(gx + 17, gy + gh - 16, 8, 8, '#5e5a52', ST(0.5));
    s += R(gx - 2, gy, gw + 4, 7, c.trim, ST(0.8)) + R(gx, gy + 7, 5, gh - 7, c.trim, ST(0.8)) + R(gx + gw - 5, gy + 7, 5, gh - 7, c.trim, ST(0.8));
    s += P([[gx - 6, 198], [gx + gw + 6, 198], [gx + gw + 22, 241], [gx - 22, 241]], '#c9c3b6', ST(0.6));
  }
  if (lay.garage) {
    const [gx, gy, gw, gh] = lay.garage;
    s += R(gx, gy, gw, gh, curb <= 1 ? '#e2dccd' : '#f1ede4', ST(1));
    for (let y = gy + gh / 4; y < gy + gh; y += gh / 4) s += L(gx, y, gx + gw, y, '#bfb8a8', 1);
    if (curb >= 4) s += R(gx + 4, gy + 5, gw - 8, 7, '#a9c6d3', ST(0.5));
    s += P([[gx - 6, 198], [gx + gw + 6, 198], [gx + gw + 22, 241], [gx - 22, 241]], '#c9c3b6', ST(0.6));
  }
  s += roofDraw(lay.roof, roof, c.roof, h.id * 7 + 1);
  // A Ridgeline ranch's front gable over its living room: siding up into the roof, a vent, its rakes, and the shadow
  // where it stands out from the rest of the front.
  if (lay.gable) {
    const [g0, g1] = lay.gable, gm = (g0 + g1) / 2, ey = lay.roof[0][1] + 1, top = ey - 36;
    s += P([[g0 - 4, ey], [gm, top], [g1 + 4, ey]], c.siding, ST(1));
    for (let y = ey - 6; y > top + 6; y -= 6) { const half = (y - top) / (ey - top) * ((g1 - g0) / 2 + 4); s += L(gm - half, y, gm + half, y, shade(c.siding, -0.12), 0.6); }
    s += P([[gm - 7, ey - 10], [gm, ey - 22], [gm + 7, ey - 10]], c.trim, ST(0.6));
    s += P([[g0 - 10, ey + 2], [gm, top - 6], [g1 + 10, ey + 2], [g1 + 4, ey + 2], [gm, top + 1], [g0 - 4, ey + 2]], roof >= 5 ? '#4b5259' : shade(c.roof, -0.05), ST(1));
    s += L(g1 + 1, ey + 2, g1 + 1, 198, shade(c.siding, -0.22), 2.2);
  }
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
  if (['listed', 'contract', 'sold'].includes(opts.phase)) s += saleSign(h, opts.phase, lay);
  // Work on the outside while the job runs: a bar on the roof's face and on the lawn (a check when it's done), and a
  // ladder against the eave while the roof is being done, on the side away from the tree (a ranch's on its driveway).
  if (opts.progress) {
    const [[ex0, eaveY], [ax, ay], [ex1]] = lay.roof;
    for (const area of ['roof', 'curb']) {
      const p = opts.progress[area];
      if (p == null) continue;
      const [cx, cy] = area === 'roof' ? [({ colonial: 227, bungalow: 238, cape: 200 }[h.style] ?? ax + 40) + lay.dx, (ay + eaveY) / 2 + 8] : [h.style === 'ranch' ? 212 : lay.garage3 ? 100 : 290, 216];
      if (p >= 1) s += C(cx, cy, 6, '#2e7d4f', 'stroke="#fff" stroke-width="1.2"') + PATH(`M${f(cx - 3)} ${f(cy)} l2 2.4 l4 -4.6`, 'none', 'stroke="#fff" stroke-width="1.6" stroke-linecap="round"');
      else s += R(cx - 20, cy - 2.5, 40, 5, '#3d352d', 'rx="2.5" opacity=".8"') + R(cx - 19, cy - 1.5, 38 * p, 3, '#f2c230', 'rx="1.5"');
      if (area === 'roof' && p > 0 && p < 1) {
        // (Away from a garage or a wing, which take the eave on their side.)
        const right = lay.wing ? true : lay.garage3 ? false : h.style === 'ranch' || h.colors.tree % 2 === 1, sgn = right ? 1 : -1;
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
    // The roof's tap area grown along its slopes into the sky, as the cutaway's is (padRoof), so even a ranch's low roof
    // holds a 44 px square on a 390 px phone.
    s += `<g class="hot" data-act="area" data-area="roof" tabindex="0" role="button" aria-label="Roof"><title>Roof</title>${P(padRoof(lay.roof, OUTSIDE_ROOF_PAD), 'transparent', 'class="pad"')}${P(lay.roof, 'transparent')}</g>`;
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
// With a garage on the right (a ranch's, a three-car one), left of the walk like a ranch's; with a wing on the left, at
// the far right, or left of the wing; with a detached garage, beside the walk on the house's side, clear of the garage.
function saleSign(h, phase, lay) {
  const treeLeft = h.colors.tree % 2;
  const [px, dir] = h.style === 'ranch' ? (treeLeft ? [140, -1] : [8, 1]) : lay.garage3 ? (treeLeft ? [118, -1] : [8, 1])
    : lay.wing ? (treeLeft ? [340, 1] : [18, 1]) : lay.detached ? (treeLeft ? [150, -1] : [250, 1]) : treeLeft ? [318, 1] : [82, -1];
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

// half: the cape's, in the half story under the roof, its ceiling sloping down at both ends to knee walls: no window on
// its wall (its dormers have them), and the bed and the door in from the slopes, where there's headroom.
function bedroom(w, hgt, floors, paint, r, furnish, half = false) {
  const fh = hgt * 0.13, fy = hgt - fh;
  let s = wallDraw(w, hgt, paint, r, 'bedroom') + floorDraw(w, fy, fh, floors, r) + baseboard(w, fy, paint);
  if (!half) s += winDraw(w * 0.06, hgt * 0.2, w * 0.22, hgt * 0.3, paint);
  // The door at the right; an outlet under the window, left of where the nightstand stands. Both show the trim level.
  const dh = fy * 0.78, dw = Math.min(w * 0.12, dh * 0.42), cw = paint >= 4 ? 3.5 : 2, dx = half ? w * 0.68 : w * 0.97 - cw - dw;
  s += innerDoor(dx, fy - dh, dw, dh, paint, cw);
  s += outletPlate(w * (half ? 0.3 : 0.4) - 18, fy - 9, paint);
  // The bed, between the nightstand and the door (shorter in a narrow room, so it clears the casing).
  const bx = w * (half ? 0.3 : 0.4), bw = Math.min(w * 0.4, dx - cw - 2 - bx);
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
// phone), but no lower than the eaves, where the rooms' own tap areas start. 16 keeps a 44 px square in it on a 390 px
// phone (the cutaway is 338 px wide there, so 52 units) for every style; a cape's, with its half story taking the
// middle of the attic, is grown into the sky until there's one beside the half story.
const ROOF_PAD = 16, HALF_STORY_ROOF_PAD = 40;
// The same outside: the drawing is as wide as the cutaway on a phone (52 units to 44 px), and a ranch's roof, the
// lowest, rises 40 units over the front wall's top, so its tap area is grown further.
const OUTSIDE_ROOF_PAD = 22;
function padRoof([[x0, y0], [xa, ya], [x1]], d) {
  const len = Math.hypot(xa - x0, ya - y0), rise = y0 - ya;
  return [[x0 - d * len / rise, y0], [xa, ya - d * len / (xa - x0)], [x1 + d * len / rise, y0]];
}

// Where each room sits in the cutaway, by style, so each looks like itself inside: a colonial two stories, a Ridgeline
// one with a one-story family room in a wing on its left; a cape with its bedroom up in a half story under the roof,
// with dormers; a bungalow with the end of its front porch at its left; a ranch with its garage (or carport) at its
// right, except up the ridge, where the house is wider and fills the frame. A room is [x, y, w, h, kind], and one under
// the roof has its outline too, from its top left corner.
function rooms(h) {
  if (h.stories >= 2) {
    if (ridge(h)) return {
      roof: [[82, 64], [237, 18], [392, 64]], floors: [[90, 66, 146, 68, 'bedroom'], [238, 66, 146, 68, 'bath'], [90, 138, 146, 68, 'living'], [238, 138, 146, 68, 'kitchen'], [10, 140, 70, 66, 'family']],
      base: [90, 214, 294, 72], ground: 208, wing: [4, 134, 82],
    };
    return {
      roof: [[16, 64], [200, 18], [384, 64]], floors: [[24, 66, 176, 68, 'bedroom'], [202, 66, 174, 68, 'bath'], [24, 138, 176, 68, 'living'], [202, 138, 174, 68, 'kitchen']],
      base: [24, 214, 352, 72], ground: 208,
    };
  }
  if (h.style === 'cape') return {
    roof: [[14, 98], [200, 22], [386, 98]],
    floors: [[22, 100, 126, 104, 'living'], [150, 100, 130, 104, 'kitchen'], [282, 100, 96, 104, 'bath'], [100, 46, 200, 52, 'bedroom', [[0, 52], [0, 20], [50, 0], [150, 0], [200, 20], [200, 52]]]],
    base: [22, 214, 356, 72], ground: 208, dormers: [104, 268],
  };
  if (h.style === 'bungalow') return {
    roof: [[60, 98], [222, 36], [384, 98]], floors: [[68, 100, 84, 104, 'living'], [154, 100, 92, 104, 'kitchen'], [248, 100, 62, 104, 'bath'], [312, 100, 66, 104, 'bedroom']],
    base: [68, 214, 310, 72], ground: 208, porch: true,
  };
  if (ridge(h)) return {
    roof: [[14, 98], [200, 50], [386, 98]], floors: [[22, 100, 98, 104, 'living'], [122, 100, 104, 104, 'kitchen'], [228, 100, 70, 104, 'bath'], [300, 100, 78, 104, 'bedroom']],
    base: [22, 214, 356, 72], ground: 208,
  };
  return {
    roof: [[14, 98], [175, 50], [336, 98]], floors: [[22, 100, 86, 104, 'living'], [110, 100, 92, 104, 'kitchen'], [204, 100, 62, 104, 'bath'], [268, 100, 60, 104, 'bedroom']],
    base: [22, 214, 306, 72], ground: 208, garage: feat(h, 'Carport, no garage') ? 'carport' : 'garage',
  };
}

const ROOM_AREA = { living: 'floors', kitchen: 'kitchen', bath: 'baths', bedroom: 'paint', family: 'floors' };
export const ROOM_LABEL = { living: 'Living room', kitchen: 'Kitchen', bath: 'Bathroom', bedroom: 'Bedroom', family: 'Family room' };

function roomArt(kind, w, hgt, lv, r, furnish, floor, half) {
  if (kind === 'kitchen') return kitchen(w, hgt, lv.kitchen, lv.paint, r);
  if (kind === 'bath') return bath(w, hgt, lv.baths, lv.paint, r);
  if (kind === 'living' || kind === 'family') return living(w, hgt, lv.floors, lv.paint, r, furnish, floor);
  return bedroom(w, hgt, lv.floors, lv.paint, r, furnish, half);
}

// What stands beside the cutaway, cut off by its edge: a bungalow's front porch at the left (its deck on piers, a
// tapered column, the porch roof), a ranch's garage at the right (a car's nose, shelves and the door's track) or its
// carport (posts under a roof, the back yard through it), and a Ridgeline colonial's one-story wing (its shell and low
// roof; the family room in it is drawn with the rooms).
function stubs(h, lay, lv, c) {
  let s = '';
  const g = lay.ground;
  if (lay.porch) {
    s += R(0, g - 10, 62, 6, '#c9b89a', ST(0.8)) + [6, 40].map(x => R(x, g - 4, 9, 6, '#9c5b48', ST(0.6))).join('');
    for (let x = 4; x < 62; x += 8) s += L(x, g - 10, x, g - 4, '#b3a283', 0.5);
    for (const x of [12, 46]) s += R(x - 6, g - 34, 14, 24, '#9c5b48', ST(0.8)) + P([[x - 4, g - 34], [x + 6, g - 34], [x + 4, 128], [x - 2, 128]], c.trim, ST(0.8));
    s += R(0, 122, 62, 6, c.trim, ST(0.8)) + P([[0, 120], [62, 104], [62, 112], [0, 128]], lv.roof >= 5 ? '#4b5259' : shade(c.roof, -0.05), ST(1));
    if (lv.curb >= 4) s += R(22, g - 22, 14, 3, '#7a5b42') + R(23, g - 19, 2, 9, '#5b4030') + R(33, g - 19, 2, 9, '#5b4030') + R(22, g - 30, 3, 9, '#7a5b42');
  }
  if (lay.garage === 'garage') {
    // (Its wall runs back to the house's, under the house's own, so no sky shows between them.)
    s += P([[334, 120], [400, 130], [400, g], [334, g]], '#d6d0c2', ST(1)) + R(334, g - 6, 66, 6, '#bdb6a8');
    s += P([[334, 112], [400, 122], [400, 130], [334, 120]], lv.roof >= 5 ? '#4b5259' : shade(c.roof, -0.05), ST(1));
    s += L(346, 140, 400, 140, '#8a8a84', 1.6) + R(370, 136, 12, 7, '#5f5f5a', ST(0.5));
    s += R(344, 160, 14, 2, '#8a6b48') + R(344, 176, 14, 2, '#8a6b48') + R(346, 152, 5, 8, '#c0392b') + R(352, 154, 4, 6, '#e0b13a') + R(347, 169, 8, 7, '#7a8a6a');
    // The car's nose, cut off at the edge.
    const car = ['#7a8f9c', '#a33a2c', '#3f4a52', '#c9c3b6'][Math.abs(h.id) % 4];
    s += PATH(`M400 ${g - 30} L382 ${g - 30} Q372 ${g - 29} 368 ${g - 22} L364 ${g - 18} Q362 ${g - 12} 366 ${g - 8} L400 ${g - 8}Z`, car, ST(0.9));
    s += PATH(`M400 ${g - 30} L386 ${g - 30} L380 ${g - 40} L400 ${g - 40}Z`, '#bcd0d6', ST(0.7)) + C(386, g - 8, 6, '#2b2b2b', ST(0.6)) + C(386, g - 8, 2.4, '#9a9a94') + R(364, g - 20, 6, 3, '#f4f0d0');
  }
  if (lay.garage === 'carport') {
    s += R(340, g - 6, 60, 6, '#bdb6a8') + P([[334, 112], [400, 122], [400, 130], [334, 120]], lv.roof >= 5 ? '#4b5259' : shade(c.roof, -0.05), ST(1));
    for (const x of [346, 390]) s += R(x - 2.5, 122 + (x - 334) * 10 / 66, 5, g - 6 - 122 - (x - 334) * 10 / 66, c.trim, ST(0.7));
    s += R(372, g - 22, 10, 16, '#4f5a52', ST(0.6)) + R(370, g - 24, 14, 3, '#3f4a42');
  }
  if (lay.wing) {
    const [wx, wy, ww] = lay.wing;
    s += R(wx, wy, ww, g - wy, '#f1ece2', ST(1.2));
    s += P([[wx, wy], [wx + ww, wy - 22], [wx + ww, wy]], '#e3d4b8') + P([[wx - 6, wy + 2], [wx + ww, wy - 26], [wx + ww, wy - 18], [wx, wy - 2]], lv.roof >= 5 ? '#4b5259' : shade(c.roof, lv.roof <= 1 ? 0.12 : 0), ST(1));
  }
  return s;
}
// The cape's dormers, on its roof's two slopes over the half story, each with its window and little roof.
function dormers(lay, lv, c) {
  const [[x0, y0], [xa, ya], [x1]] = lay.roof;
  const outer = x => (x < xa ? y0 + 3 - (x - (x0 - 6)) * (y0 + 3 - (ya - 6)) / (xa - (x0 - 6)) : y0 + 3 - ((x1 + 6) - x) * (y0 + 3 - (ya - 6)) / ((x1 + 6) - xa));
  let s = '';
  for (const x of lay.dormers) {
    const lo = Math.max(outer(x), outer(x + 28)) + 2;
    s += P([[x, lo], [x, ya + 12], [x + 28, ya + 12], [x + 28, lo]], c.siding, ST(1));
    s += winDraw(x + 7, ya + 17, 14, 12, lv.paint);
    s += P([[x - 4, ya + 14], [x + 14, ya + 1], [x + 32, ya + 14]], lv.roof >= 5 ? '#4b5259' : lv.roof <= 1 ? shade(c.roof, 0.12) : c.roof, ST(1));
  }
  return s;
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
  // What stands beside it, then the shell
  const c = huesOf(h);
  s += stubs(h, lay, lv, c);
  const [bx, by, bw, bh] = lay.base;
  s += R(bx - 6, lay.floors[0][1] - 2, bw + 12, lay.ground - lay.floors[0][1] + 2, '#f1ece2', ST(1.2));
  s += atticDraw(lay.roof, lv.roof, c.roof);
  if (lay.dormers) s += dormers(lay, lv, c);
  for (const [x, y, w, hgt, kind, shape] of lay.floors) {
    // A room under the roof is cut to its outline.
    const cid = shape && id('room'), art = roomArt(kind, w, hgt, lv, r, opts.furnish, undefined, !!shape);
    s += `<svg x="${x}" y="${y}" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" overflow="hidden">${shape ? `<clipPath id="${cid}">${P(shape, '#000')}</clipPath><g clip-path="url(#${cid})">${art}</g>` : art}</svg>`;
    s += shape ? P(shape.map(([px, py]) => [x + px, y + py]), 'none', ST(1.2)) : R(x, y, w, hgt, 'none', ST(1.2));
  }
  s += R(bx - 6, by - 6, bw + 12, bh + 10, '#8f8a80', ST(1.2));
  s += `<svg x="${bx}" y="${by}" width="${bw}" height="${bh}" viewBox="0 0 ${bw} ${bh}" overflow="hidden">${basement(bw, bh, lv, r)}</svg>`;
  s += R(bx, by, bw, bh, 'none', ST(1));
  // Marks for the roof go inside the attic, about 8 units above the eave and in from the slope by as much as a mark
  // needs: atticX(n) for the nth flag from the left, atticX(0, true) for the check mark at the right.
  const [[ex0, eaveY], [eax, eay], [ex1]] = lay.roof, atticY = eaveY - 8;
  const inset = (eaveY - (atticY - 7)) / (eaveY - (eay + 8));
  const atticX = (n, right = false) => (right ? ex1 - 6 - inset * (ex1 - 6 - eax) - 9 : ex0 + 6 + inset * (eax - ex0 - 6) + 9 + (n - 1) * 16);
  // Work in progress, issues, and the places you can tap. A room under the roof comes after the roof, so its tap area
  // is on top of the roof's; its outline (pts) is where it's hatched or outlined, and its marks go in from its slopes.
  const room = ([x, y, w, hgt, kind, shape]) => ({ area: ROOM_AREA[kind], x, y, w, h: hgt, label: ROOM_LABEL[kind], pts: shape && shape.map(([px, py]) => [x + px, y + py]) });
  const halfRoom = lay.floors.find(fl => fl[5]);
  const regions = [...lay.floors.filter(fl => !fl[5]).map(room),
    { area: 'roof', x: lay.roof[0][0] + 16, y: lay.roof[1][1], w: lay.roof[2][0] - lay.roof[0][0] - 32, h: lay.roof[0][1] - lay.roof[1][1], label: 'Roof' },
    ...(halfRoom ? [room(halfRoom)] : []),
    ...Object.entries(BASEMENT_SLICES).map(([area, [lo, hi]]) => ({ area, x: bx + bw * lo, y: by, w: bw * (hi - lo), h: bh, label: AREAS[area].name }))];
  const markIn = g => (g.pts ? g.w / 4 : 0);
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
          if (g.pts) s += P(g.pts, `url(#${hid})`);
          else if (g.area !== 'roof') s += R(g.x, g.y, g.w, g.h, `url(#${hid})`);
        } else if (g.pts) s += P(g.pts, 'none', 'stroke="#f2c230" stroke-width="1.4" stroke-dasharray="4 3"');
        else if (g.area !== 'roof') s += R(g.x + 2, g.y + 2, g.w - 4, g.h - 4, 'none', 'stroke="#f2c230" stroke-width="1.4" stroke-dasharray="4 3" rx="2"');
        const bwid = Math.min(g.w - 10, 60);
        // (The roof's bar, over a half story, goes above it, near the ridge.)
        const yy = g.area === 'roof' ? (halfRoom ? halfRoom[1] - 7 : g.y + g.h - 16) : g.y + g.h - 10;
        s += R(g.x + (g.w - bwid) / 2, yy, bwid, 5, '#3d352d', 'rx="2.5" opacity=".8"') + R(g.x + (g.w - bwid) / 2 + 1, yy + 1, Math.max(0, (bwid - 2) * p), 3, '#f2c230', 'rx="1.5"');
      } else {
        const cx = g.area === 'roof' ? atticX(0, true) : g.x + g.w - 10 - markIn(g), cy = g.area === 'roof' ? atticY : g.y + 10;
        s += C(cx, cy, 6, '#2e7d4f', 'stroke="#fff" stroke-width="1.2"') + PATH(`M${cx - 3} ${cy} l2 2.4 l4 -4.6`, 'none', 'stroke="#fff" stroke-width="1.6" stroke-linecap="round"');
      }
    }
  }
  if (opts.issues?.length) {
    const seen = {};
    for (const is of opts.issues) {
      const g = regions.find(x => x.area === is.area) || regions[0];
      const n = seen[g.area] = (seen[g.area] || 0) + 1;
      s += g.area === 'roof' ? flag(atticX(n), atticY, is.name) : flag(g.x + 10 + markIn(g) + (n - 1) * 16, g.y + 10, is.name);
    }
  }
  if (opts.tappable) {
    for (const g of regions) {
      const sel = opts.selected === g.area ? ' sel' : '';
      s += `<g class="hot${sel}" data-act="area" data-area="${esc(g.area)}" tabindex="0" role="button" aria-label="${esc(g.label)}"><title>${esc(g.label)}</title>`;
      s += g.area === 'roof' ? P(padRoof(lay.roof, halfRoom ? HALF_STORY_ROOF_PAD : ROOF_PAD), 'transparent', 'class="pad"') + P(lay.roof, 'transparent') : g.pts ? P(g.pts, 'transparent') : R(g.x, g.y, g.w, g.h, 'transparent', 'rx="2"');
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

// ================= What the walls were hiding =================
// Each hidden problem has a picture of its own, for the sheet that says it was found and for the inspection report: the
// thing itself, in the house's colours and at its levels where they show (the wall around the opened wall, the tub over
// the rotted floor, the furnace's cabinet, the roof's pitch and shingles). 360 by 200.
const PW = 360, PH = 200;
const RUST = ['#7a3512', '#8a3f17', '#a0521f', '#b8652d'];
// Concrete block with its mortar lines.
function blockWall(x, y, w, hgt, color, bw = 36, bh = 18) {
  const m = shade(color, -0.16);
  let s = R(x, y, w, hgt, color);
  for (let yy = y, k = 0; yy < y + hgt; yy += bh, k++) {
    s += L(x, yy, x + w, yy, m, 0.8);
    for (let xx = x + (k % 2 ? bw / 2 : 0); xx < x + w; xx += bw) s += L(xx, yy, xx, Math.min(yy + bh, y + hgt), m, 0.8);
  }
  return s;
}
// A piece of lumber with its grain, running along its length (across = false) or up and down.
function lumber(x, y, w, hgt, color, r, upright = w < hgt) {
  let s = R(x, y, w, hgt, color, ST(0.8));
  for (let i = 1; i <= 3; i++) {
    if (upright) { const xx = x + w * i / 4 + (r() - 0.5) * 2; s += L(xx, y + 2, xx + (r() - 0.5) * 2, y + hgt - 2, shade(color, -0.14), 0.5); }
    else { const yy = y + hgt * i / 4 + (r() - 0.5) * 2; s += L(x + 2, yy, x + w - 2, yy + (r() - 0.5) * 2, shade(color, -0.14), 0.5); }
  }
  return s;
}
// Joists along the top of a basement wall, their ends toward you.
const joistsTop = (hgt = 12) => R(0, 0, PW, hgt * 0.55, '#9b7b55') + Array.from({ length: 26 }, (_, i) => R(4 + i * 14, 0, 6, hgt, '#8a6b48')).join('');
// Black mold: a cluster of spots about (x, y).
function moldAt(x, y, rad, r, n = 16) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
    s += C(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85, 0.8 + r() * rad * 0.2, i % 3 ? '#1f2420' : '#34412f', `opacity="${f(0.55 + r() * 0.4)}"`);
  }
  return s;
}
// A ragged closed path through pts, each point pushed out or in by up to j (the same house, the same rag).
const ragged = (pts, j, r) => `M${pts.map(([x, y]) => `${f(x + (r() - 0.5) * j)} ${f(y + (r() - 0.5) * j)}`).join(' L')}Z`;
// A wire in cloth: dark, with the braid showing.
const clothWire = (d, w = 3.2) => PATH(d, 'none', `stroke="#2a2622" stroke-width="${w}" stroke-linecap="round"`) + PATH(d, 'none', `stroke="#6a5f52" stroke-width="${f(w / 2)}" stroke-dasharray="1.4 1.6"`);
const label = (x, y, size, text, fill = '#fff', extra = '') => `<text x="${f(x)}" y="${f(y)}" font-size="${size}" text-anchor="middle" fill="${fill}" font-family="sans-serif" font-weight="800" ${extra}>${text}</text>`;

const PROBLEM = {
  // A plaster wall opened between its studs: porcelain knobs and a tube carrying cloth-covered wire, a splice in tape,
  // and a run where the cloth has crumbled off the copper.
  knob(h, lv, r) {
    let s = R(0, 0, PW, PH, WALL[lv.paint]);
    s += PATH('M44 34 l-14 -12 l-9 -16 M318 150 l18 10 l10 22', 'none', 'stroke="#8c816c" stroke-width=".8"');
    const hole = [[46, 34], [92, 24], [150, 32], [214, 22], [276, 30], [320, 40], [326, 92], [314, 148], [324, 174], [262, 180], [190, 170], [120, 180], [60, 172], [38, 128], [50, 82]];
    const cid = id('hole');
    s += `<clipPath id="${cid}">${P(hole, '#000')}</clipPath><g clip-path="url(#${cid})">`;
    s += R(0, 0, PW, PH, '#3b2f25');
    for (let y = 0; y < PH; y += 22) s += R(0, y, PW, 21, '#5d4a38') + L(0, y + 21.5, PW, y + 21.5, '#3b2f25', 1);
    // A third wire, run through the middle stud in a porcelain tube.
    const run3 = 'M30 146 Q100 151 168 144 L194 144 Q260 150 340 142';
    s += clothWire(run3);
    for (const x of [70, 168, 266]) s += lumber(x, 0, 18, PH, '#b88f5c', r);
    s += R(160, 141, 34, 6, '#f7f5ee', ST(0.7)) + E(160, 144, 1.4, 3, '#d8d3c6');
    // The two main runs, knob to knob across the studs, sagging between.
    const knob = (x, y) => C(x, y, 6.2, '#f7f5ee', ST(0.8)) + C(x, y, 3, 'none', 'stroke="#cfc9bb" stroke-width=".8"') + C(x, y, 1.1, '#7d7a74');
    for (const y of [72, 108]) {
      const d = `M30 ${y + 2} ` + [79, 177, 275, 340].map((x, i, a) => `Q${f(((i ? a[i - 1] : 30) + x) / 2)} ${y + 8} ${x} ${y}`).join(' ');
      s += clothWire(d);
      for (const x of [79, 177, 275]) s += knob(x, y);
    }
    // The cloth gone from the copper between the second and third studs, scorched where it bared.
    s += E(226, 76, 10, 5, '#140f0b', 'opacity=".55"') + L(219, 76.2, 233, 76.6, '#c27c4a', 2) + L(216, 75, 213, 71, '#8a7a62', 0.6) + L(236, 77, 239, 72, '#8a7a62', 0.6);
    // A splice wrapped in tape, its drop heading down the wall.
    s += clothWire('M128 112 Q131 140 126 190', 2.6) + R(122, 108, 12, 8, '#141414', 'rx="2"') + L(124, 110, 132, 114, '#3a3a3a', 0.6);
    // Broken lath at the top and bottom of the hole, in front of it all.
    for (const [y0, y1] of [[18, 50], [152, 186]]) for (let y = y0; y < y1; y += 6.5) {
      const gap = 60 + r() * 180, gw = 20 + r() * 70;
      s += P([[0, y], [gap, y], [gap - 2 - r() * 4, y + 3.6], [0, y + 3.6]], '#c9a878', ST(0.35)) + P([[gap + gw, y], [PW, y], [PW, y + 3.6], [gap + gw + 2 + r() * 4, y + 3.6]], '#c9a878', ST(0.35));
    }
    s += P(hole, 'none', 'stroke="#efe9dc" stroke-width="9" stroke-linejoin="round"') + '</g>';
    s += P(hole, 'none', ST(1));
    // An old two-prong outlet on the wall beside it.
    s += R(336, 176, 12, 18, '#e3d6b8', ST(0.6) + ' rx="1"') + R(339.6, 181, 1.2, 3, '#4a443b') + R(343.2, 181, 1.2, 3, '#4a443b') + R(339.6, 187, 1.2, 3, '#4a443b') + R(343.2, 187, 1.2, 3, '#4a443b');
    return s;
  },
  // The panel with its cover off: aluminum branch wires, dull silver at every screw, one connection scorched.
  aluminum(h, lv, r) {
    let s = blockWall(0, 0, PW, PH, BLOCK[lv.foundation]) + joistsTop();
    const bx = 100, by = 36, bw = 150, bh = 156, cx = bx + bw / 2;
    // Cables down from the joists into the top of the box, a few printed AL.
    for (let i = 0; i < 6; i++) {
      const x = bx + 18 + i * 22.8;
      s += R(x - 3.5, 8, 7, by - 6, '#cfc9bb', ST(0.6));
      if (i % 2 === 0) s += label(x + 2.8, 22, 7.5, 'AL', '#3d352d', `transform="rotate(90 ${f(x + 2.8)} 22)"`);
    }
    s += R(bx, by, bw, bh, '#8f969b', ST(1.2)) + R(bx + 6, by + 6, bw - 12, bh - 12, '#5f666b', ST(0.6));
    s += R(cx - 5, by + 30, 10, bh - 50, '#c9b27a', ST(0.5)) + R(cx - 17, by + 12, 34, 15, '#2b2b2b', ST(0.6)) + R(cx - 6, by + 16, 12, 7, '#4a4a4a');
    // The breakers, two columns of six, each with a wire down the gutter to its screw.
    const ins = ['#2b2b2b', '#2b2b2b', '#8a2a22', '#2b2b2b', '#8a2a22', '#2b2b2b'];
    for (let i = 0; i < 6; i++) {
      const y = by + 34 + i * 19;
      for (const side of [-1, 1]) {
        const x = side < 0 ? cx - 34 : cx + 6, tx = side < 0 ? x - 1 : x + 29, gx = side < 0 ? bx + 14 + i * 3 : bx + bw - 14 - i * 3;
        const k = side < 0 ? i : 5 - i, top = side < 0 ? bx + 18 + (k % 3) * 22.8 : bx + 18 + (3 + (k % 3)) * 22.8;
        s += PATH(`M${f(top)} ${by} L${f(top)} ${by + 8} L${f(gx)} ${by + 16} L${f(gx)} ${f(y + 7.5)} L${f(tx + side * -9)} ${f(y + 7.5)}`, 'none', `stroke="${ins[(i + (side > 0 ? 3 : 0)) % 6]}" stroke-width="2.6" stroke-linejoin="round"`);
        s += L(tx + side * -9, y + 7.5, tx, y + 7.5, '#e4e7e9', 2);
        s += R(x, y, 28, 15, '#2b2b2b', ST(0.6)) + R(x + (side < 0 ? 14 : 6), y + 5, 8, 5, '#4a4a4a') + C(tx + side * 4, y + 7.5, 2.2, '#c9ccce', ST(0.3));
      }
    }
    // The scorched connection, its insulation cooked brown.
    const sy = by + 34 + 2 * 19 + 7.5;
    s += E(cx + 33, sy, 12, 8, '#2a1d14', 'opacity=".65"') + L(cx + 38, sy, cx + 52, sy, '#7a4a22', 3) + C(cx + 31, sy, 2.2, '#5b4a3a');
    // The cover, leaning against the wall beside it.
    s += P([[272, 72], [338, 66], [350, 196], [284, 198]], '#b5bbbf', ST(1));
    for (let i = 0; i < 6; i++) s += P([[290 + i * 0.6, 92 + i * 16], [306 + i * 0.6, 91 + i * 16], [306.8 + i * 0.6, 101 + i * 16], [290.8 + i * 0.6, 102 + i * 16]], '#7b8287') + P([[314 + i * 0.6, 91 + i * 16], [330 + i * 0.6, 90 + i * 16], [330.8 + i * 0.6, 100 + i * 16], [314.8 + i * 0.6, 101 + i * 16]], '#7b8287');
    return s;
  },
  // The recalled panel, cover on: a red stripe across its label and on every breaker, its door hanging open on the
  // circuit list, and smoke marks up from a breaker that never tripped.
  panel(h, lv, r) {
    let s = blockWall(0, 0, PW, PH, BLOCK[lv.foundation]) + joistsTop();
    const bx = 150, by = 26, bw = 136, bh = 164, cx = bx + bw / 2;
    s += R(cx - 4, 0, 8, by, '#5f666b', ST(0.6));
    // The door, swung open to the left, with the circuit list taped inside.
    s += P([[bx, by], [bx - 70, by + 14], [bx - 70, by + bh - 14], [bx, by + bh]], '#7f868b', ST(1));
    s += P([[bx - 14, by + 22], [bx - 58, by + 30], [bx - 58, by + 104], [bx - 14, by + 98]], '#f4f0e2', ST(0.6));
    for (let i = 0; i < 8; i++) s += PATH(`M${bx - 54} ${f(by + 38 + i * 8 - i * 0.2)} q8 -2 14 0 t14 -1`, 'none', 'stroke="#5a6f8f" stroke-width=".7"');
    s += R(bx, by, bw, bh, '#8a9095', ST(1.2)) + R(bx + 8, by + 8, bw - 16, bh - 16, '#a9afb3', ST(0.8));
    s += R(bx + 16, by + 16, bw - 32, 16, '#efe9dc', ST(0.5)) + R(bx + 16, by + 21, bw - 32, 6, '#b3261e');
    for (let i = 0; i < 7; i++) {
      const y = by + 42 + i * 16.5;
      for (const side of [-1, 1]) {
        const x = side < 0 ? cx - 40 : cx + 6;
        s += R(x, y, 34, 13, '#262626', ST(0.6)) + R(x + 3, y + 2, 28, 2.4, '#c0392b') + R(x + (side < 0 ? 22 : 4), y + 6, 8, 5.5, '#3a3a3a');
      }
    }
    // The breaker that overheated: melted, and the smoke up the cover from it.
    const y3 = by + 42 + 3 * 16.5, sx = cx - 40;
    s += PATH(`M${sx - 4} ${y3 + 10} q-4 -18 2 -30 q2 -12 -3 -26 q10 10 9 24 q6 -14 4 -30 q10 14 6 30 q8 -6 10 -18 q4 16 -4 30 q2 10 -2 20z`, '#2a1d14', 'opacity=".55"');
    s += R(sx, y3, 34, 13, '#1a1410', ST(0.6)) + PATH(`M${sx + 2} ${y3 + 2} q6 -3 12 1 q6 4 12 -2 q4 2 6 0 l0 9 q-8 3 -14 -1 q-8 -2 -16 2z`, '#4a3020', 'opacity=".9"') + E(sx + 16, y3 + 6.5, 7, 3.4, '#8a4a22', 'opacity=".7"');
    return s;
  },
  // A galvanized pipe under the joists, cut where the plumber opened it, and its cut end close up: rust grown in from
  // the walls until the water has a hole the size of a pencil.
  galv(h, lv, r) {
    let s = blockWall(0, 0, PW, PH, BLOCK[lv.foundation]) + joistsTop(16);
    const py = 50, pr = 7, end = 132;
    for (const x of [26, 96]) s += L(x, 14, x, py - pr, '#6f767b', 1.4);
    s += R(0, py - pr, end, pr * 2, '#9aa1a6', ST(0.9)) + L(0, py - 3, end, py - 3, '#c3c9cd', 1);
    s += R(54, py - pr - 2.5, 18, pr * 2 + 5, '#8d9499', ST(0.9));
    for (let x = 56; x < 72; x += 3) s += L(x, py - pr - 2, x, py + pr + 2, '#7b8287', 0.5);
    // Rust weeping from the joint.
    s += PATH(`M60 ${py + pr + 2} q2 14 -1 30 M66 ${py + pr + 2} q-1 10 2 18`, 'none', `stroke="${RUST[2]}" stroke-width="2.2" opacity=".75" stroke-linecap="round"`) + E(59, py + pr + 36, 2, 3, RUST[1]);
    s += E(end, py, 3.4, pr, '#9aa1a6', ST(0.8)) + E(end, py, 2.4, pr - 1.8, RUST[2]) + C(end + 0.4, py + 0.6, 0.9, '#1f1a16');
    // The callout: the cut end, close up.
    const cx = 252, cy = 118, R0 = 66;
    s += PATH(`M${end} ${py - pr} L${cx - 8} ${cy - R0 - 6} M${end} ${py + pr} L${cx - R0 - 4} ${cy + 18}`, 'none', `stroke="${INK}" stroke-width=".8" stroke-dasharray="3 2"`);
    s += C(cx, cy, R0 + 6, '#f4f1e8', ST(1)) + C(cx, cy, R0, '#9aa1a6', ST(1)) + PATH(`M${cx - R0 + 8} ${cy - 22} A${R0 - 6} ${R0 - 6} 0 0 1 ${cx + 16} ${cy - R0 + 8}`, 'none', 'stroke="#cdd3d6" stroke-width="3" stroke-linecap="round"');
    const bid = id('bore');
    s += C(cx, cy, R0 - 9, RUST[2], ST(0.6)) + `<clipPath id="${bid}">${C(cx, cy, R0 - 9.5, '#000')}</clipPath><g clip-path="url(#${bid})">`;
    // Tubercles: lumps of rust, biggest at the wall, crowding in.
    for (let i = 0; i < 46; i++) {
      const a = r() * Math.PI * 2, d = (R0 - 12) - r() * 30, rad = 6 + r() * 10;
      s += C(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rad, RUST[i % 4], `opacity="${f(0.8 + r() * 0.2)}"`);
    }
    for (let i = 0; i < 18; i++) { const a = r() * Math.PI * 2, d = 18 + r() * 24; s += C(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.4 + r() * 2, '#c9773b', 'opacity=".8"'); }
    s += '</g>';
    const bore = Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2, rr = 7 + r() * 4; return [cx + 6 + Math.cos(a) * rr, cy + 4 + Math.sin(a) * rr]; });
    s += P(bore, '#1f1a16', ST(0.6)) + E(cx + 4, cy + 1, 3, 1.6, '#6d8fa4', 'opacity=".8"');
    return s;
  },
  // The front yard cut open: the house's foundation at the left, the clay sewer line sloping to the street, and the
  // tree whose roots found a joint and filled the pipe.
  sewer(h, lv, r) {
    const g = 52, c = huesOf(h);
    let s = R(0, 0, PW, g, '#dfe9ec') + R(0, g, PW, PH - g, '#8b6a4a');
    for (let i = 0; i < 90; i++) s += C(r() * PW, g + 4 + r() * (PH - g - 4), 0.6 + r() * 1.2, '#a5835f');
    // The house: its siding above ground, the basement and its wall below.
    s += sidingDraw(0, -2, 60, g + 2, c.siding, 3, h.id + 3) + R(0, g, 52, 102, '#a8a296') + blockWall(52, g, 16, 112, BLOCK[lv.foundation], 16, 14);
    s += R(0, g + 102, 52, 10, '#8e8a80') + L(0, g, 68, g, INK, 1.2);
    s += R(68, g - 4, PW - 68, 7, GRASS[lv.curb]) + R(318, g - 3, 42, 6, '#d9d3c7', ST(0.6));
    // The tree, its trunk and canopy, and roots reaching for the joint.
    const tx = 236;
    s += R(tx - 7, -4, 14, g + 2, '#6b5240', ST(0.8)) + E(tx, 0, 64, 22, '#5f8f4f', ST(0.8)) + E(tx - 30, 6, 26, 12, '#6b9a52');
    const joint = [249, 142];
    for (const [dx, bend] of [[-40, -20], [-8, 14], [22, -10], [48, 18], [70, -6], [-60, 10]]) {
      s += PATH(`M${tx} ${g + 2} Q${tx + dx * 0.4 + bend} ${g + 40} ${tx + dx} ${g + 30 + Math.abs(dx) * 0.6}`, 'none', 'stroke="#6b5240" stroke-width="2.4" stroke-linecap="round"');
    }
    s += PATH(`M${tx} ${g + 2} Q${tx + 2} ${g + 50} ${joint[0] - 3} ${joint[1]}`, 'none', 'stroke="#6b5240" stroke-width="3.2" stroke-linecap="round"');
    s += PATH(`M${tx + 10} ${g + 30} Q${tx + 26} ${g + 64} ${joint[0] + 5} ${joint[1] + 1}`, 'none', 'stroke="#6b5240" stroke-width="2.2" stroke-linecap="round"');
    s += PATH(`M${tx - 2} ${g + 40} Q${tx - 8} ${g + 74} ${joint[0] - 8} ${joint[1] + 2}`, 'none', 'stroke="#6b5240" stroke-width="1.6" stroke-linecap="round"');
    // The pipe, in lengths with a bell at each joint, from the foundation down to the street. The third length is cut
    // open on the roots.
    const ang = Math.atan2(54, 292) * 180 / Math.PI, x0 = 68, y0 = 118;
    let pipe = '';
    for (let k = 0; k < 5; k++) {
      const x = x0 + k * 64;
      pipe += R(x, y0 - 8, 60, 16, '#b5653a', ST(0.9)) + R(x + 52, y0 - 11, 12, 22, '#a85a32', ST(0.9));
    }
    const ox = x0 + 2 * 64 + 2;
    pipe += R(ox, y0 - 5, 50, 10, '#3a2a1e');
    for (let i = 0; i < 16; i++) pipe += PATH(`M${f(ox + 52)} ${f(y0 - 4 + r() * 8)} q${f(-14 - r() * 10)} ${f((r() - 0.5) * 8)} ${f(-26 - r() * 22)} ${f((r() - 0.5) * 6)}`, 'none', `stroke="${i % 2 ? '#d7c19a' : '#bfa478'}" stroke-width=".9"`);
    pipe += PATH(`M${ox + 54} ${y0 - 11} l3 6 l-2 5 l3 6 l-2 5`, 'none', `stroke="${INK}" stroke-width="1.2"`) + L(ox, y0 - 5, ox + 50, y0 - 5, INK, 0.8) + L(ox, y0 + 5, ox + 50, y0 + 5, INK, 0.8);
    s += `<g transform="rotate(${f(ang)} ${x0} ${y0})">${pipe}</g>`;
    return s;
  },
  // The bathroom floor in section: the tub, the floor's tile, and under them the subfloor gone black and soft, the
  // joist rotting, the drain dripping onto a stained ceiling below.
  subfloor(h, lv, r) {
    const fy = 100, jy = fy + 20, jh = 44, cy = jy + jh + 6;
    let s = R(0, 0, PW, fy, WALL[lv.paint]) + R(0, fy, PW, cy - fy, '#3b2f25');
    const tub = ['#d8d1c1', '#e7a9b0', '#e8dcc2', '#ffffff', '#ffffff', '#ffffff'][lv.baths];
    s += R(22, fy - 52, 200, 52, tub, ST(1)) + R(18, fy - 58, 208, 7, tub, ST(1)) + L(30, fy - 44, 214, fy - 44, shade(tub, -0.1), 1);
    s += PATH(`M40 ${fy - 58} l0 -14 l12 0`, 'none', 'stroke="#9a9a94" stroke-width="2.6"');
    s += R(0, fy, PW, 6, '#d8d4cc', ST(0.6));
    for (let x = 226; x < PW; x += 18) s += L(x, fy, x, fy + 6, '#b9b4aa', 0.6);
    // The drain, behind the joists, from the tub down to its trap and off to the stack.
    s += PATH(`M62 ${fy} L62 ${jy + 22} q0 10 10 10 q10 0 10 -10 L82 ${jy + 14} L${PW} ${jy + 14}`, 'none', 'stroke="#8d8478" stroke-width="5" stroke-linejoin="round"');
    // The subfloor: sound past the tub, black and sagging under it, broken through in places.
    s += R(240, fy + 6, PW - 240, 14, '#c9a46a', ST(0.6)) + L(240, fy + 11, PW, fy + 11, '#b8935a', 0.5) + L(240, fy + 15, PW, fy + 15, '#b8935a', 0.5);
    s += PATH(`M0 ${fy + 6} L240 ${fy + 6} L240 ${fy + 20} Q236 ${fy + 24} 228 ${fy + 21} Q130 ${fy + 32} 0 ${fy + 22}Z`, '#4b3a28', ST(0.8));
    for (let i = 0; i < 12; i++) s += E(10 + r() * 220, fy + 12 + r() * 8, 6 + r() * 12, 2 + r() * 3, '#2e241a', 'opacity=".8"');
    for (let i = 0; i < 16; i++) s += C(10 + r() * 220, fy + 10 + r() * 10, 0.8 + r() * 1.4, '#d8cfae', 'opacity=".7"');
    s += P([[96, fy + 6], [112, fy + 6], [108, fy + 18], [100, fy + 16]], '#1a140e') + P([[160, fy + 8], [172, fy + 7], [170, fy + 22], [162, fy + 24]], '#1a140e');
    // The joists, cut across: the ones under the tub dark with rot, one crumbling at its top.
    for (const x of [30, 122, 214, 306]) {
      const top = x < 240 ? jy + 4 : jy;
      s += R(x, top, 16, jh + jy - top, '#b88f5c', ST(0.8)) + E(x + 8, top + (jh + jy - top) / 2, 4, 14, 'none', 'stroke="#9a7448" stroke-width=".6"');
      if (x < 240) s += R(x, top, 16, jh + jy - top, '#2e241a', `opacity="${x === 122 ? 0.75 : 0.5}"`) + L(x + 5, top + 6, x + 7, top + 30, '#140f0b', 1);
    }
    s += P([[122, jy + 4], [138, jy + 4], [138, jy + 10], [132, jy + 16], [126, jy + 12], [122, jy + 18]], '#3b2f25');
    // The ceiling of the room below, stained under the drips.
    s += R(0, cy, PW, 9, '#efe9dc', ST(0.8)) + R(0, cy + 9, PW, PH - cy - 9, shade(WALL[3], 0.2));
    s += E(74, cy + 4.5, 44, 3.4, '#b39b6e', 'opacity=".6"') + E(74, cy + 4.5, 26, 2.4, '#9a7f52', 'opacity=".6"');
    s += PATH(`M72 ${jy + 36} q-2 3 0 5 q2 -2 0 -5z`, '#6d9fc4') + PATH(`M73 ${jy + 44} q-2 3 0 5 q2 -2 0 -5z`, '#6d9fc4', 'opacity=".8"');
    return s;
  },
  // The shower wall opened beside its tile: black mold across the studs, the plate and the back of the wall, and the
  // water stains that fed it, around the valve's pipes.
  mold(h, lv, r) {
    const cut = 118;
    const tile = ['#cfc8b5', '#e7a9b0', '#e8dcc2', '#f4f3ef', '#f4f3ef', '#ece9e2'][lv.baths];
    let s = R(0, 0, cut, PH, tile);
    const [tw, th] = lv.baths >= 4 ? [20, 10] : [14, 14];
    for (let y = 0; y < PH; y += th) s += L(0, y, cut, y, shade(tile, -0.15), 0.6);
    for (let y = 0, k = 0; y < PH; y += th, k++) for (let x = lv.baths >= 4 && k % 2 ? tw / 2 : 0; x < cut; x += tw) s += L(x, y, x, y + th, shade(tile, -0.15), 0.6);
    s += PATH('M64 0 l0 22 l-10 6', 'none', 'stroke="#9a9a94" stroke-width="3"') + E(52, 30, 8, 4, '#b9b9b2', ST(0.6));
    s += C(64, 96, 10, '#d7d7d0', ST(0.8)) + R(60, 92, 26, 7, '#b9b9b2', ST(0.6) + ' rx="3"');
    s += R(cut - 3, 0, 5, PH, '#9a9a94', ST(0.5));
    // The cavity: the back of the next room's wall, the studs, the plate, the drywall cut at the top.
    s += R(cut + 2, 0, PW - cut - 2, PH, '#c8b89a');
    for (let i = 0; i < 7; i++) { const x = cut + 20 + r() * (PW - cut - 30); s += PATH(`M${f(x)} 18 q${f((r() - 0.5) * 6)} 60 ${f((r() - 0.5) * 8)} ${f(110 + r() * 50)}`, 'none', 'stroke="#8c7a5a" stroke-width="3" opacity=".3"'); }
    for (const x of [176, 262, 344]) s += lumber(x, 0, 16, PH, '#c4a06c', r);
    s += lumber(cut + 2, 182, PW - cut - 2, 18, '#c4a06c', r, false);
    s += R(cut + 2, 0, PW - cut - 2, 16, '#e9e6df') + PATH(`M${cut + 2} 16 ` + Array.from({ length: 24 }, (_, i) => `L${f(cut + 2 + (i + 1) * (PW - cut - 2) / 24)} ${f(16 + (r() - 0.5) * 3)}`).join(' '), 'none', ST(0.8));
    // The valve's pipes, in the wall behind the tile.
    s += L(cut + 12, 16, cut + 12, 182, '#c27c4a', 3.4) + L(cut + 22, 120, cut + 22, 182, '#c27c4a', 3.4) + R(cut + 4, 88, 26, 18, '#b07a3a', ST(0.6)) + L(cut, 96, cut + 4, 96, '#b07a3a', 4);
    // The mold, heaviest low and around the valve.
    for (const [x, y, rad, n] of [[184, 150, 16, 30], [184, 96, 10, 14], [270, 168, 18, 34], [270, 120, 9, 12], [352, 160, 10, 16], [150, 120, 14, 22], [224, 176, 16, 26], [310, 186, 14, 22], [160, 186, 12, 18], [232, 64, 9, 10], [300, 92, 10, 12]]) s += moldAt(x, y, rad, r, n);
    return s;
  },
  // The roof's face with the shingles stripped from a patch: the decking dark and soft between the rafters, a sheet
  // broken through to the attic. Pitched as the house's roof is.
  decking(h, lv, r) {
    const c = huesOf(h), [[x0, y0], [xa, ya], [x1]] = layout(h).roof;
    const top = 16, eave = 170, hw = (eave - top) * ((x1 - x0) / 2) / (y0 - ya);
    const roofPts = [[180 - hw, eave], [180, top], [180 + hw, eave]];
    const base = lv.roof <= 1 ? shade(c.roof, 0.12) : lv.roof === 2 ? shade(c.roof, 0.06) : c.roof;
    let s = R(0, 0, PW, PH, '#cfe1ea') + E(60, 34, 30, 8, '#ffffff', 'opacity=".7"') + E(300, 26, 24, 7, '#ffffff', 'opacity=".6"');
    s += sidingDraw(-2, eave, PW + 4, PH - eave + 2, c.siding, 3, h.id + 3);
    const cid = id('rc');
    s += `<clipPath id="${cid}">${P(roofPts, '#000')}</clipPath>` + P(roofPts, base, ST(1.2)) + `<g clip-path="url(#${cid})">`;
    for (let y = eave - 7, k = 0; y > top; y -= 9, k++) {
      s += L(0, y, PW, y, shade(base, -0.25), 0.9);
      for (let x = (k % 2) * 9; x < PW; x += 18) s += L(x, y, x, y + 9, shade(base, -0.2), 0.6);
    }
    // The patch the roofer stripped: underlayment torn at its edge, then the decking.
    const patch = [[88, 92], [148, 66], [228, 74], [268, 104], [262, 150], [206, 164], [112, 162], [74, 132]];
    const pid = id('patch'), pd = ragged(patch, 6, r);
    s += PATH(pd, '#3f3f3f') + `<clipPath id="${pid}"><path d="${pd}" transform="translate(4 3) scale(.96)" transform-origin="170 115"/></clipPath><g clip-path="url(#${pid})">`;
    s += R(0, 0, PW, PH, '#c9a46a');
    for (let y = 70; y < PH; y += 46) s += L(0, y, PW, y, '#9a7a4c', 1.2);
    for (let y = 24, k = 0; y < PH; y += 46, k++) for (let x = (k % 2) * 48 + 20; x < PW; x += 96) s += L(x, y, x, y + 46, '#9a7a4c', 1.2);
    // Between the rafters it has given way: dark, sagging, soft.
    for (let x = 100; x < 280; x += 24) {
      s += L(x, 0, x, PH, '#8a6a44', 0.8, 'stroke-dasharray="1.5 4"');
      s += R(x + 4, 0, 16, PH, '#3e3024', `opacity="${f(0.12 + r() * 0.18)}"`);
    }
    for (let i = 0; i < 9; i++) s += E(100 + r() * 160, 80 + r() * 76, 10 + r() * 18, 6 + r() * 10, i % 2 ? '#5a4632' : '#3e3024', 'opacity=".75"');
    s += P([[178, 106], [200, 102], [214, 116], [206, 136], [182, 138], [172, 122]], '#1d1a16', ST(0.8)) + R(194, 102, 6, 36, '#b88f5c') + L(178, 106, 172, 122, '#7a5a3a', 1.6);
    s += '</g>' + PATH(pd, 'none', `stroke="${INK}" stroke-width=".9"`);
    // Torn shingle tabs along the top of the patch.
    for (let i = 0; i < 7; i++) { const x = 116 + i * 18, y = 66 + Math.abs(i - 2) * 3 + (i > 4 ? 6 : 0); s += P([[x, y - 6], [x + 12, y - 7], [x + 11, y + 1], [x + 1, y + 2]], shade(base, 0.08), ST(0.5)); }
    s += '</g>' + P(roofPts, 'none', ST(1.2)) + L(180 - hw, eave + 2, 180 + hw, eave + 2, '#bdb8ad', 3);
    return s;
  },
  // Inside the basement at the outside wall: the joist ends on their sill, the sill hollowed into galleries along the
  // grain, and mud tubes up the block from the floor. A screwdriver sinks into it.
  termite(h, lv, r) {
    const sy = 84, sh = 18;
    let s = R(0, 0, PW, 16, '#2f2822') + R(0, 16, PW, 8, '#b9955f', ST(0.6));
    s += lumber(0, 24, PW, sy - 24, '#a8804f', r, false);
    for (let x = 12; x < PW; x += 48) {
      const sag = x > 110 && x < 290 ? 2.5 : 0;
      s += R(x, 24 + sag, 12, sy - 24, '#b88f5c', ST(0.8)) + E(x + 6, 24 + sag + (sy - 24) / 2, 3, 12, 'none', 'stroke="#9a7448" stroke-width=".6"');
    }
    s += lumber(0, sy, PW, sh, '#c49a64', r, false);
    // The eaten length: hollowed into galleries along the grain, its bottom edge crumbled away.
    s += PATH(`M110 ${sy + 1} L292 ${sy + 1} L290 ${sy + sh} L270 ${sy + sh - 4} L252 ${sy + sh} L226 ${sy + sh - 5} L196 ${sy + sh} L168 ${sy + sh - 3} L140 ${sy + sh} L112 ${sy + sh - 4}Z`, '#3f2c1c', ST(0.6));
    for (let k = 0; k < 4; k++) {
      const y = sy + 3 + k * 3.4;
      s += PATH(`M${116 + k * 5} ${f(y)} ` + Array.from({ length: 10 }, () => `q8 ${f((r() - 0.5) * 2.4)} 16 0`).join(' '), 'none', 'stroke="#d9b98a" stroke-width="1.3" stroke-linecap="round"');
    }
    for (let i = 0; i < 9; i++) { const x = 118 + r() * 160; s += E(x, sy + 4 + r() * 8, 4 + r() * 6, 1.4, '#1a120a', 'opacity=".8"'); }
    s += blockWall(0, sy + sh, PW, 186 - sy - sh, BLOCK[lv.foundation]) + R(0, 186, PW, PH - 186, '#a39e94', ST(0.6));
    // Mud tubes from the floor to the sill, one branching, one broken open on its termites.
    const tube = d => PATH(d, 'none', 'stroke="#7d5f40" stroke-width="5" stroke-linecap="round"') + PATH(d, 'none', 'stroke="#a8845c" stroke-width="1.6" stroke-dasharray="1.5 3"');
    s += tube(`M138 186 q-4 -22 2 -40 q6 -20 0 -44`) + tube(`M140 140 q14 -16 12 -38`) + tube(`M232 186 q6 -24 -2 -48 q-6 -18 2 -36`) + tube(`M318 186 q-6 -20 0 -36`);
    s += R(312, 126, 12, 22, BLOCK[lv.foundation]) + tube(`M318 126 q4 -12 -2 -24`);
    for (const [x, y] of [[316, 134], [320, 140], [314, 144]]) s += E(x, y, 1.8, 0.9, '#efe6cf', 'stroke="#8a7a62" stroke-width=".3"');
    for (let i = 0; i < 24; i++) s += C(120 + r() * 170, 188 + r() * 8, 0.7 + r() * 0.8, '#6b4e32');
    // The screwdriver, sunk to its shaft.
    s += L(214, sy + 8, 236, sy + 40, '#9aa1a7', 2.2) + `<rect x="232" y="${sy + 36}" width="10" height="28" rx="3" fill="#e0b13a" ${ST(0.8)} transform="rotate(-34 237 ${sy + 50})"/>` + `<rect x="232" y="${sy + 52}" width="10" height="6" fill="#b3261e" transform="rotate(-34 237 ${sy + 50})"/>`;
    return s;
  },
  // From above: the carpet rolled back from the wall, and under it 9-by-9 tile, cracked here and there, one gone to
  // its black mastic.
  asbestos(h, lv, r) {
    const pal = [['#5f6b55', '#d9d0b8'], ['#3a3a38', '#d8d0bf'], ['#8a5a44', '#d9cdb4'], ['#6d7b86', '#dcd5c4']][Math.abs(h.id) % 4];
    const T = 30, y0 = 22;
    let s = R(0, 0, PW, 14, WALL[lv.paint]) + R(0, 14, PW, y0 - 14, lv.paint >= 3 ? '#f6f4ef' : '#7a5c42', ST(0.6));
    for (let y = y0, k = 0; y < PH; y += T, k++) for (let x = 0, j = 0; x < PW; x += T, j++) {
      const col = pal[(j + k) % 2];
      s += R(x, y, T, T, col, 'stroke="#2b2722" stroke-width=".7"');
      s += PATH(`M${f(x + 4 + r() * 8)} ${f(y + 4 + r() * 20)} q${f(6 + r() * 6)} ${f((r() - 0.5) * 8)} ${f(14 + r() * 8)} ${f((r() - 0.5) * 6)}`, 'none', `stroke="${shade(col, (j + k) % 2 ? -0.1 : 0.14)}" stroke-width="1.2" opacity=".7"`);
    }
    // One tile gone to its mastic, the trowel's ridges in it; a corner broken off another; a few cracked.
    s += R(2 * T, y0 + T, T, T, '#1e1b18');
    for (let i = 1; i < 6; i++) s += PATH(`M${2 * T + 1} ${y0 + T + i * 5} q7 -3 14 0 t14 0`, 'none', 'stroke="#3a352e" stroke-width=".8"');
    s += P([[T * 4, y0 + T * 3], [T * 4 + 14, y0 + T * 3], [T * 4, y0 + T * 3 + 11]], '#1e1b18');
    for (const [x, y] of [[T * 1, y0 + T * 3], [T * 3, y0], [T * 5, y0 + T * 4], [T * 0, y0 + T * 1]]) s += PATH(`M${x + 3} ${y + 5} l8 7 l-2 6 l9 6 l7 4`, 'none', 'stroke="#2b2722" stroke-width=".9"');
    // The tack strip where the carpet was, along the baseboard.
    s += R(0, y0 + 1, 214, 5, '#b58a5e', ST(0.4));
    for (let x = 6; x < 212; x += 8) s += C(x, y0 + 3.5, 0.8, '#55504a');
    // The carpet, still down at the right, its edge rolled back over its pad.
    const carpet = lv.floors <= 2 ? ['#8a6f55', '#8a6f55', '#b8a58a'][lv.floors] : '#a99c84';
    const e0 = 236, e1 = 176;
    s += P([[e0, y0], [PW, y0], [PW, PH], [e1, PH]], carpet, ST(0.8));
    for (let i = 0; i < 160; i++) { const y = y0 + r() * (PH - y0), x = e0 + (e1 - e0) * (y - y0) / (PH - y0) + 6 + r() * 190; if (x < PW) s += C(x, y, 0.7, shade(carpet, -0.15)); }
    if (lv.floors <= 1) for (let i = 0; i < 3; i++) s += E(270 + r() * 70, 60 + r() * 120, 14, 8, '#5d4a36', 'opacity=".35"');
    s += P([[e0 - 10, y0], [e0, y0], [e1, PH], [e1 - 10, PH]], '#d8c766', ST(0.5));
    s += P([[e0 - 30, y0], [e0 - 10, y0], [e1 - 10, PH], [e1 - 30, PH]], '#d6cba9', ST(0.8)) + L(e0 - 22, y0, e1 - 22, PH, '#efe7cf', 2) + L(e0 - 14, y0, e1 - 14, PH, '#b9ad8a', 1);
    s += E(e1 - 20, PH - 2, 10, 5, '#c4b894', ST(0.6)) + E(e1 - 20, PH - 2, 5, 2.4, '#a29672');
    return s;
  },
  // A room over its foundation with a corner sinking: the floor slopes so a marble rolls, the door has gone out of
  // square, the drywall has cracked from its corner, and the block below has a stepped crack along its mortar joints.
  settle(h, lv, r) {
    const fl = x => 90 + x * 0.05, tilt = Math.atan(0.05) * 180 / Math.PI;
    let s = R(0, 0, PW, 130, WALL[lv.paint]);
    // The door, its frame leaning with the house, the slab hanging true: a wedge of light at the top.
    const dx = 236, dw = 44, dh = 76, dy = fl(dx) - dh;
    s += `<g transform="rotate(${f(tilt)} ${dx} ${f(fl(dx))})">${R(dx - 5, dy - 5, dw + 10, dh + 5, lv.paint >= 3 ? '#f6f4ef' : '#7a5c42', ST(0.8))}${R(dx, dy, dw, dh, '#1f1a16')}</g>`;
    s += R(dx + 1, dy + 2.5, dw - 3, dh - 3, ['#4a4036', '#d8ceb6', '#c49a6c', '#f3f1ec', '#f3f1ec', '#f3f1ec'][lv.paint], ST(0.6)) + C(dx + dw - 8, dy + dh * 0.55, 1.6, '#999');
    s += PATH(`M${dx - 5} ${f(dy - 4)} l-10 -12 l-4 -8 l-12 -10 l-6 -14`, 'none', 'stroke="#6b6152" stroke-width="1"');
    // The floor, its joists and the level and marble on it.
    s += P([[0, fl(0)], [PW, fl(PW)], [PW, fl(PW) + 7], [0, fl(0) + 7]], FLOOR[lv.floors], ST(0.8));
    s += P([[0, fl(0) - 4], [dx - 5, fl(dx - 5) - 4], [dx - 5, fl(dx - 5)], [0, fl(0)]], lv.paint >= 3 ? '#f6f4ef' : '#7a5c42');
    s += P([[0, fl(0) + 7], [PW, fl(PW) + 7], [PW, fl(PW) + 20], [0, fl(0) + 20]], '#b88f5c', ST(0.8));
    s += `<g transform="rotate(${f(tilt)} 40 ${f(fl(40))})">${R(40, fl(40) - 8, 84, 8, '#e0b13a', ST(0.8))}${R(76, fl(40) - 7, 14, 6, '#d8ecd0', ST(0.4))}${E(79.5, fl(40) - 4, 2.6, 2, '#fff')}${L(81, fl(40) - 7, 81, fl(40) - 1, INK, 0.4)}${L(85, fl(40) - 7, 85, fl(40) - 1, INK, 0.4)}</g>`;
    s += C(168, fl(168) - 4.4, 4.4, '#3d7ab8', ST(0.6)) + C(166.6, fl(168) - 5.8, 1.2, '#cfe3f5');
    for (const k of [0, 1, 2]) s += PATH(`M${150 - k * 7} ${f(fl(150 - k * 7) - 8 + k)} q3 4 0 7`, 'none', `stroke="${INK}" stroke-width=".7" opacity="${f(0.7 - k * 0.2)}"`);
    // The foundation: block in courses, the right side dropped along a crack stepping down the mortar joints.
    const top = fl(0) + 20, bw = 36, bh = 18, drop = 4, col = BLOCK[lv.foundation];
    const fid = id('fnd');
    s += `<clipPath id="${fid}">${P([[0, top], [PW, fl(PW) + 20], [PW, 190], [0, 190]], '#000')}</clipPath><g clip-path="url(#${fid})">${R(0, top - 20, PW, 120, shade(col, -0.2))}`;
    const crackAt = k => 262 - k * bw / 2;
    for (let k = 0, y = top - 12; y < 190; k++, y += bh) {
      for (let x = (k % 2 ? -bw / 2 : 0); x < PW; x += bw) {
        const sunk = x >= crackAt(k) - 0.5;
        s += R(x + 0.8 + (sunk ? 1.5 : 0), y + 0.8 + (sunk ? drop : 0), bw - 1.6, bh - 1.6, col);
      }
    }
    let crack = '';
    for (let k = 0, y = top - 12; y < 190; k++, y += bh) {
      const w = Math.max(0.8, 3.2 - k * 0.5);
      crack += L(crackAt(k) + 0.5, y + drop / 2, crackAt(k) + 0.5, y + bh + drop / 2, '#1f1a16', w) + L(crackAt(k) + 0.5, y + bh + drop / 2, crackAt(k + 1) + 0.5, y + bh + drop / 2, '#1f1a16', w * 0.8);
    }
    s += crack + '</g>' + R(0, 190, PW, 10, '#a39e94', ST(0.6));
    return s;
  },
  // The basement after the first heavy rain: a line on the block two inches up, the wall dark below it, water still
  // standing on the floor, coming in at the wall's foot, and a box gone soft at the bottom.
  water(h, lv, r) {
    const col = BLOCK[lv.foundation], fy = 160;
    let s = blockWall(0, 0, PW, fy, col) + joistsTop();
    s += R(36, 18, 70, 30, '#f3f1ec', ST(0.8)) + R(40, 22, 62, 22, '#9fb2b8') + L(71, 22, 71, 44, '#f3f1ec', 1.4);
    for (const x of [46, 62, 88]) s += PATH(`M${x} 48 q-3 30 2 60 q3 20 -1 ${fy - 108 - 4}`, 'none', 'stroke="#5c6f78" stroke-width="2.4" opacity=".35"');
    // Wet below the line, a crust above it.
    const line = Array.from({ length: 19 }, (_, i) => [i * 20, 146 + (r() - 0.5) * 4]);
    s += P([...line, [PW, 146], [PW, fy], [0, fy]], shade(col, -0.22), 'opacity=".85"');
    s += PATH(`M${line.map(([x, y]) => `${x} ${f(y)}`).join(' L')} L${PW} 146`, 'none', 'stroke="#5d5546" stroke-width="1.6"');
    for (let i = 0; i < 40; i++) s += C(r() * PW, 142 + r() * 3, 0.8 + r() * 1.2, '#f1efe6', 'opacity=".85"');
    s += R(0, fy, PW, PH - fy, '#a39e94') + L(0, fy, PW, fy, INK, 1);
    // The water on the floor, and where it's coming in.
    s += PATH(`M0 ${fy + 2} L340 ${fy + 2} Q356 ${fy + 12} 330 ${fy + 22} Q250 ${fy + 34} 160 ${fy + 30} Q60 ${fy + 38} 0 ${fy + 26}Z`, '#6d9fc4', 'opacity=".8"');
    for (const [x, y, rx] of [[110, fy + 16, 26], [220, fy + 18, 34], [300, fy + 12, 18]]) s += E(x, y, rx, rx * 0.16, 'none', 'stroke="#cfe3ef" stroke-width=".9" opacity=".9"') + E(x, y, rx * 0.5, rx * 0.08, 'none', 'stroke="#cfe3ef" stroke-width=".7" opacity=".8"');
    s += L(30, fy + 8, 90, fy + 8, '#e3f0f7', 1.6, 'opacity=".7"') + L(180, fy + 24, 250, fy + 24, '#e3f0f7', 1.4, 'opacity=".6"');
    for (const x of [64, 158, 248]) s += PATH(`M${x} ${fy - 14} q-2 8 0 14`, 'none', 'stroke="#4f86b0" stroke-width="2.2" stroke-linecap="round"');
    // The box, soaked up from the bottom.
    s += P([[262, 104], [330, 104], [332, fy + 12], [262, fy + 14]], '#c49a64', ST(0.9)) + P([[262, 142], [331.4, 140], [332, fy + 12], [262, fy + 14]], '#8f6a3e', 'opacity=".85"');
    s += L(262, 104, 330, 104, INK, 1) + R(290, 104, 12, 22, '#d9c7a0', 'opacity=".8"') + PATH(`M330 140 q6 10 2 ${fy + 12 - 140}`, 'none', ST(0.8));
    return s;
  },
  // The furnace with its burner door off: the heat exchanger's sections, one cracked with soot around it, a burner's
  // flame rolling out yellow, and the red tag the technician hung on the gas line.
  hx(h, lv, r) {
    let s = blockWall(0, 0, PW, 182, BLOCK[lv.foundation]) + R(0, 182, PW, PH - 182, '#a39e94', ST(0.6));
    const col = ['#8a6a4a', '#8e8a80', '#d9cfb8', '#d9cfb8', '#f2f1ee', '#e9eaec'][lv.hvac];
    const x0 = 96, w = 148;
    s += R(x0 + 50, 0, 26, 26, '#b9b6ae', ST(0.7)) + L(x0 + 50, 12, x0 + 76, 12, '#9a978e', 0.8);
    s += R(x0, 24, w, 160, col, ST(1.2)) + R(x0 + 8, 34, w - 16, 112, '#2a2622', ST(0.8));
    s += R(x0 + 8, 152, w - 16, 26, shade(col, -0.08), ST(0.6));
    for (let i = 0; i < 4; i++) s += L(x0 + 24, 158 + i * 5, x0 + w - 24, 158 + i * 5, shade(col, -0.25), 1);
    // The heat exchanger: four sections, the second cracked down its face.
    for (let i = 0; i < 4; i++) {
      const x = x0 + 16 + i * 30;
      s += R(x, 40, 26, 78, '#7d8287', ST(0.8) + ' rx="11"') + R(x + 4, 92, 18, 24, '#5a4a3e', 'rx="8" opacity=".6"') + L(x + 13, 44, x + 13, 114, '#686d72', 0.8);
    }
    const cx = x0 + 16 + 30 + 13;
    s += E(cx, 82, 14, 26, '#141210', 'opacity=".45"') + PATH(`M${cx - 3} 52 l4 9 l-3 7 l5 9 l-3 8 l4 10 l-2 7`, 'none', 'stroke="#f08a3a" stroke-width="2.6" opacity=".55"') + PATH(`M${cx - 3} 52 l4 9 l-3 7 l5 9 l-3 8 l4 10 l-2 7`, 'none', 'stroke="#0d0b09" stroke-width="1.6"');
    // The burners and their flames: blue, but yellow and lazy under the crack.
    s += R(x0 + 12, 134, w - 24, 6, '#9a9a94', ST(0.6));
    for (let i = 0; i < 4; i++) {
      const x = x0 + 29 + i * 30, lazy = i === 1;
      s += R(x - 4, 124, 8, 10, '#6f6f6a', ST(0.5));
      s += lazy ? PATH(`M${x - 5} 124 q-6 -8 2 -16 q2 6 6 2 q4 8 -2 14z`, '#f2c230', 'opacity=".9"') + PATH(`M${x - 2} 124 q-2 -5 1 -9 q2 4 3 2 q1 5 -1 7z`, '#f08a3a')
        : PATH(`M${x - 4} 124 q0 -8 4 -14 q4 6 4 14z`, '#4f86d8', 'opacity=".9"') + PATH(`M${x - 2} 124 q0 -4 2 -8 q2 4 2 8z`, '#9cc3f2');
    }
    // The gas valve and line, and the tag on it.
    s += R(x0 + w - 44, 138, 26, 12, '#3a3a3a', ST(0.6)) + L(x0 + w - 18, 144, PW, 144, '#2b2b2b', 5) + R(300, 136, 6, 16, '#e0b13a', ST(0.6));
    s += L(278, 146, 284, 158, '#efe9dc', 0.8);
    s += P([[266, 162], [304, 158], [308, 196], [270, 200]], '#c0392b', ST(0.8)) + C(282, 162, 2, '#efe9dc', ST(0.4));
    s += `<g transform="rotate(-5 287 180)">${label(287, 174, 7, 'DANGER')}${label(287, 190, 13, 'CO')}</g>`;
    return s;
  },
};
export const PROBLEMS = Object.keys(PROBLEM);
// One hidden problem, drawn. opts.label: what it says to a screen reader (the problem's name); opts.decorative: no
// role, for a picture beside its own name (the inspection report's).
export function problem(h, lv, iid, opts = {}) {
  const draw = PROBLEM[iid];
  if (!draw) return '';
  const r = rnd(h.id * 53 + PROBLEMS.indexOf(iid) * 7 + 3);
  const a11y = opts.decorative ? 'aria-hidden="true"' : `role="img" aria-label="${esc(opts.label || ISSUES[iid]?.name || iid)}"`;
  return seal(`<svg viewBox="0 0 ${PW} ${PH}" xmlns="http://www.w3.org/2000/svg" class="art problem" ${a11y}>${draw(h, lv, r)}</svg>`);
}

export function issueList(d, areaFilter) {
  return Object.entries(d.issues || {}).filter(([, s]) => ['known', 'found', 'patched'].includes(s.state) && s.decided !== false)
    .map(([iid, s]) => ({ iid, area: ISSUES[iid].area, name: ISSUES[iid].name + (s.state === 'patched' ? ' (patched)' : '') }))
    .filter(x => !areaFilter || x.area === areaFilter);
}
