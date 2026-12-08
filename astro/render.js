// Still-image renderer for birth charts.
//
// Takes the object returned by computeChart() and returns SVG markup for one
// of five portrait stills (1080 x 1350): wheel, big-three, planets, aspects,
// balance. Pure string building, so it runs in the browser and in Node.

import { SIGNS, norm360 } from './birthchart.js';

export const WIDTH = 1080;
export const HEIGHT = 1350;
export const STILLS = ['wheel', 'big-three', 'planets', 'aspects', 'balance'];

const SERIF = "Charter, 'Bitstream Charter', Georgia, 'Times New Roman', serif";
const SANS = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";

export const THEMES = {
  midnight: {
    bg: '#0E1220', panel: '#161B2E', line: '#2C3454', ink: '#EDE7DA', muted: '#8E94AD', accent: '#D9B36C',
    fire: '#F0704A', earth: '#8DB86B', air: '#F2CE6B', water: '#5CB4DE',
    conjunction: '#D9B36C', sextile: '#7FD1B9', square: '#E8608A', trine: '#5CB4DE', opposition: '#F0704A',
  },
  paper: {
    bg: '#F5F0E6', panel: '#ECE5D7', line: '#CFC6B4', ink: '#1E2233', muted: '#6F6A5F', accent: '#9C6B1E',
    fire: '#C8441F', earth: '#4F7A34', air: '#A47F12', water: '#1F6E99',
    conjunction: '#9C6B1E', sextile: '#1E8A72', square: '#B8325C', trine: '#1F6E99', opposition: '#C8441F',
  },
};

const ELEMENTS = ['fire', 'earth', 'air', 'water'];
const MODES = ['cardinal', 'fixed', 'mutable'];
const elementOf = (signIndex) => ELEMENTS[signIndex % 4];
const modeOf = (signIndex) => MODES[signIndex % 3];

// Monoline glyphs drawn on a 24 x 24 grid.
const GLYPHS = {
  Aries: '<path d="M12 21V10C12 5 8 3 5.5 5C4 6.5 4.5 9 6 9.5M12 10C12 5 16 3 18.5 5C20 6.5 19.5 9 18 9.5"/>',
  Taurus: '<circle cx="12" cy="15" r="5"/><path d="M5 4C6 9 9 10 12 10C15 10 18 9 19 4"/>',
  Gemini: '<path d="M6 4C10 6 14 6 18 4M6 20C10 18 14 18 18 20M9 5.3V18.7M15 5.3V18.7"/>',
  Cancer: '<circle cx="7.5" cy="9.5" r="2.5"/><path d="M5 8C7 4 16 4 20 8"/><circle cx="16.5" cy="14.5" r="2.5"/><path d="M19 16C17 20 8 20 4 16"/>',
  Leo: '<circle cx="8" cy="14" r="3"/><path d="M11 14C11 9 7 8 8 5.5C9 2.5 16 2.5 16 8C16 12 13 16 14.5 19C15.3 20.6 17.5 20.5 18.5 19"/>',
  Virgo: '<path d="M4 6C5.5 5 6.5 6 6.5 8V19M6.5 8C7.5 5.5 10.5 5.5 10.5 8V19M10.5 8C11.5 5.5 14.5 5.5 14.5 8V17C14.5 20 17 21 19 22M14.5 11C17 8.5 20 10 19.5 13C19 16 16 18.5 13 20"/>',
  Libra: '<path d="M4 20H20M4 16H9C6.5 13.5 7 8 12 8C17 8 17.5 13.5 15 16H20"/>',
  Scorpio: '<path d="M4 6C5.5 5 6.5 6 6.5 8V19M6.5 8C7.5 5.5 10.5 5.5 10.5 8V19M10.5 8C11.5 5.5 14.5 5.5 14.5 8V17C14.5 19.5 16.5 20 20 19M17.8 16.8L20 19L17.6 21"/>',
  Sagittarius: '<path d="M5 19L19 5M12 5H19V12M7 11L13 17"/>',
  Capricorn: '<path d="M4 6C6 6 7 8 7 10V17M7 10C7 7 9 5.5 11 6.5C13 7.5 13 10 13 12V17C13 20 11 21.5 9.5 21M13 16C13 13.5 18 13 18.5 16.5C19 20 14.5 20.5 13 17.5"/>',
  Aquarius: '<path d="M3 10L6.5 7L10 10L13.5 7L17 10L20.5 7M3 16L6.5 13L10 16L13.5 13L17 16L20.5 13"/>',
  Pisces: '<path d="M6 4C10 8 10 16 6 20M18 4C14 8 14 16 18 20M4 12H20"/>',
  Sun: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  Moon: '<path d="M15 3.5A8.5 8.5 0 1 0 15 20.5A10 10 0 0 1 15 3.5Z"/>',
  Mercury: '<circle cx="12" cy="11" r="4"/><path d="M12 15V22M9 19H15M7.5 3C7.5 6 9.5 7 12 7C14.5 7 16.5 6 16.5 3"/>',
  Venus: '<circle cx="12" cy="9" r="5"/><path d="M12 14V22M8.5 18.5H15.5"/>',
  Mars: '<circle cx="10" cy="14" r="5.5"/><path d="M14 10L20 4M15 4H20V9"/>',
  Jupiter: '<path d="M5 7C7 4 12 4.5 12 8.5C12 12 8 14 5 16H19M16 5V21"/>',
  Saturn: '<path d="M7 3V16M4 6.5H11M7 11C9 8 15 8 15 12.5C15 16 12 17 13 20C13.5 21.5 15.5 21.5 16.5 20"/>',
  Uranus: '<circle cx="12" cy="19" r="2.5"/><path d="M12 16.5V4M6 4V13M18 4V13M6 8.5H18"/>',
  Neptune: '<path d="M5 4C5 12 8 13 12 13C16 13 19 12 19 4M12 4V22M8.5 18H15.5"/>',
  Pluto: '<path d="M7 4V21M7 4H12C17 4 17 12 12 12H7M7 21H16"/>',
  'North Node': '<path d="M8 17C4 11 6 4 12 4C18 4 20 11 16 17"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="19" r="2"/>',
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (n) => Number(n.toFixed(2));

function glyph(name, x, y, size, color, weight = 1.6) {
  const s = size / 24;
  return `<g transform="translate(${f(x - size / 2)} ${f(y - size / 2)}) scale(${f(s)})" color="${color}" fill="none" `
    + `stroke="${color}" stroke-width="${f(weight / s)}" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name]}</g>`;
}

function text(x, y, content, { size = 24, fill, family = SANS, weight = 400, anchor = 'start', spacing = 0, opacity = 1, halo } = {}) {
  return `<text x="${f(x)}" y="${f(y)}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" `
    + `text-anchor="${anchor}"${halo ? ` stroke="${halo}" stroke-width="6" stroke-linejoin="round" paint-order="stroke"` : ''}${spacing ? ` letter-spacing="${spacing}"` : ''}${opacity < 1 ? ` opacity="${opacity}"` : ''}>${esc(content)}</text>`;
}

const degLabel = (p) => `${p.degree}°${String(p.minute).padStart(2, '0')}′`;

/** Small mark for an aspect type, centred on (x, y). */
function aspectMark(type, x, y, r, color) {
  const a = `stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"`;
  switch (type) {
    case 'conjunction': return `<circle cx="${x}" cy="${y}" r="${f(r * 0.45)}" fill="${color}"/>`;
    case 'opposition': return `<path d="M${f(x - r)} ${f(y + r * 0.6)}L${f(x + r)} ${f(y - r * 0.6)}" ${a}/>`
      + `<circle cx="${f(x - r)}" cy="${f(y + r * 0.6)}" r="${f(r * 0.3)}" fill="${color}"/><circle cx="${f(x + r)}" cy="${f(y - r * 0.6)}" r="${f(r * 0.3)}" fill="${color}"/>`;
    case 'square': return `<rect x="${f(x - r * 0.8)}" y="${f(y - r * 0.8)}" width="${f(r * 1.6)}" height="${f(r * 1.6)}" ${a}/>`;
    case 'trine': return `<path d="M${x} ${f(y - r)}L${f(x + r)} ${f(y + r * 0.75)}H${f(x - r)}Z" ${a}/>`;
    default: return [0, 60, 120].map((d) => {
      const c = Math.cos(d * Math.PI / 180) * r, s = Math.sin(d * Math.PI / 180) * r;
      return `<path d="M${f(x - c)} ${f(y - s)}L${f(x + c)} ${f(y + s)}" ${a}/>`;
    }).join('');
  }
}

/** Shared frame: background, header and small print. */
function frame(theme, meta, label, body) {
  const t = theme;
  const details = [meta.date, meta.time, meta.place].filter(Boolean).join('  ·  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">`
    + `<rect width="${WIDTH}" height="${HEIGHT}" fill="${t.bg}"/>`
    + text(72, 92, label.toUpperCase(), { size: 20, fill: t.accent, weight: 600, spacing: 5 })
    + text(72, 152, meta.name || 'Birth chart', { size: 54, fill: t.ink, family: SERIF })
    + text(72, 194, details, { size: 22, fill: t.muted })
    + `<path d="M72 222H${WIDTH - 72}" stroke="${t.line}" stroke-width="1.5"/>`
    + body
    + text(WIDTH - 72, HEIGHT - 40, meta.smallPrint || '', { size: 17, fill: t.muted, anchor: 'end', opacity: 0.8 })
    + '</svg>';
}

/** Spread display angles apart so neighbouring glyphs do not overlap. */
function spread(longitudes, minGap) {
  const order = longitudes.map((lon, i) => ({ i, lon })).sort((a, b) => a.lon - b.lon);
  const pos = order.map((o) => o.lon);
  const n = pos.length;
  for (let pass = 0; pass < 200; pass++) {
    let moved = false;
    for (let k = 0; k < n; k++) {
      const next = (k + 1) % n;
      const gap = norm360(pos[next] - pos[k]);
      if (n > 1 && gap < minGap) {
        const push = (minGap - gap) / 2;
        pos[k] -= push;
        pos[next] += push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  const out = [];
  order.forEach((o, k) => { out[o.i] = pos[k]; });
  return out;
}

function wheel(chart, t) {
  const cx = WIDTH / 2, cy = 716;
  const R = { outer: 450, sign: 390, planet: 338, degree: 294, house: 262, number: 244, aspect: 226 };
  const asc = chart.angles.ascendant.longitude;
  // Ascendant at nine o'clock; longitudes increase counter-clockwise.
  const at = (lon, r) => {
    const a = (180 + lon - asc) * Math.PI / 180;
    return [f(cx + r * Math.cos(a)), f(cy - r * Math.sin(a))];
  };
  const arc = (from, to, r, sweep) => {
    const [x, y] = at(to, r);
    return `A${r} ${r} 0 0 ${sweep} ${x} ${y}`;
  };
  let s = '';

  // Sign band: twelve separated segments tinted by element.
  SIGNS.forEach((sign, i) => {
    const a0 = i * 30 + 0.7, a1 = i * 30 + 29.3;
    const color = t[elementOf(i)];
    const [x0, y0] = at(a0, R.outer), [x1, y1] = at(a1, R.sign);
    s += `<path d="M${x0} ${y0}${arc(a0, a1, R.outer, 0)}L${x1} ${y1}${arc(a1, a0, R.sign, 1)}Z" fill="${color}" fill-opacity="0.13" stroke="${color}" stroke-opacity="0.55" stroke-width="1.2"/>`;
    const [gx, gy] = at(i * 30 + 15, (R.outer + R.sign) / 2);
    s += glyph(sign, gx, gy, 32, color, 1.9);
  });

  // Degree ticks.
  for (let d = 0; d < 360; d++) {
    const len = d % 10 === 0 ? 13 : d % 5 === 0 ? 9 : 5;
    const [x0, y0] = at(d, R.sign - 4), [x1, y1] = at(d, R.sign - 4 - len);
    s += `<path d="M${x0} ${y0}L${x1} ${y1}" stroke="${t.muted}" stroke-opacity="${d % 5 === 0 ? 0.8 : 0.4}" stroke-width="1"/>`;
  }

  // Houses.
  s += `<circle cx="${cx}" cy="${cy}" r="${R.house}" fill="none" stroke="${t.line}" stroke-width="1.5"/>`;
  s += `<circle cx="${cx}" cy="${cy}" r="${R.aspect}" fill="${t.panel}" stroke="${t.line}" stroke-width="1.5"/>`;
  chart.houses.forEach((h, i) => {
    const angular = i % 3 === 0;
    const [x0, y0] = at(h.longitude, R.aspect), [x1, y1] = at(h.longitude, angular ? R.sign - 2 : R.sign - 20);
    s += `<path d="M${x0} ${y0}L${x1} ${y1}" stroke="${angular ? t.accent : t.line}" stroke-width="${angular ? 2.4 : 1.3}"/>`;
    const width = norm360(chart.houses[(i + 1) % 12].longitude - h.longitude);
    const [nx, ny] = at(h.longitude + width / 2, R.number);
    s += text(nx, ny + 6, i + 1, { size: 17, fill: t.muted, anchor: 'middle', weight: 500 });
  });
  [['AC', chart.angles.ascendant], ['MC', chart.angles.midheaven], ['DC', chart.angles.descendant], ['IC', chart.angles.imumCoeli]]
    .forEach(([label, angle]) => {
      const [x, y] = at(angle.longitude, R.outer + 26);
      s += text(x, y + 7, label, { size: 19, fill: t.accent, anchor: 'middle', weight: 700, spacing: 1 });
    });

  // Aspects: chords bowed toward the centre.
  const lonOf = Object.fromEntries(chart.bodies.map((b) => [b.name, b.longitude]));
  for (const a of chart.aspects) {
    if (!(a.a in lonOf) || !(a.b in lonOf) || a.type === 'conjunction') continue;
    const [x0, y0] = at(lonOf[a.a], R.aspect - 8), [x1, y1] = at(lonOf[a.b], R.aspect - 8);
    const mx = cx + ((x0 + x1) / 2 - cx) * 0.45, my = cy + ((y0 + y1) / 2 - cy) * 0.45;
    const strength = 1 - a.orb / 9;
    s += `<path d="M${x0} ${y0}Q${f(mx)} ${f(my)} ${x1} ${y1}" fill="none" stroke="${t[a.type]}" stroke-width="${f(0.8 + strength * 2)}" stroke-opacity="${f(0.35 + strength * 0.6)}" stroke-linecap="round"/>`;
  }
  chart.bodies.forEach((b) => {
    const [x, y] = at(b.longitude, R.aspect - 8);
    s += `<circle cx="${x}" cy="${y}" r="3.5" fill="${t.ink}"/>`;
  });

  // Planets, fanned out where crowded, each tied back to its true degree.
  const shown = spread(chart.bodies.map((b) => b.longitude), 9.5);
  chart.bodies.forEach((b, i) => {
    const color = t[elementOf(b.signIndex)];
    const [tx0, ty0] = at(b.longitude, R.sign - 4), [tx1, ty1] = at(b.longitude, R.sign - 22);
    const [lx, ly] = at(shown[i], R.planet + 24);
    s += `<path d="M${tx0} ${ty0}L${tx1} ${ty1}L${lx} ${ly}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
    const [px, py] = at(shown[i], R.planet);
    s += `<circle cx="${px}" cy="${py}" r="21" fill="${t.bg}" stroke="${color}" stroke-opacity="0.5" stroke-width="1.2"/>`;
    s += glyph(b.name, px, py, 28, t.ink, 1.8);
    const [dx, dy] = at(shown[i], R.degree);
    s += text(dx, dy + 6, `${b.degree}°`, { size: 16, fill: t.muted, anchor: 'middle', weight: 500, halo: t.bg });
    if (b.retrograde && b.name !== 'North Node') {
      const [rx, ry] = at(shown[i], R.degree - 19);
      s += text(rx, ry + 5, 'R', { size: 13, fill: t.accent, anchor: 'middle', weight: 700, halo: t.bg });
    }
  });

  // Footer: the big three.
  const sun = chart.bodies.find((b) => b.name === 'Sun'), moon = chart.bodies.find((b) => b.name === 'Moon');
  [['Sun', 'Sun', sun], ['Moon', 'Moon', moon], ['Rising', null, chart.angles.ascendant]].forEach(([label, icon, p], i) => {
    const x = 72 + i * 312;
    s += glyph(icon || p.sign, x + 22, 1252, 40, t[elementOf(p.signIndex)], 1.9);
    s += text(x + 58, 1243, label.toUpperCase(), { size: 15, fill: t.muted, weight: 600, spacing: 3 });
    s += text(x + 58, 1272, `${p.sign} ${degLabel(p)}`, { size: 25, fill: t.ink, family: SERIF });
  });
  return s;
}

function bigThree(chart, t) {
  const sun = chart.bodies.find((b) => b.name === 'Sun'), moon = chart.bodies.find((b) => b.name === 'Moon');
  const rows = [
    ['Sun', 'Sun', sun, `House ${sun.house}`],
    ['Moon', 'Moon', moon, `House ${moon.house}`],
    ['Rising', null, chart.angles.ascendant, 'Ascendant'],
  ];
  return rows.map(([label, icon, p, note], i) => {
    const y = 262 + i * 338, color = t[elementOf(p.signIndex)];
    return `<rect x="72" y="${y}" width="936" height="306" rx="28" fill="${t.panel}" stroke="${t.line}" stroke-width="1.5"/>`
      + `<rect x="72" y="${y + 40}" width="6" height="226" rx="3" fill="${color}"/>`
      + glyph(icon || p.sign, 196, y + 153, 150, color, 2.6)
      + text(330, y + 92, label.toUpperCase(), { size: 22, fill: t.muted, weight: 600, spacing: 6 })
      + text(330, y + 180, p.sign, { size: 88, fill: t.ink, family: SERIF })
      + text(330, y + 236, `${degLabel(p)}  ·  ${note}  ·  ${elementOf(p.signIndex)} / ${modeOf(p.signIndex)}`, { size: 24, fill: t.muted })
      + (icon ? glyph(p.sign, 936, y + 80, 44, color, 1.9) : '');
  }).join('');
}

function planets(chart, t) {
  const rows = [
    ...chart.bodies.map((b) => ({ ...b, icon: b.name })),
    { ...chart.angles.ascendant, name: 'Ascendant', tag: 'AC' },
    { ...chart.angles.midheaven, name: 'Midheaven', tag: 'MC' },
  ];
  const top = 262, step = 76;
  let s = ['', 'BODY', 'SIGN', 'DEGREE', 'HOUSE'].map((h, i) =>
    text([0, 150, 470, 760, 1008][i], top, h, { size: 15, fill: t.muted, weight: 600, spacing: 3, anchor: i === 4 ? 'end' : 'start' })).join('');
  rows.forEach((r, i) => {
    const y = top + 62 + i * step, color = t[elementOf(r.signIndex)];
    s += `<path d="M72 ${y - 46}H1008" stroke="${t.line}" stroke-width="1"/>`;
    s += r.icon ? glyph(r.icon, 100, y - 9, 38, t.ink, 1.8)
      : text(100, y, r.tag, { size: 21, fill: t.accent, weight: 700, anchor: 'middle' });
    s += text(150, y, r.name, { size: 28, fill: t.ink, family: SERIF });
    s += glyph(r.sign, 440, y - 9, 30, color, 1.9) + text(470, y, r.sign, { size: 26, fill: color, weight: 500 });
    s += text(760, y, degLabel(r), { size: 26, fill: t.ink });
    if (r.retrograde && r.name !== 'North Node') s += text(872, y, 'R', { size: 20, fill: t.accent, weight: 700 });
    if (r.house) s += text(1008, y, r.house, { size: 26, fill: t.muted, anchor: 'end' });
  });
  return s;
}

function aspects(chart, t) {
  const names = chart.bodies.map((b) => b.name);
  const n = names.length, cell = 74, left = 150, top = 300;
  const find = (a, b) => chart.aspects.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  let s = '';
  for (let row = 1; row < n; row++) {
    const y = top + (row - 1) * cell;
    s += glyph(names[row], left - 44, y + cell / 2, 32, t.ink, 1.8);
    for (let col = 0; col < row; col++) {
      const x = left + col * cell, a = find(names[row], names[col]);
      s += `<rect x="${x + 3}" y="${y + 3}" width="${cell - 6}" height="${cell - 6}" rx="12" fill="${a ? t[a.type] : t.panel}" fill-opacity="${a ? 0.16 : 1}" stroke="${a ? t[a.type] : t.line}" stroke-opacity="${a ? 0.7 : 1}" stroke-width="1.2"/>`;
      if (a) {
        s += aspectMark(a.type, x + cell / 2, y + cell / 2 - 8, 11, t[a.type]);
        s += text(x + cell / 2, y + cell - 13, `${a.orb.toFixed(1)}°`, { size: 13, fill: t.muted, anchor: 'middle' });
      }
    }
    s += glyph(names[row - 1], left + (row - 1) * cell + cell / 2, y - 26, 32, t.ink, 1.8);
  }
  ['conjunction', 'sextile', 'square', 'trine', 'opposition'].forEach((type, i) => {
    const x = 72 + i * 192, y = 1150, count = chart.aspects.filter((a) => a.type === type && names.includes(a.a) && names.includes(a.b)).length;
    s += aspectMark(type, x + 14, y, 11, t[type]);
    s += text(x + 38, y + 7, type, { size: 19, fill: t.ink });
    s += text(x + 38, y + 34, `${count} in chart`, { size: 15, fill: t.muted });
  });
  s += text(72, 1250, 'Numbers show the orb: how far each aspect is from exact.', { size: 19, fill: t.muted });
  return s;
}

function balance(chart, t) {
  const bodies = chart.bodies.filter((b) => b.name !== 'North Node');
  const section = (title, keys, pick, colorOf, y0) => {
    let s = text(72, y0, title.toUpperCase(), { size: 18, fill: t.muted, weight: 600, spacing: 5 });
    keys.forEach((key, i) => {
      const y = y0 + 34 + i * 116, members = bodies.filter((b) => pick(b.signIndex) === key), color = colorOf(key);
      const width = 880 * (members.length / bodies.length);
      s += `<rect x="72" y="${y}" width="936" height="88" rx="20" fill="${t.panel}" stroke="${t.line}" stroke-width="1.2"/>`;
      s += `<rect x="100" y="${y + 72}" width="880" height="5" rx="2.5" fill="${t.line}"/>`;
      if (width) s += `<rect x="100" y="${y + 72}" width="${f(width)}" height="5" rx="2.5" fill="${color}"/>`;
      s += text(100, y + 48, key[0].toUpperCase() + key.slice(1), { size: 30, fill: t.ink, family: SERIF });
      members.forEach((b, k) => { s += glyph(b.name, 300 + k * 52, y + 36, 32, t.ink, 1.8); });
      s += text(980, y + 52, members.length, { size: 38, fill: color, weight: 600, anchor: 'end' });
    });
    return s;
  };
  return section('Elements', ELEMENTS, elementOf, (k) => t[k], 280)
    + section('Modes', MODES, modeOf, () => t.accent, 800)
    + text(72, 1250, 'Counted across the ten planets, Sun to Pluto.', { size: 19, fill: t.muted });
}

const BUILDERS = {
  wheel: ['Natal chart', wheel],
  'big-three': ['The big three', bigThree],
  planets: ['Planet positions', planets],
  aspects: ['Aspects', aspects],
  balance: ['Elements and modes', balance],
};

/**
 * Render one still as an SVG string.
 *
 * @param {object} chart   Result of computeChart().
 * @param {string} kind    One of STILLS.
 * @param {object} [options]
 * @param {string} [options.theme]  'midnight' (default) or 'paper'.
 * @param {string} [options.name]   Heading, usually the person's name.
 * @param {string} [options.date]   Birth date as it should be printed.
 * @param {string} [options.time]   Birth time as it should be printed.
 * @param {string} [options.place]  Birthplace as it should be printed.
 */
export function renderStill(chart, kind, options = {}) {
  const builder = BUILDERS[kind];
  if (!builder) throw new Error(`Unknown still: ${kind}`);
  const theme = THEMES[options.theme || 'midnight'];
  if (!theme) throw new Error(`Unknown theme: ${options.theme}`);
  const system = { placidus: 'Placidus', 'whole-sign': 'Whole-sign', equal: 'Equal' }[chart.houseSystem];
  const meta = { ...options, smallPrint: `${system} houses  ·  tropical zodiac` };
  return frame(theme, meta, builder[0], builder[1](chart, theme));
}
