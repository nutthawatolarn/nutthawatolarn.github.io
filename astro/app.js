// Browser application: birth-data form, chart preview and PNG download.

import { computeChart, localTimeToUtc, HOUSE_SYSTEMS } from './birthchart.js';
import { renderStill, STILLS, WIDTH, HEIGHT } from './render.js';

const $ = (id) => document.getElementById(id);
const STILL_LABELS = { wheel: 'Wheel', 'big-three': 'Big three', planets: 'Planets', aspects: 'Aspects', balance: 'Balance' };
const HOUSE_LABELS = { placidus: 'Placidus', 'whole-sign': 'Whole sign', equal: 'Equal' };
const state = { chart: null, meta: null, still: 'wheel' };

function fillSelects() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const zone of new Set(['UTC', local, ...zones])) $('zone').add(new Option(zone, zone));
  $('zone').value = local;
  for (const system of HOUSE_SYSTEMS) $('houses').add(new Option(HOUSE_LABELS[system], system));
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

async function searchPlace() {
  const query = $('place').value.trim();
  const list = $('results');
  list.replaceChildren();
  if (!query) return;
  $('search').disabled = true;
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=${encodeURIComponent(query)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`status ${response.status}`);
    const places = (await response.json()).results || [];
    if (!places.length) {
      list.append(Object.assign(document.createElement('li'), { textContent: 'No places found. Enter the coordinates by hand.' }));
      return;
    }
    for (const place of places) {
      const label = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      button.addEventListener('click', () => {
        $('place').value = label;
        $('latitude').value = place.latitude.toFixed(4);
        $('longitude').value = place.longitude.toFixed(4);
        if (place.timezone) {
          if (![...$('zone').options].some((o) => o.value === place.timezone)) $('zone').add(new Option(place.timezone, place.timezone));
          $('zone').value = place.timezone;
        }
        list.replaceChildren();
      });
      const item = document.createElement('li');
      item.append(button);
      list.append(item);
    }
  } catch (error) {
    list.append(Object.assign(document.createElement('li'), {
      textContent: `Place search is unavailable (${error.message}). Enter the coordinates and time zone by hand.`,
    }));
  } finally {
    $('search').disabled = false;
  }
}

function createChart(event) {
  event.preventDefault();
  showError('');
  const [year, month, day] = $('date').value.split('-').map(Number);
  const [hour, minute] = $('time').value.split(':').map(Number);
  const latitude = Number($('latitude').value), longitude = Number($('longitude').value);
  if (!year || Number.isNaN(hour)) return showError('Enter the birth date and time.');
  if ($('latitude').value === '' || $('longitude').value === '' || Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return showError('Search for the birthplace, or enter its latitude and longitude.');
  }
  try {
    const date = localTimeToUtc({ year, month, day, hour, minute }, $('zone').value);
    state.chart = computeChart({ date, latitude, longitude, houseSystem: $('houses').value });
  } catch (error) {
    return showError(error.message);
  }
  state.meta = {
    name: $('name').value.trim() || 'Birth chart',
    date: new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
    time: $('time').value,
    place: $('place').value.trim() || `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°`,
  };
  $('note').textContent = state.chart.houseSystem !== $('houses').value
    ? 'Placidus houses are undefined at this latitude, so whole-sign houses were used.' : '';
  $('output').hidden = false;
  draw();
  $('output').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

const svgFor = (kind) => renderStill(state.chart, kind, { ...state.meta, theme: $('theme').value });

function draw() {
  if (!state.chart) return;
  $('preview').innerHTML = svgFor(state.still);
  const svg = $('preview').firstElementChild;
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${STILL_LABELS[state.still]} still for ${state.meta.name}`);
  for (const tab of $('tabs').children) tab.setAttribute('aria-pressed', String(tab.dataset.kind === state.still));
}

function toPng(svgText) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
    const image = new Image();
    image.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH * 2, height: HEIGHT * 2 });
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('PNG export failed')); };
    image.src = url;
  });
}

async function download(kinds) {
  const slug = state.meta.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'chart';
  try {
    for (const kind of kinds) {
      const link = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(await toPng(svgFor(kind))),
        download: `${slug}-${kind}.png`,
      });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch (error) {
    showError(error.message);
  }
}

fillSelects();
for (const kind of STILLS) {
  const tab = Object.assign(document.createElement('button'), { type: 'button', textContent: STILL_LABELS[kind] });
  tab.dataset.kind = kind;
  tab.addEventListener('click', () => { state.still = kind; draw(); });
  $('tabs').append(tab);
}
$('form').addEventListener('submit', createChart);
$('search').addEventListener('click', searchPlace);
$('place').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchPlace(); } });
$('theme').addEventListener('change', draw);
$('save').addEventListener('click', () => download([state.still]));
$('save-all').addEventListener('click', () => download(STILLS));
