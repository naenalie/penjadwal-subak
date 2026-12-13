// HTTP layer: routing, auth, CORS, rate limiting, JSON errors, SSE, static files.
// No framework, only node:http, so every part is visible.

import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Layanan, GalatLayanan, BATAS } from '../core/subak.js';
import { GalatValidasi } from '../core/validasi.js';
import { PembatasLaju, ATURAN_LAJU } from '../core/ratelimit.js';
import { Penjadwal, pasangJob } from '../core/penjadwal.js';
import { spesifikasiOpenApi } from '../core/openapi.js';

const AKAR = fileURLToPath(new URL('..', import.meta.url));
const BOLEH_STATIS = ['index.html', 'api.html', 'web' + sep, 'core' + sep];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2',
};
const BATAS_BADAN = 16 * 1024;

export function buatAplikasi({ store, now = () => Date.now(), garam = 'ganti-garam-ini', percayaProxy = false, log = console.log, skala = 60 }) {
  const layanan = new Layanan({ store, now, skala });
  const pembatas = new PembatasLaju(now, ATURAN_LAJU);
  const penjadwal = new Penjadwal({ store, now, catat: (...a) => layanan.catat(...a) });
  pasangJob(penjadwal, layanan, pembatas, store, { BATAS });
  const aliran = new Set(); // open SSE responses
  const mulai = now();

  layanan.dengar((e) => {
    const data = `id: ${e.id}\nevent: peristiwa\ndata: ${JSON.stringify(e)}\n\n`;
    for (const res of aliran) res.write(data);
  });

  const ipDari = (req) => {
    const fwd = percayaProxy && req.headers['x-forwarded-for'];
    return (fwd ? String(fwd).split(',')[0].trim() : req.socket.remoteAddress) || 'tidak-diketahui';
  };
  const hashIp = (ip) => createHash('sha256').update(garam + ip).digest('hex').slice(0, 24);

  function kirim(res, status, body, extra = {}) {
    const json = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
    res.end(json);
  }

  function batasi(req, res, aturan, kunci) {
    const r = pembatas.ambil(aturan, kunci);
    res.setHeader('x-ratelimit-rule', aturan);
    res.setHeader('x-ratelimit-remaining', String(r.sisa));
    if (!r.ok) {
      res.setHeader('retry-after', String(r.tungguDetik));
      throw new GalatLayanan(429, 'terlalu-sering', `Pelan-pelan. Coba lagi ${r.tungguDetik} detik lagi`, { tungguDetik: r.tungguDetik });
    }
  }

  async function bacaJson(req) {
    const tipe = req.headers['content-type'] || '';
    if (!tipe.startsWith('application/json')) throw new GalatLayanan(415, 'bukan-json', 'Kirim badan permintaan sebagai application/json');
    let ukuran = 0;
    const potong = [];
    for await (const c of req) {
      ukuran += c.length;
      if (ukuran > BATAS_BADAN) throw new GalatLayanan(413, 'terlalu-besar', 'Badan permintaan maksimal 16 KB');
      potong.push(c);
    }
    try {
      return JSON.parse(Buffer.concat(potong).toString('utf8') || 'null');
    } catch {
      throw new GalatLayanan(400, 'json-rusak', 'JSON tidak bisa dibaca');
    }
  }

  const token = (req) => {
    const h = req.headers.authorization || '';
    return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
  };

  const ID = '([a-z2-9]{8})';
  // [method, pattern, handler(req, res, params, ip)]
  const rute = [
    ['GET', /^\/api\/status$/, async () => ({
      layanan: 'penjadwal-subak',
      mode: 'server',
      waktuServer: new Date(now()).toISOString(),
      hidupSejak: new Date(mulai).toISOString(),
      dunia: layanan.ringkas(),
      jumlah: store.hitungan(),
      job: penjadwal.status(),
      emberLajuAktif: pembatas.ukuran,
      aturanLaju: ATURAN_LAJU,
      penontonLangsung: aliran.size,
    })],
    ['GET', /^\/api\/openapi\.json$/, async () => spesifikasiOpenApi()],
    ['GET', /^\/api\/dunia$/, async () => layanan.dunia()],
    ['GET', /^\/api\/subak$/, async () => ({ subak: layanan.daftarSubakPublik() })],
    ['POST', /^\/api\/subak$/, async (req, res, p, ip) => {
      batasi(req, res, 'daftar', ip);
      return [201, await layanan.daftarSubak(await bacaJson(req), hashIp(ip))];
    }],
    ['GET', /^\/api\/tugas$/, async () => ({ tugas: layanan.daftarTugas() })],
    ['POST', /^\/api\/tugas$/, async (req, res, p, ip) => {
      const siapa = await layanan.kenali(token(req));
      batasi(req, res, 'tulis', ip);
      return [201, await layanan.buatTugas(siapa, await bacaJson(req))];
    }],
    ['GET', new RegExp(`^/api/tugas/${ID}$`), async (req, res, p) => layanan.lihatTugas(p[1])],
    ['PATCH', new RegExp(`^/api/tugas/${ID}$`), async (req, res, p, ip) => {
      const siapa = await layanan.kenali(token(req));
      batasi(req, res, 'tulis', ip);
      return layanan.ubahTugas(siapa, p[1], await bacaJson(req));
    }],
    ['DELETE', new RegExp(`^/api/tugas/${ID}$`), async (req, res, p, ip) => {
      const siapa = await layanan.kenali(token(req));
      batasi(req, res, 'tulis', ip);
      return layanan.hapusTugas(siapa, p[1]);
    }],
    ['GET', /^\/api\/rapat$/, async (req) => {
      const u = new URL(req.url, 'http://x');
      const batas = Math.min(500, Math.max(1, Number.parseInt(u.searchParams.get('batas') || '100', 10) || 100));
      return { rapat: layanan.riwayatRapat(batas) };
    }],
    ['GET', /^\/api\/peristiwa$/, async (req) => {
      const u = new URL(req.url, 'http://x');
      const setelah = Math.max(0, Number.parseInt(u.searchParams.get('setelah') || '0', 10) || 0);
      return { peristiwa: store.peristiwaSetelah(setelah, 100) };
    }],
  ];

  function bukaAliran(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const dari = Number.parseInt(req.headers['last-event-id'] || '0', 10) || 0;
    const awal = dari ? store.peristiwaSetelah(dari, 100) : store.peristiwaSetelah(0, 30);
    for (const e of awal) res.write(`id: ${e.id}\nevent: peristiwa\ndata: ${JSON.stringify(e)}\n\n`);
    res.write('retry: 3000\n\n');
    aliran.add(res);
    const detak = setInterval(() => res.write(': detak\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(detak);
      aliran.delete(res);
    });
  }

  async function statis(req, res, path) {
    let rel = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
    rel = normalize(rel);
    if (rel.startsWith('..') || !BOLEH_STATIS.some((b) => rel === b || rel.startsWith(b))) return false;
    const file = join(AKAR, rel);
    try {
      if (!(await stat(file)).isFile()) return false;
    } catch {
      return false;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(await readFile(file));
    return true;
  }

  async function tangani(req, res) {
    const mulaiMs = performance.now();
    const id = randomUUID().slice(0, 8);
    res.setHeader('x-request-id', id);
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', 'authorization, content-type, last-event-id');
    res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('access-control-expose-headers', 'retry-after, x-ratelimit-remaining, x-ratelimit-rule, x-request-id');
    res.setHeader('x-content-type-options', 'nosniff');
    const ip = ipDari(req);
    const { pathname } = new URL(req.url, 'http://x');
    res.on('finish', () => log(`${req.method} ${pathname} ${res.statusCode} ${(performance.now() - mulaiMs).toFixed(1)}ms [${id}]`));
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      if (pathname.startsWith('/api/')) {
        batasi(req, res, 'umum', ip);
        if (req.method === 'GET' && pathname === '/api/peristiwa/aliran') return bukaAliran(req, res);
        let cocokJalur = false;
        for (const [m, pola, fn] of rute) {
          const p = pola.exec(pathname);
          if (!p) continue;
          cocokJalur = true;
          if (m !== req.method) continue;
          const out = await fn(req, res, p, ip);
          const [status, body] = Array.isArray(out) ? out : [200, out];
          return kirim(res, status, body);
        }
        if (cocokJalur) throw new GalatLayanan(405, 'metode-salah', `Metode ${req.method} tidak didukung di sini`);
        throw new GalatLayanan(404, 'jalur-tidak-ada', 'Jalur API tidak ada. Lihat /api/openapi.json');
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && (await statis(req, res, pathname))) return;
      kirim(res, 404, { galat: { kode: 'tidak-ada', pesan: 'Halaman tidak ada' } });
    } catch (e) {
      if (e instanceof GalatValidasi) {
        kirim(res, 422, { galat: { kode: 'validasi', pesan: 'Ada kolom yang tidak sah', kolom: e.galat } });
      } else if (e instanceof GalatLayanan) {
        kirim(res, e.status, { galat: { kode: e.kode, pesan: e.message, ...e.extra } });
      } else {
        log(`[${id}] galat tak terduga`, e);
        kirim(res, 500, { galat: { kode: 'galat-server', pesan: 'Server tersandung. Coba lagi sebentar' } });
      }
    }
  }

  const server = http.createServer((req, res) => {
    tangani(req, res);
  });
  return { server, layanan, penjadwal, pembatas, store, tutupAliran: () => { for (const r of aliran) r.end(); aliran.clear(); } };
}
