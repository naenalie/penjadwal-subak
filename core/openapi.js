// OpenAPI 3.1 description of the HTTP API. Served at /api/openapi.json and
// rendered by api.html.
import { SUMBER, PERIODE } from './dunia.js';

const galat = (keterangan) => ({ description: keterangan, content: { 'application/json': { schema: { $ref: '#/components/schemas/Galat' } } } });
const json = (ref, keterangan = 'Berhasil') => ({ description: keterangan, content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } });
const auth = [{ token: [] }];
const idTugas = { name: 'id', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-z2-9]{8}$' } };

export function spesifikasiOpenApi() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Penjadwal Subak API',
      version: '1.0.0',
      description:
        'Server penjadwal tugas berkala untuk banyak penyewa (subak). Tiap tugas punya menit mulai. ' +
        'Tugas yang mulai di menit yang sama berebut kapasitas server (air), tapi bisa berbagi hasil ambil ' +
        'sumber data yang sama (mengusir hama). Setiap 6 jam dunia, rapat subak memindahkan menit mulai ' +
        'tugas dengan meniru tetangga yang membaca sumber yang sama, tanpa ada yang melihat seluruh jadwal.',
    },
    components: {
      securitySchemes: { token: { type: 'http', scheme: 'bearer', description: 'Token dari POST /api/subak' } },
      schemas: {
        Galat: {
          type: 'object',
          properties: {
            galat: {
              type: 'object',
              properties: {
                kode: { type: 'string', examples: ['validasi', 'terlalu-sering', 'bukan-milikmu'] },
                pesan: { type: 'string' },
                kolom: { type: 'object', additionalProperties: { type: 'string' } },
                tungguDetik: { type: 'integer' },
              },
              required: ['kode', 'pesan'],
            },
          },
        },
        SubakBaru: {
          type: 'object', additionalProperties: false, required: ['nama'],
          properties: { nama: { type: 'string', minLength: 3, maxLength: 40, examples: ['Subak Kos Melati'] } },
        },
        Subak: {
          type: 'object',
          properties: { id: { type: 'string' }, nama: { type: 'string' }, token: { type: 'string', description: 'Hanya muncul sekali. Server menyimpan SHA-256-nya saja.' } },
        },
        TugasBaru: {
          type: 'object', additionalProperties: false, required: ['nama', 'sumber', 'periode'],
          properties: {
            nama: { type: 'string', minLength: 3, maxLength: 40 },
            sumber: { type: 'array', minItems: 1, maxItems: 4, uniqueItems: true, items: { enum: Object.keys(SUMBER) } },
            periode: { enum: PERIODE, description: 'Jalan setiap sekian menit' },
            slot: { type: 'integer', minimum: 0, maximum: 59, description: 'Menit mulai, di bawah periode. Bawaan 0' },
            berat: { type: 'integer', minimum: 1, maximum: 5, description: 'Seberapa berat tugas ini untuk server. Bawaan 1' },
            kunci: { type: 'boolean', description: 'true: menit mulai tidak boleh dipindah rapat' },
          },
        },
        UbahTugas: {
          type: 'object', additionalProperties: false,
          properties: { slot: { type: 'integer', minimum: 0, maximum: 59 }, berat: { type: 'integer', minimum: 1, maximum: 5 }, kunci: { type: 'boolean' } },
        },
        Tugas: {
          type: 'object',
          properties: {
            id: { type: 'string' }, nama: { type: 'string' }, subak: { type: 'string' }, namaSubak: { type: 'string' },
            sumber: { type: 'array', items: { type: 'string' } }, periode: { type: 'integer' }, slot: { type: 'integer' },
            jadwalCron: { type: 'string', examples: ['12,42 * * * *'] }, berat: { type: 'integer' }, kunci: { type: 'boolean' },
            jumlahPindah: { type: 'integer' }, biayaRataJendelaIni: { type: ['number', 'null'] },
          },
        },
        Rapat: {
          type: 'object',
          properties: {
            ke: { type: 'integer' }, menit: { type: 'integer' }, biaya: { type: 'integer' }, jalan: { type: 'integer' },
            biayaPerJalan: { type: 'number' }, puncak: { type: 'integer' }, dingin: { type: 'integer' },
            adil: { type: 'number', description: 'Indeks keadilan Jain atas biaya per berat tiap tugas (1 = merata)' },
            ubah: { type: 'array', items: { type: 'object' } },
          },
        },
      },
    },
    paths: {
      '/api/status': { get: { summary: 'Kesehatan server, jumlah data, status job pemeliharaan', responses: { 200: { description: 'OK' } } } },
      '/api/dunia': { get: { summary: 'Jam dunia, parameter model, dan papan pura (beban dan sumber tiap menit dalam satu jam)', responses: { 200: { description: 'OK' } } } },
      '/api/subak': {
        get: { summary: 'Daftar subak (penyewa)', responses: { 200: { description: 'OK' } } },
        post: {
          summary: 'Daftarkan subak baru dan dapatkan token',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/SubakBaru' } } } },
          responses: { 201: json('Subak', 'Subak dibuat'), 415: galat('Bukan JSON'), 422: galat('Kolom tidak sah'), 429: galat('Terlalu sering (6 per jam per IP)') },
        },
      },
      '/api/tugas': {
        get: { summary: 'Semua tugas dan menit mulainya sekarang', responses: { 200: { description: 'OK' } } },
        post: {
          summary: 'Tambah tugas berkala',
          security: auth,
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/TugasBaru' } } } },
          responses: { 201: json('Tugas', 'Tugas dibuat'), 401: galat('Token tidak ada atau salah'), 409: galat('Batas tugas tercapai'), 422: galat('Kolom tidak sah'), 429: galat('Terlalu sering') },
        },
      },
      '/api/tugas/{id}': {
        parameters: [idTugas],
        get: { summary: 'Detail tugas, 20 jalan terakhir, riwayat pindah', responses: { 200: json('Tugas'), 404: galat('Tidak ada') } },
        patch: {
          summary: 'Ubah menit mulai, berat, atau kunci tugas milikmu',
          security: auth,
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UbahTugas' } } } },
          responses: { 200: json('Tugas'), 401: galat('Perlu token'), 403: galat('Milik subak lain'), 404: galat('Tidak ada'), 422: galat('Kolom tidak sah') },
        },
        delete: { summary: 'Hapus tugas milikmu', security: auth, responses: { 200: { description: 'Dihapus' }, 403: galat('Milik subak lain'), 404: galat('Tidak ada') } },
      },
      '/api/rapat': {
        get: {
          summary: 'Riwayat rapat subak, terbaru dulu',
          parameters: [{ name: 'batas', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } }],
          responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'object', properties: { rapat: { type: 'array', items: { $ref: '#/components/schemas/Rapat' } } } } } } } },
        },
      },
      '/api/peristiwa': {
        get: { summary: 'Log peristiwa setelah id tertentu', parameters: [{ name: 'setelah', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'OK' } } },
      },
      '/api/peristiwa/aliran': {
        get: { summary: 'Aliran peristiwa langsung (Server-Sent Events). Mendukung Last-Event-ID', responses: { 200: { description: 'text/event-stream' } } },
      },
      '/api/openapi.json': { get: { summary: 'Dokumen ini', responses: { 200: { description: 'OK' } } } },
    },
  };
}
