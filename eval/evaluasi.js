// Evaluation for the README. Compares, on the same workloads:
//   cron   - every job at minute 0 (what most people write)
//   acak   - every job at a random minute (the usual "add jitter" advice)
//   subak  - meetings on, started from cron or from random
//   tanpa-tiru - ablation: meetings on, but jobs ignore neighbours
//   pusat  - one planner that sees everything (greedy local search), as a reference
// Prints Markdown. `npm run evaluasi > docs/evaluasi.md`
import { simulasi, jalankanMenit, jain, BAWAAN } from '../core/dunia.js';
import { bebanContoh } from '../core/beban.js';
import { Layanan } from '../core/subak.js';
import { StoreSqlite } from '../server/store-sqlite.js';

const HARI = Number(process.env.HARI || 10);
const BENIH = (process.env.BENIH || '1,2,3,4,5').split(',').map(Number);

function hariIni(semua, p = BAWAAN) {
  const cache = {};
  let biaya = 0, jalan = 0, puncak = 0, dingin = 0;
  const perTugas = new Map();
  for (let m = 0; m < 1440; m++) {
    const r = jalankanMenit(semua, m, cache, p);
    puncak = Math.max(puncak, r.beban);
    for (const c of r.catatan) {
      biaya += c.biaya; jalan++; dingin += c.dingin;
      const k = perTugas.get(c.tugas) || { b: 0, n: 0 };
      k.b += c.biaya; k.n++; perTugas.set(c.tugas, k);
    }
  }
  const adil = jain(semua.map((t) => perTugas.get(t.id)).filter(Boolean).map((k, i) => k.b / k.n));
  return { biaya, perJalan: biaya / jalan, puncak, dingin, adil };
}

function pusat(awal) {
  const b = awal.map((t) => ({ ...t }));
  let best = hariIni(b).biaya;
  for (let pass = 0; pass < 3; pass++) {
    let ada = false;
    for (const t of b) {
      let bs = t.slot;
      for (let s = 0; s < t.periode; s++) {
        t.slot = s;
        const v = hariIni(b).biaya;
        if (v < best - 1e-9) { best = v; bs = s; ada = true; }
      }
      t.slot = bs;
    }
    if (!ada) break;
  }
  return b;
}

const rata = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const f1 = (x) => x.toFixed(1);
const f2 = (x) => x.toFixed(2);

function bandingkan(n) {
  const baris = {};
  const tambah = (nama, h, extra = {}) => {
    (baris[nama] ||= []).push({ ...h, ...extra });
  };
  for (const seed of BENIH) {
    const nol = bebanContoh({ n, seed, slot: 'nol' });
    const ac = bebanContoh({ n, seed, slot: 'acak' });
    tambah('cron (semua di menit 0)', hariIni(nol));
    tambah('acak (jitter)', hariIni(ac));
    for (const [nama, awal, p] of [
      ['subak, mulai dari cron', nol, BAWAAN],
      ['subak, mulai dari acak', ac, BAWAAN],
      ['tanpa tiru (ablasi), mulai dari cron', nol, { ...BAWAAN, tiru: false }],
    ]) {
      const s = simulasi(awal, { hari: HARI, seed, p });
      const akhir = hariIni(s.akhir);
      const target = akhir.biaya / 4 * 1.05;
      const konvergen = s.jendela.findIndex((j) => j.biaya <= target) + 1;
      tambah(nama, akhir, { pindah: s.jumlahUbah, konvergen });
    }
    tambah('pusat (tahu semuanya)', hariIni(pusat(ac)));
  }
  const acuan = rata(baris['pusat (tahu semuanya)'].map((h) => h.biaya));
  const cron = rata(baris['cron (semua di menit 0)'].map((h) => h.biaya));
  console.log(`\n### ${n} tugas, kapasitas ${BAWAAN.kapasitas}, rata-rata ${BENIH.length} benih, hari ke-${HARI}\n`);
  console.log('| Cara | Biaya per hari | vs cron | vs pusat | Biaya per jalan | Beban puncak | Ambil dingin | Keadilan (Jain) | Rapat sampai 5% dari akhir |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const [nama, hs] of Object.entries(baris)) {
    const b = rata(hs.map((h) => h.biaya));
    const k = hs[0].konvergen !== undefined ? f1(rata(hs.map((h) => h.konvergen))) : '-';
    console.log(`| ${nama} | ${Math.round(b)} | ${f1((b / cron - 1) * 100)}% | ${f1((b / acuan - 1) * 100)}% | ${f2(rata(hs.map((h) => h.perJalan)))} | ${f1(rata(hs.map((h) => h.puncak)))} | ${Math.round(rata(hs.map((h) => h.dingin)))} | ${f2(rata(hs.map((h) => h.adil)))} | ${k} |`);
  }
}

console.log('# Evaluasi Penjadwal Subak\n');
console.log(`Dibuat oleh \`npm run evaluasi\`. Parameter: ${JSON.stringify(BAWAAN)}.`);
for (const n of [30, 60]) bandingkan(n);

// Speed of the real service on SQLite: world minutes per second with 200 jobs.
{
  const store = new StoreSqlite();
  let t = 0;
  const L = new Layanan({ store, now: () => t });
  const subak = await L.kenali((await L.daftarSubak({ nama: 'Subak Ukur' })).token);
  const beban = bebanContoh({ n: 200, seed: 9, slot: 'acak' });
  const s2 = [];
  for (let i = 0; i < 17; i++) s2.push(await L.kenali((await L.daftarSubak({ nama: `Subak Ukur ${i}` })).token));
  for (const [i, b] of beban.entries()) await L.buatTugas(s2[i % s2.length], { nama: b.nama, sumber: b.sumber, periode: b.periode, slot: b.slot, berat: b.berat });
  const mulai = performance.now();
  t += 60000 * 24; // one world day
  const ran = L.majuSampai(t);
  const ms = performance.now() - mulai;
  console.log(`\n### Kecepatan layanan asli (SQLite, 200 tugas)\n`);
  console.log(`${ran} menit dunia (${store.hitungan().jalan} jalan tugas, ${store.hitungan().rapat} rapat) diproses dalam ${Math.round(ms)} ms, yaitu ${Math.round(ran / (ms / 1000))} menit dunia per detik. Server memakai 1 menit dunia per detik, jadi sisa waktunya sangat lega.`);
  void subak;
}
