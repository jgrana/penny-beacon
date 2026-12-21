/**
 * Penny fork: read the capture time and GPS position from the start of a
 * JPEG (its EXIF block). Only what the polaroid screen saver needs; no
 * dependencies. Returns null fields when the file has no EXIF or no GPS.
 */

'use strict';

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const GPS_LAT_REF = 0x0001;
const GPS_LAT = 0x0002;
const GPS_LON_REF = 0x0003;
const GPS_LON = 0x0004;

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Find the APP1 "Exif" segment and return the TIFF block inside it. */
function findTiff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let at = 2;
  while (at + 4 <= buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    if (marker === 0xd9 || marker === 0xda) return null; // end, or image data begins
    const len = buf.readUInt16BE(at + 2);
    if (len < 2) return null;
    if (marker === 0xe1 && buf.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
      const start = at + 10;
      const end = Math.min(buf.length, at + 2 + len);
      return buf.subarray(start, end);
    }
    at += 2 + len;
  }
  return null;
}

function reader(tiff) {
  const order = tiff.toString('latin1', 0, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return null;
  const u16 = (o) => (o + 2 <= tiff.length ? (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o)) : null);
  const u32 = (o) => (o + 4 <= tiff.length ? (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o)) : null);
  if (u16(2) !== 42) return null;
  return { u16, u32, tiff };
}

/** Entries of one IFD as a map of tag -> { type, count, valueAt }. */
function readIfd(r, offset) {
  const out = new Map();
  const count = r.u16(offset);
  if (count == null || count > 500) return out;
  for (let i = 0; i < count; i += 1) {
    const entry = offset + 2 + i * 12;
    const tag = r.u16(entry);
    const type = r.u16(entry + 2);
    const n = r.u32(entry + 4);
    if (tag == null || type == null || n == null) break;
    const size = (TYPE_SIZE[type] || 0) * n;
    const valueAt = size <= 4 ? entry + 8 : r.u32(entry + 8);
    if (valueAt == null || valueAt + size > r.tiff.length) continue;
    out.set(tag, { type, count: n, valueAt });
  }
  return out;
}

function ascii(r, field) {
  if (!field || field.type !== 2) return null;
  return r.tiff.toString('latin1', field.valueAt, field.valueAt + field.count).replace(/\0+$/, '').trim() || null;
}

function rationals(r, field) {
  if (!field || field.type !== 5) return null;
  const values = [];
  for (let i = 0; i < field.count; i += 1) {
    const num = r.u32(field.valueAt + i * 8);
    const den = r.u32(field.valueAt + i * 8 + 4);
    if (num == null || !den) return null;
    values.push(num / den);
  }
  return values;
}

function degrees(parts, ref) {
  if (!parts || parts.length < 1) return null;
  const [d = 0, m = 0, s = 0] = parts;
  let value = d + m / 60 + s / 3600;
  if (ref === 'S' || ref === 'W') value = -value;
  return Number.isFinite(value) ? value : null;
}

/**
 * @returns {{ takenLocal: string|null, offset: string|null, lat: number|null, lon: number|null }}
 *   takenLocal is "YYYY-MM-DDTHH:MM:SS" in the camera's local time.
 */
function readExif(buf) {
  const empty = { takenLocal: null, offset: null, lat: null, lon: null };
  try {
    const tiff = findTiff(buf);
    if (!tiff) return empty;
    const r = reader(tiff);
    if (!r) return empty;
    const ifd0 = readIfd(r, r.u32(4));
    const result = { ...empty };

    const exifPtr = ifd0.get(TAG_EXIF_IFD);
    if (exifPtr) {
      const exif = readIfd(r, r.u32(exifPtr.valueAt));
      const taken = ascii(r, exif.get(TAG_DATETIME_ORIGINAL));
      const m = taken && taken.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
      if (m && m[1] !== '0000') result.takenLocal = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
      const offset = ascii(r, exif.get(TAG_OFFSET_TIME_ORIGINAL));
      if (offset && /^[+-]\d{2}:\d{2}$/.test(offset)) result.offset = offset;
    }

    const gpsPtr = ifd0.get(TAG_GPS_IFD);
    if (gpsPtr) {
      const gps = readIfd(r, r.u32(gpsPtr.valueAt));
      const lat = degrees(rationals(r, gps.get(GPS_LAT)), ascii(r, gps.get(GPS_LAT_REF)));
      const lon = degrees(rationals(r, gps.get(GPS_LON)), ascii(r, gps.get(GPS_LON_REF)));
      // 0,0 is what some apps write when they have no fix.
      if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
        result.lat = Math.round(lat * 1e5) / 1e5;
        result.lon = Math.round(lon * 1e5) / 1e5;
      }
    }
    return result;
  } catch {
    return empty;
  }
}

module.exports = { readExif, findTiff };
