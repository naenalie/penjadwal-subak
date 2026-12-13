// The model behind Penjadwal Subak.
//
// Many tenants run periodic jobs on one shared server. Two forces pull on
// every job's start minute, the same two that pull on a Balinese subak's
// planting date (Lansing & Kremer 1993):
//
//   air  (water)  - the server has a fixed capacity per minute. Jobs that start
//                   in the same minute queue behind each other. Staggering helps.
//   hama (pests)  - jobs read upstream sources. A source fetched less than
//                   TTL minutes ago is still warm in the shared cache; a cold
//                   fetch is expensive. Starting together with jobs that read
//                   the same sources helps.
//
// Nobody sees the whole schedule. At each "rapat" (temple meeting) every
// unlocked job looks only at its neighbours (jobs that share a source) and,
// if one of them did better per unit of weight, copies that neighbour's
// start minute. This file is pure: no I/O, no clock, deterministic with a seed.

export const SUMBER = {
  'kurs-rupiah': 'Kurs rupiah',
  cuaca: 'Prakiraan cuaca',
  'harga-cabai': 'Harga cabai',
  'jadwal-kereta': 'Jadwal kereta',
  gempa: 'Info gempa',
  'kualitas-udara': 'Kualitas udara',
  'harga-emas': 'Harga emas',
  'berita-kampus': 'Berita kampus',
};

export const PERIODE = [10, 15, 20, 30, 60];

export const BAWAAN = {
  kapasitas: 8,        // weight units the server can start per minute
  ttl: 1,              // a fetch is shared only by jobs that start in the same minute
  biayaDingin: 6,      // cost of a cold fetch
  biayaHangat: 1,      // cost of a warm (cache hit) fetch
  biayaAntre: 3,       // cost per weight unit for each full capacity of overload
  rapatSetiap: 360,    // minutes between meetings
  peluangTiru: 0.3,    // chance a job takes part in a given meeting
  jumlahCoba: 2,       // random minutes a job also weighs at each meeting
  tiru: true,          // false = ablation: ignore neighbours, weigh random minutes only
};

/** Small seeded PRNG (mulberry32) so runs and tests repeat exactly. */
export function acak(seed) {
  let a = seed >>> 0; // seed, or a saved state from f.keadaan()
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.keadaan = () => a;
  return f;
}

export const jatuhTempo = (tugas, menit) => menit % tugas.periode === tugas.slot;

/**
 * Run one minute. `cache` maps source -> minute last fetched and is updated.
 * Returns one record per job that ran.
 */
export function jalankanMenit(semua, menit, cache, p = BAWAAN) {
  const jalan = semua.filter((t) => jatuhTempo(t, menit));
  if (!jalan.length) return { beban: 0, catatan: [] };
  const beban = jalan.reduce((s, t) => s + t.berat, 0);
  const lebih = Math.max(0, beban - p.kapasitas) / p.kapasitas;
  const catatan = [];
  for (const t of jalan) {
    let hama = 0;
    let dingin = 0;
    for (const s of t.sumber) {
      const terakhir = cache[s];
      if (terakhir !== undefined && menit - terakhir < p.ttl) {
        hama += p.biayaHangat;
      } else {
        hama += p.biayaDingin;
        dingin++;
        cache[s] = menit;
      }
    }
    const air = Math.round(t.berat * lebih * p.biayaAntre * 100) / 100;
    catatan.push({ tugas: t.id, menit, beban, air, hama, dingin, biaya: Math.round((t.berat + air + hama) * 100) / 100 });
  }
  return { beban, catatan };
}

const berbagi = (a, b) => a.sumber.some((s) => b.sumber.includes(s));
const LCM = 60; // every allowed period divides 60, so one hour repeats forever

/**
 * What job `t` would pay per run, on average over an hour, if it started at
 * `slot` while everyone else stays where they are. Uses only what the temple
 * board shows: how much weight starts in each minute and which sources are
 * fetched in it. Order inside a minute is ignored (a shared fetch counts warm).
 */
export function perkiraan(t, slot, papan, p = BAWAAN) {
  let total = 0;
  let n = 0;
  for (let m = slot; m < LCM; m += t.periode) {
    const kotak = papan[m];
    const beban = kotak.beban + t.berat;
    const air = t.berat * (Math.max(0, beban - p.kapasitas) / p.kapasitas) * p.biayaAntre;
    let hama = 0;
    for (const s of t.sumber) hama += kotak.sumber[s] ? p.biayaHangat : p.biayaDingin;
    total += t.berat + air + hama;
    n++;
  }
  return total / n;
}

/** The temple board: per minute of the hour, weight that starts and sources read, without `kecuali`. */
export function papanPura(semua, kecuali = null) {
  const papan = Array.from({ length: LCM }, () => ({ beban: 0, sumber: {} }));
  for (const t of semua) {
    if (kecuali && t.id === kecuali.id) continue;
    for (let m = t.slot; m < LCM; m += t.periode) {
      papan[m].beban += t.berat;
      for (const s of t.sumber) papan[m].sumber[s] = (papan[m].sumber[s] || 0) + 1;
    }
  }
  return papan;
}

/**
 * One temple meeting. Each unlocked job may only choose a start minute it can
 * see at the temple: its own, or one used by a neighbour (a job that reads one
 * of the same sources), plus a couple of random minutes it is curious about. It
 * moves only if the board says that minute is clearly cheaper, and only with
 * probability `peluangTiru`, so not everyone jumps at once. Decisions are
 * made from the old schedule and applied together. Returns the changes; does
 * not mutate `semua`.
 */
export function rapat(semua, rng, p = BAWAAN) {
  const ubah = [];
  for (const t of semua) {
    if (t.kunci) continue;
    if (rng() >= p.peluangTiru) continue;
    const papan = papanPura(semua, t);
    const kini = perkiraan(t, t.slot, papan, p);
    const calon = new Map();
    for (const n of p.tiru === false ? [] : semua) {
      if (n.id !== t.id && berbagi(t, n)) {
        const s = n.slot % t.periode;
        if (!calon.has(s)) calon.set(s, n.id);
      }
    }
    for (let i = 0; i < p.jumlahCoba; i++) {
      const s = Math.floor(rng() * t.periode);
      if (!calon.has(s)) calon.set(s, null);
    }
    let terbaik = null;
    for (const [s, contoh] of calon) {
      if (s === t.slot) continue;
      const biaya = perkiraan(t, s, papan, p);
      if (!terbaik || biaya < terbaik.biaya) terbaik = { s, contoh, biaya };
    }
    if (!terbaik || terbaik.biaya > kini * 0.95) continue;
    ubah.push({
      tugas: t.id,
      dari: t.slot,
      ke: terbaik.s,
      alasan: terbaik.contoh ? 'tiru' : 'coba',
      contoh: terbaik.contoh,
      perkiraanDari: Math.round(kini * 100) / 100,
      perkiraanKe: Math.round(terbaik.biaya * 100) / 100,
    });
  }
  return ubah;
}

/** Jain's fairness index over positive values (1 = perfectly even). */
export function jain(nilai) {
  const v = nilai.filter((x) => x > 0);
  if (!v.length) return 1;
  const s = v.reduce((a, b) => a + b, 0);
  const s2 = v.reduce((a, b) => a + b * b, 0);
  return (s * s) / (v.length * s2);
}

/**
 * Simulate `hari` days without a database. Used by the evaluation script and
 * by tests. `strategi` is 'subak' (meetings on) or 'diam' (schedule frozen).
 */
export function simulasi(tugasAwal, { hari = 3, strategi = 'subak', seed = 1, p = BAWAAN } = {}) {
  const semua = tugasAwal.map((t) => ({ ...t }));
  const rng = acak(seed);
  const cache = {};
  const jendela = [];
  let kumpul = new Map();
  let biayaJendela = 0;
  let puncak = 0;
  let dingin = 0;
  let jumlahUbah = 0;
  for (let m = 0; m < hari * 1440; m++) {
    const { beban, catatan } = jalankanMenit(semua, m, cache, p);
    puncak = Math.max(puncak, beban);
    for (const c of catatan) {
      biayaJendela += c.biaya;
      dingin += c.dingin;
      const k = kumpul.get(c.tugas) || { biaya: 0, n: 0 };
      k.biaya += c.biaya;
      k.n++;
      kumpul.set(c.tugas, k);
    }
    if ((m + 1) % p.rapatSetiap === 0) {
      const skor = {};
      const perJalan = [];
      for (const t of semua) {
        const k = kumpul.get(t.id);
        if (k) {
          skor[t.id] = k.biaya / k.n / t.berat;
          perJalan.push(k.biaya / k.n / t.berat);
        }
      }
      const ubah = strategi === 'subak' ? rapat(semua, rng, p) : [];
      for (const u of ubah) semua.find((t) => t.id === u.tugas).slot = u.ke;
      jumlahUbah += ubah.length;
      jendela.push({ menit: m + 1, biaya: Math.round(biayaJendela), puncak, dingin, adil: jain(perJalan), ubah: ubah.length });
      kumpul = new Map();
      biayaJendela = 0;
      puncak = 0;
      dingin = 0;
    }
  }
  return { jendela, akhir: semua, jumlahUbah };
}
