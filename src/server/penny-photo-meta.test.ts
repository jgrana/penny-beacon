// Penny fork: when and where a Google Photos picture was taken, for the polaroids.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readExif } from '../../lib/penny-exif.cjs';
import { placeName } from '../../lib/penny-places.cjs';
import { createGooglePhotoCache } from '../../lib/google-photos-cache.cjs';

/** A minimal big-endian JPEG head with DateTimeOriginal and a GPS position. */
function jpegWithExif({ taken, lat, lon }: { taken?: string; lat?: number; lon?: number }) {
  const entries: Array<{ ifd: 'ifd0' | 'exif' | 'gps'; tag: number; type: number; count: number; data: Buffer }> = [];
  const rational = (values: number[]) => {
    const b = Buffer.alloc(values.length * 8);
    values.forEach((v, i) => {
      b.writeUInt32BE(Math.round(v * 10000), i * 8);
      b.writeUInt32BE(10000, i * 8 + 4);
    });
    return b;
  };
  const dms = (deg: number) => {
    const a = Math.abs(deg);
    const d = Math.floor(a);
    const m = Math.floor((a - d) * 60);
    const s = (a - d - m / 60) * 3600;
    return [d, m, s];
  };
  if (taken) entries.push({ ifd: 'exif', tag: 0x9003, type: 2, count: 20, data: Buffer.from(`${taken}\0`, 'latin1') });
  if (lat != null && lon != null) {
    entries.push({ ifd: 'gps', tag: 1, type: 2, count: 2, data: Buffer.from(`${lat < 0 ? 'S' : 'N'}\0`) });
    entries.push({ ifd: 'gps', tag: 2, type: 5, count: 3, data: rational(dms(lat)) });
    entries.push({ ifd: 'gps', tag: 3, type: 2, count: 2, data: Buffer.from(`${lon < 0 ? 'W' : 'E'}\0`) });
    entries.push({ ifd: 'gps', tag: 4, type: 5, count: 3, data: rational(dms(lon)) });
  }

  // Layout: header(8) | IFD0 | EXIF IFD | GPS IFD | data
  const exifEntries = entries.filter((e) => e.ifd === 'exif');
  const gpsEntries = entries.filter((e) => e.ifd === 'gps');
  const ifd0Count = 2;
  const ifdSize = (n: number) => 2 + n * 12 + 4;
  const ifd0At = 8;
  const exifAt = ifd0At + ifdSize(ifd0Count);
  const gpsAt = exifAt + ifdSize(exifEntries.length);
  let dataAt = gpsAt + ifdSize(gpsEntries.length);
  const tiff = Buffer.alloc(dataAt + 400);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(ifd0At, 4);

  const writeIfd = (at: number, list: Array<{ tag: number; type: number; count: number; data: Buffer }>) => {
    tiff.writeUInt16BE(list.length, at);
    list.forEach((e, i) => {
      const o = at + 2 + i * 12;
      tiff.writeUInt16BE(e.tag, o);
      tiff.writeUInt16BE(e.type, o + 2);
      tiff.writeUInt32BE(e.count, o + 4);
      if (e.data.length <= 4) e.data.copy(tiff, o + 8);
      else {
        tiff.writeUInt32BE(dataAt, o + 8);
        e.data.copy(tiff, dataAt);
        dataAt += e.data.length;
      }
    });
  };
  const pointer = (tag: number, value: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(value);
    return { tag, type: 4, count: 1, data: b };
  };
  writeIfd(ifd0At, [pointer(0x8769, exifAt), pointer(0x8825, gpsAt)]);
  writeIfd(exifAt, exifEntries);
  writeIfd(gpsAt, gpsEntries);

  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff.subarray(0, dataAt)]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app1, payload, Buffer.from([0xff, 0xd9])]);
}

describe('readExif', () => {
  it('reads the capture time and GPS position', () => {
    const exif = readExif(jpegWithExif({ taken: '2025:06:14 18:02:11', lat: 40.2204, lon: -74.0121 }));
    expect(exif.takenLocal).toBe('2025-06-14T18:02:11');
    expect(exif.lat).toBeCloseTo(40.2204, 3);
    expect(exif.lon).toBeCloseTo(-74.0121, 3);
  });

  it('returns nothing for a file without EXIF or with junk', () => {
    expect(readExif(Buffer.from('not a jpeg'))).toEqual({ takenLocal: null, offset: null, lat: null, lon: null });
    expect(readExif(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x02]))).toEqual({
      takenLocal: null, offset: null, lat: null, lon: null,
    });
  });
});

describe('placeName', () => {
  it('names the town, preferring a known town over a tiny neighbour', () => {
    expect(placeName(40.2204, -74.0121)).toBe('Asbury Park, NJ');
    expect(placeName(40.7081, -73.9571)).toBe('Brooklyn, NY');
    expect(placeName(38.7223, -9.1393)).toBe('Lisbon, Portugal');
    expect(placeName(48.8584, 2.2945)).toBe('Paris, France');
  });

  it('gives up far from any town', () => {
    expect(placeName(0, -30)).toBeNull();
  });
});

describe('google photo cache dates and places', () => {
  it('lists each photo with its EXIF date and town, or the date Google lists', async () => {
    const items = [
      // Google lists 2016-09-03 23:48:23 UTC, taken at UTC-4.
      '["AF1QipWithGps1", ["https://lh3.googleusercontent.com/pw/AF1QipWithGps1", 1200, 800], 1472946503682, "d", -14400000, 1]',
      '["AF1QipNoExif22", ["https://lh3.googleusercontent.com/pw/AF1QipNoExif22", 1200, 800], 1472946503682, "d", -14400000, 1]',
    ].join(', ');
    const html = `<html><head><title>Friends and family - Google Photos</title></head><body>
      <script>AF_initDataCallback({key: 'ds:1', data:[null, [${items}]], sideChannel: {}});</script></body></html>`;
    const asked: string[] = [];
    const fetchImpl = async (url: string) => {
      asked.push(url);
      if (url.includes('AF1QipWithGps1')) {
        return {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
          body: jpegWithExif({ taken: '2025:06:14 18:02:11', lat: 40.2204, lon: -74.0121 }),
        };
      }
      if (url.includes('AF1QipNoExif22')) {
        return { status: 200, headers: { 'content-type': 'image/jpeg' }, body: Buffer.from(`jpeg-${'x'.repeat(60)}`) };
      }
      return { status: 200, headers: { 'content-type': 'text/html' }, body: html };
    };
    const dataDir = await mkdtemp(join(tmpdir(), 'penny-photo-meta-'));
    const cache = createGooglePhotoCache({ dataDir, fetchImpl });
    await cache.setUrls(['https://photos.app.goo.gl/abc123XYZ']);
    await cache.refresh();

    const photos = await cache.listPhotos();
    const withGps = photos.find((p: { url: string }) => p.url.includes('AF1QipWithGps1'));
    const noExif = photos.find((p: { url: string }) => p.url.includes('AF1QipNoExif22'));
    expect(withGps).toMatchObject({ date: '2025-06-14T18:02:11', place: 'Asbury Park, NJ' });
    // Penny fork: a small copy for the polaroids, served from its own route.
    expect(withGps.thumb).toMatch(/^\/beacon-api\/google-photos\/thumb\/[a-f0-9]{16}\/AF1QipWithGps1\.jpg\?v=/);
    const [, hash, file] = withGps.thumb.match(/thumb\/([a-f0-9]+)\/([^?]+)/);
    expect(await cache.resolveFile(hash, file, true)).toBe(join(dataDir, hash, 'thumbs', file));
    expect(await cache.resolveFile(hash, file)).toBe(join(dataDir, hash, file));
    expect(asked.filter((u) => u.includes('=w800'))).toHaveLength(2);
    // The small copies are fetched once, not on every refresh.
    await cache.refresh();
    expect(asked.filter((u) => u.includes('=w800'))).toHaveLength(2);
    expect(noExif).toMatchObject({ date: '2016-09-03T19:48:23' });
    expect(noExif).not.toHaveProperty('place');
  });

  it('fills in towns from the shared album photo info in the background', async () => {
    const items = [
      '["AF1QipShermanCT", ["https://lh3.googleusercontent.com/pw/AF1QipShermanCT", 1200, 800], 1797171694243, "d", -18000000, 1]',
      '["AF1QipNowhere00", ["https://lh3.googleusercontent.com/pw/AF1QipNowhere00", 1200, 800], 1797171694243, "d", -18000000, 1]',
    ].join(', ');
    const html = `<html><head><title>Family - Google Photos</title></head><body>
      <script>var x = {"snAcKc": 1, request: ["AlbumKey1234", null, null, "AuthKey5678"]};</script>
      <script>AF_initDataCallback({key: 'ds:1', data:[null, [${items}]], sideChannel: {}});</script></body></html>`;
    const info = (id: string, withPlace: boolean) => {
      const item = [id, '', 'IMG.HEIC', 1797171694243, -18000000, 1, 4284, 5712, null,
        withPlace ? [[416176000, -735137000], true, null, 2] : null, null, 'x', [],
        withPlace ? [null, null, [[null, [['Sherman, CT', null, 1]]]]] : null];
      return `)]}'\n\n837\n${JSON.stringify([['wrb.fr', 'fDcn4b', JSON.stringify([item]), null, null, null, '1']])}`;
    };
    const asked: string[] = [];
    const fetchImpl = async (url: string, options: { body?: string } = {}) => {
      if (url.includes('rpcids=fDcn4b')) {
        const id = decodeURIComponent(options.body || '').includes('AF1QipShermanCT') ? 'AF1QipShermanCT' : 'AF1QipNowhere00';
        asked.push(id);
        return { status: 200, headers: { 'content-type': 'application/json' }, body: info(id, id === 'AF1QipShermanCT') };
      }
      if (url.includes('rpcids=snAcKc')) return { status: 500, headers: {}, body: '' };
      if (url.includes('googleusercontent')) {
        return { status: 200, headers: { 'content-type': 'image/jpeg' }, body: Buffer.from(`jpeg-${'x'.repeat(60)}`) };
      }
      return { status: 200, headers: { 'content-type': 'text/html' }, body: html };
    };
    const dataDir = await mkdtemp(join(tmpdir(), 'penny-photo-places-'));
    const cache = createGooglePhotoCache({ dataDir, fetchImpl });
    await cache.setUrls(['https://photos.app.goo.gl/abc123XYZ']);
    await cache.refresh();
    await cache.placesIdle();

    const photos = await cache.listPhotos();
    const sherman = photos.find((p: { url: string }) => p.url.includes('AF1QipShermanCT'));
    const nowhere = photos.find((p: { url: string }) => p.url.includes('AF1QipNowhere00'));
    expect(sherman).toMatchObject({ place: 'Sherman, CT', date: '2026-12-13T09:21:34' });
    expect(nowhere).not.toHaveProperty('place');
    expect(asked.sort()).toEqual(['AF1QipNowhere00', 'AF1QipShermanCT']);

    // Photos already checked are not asked about again on the next refresh.
    await cache.refresh();
    await cache.placesIdle();
    expect(asked).toHaveLength(2);
  });
});
