import test from 'node:test';
import assert from 'node:assert/strict';
import { computeChart, localTimeToUtc, zodiacPosition, formatPosition } from '../astro/birthchart.js';

// Reference values from Swiss Ephemeris (Moshier mode, Placidus houses).
const TOLERANCE = 0.01; // degrees (0.6 arcminute)

const near = (actual, expected, label) => {
  const diff = Math.abs(((actual - expected) % 360 + 540) % 360 - 180);
  assert.ok(diff <= TOLERANCE, `${label}: got ${actual.toFixed(4)}, expected ${expected.toFixed(4)}`);
};

const bangkok = () => computeChart({
  date: localTimeToUtc({ year: 1990, month: 6, day: 15, hour: 14, minute: 30 }, 'Asia/Bangkok'),
  latitude: 13.7563,
  longitude: 100.5018,
});

test('local birth time converts to UTC, including daylight saving', () => {
  assert.equal(
    localTimeToUtc({ year: 1990, month: 6, day: 15, hour: 14, minute: 30 }, 'Asia/Bangkok').toISOString(),
    '1990-06-15T07:30:00.000Z',
  );
  assert.equal(
    localTimeToUtc({ year: 1975, month: 7, day: 4, hour: 6, minute: 5 }, 'America/New_York').toISOString(),
    '1975-07-04T10:05:00.000Z',
  );
});

test('planet longitudes match Swiss Ephemeris', () => {
  const expected = {
    Sun: 83.9505, Moon: 342.8588, Mercury: 65.3698, Venus: 48.5571, Mars: 10.9065,
    Jupiter: 105.8488, Saturn: 294.0429, Uranus: 278.1725, Neptune: 283.7218,
    Pluto: 225.4053, 'North Node': 309.7078,
  };
  const chart = bangkok();
  for (const body of chart.bodies) near(body.longitude, expected[body.name], body.name);
});

test('retrograde planets are flagged', () => {
  const retro = bangkok().bodies.filter((b) => b.retrograde).map((b) => b.name);
  assert.deepEqual(retro, ['Saturn', 'Uranus', 'Neptune', 'Pluto', 'North Node']);
});

test('angles and Placidus cusps match Swiss Ephemeris', () => {
  const chart = bangkok();
  near(chart.angles.ascendant.longitude, 205.7457, 'Ascendant');
  near(chart.angles.midheaven.longitude, 114.4184, 'Midheaven');
  const cusps = [205.75, 235.42, 264.77, 294.42, 325.14, 356.26, 25.75, 55.42, 84.77, 114.42, 145.14, 176.26];
  chart.houses.forEach((h, i) => near(h.longitude, cusps[i], `cusp ${i + 1}`));
});

test('high-latitude Placidus cusps match Swiss Ephemeris', () => {
  const chart = computeChart({
    date: localTimeToUtc({ year: 1960, month: 2, day: 29, hour: 3, minute: 10 }, 'Europe/Oslo'),
    latitude: 59.9139,
    longitude: 10.7522,
  });
  const cusps = [249.13, 290.16, 347.20, 22.87, 43.75, 57.96, 69.13, 110.16, 167.20, 202.87, 223.75, 237.96];
  chart.houses.forEach((h, i) => near(h.longitude, cusps[i], `cusp ${i + 1}`));
});

test('signs, houses and aspects are derived from the longitudes', () => {
  const chart = bangkok();
  const sun = chart.bodies.find((b) => b.name === 'Sun');
  assert.equal(sun.sign, 'Gemini');
  assert.equal(sun.house, 8);
  assert.equal(chart.angles.ascendant.sign, 'Libra');
  assert.equal(formatPosition(83.9505), "23°57' Gemini");
  assert.equal(zodiacPosition(-1).sign, 'Pisces');
  const sunMoon = chart.aspects.find((a) => a.a === 'Sun' && a.b === 'Moon');
  assert.equal(sunMoon, undefined); // 101° apart: outside every orb
  const saturnNeptune = chart.aspects.find((a) => a.a === 'Saturn' && a.b === 'Neptune');
  assert.equal(saturnNeptune, undefined); // 10.3° apart: outside the conjunction orb
  const uranusNeptune = chart.aspects.find((a) => a.a === 'Uranus' && a.b === 'Neptune');
  assert.equal(uranusNeptune.type, 'conjunction');
});

test('whole-sign and equal houses', () => {
  const base = { date: new Date('1990-06-15T07:30:00Z'), latitude: 13.7563, longitude: 100.5018 };
  const whole = computeChart({ ...base, houseSystem: 'whole-sign' });
  assert.deepEqual(whole.houses.map((h) => h.longitude), [180, 210, 240, 270, 300, 330, 0, 30, 60, 90, 120, 150]);
  const equal = computeChart({ ...base, houseSystem: 'equal' });
  near(equal.houses[3].longitude, 205.7457 + 90, 'equal cusp 4');
});

test('Placidus falls back to whole-sign inside the polar circle', () => {
  const chart = computeChart({ date: new Date('2000-06-21T12:00:00Z'), latitude: 78.22, longitude: 15.65 });
  assert.equal(chart.houseSystem, 'whole-sign');
  assert.equal(chart.houses.length, 12);
});

test('invalid input is rejected', () => {
  assert.throws(() => computeChart({ date: new Date('x'), latitude: 0, longitude: 0 }));
  assert.throws(() => computeChart({ date: new Date(), latitude: 91, longitude: 0 }));
});
