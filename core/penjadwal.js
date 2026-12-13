// Housekeeping jobs of the server itself (not the tenants' jobs). `detak()`
// runs every job whose interval has passed; the Node server calls it from
// setInterval, the browser demo calls it whenever its clock moves. Each run is
// saved so /api/status can show it.

export class Penjadwal {
  constructor({ store, now, catat }) {
    this.store = store;
    this.now = now;
    this.catat = catat;
    this.tugas = [];
    this.sibuk = false;
  }

  daftar(nama, setiapMs, fn, keterangan) {
    this.tugas.push({ nama, setiapMs, fn, keterangan });
  }

  async detak() {
    if (this.sibuk) return; // never overlap runs
    this.sibuk = true;
    try {
      for (const t of this.tugas) {
        const j = this.store.job(t.nama);
        const now = this.now();
        if (j && now - j.terakhir < t.setiapMs) continue;
        const mulai = Date.now();
        let hasil;
        let galat = null;
        try {
          hasil = await t.fn();
        } catch (e) {
          galat = String(e.message || e);
          this.catat?.('galat', null, `Job ${t.nama} gagal: ${galat}`);
        }
        this.store.simpanJob({
          nama: t.nama,
          terakhir: now,
          kali: (j?.kali || 0) + 1,
          hasil: galat ? null : hasil ?? null,
          galat,
          durasiMs: Date.now() - mulai,
        });
        const ket = !galat && hasil ? t.keterangan(hasil) : null;
        if (ket) this.catat?.('job', null, `Job ${t.nama}: ${ket}`);
      }
    } finally {
      this.sibuk = false;
    }
  }

  status() {
    return this.tugas.map((t) => {
      const j = this.store.job(t.nama);
      return {
        nama: t.nama,
        setiapDetik: t.setiapMs / 1000,
        terakhir: j ? new Date(j.terakhir).toISOString() : null,
        kali: j?.kali || 0,
        hasilTerakhir: j?.hasil ?? null,
        galat: j?.galat ?? null,
        durasiMs: j?.durasiMs ?? null,
      };
    });
  }
}

/** Register the standard jobs for a service. */
export function pasangJob(penjadwal, layanan, pembatas, store, { BATAS }) {
  // The world clock: runs every job due in the minutes that passed, and holds
  // the temple meeting when one is due. Too frequent to log each run.
  penjadwal.daftar('jalankan-dunia', 1_000, () => layanan.majuSampai(), () => null);
  penjadwal.daftar('rapikan-jalan', 600_000, () => store.pangkasJalan(store.dunia().menit - BATAS.simpanJalanMenit), (n) => `${n} catatan jalan lama dibuang`);
  penjadwal.daftar('rapikan-log', 600_000, () => store.pangkasPeristiwa(500), (n) => `${n} catatan peristiwa lama dibuang`);
  if (pembatas) penjadwal.daftar('bersihkan-ember-laju', 300_000, () => pembatas.bersihkan(), (n) => `${n} ember laju kosong dibuang`);
}
