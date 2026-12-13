// End-to-end over real HTTP on a random port.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buatAplikasi } from '../server/app.js';
import { StoreSqlite } from '../server/store-sqlite.js';

let app;
let base;
const jam = { t: Date.now() };

before(async () => {
  app = buatAplikasi({ store: new StoreSqlite(), now: () => jam.t, log: () => {} });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => {
  app.tutupAliran();
  app.server.close();
});

const api = async (method, path, { token, body, tipe = 'application/json', ip } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': tipe } : {}),
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const teks = await res.text();
  return { status: res.status, headers: res.headers, body: teks ? JSON.parse(teks) : null };
};

test('full flow over HTTP, with the live SSE log', async () => {
  const sse = await fetch(base + '/api/peristiwa/aliran');
  assert.equal(sse.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const pembaca = sse.body.getReader();

  const s = await api('POST', '/api/subak', { body: { nama: 'Subak HTTP' } });
  assert.equal(s.status, 201);
  const t = await api('POST', '/api/tugas', { token: s.body.token, body: { nama: 'sinkron', sumber: ['cuaca', 'gempa'], periode: 20, slot: 3, berat: 2 } });
  assert.equal(t.status, 201);
  assert.equal(t.body.jadwalCron, '3,23,43 * * * *');
  assert.equal(t.headers.get('x-ratelimit-rule'), 'tulis');

  jam.t += 20 * 60000; // 20 real minutes = 20 world hours at the default scale
  await app.penjadwal.detak();
  const dunia = (await api('GET', '/api/dunia')).body;
  assert.equal(dunia.papan.length, 60);
  assert.equal(dunia.rapatKe, 3);
  assert.equal(dunia.jam, '20:00');
  assert.equal((await api('GET', '/api/rapat?batas=3')).body.rapat.length, 3);
  const detail = (await api('GET', `/api/tugas/${t.body.id}`)).body;
  assert.equal(detail.jalanTerakhir.length, 20);

  const p = await api('PATCH', `/api/tugas/${t.body.id}`, { token: s.body.token, body: { kunci: true } });
  assert.equal(p.status, 200);
  assert.equal(p.body.kunci, true);

  let teks = '';
  const batas = Date.now() + 2000;
  while (!teks.includes('Subak HTTP') && Date.now() < batas) teks += new TextDecoder().decode((await pembaca.read()).value);
  assert.match(teks, /event: peristiwa/);
  assert.match(teks, /Subak HTTP/);
  await pembaca.cancel();

  const h = await api('DELETE', `/api/tugas/${t.body.id}`, { token: s.body.token });
  assert.equal(h.status, 200);
  assert.equal((await api('GET', `/api/tugas/${t.body.id}`)).status, 404);
});

test('errors come back as JSON with the right status', async () => {
  assert.equal((await api('POST', '/api/tugas', { body: { nama: 'x' } })).status, 401);
  assert.equal((await api('POST', '/api/subak', { body: 'nama=x', tipe: 'text/plain' })).status, 415);
  assert.equal((await api('POST', '/api/subak', { body: '{rusak' })).status, 400);
  const v = await api('POST', '/api/subak', { body: { nama: 'ab' } });
  assert.equal(v.status, 422);
  assert.equal(v.body.galat.kolom.nama, 'minimal 3 karakter');
  assert.equal((await api('PUT', '/api/tugas')).status, 405);
  assert.equal((await api('GET', '/api/tidak-ada')).status, 404);
  assert.equal((await api('GET', '/api/tugas/AAAA')).status, 404);
  const besar = await api('POST', '/api/subak', { body: JSON.stringify({ nama: 'x'.repeat(20000) }) });
  assert.equal(besar.status, 413);
});

test('new subak are rate limited per IP', async () => {
  let terakhir;
  for (let i = 0; i < 8; i++) terakhir = await api('POST', '/api/subak', { body: { nama: `Subak ke ${i}` } });
  assert.equal(terakhir.status, 429);
  assert.ok(Number(terakhir.headers.get('retry-after')) > 0);
  assert.equal(terakhir.body.galat.kode, 'terlalu-sering');
});

test('only the page, the docs page and browser code are served as files', async () => {
  for (const ok of ['/', '/api.html', '/web/app.js', '/core/dunia.js']) assert.equal((await fetch(base + ok)).status, 200, ok);
  for (const no of ['/server/app.js', '/package.json', '/.git/config', '/subak.db', '/../etc/passwd']) assert.equal((await fetch(base + no)).status, 404, no);
});

test('OpenAPI document lists every route', async () => {
  const d = (await api('GET', '/api/openapi.json')).body;
  assert.equal(d.openapi, '3.1.0');
  for (const p of ['/api/subak', '/api/tugas', '/api/tugas/{id}', '/api/rapat', '/api/dunia', '/api/peristiwa/aliran']) assert.ok(d.paths[p], p);
});
