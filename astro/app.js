// Browser application: birth-data form, chart preview and PNG download.

import { computeChart, localTimeToUtc, HOUSE_SYSTEMS } from './birthchart.js';
import { renderStill, STILLS, WIDTH, HEIGHT } from './render.js';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import tzLookup from 'tz-lookup';

const $ = (id) => document.getElementById(id);
const STILL_LABELS = { wheel: 'Wheel', 'big-three': 'Big three', planets: 'Planets', aspects: 'Aspects', balance: 'Balance' };
const HOUSE_LABELS = { placidus: 'Placidus', 'whole-sign': 'Whole sign', equal: 'Equal' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const state = { chart: null, meta: null, still: 'wheel' };
let map, marker, searchTimer, searchCount = 0;

function fillSelects() {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const zone of new Set(['UTC', local, ...zones])) $('zone').add(new Option(zone, zone));
  $('zone').value = local;
  for (const system of HOUSE_SYSTEMS) $('houses').add(new Option(HOUSE_LABELS[system], system));
  $('year').max = new Date().getFullYear();
  $('month').add(new Option('Month', ''));
  MONTHS.forEach((name, i) => $('month').add(new Option(name, i + 1)));
  fillDays();
}

/** Offer only the days that exist in the chosen year and month. */
function fillDays() {
  const year = Number($('year').value) || 2000, month = Number($('month').value) || 1;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const chosen = Math.min(Number($('day').value) || 0, count);
  $('day').replaceChildren(new Option('Day', ''), ...Array.from({ length: count }, (_, i) => new Option(i + 1, i + 1)));
  $('day').value = chosen || '';
}

const coordLabel = (lat, lon) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

function setZone(zone) {
  if (![...$('zone').options].some((o) => o.value === zone)) $('zone').add(new Option(zone, zone));
  $('zone').value = zone;
}

/** Record the chosen birthplace and show it on the map and in the summary. */
function setLocation(lat, lon, { zone, label, zoom } = {}) {
  lon = ((lon + 180) % 360 + 360) % 360 - 180;
  $('latitude').value = lat.toFixed(4);
  $('longitude').value = lon.toFixed(4);
  let resolved = zone;
  if (!resolved) { try { resolved = tzLookup(lat, lon); } catch { resolved = null; } }
  if (resolved) setZone(resolved);
  if (label !== undefined) $('place').value = label;
  showError('');
  showLocation(zoom);
}

function showLocation(zoom) {
  const lat = Number($('latitude').value), lon = Number($('longitude').value);
  const valid = $('latitude').value !== '' && $('longitude').value !== '' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  $('where').textContent = valid ? `${coordLabel(lat, lon)}  ·  ${$('zone').value}` : 'No place chosen yet.';
  if (!map || !valid) return;
  if (marker) marker.setLngLat([lon, lat]);
  else marker = new maplibregl.Marker({ color: '#D9B36C' }).setLngLat([lon, lat]).addTo(map);
  if (zoom) map.jumpTo({ center: [lon, lat], zoom });
  else if (!map.getBounds().contains([lon, lat])) map.easeTo({ center: [lon, lat] });
}

function initMap() {
  // OpenFreeMap needs no API key and works when the page is opened from disk.
  map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/dark',
    center: [10, 20], zoom: 0.4, maxZoom: 14,
    dragRotate: false, pitchWithRotate: false,
    attributionControl: { compact: true },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.getCanvas().style.cursor = 'crosshair';
  // Start with the attribution folded behind its (i) button so it does not cover the small map.
  map.once('load', () => $('map').querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
  map.on('click', (e) => {
    closeResults();
    const { lat, lng } = e.lngLat.wrap();
    setLocation(lat, lng, { label: coordLabel(lat, lng) });
  });
}

function closeResults() {
  $('results').replaceChildren();
  $('results').hidden = true;
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

async function searchPlace() {
  const query = $('place').value.trim();
  const list = $('results');
  const ticket = ++searchCount;
  if (query.length < 2) return closeResults();
  const message = (text) => {
    list.replaceChildren(Object.assign(document.createElement('li'), { className: 'hint', textContent: text }));
    list.hidden = false;
  };
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=${encodeURIComponent(query)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`status ${response.status}`);
    const places = (await response.json()).results || [];
    if (ticket !== searchCount) return; // a newer search has started
    if (!places.length) return message('No places found. Try another spelling, or click the map.');
    list.replaceChildren(...places.map((place) => {
      const label = [place.name, place.admin1 !== place.name && place.admin1, place.country].filter(Boolean).join(', ');
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      button.addEventListener('click', () => {
        setLocation(place.latitude, place.longitude, { zone: place.timezone, label, zoom: 9 });
        closeResults();
      });
      const item = document.createElement('li');
      item.append(button);
      return item;
    }));
    list.hidden = false;
  } catch (error) {
    if (ticket === searchCount) message(`Place search is unavailable (${error.message}). Click the map, or enter the coordinates below.`);
  }
}

function createChart(event) {
  event.preventDefault();
  showError('');
  const year = Number($('year').value), month = Number($('month').value), day = Number($('day').value);
  const [hour, minute] = $('time').value.split(':').map(Number);
  const latitude = Number($('latitude').value), longitude = Number($('longitude').value);
  if (!year || !month || !day || Number.isNaN(hour)) return showError('Enter the birth year, month, day and time.');
  if (year < 1 || year > new Date().getFullYear()) return showError('Enter a valid birth year.');
  if ($('latitude').value === '' || $('longitude').value === '' || Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return showError('Choose the birthplace: type a city and pick it from the list, or click the map.');
  }
  try {
    const date = localTimeToUtc({ year, month, day, hour, minute }, $('zone').value);
    state.chart = computeChart({ date, latitude, longitude, houseSystem: $('houses').value });
  } catch (error) {
    return showError(error.message);
  }
  state.meta = {
    name: $('name').value.trim() || 'Birth chart',
    date: `${day} ${MONTHS[month - 1]} ${year}`,
    time: $('time').value,
    place: $('place').value.trim() || coordLabel(latitude, longitude),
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
$('year').addEventListener('input', fillDays);
$('month').addEventListener('change', fillDays);
$('place').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(searchPlace, 300); });
$('place').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeResults();
  if (e.key !== 'Enter') return;
  e.preventDefault(); // Enter picks the first suggestion instead of submitting
  const first = $('results').querySelector('button');
  if (first) first.click();
  else { clearTimeout(searchTimer); searchPlace(); }
});
for (const id of ['latitude', 'longitude']) {
  $(id).addEventListener('change', () => {
    const lat = Number($('latitude').value), lon = Number($('longitude').value);
    if ($('latitude').value !== '' && $('longitude').value !== '' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) setLocation(lat, lon, { zoom: 9 });
  });
}
$('zone').addEventListener('change', () => showLocation());
try { initMap(); } catch { map = null; $('map').hidden = true; }
showLocation();
$('theme').addEventListener('change', draw);
$('save').addEventListener('click', () => download([state.still]));
$('save-all').addEventListener('click', () => download(STILLS));
