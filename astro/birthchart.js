// Birth chart (natal chart) calculation.
//
// Tropical zodiac, geocentric apparent positions. Planet positions come from
// astronomy-engine; the angles, house cusps, lunar node and aspects are
// computed here.

import * as Astronomy from 'astronomy-engine';

const DEG = Math.PI / 180;

export const SIGNS = [
  'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
  'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
];

export const BODIES = [
  'Sun', 'Moon', 'Mercury', 'Venus', 'Mars',
  'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto',
];

export const ASPECTS = [
  { name: 'conjunction', angle: 0, orb: 8 },
  { name: 'sextile', angle: 60, orb: 4 },
  { name: 'square', angle: 90, orb: 7 },
  { name: 'trine', angle: 120, orb: 7 },
  { name: 'opposition', angle: 180, orb: 8 },
];

export const HOUSE_SYSTEMS = ['placidus', 'whole-sign', 'equal'];

/** Reduce an angle to the range [0, 360). */
export function norm360(deg) {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/** Signed shortest difference a - b, in (-180, 180]. */
function angleDiff(a, b) {
  const d = norm360(a - b);
  return d > 180 ? d - 360 : d;
}

/** Split an ecliptic longitude into sign, and degree/minute within the sign. */
export function zodiacPosition(longitude) {
  const lon = norm360(longitude);
  const signIndex = Math.floor(lon / 30);
  const inSign = lon - signIndex * 30;
  let degree = Math.floor(inSign);
  let minute = Math.floor((inSign - degree) * 60);
  if (minute === 60) { degree += 1; minute = 0; }
  return { sign: SIGNS[signIndex], signIndex, degree, minute, degreeInSign: inSign };
}

/**
 * Convert a local wall-clock birth time to a UTC Date, using the IANA
 * time-zone rules (including historical daylight-saving changes).
 *
 * @param {{year:number, month:number, day:number, hour:number, minute?:number, second?:number}} local
 * @param {string} timeZone IANA name, e.g. "Asia/Bangkok".
 */
export function localTimeToUtc(local, timeZone) {
  const { year, month, day, hour, minute = 0, second = 0 } = local;
  const wanted = Date.UTC(year, month - 1, day, hour, minute, second);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  const wallClockAsUtc = (instant) => {
    const p = {};
    for (const { type, value } of fmt.formatToParts(new Date(instant))) p[type] = Number(value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };
  // Two passes settle the offset even when the first guess lands across a
  // daylight-saving change.
  let guess = wanted;
  for (let i = 0; i < 3; i++) guess += wanted - wallClockAsUtc(guess);
  return new Date(guess);
}

/** Apparent geocentric ecliptic longitude and latitude (true equinox of date). */
function eclipticOfDate(body, time) {
  const eqj = Astronomy.GeoVector(body, time, true);
  const ect = Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECT(time), eqj);
  const sphere = Astronomy.SphereFromVector(ect);
  return { longitude: norm360(sphere.lon), latitude: sphere.lat };
}

/** True obliquity of the ecliptic at the given time, in degrees. */
function trueObliquity(time) {
  const rot = Astronomy.Rotation_ECT_EQD(time);
  const pole = Astronomy.RotateVector(rot, new Astronomy.Vector(0, 0, 1, time));
  return Math.acos(pole.z) / DEG;
}

/** Mean longitude of the Moon's ascending node (Meeus, ch. 47). */
function meanLunarNode(time) {
  const T = time.tt / 36525;
  return norm360(
    125.0445479 - 1934.1362891 * T + 0.0020754 * T * T
    + (T * T * T) / 467441 - (T * T * T * T) / 60616000,
  );
}

/** Ecliptic longitude of the point on the ecliptic with the given right ascension. */
function eclipticFromRA(raDeg, eps) {
  return norm360(Math.atan2(Math.sin(raDeg * DEG), Math.cos(raDeg * DEG) * Math.cos(eps * DEG)) / DEG);
}

/** Midheaven and Ascendant from RAMC, obliquity and geographic latitude (degrees). */
function computeAngles(ramc, eps, latitude) {
  const mc = eclipticFromRA(ramc, eps);
  let asc = norm360(Math.atan2(
    Math.cos(ramc * DEG),
    -(Math.sin(ramc * DEG) * Math.cos(eps * DEG) + Math.tan(latitude * DEG) * Math.sin(eps * DEG)),
  ) / DEG);
  // The Ascendant is the intersection on the eastern horizon, which lies
  // within 180 degrees ahead of the Midheaven.
  if (norm360(asc - mc) > 180) asc = norm360(asc + 180);
  return { ascendant: asc, midheaven: mc, descendant: norm360(asc + 180), imumCoeli: norm360(mc + 180) };
}

/**
 * One intermediate Placidus cusp. `offset` is the starting right-ascension
 * offset from RAMC and `fraction` the share of the ascensional difference to
 * add: (30, 1/3) for cusp 11, (60, 2/3) for 12, (120, 2/3) for 2, (150, 1/3) for 3.
 * Returns null where the cusp is undefined (polar latitudes).
 */
function placidusCusp(ramc, eps, latitude, offset, fraction) {
  let ra = ramc + offset;
  for (let i = 0; i < 50; i++) {
    const lon = eclipticFromRA(ra, eps);
    const decl = Math.asin(Math.sin(eps * DEG) * Math.sin(lon * DEG));
    const x = Math.tan(latitude * DEG) * Math.tan(decl);
    if (Math.abs(x) > 1) return null;
    const next = ramc + offset + fraction * (Math.asin(x) / DEG);
    if (Math.abs(next - ra) < 1e-9) { ra = next; break; }
    ra = next;
  }
  return eclipticFromRA(ra, eps);
}

/** The twelve house cusps, index 0 = first house. */
function computeHouses(system, angles, ramc, eps, latitude) {
  const { ascendant: asc, midheaven: mc } = angles;
  if (system === 'whole-sign') {
    const start = Math.floor(asc / 30) * 30;
    return Array.from({ length: 12 }, (_, i) => norm360(start + i * 30));
  }
  if (system === 'equal') {
    return Array.from({ length: 12 }, (_, i) => norm360(asc + i * 30));
  }
  if (system === 'placidus') {
    const c11 = placidusCusp(ramc, eps, latitude, 30, 1 / 3);
    const c12 = placidusCusp(ramc, eps, latitude, 60, 2 / 3);
    const c2 = placidusCusp(ramc, eps, latitude, 120, 2 / 3);
    const c3 = placidusCusp(ramc, eps, latitude, 150, 1 / 3);
    if ([c11, c12, c2, c3].includes(null)) return null;
    const opp = (x) => norm360(x + 180);
    return [asc, c2, c3, opp(mc), opp(c11), opp(c12), opp(asc), opp(c2), opp(c3), mc, c11, c12];
  }
  throw new Error(`Unknown house system: ${system}`);
}

/** House number (1-12) that contains the given longitude. */
function houseOf(longitude, cusps) {
  for (let i = 0; i < 12; i++) {
    const width = norm360(cusps[(i + 1) % 12] - cusps[i]);
    if (norm360(longitude - cusps[i]) < width) return i + 1;
  }
  return 12;
}

/** Major aspects between every pair of points. */
function computeAspects(points) {
  const found = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const separation = Math.abs(angleDiff(points[i].longitude, points[j].longitude));
      for (const aspect of ASPECTS) {
        const orb = Math.abs(separation - aspect.angle);
        if (orb <= aspect.orb) {
          found.push({
            a: points[i].name, b: points[j].name,
            type: aspect.name, angle: aspect.angle, separation, orb,
          });
          break;
        }
      }
    }
  }
  return found;
}

/**
 * Calculate a birth chart.
 *
 * @param {object} input
 * @param {Date} input.date         Moment of birth (a UTC instant; see localTimeToUtc).
 * @param {number} input.latitude   Degrees, north positive.
 * @param {number} input.longitude  Degrees, east positive.
 * @param {string} [input.houseSystem] 'placidus' (default), 'whole-sign' or 'equal'.
 */
export function computeChart({ date, latitude, longitude, houseSystem = 'placidus' }) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('date must be a valid Date');
  if (!(Math.abs(latitude) <= 90)) throw new Error('latitude must be between -90 and 90');
  if (!(Math.abs(longitude) <= 180)) throw new Error('longitude must be between -180 and 180');
  if (!HOUSE_SYSTEMS.includes(houseSystem)) throw new Error(`Unknown house system: ${houseSystem}`);

  const time = Astronomy.MakeTime(date);
  const eps = trueObliquity(time);
  const ramc = norm360((Astronomy.SiderealTime(time) + longitude / 15) * 15);
  const angles = computeAngles(ramc, eps, latitude);

  // Placidus is undefined inside the polar circles; fall back to whole-sign.
  let usedSystem = houseSystem;
  let cusps = computeHouses(houseSystem, angles, ramc, eps, latitude);
  if (cusps === null) {
    usedSystem = 'whole-sign';
    cusps = computeHouses(usedSystem, angles, ramc, eps, latitude);
  }

  const halfStep = 0.5 / 24; // days; central difference for daily motion
  const before = time.AddDays(-halfStep);
  const after = time.AddDays(halfStep);
  const point = (name, longitude_, latitude_, speed) => ({
    name,
    longitude: longitude_,
    latitude: latitude_,
    speed,
    retrograde: speed < 0,
    ...zodiacPosition(longitude_),
    house: houseOf(longitude_, cusps),
  });

  const bodies = BODIES.map((name) => {
    const now = eclipticOfDate(name, time);
    const speed = angleDiff(eclipticOfDate(name, after).longitude, eclipticOfDate(name, before).longitude) / (2 * halfStep);
    return point(name, now.longitude, now.latitude, speed);
  });
  const nodeSpeed = angleDiff(meanLunarNode(after), meanLunarNode(before)) / (2 * halfStep);
  bodies.push(point('North Node', meanLunarNode(time), 0, nodeSpeed));

  const angleEntries = Object.fromEntries(
    Object.entries(angles).map(([key, lon]) => [key, { longitude: lon, ...zodiacPosition(lon) }]),
  );
  const aspectPoints = [
    ...bodies,
    { name: 'Ascendant', longitude: angles.ascendant },
    { name: 'Midheaven', longitude: angles.midheaven },
  ];

  return {
    input: { date: date.toISOString(), latitude, longitude, houseSystem },
    houseSystem: usedSystem,
    julianDay: time.ut + 2451545.0,
    obliquity: eps,
    ramc,
    angles: angleEntries,
    houses: cusps.map((lon, i) => ({ house: i + 1, longitude: lon, ...zodiacPosition(lon) })),
    bodies,
    aspects: computeAspects(aspectPoints),
  };
}

/** "12°34' Leo" style label for a longitude. */
export function formatPosition(longitude) {
  const p = zodiacPosition(longitude);
  return `${p.degree}°${String(p.minute).padStart(2, '0')}' ${p.sign}`;
}
