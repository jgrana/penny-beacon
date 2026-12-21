#!/usr/bin/env node
// Penny fork: build lib/penny-places.tsv.gz, the offline town list the
// polaroid screen saver uses to name where a photo was taken.
// Source: GeoNames cities1000 (towns of 1,000+ people), CC BY 4.0,
// https://download.geonames.org/export/dump/
// Usage: node scripts/penny-build-places.mjs path/to/cities1000.txt
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/penny-build-places.mjs cities1000.txt');
  process.exit(1);
}
const rows = [];
for (const line of readFileSync(src, 'utf8').split('\n')) {
  const f = line.split('\t');
  if (f.length < 15) continue;
  const id = f[0];
  const name = f[1];
  const feature = f[7];
  // Neighbourhoods read as obscure on a photo ("Intendente" for Lisbon).
  if (feature === 'PPLX' || feature === 'PPLH' || feature === 'PPLQ') continue;
  // New York City itself: let the borough win (Brooklyn, Manhattan, ...).
  if (id === '5128581') continue;
  const lat = Number(f[4]);
  const lon = Number(f[5]);
  const cc = f[8];
  const admin1 = f[10];
  const pop = Number(f[14]) || 0;
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lon) || !cc) continue;
  rows.push([name, lat.toFixed(3), lon.toFixed(3), cc, cc === 'US' ? admin1 : '', pop].join('\t'));
}
const out = `# GeoNames cities1000, CC BY 4.0 (geonames.org). name lat lon country us_state population\n${rows.join('\n')}\n`;
writeFileSync('lib/penny-places.tsv.gz', gzipSync(out, { level: 9 }));
console.log(`${rows.length} places`);
