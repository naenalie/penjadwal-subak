import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jalankanMenit, rapat, papanPura, perkiraan, simulasi, jain, acak, BAWAAN } from '../core/dunia.js';
import { bebanContoh } from '../core/beban.js';

const tugas = (id, sumber, slot = 0, periode = 60, berat = 1) => ({ id, sumber, slot, periode, berat, kunci: false });

test('jobs in the same minute share one fetch of a source', () => {
  const cache = {};
  const { catatan } = jalankanMenit([tugas('a', ['cuaca']), tugas('b', ['cuaca'])], 0, cache);
  assert.equal(catatan[0].dingin, 1);
  assert.equal(catatan[1].dingin, 0);
  assert.equal(catatan[0].hama, BAWAAN.biayaDingin);
  assert.equal(catatan[1].hama, BAWAAN.biayaHangat);
});

test('a fetch is not shared with a job one minute later (ttl 1)', () => {
  const semua = [tugas('a', ['cuaca'], 0), tugas('b', ['cuaca'], 1)];
  const cache = {};
  jalankanMenit(semua, 0, cache);
  const { catatan } = jalankanMenit(semua, 1, cache);
  assert.equal(catatan[0].dingin, 1);
});

test('overload costs grow with the weight above capacity', () => {
  const semua = Array.from({ length: 4 }, (_, i) => tugas(`t${i}`, ['gempa'], 0, 60, 4)); // 16 > 8
  const { beban, catatan } = jalankanMenit(semua, 0, {});
  assert.equal(beban, 16);
  for (const c of catatan) assert.equal(c.air, 4 * 1 * BAWAAN.biayaAntre);
  const ringan = jalankanMenit([tugas('x', ['gempa'], 0, 60, 4)], 0, {});
  assert.equal(ringan.catatan[0].air, 0);
});

test('periods repeat inside the hour', () => {
  const t = tugas('a', ['cuaca'], 7, 20);
  const menit = [];
  for (let m = 0; m < 60; m++) if (jalankanMenit([t], m, {}).catatan.length) menit.push(m);
  assert.deepEqual(menit, [7, 27, 47]);
});

test('the temple board leaves the asking job out', () => {
  const a = tugas('a', ['cuaca'], 3);
  const b = tugas('b', ['cuaca'], 3, 60, 2);
  const papan = papanPura([a, b], a);
  assert.equal(papan[3].beban, 2);
  assert.equal(perkiraan(a, 3, papan), 1 + BAWAAN.biayaHangat);
  assert.equal(perkiraan(a, 4, papan), 1 + BAWAAN.biayaDingin);
});

test('a meeting moves a lonely job next to a neighbour that reads the same source', () => {
  const semua = [tugas('a', ['cuaca'], 0), tugas('b', ['cuaca'], 30)];
  const ubah = rapat(semua, () => 0, { ...BAWAAN, peluangTiru: 1, jumlahCoba: 0 });
  assert.equal(ubah.length, 2);
  assert.equal(ubah[0].ke, 30);
  assert.equal(ubah[0].alasan, 'tiru');
  assert.equal(ubah[0].contoh, 'b');
});

test('locked jobs never move', () => {
  const semua = [{ ...tugas('a', ['cuaca'], 0), kunci: true }, tugas('b', ['cuaca'], 30)];
  const ubah = rapat(semua, () => 0, { ...BAWAAN, peluangTiru: 1, jumlahCoba: 0 });
  assert.deepEqual(ubah.map((u) => u.tugas), ['b']);
});

test('jobs that share nothing and are not crowded stay put', () => {
  const semua = [tugas('a', ['cuaca'], 0), tugas('b', ['gempa'], 30)];
  assert.equal(rapat(semua, () => 0, { ...BAWAAN, peluangTiru: 1, jumlahCoba: 0 }).length, 0);
});

test('seeded runs repeat exactly', () => {
  const a = simulasi(bebanContoh(), { hari: 2, seed: 5 });
  const b = simulasi(bebanContoh(), { hari: 2, seed: 5 });
  assert.deepEqual(a.jendela, b.jendela);
  const r = acak(9);
  r();
  const lanjut = acak(r.keadaan());
  assert.equal(lanjut(), r());
});

test('meetings cut the cost of the all-at-minute-0 schedule by more than half', () => {
  const s = simulasi(bebanContoh({ slot: 'nol' }), { hari: 5, seed: 3 });
  const awal = s.jendela[0].biaya;
  const akhir = s.jendela.at(-1).biaya;
  assert.ok(akhir < awal / 2, `awal ${awal}, akhir ${akhir}`);
  assert.ok(s.jendela.at(-1).puncak < s.jendela[0].puncak);
});

test('Jain index', () => {
  assert.equal(jain([2, 2, 2]), 1);
  assert.ok(Math.abs(jain([1, 0.0001]) - 0.5) < 0.01);
});
