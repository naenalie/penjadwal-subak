// Workload generator shared by the demo, the tests and the evaluation.
import { SUMBER, PERIODE, acak } from './dunia.js';

const NAMA_SUBAK = ['Tegal', 'Ubud', 'Sanur', 'Kintamani', 'Tabanan', 'Bedugul', 'Gianyar', 'Bangli', 'Amed', 'Jatiluwih'];
const NAMA_TUGAS = ['laporan', 'sinkron', 'notifikasi', 'rekap', 'cadangan', 'dasbor', 'peringatan', 'unduh'];

/** `n` jobs spread over `jumlahSubak` tenants. Popular sources are read more often. */
export function bebanContoh({ n = 30, jumlahSubak = 8, seed = 7, slot = 'nol' } = {}) {
  const r = acak(seed);
  const sumber = Object.keys(SUMBER);
  const pilihSumber = () => sumber[Math.min(sumber.length - 1, Math.floor(r() * r() * sumber.length * 1.6))];
  const pilihPeriode = () => {
    const x = r();
    return x < 0.45 ? 60 : x < 0.65 ? 30 : x < 0.8 ? 15 : x < 0.9 ? 20 : 10;
  };
  const out = [];
  for (let i = 0; i < n; i++) {
    const periode = pilihPeriode();
    const k = 1 + Math.floor(r() * 3);
    const set = new Set();
    while (set.size < k) set.add(pilihSumber());
    out.push({
      id: `t${String(i + 1).padStart(2, '0')}`,
      subak: `s${(i % jumlahSubak) + 1}`,
      namaSubak: NAMA_SUBAK[i % jumlahSubak],
      nama: `${NAMA_TUGAS[Math.floor(r() * NAMA_TUGAS.length)]}-${[...set][0]}`,
      sumber: [...set],
      periode,
      slot: slot === 'acak' ? Math.floor(r() * periode) : 0,
      berat: 1 + Math.floor(r() * 3),
      kunci: false,
    });
  }
  return out;
}

export { PERIODE };
