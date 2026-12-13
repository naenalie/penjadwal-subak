import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Layanan, GalatLayanan, BATAS } from '../core/subak.js';
import { GalatValidasi } from '../core/validasi.js';
import { StoreMemori } from '../core/store-memori.js';
import { StoreSqlite } from '../server/store-sqlite.js';

for (const [namaStore, buat] of [['memori', () => new StoreMemori()], ['sqlite', () => new StoreSqlite()]]) {
  const siap = async () => {
    let t = 1_000_000;
    const L = new Layanan({ store: buat(), now: () => t });
    return { L, maju: (menitDunia) => { t += (menitDunia * 60000) / L.skala; return L.majuSampai(t); } };
  };

  test(`${namaStore}: register, add a job, run it`, async () => {
    const { L, maju } = await siap();
    const s = await L.daftarSubak({ nama: 'Subak Uji' });
    assert.ok(s.token.length > 20);
    const siapa = await L.kenali(s.token);
    const t = await L.buatTugas(siapa, { nama: 'rekap harian', sumber: ['cuaca'], periode: 15, slot: 4 });
    assert.equal(t.jadwalCron, '4,19,34,49 * * * *');
    assert.equal(maju(60), 60);
    const d = L.lihatTugas(t.id);
    assert.equal(d.jalanTerakhir.length, 4);
    assert.deepEqual(d.jalanTerakhir.map((j) => j.menit), [49, 34, 19, 4]);
  });

  test(`${namaStore}: validation and ownership`, async () => {
    const { L } = await siap();
    const a = await L.kenali((await L.daftarSubak({ nama: 'Subak A' })).token);
    const b = await L.kenali((await L.daftarSubak({ nama: 'Subak B' })).token);
    await assert.rejects(L.buatTugas(a, { nama: 'x', sumber: [], periode: 7 }), (e) => {
      assert.ok(e instanceof GalatValidasi);
      assert.deepEqual(Object.keys(e.galat).sort(), ['nama', 'periode', 'sumber']);
      return true;
    });
    await assert.rejects(L.buatTugas(a, { nama: 'rekap', sumber: ['cuaca'], periode: 10, slot: 12 }), GalatValidasi);
    await assert.rejects(L.buatTugas(a, { nama: 'rekap', sumber: ['cuaca'], periode: 10, hacker: 1 }), GalatValidasi);
    const t = await L.buatTugas(a, { nama: 'rekap', sumber: ['cuaca', 'gempa'], periode: 10 });
    assert.throws(() => L.ubahTugas(b, t.id, { slot: 3 }), (e) => e instanceof GalatLayanan && e.status === 403);
    assert.throws(() => L.hapusTugas(b, t.id), (e) => e.status === 403);
    assert.equal(L.ubahTugas(a, t.id, { slot: 3, kunci: true }).slot, 3);
    await assert.rejects(L.kenali('salah'), (e) => e.status === 401);
    assert.deepEqual(L.hapusTugas(a, t.id), { dihapus: t.id });
    assert.throws(() => L.lihatTugas(t.id), (e) => e.status === 404);
  });

  test(`${namaStore}: one subak may own at most ${BATAS.tugasPerSubak} jobs`, async () => {
    const { L } = await siap();
    const a = await L.kenali((await L.daftarSubak({ nama: 'Subak Rakus' })).token);
    for (let i = 0; i < BATAS.tugasPerSubak; i++) await L.buatTugas(a, { nama: `tugas ${i}`, sumber: ['gempa'], periode: 60 });
    await assert.rejects(L.buatTugas(a, { nama: 'satu lagi', sumber: ['gempa'], periode: 60 }), (e) => e.status === 409);
  });

  test(`${namaStore}: meetings run on schedule and lower the cost`, async () => {
    const { L, maju } = await siap();
    assert.equal(await L.isiContoh(), 30);
    assert.equal(await L.isiContoh(), 0, 'sample is only added to an empty world');
    maju(1440);
    maju(1440); // one world day per tick at most, like the server
    const r = L.riwayatRapat();
    assert.equal(r.length, 8);
    assert.deepEqual(r.map((x) => x.ke), [8, 7, 6, 5, 4, 3, 2, 1]);
    assert.ok(r[0].biayaPerJalan < r.at(-1).biayaPerJalan / 2, `${r.at(-1).biayaPerJalan} -> ${r[0].biayaPerJalan}`);
    const pindah = L.daftarTugas().reduce((s, t) => s + t.jumlahPindah, 0);
    assert.equal(pindah, r.reduce((s, x) => s + x.ubah.length, 0));
  });

  test(`${namaStore}: a locked job keeps its minute through meetings`, async () => {
    const { L, maju } = await siap();
    await L.isiContoh();
    const s = await L.kenali((await L.daftarSubak({ nama: 'Subak Teguh' })).token);
    const t = await L.buatTugas(s, { nama: 'tepat jam', sumber: ['kurs-rupiah'], periode: 60, slot: 0, kunci: true });
    maju(1440);
    assert.equal(L.lihatTugas(t.id).slot, 0);
    assert.equal(L.lihatTugas(t.id).jumlahPindah, 0);
  });

  test(`${namaStore}: a long outage skips ahead instead of replaying days`, async () => {
    const { L, maju } = await siap();
    const ran = maju(1440 * 10);
    assert.equal(ran, BATAS.kejarMaks);
    assert.equal(L.ringkas().menit, 1440 * 10);
  });
}

test('memory store survives a save and load (browser demo)', async () => {
  const { StoreMemori: S } = await import('../core/store-memori.js');
  let t = 0;
  const L = new Layanan({ store: new S(), now: () => t });
  await L.isiContoh();
  t += 6 * 60000;
  L.majuSampai(t);
  const L2 = new Layanan({ store: S.muat(L.store.simpan()), now: () => t });
  assert.deepEqual(L2.ringkas(), L.ringkas());
  assert.equal(L2.daftarTugas().length, 30);
});
