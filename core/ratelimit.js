// Token bucket per (key, rule). `now()` is injected so tests and the browser
// demo can move time forward.

export class PembatasLaju {
  constructor(now, rules) {
    this.now = now;
    this.rules = rules; // { name: { kapasitas, isiUlangPerDetik } }
    this.ember = new Map();
  }

  /** Returns { ok, sisa, tungguDetik }. */
  ambil(rule, kunci, biaya = 1) {
    const r = this.rules[rule];
    if (!r) throw new Error(`aturan laju tidak dikenal: ${rule}`);
    const id = `${rule}:${kunci}`;
    const t = this.now() / 1000;
    let e = this.ember.get(id);
    if (!e) {
      e = { token: r.kapasitas, t };
      this.ember.set(id, e);
    }
    e.token = Math.min(r.kapasitas, e.token + (t - e.t) * r.isiUlangPerDetik);
    e.t = t;
    if (e.token >= biaya) {
      e.token -= biaya;
      return { ok: true, sisa: Math.floor(e.token), tungguDetik: 0 };
    }
    const tunggu = Math.ceil((biaya - e.token) / r.isiUlangPerDetik);
    return { ok: false, sisa: 0, tungguDetik: tunggu };
  }

  /** Drop buckets that are full again (scheduled job). */
  bersihkan() {
    const t = this.now() / 1000;
    let dibuang = 0;
    for (const [id, e] of this.ember) {
      const r = this.rules[id.split(':')[0]];
      if (e.token + (t - e.t) * r.isiUlangPerDetik >= r.kapasitas) {
        this.ember.delete(id);
        dibuang++;
      }
    }
    return dibuang;
  }

  get ukuran() {
    return this.ember.size;
  }
}

export const ATURAN_LAJU = {
  umum: { kapasitas: 120, isiUlangPerDetik: 2 },          // 120 burst, 2/s
  daftar: { kapasitas: 6, isiUlangPerDetik: 6 / 3600 },     // 6 new subak per hour per IP
  tulis: { kapasitas: 30, isiUlangPerDetik: 30 / 3600 },    // 30 job writes per hour per IP
};
