// Two ways to talk to the back end with the same methods:
//  - ApiServer: a real Node server over HTTP (+ Server-Sent Events)
//  - ApiDemo:   the same core modules running inside this tab, with a clock
//               that runs 10x faster and can be pushed forward, for GitHub Pages.

import { Layanan, GalatLayanan, BATAS } from '../core/subak.js?v=2';
import { GalatValidasi } from '../core/validasi.js';
import { StoreMemori } from '../core/store-memori.js';
import { Penjadwal, pasangJob } from '../core/penjadwal.js';
import { PembatasLaju, ATURAN_LAJU } from '../core/ratelimit.js';

export class GalatApi extends Error {
  constructor(status, galat) {
    super(galat?.pesan || `Galat ${status}`);
    this.status = status;
    this.galat = galat || {};
  }
}

// ------------------------------------------------------------------ server
export class ApiServer {
  constructor(base) {
    this.base = base.replace(/\/$/, '');
    this.mode = 'server';
    this.kunci = `subak-token:${this.base || location.origin}`;
  }

  async minta(method, path, body) {
    const token = this.token();
    const res = await fetch(this.base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new GalatApi(res.status, data.galat);
    return data;
  }

  token() { return localStorage.getItem(this.kunci); }
  subakKu() {
    const s = localStorage.getItem(`${this.kunci}:subak`);
    return s ? JSON.parse(s) : null;
  }

  async daftarSubak(nama) {
    const s = await this.minta('POST', '/api/subak', { nama });
    localStorage.setItem(this.kunci, s.token);
    localStorage.setItem(`${this.kunci}:subak`, JSON.stringify({ id: s.id, nama: s.nama }));
    return s;
  }

  status() { return this.minta('GET', '/api/status'); }
  dunia() { return this.minta('GET', '/api/dunia'); }
  async tugas() { return (await this.minta('GET', '/api/tugas')).tugas; }
  lihatTugas(id) { return this.minta('GET', `/api/tugas/${id}`); }
  buatTugas(data) { return this.minta('POST', '/api/tugas', data); }
  ubahTugas(id, data) { return this.minta('PATCH', `/api/tugas/${id}`, data); }
  hapusTugas(id) { return this.minta('DELETE', `/api/tugas/${id}`); }
  async rapat() { return (await this.minta('GET', '/api/rapat?batas=200')).rapat; }
  async peristiwa() { return (await this.minta('GET', '/api/peristiwa?setelah=0')).peristiwa; }

  dengar(fn) {
    const es = new EventSource(`${this.base}/api/peristiwa/aliran`);
    es.addEventListener('peristiwa', (m) => fn(JSON.parse(m.data)));
    return () => es.close();
  }
}

// -------------------------------------------------------------------- demo
const KUNCI_DEMO = 'subak-demo-v1';
export const SKALA_DEMO = 600; // 10 world minutes per real second

export class ApiDemo {
  constructor() {
    this.mode = 'demo';
    const lama = localStorage.getItem(KUNCI_DEMO);
    let d = null;
    try { d = lama ? JSON.parse(lama) : null; } catch { d = null; }
    this.store = d ? StoreMemori.muat(d.store) : new StoreMemori();
    this.geser = d?.geser || 0; // how far the demo clock is ahead of real time
    this.jeda = d?.jeda ?? null; // real time when paused, or null
    this.tokenKu = d?.token || null;
    this.subak = d?.subak || null;
    this.now = () => (this.jeda ?? Date.now()) + this.geser;
    this.layanan = new Layanan({ store: this.store, now: this.now, skala: SKALA_DEMO });
    this.pembatas = new PembatasLaju(this.now, ATURAN_LAJU);
    this.penjadwal = new Penjadwal({ store: this.store, now: this.now, catat: (...a) => this.layanan.catat(...a) });
    pasangJob(this.penjadwal, this.layanan, this.pembatas, this.store, { BATAS });
    this.baru = !d;
    this.simpanNanti = null;
    this.layanan.dengar(() => this.simpanSegera());
  }

  async siapkan() {
    if (this.baru) await this.layanan.isiContoh();
    this.baru = false;
    this.simpan();
  }

  simpan() {
    localStorage.setItem(KUNCI_DEMO, JSON.stringify({ store: this.store.simpan(), geser: this.geser, jeda: this.jeda, token: this.tokenKu, subak: this.subak }));
  }
  simpanSegera() {
    clearTimeout(this.simpanNanti);
    this.simpanNanti = setTimeout(() => this.simpan(), 300);
  }

  async jalan(fn, aturanLaju) {
    try {
      if (aturanLaju) {
        const r = this.pembatas.ambil(aturanLaju, 'tab-ini');
        if (!r.ok) throw new GalatLayanan(429, 'terlalu-sering', `Pelan-pelan. Coba lagi ${r.tungguDetik} detik lagi`, { tungguDetik: r.tungguDetik });
      }
      const hasil = await fn();
      this.simpan();
      return hasil;
    } catch (e) {
      if (e instanceof GalatValidasi) throw new GalatApi(422, { kode: 'validasi', pesan: 'Ada kolom yang tidak sah', kolom: e.galat });
      if (e instanceof GalatLayanan) throw new GalatApi(e.status, { kode: e.kode, pesan: e.message, ...e.extra });
      throw e;
    }
  }

  token() { return this.tokenKu; }
  subakKu() { return this.subak; }
  daftarSubak(nama) {
    return this.jalan(async () => {
      const s = await this.layanan.daftarSubak({ nama }, 'tab-ini');
      this.tokenKu = s.token;
      this.subak = { id: s.id, nama: s.nama };
      return s;
    }, 'daftar');
  }

  async status() {
    return { layanan: 'penjadwal-subak', mode: 'demo', dunia: this.layanan.ringkas(), jumlah: this.store.hitungan(), job: this.penjadwal.status(), emberLajuAktif: this.pembatas.ukuran, aturanLaju: ATURAN_LAJU };
  }
  async dunia() { return this.layanan.dunia(); }
  async tugas() { return this.layanan.daftarTugas(); }
  lihatTugas(id) { return this.jalan(() => this.layanan.lihatTugas(id)); }
  buatTugas(data) { return this.jalan(async () => this.layanan.buatTugas(await this.layanan.kenali(this.tokenKu), data), 'tulis'); }
  ubahTugas(id, data) { return this.jalan(async () => this.layanan.ubahTugas(await this.layanan.kenali(this.tokenKu), id, data), 'tulis'); }
  hapusTugas(id) { return this.jalan(async () => this.layanan.hapusTugas(await this.layanan.kenali(this.tokenKu), id), 'tulis'); }
  async rapat() { return this.layanan.riwayatRapat(200); }
  async peristiwa() { return this.store.peristiwaSetelah(0, 100); }
  dengar(fn) { return this.layanan.dengar(fn); }

  // ---- demo-only clock controls ----------------------------------------
  get berjalan() { return this.jeda === null; }
  detak() { return this.penjadwal.detak(); }
  async majukan(menitDunia) {
    // Never more than one world day per tick, same as the server.
    let sisa = menitDunia;
    while (sisa > 0) {
      const n = Math.min(sisa, 1440);
      this.geser += (n * 60000) / SKALA_DEMO;
      await this.penjadwal.detak();
      sisa -= n;
    }
    this.simpan();
  }
  jedaAtauLanjut() {
    if (this.jeda === null) {
      this.jeda = Date.now();
    } else {
      this.geser -= Date.now() - this.jeda; // time stood still while paused
      this.jeda = null;
    }
    this.simpan();
  }
  ulang() {
    localStorage.removeItem(KUNCI_DEMO);
    location.reload();
  }
}

/** ?api=https://host uses that server; same-origin /api/status means we are served by the server; else demo. */
export async function pilihApi() {
  const q = new URLSearchParams(location.search).get('api');
  if (q) return new ApiServer(q);
  try {
    const r = await fetch('api/status', { cache: 'no-store' });
    if (r.ok && (await r.json()).layanan === 'penjadwal-subak') return new ApiServer('');
  } catch { /* no server here */ }
  const d = new ApiDemo();
  await d.siapkan();
  return d;
}
