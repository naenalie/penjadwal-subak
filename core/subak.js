// The Penjadwal Subak service. Every rule lives here, so the Node server and
// the in-browser demo run exactly the same code over different stores.
//
// Time: the world has its own minute counter. `majuSampai(now)` maps real
// time to world minutes (`skala` world minutes per real minute, 60 by
// default, so a world day takes 24 real minutes) and runs every minute in
// between. Every `rapatSetiap` world minutes the temple meeting is held.

import { randomBytes, toB64u, sha256Hex, shortId } from './bytes.js';
import { periksa, aturan, GalatValidasi } from './validasi.js';
import { SUMBER, PERIODE, BAWAAN, acak, jalankanMenit, rapat, papanPura, perkiraan, jain } from './dunia.js';
import { bebanContoh } from './beban.js';

// Nama yang sudah diawali "Subak" tidak diberi awalan lagi.
// Kalimat log untuk perubahan tugas, misalnya "mengunci tugas" atau "memindah ke menit 4 tugas".
function uraikanUbah(patch) {
  const bagian = [];
  if (patch.kunci === true) bagian.push('mengunci menit');
  if (patch.kunci === false) bagian.push('membuka kunci');
  if (patch.slot !== undefined) bagian.push(`memindah ke menit ${patch.slot}`);
  if (patch.berat !== undefined) bagian.push(`mengubah berat jadi ${patch.berat}`);
  return bagian.length ? bagian.join(', ') + ' untuk' : 'menyimpan';
}

function sebutSubak(nama) {
  return /^subak\b/i.test(nama) ? nama : `Subak ${nama}`;
}

export class GalatLayanan extends Error {
  constructor(status, kode, pesan, extra = {}) {
    super(pesan);
    this.status = status;
    this.kode = kode;
    this.extra = extra;
  }
}

export const BATAS = { tugasPerSubak: 12, tugasTotal: 200, simpanJalanMenit: 3 * 1440, kejarMaks: 1440 };

const ATURAN_SUMBER = (v) => {
  if (!Array.isArray(v)) return 'harus berupa daftar';
  if (v.length < 1 || v.length > 4) return 'pilih 1 sampai 4 sumber';
  if (new Set(v).size !== v.length) return 'ada sumber yang dobel';
  const asing = v.filter((s) => !(s in SUMBER));
  return asing.length ? `sumber tidak dikenal: ${asing.join(', ')}` : null;
};
const ATURAN_PERIODE = (wajib) => (v) => {
  if (v === undefined) return wajib ? 'wajib diisi' : null;
  return PERIODE.includes(v) ? null : `harus salah satu dari ${PERIODE.join(', ')}`;
};
const ATURAN_BOOL = (v) => (v === undefined || typeof v === 'boolean' ? null : 'harus true atau false');

export const SKEMA_SUBAK = { nama: aturan.teks({ min: 3, max: 40 }) };
export const SKEMA_TUGAS = {
  nama: aturan.teks({ min: 3, max: 40 }),
  sumber: ATURAN_SUMBER,
  periode: ATURAN_PERIODE(true),
  slot: aturan.bulat({ min: 0, max: 59, wajib: false }),
  berat: aturan.bulat({ min: 1, max: 5, wajib: false }),
  kunci: ATURAN_BOOL,
};
export const SKEMA_UBAH = {
  slot: aturan.bulat({ min: 0, max: 59, wajib: false }),
  berat: aturan.bulat({ min: 1, max: 5, wajib: false }),
  kunci: ATURAN_BOOL,
};

const jam = (menit) => {
  const m = ((menit % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const bulat2 = (x) => Math.round(x * 100) / 100;

function jendelaBaru() {
  return { biaya: 0, jalan: 0, puncak: 0, dingin: 0, perTugas: {} };
}

export class Layanan {
  constructor({ store, now = () => Date.now(), skala = 60, p = BAWAAN, seed = 20261213 }) {
    this.store = store;
    this.now = now;
    this.skala = skala;
    this.p = p;
    this.pendengar = new Set();
    if (!store.dunia()) {
      store.simpanDunia({ menit: 0, mulai: now(), cache: {}, rng: seed >>> 0, jendela: jendelaBaru(), rapatKe: 0 });
    }
  }

  // ---- log -------------------------------------------------------------
  catat(jenis, tugas, pesan) {
    const e = this.store.tambahPeristiwa({ waktu: this.now(), menit: this.store.dunia()?.menit ?? 0, jenis, tugas: tugas ?? null, pesan });
    for (const f of this.pendengar) {
      try { f(e); } catch { /* a broken listener must not break the service */ }
    }
    return e;
  }

  dengar(f) {
    this.pendengar.add(f);
    return () => this.pendengar.delete(f);
  }

  // ---- tenants (subak) -------------------------------------------------
  async daftarSubak(body, ipHash = null) {
    const d = periksa(body, SKEMA_SUBAK);
    const token = toB64u(randomBytes(24));
    const id = shortId(8);
    this.store.tambahSubak({ id, nama: d.nama.trim(), tokenHash: await sha256Hex(token), ipHash, dibuat: this.now() });
    this.catat('subak', null, `${sebutSubak(d.nama.trim())} bergabung`);
    return { id, nama: d.nama.trim(), token };
  }

  async kenali(token) {
    if (!token) throw new GalatLayanan(401, 'perlu-token', 'Sertakan token subak di header Authorization: Bearer <token>');
    const s = this.store.subakDariToken(await sha256Hex(token));
    if (!s) throw new GalatLayanan(401, 'token-salah', 'Token tidak dikenal');
    return s;
  }

  daftarSubakPublik() {
    const tugas = this.store.semuaTugas();
    return this.store.semuaSubak().map((s) => ({
      id: s.id,
      nama: s.nama,
      jumlahTugas: tugas.filter((t) => t.subak === s.id).length,
    }));
  }

  // ---- jobs ------------------------------------------------------------
  publik(t, papan) {
    const jendela = this.store.dunia().jendela.perTugas[t.id];
    const subak = this.store.subak(t.subak);
    return {
      id: t.id,
      nama: t.nama,
      subak: t.subak,
      namaSubak: subak?.nama ?? null,
      sumber: t.sumber,
      periode: t.periode,
      slot: t.slot,
      jadwalCron: `${this.cronMenit(t)} * * * *`,
      berat: t.berat,
      kunci: t.kunci,
      dibuat: new Date(t.dibuat).toISOString(),
      jumlahPindah: t.jumlahPindah,
      biayaRataJendelaIni: jendela ? bulat2(jendela.biaya / jendela.n) : null,
      perkiraanBiaya: papan ? bulat2(perkiraan(t, t.slot, papanPura(this.store.semuaTugas(), t), this.p)) : undefined,
    };
  }

  cronMenit(t) {
    const out = [];
    for (let m = t.slot; m < 60; m += t.periode) out.push(m);
    return out.join(',');
  }

  async buatTugas(subak, body) {
    const d = periksa(body, SKEMA_TUGAS, (x) => (x.slot !== undefined && x.slot >= x.periode ? { slot: `harus di bawah periode (${x.periode})` } : null));
    return this.store.transaksi(() => {
      const semua = this.store.semuaTugas();
      if (semua.filter((t) => t.subak === subak.id).length >= BATAS.tugasPerSubak) {
        throw new GalatLayanan(409, 'tugas-penuh', `Satu subak paling banyak punya ${BATAS.tugasPerSubak} tugas`);
      }
      if (semua.length >= BATAS.tugasTotal) throw new GalatLayanan(409, 'server-penuh', 'Server sedang penuh. Hapus tugas lama dulu');
      const t = {
        id: shortId(8),
        subak: subak.id,
        nama: d.nama.trim(),
        sumber: d.sumber,
        periode: d.periode,
        slot: d.slot ?? 0,
        berat: d.berat ?? 1,
        kunci: d.kunci ?? false,
        dibuat: this.now(),
        jumlahPindah: 0,
      };
      this.store.tambahTugas(t);
      this.catat('tugas', t.id, `${sebutSubak(subak.nama)} menambah tugas ${t.nama} (setiap ${t.periode} menit, mulai menit ${t.slot})`);
      return this.publik(t, true);
    });
  }

  daftarTugas() {
    return this.store.semuaTugas().map((t) => this.publik(t, false));
  }

  lihatTugas(id) {
    const t = this.store.tugas(id);
    if (!t) throw new GalatLayanan(404, 'tugas-tidak-ada', 'Tugas tidak ditemukan');
    const riwayat = this.store
      .semuaRapat(200)
      .flatMap((r) => r.ubah.filter((u) => u.tugas === id).map((u) => ({ rapatKe: r.ke, menit: r.menit, ...u })))
      .slice(0, 20);
    return { ...this.publik(t, true), jalanTerakhir: this.store.jalanTugas(id, 20), riwayatPindah: riwayat };
  }

  ubahTugas(subak, id, body) {
    const d = periksa(body, SKEMA_UBAH);
    return this.store.transaksi(() => {
      const t = this.store.tugas(id);
      if (!t) throw new GalatLayanan(404, 'tugas-tidak-ada', 'Tugas tidak ditemukan');
      if (t.subak !== subak.id) throw new GalatLayanan(403, 'bukan-milikmu', 'Tugas ini milik subak lain');
      if (d.slot !== undefined && d.slot >= t.periode) throw new GalatValidasi({ slot: `harus di bawah periode (${t.periode})` });
      const patch = {};
      for (const k of ['slot', 'berat', 'kunci']) if (d[k] !== undefined) patch[k] = d[k];
      this.store.ubahTugas(id, patch);
      this.catat('tugas', id, `${sebutSubak(subak.nama)} ${uraikanUbah(patch)} tugas ${t.nama}`);
      return this.publik(this.store.tugas(id), true);
    });
  }

  hapusTugas(subak, id) {
    return this.store.transaksi(() => {
      const t = this.store.tugas(id);
      if (!t) throw new GalatLayanan(404, 'tugas-tidak-ada', 'Tugas tidak ditemukan');
      if (t.subak !== subak.id) throw new GalatLayanan(403, 'bukan-milikmu', 'Tugas ini milik subak lain');
      this.store.hapusTugas(id);
      this.catat('tugas', id, `${sebutSubak(subak.nama)} menghapus tugas ${t.nama}`);
      return { dihapus: id };
    });
  }

  // ---- the world -------------------------------------------------------
  menitSeharusnya(nowMs) {
    const d = this.store.dunia();
    return Math.floor(((nowMs - d.mulai) * this.skala) / 60000);
  }

  /** Run world minutes until real time `nowMs`. Returns how many ran. */
  majuSampai(nowMs = this.now()) {
    const target = this.menitSeharusnya(nowMs);
    const d = this.store.dunia();
    if (target - d.menit > 2 * BATAS.kejarMaks) {
      // Down for days: skip ahead instead of replaying everything.
      const lompat = target - BATAS.kejarMaks;
      this.store.simpanDunia({ ...d, menit: lompat, cache: {} });
      this.catat('dunia', null, `Server lama mati; jam dunia dilompatkan ke hari ${Math.floor(lompat / 1440) + 1} ${jam(lompat)}`);
    }
    const sisa = target - this.store.dunia().menit;
    return sisa > 0 ? this.maju(Math.min(sisa, BATAS.kejarMaks)) : 0;
  }

  /** Run `n` world minutes. */
  maju(n) {
    let ran = 0;
    for (let i = 0; i < n; i++) {
      this.store.transaksi(() => {
        const d = this.store.dunia();
        const semua = this.store.semuaTugas();
        const { beban, catatan } = jalankanMenit(semua, d.menit, d.cache, this.p);
        if (catatan.length) this.store.tambahJalan(catatan);
        const j = d.jendela;
        j.puncak = Math.max(j.puncak, beban);
        for (const c of catatan) {
          j.biaya += c.biaya;
          j.jalan++;
          j.dingin += c.dingin;
          const k = j.perTugas[c.tugas] || (j.perTugas[c.tugas] = { biaya: 0, n: 0 });
          k.biaya += c.biaya;
          k.n++;
        }
        // drop cache entries nobody can hit any more
        for (const s of Object.keys(d.cache)) if (d.menit - d.cache[s] >= this.p.ttl) delete d.cache[s];
        d.menit++;
        this.store.simpanDunia(d);
        if (d.menit % this.p.rapatSetiap === 0) this.adakanRapat();
      });
      ran++;
    }
    return ran;
  }

  /** The temple meeting: score the window, let jobs move, start a new window. */
  adakanRapat() {
    const d = this.store.dunia();
    const semua = this.store.semuaTugas();
    const rng = acak(d.rng);
    const namaDari = (id) => semua.find((x) => x.id === id)?.nama;
    // Nama ikut disimpan supaya catatan rapat tetap terbaca walau tugasnya nanti dihapus.
    const ubah = rapat(semua, rng, this.p).map((u) => ({
      ...u,
      nama: namaDari(u.tugas),
      ...(u.contoh ? { namaContoh: namaDari(u.contoh) } : {}),
    }));
    const j = d.jendela;
    const perBerat = semua.filter((t) => j.perTugas[t.id]).map((t) => j.perTugas[t.id].biaya / j.perTugas[t.id].n / t.berat);
    const ke = d.rapatKe + 1;
    const catatan = {
      ke,
      menit: d.menit,
      ubah,
      biaya: Math.round(j.biaya),
      jalan: j.jalan,
      biayaPerJalan: j.jalan ? bulat2(j.biaya / j.jalan) : 0,
      puncak: j.puncak,
      dingin: j.dingin,
      adil: bulat2(jain(perBerat)),
      jumlahTugas: semua.length,
    };
    for (const u of ubah) {
      const t = semua.find((x) => x.id === u.tugas);
      this.store.ubahTugas(u.tugas, { slot: u.ke, jumlahPindah: t.jumlahPindah + 1 });
    }
    this.store.tambahRapat(catatan);
    this.store.simpanDunia({ ...d, rng: rng.keadaan(), jendela: jendelaBaru(), rapatKe: ke });
    const nama = (id) => semua.find((x) => x.id === id)?.nama ?? id;
    this.catat('rapat', null, `Rapat ke-${ke} (hari ${Math.floor(d.menit / 1440) + 1}, ${jam(d.menit)}): biaya per jalan ${catatan.biayaPerJalan}, ${ubah.length} tugas pindah`);
    for (const u of ubah.slice(0, 12)) {
      const alasan = u.contoh ? `ikut ${nama(u.contoh)}` : 'mencoba menit baru';
      this.catat('pindah', u.tugas, `${nama(u.tugas)}: menit ${u.dari} → ${u.ke}, ${alasan} (perkiraan ${u.perkiraanDari} → ${u.perkiraanKe})`);
    }
    return catatan;
  }

  dunia() {
    const d = this.store.dunia();
    const semua = this.store.semuaTugas();
    const papan = papanPura(semua).map((k, menit) => ({
      menit,
      beban: k.beban,
      tugas: semua.filter((t) => menit % t.periode === t.slot).map((t) => t.id),
      sumber: Object.keys(k.sumber),
    }));
    return {
      menit: d.menit,
      hari: Math.floor(d.menit / 1440) + 1,
      jam: jam(d.menit),
      skala: this.skala,
      rapatKe: d.rapatKe,
      rapatBerikut: (Math.floor(d.menit / this.p.rapatSetiap) + 1) * this.p.rapatSetiap,
      parameter: this.p,
      sumber: SUMBER,
      periode: PERIODE,
      jendelaIni: { biaya: Math.round(d.jendela.biaya), jalan: d.jendela.jalan, puncak: d.jendela.puncak, dingin: d.jendela.dingin },
      papan,
    };
  }

  riwayatRapat(batas = 100) {
    return this.store.semuaRapat(batas);
  }

  ringkas() {
    const d = this.store.dunia();
    return { menit: d.menit, hari: Math.floor(d.menit / 1440) + 1, jam: jam(d.menit), rapatKe: d.rapatKe };
  }

  /** Fill an empty world with the sample workload: 30 jobs, all on minute 0 like plain cron. */
  async isiContoh({ seed = 7 } = {}) {
    if (this.store.semuaTugas().length) return 0;
    const beban = bebanContoh({ seed, slot: 'nol' });
    const subak = new Map();
    for (const b of beban) {
      if (!subak.has(b.subak)) {
        const s = await this.daftarSubak({ nama: `Subak ${b.namaSubak}` });
        subak.set(b.subak, s);
      }
    }
    this.store.transaksi(() => {
      for (const b of beban) {
        this.store.tambahTugas({
          id: shortId(8),
          subak: subak.get(b.subak).id,
          nama: b.nama,
          sumber: b.sumber,
          periode: b.periode,
          slot: b.slot,
          berat: b.berat,
          kunci: false,
          dibuat: this.now(),
          jumlahPindah: 0,
        });
      }
    });
    this.catat('dunia', null, `${beban.length} tugas contoh dari ${subak.size} subak dipasang, semuanya mulai di menit 0 seperti cron biasa`);
    return beban.length;
  }
}

export { jam };
