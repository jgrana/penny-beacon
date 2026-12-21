/**
 * Penny fork: name the town nearest a GPS position, offline.
 *
 * Uses lib/penny-places.tsv.gz (GeoNames towns of 1,000+ people, CC BY 4.0,
 * built by scripts/penny-build-places.mjs). Nothing leaves the Pi. Returns
 * "Asbury Park, NJ" in the US and "Lisbon, Portugal" elsewhere, or null when
 * no town is within reach (at sea, deep in a park).
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const DATA_FILE = path.join(__dirname, 'penny-places.tsv.gz');
const MAX_KM = 40;
const CELL = 1; // degrees

let index = null;
let regionNames = null;

function load() {
  if (index) return index;
  index = new Map();
  let text = '';
  try {
    text = zlib.gunzipSync(fs.readFileSync(DATA_FILE)).toString('utf8');
  } catch {
    return index;
  }
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [name, latText, lonText, cc, state, popText] = line.split('\t');
    const lat = Number(latText);
    const lon = Number(lonText);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const key = cellKey(lat, lon);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push({ name, lat, lon, cc, state, pop: Number(popText) || 0 });
  }
  return index;
}

function cellKey(lat, lon) {
  return `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;
}

function km(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function countryName(cc) {
  try {
    regionNames = regionNames || new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(cc) || cc;
  } catch {
    return cc;
  }
}

/** @returns {string|null} */
function placeName(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const cells = load();
  const baseLat = Math.floor(lat / CELL);
  const baseLon = Math.floor(lon / CELL);
  let best = null;
  let bestScore = Infinity;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      let lonCell = baseLon + dx;
      if (lonCell < -180) lonCell += 360;
      if (lonCell >= 180) lonCell -= 360;
      const list = cells.get(`${baseLat + dy},${lonCell}`);
      if (!list) continue;
      for (const place of list) {
        const d = km(lat, lon, place.lat, place.lon);
        if (d > MAX_KM) continue;
        // Bigger towns win over a tiny neighbour a little closer:
        // each tenfold in people is worth 2 km.
        const score = d - 2 * Math.log10(place.pop + 10);
        if (score < bestScore) {
          best = place;
          bestScore = score;
        }
      }
    }
  }
  if (!best) return null;
  // City districts are numbered ("Paris 16 Passy", "Lyon 03"): name the city.
  const name = best.name.replace(/^(\D+?) \d{1,2}\b.*$/, '$1');
  if (best.cc === 'US') return best.state ? `${name}, ${best.state}` : name;
  return `${name}, ${countryName(best.cc)}`;
}

module.exports = { placeName };
