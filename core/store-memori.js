// In-memory store with the same methods as the SQLite store.
// Used by the browser demo and by fast unit tests.

const salin = (o) => (o ? structuredClone(o) : o);

export class StoreMemori {
  constructor() {
    this.s = new Map(); // subak by id
    this.tok = new Map(); // tokenHash -> subak id
    this.t = new Map(); // tugas
    this.jl = []; // jalan
    this.r = []; // rapat
    this.d = null; // dunia
    this.e = [];
    this.j = new Map();
    this.seq = 0;
  }

  transaksi(fn) { return fn(); }

  tambahSubak(s) { this.s.set(s.id, { ...s }); this.tok.set(s.tokenHash, s.id); }
  subakDariToken(h) { return salin(this.s.get(this.tok.get(h))); }
  subak(id) { return salin(this.s.get(id)); }
  semuaSubak() { return [...this.s.values()].sort((a, b) => a.dibuat - b.dibuat).map(salin); }

  tambahTugas(t) { this.t.set(t.id, salin(t)); }
  tugas(id) { return salin(this.t.get(id)); }
  semuaTugas() { return [...this.t.values()].sort((a, b) => a.dibuat - b.dibuat || (a.id < b.id ? -1 : 1)).map(salin); }
  ubahTugas(id, patch) { Object.assign(this.t.get(id), patch); }
  hapusTugas(id) { this.t.delete(id); }

  tambahJalan(rows) { for (const r of rows) this.jl.push({ ...r }); }
  jalanTugas(id, batas = 20) { return this.jl.filter((r) => r.tugas === id).slice(-batas).reverse().map(salin); }
  pangkasJalan(sebelumMenit) {
    const awal = this.jl.length;
    this.jl = this.jl.filter((r) => r.menit >= sebelumMenit);
    return awal - this.jl.length;
  }

  tambahRapat(r) { this.r.push(salin(r)); }
  semuaRapat(batas = 100) { return this.r.slice(-batas).reverse().map(salin); }

  dunia() { return salin(this.d); }
  simpanDunia(d) { this.d = salin(d); }

  tambahPeristiwa(e) {
    const row = { id: ++this.seq, ...e };
    this.e.push(row);
    return { ...row };
  }
  peristiwaSetelah(id, batas = 100) { return this.e.filter((e) => e.id > id).slice(-batas).map(salin); }
  pangkasPeristiwa(sisa) {
    const buang = Math.max(0, this.e.length - sisa);
    this.e.splice(0, buang);
    return buang;
  }

  job(nama) { return salin(this.j.get(nama)); }
  simpanJob(j) { this.j.set(j.nama, { ...j }); }

  /** Serialise everything (the browser demo keeps it in localStorage). */
  simpan() {
    return JSON.stringify({ s: [...this.s], tok: [...this.tok], t: [...this.t], jl: this.jl, r: this.r, d: this.d, e: this.e, j: [...this.j], seq: this.seq });
  }

  static muat(json) {
    const x = JSON.parse(json);
    const m = new StoreMemori();
    m.s = new Map(x.s);
    m.tok = new Map(x.tok);
    m.t = new Map(x.t);
    m.jl = x.jl;
    m.r = x.r;
    m.d = x.d;
    m.e = x.e;
    m.j = new Map(x.j);
    m.seq = x.seq;
    return m;
  }

  hitungan() {
    return { subak: this.s.size, tugas: this.t.size, jalan: this.jl.length, rapat: this.r.length, peristiwa: this.e.length };
  }
}
