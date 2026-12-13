// Entry point: `npm start`. Settings come from environment variables.
import { buatAplikasi } from './app.js';
import { StoreSqlite } from './store-sqlite.js';

const PORT = Number(process.env.PORT || 8787);
const DB_PATH = process.env.DB_PATH || 'subak.db';
const SKALA = Number(process.env.SKALA || 60); // world minutes per real minute
const store = new StoreSqlite(DB_PATH);
const app = buatAplikasi({
  store,
  skala: SKALA,
  garam: process.env.IP_SALT || 'ganti-garam-ini',
  percayaProxy: process.env.TRUST_PROXY === '1',
});

if (process.env.CONTOH !== '0') {
  const n = await app.layanan.isiContoh();
  if (n) console.log(`${n} tugas contoh dipasang`);
}

const jam = setInterval(() => app.penjadwal.detak().catch((e) => console.error('detak gagal', e)), 1000);
app.server.listen(PORT, () => {
  console.log(`Penjadwal Subak jalan di http://localhost:${PORT} (database ${DB_PATH}, skala ${SKALA}x)`);
});

function berhenti(sinyal) {
  console.log(`${sinyal} diterima, menutup server`);
  clearInterval(jam);
  app.tutupAliran();
  app.server.close(() => {
    store.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => berhenti('SIGINT'));
process.on('SIGTERM', () => berhenti('SIGTERM'));
