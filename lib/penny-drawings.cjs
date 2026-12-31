/**
 * Penny fork: the drawings of the Draw screen, as JPEG files in /data/drawings, so they are in the backups and
 * survive updates. The id comes from the screen, so a drawing that is still being worked on keeps replacing itself.
 *
 *   GET    /api/penny/drawings            the list, newest first
 *   GET    /api/penny/drawings/<id>.jpg   one picture
 *   POST   /api/penny/drawings/<id>       {data: base64 JPEG}
 *   POST   /api/penny/drawings/<id>       {copy: another id}: the same picture once more
 *   DELETE /api/penny/drawings/<id>
 */
const fsp = require('node:fs/promises');
const path = require('node:path');

const PREFIX = '/api/penny/drawings';
const ID = /^[a-z0-9-]{6,40}$/;
const MAX_BYTES = 2.5 * 1024 * 1024;
const MAX_COUNT = 200; // about 60 MB in every backup

function createPennyDrawings({ dataDir, collectBody, maxCount = MAX_COUNT }) {
  const dir = path.join(dataDir, 'drawings');
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  async function list() {
    let names = [];
    try { names = await fsp.readdir(dir); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    const rows = await Promise.all(names.filter((n) => n.endsWith('.jpg') && ID.test(n.slice(0, -4))).map(async (n) => ({
      id: n.slice(0, -4), at: Math.round((await fsp.stat(path.join(dir, n))).mtimeMs),
    })));
    return rows.sort((a, b) => b.at - a.at);
  }

  async function handle(req, res, pathname) {
    try {
      const rest = decodeURIComponent(pathname.slice(PREFIX.length).replace(/^\//, ''));
      if (!rest) {
        if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });
        return send(res, 200, { items: await list() });
      }
      const id = rest.replace(/\.jpg$/, '');
      if (!ID.test(id)) return send(res, 400, { error: 'bad_id' });
      const file = path.join(dir, `${id}.jpg`);
      if (req.method === 'GET') {
        const body = await fsp.readFile(file);
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000', 'X-Content-Type-Options': 'nosniff' });
        return res.end(body);
      }
      if (req.method === 'DELETE') {
        await fsp.unlink(file);
        return send(res, 200, { ok: true });
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' });
      const { data, copy } = JSON.parse(((await collectBody(req, 4 * 1024 * 1024)) || '{}').toString('utf8'));
      if (copy !== undefined && (typeof copy !== 'string' || !ID.test(copy))) return send(res, 400, { error: 'bad_id' });
      const body = copy ? await fsp.readFile(path.join(dir, `${copy}.jpg`)) : typeof data === 'string' ? Buffer.from(data, 'base64') : Buffer.alloc(0);
      if (body.length > MAX_BYTES) return send(res, 413, { error: 'too_large' });
      if (body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff) return send(res, 400, { error: 'not_a_jpeg' });
      const have = await list();
      // Never throw an old drawing away by itself: somebody made it.
      if (have.length >= maxCount && !have.some((d) => d.id === id)) return send(res, 507, { error: 'full' });
      await fsp.mkdir(dir, { recursive: true });
      const part = `${file}.${process.pid}.part`;
      await fsp.writeFile(part, body);
      await fsp.rename(part, file);
      return send(res, 200, { id });
    } catch (err) {
      if (err.code === 'ENOENT') return send(res, 404, { error: 'not_found' });
      console.warn(`[beacon] drawings: ${err.message}`);
      if (!res.headersSent) return send(res, 400, { error: 'failed' });
      return undefined;
    }
  }
  return { handle };
}

module.exports = { createPennyDrawings };
