// SQLite store (node:sqlite, built into Node 22). Same methods as
// core/store-memori.js. Schema migrations are numbered and run on start.

import { DatabaseSync } from 'node:sqlite';

const MIGRASI = [
  `CREATE TABLE subak (
     id TEXT PRIMARY KEY,
     nama TEXT NOT NULL CHECK (length(nama) BETWEEN 3 AND 40),
     token_hash TEXT NOT NULL UNIQUE,
     ip_hash TEXT,
     dibuat INTEGER NOT NULL
   );
   CREATE TABLE tugas (
     id TEXT PRIMARY KEY,
     subak TEXT NOT NULL REFERENCES subak(id) ON DELETE CASCADE,
     nama TEXT NOT NULL,
     sumber TEXT NOT NULL,              -- JSON array of source keys
     periode INTEGER NOT NULL CHECK (periode IN (10, 15, 20, 30, 60)),
     slot INTEGER NOT NULL CHECK (slot >= 0 AND slot < periode),
     berat INTEGER NOT NULL CHECK (berat BETWEEN 1 AND 5),
     kunci INTEGER NOT NULL DEFAULT 0 CHECK (kunci IN (0, 1)),
     dibuat INTEGER NOT NULL,
     jumlah_pindah INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX tugas_subak ON tugas(subak);
   CREATE TABLE jalan (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     tugas TEXT NOT NULL,               -- no FK: runs outlive deleted jobs until pruned
     menit INTEGER NOT NULL,
     beban INTEGER NOT NULL,
     air REAL NOT NULL,
     hama REAL NOT NULL,
     dingin INTEGER NOT NULL,
     biaya REAL NOT NULL
   );
   CREATE INDEX jalan_tugas ON jalan(tugas, menit);
   CREATE INDEX jalan_menit ON jalan(menit);
   CREATE TABLE rapat (
     ke INTEGER PRIMARY KEY,
     menit INTEGER NOT NULL,
     ubah TEXT NOT NULL,                -- JSON array of moves
     biaya INTEGER NOT NULL,
     jalan INTEGER NOT NULL,
     biaya_per_jalan REAL NOT NULL,
     puncak INTEGER NOT NULL,
     dingin INTEGER NOT NULL,
     adil REAL NOT NULL,
     jumlah_tugas INTEGER NOT NULL
   );
   CREATE TABLE dunia (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     data TEXT NOT NULL                 -- clock, cache, rng state, open window
   );
   CREATE TABLE peristiwa (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     waktu INTEGER NOT NULL,
     menit INTEGER NOT NULL,
     jenis TEXT NOT NULL,
     tugas TEXT,
     pesan TEXT NOT NULL
   );
   CREATE TABLE job (
     nama TEXT PRIMARY KEY,
     terakhir INTEGER NOT NULL,
     kali INTEGER NOT NULL,
     hasil TEXT,
     galat TEXT,
     durasi_ms INTEGER
   );`,
];

const keTugas = (r) =>
  r && {
    id: r.id,
    subak: r.subak,
    nama: r.nama,
    sumber: JSON.parse(r.sumber),
    periode: r.periode,
    slot: r.slot,
    berat: r.berat,
    kunci: r.kunci === 1,
    dibuat: r.dibuat,
    jumlahPindah: r.jumlah_pindah,
  };
const keSubak = (r) => r && { id: r.id, nama: r.nama, tokenHash: r.token_hash, ipHash: r.ip_hash, dibuat: r.dibuat };
const keRapat = (r) => ({
  ke: r.ke, menit: r.menit, ubah: JSON.parse(r.ubah), biaya: r.biaya, jalan: r.jalan, biayaPerJalan: r.biaya_per_jalan,
  puncak: r.puncak, dingin: r.dingin, adil: r.adil, jumlahTugas: r.jumlah_tugas,
});
const KOLOM_UBAH_TUGAS = { slot: 'slot', berat: 'berat', kunci: 'kunci', jumlahPindah: 'jumlah_pindah' };

export class StoreSqlite {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
    const versi = this.db.prepare('PRAGMA user_version').get().user_version;
    for (let i = versi; i < MIGRASI.length; i++) {
      this.transaksi(() => {
        this.db.exec(MIGRASI[i]);
        this.db.exec(`PRAGMA user_version = ${i + 1}`);
      });
    }
    const p = (sql) => this.db.prepare(sql);
    this.q = {
      tambahSubak: p('INSERT INTO subak (id, nama, token_hash, ip_hash, dibuat) VALUES (?, ?, ?, ?, ?)'),
      subakToken: p('SELECT * FROM subak WHERE token_hash = ?'),
      subak: p('SELECT * FROM subak WHERE id = ?'),
      semuaSubak: p('SELECT * FROM subak ORDER BY dibuat, id'),
      tambahTugas: p(
        `INSERT INTO tugas (id, subak, nama, sumber, periode, slot, berat, kunci, dibuat, jumlah_pindah)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      tugas: p('SELECT * FROM tugas WHERE id = ?'),
      semuaTugas: p('SELECT * FROM tugas ORDER BY dibuat, id'),
      hapusTugas: p('DELETE FROM tugas WHERE id = ?'),
      tambahJalan: p('INSERT INTO jalan (tugas, menit, beban, air, hama, dingin, biaya) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      jalanTugas: p('SELECT tugas, menit, beban, air, hama, dingin, biaya FROM jalan WHERE tugas = ? ORDER BY menit DESC LIMIT ?'),
      pangkasJalan: p('DELETE FROM jalan WHERE menit < ?'),
      tambahRapat: p(
        `INSERT INTO rapat (ke, menit, ubah, biaya, jalan, biaya_per_jalan, puncak, dingin, adil, jumlah_tugas)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ),
      semuaRapat: p('SELECT * FROM rapat ORDER BY ke DESC LIMIT ?'),
      dunia: p('SELECT data FROM dunia WHERE id = 1'),
      simpanDunia: p('INSERT INTO dunia (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data'),
      tambahPeristiwa: p('INSERT INTO peristiwa (waktu, menit, jenis, tugas, pesan) VALUES (?, ?, ?, ?, ?)'),
      peristiwaSetelah: p('SELECT * FROM (SELECT * FROM peristiwa WHERE id > ? ORDER BY id DESC LIMIT ?) ORDER BY id'),
      pangkas: p('DELETE FROM peristiwa WHERE id <= (SELECT MAX(id) FROM peristiwa) - ?'),
      job: p('SELECT * FROM job WHERE nama = ?'),
      simpanJob: p(
        `INSERT INTO job (nama, terakhir, kali, hasil, galat, durasi_ms) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(nama) DO UPDATE SET terakhir = excluded.terakhir, kali = excluded.kali,
           hasil = excluded.hasil, galat = excluded.galat, durasi_ms = excluded.durasi_ms`,
      ),
      hitung: p(
        `SELECT (SELECT COUNT(*) FROM subak) AS subak, (SELECT COUNT(*) FROM tugas) AS tugas,
                (SELECT COUNT(*) FROM jalan) AS jalan, (SELECT COUNT(*) FROM rapat) AS rapat,
                (SELECT COUNT(*) FROM peristiwa) AS peristiwa`,
      ),
    };
    this.dalamTransaksi = false;
  }

  transaksi(fn) {
    if (this.dalamTransaksi) return fn();
    this.dalamTransaksi = true;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    } finally {
      this.dalamTransaksi = false;
    }
  }

  tambahSubak(s) { this.q.tambahSubak.run(s.id, s.nama, s.tokenHash, s.ipHash, s.dibuat); }
  subakDariToken(h) { return keSubak(this.q.subakToken.get(h)); }
  subak(id) { return keSubak(this.q.subak.get(id)); }
  semuaSubak() { return this.q.semuaSubak.all().map(keSubak); }

  tambahTugas(t) {
    this.q.tambahTugas.run(t.id, t.subak, t.nama, JSON.stringify(t.sumber), t.periode, t.slot, t.berat, t.kunci ? 1 : 0, t.dibuat, t.jumlahPindah ?? 0);
  }
  tugas(id) { return keTugas(this.q.tugas.get(id)); }
  semuaTugas() { return this.q.semuaTugas.all().map(keTugas); }
  ubahTugas(id, patch) {
    const keys = Object.keys(patch);
    for (const k of keys) if (!(k in KOLOM_UBAH_TUGAS)) throw new Error(`kolom tidak dikenal: ${k}`);
    if (!keys.length) return;
    const nilai = keys.map((k) => (typeof patch[k] === 'boolean' ? (patch[k] ? 1 : 0) : patch[k]));
    this.db.prepare(`UPDATE tugas SET ${keys.map((k) => `${KOLOM_UBAH_TUGAS[k]} = ?`).join(', ')} WHERE id = ?`).run(...nilai, id);
  }
  hapusTugas(id) { this.q.hapusTugas.run(id); }

  tambahJalan(rows) {
    this.transaksi(() => {
      for (const r of rows) this.q.tambahJalan.run(r.tugas, r.menit, r.beban, r.air, r.hama, r.dingin, r.biaya);
    });
  }
  jalanTugas(id, batas = 20) { return this.q.jalanTugas.all(id, batas).map((r) => ({ ...r })); }
  pangkasJalan(sebelumMenit) { return Number(this.q.pangkasJalan.run(sebelumMenit).changes); }

  tambahRapat(r) {
    this.q.tambahRapat.run(r.ke, r.menit, JSON.stringify(r.ubah), r.biaya, r.jalan, r.biayaPerJalan, r.puncak, r.dingin, r.adil, r.jumlahTugas);
  }
  semuaRapat(batas = 100) { return this.q.semuaRapat.all(batas).map(keRapat); }

  dunia() {
    const r = this.q.dunia.get();
    return r ? JSON.parse(r.data) : null;
  }
  simpanDunia(d) { this.q.simpanDunia.run(JSON.stringify(d)); }

  tambahPeristiwa(e) {
    const r = this.q.tambahPeristiwa.run(e.waktu, e.menit, e.jenis, e.tugas, e.pesan);
    return { id: Number(r.lastInsertRowid), ...e };
  }
  peristiwaSetelah(id, batas = 100) { return this.q.peristiwaSetelah.all(id, batas).map((r) => ({ ...r })); }
  pangkasPeristiwa(sisa) { return Number(this.q.pangkas.run(sisa).changes); }

  job(nama) {
    const r = this.q.job.get(nama);
    return r
      ? { nama: r.nama, terakhir: r.terakhir, kali: r.kali, hasil: r.hasil === null ? null : JSON.parse(r.hasil), galat: r.galat, durasiMs: r.durasi_ms }
      : undefined;
  }
  simpanJob(j) {
    this.q.simpanJob.run(j.nama, j.terakhir, j.kali, j.hasil === null || j.hasil === undefined ? null : JSON.stringify(j.hasil), j.galat, j.durasiMs);
  }

  hitungan() { return { ...this.q.hitung.get() }; }
}
