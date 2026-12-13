// A tiny schema validator. Each rule returns an error message or null.
// Messages are in Bahasa Indonesia because they reach visitors.

export class GalatValidasi extends Error {
  constructor(galat) {
    super('Data tidak sah');
    this.galat = galat; // { field: message }
  }
}

export const aturan = {
  teks: ({ min = 0, max = Infinity, wajib = true } = {}) => (v) => {
    if (v === undefined || v === null || v === '') return wajib ? 'wajib diisi' : null;
    if (typeof v !== 'string') return 'harus berupa teks';
    const len = [...v.trim()].length;
    if (len < min) return `minimal ${min} karakter`;
    if (len > max) return `maksimal ${max} karakter`;
    return null;
  },
  bulat: ({ min = -Infinity, max = Infinity, wajib = true } = {}) => (v) => {
    if (v === undefined || v === null || v === '') return wajib ? 'wajib diisi' : null;
    if (!Number.isInteger(v)) return 'harus bilangan bulat';
    if (v < min) return `minimal ${min}`;
    if (v > max) return `maksimal ${max}`;
    return null;
  },
  tanggal: ({ wajib = false } = {}) => (v) => {
    if (v === undefined || v === null || v === '') return wajib ? 'wajib diisi' : null;
    if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) return 'format tanggal tidak dikenal (pakai ISO 8601)';
    return null;
  },
};

/** Validate `data` against `skema` ({ field: rule }). Unknown fields are rejected. */
export function periksa(data, skema, cekSilang) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new GalatValidasi({ _: 'badan permintaan harus objek JSON' });
  }
  const galat = {};
  for (const k of Object.keys(data)) if (!(k in skema)) galat[k] = 'kolom ini tidak dikenal';
  for (const [k, rule] of Object.entries(skema)) {
    const e = rule(data[k]);
    if (e) galat[k] = e;
  }
  if (!Object.keys(galat).length && cekSilang) Object.assign(galat, cekSilang(data) || {});
  if (Object.keys(galat).length) throw new GalatValidasi(galat);
  return data;
}
